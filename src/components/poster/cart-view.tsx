"use client";

import { Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { CONTACT, decodePoster, DESIGNS, FRAMES, MAX_QTY, money, posterDate, PROMISE, SECOND, SELLER, SHIPPING, SIZES, totalOf } from "@/lib/poster";
import { setQty, useCart } from "./cart";
import { PosterPreview } from "./poster-preview";
import { Framed, outer, outside } from "./frame";

export function CartView({ test }: { test: boolean }) {
  const cart = useCart();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rows = cart.flatMap((l) => {
    const poster = decodePoster(l.code);
    return poster ? [{ ...l, poster }] : [];
  });
  const total = totalOf(rows);

  const checkout = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lines: rows.map(({ code, qty }) => ({ code, qty })) }) });
      const d = (await r.json()) as { url?: string; error?: string };
      if (!r.ok || !d.url) throw new Error(d.error);
      window.location.assign(d.url);
    } catch (e) {
      setError((e instanceof Error && e.message) || "The payment page could not be opened. Try again in a moment.");
      setBusy(false);
    }
  };

  if (!rows.length)
    return (
      <div className="py-10">
        <p className="text-fg-2">Your cart is empty.</p>
        <Link href="/poster" className="mt-6 inline-flex h-12 items-center rounded-full bg-fg px-7 text-sm font-medium text-ink transition hover:bg-gold">Make a poster</Link>
      </div>
    );

  const step = "flex h-9 w-9 items-center justify-center rounded-full border border-line-2 text-fg-2 transition hover:border-fg hover:text-fg disabled:opacity-30";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-20">
      <ul>
        {rows.map(({ code, qty, poster: p }, i) => (
          <li key={code} className="flex gap-5 border-t border-line py-6 last:border-b md:gap-7">
            <div className="shrink-0 self-start [--w:6.5rem] md:[--w:8.5rem]" style={{ "--mm": `calc(var(--w) / ${outer(p.size, p.frame).w})` } as CSSProperties}>
              <Framed size={p.size} frame={p.frame}><PosterPreview poster={p} px={256} className="block h-full w-full" /></Framed>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-light">{p.title || "The sky on your date"}</p>
              <p className="mt-1 text-sm text-fg-2">{p.place}, {posterDate(p)}</p>
              <p className="mt-1 text-sm text-muted">{SIZES[p.size].label}, {DESIGNS[p.design].label} design, {p.style === "night" ? "night" : "paper"} colours</p>
              <p className="mt-1 text-sm text-muted">{p.frame === "none" ? "No frame" : `${FRAMES[p.frame].label} frame, about ${outside(p.size, p.frame).in.join(" × ")} in outside`}</p>
              {total.rows[i].less > 0 && <p className="mt-1 text-sm text-gold">{total.rows[i].less === qty ? "25% off" : `25% off ${total.rows[i].less} of them`}</p>}
              <p className="mt-2 tabular-nums md:hidden">{money(total.rows[i].amount)}</p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button type="button" className={step} aria-label={qty === 1 ? "Remove from cart" : "One fewer"} onClick={() => setQty(code, qty - 1)}><Minus className="h-3.5 w-3.5" /></button>
                <span className="w-5 text-center tabular-nums" aria-label={`${qty} copies`}>{qty}</span>
                <button type="button" className={step} aria-label="One more" disabled={qty >= MAX_QTY} onClick={() => setQty(code, qty + 1)}><Plus className="h-3.5 w-3.5" /></button>
                <button type="button" className="ml-2 text-sm text-muted underline decoration-line-2 underline-offset-4 hover:text-fg" onClick={() => setQty(code, 0)}>Remove</button>
              </div>
            </div>
            <p className="hidden tabular-nums md:block">{money(total.rows[i].amount)}</p>
          </li>
        ))}
      </ul>

      <aside className="lg:sticky lg:top-28 lg:self-start">
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between text-fg-2"><dt>Posters</dt><dd className="tabular-nums">{money(total.list)}</dd></div>
          {total.saved > 0 && <div className="flex justify-between gap-6 text-gold"><dt>{SECOND.label}</dt><dd className="shrink-0 tabular-nums">−{money(total.saved)}</dd></div>}
          <div className="flex justify-between text-fg-2"><dt>{total.delivery.label}</dt><dd className="tabular-nums">{money(total.delivery.price)}</dd></div>
          {total.missing > 0 && <p className="rounded-md bg-white/[.05] px-3.5 py-2.5 text-gold">Add {money(total.missing)} more and delivery is free. A frame or a second poster does it.</p>}
          <div className="flex justify-between border-t border-line pt-4 text-lg"><dt>Total</dt><dd className="tabular-nums">{money(total.goods + total.delivery.price)}</dd></div>
        </dl>
        <button type="button" disabled={busy} onClick={checkout} className="mt-7 h-12 w-full rounded-full bg-fg text-sm font-medium text-ink transition hover:bg-gold disabled:opacity-60">
          {busy ? "Opening Stripe…" : "Checkout with Stripe"}
        </button>
        {test && <p className="mt-4 text-sm text-gold">Test mode: nobody is charged and nothing is printed.</p>}
        {error && <p role="alert" className="mt-4 text-sm text-ember">{error}</p>}
        <p className="mt-5 text-sm leading-relaxed text-muted">
          {PROMISE.time} by <span className="text-fg">{SELLER}</span>, the name you will see on the payment page. {PROMISE.replace}.
          Ships to {SHIPPING.where}. Your card details go to Stripe, never to this site.
          Questions? <a href={`mailto:${CONTACT}`} className="text-fg underline decoration-line-2 underline-offset-4 hover:text-gold">{CONTACT}</a>
        </p>
        <Link href="/poster" className="mt-5 inline-block text-sm text-fg-2 underline decoration-line-2 underline-offset-4 hover:text-gold">Make another poster</Link>
      </aside>
    </div>
  );
}
