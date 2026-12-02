/**
 * Turns MAST preview JPEGs into something pleasant to look at, server-side (sharp):
 *  - cut away the white "no data" areas (crop to the largest clean rectangle),
 *  - neutral black sky and a gentle stretch per filter,
 *  - colour: the filters of one observation are aligned on their stars and mixed in chromatic order
 *    (shortest wavelength blue, longest red, white light stays white). A filter that can't be aligned
 *    confidently is left out rather than shown with colour fringes. A lone filter gets a tint that
 *    encodes its wavelength.
 */
import sharp from "sharp";
import { PIVOT_UM } from "../lab/filters";
import { maxRect, outsideMask } from "./mask";

export type FrameLayer = { data: Buffer; filter: string; instrument?: string | null };
export type RenderedFrame = { body: Buffer; width: number; height: number; filters: string[]; mode: "colour" | "single" };

/** Effective filter of a level-3 product from its obs_id ("…_nircam_clear-f444w" → F444W, "…_f405n-f444w" → F405N). */
export function filterOf(obsId: string): string | null {
  const last = obsId.replace(/_i2d(\.jpg)?$/, "").split("_").pop() ?? "";
  const tokens = last.split("-").filter((t) => /^f\d{3,4}[wmn]$/i.test(t));
  if (!tokens.length) return null;
  // A narrow/medium filter in the pupil wheel defines the band when paired with a wide one.
  return (tokens.find((t) => /[mn]$/i.test(t)) ?? tokens[0]).toUpperCase();
}

/** Pivot wavelength in μm (table, else from the name: F444W → 4.44, F1000W → 10.00). */
export function pivotOf(filter: string): number {
  return PIVOT_UM[filter] ?? Number(filter.replace(/\D/g, "")) / 100;
}

/** Level-3 mosaic pixel size in arcsec (NIRCam short/long channel, MIRI, NIRISS). */
function pixelScale(filter: string, instrument?: string | null): number {
  const inst = (instrument ?? "").toUpperCase();
  if (inst.startsWith("MIRI") || pivotOf(filter) > 5) return 0.11;
  if (inst.startsWith("NIRISS")) return 0.0656;
  return pivotOf(filter) < 2.4 ? 0.0311 : 0.063;
}

/* ───────────────────────── colour ───────────────────────── */

function hsv(h: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return 1 - Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}

/** Display colour of each filter, by rank in wavelength. */
function palette(n: number): [number, number, number][] {
  if (n === 2) return [hsv(205), hsv(28)]; // azure + amber: their sum is close to white
  return Array.from({ length: n }, (_, i) => hsv(250 - (250 * i) / (n - 1)));
}

/** Tint for a lone filter: cool blue (short near-IR), amber (long near-IR), orange-red (mid-IR). */
function tintFor(um: number): [number, number, number] {
  const hue = um < 2.4 ? 212 : um < 5 ? 34 : 14;
  return hsv(hue).map((c) => 0.4 + 0.6 * c) as [number, number, number];
}

/* ───────────────────────── alignment ───────────────────────── */

type Img = { f: Float32Array; w: number; h: number }; // stretched 0…1, NaN outside the data
/** a prepared layer: `f` is the denoised display image, `reg` the plain stretch the alignment works on */
type Prepared = Img & { reg: Float32Array };
type Sim = { a: number; b: number; tx: number; ty: number }; // (x,y) ↦ (a·x − b·y + tx, b·x + a·y + ty)
type Pt = [number, number];

