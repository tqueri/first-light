"use client";

import { Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { decodePoster, MAX_QTY, money, posterDate, SELLER, SHIPPING, SIZES } from "@/lib/poster";
import { setQty, useCart } from "./cart";
import { PosterPreview } from "./poster-preview";

export function CartView({ test }: { test: boolean }) {
  const cart = useCart();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rows = cart.flatMap((l) => {
    const poster = decodePoster(l.code);
    return poster ? [{ ...l, poster }] : [];
  });
  const total = rows.reduce((n, r) => n + r.qty * SIZES[r.poster.size].price, 0);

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
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-20">
      <ul>
        {rows.map(({ code, qty, poster: p }) => (
          <li key={code} className="flex gap-5 border-t border-line py-6 last:border-b md:gap-7">
            <PosterPreview poster={p} px={256} className="h-auto w-24 shrink-0 self-start md:w-32" />
            <div className="min-w-0 flex-1">
              <p className="text-lg font-light">{p.title || "The sky on your date"}</p>
              <p className="mt-1 text-sm text-fg-2">{p.place}, {posterDate(p)}</p>
              <p className="mt-1 text-sm text-muted">{SIZES[p.size].label}, {p.style === "night" ? "night" : "paper"} colours</p>
              <div className="mt-4 flex items-center gap-3">
                <button type="button" className={step} aria-label={qty === 1 ? "Remove from cart" : "One fewer"} onClick={() => setQty(code, qty - 1)}><Minus className="h-3.5 w-3.5" /></button>
                <span className="w-5 text-center tabular-nums" aria-label={`${qty} copies`}>{qty}</span>
                <button type="button" className={step} aria-label="One more" disabled={qty >= MAX_QTY} onClick={() => setQty(code, qty + 1)}><Plus className="h-3.5 w-3.5" /></button>
                <button type="button" className="ml-2 text-sm text-muted underline decoration-line-2 underline-offset-4 hover:text-fg" onClick={() => setQty(code, 0)}>Remove</button>
              </div>
            </div>
            <p className="tabular-nums">{money(qty * SIZES[p.size].price)}</p>
          </li>
        ))}
      </ul>

      <aside className="lg:sticky lg:top-28 lg:self-start">
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between text-fg-2"><dt>Posters</dt><dd className="tabular-nums">{money(total)}</dd></div>
          <div className="flex justify-between text-fg-2"><dt>{SHIPPING.label}</dt><dd className="tabular-nums">{money(SHIPPING.price)}</dd></div>
          <div className="flex justify-between border-t border-line pt-4 text-lg"><dt>Total</dt><dd className="tabular-nums">{money(total + SHIPPING.price)}</dd></div>
        </dl>
        <button type="button" disabled={busy} onClick={checkout} className="mt-7 h-12 w-full rounded-full bg-fg text-sm font-medium text-ink transition hover:bg-gold disabled:opacity-60">
          {busy ? "Opening Stripe…" : "Checkout with Stripe"}
        </button>
        {test && <p className="mt-4 text-sm text-gold">Test mode: nobody is charged and nothing is printed.</p>}
        {error && <p role="alert" className="mt-4 text-sm text-ember">{error}</p>}
        <p className="mt-5 text-sm leading-relaxed text-muted">
          Sold, printed and shipped by <span className="text-fg">{SELLER}</span>, the name you will see on the payment page.
          Ships to {SHIPPING.where}. Your card details go to Stripe, never to this site.
        </p>
        <Link href="/poster" className="mt-5 inline-block text-sm text-fg-2 underline decoration-line-2 underline-offset-4 hover:text-gold">Make another poster</Link>
      </aside>
    </div>
  );
}
