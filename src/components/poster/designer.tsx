"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { prettyTarget } from "@/lib/format";
import { checkPoster, encodePoster, LIMITS, MAX_CODE, money, SELLER, SHIPPING, SIZES, zonedTime, type Poster, type SizeKey, type StyleKey } from "@/lib/poster";
import type { ReplayPayload } from "@/lib/replay-shared";
import { CITIES } from "@/lib/tonight";
import { addToCart, useCart } from "./cart";
import { PosterPreview } from "./poster-preview";

/** Webb's first pictures came out on 12 July 2022; before that its targets were mostly tests. */
const WEBB_FROM = Date.UTC(2022, 6, 12);

const field = "h-11 w-full rounded-md border border-line-2 bg-ink px-3.5 text-[15px] text-fg placeholder:text-dim focus:border-gold focus:outline-none";

/** The observation nearest to a moment, if there is one within half a day. */
function webbTarget(d: ReplayPayload | null, t: number): string {
  if (!d || t < WEBB_FROM) return "";
  const mjd = t / 86_400_000 + 40_587;
  let best = 0.5, name = "";
  for (const o of d.obs) {
    const gap = Math.abs(o[0] - mjd);
    if (gap < best) [best, name] = [gap, d.targets[o[5]]];
  }
  return name ? prettyTarget(name).slice(0, LIMITS.webb) : "";
}