/** Bright compact sources: local maxima of a high-passed image, strongest first, with sub-pixel centroids. */
function sources(img: Img, max = 120): Pt[] {
  const { f, w, h } = img;
  const R = 6;
  // box mean via an integral image, ignoring NaN
  const S = new Float64Array((w + 1) * (h + 1));
  const N = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = f[y * w + x];
      const ok = Number.isNaN(v) ? 0 : 1;
      const k = (y + 1) * (w + 1) + x + 1;
      S[k] = (ok ? v : 0) + S[k - 1] + S[k - w - 1] - S[k - w - 2];
      N[k] = ok + N[k - 1] + N[k - w - 1] - N[k - w - 2];
    }
  const box = (x: number, y: number) => {
    const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(w, x + R + 1), y1 = Math.min(h, y + R + 1);
    const a = y0 * (w + 1) + x0, b = y0 * (w + 1) + x1, c = y1 * (w + 1) + x0, d = y1 * (w + 1) + x1;
    const n = N[d] - N[b] - N[c] + N[a];
    return n ? (S[d] - S[b] - S[c] + S[a]) / n : 0;
  };
  const hp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = f[y * w + x];
    hp[y * w + x] = Number.isNaN(v) ? 0 : v - box(x, y);
  }
  // threshold from the spread of the high-passed sky
  const sample: number[] = [];
  for (let i = 0; i < hp.length; i += Math.max(1, Math.floor(hp.length / 20000))) if (!Number.isNaN(f[i])) sample.push(Math.abs(hp[i]));
  sample.sort((p, q) => p - q);
  const mad = sample[Math.floor(sample.length / 2)] || 0.005;
  const T = Math.max(0.03, 10 * mad);
  const found: { x: number; y: number; v: number }[] = [];
  const near = (x: number, y: number) => {
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || Number.isNaN(f[yy * w + xx])) return true;
    }
    return false;
  };
  for (let y = 3; y < h - 3; y++)
    for (let x = 3; x < w - 3; x++) {
      const v = hp[y * w + x];
      if (v < T) continue;
      let peak = true;
      for (let dy = -2; dy <= 2 && peak; dy++) for (let dx = -2; dx <= 2; dx++) if ((dx || dy) && hp[(y + dy) * w + x + dx] > v) { peak = false; break; }
      if (peak && !near(x, y)) found.push({ x, y, v });
    }
  found.sort((p, q) => q.v - p.v);
  return found.slice(0, max).map(({ x, y }) => {
    let sx = 0, sy = 0, sw = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const wgt = Math.max(0, hp[(y + dy) * w + x + dx]);
      sx += wgt * (x + dx); sy += wgt * (y + dy); sw += wgt;
    }
    return [sx / sw, sy / sw] as Pt;
  });
}

function fitSimilarity(P: Pt[], Q: Pt[]): Sim {
  const n = P.length;
  let px = 0, py = 0, qx = 0, qy = 0;
  for (let i = 0; i < n; i++) { px += P[i][0]; py += P[i][1]; qx += Q[i][0]; qy += Q[i][1]; }
  px /= n; py /= n; qx /= n; qy /= n;
  let sa = 0, sb = 0, ss = 0;
  for (let i = 0; i < n; i++) {
    const x = P[i][0] - px, y = P[i][1] - py, u = Q[i][0] - qx, v = Q[i][1] - qy;
    sa += x * u + y * v; sb += x * v - y * u; ss += x * x + y * y;
  }
  const a = sa / ss, b = sb / ss;
  return { a, b, tx: qx - (a * px - b * py), ty: qy - (b * px + a * py) };
}
const apply = (s: Sim, [x, y]: Pt): Pt => [s.a * x - s.b * y + s.tx, s.b * x + s.a * y + s.ty];

