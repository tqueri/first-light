import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Print files are only reachable through a signed link, which is written into the paid order. Without the signature
 * anyone could print any poster. Changing CRON_SECRET makes older links stop working.
 */
export function signPoster(code: string): string {
  const key = process.env.CRON_SECRET;
  if (!key) throw new Error("CRON_SECRET is not set: print links cannot be signed.");
  return createHmac("sha256", key).update(`poster-print:${code}`).digest("base64url").slice(0, 24);
}
export function posterSigned(code: string, sig: string): boolean {
  const a = Buffer.from(signPoster(code)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
