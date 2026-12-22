import { type NextRequest } from "next/server";
import { decodePoster, MAX_CODE, sidesOf } from "@/lib/poster";
import { posterSigned } from "@/lib/poster-sign";
import { openBrowser, printFile } from "@/lib/print-file";
import { SITE_URL } from "@/lib/site";

export const maxDuration = 300;

/** GET /api/print-file?p=<code>&s=<signature>: the finished print file of a poster, or of one face of a card with &side=inside. Same signature as the print page. */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams.get("p"), s = req.nextUrl.searchParams.get("s");
  const poster = p && s && p.length <= MAX_CODE && posterSigned(p, s) ? decodePoster(p) : null;
  const face = poster && sidesOf(poster).find((f) => f.side === (req.nextUrl.searchParams.get("side") ?? "front"));
  if (!p || !poster || !face) return new Response("Not found", { status: 404 });
  let browser: ReturnType<typeof openBrowser> | null = null;
  const t0 = Date.now();
  try {
    const url = await printFile(p, poster, process.env.VERCEL ? SITE_URL : req.nextUrl.origin, () => (browser ??= openBrowser()), face.side);
    console.log(`[print-file] ${Date.now() - t0} ms${browser ? "" : " (kept)"}`);
    return Response.redirect(url, 302);
  } catch (e) {
    console.error("[print-file]", e);
    return new Response("The print file could not be made.", { status: 500 });
  } finally {
    await (browser as Promise<import("puppeteer-core").Browser> | null)?.then((b) => b.close()).catch(() => {});
  }
}