/** Starting from an offset, match sources and fit a similarity (tolerance tightened over three rounds). */
function refine(ref: Pt[], lay: Pt[], tx: number, ty: number) {
  let sim: Sim = { a: 1, b: 0, tx, ty };
  let pairs: [Pt, Pt][] = [];
  for (const tol of [4, 2, 1.5]) {
    pairs = [];
    const used = new Set<number>();
    for (const a of ref) {
      const p = apply(sim, a);
      let bk = -1, bd = tol * tol;
      lay.forEach((b, k) => {
        const d = (b[0] - p[0]) ** 2 + (b[1] - p[1]) ** 2;
        if (d < bd && !used.has(k)) { bd = d; bk = k; }
      });
      if (bk >= 0) { used.add(bk); pairs.push([a, lay[bk]]); }
    }
    if (pairs.length < 3) return null;
    sim = fitSimilarity(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
  }
  const rms = Math.sqrt(pairs.reduce((s, [a, b]) => { const p = apply(sim, a); return s + (p[0] - b[0]) ** 2 + (p[1] - b[1]) ** 2; }, 0) / pairs.length);
  return { sim, n: pairs.length, rms };
}

/**
 * Transform from reference pixels to layer pixels, from matched sources: a translation vote over all pairs,
 * then the three strongest offsets are each refined into a similarity fit. The winner must match clearly
 * more sources than the runner-up (otherwise the field is ambiguous) and fit tightly; else null.
 */
function register(ref: Pt[], lay: Pt[], size: number, log?: (s: string) => void): Sim | null {
  if (ref.length < 8 || lay.length < 8) {
    log?.(`too few sources (${ref.length} / ${lay.length})`);
    return null;
  }
  const R = 0.2 * size, BIN = 2;
  const votes = new Map<string, number>();
  for (const a of ref) for (const b of lay) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    if (Math.abs(dx) > R || Math.abs(dy) > R) continue;
    const k = `${Math.round(dx / BIN)},${Math.round(dy / BIN)}`;
    votes.set(k, (votes.get(k) ?? 0) + 1);
  }
  // votes in each bin's 3×3 neighbourhood (a true offset can straddle bins), strongest first, 3 distinct peaks
  const peaks: { i: number; j: number; n: number }[] = [];
  for (const k of votes.keys()) {
    const [i, j] = k.split(",").map(Number);
    let n = 0;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) n += votes.get(`${i + di},${j + dj}`) ?? 0;
    peaks.push({ i, j, n });
  }
  peaks.sort((p, q) => q.n - p.n);
  const seeds: typeof peaks = [];
  for (const p of peaks) {
    if (seeds.length === 3) break;
    if (seeds.every((s) => Math.abs(s.i - p.i) > 3 || Math.abs(s.j - p.j) > 3)) seeds.push(p);
  }
  const fits = seeds
    .map((s) => refine(ref, lay, s.i * BIN, s.j * BIN))
    .filter((f) => f !== null)
    .sort((p, q) => q.n - p.n);
  if (!fits.length) {
    log?.(`no consistent match (${ref.length} / ${lay.length} sources)`);
    return null;
  }
  const [best, runner] = fits;
  const scale = Math.hypot(best.sim.a, best.sim.b), rot = (Math.atan2(best.sim.b, best.sim.a) * 180) / Math.PI;
  const clear = !runner || best.n >= 1.5 * runner.n;
  const enough = best.n >= Math.max(8, 0.15 * Math.min(ref.length, lay.length));
  log?.(
    `${best.n} matches (runner-up ${runner?.n ?? 0}), rms ${best.rms.toFixed(2)}px, scale ${scale.toFixed(4)}, rot ${rot.toFixed(2)}°`,
  );
  return clear && enough && best.rms < 1.2 && Math.abs(scale - 1) < 0.06 && Math.abs(rot) < 3 ? best.sim : null;
}

/** Resample a layer onto the reference grid (bilinear; NaN where it has no data). */
function warp(src: Img, s: Sim, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h).fill(NaN);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = s.a * x - s.b * y + s.tx, v = s.b * x + s.a * y + s.ty;
      const x0 = Math.floor(u), y0 = Math.floor(v);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= src.w || y0 + 1 >= src.h) continue;
      const fx = u - x0, fy = v - y0, i = y0 * src.w + x0;
      out[y * w + x] =
        src.f[i] * (1 - fx) * (1 - fy) + src.f[i + 1] * fx * (1 - fy) + src.f[i + src.w] * (1 - fx) * fy + src.f[i + src.w + 1] * fx * fy;
    }
  return out;
}

