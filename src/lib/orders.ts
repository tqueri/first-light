import "server-only";
import { createHash } from "node:crypto";
import type { Browser } from "puppeteer-core";
import type Stripe from "stripe";
import { unpackLines } from "@/lib/order-line";
import { CONTACT, CURRENCY, posterPrice, posterSpec, SELLER, sidesOf, totalOf, variantOf } from "@/lib/poster";
import { openBrowser, printFile } from "@/lib/print-file";
import { createOrder, findOrder, printfulReady, type NewOrder } from "@/lib/printful";
import { stripe, stripeIsTest } from "@/lib/stripe";

/**
 * From a paid Stripe order to an order at Printful. Stripe is the only order book: what was bought is written in the
 * payment's metadata (api/checkout), and the Printful number is written back there. Everything can run twice without
 * harm: a payment that already has its Printful order is left alone.
 */

/**
 * Printful is paid by the shop, so a pretend payment must never print anything: with Stripe's test key orders only
 * become drafts, and only for the shop's own people (SHOP_TEST_BUYERS: e-mail addresses, or the part before the @).
 * With the live key they stay drafts too until PRINTFUL_CONFIRM=1.
 */
const mayConfirm = () => !stripeIsTest() && process.env.PRINTFUL_CONFIRM === "1";
function ownPeople(email: string | null | undefined): boolean {
  const list = (process.env.SHOP_TEST_BUYERS ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean), who = (email ?? "").toLowerCase();
  return !!who && (list.includes(who) || list.includes(who.split("@")[0]));
}

export type Sent = { session: string; state: "sent" | "already" | "skipped" | "failed"; detail: string };

/** Printful takes at most 32 letters, digits, dashes and underscores. */
const orderNumber = (payment: string) => (/^[\w-]{1,32}$/.test(payment) ? payment : createHash("sha256").update(payment).digest("hex").slice(0, 32));
const dollars = (cents: number) => (cents / 100).toFixed(2);

async function send(client: Stripe, s: Stripe.Checkout.Session, origin: string, browser: () => Promise<Browser>): Promise<Sent> {
  const done = (state: Sent["state"], detail: string): Sent => ({ session: s.id, state, detail });
  if (s.payment_status !== "paid") return done("skipped", "not paid");
  if (s.metadata?.printful) return done("already", s.metadata.printful);
  const lines = unpackLines(s.metadata);
  if (!lines.length) return done("skipped", "nothing to print");
  if (stripeIsTest() && !ownPeople(s.customer_details?.email)) return done("skipped", "a test payment by someone else");
  const payment = typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? s.id);
  const note = async (metadata: Record<string, string>) => {
    await client.checkout.sessions.update(s.id, { metadata });
    if (payment !== s.id) await client.paymentIntents.update(payment, { metadata });
  };
  try {
    let order = await findOrder(orderNumber(payment));
    if (!order) {
      const charge = payment === s.id ? null : (await client.paymentIntents.retrieve(payment, { expand: ["latest_charge"] })).latest_charge;
      if (charge && typeof charge !== "string" && charge.amount_refunded > 0) return done("skipped", "refunded");
      const to = s.collected_information?.shipping_details, a = to?.address;
      if (!to || !a?.line1 || !a.city || !a.country || !a.postal_code) throw new Error("the order has no complete address");
      const items: NewOrder["items"] = [];
      for (const l of lines) {
        const files: NewOrder["items"][number]["files"] = [];
        for (const { side, place } of sidesOf(l.poster)) files.push({ type: place, url: await printFile(l.code, l.poster, origin, browser, side) });
        items.push({
          external_id: `line-${l.n}`, variant_id: variantOf(l.poster), quantity: l.qty, retail_price: dollars(posterPrice(l.poster)),
          name: `${l.poster.title || l.poster.place}: ${posterSpec(l.poster)}`,
          files,
        });
      }
      order = await createOrder({
        external_id: orderNumber(payment),
        recipient: {
          name: to.name, address1: a.line1, address2: a.line2 ?? undefined, city: a.city, state_code: a.state ?? undefined, country_code: a.country, zip: a.postal_code,
          email: s.customer_details?.email ?? undefined, phone: s.customer_details?.phone ?? undefined,
        },
        items,
        // the list prices of the lines above, and what our own reduction took off them
        retail_costs: { currency: CURRENCY.toUpperCase(), subtotal: dollars(totalOf(lines).list), shipping: dollars(s.shipping_cost?.amount_total ?? 0), discount: dollars(Math.max(0, totalOf(lines).list - (s.amount_subtotal ?? 0)) + (s.total_details?.amount_discount ?? 0)), tax: dollars(s.total_details?.amount_tax ?? 0) },
        packing_slip: { email: CONTACT, store_name: SELLER, message: `Made for you by ${SELLER}. If anything is wrong, write to ${CONTACT} and we replace it for free.` },
      }, mayConfirm());
    }
    await note({ printful: String(order.id), printful_status: order.status, printful_error: "" });
    return done("sent", `${order.id} (${order.status}${order.costs?.total ? `, costs ${order.costs.total} ${order.costs.currency}` : ""})`);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    // where the seller looks anyway: on the payment in Stripe
    await note({ printful_error: why.slice(0, 480) }).catch(() => {});
    return done("failed", why);
  }
}

/** Sends one paid order, or every paid order of the last days that Printful does not have yet. */
export async function sendOrders(origin: string, only?: string, client = stripe()): Promise<Sent[]> {
  if (!client || !printfulReady()) return [];
  let browser: Promise<Browser> | null = null;
  const open = () => (browser ??= openBrowser());
  const out: Sent[] = [], stop = Date.now() + 200_000;
  try {
    if (only) return [await send(client, await client.checkout.sessions.retrieve(only), origin, open)];
    const since = Math.floor(Date.now() / 1000) - 3 * 86_400;
    for await (const s of client.checkout.sessions.list({ status: "complete", created: { gte: since }, limit: 100 })) {
      // other things may be sold with the same Stripe account
      if (s.metadata?.line_1 && !s.metadata.printful) out.push(await send(client, s, origin, open));
      if (Date.now() > stop) break;
    }
    return out;
  } finally {
    await (browser as Promise<Browser> | null)?.then((b) => b.close()).catch(() => {});
  }
}
