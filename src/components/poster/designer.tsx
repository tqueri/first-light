"use client";

import clsx from "clsx";
import { Play } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { prettyTarget } from "@/lib/format";
import { checkPoster, CONTACT, DESIGNS, encodePoster, FRAMES, LIMITS, MAX_CODE, money, posterPrice, PROMISE, SECOND, SELLER, SHIPPING, SIZES, zonedTime, type DesignKey, type FrameKey, type Poster, type SizeKey, type StyleKey } from "@/lib/poster";
import type { ReplayPayload } from "@/lib/replay-shared";
import { CITIES } from "@/lib/tonight";
import { addToCart, useCart } from "./cart";
import { serif } from "./fonts";
import birth from "../../../public/images/posters/birth.webp";
import met from "../../../public/images/posters/met.webp";
import missed from "../../../public/images/posters/missed.webp";
import sky from "../../../public/images/posters/sky.webp";
import wedding from "../../../public/images/posters/wedding.webp";
import { FrameArt, Framed, outside } from "./frame";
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

const PICTURES = { birth, wedding, met, missed, sky };
/** Starting points: a look and words to change. The pictures in public/images/posters are real posters of these. */
const IDEAS: { id: keyof typeof PICTURES; label: string; title: string; note: string; style: StyleKey; design: DesignKey; frame: Exclude<FrameKey, "none">; view: View }[] = [
  { id: "birth", label: "A birth", title: "Hello, little one", note: "The sky at your very first breath", style: "paper", design: "bold", frame: "oak", view: VIEWS[2] },
  { id: "wedding", label: "A wedding", title: "We said yes", note: "And every star was there to see it", style: "night", design: "dome", frame: "black", view: VIEWS[0] },
  { id: "met", label: "The night you met", title: "The night we met", note: "", style: "night", design: "bold", frame: "oak", view: VIEWS[1] },
  { id: "missed", label: "Someone you miss", title: "Always up there", note: "Look up, and I am not so far", style: "night", design: "atlas", frame: "black", view: VIEWS[1] },
  { id: "sky", label: "Just the sky", title: "", note: "", style: "night", design: "full", frame: "white", view: VIEWS[0] },
];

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
  const [design, setDesign] = useState<DesignKey>("bold");
  const [size, setSize] = useState<SizeKey>("12x18");
  const [frame, setFrame] = useState<FrameKey>("black");
  const [view, setView] = useState<View>(VIEWS[0]);
  const [names, setNames] = useState(true);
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
    () => t == null ? null : checkPoster({ t, tz: city.tz, lat: city.lat, lon: city.lon, ...(design === "full" ? { place: city.name, title: "", note: "", webb: "" } : { place: placeText.trim() || city.name, title, note, webb: webb && WEBB_LINE.has(design) ? target : "" }), style, size, names, frame, design }),
    [t, city, placeText, title, note, style, size, names, webb, target, frame, design],
  );
  // the last good poster stays up while a date is being typed; a new date or place turns the sky to it
  const [shown, setShown] = useState<Poster | null>(poster);
  const [calm] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [film, setFilm] = useState<Poster | null>(() => (calm || seenFilm() ? null : poster));
  const [turn, setTurn] = useState<{ from: Poster; to: Poster } | null>(null);
  if (poster && poster !== shown) {
    if (shown && !film && !calm && (poster.t !== shown.t || poster.lat !== shown.lat || poster.lon !== shown.lon)) setTurn({ from: shown, to: poster });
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
    if (code.length > MAX_CODE) return setMessage("That is a little too much text for one poster. Shorten the title or the message.");
    setMessage(addToCart(code) ? "Added to your cart." : "Your cart is full. Order these first, then make more.");
  };
  const words = design !== "full";
  const count = cart.reduce((n, l) => n + l.qty, 0);

  const startFrom = (i: (typeof IDEAS)[number]) => {
    if (i.title) {
      setTitle(i.title);
      setNote(i.note);
    }
    setStyle(i.style);
    setFrame(i.frame);
    setDesign(i.design);
    setView(i.view);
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
        <section aria-label="Your poster" className="min-w-0 lg:sticky lg:top-[88px] lg:self-start">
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
        </section>

        <div>
          <h1 className={clsx(HEAD, "text-[clamp(2.5rem,3.8vw,3.7rem)]")}>The sky on your date</h1>
          <p className="mt-4 text-[15px] leading-relaxed text-fg-2">
            Lie on your back at that place, at that minute, and look up: this is what was above you. Every star, every
            planet and the Moon are where they really were, on a poster made to order.
          </p>

          <form className="mt-8 space-y-7" onSubmit={(e) => { e.preventDefault(); add(); }}>
            {group("Design", (
              <div className="grid grid-cols-5 gap-2">
                {(Object.keys(DESIGNS) as DesignKey[]).map((k) => (
                  <button key={k} type="button" aria-pressed={design === k} onClick={() => setDesign(k)} className={clsx(option(design === k), "px-1 pb-2 pt-2.5")}>
                    <span className="mx-auto block aspect-[2/3] w-[74%] overflow-hidden shadow-[0_0_0_1px_rgb(255_255_255/.14)]"><PosterIdea style={style} design={k} /></span>
                    <span className="mt-2 block whitespace-nowrap text-center text-xs sm:text-sm">{DESIGNS[k].label}</span>
                  </button>
                ))}
                <p className="col-span-5 mt-1 text-xs text-muted">{ABOUT[design]}</p>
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
              {words && <label className="block text-sm text-fg-2"><span className="mb-2 block">Place name to print</span>
                <input className={field} value={placeText} maxLength={LIMITS.place} placeholder={city.name} onChange={(e) => setPlaceText(e.target.value)} />
              </label>}
              {words && <label className="col-span-2 block text-sm text-fg-2"><span className="mb-2 block">Title</span>
                <input className={field} value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} />
              </label>}
              {words && <label className="col-span-2 block text-sm text-fg-2"><span className="mb-2 block">Message (optional)</span>
                <input className={field} value={note} maxLength={LIMITS.note} placeholder="Names, a line from a song" onChange={(e) => setNote(e.target.value)} />
              </label>}
            </div>

            {group("Colour", (
              <div className="grid grid-cols-2 gap-3">
                {([["night", "Night"], ["paper", "Paper"]] as const).map(([v, name]) => (
                  <button key={v} type="button" aria-pressed={style === v} onClick={() => setStyle(v)} className={clsx(option(style === v), "flex items-center gap-3 p-2.5")}>
                    <span className="block h-12 w-8 shrink-0 overflow-hidden shadow-[0_0_0_1px_rgb(255_255_255/.14)]"><PosterIdea style={v} design={design} /></span>
                    {name}
                  </button>
                ))}
              </div>
            ))}

            {group("Frame", (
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

            {group("Size", (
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
              <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[#f2c46d]" checked={names} onChange={(e) => setNames(e.target.checked)} /> {words ? "Print the constellations’ names" : "Draw the constellations’ lines"}</label>
              {target && WEBB_LINE.has(design) && <label className="flex items-center gap-3"><input type="checkbox" className="h-4 w-4 accent-[#f2c46d]" checked={webb} onChange={(e) => setWebb(e.target.checked)} /> Say what the Webb telescope was looking at that day</label>}
            </div>

            <div className="sticky bottom-0 z-10 -mx-5 border-t border-line bg-ink/95 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 backdrop-blur md:mx-0 md:px-0">
              <div className="flex items-center justify-between gap-4">
                <p>
                  <span className="block text-2xl font-light tabular-nums">{money(posterPrice({ size, frame }))}</span>
                  <span className="mt-0.5 block text-xs text-muted">{frame === "none" ? "Print only" : `With ${FRAMES[frame].label.toLowerCase()} frame`}{posterPrice({ size, frame }) >= SHIPPING.freeFrom ? ", free delivery" : ", plus delivery"}</span>
                </p>
                <button type="submit" className="h-12 shrink-0 rounded-full bg-fg px-8 text-sm font-medium text-ink transition hover:bg-gold">Add to cart</button>
              </div>
              <p role="status" className="text-sm text-gold">{message && <span className="block pt-3">{message}{count > 0 && <> <Link href="/cart" className="underline underline-offset-4">View cart</Link></>}</span>}</p>
            </div>
          </form>

          <dl className="mt-8 space-y-4 border-t border-line pt-6 text-sm leading-relaxed">
            <div><dt className="text-fg">Made for you</dt><dd className="text-fg-2">{PROMISE.time} by {SELLER}. Please check the date and the words before you order.</dd></div>
            <div><dt className="text-fg">Delivery</dt><dd className="text-fg-2">To {SHIPPING.where}. {money(SHIPPING.price)} per order, and free from {money(SHIPPING.freeFrom)}, so always free with a frame. Prints and black frames come from Canada; oak and white frames come from the United States, so for an address in Canada customs may ask for taxes at the door.</dd></div>
            <div><dt className="text-fg">One for each of you</dt><dd className="text-fg-2">{SECOND.label} in the same order.</dd></div>
            <div><dt className="text-fg">If something is wrong</dt><dd className="text-fg-2">{PROMISE.replace}.</dd></div>
            <div><dt className="text-fg">Payment</dt><dd className="text-fg-2">By card on Stripe&apos;s page. This site never sees your card number.</dd></div>
            <div><dt className="text-fg">Questions</dt><dd className="text-fg-2">Write to <a href={`mailto:${CONTACT}`} className="text-fg underline decoration-line-2 underline-offset-4 hover:text-gold">{CONTACT}</a>.</dd></div>
          </dl>
        </div>
      </div>

      <section className="mx-auto max-w-[1500px] px-5 pt-20 md:px-8 lg:pt-28">
        <h2 className={clsx(HEAD, "text-[clamp(2.2rem,3.4vw,3.3rem)]")}>How to read your sky</h2>
        <dl className="mt-8 grid gap-x-10 gap-y-7 text-[15px] leading-relaxed md:grid-cols-3">
          <div><dt className="text-lg font-light text-fg">The middle is straight up</dt><dd className="mt-2 text-fg-2">What sits in the centre of the circle was right above your head at that minute.</dd></div>
          <div><dt className="text-lg font-light text-fg">The edge is the horizon</dt><dd className="mt-2 text-fg-2">The ring is the skyline all around you. Stars near it were low, just over the roofs and trees.</dd></div>
          <div><dt className="text-lg font-light text-fg">East is on the left</dt><dd className="mt-2 text-fg-2">A map looks down at the ground, this looks up at the sky. Hold it over your head and the directions fall into place. By day the same stars are there, hidden by sunlight.</dd></div>
        </dl>
      </section>

      <section className="mx-auto max-w-[1500px] px-5 pb-24 pt-20 md:px-8 lg:pt-28">
        <h2 className={clsx(HEAD, "text-[clamp(2.2rem,3.4vw,3.3rem)]")}>Whose sky will it be?</h2>
        <p className="mt-3 text-[15px] text-fg-2">Pick one to start from its look and words. Your date and place stay.</p>
        <ul className="mt-9 grid grid-cols-2 gap-x-4 gap-y-9 md:grid-cols-3 lg:grid-cols-5 lg:gap-x-5">
          {IDEAS.map((i) => (
            <li key={i.id} data-stage>
              <button type="button" onClick={() => startFrom(i)} className="group block w-full text-left">
                <Room room={i.view.room!} sizes="(min-width: 1024px) 28vw, 70vw" className="relative aspect-[4/5] w-full rounded-md [--zoom:1.15]">
                  <Framed size="12x18" frame={i.frame}><Image src={PICTURES[i.id]} placeholder="blur" sizes="(min-width: 768px) 180px, 120px" alt={i.title ? `Star map poster titled ${i.title}` : "Poster with stars from edge to edge and no text"} className="block h-full w-full" /></Framed>
                </Room>
                <span className="mt-3.5 block text-[15px] text-fg">{i.label}</span>
                <span className="mt-0.5 block text-sm text-muted group-hover:text-gold">Start from this one</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