/* ───────────────────────── pipeline ───────────────────────── */

/** Decode one preview at `width`, mask its no-data border, stretch it (sky → 0, bright end → 1, asinh). */
/**
 * White pixels (no data, or saturated) that form gap-like shapes: the seams between detector chips inside a
 * mosaic are long thin white lines, which the border flood fill doesn't reach. Saturated star cores are
 * compact blobs and are kept. Returns a mask (1 = gap).
 */
function interiorGaps(u8: Uint8Array, w: number, h: number, threshold = 170): Uint8Array {
  const gap = new Uint8Array(w * h);
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const members: number[] = [];
  for (let i = 0; i < u8.length; i++) {
    if (seen[i] || u8[i] < threshold) continue;
    members.length = 0;
    stack.push(i);
    seen[i] = 1;
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (stack.length) {
      const j = stack.pop()!;
      members.push(j);
      const x = j % w, y = (j / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const k of [j - 1, j + 1, j - w, j + w]) {
        if (k < 0 || k >= u8.length || seen[k] || u8[k] < threshold) continue;
        if ((k === j - 1 && x === 0) || (k === j + 1 && x === w - 1)) continue;
        seen[k] = 1;
        stack.push(k);
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const length = Math.max(bw, bh) / Math.max(w, h);
    // a seam is a long thin line, or a cross spanning much of the frame; a saturated star with its
    // diffraction spikes is also sparse, but short
    const line = Math.max(bw, bh) / Math.min(bw, bh) > 15 && length > 0.05;
    const grid = members.length / (bw * bh) < 0.25 && length > 0.3;
    if (members.length > 30 && (line || grid)) for (const j of members) gap[j] = 1;
  }
  // shrinking the full-size previews blurs a seam into a soft line: widen the mask by a pixel
  const grown = gap.slice();
  for (let i = 0; i < gap.length; i++) {
    if (!gap[i]) continue;
    const x = i % w;
    if (x > 0) grown[i - 1] = 1;
    if (x < w - 1) grown[i + 1] = 1;
    if (i >= w) grown[i - w] = 1;
    if (i + w < gap.length) grown[i + w] = 1;
  }
  return grown;
}

/**
 * Seams on the working grid. A big mosaic shrunk ~9× turns its 2-pixel white seams into faint grey lines that
 * no longer look white, so seams are found on a copy decoded at up to 3× the working size (where they are
 * still clearly white lines) and mapped down: a working pixel is a seam if any pixel it covers is one.
 */
async function seamMask(data: Buffer, u8: Uint8Array, width: number, height: number): Promise<Uint8Array> {
  const native = (await sharp(data, { limitInputPixels: 3e8 }).metadata()).width ?? width;
  const f = Math.min(3, Math.floor(native / width));
  // MAST's 128 px thumbnails already blur seams to grey: look for them at a lower level there
  if (f < 2) return interiorGaps(u8, width, height, native <= 256 ? 110 : 170);
  const gw = width * f, gh = height * f;
  const big = await sharp(data, { limitInputPixels: 3e8 }).greyscale().resize(gw, gh, { fit: "fill" }).toColourspace("b-w").raw().toBuffer();
  const bigGaps = interiorGaps(new Uint8Array(big.buffer, big.byteOffset, big.length), gw, gh, 200);
  const out = interiorGaps(u8, width, height);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) if (bigGaps[y * gw + x]) out[Math.floor(y / f) * width + Math.floor(x / f)] = 1;
  return out;
}

async function prepare(data: Buffer, width: number, height: number, blackSigma = 0.8): Promise<Prepared> {
  // Resizing in the decode call lets libjpeg shrink-on-load the 10k-pixel previews.
  const buf = await sharp(data, { limitInputPixels: 3e8 }).greyscale().resize(width, height, { fit: "fill" }).toColourspace("b-w").raw().toBuffer();
  const u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  const gaps = await seamMask(data, u8, width, height);
  const K = 4;
  const m = outsideMask(u8, width, height, K);
  const isOut = (x: number, y: number) => {
    const bx = Math.min(m.W - 1, Math.floor(x / K)), by = Math.min(m.H - 1, Math.floor(y / K));
    // grow by one block so resampled white edges never leak in
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = bx + dx, yy = by + dy;
      if (xx >= 0 && yy >= 0 && xx < m.W && yy < m.H && m.out[yy * m.W + xx]) return true;
    }
    return false;
  };
  const hist = new Uint32Array(256);
  let n = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 250_000)));
  for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
    const v = u8[y * width + x];
    if (v < 250 && !isOut(x, y)) { hist[v]++; n++; }
  }
  const at = (q: number) => { let acc = 0; for (let v = 0; v < 256; v++) if ((acc += hist[v]) >= q * n) return v; return 255; };
  // Black point a little above the median sky: hides the detector's low-level striping.
  const med = at(0.5), sig = Math.max(1, at(0.84) - med);
  const black = med + blackSigma * sig;
  const white = Math.max(black + 8, at(0.998));
  const A = 3, norm = Math.asinh(A);
  const stretch = (v: number) => Math.asinh(A * Math.min(1, Math.max(0, (v - black) / (white - black)))) / norm;

  // Noise cleaning for display (the alignment keeps working on the plain image, `reg`): a 3×3 median
  // removes hot pixels, pixel grain and one-pixel seams while keeping edges.
  // (toColourspace("b-w"): without it sharp returns three channels for a one-channel raw input)
  const den = await sharp(Buffer.from(u8), { raw: { width, height, channels: 1 } }).median(3).toColourspace("b-w").raw().toBuffer();
  if (den.length !== u8.length) throw new Error(`denoise returned ${den.length} bytes for ${u8.length} pixels`);

  const f = new Float32Array(width * height);
  const reg = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (isOut(x, y) || gaps[i]) {
        f[i] = reg[i] = NaN;
        continue;
      }
      if (u8[i] >= 250) {
        f[i] = reg[i] = 1;
        continue;
      }
      reg[i] = stretch(u8[i]);
      f[i] = stretch(den[i]);
    }
  return { f, reg, w: width, h: height };
}

