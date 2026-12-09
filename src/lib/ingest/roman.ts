/**
 * Pictures released by the Nancy Grace Roman Space Telescope team, placed on the sky map under Webb's.
 *
 * Source: NASA's Roman image pages (science.nasa.gov/asset/roman/<slug>/). Each page links STScI's picture in
 * several renditions; the file carries an AVM block with its full sky geometry (Spatial.Quality "Full"), which
 * holds for every uncropped rendition. The picture is copied once to Vercel Blob as a pyramid of 1024 px tiles
 * (sharp's DeepZoom output), so the site never depends on NASA's servers to show it.
 *
 * Roman's own archive (MAST) is not used here: in December 2026 it holds commissioning data only (single-visit
 * mosaics with gaps between the 18 detectors), and a single 4.6′ sky cell is a 436 MB file.
 *
 * Used by `pnpm ingest:roman` (all at once, on this machine) and by /api/cron/roman (one new picture per day).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { put } from "@vercel/blob";
import sharp from "sharp";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { parseAvm, wcsCentre, type Wcs } from "./avm";

const UA = "deepframe-WebbExplorer/1.0 (educational, non-commercial)";
const SITE = "https://science.nasa.gov";
/** Pages that list Roman's released pictures. */
const LISTS = ["/mission/roman-space-telescope/images/", "/mission/roman-space-telescope/first-images/"];
/** Tile size of the pyramid. */
export const ROMAN_TILE = 1024;
/** Finest stored pixel, arcseconds: about four Roman pixels. Webb's pictures show the finer detail on top. */
const FINEST_ARCSEC = 0.42;
/** Largest rendition decoded (pixels): sharp streams the file, but the download and the tiles grow with it. */
const MAX_PIXELS = 2.6e8;
/** Blob folder version: bump to rebuild every picture. */
const VERSION = 1;

type Asset = { id: string; title: string; credit: string | null; pageUrl: string; base: string | null; renditions: string[] };

