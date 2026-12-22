"use client";

import { Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { ABROAD, checkPoster, CONTACT, decodePoster, DESIGNS, encodePoster, FRAMES, GIFTS, MAX_LINES, MAX_QTY, money, posterDate, PROMISE, SECOND, SELLER, SHIPPING, SIZES, totalOf, type GiftKey, type Poster } from "@/lib/poster";
import { addToCart, setQty, useCart } from "./cart";
import { GiftPicture, useArt } from "./gift-picture";
import { PosterPreview, previewText } from "./poster-preview";
import { Framed, outer, outside } from "./frame";

function GiftThumb({ poster, on, className }: { poster: Poster; on: GiftKey; className: string }) {
  const [art, drawing] = useArt(poster, 1000);
  return <><GiftPicture art={art} on={on} style={poster.style} label={`${previewText(poster)}, on a ${GIFTS[on].label.toLowerCase()}`} className={className} />{drawing}</>;
}
/** What it is, to check before paying: the message of a card word for word. */
const line = (p: Poster) => (p.on === "mug" ? [GIFTS.mug.spec, p.style === "night" ? "Night sky" : "White sky"] : p.on === "bottle" ? [GIFTS.bottle.spec, p.style === "night" ? "Black bottle" : "White bottle"] : p.on === "card" ? [GIFTS.card.spec, `${DESIGNS[p.design].label} design, ${p.style === "night" ? "night" : "paper"} colours`, p.note ? `Inside: ${p.note}` : "Blank inside"] : [`${SIZES[p.size].label}, ${DESIGNS[p.design].label} design, ${p.style === "night" ? "night" : "paper"} colours`, p.frame === "none" ? "No frame" : `${FRAMES[p.frame].label} frame, about ${outside(p.size, p.frame).in.join(" × ")} in outside`]);

export function CartView({ test }: { test: boolean }) {
  const cart = useCart();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rows = cart.flatMap((l) => {
    const poster = decodePoster(l.code);
    return poster ? [{ ...l, poster }] : [];
  });
  const total = totalOf(rows);
  // the address is only asked on the payment page: what customs may add in Canada is said before it
  const cards = rows.reduce((n, r) => n + (r.poster.on === "card" ? r.qty : 0), 0);
  const abroad = [rows.some((r) => r.poster.on === "bottle") && ABROAD.bottle, rows.some((r) => r.poster.frame === "oak" || r.poster.frame === "white") && ABROAD.frame, cards > 1 && ABROAD.card].filter((s) => s !== false);
  // the first sky of the cart that is not on a mug yet, or on a card
  const sameSky = (a: Poster, b: Poster) => a.t === b.t && a.lat === b.lat && a.lon === b.lon;
  const offers = rows.length >= MAX_LINES ? [] : (["mug", "card"] as const).flatMap((on) => {
    const bare = rows.find((r) => r.poster.on === "poster" && !rows.some((x) => x.poster.on === on && sameSky(x.poster, r.poster)))?.poster;
    // the line under a poster's title is not a letter: the card is left blank, to be written by hand
    const poster = bare ? checkPoster({ ...bare, on, note: "" }) : null;
    return poster ? [{ on, poster, code: encodePoster(poster) }] : [];
  });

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
        <Link href="/shop" className="mt-6 inline-flex h-12 items-center rounded-full bg-fg px-7 text-sm font-medium text-ink transition hover:bg-gold">See the shop</Link>
      </div>
    );

  const step = "flex h-9 w-9 items-center justify-center rounded-full border border-line-2 text-fg-2 transition hover:border-fg hover:text-fg disabled:opacity-30";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-20">
      <div>
      <ul>
        {rows.map(({ code, qty, poster: p }, i) => (
          <li key={code} className="flex gap-5 border-t border-line py-6 last:border-b md:gap-7">
            {p.on !== "poster" ? <GiftThumb poster={p} on={p.on} className="relative h-[6.5rem] w-[6.5rem] shrink-0 rounded-md md:h-[8.5rem] md:w-[8.5rem]" /> : <div className="shrink-0 self-start [--w:6.5rem] md:[--w:8.5rem]" style={{ "--mm": `calc(var(--w) / ${outer(p.size, p.frame).w})` } as CSSProperties}>
              <Framed size={p.size} frame={p.frame}><PosterPreview poster={p} px={256} className="block h-full w-full" /></Framed>
            </div>}
            <div className="min-w-0 flex-1">
              <p className="text-lg font-light">{p.title || "The sky on your date"}{p.on !== "poster" && <span className="text-muted">, {GIFTS[p.on].label.toLowerCase()}</span>}</p>
              <p className="mt-1 text-sm text-fg-2">{p.place}, {posterDate(p)}</p>
              {line(p).map((text) => <p key={text} className="mt-1 whitespace-pre-line break-words text-sm text-muted">{text}</p>)}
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
      {offers.map(({ on, poster, code }) => (
        <div key={on} className="mt-4 flex items-center gap-5 rounded-md bg-white/[.04] p-3 pr-5 first-of-type:mt-8">
          <GiftThumb poster={poster} on={on} className="relative h-24 w-24 shrink-0 rounded" />
          <div className="min-w-0 flex-1 sm:flex sm:items-center sm:justify-between sm:gap-6">
            <p className="text-sm leading-relaxed text-fg-2"><span className="block text-base text-fg">{on === "mug" ? "The same sky on a mug" : "A card to go with it"}</span>{on === "mug" ? `${poster.title || poster.place}, all around the horizon.` : "The same sky in front, blank inside for your own words."} {money(GIFTS[on].price)}{total.missing > 0 && total.missing <= GIFTS[on].price ? ", and delivery is free" : ""}.</p>
            <button type="button" onClick={() => addToCart(code)} className="mt-3 h-10 shrink-0 rounded-full border border-line-2 px-5 text-sm text-fg transition hover:border-gold hover:text-gold sm:mt-0">Add the {GIFTS[on].label.toLowerCase()}</button>
          </div>
        </div>
      ))}
      </div>

      <aside className="lg:sticky lg:top-28 lg:self-start">
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between text-fg-2"><dt>Subtotal</dt><dd className="tabular-nums">{money(total.list)}</dd></div>
          {total.saved > 0 && <div className="flex justify-between gap-6 text-gold"><dt>{SECOND.label}</dt><dd className="shrink-0 tabular-nums">−{money(total.saved)}</dd></div>}
          <div className="flex justify-between text-fg-2"><dt>{total.delivery.label}</dt><dd className="tabular-nums">{money(total.delivery.price)}</dd></div>
          {total.missing > 0 && <p className="rounded-md bg-white/[.05] px-3.5 py-2.5 text-gold">Add {money(total.missing)} more and delivery is free.</p>}
          <div className="flex justify-between border-t border-line pt-4 text-lg"><dt>Total</dt><dd className="tabular-nums">{money(total.goods + total.delivery.price)}</dd></div>
        </dl>
        <button type="button" disabled={busy} onClick={checkout} className="mt-7 h-12 w-full rounded-full bg-fg text-sm font-medium text-ink transition hover:bg-gold disabled:opacity-60">
          {busy ? "Opening Stripe…" : "Checkout with Stripe"}
        </button>
        {abroad.map((text) => <p key={text} className="mt-4 text-sm leading-relaxed text-fg-2">For an address in Canada, {text}</p>)}
        {test && <p className="mt-4 text-sm text-gold">Test mode: nobody is charged and nothing is printed.</p>}
        {error && <p role="alert" className="mt-4 text-sm text-ember">{error}</p>}
        <p className="mt-5 text-sm leading-relaxed text-muted">
          {PROMISE.time} by <span className="text-fg">{SELLER}</span>, the name you will see on the payment page. {PROMISE.replace}.
          Ships to {SHIPPING.where}. Your card details go to Stripe, never to this site.
          Questions? <a href={`mailto:${CONTACT}`} className="text-fg underline decoration-line-2 underline-offset-4 hover:text-gold">{CONTACT}</a>
        </p>
        <Link href="/shop" className="mt-5 inline-block text-sm text-fg-2 underline decoration-line-2 underline-offset-4 hover:text-gold">Back to the shop</Link>
      </aside>
    </div>
  );
}