export type RenderOptions = {
  /** index in `input` of the layer whose grid becomes the output (default: the widest field on the sky) */
  ref?: number;
  /** crop to the largest rectangle with data (default). false keeps the reference's whole array, for sky tiles */
  crop?: boolean;
};

export async function renderFrame(
  input: FrameLayer[],
  outWidth: number,
  log?: (s: string) => void,
  opts: RenderOptions = {},
): Promise<RenderedFrame> {
  const metas = (
    await Promise.all(
      input.map(async (l, i) => {
        try {
          const m = await sharp(l.data, { limitInputPixels: 3e8 }).metadata();
          return { ...l, i, w: m.width ?? 0, h: m.height ?? 0, pivot: pivotOf(l.filter), scale: pixelScale(l.filter, l.instrument) };
        } catch {
          return null;
        }
      }),
    )
  ).filter((m): m is NonNullable<typeof m> => !!m && m.w > 32 && m.h > 32);
  if (!metas.length) throw new Error("no decodable preview");

  // Reference: the widest field on the sky (its grid is the output canvas). Others go on a common angular scale.
  const forced = opts.ref != null ? metas.find((m) => m.i === opts.ref) : undefined;
  if (opts.ref != null && !forced) throw new Error("reference layer could not be decoded");
  const ref = forced ?? metas.reduce((p, q) => (q.w * q.scale * q.h * q.scale > p.w * p.scale * p.h * p.scale ? q : p));
  const W = Math.max(64, Math.round(Math.min(outWidth * 1.4, ref.w)));
  const H = Math.max(64, Math.round((W * ref.h) / ref.w));
  const arcsecPerPx = (ref.w * ref.scale) / W;
  // sky tiles overlap (the brightest wins): a slightly darker sky keeps the stacked background black
  const blackSigma = opts.crop === false ? 1.5 : 0.8;
  const refImg = await prepare(ref.data, W, H, blackSigma);

  const layers: { filter: string; pivot: number; f: Float32Array }[] = [{ filter: ref.filter, pivot: ref.pivot, f: refImg.f }];
  const others = metas.filter((m) => m !== ref).sort((a, b) => a.pivot - b.pivot);
  if (others.length) {
    const refSrc = sources({ f: refImg.reg, w: refImg.w, h: refImg.h });
    for (const m of others.slice(0, 5)) {
      const lw = Math.max(32, Math.round((m.w * m.scale) / arcsecPerPx));
      const lh = Math.max(32, Math.round((m.h * m.scale) / arcsecPerPx));
      if (lw * lh > 16e6) continue;
      const img = await prepare(m.data, lw, lh, blackSigma);
      const sim = register(refSrc, sources({ f: img.reg, w: img.w, h: img.h }), Math.max(W, H), (s) => log?.(`${m.filter} → ${ref.filter}: ${s}`));
      if (sim) layers.push({ filter: m.filter, pivot: m.pivot, f: warp(img, sim, W, H) });
    }
  }
  layers.sort((a, b) => a.pivot - b.pivot);
  const single = layers.length === 1;

  // Crop to the largest rectangle where every kept layer has data.
  const K = 4, BW = Math.floor(W / K), BH = Math.floor(H / K);
  const bad = new Uint8Array(BW * BH);
  for (let by = 0; by < BH; by++)
    for (let bx = 0; bx < BW; bx++) {
      let miss = 0;
      for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
        const p = (by * K + j) * W + bx * K + i;
        if (layers.some((l) => Number.isNaN(l.f[p]))) miss++;
      }
      bad[by * BW + bx] = miss > (K * K) / 4 ? 1 : 0;
    }
  const r = maxRect(bad, BW, BH);
  const crop =
    opts.crop !== false && r.area >= 0.25 * BW * BH ? { x: r.x * K, y: r.y * K, w: r.w * K, h: r.h * K } : { x: 0, y: 0, w: W, h: H };

  const colours = single ? [tintFor(layers[0].pivot)] : palette(layers.length);
  const sum = [0, 1, 2].map((c) => colours.reduce((s, col) => s + col[c], 0));
  const out = Buffer.alloc(crop.w * crop.h * 3);
  for (let y = 0; y < crop.h; y++)
    for (let x = 0; x < crop.w; x++) {
      const i = (crop.y + y) * W + crop.x + x;
      const o = (y * crop.w + x) * 3;
      if (single) {
        const v = layers[0].f[i];
        if (Number.isNaN(v)) continue; // stays black
        const hl = v * v * v; // highlights drift to white, mid-tones carry the tint
        for (let c = 0; c < 3; c++) out[o + c] = Math.round(255 * Math.min(1, colours[0][c] * v + (1 - colours[0][c]) * hl));
      } else {
        // where any filter has no data the mix would be a false colour (fringes along the edges): leave it black
        if (layers.some((l) => Number.isNaN(l.f[i]))) continue;
        for (let c = 0; c < 3; c++) {
          let acc = 0;
          for (let k = 0; k < layers.length; k++) acc += colours[k][c] * layers[k].f[i];
          out[o + c] = Math.round(255 * Math.min(1, acc / sum[c]));
        }
      }
    }

  const { data, info } = await sharp(out, { raw: { width: crop.w, height: crop.h, channels: 3 } })
    .resize({ width: Math.min(outWidth, crop.w), withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { body: data, width: info.width, height: info.height, filters: layers.map((l) => l.filter), mode: single ? "single" : "colour" };
}
