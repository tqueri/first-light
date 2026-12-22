import { getReplay } from "@/lib/replay";

/** GET /api/replay: every public observation in time order (cached like /api/sky, refreshed by the daily cron). */
export async function GET() {
  return Response.json(await getReplay(), { headers: { "cache-control": "public, max-age=0, must-revalidate" } });
}
