/**
 * GET /api/cron/orders: sends paid orders to Printful (src/lib/orders.ts). The thank-you page calls it with
 * ?session= right after a payment; every 15 minutes (vercel.ts) it picks up whatever was missed, so an order is never
 * lost because someone closed the page or Printful was down. Protected by CRON_SECRET.
 */
import type { NextRequest } from "next/server";
import { sendOrders } from "@/lib/orders";
import { SITE_URL } from "@/lib/site";

export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "unauthorized" }, { status: 401 });
  const only = req.nextUrl.searchParams.get("session") ?? undefined;
  try {
    const orders = await sendOrders(process.env.VERCEL ? SITE_URL : req.nextUrl.origin, only);
    if (orders.length) console.log(`[orders] ${JSON.stringify(orders)}`);
    return Response.json({ ok: orders.every((o) => o.state !== "failed"), orders });
  } catch (e) {
    console.error("[orders]", e);
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
