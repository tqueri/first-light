"use client";

import clsx from "clsx";
import { Observer } from "astronomy-engine";
import { LocateFixed, Minus, Pause, Play, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { altAz, CITIES, compass, computeNight, DEEP, moonName, skyEvents, where, type Night, type Place, type Sight, type SkyEvent } from "@/lib/tonight";
import { createSky, type SkyView } from "./engine";

const KEY = "deepframe:place";
const MIN = 60_000;
const GROUPS = [
  { how: "eye", title: "With just your eyes" },
  { how: "binoculars", title: "With binoculars" },
  { how: "telescope", title: "With a small telescope" },
] as const;

function firstPlace(): Place {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null") as Place | null;
    if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && new Intl.DateTimeFormat("en", { timeZone: p.tz })) return p;
  } catch {
    // nothing saved, or storage is blocked
  }
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = (z: string) => new Intl.DateTimeFormat("en", { timeZone: z, timeZoneName: "longOffset" }).formatToParts().find((x) => x.type === "timeZoneName")?.value;
  return CITIES.find((c) => c.tz === tz) ?? CITIES.find((c) => offset(c.tz) === offset(tz)) ?? CITIES[0];
}

/** Now, if it is already dark; otherwise an hour and a half after sunset, when the stars are out. */
function openingTime(n: Night, now: number) {
  if (n.kind !== "night" || now > n.start + 60 * MIN) return Math.max(n.start, Math.min(now, n.end));
  return Math.min(n.start + 90 * MIN, (n.start + n.end) / 2);
}

/** Which way to look first: the brightest thing that is up and not too high, or else towards the Sun's side of the sky. */
function firstLook(p: Place, n: Night, t: number): [number, number] {
  const obs = new Observer(p.lat, p.lon, 0);
  const up = n.sights
    .filter((s) => s.how === "eye" && t >= s.from && t <= s.to)
    .map((s) => ({ mag: s.mag, ...altAz(obs, t, s) }))
    .filter((s) => s.alt < 58)
    .sort((a, b) => a.mag - b.mag)[0];
  return up ? [up.az, Math.max(22, Math.min(38, up.alt))] : [p.lat >= 0 ? 180 : 0, 22];
}

