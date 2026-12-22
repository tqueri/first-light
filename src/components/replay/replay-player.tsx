"use client";

import clsx from "clsx";
import { Check, Link2, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtInt, fmtMjd, prettyTarget } from "@/lib/format";
import { INSTRUMENTS, instrumentOf } from "@/lib/instruments";
import { isoToMjd, mjdToIso, sunAngle, type ReplayObs, type ReplayPayload } from "@/lib/replay-shared";
import { createReplay, type ReplayEngine } from "./engine";
import { createSound } from "./sound";

const SPEEDS = [
  { d: 1, label: "Day" },
  { d: 7, label: "Week" },
  { d: 30.4, label: "Month" },
] as const;
/** Webb's first pictures were published on this day. */
const FIRST_PICTURES = 59772;
const WHAT: Record<string, string> = {
  NIRCAM: "Near-infrared camera",
  NIRSPEC: "Near-infrared spectra",
  MIRI: "Mid-infrared",
  NIRISS: "Near-infrared",
  FGS: "Guide camera",
};

export function ReplayPlayer() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<ReplayEngine | null>(null);
  const sound = useRef<ReturnType<typeof createSound> | null>(null);
  const dateEl = useRef<HTMLParagraphElement>(null);
  const countEl = useRef<HTMLSpanElement>(null);
  const turnEl = useRef<HTMLSpanElement>(null);
  const angleEl = useRef<HTMLSpanElement>(null);
  const sunEl = useRef<HTMLSpanElement>(null);
  const leader = useRef<SVGLineElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<ReplayPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(7);
  const [shown, setShown] = useState<ReplayObs | null>(null);
  const [audio, setAudio] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/replay", { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e: Error) => {
        if (e.name !== "AbortError") setError("The observation log could not be loaded. Reload the page to try again.");
      });
    return () => stop.abort();
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!el || !data || !data.obs.length) return;
    let r: ReplayEngine;
    try {
      r = createReplay(el, data, {
        tick(x) {
          if (dateEl.current) dateEl.current.textContent = fmtMjd(x.t);
          if (countEl.current) countEl.current.textContent = fmtInt(x.count);
          if (turnEl.current) turnEl.current.textContent = fmtInt(x.turned / 360);
          if (angleEl.current) angleEl.current.textContent = `${Math.round(x.sunAngle)}°`;
          const s = slider.current;
          if (s) {
            if (document.activeElement !== s || r.isPlaying()) s.value = String(x.t);
            s.style.setProperty("--pct", `${((x.t - r.start) / (r.end - r.start)) * 100}%`);
            s.setAttribute("aria-valuetext", fmtMjd(x.t));
          }
        },
        show: setShown,
        playing: setPlaying,
        note: (o, loud) => sound.current?.note(o.instrument, o.ra, o.dec, loud),
        place(t, sun) {
          if (sunEl.current) sunEl.current.style.transform = `translate(${sun.x}px, ${sun.y + 26}px) translateX(-50%)`;
          const l = leader.current, p = panel.current;
          if (!l || !p) return;
          const wide = el.clientWidth >= 1024;
          l.style.opacity = wide && t.near && !p.hidden ? "0.5" : "0";
          l.setAttribute("x1", String(t.x));
          l.setAttribute("y1", String(t.y));
          l.setAttribute("x2", String(p.offsetLeft));
          l.setAttribute("y2", String(p.offsetTop + 1));
        },
      });
    } catch {
      // no WebGL: reported outside this effect's synchronous part
      queueMicrotask(() => setError("This replay needs WebGL, which this browser has switched off."));
      return;
    }
    engine.current = r;
    const q = new URLSearchParams(window.location.search).get("d");
    const at = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? isoToMjd(q) : NaN;
    // a shared date stops there; otherwise the mission starts by itself, unless the reader asked for less motion
    if (Number.isFinite(at)) r.goToDate(at);
    else if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) r.goToDate(FIRST_PICTURES);
    else r.play();

    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.ctrlKey || e.metaKey || e.altKey || tag === "INPUT" || tag === "TEXTAREA" || window.scrollY > window.innerHeight / 2) return;
      if (e.key === " " && tag !== "BUTTON" && tag !== "A") {
        e.preventDefault();
        if (r.isPlaying()) r.pause();
        else r.play();
      } else if (e.key === "ArrowRight") r.step(1);
      else if (e.key === "ArrowLeft") r.step(-1);
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      r.dispose();
      engine.current = null;
    };
  }, [data]);

  useEffect(() => () => {
    sound.current?.close();
    sound.current = null;
  }, []);

  const range = data?.obs.length ? { a: data.obs[0][0] - 2, b: data.obs[data.obs.length - 1][0] } : null;
  // observations per week, as one path along the timeline
  const bars = useMemo(() => {
    if (!data?.obs.length) return "";
    const a = data.obs[0][0] - 2, b = data.obs[data.obs.length - 1][0];
    const n = Math.ceil((b - a) / 7);
    const w = new Array<number>(n).fill(0);
    for (const o of data.obs) w[Math.min(n - 1, Math.floor((o[0] - a) / 7))]++;
    const max = Math.max(...w);
    return w.map((c, i) => `M${((i + 0.5) / n) * 1000} 40V${40 - (c / max) * 38}`).join("");
  }, [data]);
  const pct = (t: number) => (range ? `${((t - range.a) / (range.b - range.a)) * 100}%` : "0%");

  const toggleAudio = () => {
    if (sound.current) {
      sound.current.close();
      sound.current = null;
      setAudio(false);
    } else {
      sound.current = createSound();
      setAudio(true);
    }
  };
  const share = async () => {
    if (!shown) return;
    const url = `${window.location.origin}/replay?d=${mjdToIso(shown.t)}`;
    engine.current?.pause();
    window.history.replaceState(null, "", url);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard refused: the address bar now holds the link
    }
  };

  const inst = shown ? instrumentOf(shown.instrument) : null;
  const round = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line-2 text-fg-2 transition hover:border-fg hover:text-fg disabled:opacity-40";

  return (
    <div className="relative h-full overflow-hidden bg-ink">
      <div ref={host} className="absolute inset-0" />
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        <line ref={leader} stroke={inst?.color ?? "#fff"} strokeWidth="1" style={{ opacity: 0 }} />
      </svg>
      <span ref={sunEl} className="pointer-events-none absolute left-0 top-0 font-mono text-[10px] tracking-[0.2em] text-gold/80 uppercase" style={{ transform: "translate(-200px, 0)" }}>
        Sun
      </span>

      {/* date and counters */}
      <div className="pointer-events-none absolute left-5 top-5 md:left-8 md:top-8">
        <h1 className="eyebrow">Mission replay</h1>
        <p ref={dateEl} className="display mt-2 text-[clamp(2rem,4.6vw,4.4rem)] tabular-nums md:mt-3">
          &nbsp;
        </p>
        <dl className="mt-3 flex gap-6 font-mono text-[11px] text-muted md:mt-5 md:flex-col md:gap-2 md:text-xs">
          <div className="flex flex-col-reverse gap-x-2 md:flex-row-reverse md:justify-end">
            <dt>observations</dt>
            <dd className="tabular-nums text-fg"><span ref={countEl}>0</span></dd>
          </div>
          <div className="flex flex-col-reverse gap-x-2 md:flex-row-reverse md:justify-end">
            <dt>full circles turned</dt>
            <dd className="tabular-nums text-fg"><span ref={turnEl}>0</span></dd>
          </div>
          <div className="flex flex-col-reverse gap-x-2 md:flex-row-reverse md:justify-end">
            <dt>from the Sun</dt>
            <dd className="tabular-nums text-fg"><span ref={angleEl}>90°</span></dd>
          </div>
        </dl>
      </div>

      {(error || !data) && (
        <p role="status" className="absolute inset-x-0 top-1/2 px-8 text-center text-sm text-muted">
          {error ?? "Loading the observation log…"}
        </p>
      )}

      {/* what Webb is looking at */}
      <div
        ref={panel}
        hidden={!shown}
        className="absolute inset-x-5 bottom-[172px] md:inset-x-auto md:right-8 md:w-[340px] lg:bottom-auto lg:top-8 lg:w-[min(30vw,440px)]"
      >
        {shown && inst && (
          <div className="flex gap-4 lg:block">
            <div className="brackets relative h-[104px] w-[104px] shrink-0 overflow-hidden bg-black lg:aspect-square lg:h-auto lg:max-h-[min(46svh,calc(100svh-480px))] lg:w-full">
              {shown.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- already sized webp files on Blob, changed every two seconds
                <img
                  key={shown.i}
                  src={shown.image}
                  alt={`${prettyTarget(shown.target)}, in the picture built here from this observation`}
                  className="absolute inset-0 h-full w-full animate-[replay-in_.5s_ease-out_both] object-cover"
                />
              ) : (
                <Waves key={shown.i} color={inst.color} label={shown.instrument === "NIRSPEC" ? "Light split into a spectrum" : "No picture built from this one"} />
              )}
            </div>
            <div className="min-w-0 flex-1 lg:mt-4">
              <p className="flex items-center gap-2 font-mono text-[10px] tracking-[0.14em] uppercase" style={{ color: inst.color }}>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: inst.color }} />
                <span className="truncate">{inst.label} · {WHAT[inst.key]}</span>
              </p>
              <p className="mt-1.5 truncate text-lg font-light tracking-tight lg:text-2xl">{prettyTarget(shown.target)}</p>
              <p className="truncate text-xs text-fg-2 lg:text-sm">
                {[shown.kind, fmtMjd(shown.t)].filter(Boolean).join(" · ")}
              </p>
              <p className="mt-2 hidden text-[13px] leading-snug text-muted lg:line-clamp-2">
                {shown.programme.title}
                {shown.programme.pi && ` (${shown.programme.pi})`}
              </p>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-2 lg:mt-3 lg:text-[13px]">
                {shown.g && <Link className="underline decoration-line-2 underline-offset-4 hover:text-gold" href={`/gallery/built/${shown.g}`}>Open the picture</Link>}
                {!shown.moving && (
                  <Link className="underline decoration-line-2 underline-offset-4 hover:text-gold" href={`/sky?ra=${shown.ra}&dec=${shown.dec}&fov=0.4`}>
                    See it on the sky
                  </Link>
                )}
              </p>
              {!playing && (
                <p className="mt-2 hidden font-mono text-[10.5px] text-muted lg:block">
                  {sunAngle(shown).toFixed(0)}° from the Sun · observation {fmtInt(shown.i + 1)} of {fmtInt(data!.obs.length)}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* controls */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink via-ink/85 to-transparent px-5 pb-5 pt-8 md:px-8">
        <div className="relative">
          <div className="relative h-9" aria-hidden>
            <svg viewBox="0 0 1000 40" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
              <path d={bars} stroke="rgb(255 255 255 / .28)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            </svg>
            {range && (
              <>
                <span className="absolute inset-y-0 right-0 border-l border-dashed border-line-2 bg-white/[0.025]" style={{ left: pct(range.b - 365) }}>
                  <span className="absolute left-2 top-0 hidden whitespace-nowrap text-[10.5px] text-muted lg:block">Recent data, much of it still private</span>
                </span>
                <span className="absolute inset-y-0 border-l border-gold/60" style={{ left: pct(FIRST_PICTURES) }}>
                  <span className="absolute left-2 top-0 hidden whitespace-nowrap text-[10.5px] text-gold/80 lg:block">First pictures published</span>
                </span>
              </>
            )}
          </div>
          <input
            ref={slider}
            type="range"
            className="slider block"
            aria-label="Date in the mission"
            min={range?.a ?? 0}
            max={range?.b ?? 1}
            step={0.25}
            defaultValue={range?.a ?? 0}
            key={range ? "ready" : "empty"}
            disabled={!range}
            onChange={(e) => engine.current?.seek(Number(e.target.value))}
          />
          <div className="relative mt-2 h-4 font-mono text-[10px] text-muted" aria-hidden>
            {range && [2023, 2024, 2025, 2026, 2027].map((y) => {
              const t = isoToMjd(`${y}-01-01`);
              return t < range.b && <span key={y} className="absolute -translate-x-1/2" style={{ left: pct(t) }}>{y}</span>;
            })}
          </div>
        </div>

        <div className="mt-2 flex items-center gap-2 md:gap-3">
          <button
            type="button"
            disabled={!data}
            onClick={() => (playing ? engine.current?.pause() : engine.current?.play())}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fg text-ink transition hover:bg-gold disabled:opacity-40"
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <button type="button" className={clsx(round, "max-sm:hidden")} disabled={!data} onClick={() => engine.current?.step(-1)} aria-label="Previous observation">
            <SkipBack className="h-4 w-4" />
          </button>
          <button type="button" className={round} disabled={!data} onClick={() => engine.current?.step(1)} aria-label="Next observation">
            <SkipForward className="h-4 w-4" />
          </button>
          <div role="group" aria-label="Mission time per second" className="flex rounded-full md:ml-1 border border-line-2 p-0.5 text-xs">
            {SPEEDS.map((s) => (
              <button
                key={s.d}
                type="button"
                aria-pressed={speed === s.d}
                onClick={() => {
                  setSpeed(s.d);
                  engine.current?.setSpeed(s.d);
                }}
                className={clsx("rounded-full px-2 py-1.5 transition md:px-3", speed === s.d ? "bg-white/12 text-fg" : "text-muted hover:text-fg")}
              >
                {s.label}
              </button>
            ))}
          </div>
          <span className="hidden text-xs text-muted sm:block">per second</span>

          <div className="ml-auto flex items-center gap-2 md:gap-3">
            <label className="hidden items-center gap-3 text-xs text-muted md:flex">
              Where was Webb looking on
              <input
                type="date"
                disabled={!range}
                min={range ? mjdToIso(range.a + 2) : undefined}
                max={range ? mjdToIso(range.b) : undefined}
                onChange={(e) => {
                  const t = isoToMjd(e.target.value);
                  if (range && t >= Math.floor(range.a) && t <= range.b) engine.current?.goToDate(t);
                }}
                className="rounded-full border border-line-2 bg-transparent px-3 py-2 font-mono text-xs text-fg [color-scheme:dark]"
              />
            </label>
            <button type="button" className={round} disabled={!shown} onClick={share} aria-label={copied ? "Link copied" : "Copy a link to this moment"} title="Copy a link to this moment">
              {copied ? <Check className="h-4 w-4 text-gold" /> : <Link2 className="h-4 w-4" />}
            </button>
            <button type="button" className={round} onClick={toggleAudio} aria-pressed={audio} aria-label="Sound" title="Sound: one note per observation">
              {audio ? <Volume2 className="h-4 w-4 text-gold" /> : <VolumeX className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      <ul className="pointer-events-none absolute bottom-[172px] left-8 hidden flex-col gap-2 font-mono text-[10.5px] text-muted lg:flex">
        {INSTRUMENTS.slice(0, 4).map((i) => (
          <li key={i.key} className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: i.color }} />
            {i.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Stand-in for observations that are not pictures. Says so, instead of drawing made-up data. */
function Waves({ color, label }: { color: string; label: string }) {
  return (
    <div className="absolute inset-0 flex items-end p-2 lg:p-5" style={{ background: `linear-gradient(120deg, ${color}26, transparent 70%)` }}>
      <span className="text-[11px] leading-tight text-fg-2 lg:text-sm">{label}</span>
    </div>
  );
}
