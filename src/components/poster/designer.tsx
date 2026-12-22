"use client";

import clsx from "clsx";
import { Play } from "lucide-react";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { prettyTarget } from "@/lib/format";
import { ABROAD, checkPoster, CONTACT, DESIGNS, designsOf, encodePoster, FRAMES, GIFTS, goesAround, isGift, LIMITS, MAX_CODE, money, posterPrice, printable, PROMISE, SECOND, SELLER, SHIPPING, SIZES, unprintable, zonedTime, type DesignKey, type FrameKey, type Poster, type ProductKey, type SizeKey, type StyleKey } from "@/lib/poster";
import type { ReplayPayload } from "@/lib/replay-shared";
import { CITIES } from "@/lib/tonight";
import { addToCart, useCart } from "./cart";
import { serif } from "./fonts";
import bottle from "../../../public/images/products/bottle-met.webp";
import card from "../../../public/images/products/card-birthday.webp";
import mug from "../../../public/images/products/mug-met.webp";
import met from "../../../public/images/posters/met.webp";
import { FrameArt, Framed, outside } from "./frame";
import { GiftGallery, type GiftView } from "./gift-picture";
import { IDEAS, ideaText, type Idea } from "./ideas";
import { LookUp, SkyTurn } from "./sky-view";
import { Room } from "./room";
import { Hung, PosterIdea, VIEWS, type View } from "./wall";

/** Webb's first pictures came out on 12 July 2022; before that its targets were mostly tests. */
const WEBB_FROM = Date.UTC(2022, 6, 12);

/** What each design is, in a few words. */
const ABOUT: Record<DesignKey, string> = {
  bold: "Your title, as large as it goes, across the edge of the sky.",
  atlas: "Rich and engraved, like a plate from an old star atlas.",
  dome: "The southern half of the sky, larger, with your words on the ground below.",
  full: "Stars from edge to edge, without a word.",
  simple: "A round sky and your words, only the essentials.",
};
/** The designs with room for the line about the Webb telescope. */
const WEBB_LINE = new Set<DesignKey>(["atlas", "simple"]);

/** What the sky can be put on. */
const PRODUCTS: { on: ProductKey; label: string; price: string; picture?: StaticImageData }[] = [
  { on: "poster", label: "Poster", price: `$${SIZES["12x18"].price / 100}, framed $${(SIZES["12x18"].price + FRAMES.black.price) / 100}` },
  { on: "mug", label: GIFTS.mug.label, price: `$${GIFTS.mug.price / 100}`, picture: mug },
  { on: "bottle", label: GIFTS.bottle.label, price: `$${GIFTS.bottle.price / 100}`, picture: bottle },
  { on: "card", label: GIFTS.card.label, price: `$${GIFTS.card.price / 100}`, picture: card },
];
/** The title each of them starts with. */
const EXAMPLE: Record<ProductKey, string> = { poster: "The night we met", mug: "The night we met", bottle: "The night we met", card: "Happy birthday" };
/** How many designs stand side by side. */
const COLUMNS: Record<number, string> = { 3: "grid-cols-3", 5: "grid-cols-5" };
const viewOf = (i: Idea) => VIEWS.find((v) => v.room === i.room) ?? VIEWS[0];

const HEAD = `${serif.variable} font-[family-name:var(--font-poster)] font-medium leading-[1.02] tracking-[-0.01em]`;

/** The opening film plays once per visit; the button brings it back. */
const FILM = "deepframe:poster-film";
function seenFilm() {
  try {
    return sessionStorage.getItem(FILM) === "1";
  } catch {
    return false;
  }
}

/** What was typed stays for this visit, so that a mug starts with the sky of the poster before it. */
const DRAFT = "deepframe:sky", TYPED = ["cityName", "placeText", "date", "time", "title", "note", "inside", "style"] as const;
type Draft = Partial<Record<(typeof TYPED)[number], string>>;
function lastDraft(): Draft {
  try {
    const x = JSON.parse(sessionStorage.getItem(DRAFT) ?? "{}") as Record<string, unknown> | null;
    return Object.fromEntries(TYPED.flatMap((k) => (typeof x?.[k] === "string" ? [[k, x[k]]] : [])));
  } catch {
    return {};
  }
}