export function PosterDesigner() {
  const [cityName, setCityName] = useState(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return (CITIES.find((c) => c.tz === tz) ?? CITIES[0]).name;
  });
  const [placeText, setPlaceText] = useState("");
  const [date, setDate] = useState("2022-07-12");
  const [time, setTime] = useState("21:30");
  const [title, setTitle] = useState("The night we met");
  const [note, setNote] = useState("");
  const [style, setStyle] = useState<StyleKey>("night");
  const [size, setSize] = useState<SizeKey>("12x18");
  const [names, setNames] = useState(false);
  const [webb, setWebb] = useState(true);
  const [log, setLog] = useState<ReplayPayload | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const cart = useCart();

  const city = CITIES.find((c) => c.name === cityName) ?? CITIES[0];
  const okDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= "1900-01-01" && date <= "2099-12-31" && /^\d{2}:\d{2}$/.test(time);
  const t = okDate ? zonedTime(date, time, city.tz) : null;
  const recent = t != null && t >= WEBB_FROM;
  useEffect(() => {
    if (!recent || log) return;
    const stop = new AbortController();
    // only a line of text depends on this, so a failure just leaves the line out
    fetch("/api/replay", { signal: stop.signal }).then((r) => (r.ok ? r.json() : null)).then(setLog, () => {});
    return () => stop.abort();
  }, [recent, log]);
  const target = useMemo(() => (t == null ? "" : webbTarget(log, t)), [log, t]);

  const poster: Poster | null = useMemo(
    () => t == null ? null : checkPoster({ t, tz: city.tz, lat: city.lat, lon: city.lon, place: placeText.trim() || city.name, title, note, style, size, names, webb: webb ? target : "" }),
    [t, city, placeText, title, note, style, size, names, webb, target],
  );
  // the last good poster stays up while a date is being typed
  const [shown, setShown] = useState<Poster | null>(poster);
  if (poster && poster !== shown) setShown(poster);

  const add = () => {
    if (!poster) return setMessage("Choose a date between 1900 and 2099 first.");
    const code = encodePoster(poster);
    if (code.length > MAX_CODE) return setMessage("That is a little too much text for one poster. Shorten the title or the message.");
    setMessage(addToCart(code) ? "Added to your cart." : "Your cart is full. Order these first, then make more.");
  };
  const count = cart.reduce((n, l) => n + l.qty, 0);

  const choice = <T extends string>(label: string, value: T, set: (v: T) => void, options: [T, string][]) => (
    <fieldset>
      <legend className="mb-2 text-sm text-fg-2">{label}</legend>
      <div className="flex gap-2">
        {options.map(([v, name]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => set(v)} className={clsx("h-11 flex-1 rounded-md border px-3 text-sm transition", value === v ? "border-gold text-fg" : "border-line-2 text-muted hover:border-fg hover:text-fg")}>
            {name}
          </button>
        ))}
      </div>
    </fieldset>
  );

  return (
    <div className="mx-auto grid max-w-[1400px] gap-10 px-5 pb-24 pt-24 md:px-8 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-16 lg:pt-28">
      <div className="lg:sticky lg:top-24 lg:self-start">
        {shown && <PosterPreview poster={shown} className="mx-auto max-h-[calc(100svh-160px)] w-auto max-w-full shadow-[0_30px_80px_rgb(0_0_0/.6)]" />}
        <p className="mt-4 text-center text-xs text-muted">Small preview. The printed poster is sharp and has no watermark.</p>
      </div>

      <div>
        <h1 className="display text-[clamp(2.2rem,3.6vw,3.4rem)]">The sky on your date</h1>
        <p className="mt-4 text-[15px] leading-relaxed text-fg-2">
          The real stars, planets and Moon over one place at one moment, printed for your wall. The stars are there by day
          too, so any hour works.
        </p>

        <form className="mt-9 space-y-6" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm text-fg-2"><span className="mb-2 block">Date</span>
              <input type="date" className={field} value={date} min="1900-01-01" max="2099-12-31" onChange={(e) => setDate(e.target.value)} required />
            </label>
            <label className="block text-sm text-fg-2"><span className="mb-2 block">Local time</span>
              <input type="time" className={field} value={time} onChange={(e) => setTime(e.target.value)} required />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm text-fg-2"><span className="mb-2 block">Nearest city</span>
              <select className={field} value={cityName} onChange={(e) => setCityName(e.target.value)}>
                {[...CITIES].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.name}>{c.name}</option>)}
              </select>
            </label>
            <label className="block text-sm text-fg-2"><span className="mb-2 block">Place name to print</span>
              <input className={field} value={placeText} maxLength={LIMITS.place} placeholder={city.name} onChange={(e) => setPlaceText(e.target.value)} />
            </label>
          </div>
          <label className="block text-sm text-fg-2"><span className="mb-2 block">Title</span>
            <input className={field} value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="block text-sm text-fg-2"><span className="mb-2 block">Message (optional)</span>
            <input className={field} value={note} maxLength={LIMITS.note} placeholder="Names, a line from a song" onChange={(e) => setNote(e.target.value)} />
          </label>
          {choice("Colour", style, setStyle, [["night", "Night"], ["paper", "Paper"]])}
          {choice("Size", size, setSize, Object.entries(SIZES).map(([k, s]) => [k as SizeKey, s.label]))}
          <div className="space-y-3 text-sm text-fg-2">
            <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[#f2c46d]" checked={names} onChange={(e) => setNames(e.target.checked)} /> Print the constellations&apos; names</label>
            {target && <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[#f2c46d]" checked={webb} onChange={(e) => setWebb(e.target.checked)} /> Say what the Webb telescope was looking at that day</label>}
          </div>

          <div className="border-t border-line pt-6">
            <p className="text-2xl font-light tabular-nums">{money(SIZES[size].price)}</p>
            <p className="mt-1 text-sm text-muted">Printed and shipped by {SELLER}. Ships to {SHIPPING.where}.</p>
            <div className="mt-5 flex flex-wrap items-center gap-4">
              <button type="submit" className="h-12 rounded-full bg-fg px-7 text-sm font-medium text-ink transition hover:bg-gold">Add to cart</button>
              {count > 0 && <Link href="/cart" className="text-sm text-fg underline decoration-line-2 underline-offset-4 hover:text-gold">View cart ({count})</Link>}
            </div>
            <p role="status" className="mt-3 min-h-5 text-sm text-gold">{message}</p>
          </div>
        </form>
      </div>
    </div>
  );
}
