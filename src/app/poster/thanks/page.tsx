import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { after } from "next/server";
import { Suspense } from "react";
import { EmptyCart } from "@/components/poster/client-only";
import { CONTACT, PROMISE, SELLER } from "@/lib/poster";
import { SITE_URL } from "@/lib/site";
import { stripe } from "@/lib/stripe";

export const metadata: Metadata = { title: "Your order", robots: { index: false } };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default function ThanksPage({ searchParams }: { searchParams: SP }) {
  return (
    <div className="mx-auto min-h-[70svh] max-w-[1200px] px-5 pb-24 pt-28 md:px-8 md:pt-40">
      <Suspense fallback={<p className="text-muted">Checking your payment…</p>}>
        <Result searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function paid(id: unknown): Promise<boolean> {
  const client = stripe();
  if (!client || typeof id !== "string" || !/^cs_[A-Za-z0-9_]{10,200}$/.test(id)) return false;
  try {
    return (await client.checkout.sessions.retrieve(id)).payment_status === "paid";
  } catch {
    return false;
  }
}

/** Hands the order to the printer once the page is out. If this fails, /api/cron/orders finds the order later. */
async function print(id: string, origin: string) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return;
  await fetch(`${origin}/api/cron/orders?session=${id}`, { headers: { authorization: `Bearer ${secret}` }, cache: "no-store", signal: AbortSignal.timeout(280_000) }).catch((e) => console.error("[thanks]", e));
}

async function Result({ searchParams }: { searchParams: SP }) {
  const id = (await searchParams).session_id, ok = await paid(id), host = (await headers()).get("host");
  if (ok) after(() => print(String(id), process.env.VERCEL ? SITE_URL : `http://${host}`));
  return (
    <>
      {ok && <EmptyCart />}
      <h1 className="display max-w-[16ch] text-[clamp(2.2rem,4.4vw,4.2rem)]">{ok ? "Thank you. Your sky is on its way to the printer." : "We could not confirm this payment."}</h1>
      <p className="mt-8 max-w-[56ch] leading-relaxed text-fg-2">
        {ok
          ? `${PROMISE.time} by ${SELLER}, to the address you gave. ${PROMISE.replace}.`
          : "If you finished paying, the order is safe with Stripe. If you did not, nothing was charged and your cart is still there."}
      </p>
      <p className="mt-4 text-fg-2">Anything to ask or change? Write to <a href={`mailto:${CONTACT}`} className="text-fg underline decoration-line-2 underline-offset-4 hover:text-gold">{CONTACT}</a>.</p>
      <Link href={ok ? "/tonight" : "/cart"} className="mt-10 inline-flex h-12 items-center rounded-full bg-fg px-7 text-sm font-medium text-ink transition hover:bg-gold">
        {ok ? "See the sky tonight" : "Back to your cart"}
      </Link>
    </>
  );
}