export function TonightSky() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<SkyView | null>(null);
  const [init] = useState(() => {
    const place = firstPlace(), now = Date.now(), night = computeNight(place, now);
    return { place, now, night, t: openingTime(night, now) };
  });
  const [place, setPlace] = useState(init.place);
  const [now, setNow] = useState(init.now);
  const [night, setNight] = useState(init.night);
  const [t, setT] = useState(init.t);
  const [city, setCity] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [events, setEvents] = useState<SkyEvent[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);

  const clock = useMemo(() => new Intl.DateTimeFormat("en-GB", { timeZone: place.tz, hour: "2-digit", minute: "2-digit" }), [place.tz]);
  const day = useMemo(() => new Intl.DateTimeFormat("en-GB", { timeZone: place.tz, weekday: "long", day: "numeric", month: "long" }), [place.tz]);
  const date = useMemo(() => new Intl.DateTimeFormat("en-GB", { timeZone: place.tz, day: "numeric", month: "short", year: "numeric" }), [place.tz]);

  const go = (p: Place) => {
    const at = Date.now(), n = computeNight(p, at), start = openingTime(n, at);
    setPlace(p);
    setNow(at);
    setNight(n);
    setT(start);
    setPicked(null);
    setPlaying(false);
    setEvents(null);
    view.current?.face(...firstLook(p, n, start));
    try {
      localStorage.setItem(KEY, JSON.stringify(p));
    } catch {
      // storage is blocked: the choice lasts until the page closes
    }
  };
  const locate = () => {
    if (!navigator.geolocation) return setNote("This browser cannot share a position. Pick a city instead.");
    setNote("Asking your browser…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setNote(null);
        // a tenth of a degree, about ten kilometres, is all the sky needs
        go({ name: "Your place", lat: Math.round(coords.latitude * 10) / 10, lon: Math.round(coords.longitude * 10) / 10, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
      },
      () => setNote("No position received. Pick the nearest city instead."),
      { maximumAge: 3_600_000, timeout: 15_000 },
    );
  };

  const pick = (id: string, sights: Sight[]) => {
    setPlaying(false);
    setPicked(id);
    const s = sights.find((x) => x.id === id);
    if (s) {
      // not up at this hour: go to its best moment
      const at = t >= s.from && t <= s.to ? t : s.best;
      setT(at);
      const p = altAz(new Observer(place.lat, place.lon, 0), at, s);
      view.current?.look(p.az, p.alt);
    }
  };
  const latest = useRef<(id: string) => void>(() => {});
  useEffect(() => {
    latest.current = (id) => {
      pick(id, night.sights);
      document.getElementById(`sight-${id}`)?.scrollIntoView({ block: "nearest" });
    };
  });

  useEffect(() => {
    if (!host.current) return;
    let v: SkyView;
    try {
      v = createSky(host.current, DEEP, { pick: (id) => latest.current(id) });
    } catch {
      queueMicrotask(() => setBroken("The view of the sky needs WebGL, which this browser has switched off. The list still works."));
      return;
    }
    view.current = v;
    v.face(...firstLook(init.place, init.night, init.t));
    v.ready.catch((e: Error) => {
      if (e.name !== "AbortError") setBroken("The stars could not be loaded. Reload the page to try again.");
    });
    return () => {
      v.dispose();
      view.current = null;
    };
  }, [init]);
  useEffect(() => view.current?.set(place, t, city), [place, t, city]);
  useEffect(() => view.current?.select(picked), [picked]);
  useEffect(() => {
    // after the first paint: this takes a moment on a phone
    const id = setTimeout(() => setEvents(skyEvents(place, now)), 400);
    return () => clearTimeout(id);
  }, [place, now]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const step = (x: number) => {
      const dt = Math.min(100, x - last);
      last = x;
      setT((v) => Math.min(night.end, v + dt * 40 * 60)); // forty minutes a second
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, night.end]);
  const running = playing && t < night.end;

  // the colour of the sky through the night, behind the slider
  const band = useMemo(() => {
    const obs = new Observer(place.lat, place.lon, 0);
    const stops = Array.from({ length: 25 }, (_, i) => {
      const s = altAz(obs, night.start + ((night.end - night.start) * i) / 24, { body: "Sun" as Sight["body"] }).alt;
      return s > 0 ? "#6f8fb8" : s > -6 ? "#a8623f" : s > -12 ? "#3d3a5e" : s > -18 ? "#1a2140" : "#0a0e1c";
    });
    return `linear-gradient(90deg, ${stops.join(",")})`;
  }, [night, place]);

  const { moon } = night;
  const washed = moon.up && moon.lit > 0.5;
  const isNow = now >= night.start && now <= night.end;
  const headline =
    night.kind === "midnight-sun" ? "The Sun does not set here today, so there are no stars to see."
    : !night.dark && night.kind === "night" ? "The sky does not get fully dark tonight, so stay with the bright things."
    : washed ? `A bright Moon hides the faint things${moon.set ? ` until it sets at ${clock.format(moon.set)}` : moon.rise ? ` once it rises at ${clock.format(moon.rise)}` : ""}.`
    : "Little moonlight: a good night for faint things.";

  return (
    <>
      <section className="pt-16 lg:grid lg:h-[100svh] lg:min-h-[620px] lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="relative h-[66svh] min-h-[400px] overflow-hidden bg-ink lg:h-full">
          <div
            ref={host}
            role="application"
            tabIndex={0}
            aria-label="The sky. Arrow keys look around, plus and minus zoom. The list next to it has the same objects."
            className="absolute inset-0 focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-gold"
            onKeyDown={(e) => {
              const v = view.current;
              const act: Record<string, () => void> = {
                ArrowLeft: () => v?.turn(-8, 0), ArrowRight: () => v?.turn(8, 0), ArrowUp: () => v?.turn(0, 6), ArrowDown: () => v?.turn(0, -6),
                "+": () => v?.zoom(0.85), "=": () => v?.zoom(0.85), "-": () => v?.zoom(1.18),
              };
              if (!act[e.key] || e.ctrlKey || e.metaKey) return;
              e.preventDefault();
              act[e.key]();
            }}
          />
          <div className="pointer-events-none absolute left-5 top-5 [text-shadow:0_0_12px_#030407] md:left-8 md:top-7">
            <p className="display text-[clamp(2.2rem,5vw,4.2rem)] tabular-nums">{clock.format(t)}</p>
            <p className="mt-1 text-sm text-fg-2">{day.format(t)}, {place.name}</p>
          </div>
          <div className="absolute right-4 top-5 flex flex-col gap-2 md:top-7">
            {([["Zoom in", 0.8, Plus], ["Zoom out", 1.25, Minus]] as const).map(([name, k, Icon]) => (
              <button key={name} type="button" aria-label={name} onClick={() => view.current?.zoom(k)} className="flex h-10 w-10 items-center justify-center rounded-full border border-line-2 bg-ink/50 text-fg-2 transition hover:border-fg hover:text-fg">
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>
          {broken && <p role="status" className="absolute inset-x-0 top-1/2 px-8 text-center text-sm text-fg-2">{broken}</p>}

          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink via-ink/80 to-transparent px-5 pb-5 pt-10 md:px-8">
            <div className="flex items-center gap-4">
              <button
                type="button"
                aria-label={running ? "Pause" : "Play the night"}
                onClick={() => {
                  if (!running && t >= night.end) setT(night.start);
                  setPlaying(!running);
                }}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fg text-ink transition hover:bg-gold"
              >
                {running ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
              </button>
              <div className="min-w-0 flex-1">
                <div className="h-1.5 rounded-full" style={{ background: band }} aria-hidden />
                <input
                  type="range"
                  className="slider block"
                  aria-label="Time of night"
                  aria-valuetext={clock.format(t)}
                  min={night.start}
                  max={night.end}
                  step={MIN}
                  value={t}
                  style={{ "--pct": `${((t - night.start) / (night.end - night.start)) * 100}%` } as React.CSSProperties}
                  onChange={(e) => {
                    setPlaying(false);
                    setT(Number(e.target.value));
                  }}
                />
                <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-muted">
                  <span>{night.kind === "night" ? "Sunset " : ""}{clock.format(night.start)}</span>
                  <span>{night.kind === "night" ? "Sunrise " : ""}{clock.format(night.end)}</span>
                </div>
              </div>
              {isNow && (
                <button type="button" onClick={() => { setPlaying(false); setT(Math.max(night.start, Math.min(Date.now(), night.end))); }} className="rounded-full border border-line-2 px-3 py-1.5 text-xs text-fg-2 transition hover:border-fg hover:text-fg">
                  Now
                </button>
              )}
            </div>
          </div>
        </div>

        <aside aria-label="What to look for" className="border-line bg-ink-2 lg:overflow-y-auto lg:border-l">
          <div className="border-b border-line p-5 md:px-6">
            <div className="flex gap-2">
              <label className="min-w-0 flex-1">
                <span className="sr-only">City</span>
                <select
                  value={CITIES.some((c) => c.name === place.name) ? place.name : ""}
                  onChange={(e) => {
                    const c = CITIES.find((x) => x.name === e.target.value);
                    setNote(null);
                    if (c) go(c);
                  }}
                  className="h-10 w-full rounded-full border border-line-2 bg-ink px-4 text-sm text-fg"
                >
                  <option value="" disabled>{place.name}</option>
                  {[...CITIES].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.name}>{c.name}</option>)}
                </select>
              </label>
              <button type="button" onClick={locate} className="flex h-10 shrink-0 items-center gap-2 rounded-full border border-line-2 px-4 text-sm text-fg-2 transition hover:border-fg hover:text-fg">
                <LocateFixed className="h-4 w-4" /> Use my location
              </button>
            </div>
            <p role="status" className="mt-3 text-xs text-muted">{note ?? "Your location stays in this browser."}</p>
            <div role="group" aria-label="How dark your surroundings are" className="mt-4 flex rounded-full border border-line-2 p-0.5 text-xs">
              {[["Countryside", false], ["City lights", true]].map(([name, v]) => (
                <button key={String(name)} type="button" aria-pressed={city === v} onClick={() => setCity(v as boolean)} className={clsx("flex-1 rounded-full py-1.5 transition", city === v ? "bg-white/12 text-fg" : "text-muted hover:text-fg")}>
                  {name}
                </button>
              ))}
            </div>
          </div>

          <div className="border-b border-line p-5 md:px-6">
            <p className="text-lg font-light">{moonName(moon.phase)}, {Math.round(moon.lit * 100)}% lit</p>
            <p className="mt-1 text-sm leading-relaxed text-fg-2">{headline}</p>
          </div>

          {GROUPS.map(({ how, title }) => {
            const rows = night.sights
              .filter((s) => s.how === how)
              // from a city, the faint smudges are lost without help
              .map((s) => ({ ...s, lost: city && !s.body && (how === "eye" ? s.mag > 2 || s.id === "lmc" : s.mag > 5) }))
              .sort((a, b) => Number(a.lost) - Number(b.lost) || a.mag - b.mag);
            if (!rows.length) return null;
            return (
              <div key={how} className="border-b border-line px-5 py-6 last:border-0 md:px-6">
                <h2 className="text-sm text-muted">{title}</h2>
                <ul className="mt-2">
                  {rows.map((s) => {
                    const open = picked === s.id;
                    return (
                      <li key={s.id} id={`sight-${s.id}`} className={clsx("scroll-my-6", s.lost && !open && "opacity-50")}>
                        <button type="button" aria-expanded={open} onClick={() => pick(s.id, night.sights)} className="group flex w-full items-baseline justify-between gap-4 py-2.5 text-left">
                          <span className={clsx("transition group-hover:text-gold", open ? "text-gold" : "text-fg")}>{s.name}</span>
                          <span className="shrink-0 text-xs tabular-nums text-muted">
                            {s.lost ? "Needs a dark sky" : `${s.alt > 75 ? "overhead" : compass(s.az)}, ${clock.format(s.best)}`}
                          </span>
                        </button>
                        {open && (
                          <div className="pb-4 text-sm leading-relaxed text-fg-2">
                            <p>{s.note}</p>
                            <p className="mt-2 text-muted">
                              Best at {clock.format(s.best)}, {where(s.alt, s.az)}. Well placed from {clock.format(s.from)} to {clock.format(s.to)}.
                            </p>
                            <p className="mt-2.5 flex gap-5 text-[13px]">
                              <Link className="underline decoration-line-2 underline-offset-4 hover:text-gold" href={`/atlas/${s.atlas}`}>What it is</Link>
                              {s.picture && <Link className="underline decoration-line-2 underline-offset-4 hover:text-gold" href={`/gallery/${s.picture}`}>How Webb sees it</Link>}
                            </p>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </aside>
      </section>

      <section className="border-t border-line">
        <div className="mx-auto max-w-[1600px] px-5 py-20 md:px-8 md:py-28">
          <h2 className="display text-[clamp(2.2rem,4.4vw,4.2rem)]">Coming up from {place.name === "Your place" ? "your place" : place.name}</h2>
          <ul className="mt-12 grid gap-x-10 md:grid-cols-2 lg:grid-cols-3" aria-busy={!events}>
            {(events ?? []).map((e) => (
              <li key={e.title + e.t} className="border-t border-line py-6">
                <p className="text-sm tabular-nums text-gold">{date.format(e.t)}</p>
                <h3 className="mt-1.5 text-xl font-light">
                  {e.atlas ? <Link href={`/atlas/${e.atlas}`} className="hover:text-gold">{e.title}</Link> : e.title}
                </h3>
                <p className="mt-1.5 max-w-[46ch] text-sm leading-relaxed text-muted">{e.note}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