async function text(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

async function bytes(url: string, end: number): Promise<Buffer> {
  const res = await fetch(url, { headers: { "user-agent": UA, range: `bytes=0-${end}` }, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#0?39;|&#8217;/g, "'").replace(/&quot;/g, '"').replace(/&#8211;/g, "–").replace(/&nbsp;/g, " ");

/** Slugs of the Roman image pages linked from NASA's mission pages and from the newest Roman articles there (some
 * pictures, like the first Carina and Large Magellanic Cloud ones, are only linked from their article). */
export async function listRomanAssets(): Promise<string[]> {
  const ids = new Set<string>();
  const articles = new Set<string>();
  const collect = (html: string) => {
    for (const m of html.matchAll(/https:\/\/science\.nasa\.gov\/asset\/roman\/([a-z0-9-]+)\//g)) ids.add(m[1]);
  };
  for (const p of LISTS) {
    const html = await text(SITE + p);
    collect(html);
    for (const m of html.matchAll(/https:\/\/science\.nasa\.gov\/missions\/roman-space-telescope\/([a-z0-9-]+)\/?["'#?]/g))
      articles.add(`${SITE}/missions/roman-space-telescope/${m[1]}/`);
  }
  for (const url of [...articles].slice(0, 25)) collect(await text(url).catch(() => ""));
  return [...ids];
}

/** Title, credit line and picture file of one image page (base: null for videos and illustrations). */
export async function readRomanAsset(id: string): Promise<Asset> {
  const pageUrl = `${SITE}/asset/roman/${id}/`;
  const html = await text(pageUrl);
  const title = decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? id).split(" - ")[0].trim();
  const base =
    html.match(/https:\/\/assets\.science\.nasa\.gov\/content\/dam\/science\/missions\/rst\/[^"' ]+?\/STScI-[0-9A-Z]{26}\.(?:jpg|png)/)?.[0] ?? null;
  const renditions = base
    ? [...new Set([...html.matchAll(/STScI-[0-9A-Z]{26}\.(?:jpg|png)\/jcr:content\/renditions\/([^"' ?]+)/g)].map((m) => m[1]))]
    : [];
  // "Image: NASA, STScI, Caltech/IPAC; Image Processing: …" (kept verbatim, up to the end of the sentence)
  const credit = decode(html.match(/(?:Image|Credit)\s*:\s*(NASA[^<]{0,300})/)?.[1] ?? "")
    .replace(/\s+/g, " ")
    .trim() || null;
  return { id, title, credit, pageUrl, base, renditions };
}

/** Pixel size from a JPEG's start-of-frame marker (the first kilobytes of the file). */
export function jpegSize(b: Buffer): { width: number; height: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

/** The AVM geometry, when the block says it is complete (not just a position) and describes an unmirrored picture. */
function geometry(xmp: string): (Wcs & { dim: [number, number]; release: string | null }) | null {
  if (!/avm:Spatial\.Quality(?:="Full"|>\s*Full\s*<)/.test(xmp)) return null;
  const w = parseAvm(xmp);
  const dim = xmp.match(/avm:Spatial\.ReferenceDimension(?:="([^"]*)"|>([\s\S]*?)<\/avm:Spatial\.ReferenceDimension>)/);
  const nums = (dim?.[1] ?? dim?.[2] ?? "").replace(/<[^>]+>/g, " ").trim().split(/[\s,;]+/).map(Number);
  if (!w || w.flip || nums.length !== 2 || !nums.every((n) => n > 0)) return null;
  const release = xmp.match(/avm:ID(?:="([^"]*)"|>\s*([^<\s]+)\s*<)/);
  return { ...w, dim: [nums[0], nums[1]], release: release?.[1] ?? release?.[2] ?? null };
}

/** Uncropped renditions, finest first, that may be decoded (their pixel size is read from the file's header). */
function candidates(a: Asset): string[] {
  const r = a.renditions.filter((n) => /\.jpe?g$/i.test(n) && !/crop|print|tif/i.test(n));
  const pct = (n: string) => Number(n.match(/^(\d+(?:\.\d+)?)/)?.[1] ?? NaN);
  const named = r.filter((n) => /^\d+(?:\.\d+)?(?:-Res)?\.jpe?g$/i.test(n)).sort((x, y) => pct(y) - pct(x));
  return [...named.map((n) => `${a.base}/jcr:content/renditions/${n}`), a.base!];
}

export type RomanResult = { id: string; status: "ok" | "skipped" | "failed"; reason?: string; tiles?: number; seconds?: number };

/**
 * Build one picture: geometry, the finest usable rendition, the tile pyramid on Blob, the database row.
 * Skips (for good) pages without a picture or without full sky geometry.
 */
export async function buildRomanPicture(db: PrismaClient, id: string, log: (s: string) => void = () => {}): Promise<RomanResult> {
  const t0 = Date.now();
  const a = await readRomanAsset(id);
  const row = { title: a.title, credit: a.credit, page_url: a.pageUrl, source_url: a.base };
  const skip = async (reason: string): Promise<RomanResult> => {
    await db.romanPicture.upsert({
      where: { id },
      create: { id, status: "skipped", reason, ...row },
      update: { status: "skipped", reason, ...row, checked_at: new Date() },
    });
    log(`roman ${id}: skipped (${reason})`);
    return { id, status: "skipped", reason };
  };
  if (!a.base) return skip("no picture on the page");

  // geometry: from the file itself, else from the small rendition when it describes the same full picture
  let geo = geometry((await bytes(a.base, 2_000_000)).toString("latin1"));
  if (!geo) {
    const small = a.renditions.find((n) => /^\d+x\d+\.jpe?g$/i.test(n));
    if (small) geo = geometry((await bytes(`${a.base}/jcr:content/renditions/${small}`, 2_000_000)).toString("latin1"));
  }
  if (!geo) return skip("no full sky geometry (AVM) in the file");

  // the finest rendition that is small enough, and has the shape the geometry was measured on (so not cropped)
  let src: { url: string; width: number; height: number } | null = null;
  for (const url of candidates(a)) {
    const size = jpegSize(await bytes(url, 262_143));
    if (!size) continue;
    const same = Math.abs(size.width / size.height / (geo.dim[0] / geo.dim[1]) - 1) < 0.003;
    if (same && size.width * size.height <= MAX_PIXELS) {
      src = { url, ...size };
      break;
    }
  }
  if (!src) return skip("no uncropped rendition of a usable size");

  // stored resolution: no finer than FINEST_ARCSEC
  const arcsec = (geo.w * 3600) / src.width;
  const k = Math.min(1, arcsec / FINEST_ARCSEC);
  const width = Math.round(src.width * k), height = Math.round(src.height * k);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `roman-${id}-`));
  try {
    const file = path.join(dir, "source.jpg");
    const res = await fetch(src.url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(240_000) });
    if (!res.ok || !res.body) throw new Error(`${src.url} → HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), fs.createWriteStream(file));
    log(`roman ${id}: ${src.width}×${src.height} downloaded (${Math.round(fs.statSync(file).size / 1e6)} MB, ${Math.round((Date.now() - t0) / 1000)} s)`);

    let img = sharp(file, { limitInputPixels: false, sequentialRead: true });
    if (k < 1) img = img.resize(width, height, { kernel: "lanczos3" });
    const out = path.join(dir, "pyramid");
    await img.webp({ quality: 82, effort: 4 }).tile({ size: ROMAN_TILE, overlap: 0, layout: "dz", container: "fs" }).toFile(out);

    // levels from the one where the whole picture fits a single tile, up to the stored resolution
    const maxLevel = Math.ceil(Math.log2(Math.max(width, height)));
    const minLevel = Math.max(0, maxLevel - Math.ceil(Math.log2(Math.max(width, height) / ROMAN_TILE)));
    const files: { level: number; name: string }[] = [];
    for (let L = minLevel; L <= maxLevel; L++)
      for (const name of fs.readdirSync(path.join(`${out}_files`, String(L)))) files.push({ level: L, name });

    let url = "";
    const queue = [...files];
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          const blob = await put(`roman/v${VERSION}/${id}/${f.level}/${f.name}`, fs.readFileSync(path.join(`${out}_files`, String(f.level), f.name)), {
            access: "public",
            addRandomSuffix: false,
            allowOverwrite: true,
            contentType: "image/webp",
            cacheControlMaxAge: 31_536_000, // paths are versioned
          });
          url ||= blob.url.replace(/\/\d+\/\d+_\d+\.webp$/, "");
        }
      }),
    );

    const [ra, dec] = wcsCentre(geo);
    const wcs: Wcs = { ra: geo.ra, dec: geo.dec, fx: geo.fx, fy: geo.fy, w: geo.w, h: geo.h, rot: geo.rot, flip: geo.flip };
    const release = geo.release;
    const data = {
      status: "ok",
      reason: null,
      ...row,
      release,
      wcs: wcs as unknown as Prisma.InputJsonValue,
      ra,
      dec,
      size: Math.max(geo.w, geo.h),
      width,
      height,
      tile: ROMAN_TILE,
      min_level: minLevel,
      max_level: maxLevel,
      url,
      checked_at: new Date(),
    };
    await db.romanPicture.upsert({ where: { id }, create: { id, ...data }, update: data });
    const seconds = Math.round((Date.now() - t0) / 1000);
    log(`roman ${id}: ${files.length} tiles, levels ${minLevel}–${maxLevel}, ${width}×${height} at ${((geo.w * 3600) / width).toFixed(2)}″/px, ${seconds} s`);
    return { id, status: "ok", tiles: files.length, seconds };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * New Roman pictures (and failed ones, a week later), at most `max` per call, stopping before `deadline`.
 * A picture that fails is recorded as failed and tried again on a later run.
 */
export async function ingestRoman(
  db: PrismaClient,
  { max = 1, deadline = Infinity, log = () => {} }: { max?: number; deadline?: number; log?: (s: string) => void } = {},
): Promise<{ listed: number; results: RomanResult[] }> {
  const ids = await listRomanAssets();
  const known = new Map((await db.romanPicture.findMany({ select: { id: true, status: true, checked_at: true } })).map((r) => [r.id, r]));
  const weekAgo = Date.now() - 7 * 86_400_000;
  const todo = ids.filter((id) => {
    const k = known.get(id);
    return !k || (k.status === "failed" && k.checked_at.getTime() < weekAgo);
  });
  const results: RomanResult[] = [];
  for (const id of todo.slice(0, max)) {
    if (Date.now() > deadline) break;
    try {
      results.push(await buildRomanPicture(db, id, log));
    } catch (e) {
      const reason = (e as Error).message.slice(0, 300);
      log(`roman ${id}: failed (${reason})`);
      await db.romanPicture
        .upsert({
          where: { id },
          create: { id, status: "failed", reason, title: id, page_url: `${SITE}/asset/roman/${id}/` },
          update: { status: "failed", reason, checked_at: new Date() },
        })
        .catch(() => {});
      results.push({ id, status: "failed", reason });
    }
  }
  return { listed: ids.length, results };
}
