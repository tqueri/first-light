import { getSkyPayload } from "@/lib/data";

export async function GET() {
  const payload = await getSkyPayload();
  return Response.json(payload, {
    // Browsers must check back every time (cheap with the ETag): with a stale-while-revalidate window they
    // would show yesterday's sky, and "What's new", on the first visit of the day. The CDN copy is
    // managed by Next's cache (cacheLife + the cron's tag expiry).
    headers: { "cache-control": "public, max-age=0, must-revalidate" },
  });
}
