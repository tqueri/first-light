import type Stripe from "stripe";
import { CURRENCY, decodePoster, MAX_CODE, MAX_LINES, MAX_QTY, posterDate, posterSpec, productName, SECOND, SHIPPING, totalOf, type Poster } from "@/lib/poster";
import { packLine } from "@/lib/order-line";
import { signPoster } from "@/lib/poster-sign";
import { SITE_URL } from "@/lib/site";
import { stripe } from "@/lib/stripe";

const fail = (error: string, status: number) => Response.json({ error }, { status });

/**
 * POST /api/checkout { lines: [{ code, qty }] } → { url } of a Stripe payment page.
 * There is no order table: the paid order in Stripe holds the address and, in its metadata, what to print (line_1, …,
 * read by src/lib/orders.ts, which sends it to the printer) and a signed print link for everything in it. Prices come from src/lib/poster.ts, never from the request.
 */
export async function POST(req: Request) {
  const client = stripe();
  if (!client) return fail("Orders are not open yet. Please come back soon.", 503);

  let body: { lines?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail("That cart could not be read.", 400);
  }
  const lines = body?.lines;
  if (!Array.isArray(lines) || !lines.length || lines.length > MAX_LINES) return fail("Your cart is empty or too full.", 400);

  const items: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
  const metadata: Record<string, string> = {};
  const cart: { poster: Poster; qty: number }[] = [];
  for (const [i, l] of lines.entries()) {
    const code: unknown = l?.code, qty: unknown = l?.qty;
    const p = typeof code === "string" && code.length <= MAX_CODE ? decodePoster(code) : null;
    if (!p || typeof code !== "string" || !Number.isInteger(qty) || (qty as number) < 1 || (qty as number) > MAX_QTY) return fail("Something in your cart could not be read. Remove it and make it again.", 400);
    cart.push({ poster: p, qty: qty as number });
    metadata[`line_${i + 1}`] = packLine(qty as number, code);
    metadata[`poster_${i + 1}`] = `${qty} × ${posterSpec(p)}`;
    // Stripe refuses a field of more than 500 characters. The link is only for people: the printer gets its files from the line above
    const link = `${SITE_URL}/poster/print?p=${code}&s=${signPoster(code)}`;
    if (link.length <= 500) metadata[`poster_${i + 1}_print`] = link;
  }

  const total = totalOf(cart);
  total.rows.forEach((r, i) => {
    const p = cart[i].poster, name = productName(p), description = `${p.place}, ${posterDate(p)}. ${posterSpec(p)}.`;
    const add = (quantity: number, unit_amount: number, more = "") => quantity && items.push({ quantity, price_data: { currency: CURRENCY, unit_amount, product_data: { name, description: description + more } } });
    add(r.qty - r.less, r.unit);
    add(r.less, r.lessUnit, ` ${SECOND.label}.`);
  });
  // the visitor comes back to the address they came from; print links always use the public one
  const origin = new URL(req.url).origin;
  try {
    const session = await client.checkout.sessions.create({
      mode: "payment",
      line_items: items,
      shipping_address_collection: { allowed_countries: [...SHIPPING.countries] },
      shipping_options: [{ shipping_rate_data: { type: "fixed_amount", display_name: total.delivery.label, fixed_amount: { amount: total.delivery.price, currency: CURRENCY } } }],
      payment_intent_data: { description: "deepframe star maps", metadata },
      metadata,
      success_url: `${origin}/poster/thanks?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/cart`,
    });
    if (!session.url) throw new Error("Stripe returned no address");
    return Response.json({ url: session.url });
  } catch (e) {
    console.error("checkout failed:", e instanceof Error ? e.message : e);
    return fail("The payment page could not be opened. Try again in a moment.", 502);
  }
}
