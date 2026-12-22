import "server-only";
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { BlobNotFoundError, head, put } from "@vercel/blob";
import puppeteer, { type Browser } from "puppeteer-core";
import sharp from "sharp";
import { printPixels, type Poster, type Side } from "@/lib/poster";
import { signPoster } from "@/lib/poster-sign";

/**
 * Turns a poster into the picture the printer works from. The drawing only exists in a browser, so a browser without a
 * window opens the same signed print page a person would, and photographs the sheet at the printer's resolution: what is
 * printed cannot drift from what was approved on the site.
 */

/** Bump when a design changes, or orders placed again would reuse the old file. */
const VERSION = 3;
/** Chrome on a developer's machine; on Vercel the browser comes from @sparticuz/chromium. */
const LOCAL = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"];

/** Unpacked once per machine: two requests at the same moment would otherwise start a half-written file. */
const shared = globalThis as typeof globalThis & { __chromium?: Promise<{ path: string; args: string[] }> };
function unpack() {
  shared.__chromium ??= import("@sparticuz/chromium").then(async ({ default: c }) => ({ path: await c.executablePath(), args: await puppeteer.defaultArgs({ args: c.args, headless: "shell" }) }));
  shared.__chromium.catch(() => (shared.__chromium = undefined));
  return shared.__chromium;
}

export async function openBrowser(): Promise<Browser> {
  if (process.env.VERCEL) {
    const { path, args } = await unpack();
    return puppeteer.launch({ args, executablePath: path, headless: "shell" });
  }
  const executablePath = LOCAL.find((p) => p && existsSync(p));
  if (!executablePath) throw new Error("No Chrome found: set CHROME_PATH.");
  return puppeteer.launch({ executablePath, headless: true, args: ["--hide-scrollbars", "--force-color-profile=srgb"] });
}

/** The print page, photographed. `origin` is where this site answers. */
export async function photograph(browser: Browser, code: string, poster: Poster, origin: string, side: Side = "front"): Promise<Buffer> {
  const { w, h, css } = printPixels(poster);
  const page = await browser.newPage();
  try {
    await page.emulateMediaType("print");
    await page.setViewport({ width: css.w, height: css.h, deviceScaleFactor: w / css.w });
    const res = await page.goto(`${origin}/poster/print?p=${code}&s=${signPoster(code)}${side === "front" ? "" : `&side=${side}`}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
    if (!res?.ok()) throw new Error(`the print page answered ${res?.status()}`);
    await page.waitForSelector('.sheet[data-ready="true"]', { timeout: 60_000 });
    const shot = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: css.w, height: css.h }, captureBeyondViewport: false });
    return await sharp(shot).removeAlpha().resize(w, h, { fit: "fill" }).withIccProfile("srgb").withMetadata({ density: 300 }).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer();
  } finally {
    await page.close();
  }
}

/** Address of the print file, made once and then kept. The name cannot be guessed from the order. */
export async function printFile(code: string, poster: Poster, origin: string, browser: () => Promise<Browser>, side: Side = "front"): Promise<string> {
  const key = process.env.CRON_SECRET;
  if (!key) throw new Error("CRON_SECRET is not set: print files cannot be named.");
  const name = `print/v${VERSION}/${createHmac("sha256", key).update(`print-file:${code}${side === "front" ? "" : `:${side}`}`).digest("hex").slice(0, 40)}.jpg`;
  try {
    return (await head(name)).url;
  } catch (e) {
    if (!(e instanceof BlobNotFoundError)) throw e;
  }
  const file = await photograph(await browser(), code, poster, origin, side);
  return (await put(name, file, { access: "public", contentType: "image/jpeg", allowOverwrite: true })).url;
}