const box = "w-full rounded-md border border-line-2 bg-ink px-3.5 text-[15px] text-fg placeholder:text-dim focus:border-gold focus:outline-none", field = `h-11 ${box}`;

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
  // the shop's links say what to make: ?on=mug, ?on=bottle, ?on=card, ?idea=birth or ?frame=none
  const params = useSearchParams(), idea = params.get("idea") ?? "", bare = params.get("frame") === "none";
  const on = useMemo<ProductKey>(() => {
    const asked = params.get("on");
    return isGift(asked) ? asked : "poster";
  }, [params]);
  const first = IDEAS.find((i) => i.id === idea);
  const [draft] = useState(lastDraft);
  const [cityName, setCityName] = useState(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return (CITIES.find((c) => c.name === draft.cityName) ?? CITIES.find((c) => c.tz === tz) ?? CITIES[0]).name;
  });
  const [placeText, setPlaceText] = useState(draft.placeText ?? "");
  const [date, setDate] = useState(draft.date ?? "2022-07-12");
  const [time, setTime] = useState(draft.time ?? "21:30");
  const [title, setTitle] = useState(first?.title || (draft.title === undefined || Object.values(EXAMPLE).includes(draft.title) ? EXAMPLE[on] : draft.title));
  const [note, setNote] = useState(first?.title ? first.note : (draft.note ?? ""));
  const [inside, setInside] = useState(draft.inside ?? "");
  const [style, setStyle] = useState<StyleKey>(first?.style ?? (draft.style === "paper" ? "paper" : "night"));
  const [design, setDesign] = useState<DesignKey>(first?.design ?? "bold");
  const [size, setSize] = useState<SizeKey>("12x18");
  const [frame, setFrame] = useState<FrameKey>(first?.frame ?? (bare ? "none" : "black"));
  const [view, setView] = useState<View>(first ? viewOf(first) : VIEWS[0]);
  const [giftView, setGiftView] = useState<GiftView>("front");
  const [names, setNames] = useState(true);
  const [webb, setWebb] = useState(true);
  const [log, setLog] = useState<ReplayPayload | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const cart = useCart(), gift = on !== "poster", around = goesAround(on);
  // a design that this product does not come in gives way to its first one, but is kept for the next product
  const choice = useMemo(() => designsOf(on), [on]), look: DesignKey = choice.includes(design) ? design : (choice[0] ?? "simple");
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT, JSON.stringify({ cityName, placeText, date, time, title, note, inside, style } satisfies Draft));
    } catch {
      // the next product then starts from the example
    }
  }, [cityName, placeText, date, time, title, note, inside, style]);

  const apply = (i: Idea) => {
    if (i.title) {
      setTitle(i.title);
      setNote(i.note);
    }
    setStyle(i.style);
    setFrame(i.frame);
    setDesign(i.design);
    setView(viewOf(i));
  };
  // this page is kept while the reader is elsewhere: another link from the shop finds it as it was left
  const [followed, setFollowed] = useState(`${idea}|${bare}`);
  if (followed !== `${idea}|${bare}`) {
    setFollowed(`${idea}|${bare}`);
    if (first) apply(first);
    else if (bare) setFrame("none");
  }
  // an example that nobody changed is not a wish: a birthday card does not start with the night we met
  const [made, setMade] = useState(on);
  if (made !== on) {
    setMade(on);
    setGiftView("front");
    if (title === EXAMPLE[made]) setTitle(EXAMPLE[on]);
  }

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
    () => t == null ? null : checkPoster({ t, tz: city.tz, lat: city.lat, lon: city.lon, ...(look === "full" && on === "poster" ? { place: city.name, title: "", note: "", webb: "" } : { place: printable(placeText).trim() || city.name, title: look === "full" ? "" : title, note: on === "card" ? inside : note, webb: webb && WEBB_LINE.has(look) ? target : "" }), style, size, names, frame, design: look, on }),
    [t, city, placeText, title, note, inside, style, size, names, webb, target, frame, look, on],
  );
  // the last good poster stays up while a date is being typed; a new date or place turns the sky to it
  const [shown, setShown] = useState<Poster | null>(poster);
  const [calm] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [film, setFilm] = useState<Poster | null>(() => (calm || gift || seenFilm() ? null : poster));
  const [turn, setTurn] = useState<{ from: Poster; to: Poster } | null>(null);
  if (poster && poster !== shown) {
    if (shown && !film && !calm && !gift && shown.on === "poster" && (poster.t !== shown.t || poster.lat !== shown.lat || poster.lon !== shown.lon)) setTurn({ from: shown, to: poster });
    setShown(poster);
  }
  const endFilm = useCallback(() => {
    setFilm(null);
    try {
      sessionStorage.setItem(FILM, "1");
    } catch {
      // it will play again next time
    }
  }, []);
  const endTurn = useCallback(() => setTurn(null), []);

  const add = () => {
    if (!poster) return setMessage("Choose a date between 1900 and 2099 first.");
    const code = encodePoster(poster);
    if (code.length > MAX_CODE) return setMessage(`That is a little too much text. Shorten the title or the ${around ? "place" : "message"}.`);
    setMessage(addToCart(code) ? "Added to your cart." : "Your cart is full. Order these first, then make more.");
  };
  // the place is on the back of every card
  const titled = around || look !== "full", placed = titled || on === "card", price = posterPrice({ size, frame: gift ? "none" : frame, on });
  const count = cart.reduce((n, l) => n + l.qty, 0);
  const left = unprintable(`${placed ? placeText : ""} ${titled ? title : ""} ${on === "card" ? inside : titled && !gift ? note : ""}`);

  const putOn = (what: ProductKey) => {
    setMessage(null);
    setTurn(null);
    if (film) endFilm();
    window.history.replaceState(null, "", what === "poster" ? "/poster" : `/poster?on=${what}`);
  };
  const startFrom = (i: Idea) => {
    apply(i);
    window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  const group = (label: string, children: ReactNode) => (
    <fieldset>
      <legend className="mb-2.5 text-sm text-fg-2">{label}</legend>
      {children}
    </fieldset>
  );
  const option = (on: boolean) => clsx("rounded-md border text-left text-sm transition", on ? "border-gold bg-white/[.04] text-fg" : "border-line-2 text-fg-2 hover:border-fg/60 hover:text-fg");
  const cm = (n: number) => +(n / 10).toFixed(1);

  return (
    <>
      <div className="mx-auto grid max-w-[1500px] gap-9 px-5 pt-20 md:px-8 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-14 lg:pt-[88px]">
        <section aria-label={gift ? `Your ${GIFTS[on].label.toLowerCase()}` : "Your poster"} className="min-w-0 lg:sticky lg:top-[88px] lg:self-start">
          {gift ? shown && <GiftGallery poster={shown} view={giftView} onView={setGiftView} /> : <>
          <div data-stage className="relative -mx-5 md:mx-0">
            {shown && <Hung poster={shown} view={view} still={!!film} over={turn && !film && <SkyTurn from={turn.from} to={turn.to} onDone={endTurn} />} className="aspect-[4/5] w-full md:aspect-auto md:h-[76svh] md:rounded-md lg:h-[calc(100svh-220px)] lg:min-h-[420px]" />}
            {shown && !film && (
              <button type="button" onClick={() => setFilm(shown)} className="absolute bottom-4 right-4 inline-flex h-11 items-center gap-2.5 rounded-full bg-ink/85 px-5 text-sm text-fg transition hover:bg-ink hover:text-gold">
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden /> What am I looking at?
              </button>
            )}
            {film && <LookUp poster={film} day={new Intl.DateTimeFormat("en-GB", { timeZone: film.tz, day: "numeric", month: "long", year: "numeric" }).format(film.t)} onDone={endFilm} />}
          </div>
          <div className="mt-4 flex flex-wrap items-start gap-x-2.5 gap-y-4 sm:gap-x-3">
            {shown && VIEWS.map((v) => (
              <button key={v.id} type="button" aria-pressed={view.id === v.id} onClick={() => setView(v)} className="group text-xs">
                <Hung poster={shown} view={v} idea className={clsx("h-[58px] w-[58px] rounded-md sm:h-[72px] sm:w-[72px] outline-offset-2 transition", view.id === v.id ? "outline-2 outline-gold" : "outline-1 outline-line-2 group-hover:outline-fg/60")} />
                <span className={clsx("mt-2 block w-[58px] text-center leading-tight sm:w-[72px]", view.id === v.id ? "text-fg" : "text-muted")}>{v.label}</span>
              </button>
            ))}
            <p className="text-xs leading-relaxed text-muted xl:ml-auto xl:max-w-[30ch] xl:text-right">Preview only: the faint “deepframe preview” marks are not printed. The rooms are illustrations, the poster is to scale.</p>
          </div>
          </>}
        </section>

        <div>
          <h1 className={clsx(HEAD, "text-[clamp(2.5rem,3.8vw,3.7rem)]")}>The sky on your date</h1>
          <p className="mt-4 text-[15px] leading-relaxed text-fg-2">
            {around
              ? `Stand at that place, at that minute, and turn around once: this is the sky you would have seen, from the horizon up. Every star, every planet and the Moon are where they really were, all the way around your ${on}.`
              : on === "card"
                ? "Lie on your back at that place, at that minute, and look up: this is what was above. For a birthday, take the day they were born. Every star, every planet and the Moon are where they really were, with your own words inside the card."
                : "Lie on your back at that place, at that minute, and look up: this is what was above you. Every star, every planet and the Moon are where they really were, on a poster made to order."}
          </p>

          <form className="mt-8 space-y-7" onSubmit={(e) => { e.preventDefault(); add(); }}>
            {group("Put it on", (
              <div className="grid grid-cols-2 gap-2.5">
                {PRODUCTS.map((x) => (
                  <button key={x.on} type="button" aria-pressed={on === x.on} onClick={() => putOn(x.on)} className={clsx(option(on === x.on), "flex items-center gap-3 p-2")}>
                    {x.picture
                      ? <Image src={x.picture} alt="" sizes="120px" className="h-[68px] w-[60px] shrink-0 rounded-[3px] object-cover object-[50%_50%]" />
                      : <span className="relative block h-[68px] w-[60px] shrink-0 rounded-[3px] bg-[#cbc1b2]"><Image src={met} alt="" sizes="60px" className="absolute inset-0 m-auto h-[80%] w-auto border-[3px] border-[#1c1d20] shadow-[0_3px_9px_rgb(0_0_0/.4)]" /></span>}
                    <span className="min-w-0">
                      <span className="block">{x.label}</span>
                      <span className="mt-0.5 block text-xs leading-snug tabular-nums text-muted">{x.price}</span>
                    </span>
                  </button>
                ))}
              </div>
            ))}

            {choice.length > 0 && group("Design", (
              <div className={clsx("grid gap-2", COLUMNS[choice.length])}>
                {choice.map((k) => (
                  <button key={k} type="button" aria-pressed={look === k} onClick={() => setDesign(k)} className={clsx(option(look === k), "px-1 pb-2 pt-2.5")}>
                    <span className={clsx("mx-auto block aspect-[2/3] overflow-hidden shadow-[0_0_0_1px_rgb(255_255_255/.14)]", gift ? "w-[52px] sm:w-[58px]" : "w-[74%]")}><PosterIdea style={style} design={k} /></span>
                    <span className="mt-2 block whitespace-nowrap text-center text-xs sm:text-sm">{DESIGNS[k].label}</span>
                  </button>
                ))}
                <p className="col-span-full mt-1 text-xs text-muted">{ABOUT[look]}</p>
              </div>
            ))}

            <div className="grid grid-cols-2 gap-x-3 gap-y-5">
              <label className="block text-sm text-fg-2"><span className="mb-2 block">Date</span>
                <input type="date" className={field} value={date} min="1900-01-01" max="2099-12-31" onChange={(e) => setDate(e.target.value)} required />
              </label>
              <label className="block text-sm text-fg-2"><span className="mb-2 block">Local time</span>
                <input type="time" className={field} value={time} onChange={(e) => setTime(e.target.value)} required />
              </label>
              <label className="block text-sm text-fg-2"><span className="mb-2 block">Nearest city</span>
                <select className={field} value={cityName} onChange={(e) => setCityName(e.target.value)}>
                  {[...CITIES].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.name}>{c.name}</option>)}
                </select>
              </label>
              {placed && <label className="block text-sm text-fg-2"><span className="mb-2 block">Place name to print</span>
                <input className={field} value={placeText} maxLength={LIMITS.place} placeholder={city.name} onChange={(e) => setPlaceText(e.target.value)} />
              </label>}
              {titled && <label className="col-span-2 block text-sm text-fg-2"><span className="mb-2 block">{on === "card" ? "Title on the front" : "Title"}</span>
                <input className={field} value={title} maxLength={LIMITS.title} onFocus={() => gift && setGiftView("front")} onChange={(e) => setTitle(e.target.value)} />
              </label>}
              {on === "card" && <label className="col-span-2 block text-sm text-fg-2"><span className="mb-2 flex justify-between gap-4"><span>Message inside (optional)</span><span className="tabular-nums text-muted">{inside.length} of {LIMITS.inside}</span></span>
                <textarea className={clsx(box, "block min-h-[7.5rem] resize-y py-2.5 leading-relaxed")} rows={5} value={inside} maxLength={LIMITS.inside} placeholder="Leave it empty to write in it by hand" onFocus={() => setGiftView("inside")} onChange={(e) => setInside(e.target.value)} />
              </label>}
              {titled && !gift && <label className="col-span-2 block text-sm text-fg-2"><span className="mb-2 block">Message (optional)</span>
                <input className={field} value={note} maxLength={LIMITS.note} placeholder="Names, a line from a song" onChange={(e) => setNote(e.target.value)} />
              </label>}
              {left && <p role="status" className="col-span-2 -mt-2 text-xs leading-relaxed text-gold">Left out, because we cannot print it: {left}. We can print ♥ ★ ✦ ☾ ∞</p>}
            </div>

            {group(on === "bottle" ? "Colour of the bottle" : "Colour", (
              <div className="grid grid-cols-2 gap-3">
                {([["night", on === "bottle" ? "Black" : "Night"], ["paper", around ? "White" : "Paper"]] as const).map(([v, name]) => (
                  <button key={v} type="button" aria-pressed={style === v} onClick={() => setStyle(v)} className={clsx(option(style === v), "flex items-center gap-3 p-2.5")}>
                    <span className="block h-12 w-8 shrink-0 overflow-hidden shadow-[0_0_0_1px_rgb(255_255_255/.14)]">{on === "bottle" ? <span className={clsx("flex h-full flex-col justify-center", v === "night" ? "bg-black" : "bg-white")}><span className={clsx("mt-1 block h-[24%]", v === "night" ? "bg-linear-to-t from-[#b7c8f8] via-[#4860b2] to-black" : "bg-linear-to-b from-[#182040] from-55% to-white")} /></span> : around ? <span className={clsx("flex h-full flex-col justify-end", v === "night" ? "bg-[#131d3a]" : "bg-white")}><span className={clsx("block h-[30%]", v === "night" ? "bg-[#04060b]" : "bg-[#182040]")} /></span> : <PosterIdea style={v} design={look} />}</span>
                    {name}
                  </button>
                ))}
              </div>
            ))}

            {!gift && group("Frame", (
              <div className="grid grid-cols-4 gap-2.5">
                {(Object.keys(FRAMES) as FrameKey[]).map((k) => (
                  <button key={k} type="button" aria-pressed={frame === k} onClick={() => { setFrame(k); if (k !== "none" && !SIZES[size].framed) setSize("12x18"); }} className={clsx(option(frame === k), "p-2")}>
                    <span className="relative block aspect-square w-full overflow-hidden rounded-[3px] bg-[#d9d1c3]">
                      <span className="absolute bottom-0 left-[22%] right-0 top-[22%] shadow-[0_0_10px_rgb(0_0_0/.45)]">
                        <span className={clsx("absolute inset-0", style === "night" ? "bg-[#0b1022]" : "bg-[#fbf8f1]")} />
                        {k !== "none" && <FrameArt w={200} h={200} frame={k} crop={58} />}
                      </span>
                    </span>
                    <span className="mt-2 block leading-tight">{FRAMES[k].label}</span>
                    <span className="mt-0.5 block text-xs tabular-nums text-muted">{FRAMES[k].price ? `+ $${FRAMES[k].price / 100}` : "Print only"}</span>
                  </button>
                ))}
              </div>
            ))}

            {!gift && group("Size", (
              <div className="grid grid-cols-2 gap-3">
                {(Object.keys(SIZES) as SizeKey[]).map((k) => (
                  <button key={k} type="button" aria-pressed={size === k} onClick={() => { setSize(k); if (!SIZES[k].framed) setFrame("none"); }} className={clsx(option(size === k), "px-3.5 py-3")}>
                    <span className="block">{k === "a3" ? "A3" : SIZES[k].label}</span>
                    <span className="mt-0.5 block text-xs tabular-nums text-muted">{cm(SIZES[k].w)} × {cm(SIZES[k].h)} cm, ${SIZES[k].price / 100}</span>
                  </button>
                ))}
                {!SIZES[size].framed && <p className="col-span-2 text-xs text-muted">A3 comes without a frame. Choose 12 × 18 in for a framed one.</p>}
                {frame !== "none" && <p className="col-span-2 text-xs tabular-nums text-muted">With the frame, about {outside(size, frame).in.join(" × ")} in ({outside(size, frame).cm.join(" × ")} cm) from edge to edge.</p>}
              </div>
            ))}

            <div className="space-y-3 text-sm text-fg-2">
              <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[#f2c46d]" checked={names} onChange={(e) => setNames(e.target.checked)} /> {titled ? "Print the constellations’ names" : "Draw the constellations’ lines"}</label>
              {!gift && target && WEBB_LINE.has(look) && <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[#f2c46d]" checked={webb} onChange={(e) => setWebb(e.target.checked)} /> Say what the Webb telescope was looking at that day</label>}
            </div>

            <div className="sticky bottom-0 z-10 -mx-5 border-t border-line bg-ink/95 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 backdrop-blur md:mx-0 md:px-0">
              <div className="flex items-center justify-between gap-4">
                <p>
                  <span className="block text-2xl font-light tabular-nums">{money(price)}</span>
                  <span className="mt-0.5 block text-xs text-muted">{on === "mug" ? "11 oz mug" : on === "bottle" ? "17 oz steel bottle" : on === "card" ? "4 × 6 in card and envelope" : frame === "none" ? "Print only" : `With ${FRAMES[frame].label.toLowerCase()} frame`}{price >= SHIPPING.freeFrom ? ", free delivery" : ", plus delivery"}</span>
                </p>
                <button type="submit" className="h-12 shrink-0 rounded-full bg-fg px-8 text-sm font-medium text-ink transition hover:bg-gold">Add to cart</button>
              </div>
              <p role="status" className="text-sm text-gold">{message && <span className="block pt-3">{message}{count > 0 && <> <Link href="/cart" className="underline underline-offset-4">View cart</Link></>}</span>}</p>
            </div>
          </form>

          <dl className="mt-8 space-y-4 border-t border-line pt-6 text-sm leading-relaxed">
            <div><dt className="text-fg">Made for you</dt><dd className="text-fg-2">{PROMISE.time} by {SELLER}. Please check the date and the words before you order.</dd></div>
            <div><dt className="text-fg">Delivery</dt><dd className="text-fg-2">To {SHIPPING.where}. {money(SHIPPING.price)} per order, and free from {money(SHIPPING.freeFrom)}, so always free with a framed poster.{on === "poster" && ` For an address in Canada, ${ABROAD.frame} Prints and black frames leave from Canada, with nothing to add.`}{on === "card" && ` Cards travel in a parcel of their own. For an address in Canada, ${ABROAD.card}`}{on === "bottle" && ` Bottles travel in a parcel of their own. For an address in Canada, ${ABROAD.bottle}`}</dd></div>
            {on === "mug"
              ? <div><dt className="text-fg">The mug</dt><dd className="text-fg-2">{GIFTS.mug.spec}, with a black rim and handle. 9.6 cm high and 8.3 cm wide.</dd></div>
              : on === "bottle"
              ? <div><dt className="text-fg">The bottle</dt><dd className="text-fg-2">{GIFTS.bottle.spec}, with a double wall and a cap that does not leak. It keeps drinks hot or cold for up to six hours. 27 cm high and 7 cm wide. Please wash it by hand, and keep it out of the microwave.</dd></div>
              : on === "card"
              ? <div><dt className="text-fg">The card</dt><dd className="text-fg-2">{GIFTS.card.spec}, on thick 350 g/m² paper. 10.2 × 15.2 cm when closed. The place, the minute and the coordinates are on the back, with a small square code that the printer needs.</dd></div>
              : <div><dt className="text-fg">One for each of you</dt><dd className="text-fg-2">{SECOND.label} in the same order.</dd></div>}
            <div><dt className="text-fg">If something is wrong</dt><dd className="text-fg-2">{PROMISE.replace}.</dd></div>
            <div><dt className="text-fg">Payment</dt><dd className="text-fg-2">By card on Stripe&apos;s page. This site never sees your card number.</dd></div>
            <div><dt className="text-fg">Questions</dt><dd className="text-fg-2">Write to <a href={`mailto:${CONTACT}`} className="text-fg underline decoration-line-2 underline-offset-4 hover:text-gold">{CONTACT}</a>.</dd></div>
          </dl>
        </div>
      </div>

      <section className="mx-auto max-w-[1500px] px-5 pt-20 md:px-8 lg:pt-28">
        <h2 className={clsx(HEAD, "text-[clamp(2.2rem,3.4vw,3.3rem)]")}>How to read your sky</h2>
        <dl className="mt-8 grid gap-x-10 gap-y-7 text-[15px] leading-relaxed md:grid-cols-3">
          {(around ? [
            ["The trees stand on your horizon", `A star just over them was low in the sky. The higher it is on the ${on}, the higher you had to look.`],
            [`Turn the ${on} to turn around`, on === "bottle" ? "The letters under the trees are the directions. Your words are in front, and what you find at the back was behind you." : "The letters under the trees are the directions. Your title is in front, the place and the minute are on the other side."],
            ["By day, too", "The same stars are up there at noon, hidden by sunlight. The dashed line is the path of the Sun among them."],
          ] : [
            ["The middle is straight up", "What sits in the centre of the circle was right above your head at that minute."],
            ["The edge is the horizon", "The ring is the skyline all around you. Stars near it were low, just over the roofs and trees."],
            ["East is on the left", "A map looks down at the ground, this looks up at the sky. Hold it over your head and the directions fall into place. By day the same stars are there, hidden by sunlight."],
          ]).map(([name, text]) => <div key={name}><dt className="text-lg font-light text-fg">{name}</dt><dd className="mt-2 text-fg-2">{text}</dd></div>)}
        </dl>
      </section>

      {gift ? <div className="pb-24" /> : <section className="mx-auto max-w-[1500px] px-5 pb-24 pt-20 md:px-8 lg:pt-28">
        <h2 className={clsx(HEAD, "text-[clamp(2.2rem,3.4vw,3.3rem)]")}>Whose sky will it be?</h2>
        <p className="mt-3 text-[15px] text-fg-2">Pick one to start from its look and words. Your date and place stay.</p>
        <ul className="mt-9 grid grid-cols-2 gap-x-4 gap-y-9 md:grid-cols-3 lg:grid-cols-5 lg:gap-x-5">
          {IDEAS.map((i) => (
            <li key={i.id} data-stage>
              <button type="button" onClick={() => startFrom(i)} className="group block w-full text-left">
                <Room room={i.room} sizes="(min-width: 1024px) 28vw, 70vw" className="relative aspect-[4/5] w-full rounded-md [--zoom:1.15]">
                  <Framed size="12x18" frame={i.frame}><Image src={i.picture} placeholder="blur" sizes="(min-width: 768px) 180px, 120px" alt={ideaText(i)} className="block h-full w-full" /></Framed>
                </Room>
                <span className="mt-3.5 block text-[15px] text-fg">{i.label}</span>
                <span className="mt-0.5 block text-sm text-muted group-hover:text-gold">Start from this one</span>
              </button>
            </li>
          ))}
        </ul>
      </section>}
    </>
  );
}
