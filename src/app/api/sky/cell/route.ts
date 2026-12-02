import type { NextRequest } from "next/server";
import { getCellDetail } from "@/lib/data";

export async function GET(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "bad id" }, { status: 400 });
  const detail = await getCellDetail(id);
  if (!detail) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(detail, {
    headers: {
      "cache-control": "public, max-age=0, must-revalidate",
      // The cron renumbers cells, so the client adds the payload version (?v=) to the URL: a cached answer
      // always belongs to the numbering the client is using, and the CDN can keep it for a day.
      "cdn-cache-control": "public, s-maxage=86400",
    },
  });
}
