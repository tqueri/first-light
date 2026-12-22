/**
 * Tonight's sky for a place on Earth (/tonight): what is up, when and where to look. Runs in the browser, so the
 * reader's position never leaves their device. Positions come from astronomy-engine (good to about an arcminute).
 */
import {
  AngleBetween, Body, GeoVector, Horizon, Equator, Illumination, MoonPhase, NextLunarEclipse, Observer, SearchAltitude,
  SearchLocalSolarEclipse, SearchLunarEclipse, SearchMoonPhase, SearchRiseSet,
} from "astronomy-engine";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

export type Place = { name: string; lat: number; lon: number; tz: string };

export type Target = {
  id: string;
  name: string;
  /** J2000 position; planets and the Moon move, so theirs is worked out for the time shown */
  ra?: number;
  dec?: number;
  body?: Body;
  mag: number;
  how: "eye" | "binoculars" | "telescope";
  /** what it is and what you will see */
  note: string;
  atlas: string;
  picture?: string;
};

/** Things beyond the Solar System that are worth finding, brightest first within each kind. */
export const DEEP: Target[] = [
  { id: "pleiades", name: "The Pleiades", ra: 56.75, dec: 24.12, mag: 1.6, how: "eye", note: "A tiny dipper of blue stars. Most people count six; binoculars show dozens.", atlas: "star-cluster" },
  { id: "orion-nebula", name: "The Orion Nebula", ra: 83.82, dec: -5.39, mag: 4, how: "eye", note: "The fuzzy middle star of Orion's sword, where new stars are forming.", atlas: "nebula", picture: "weic2315b" },
  { id: "andromeda", name: "The Andromeda Galaxy", ra: 10.685, dec: 41.269, mag: 3.4, how: "eye", note: "A faint smudge under a dark sky. Its light left 2.5 million years ago.", atlas: "galaxy" },
  { id: "milky-way-centre", name: "The centre of the Milky Way", ra: 266.42, dec: -29.01, mag: 4, how: "eye", note: "The brightest, widest part of the band of light. Needs a sky without city lights.", atlas: "milky-way", picture: "weic2328a" },
  { id: "lmc", name: "The Large Magellanic Cloud", ra: 80.9, dec: -69.76, mag: 0.9, how: "eye", note: "Looks like a torn-off piece of the Milky Way. It is a small galaxy of its own.", atlas: "dwarf-galaxy", picture: "weic2212a" },
  { id: "carina-nebula", name: "The Carina Nebula", ra: 161.265, dec: -59.87, mag: 1, how: "eye", note: "The brightest nebula in the sky, and home of the Cosmic Cliffs.", atlas: "nebula", picture: "weic2205a" },
  { id: "omega-centauri", name: "Omega Centauri", ra: 201.697, dec: -47.48, mag: 3.9, how: "eye", note: "A hazy star to the eye; really a ball of about ten million stars.", atlas: "globular-cluster" },
  { id: "beehive", name: "The Beehive cluster", ra: 130.1, dec: 19.67, mag: 3.7, how: "binoculars", note: "A misty patch in Cancer that breaks up into dozens of stars.", atlas: "star-cluster" },
  { id: "double-cluster", name: "The Double Cluster", ra: 35.0, dec: 57.14, mag: 4.3, how: "binoculars", note: "Two star clusters side by side in Perseus, about 7,500 light-years away.", atlas: "star-cluster" },
  { id: "hercules", name: "The Hercules cluster", ra: 250.42, dec: 36.46, mag: 5.8, how: "binoculars", note: "A small round glow: several hundred thousand very old stars.", atlas: "globular-cluster" },
  { id: "lagoon", name: "The Lagoon Nebula", ra: 270.92, dec: -24.38, mag: 6, how: "binoculars", note: "A glowing cloud of gas near the centre of our galaxy.", atlas: "nebula" },
  { id: "m82", name: "The Cigar Galaxy", ra: 148.97, dec: 69.68, mag: 8.4, how: "telescope", note: "A thin streak next to the rounder M81. It makes stars at a furious rate.", atlas: "starburst-galaxy", picture: "weic2612a" },
  { id: "ring", name: "The Ring Nebula", ra: 283.396, dec: 33.029, mag: 8.8, how: "telescope", note: "A tiny smoke ring near Vega: gas thrown off by a dying star.", atlas: "planetary-nebula", picture: "weic2320b" },
  { id: "whirlpool", name: "The Whirlpool Galaxy", ra: 202.47, dec: 47.195, mag: 8.4, how: "telescope", note: "A spiral seen face-on, pulling on a smaller neighbour.", atlas: "spiral-galaxy", picture: "potm2308a" },
  { id: "crab", name: "The Crab Nebula", ra: 83.633, dec: 22.0145, mag: 8.4, how: "telescope", note: "The remains of a star that people saw explode in 1054.", atlas: "supernova-remnant", picture: "weic2326a" },
  { id: "sombrero", name: "The Sombrero Galaxy", ra: 189.998, dec: -11.623, mag: 8, how: "telescope", note: "A galaxy seen almost edge-on, with a dark line of dust across it.", atlas: "spiral-galaxy", picture: "weic2427a" },
];

const PLANETS: { body: Body; note: string; picture?: string }[] = [
  { body: Body.Venus, note: "The brightest thing in the sky after the Sun and Moon. It never strays far from the Sun." },
  { body: Body.Jupiter, note: "Steady and very bright. Binoculars held still show up to four of its moons.", picture: "jupiter-auroras1" },
  { body: Body.Mars, note: "Look for a steady point with an orange tint." },
  { body: Body.Saturn, note: "A calm, yellowish point. Any small telescope shows the rings.", picture: "saturn1" },
  { body: Body.Mercury, note: "Low in the twilight and only there for a short while. Many people never see it." },
  { body: Body.Uranus, note: "A faint greenish dot. You need binoculars and a star chart.", picture: "weic2332a" },
  { body: Body.Neptune, note: "The farthest planet. A telescope shows only a tiny blue dot.", picture: "weic2214c" },
];

export type Sight = Target & {
  /** when it stands highest while the sky is dark enough, and where it is then */
  best: number;
  alt: number;
  az: number;
  /** while it is well placed: high enough, sky dark enough */
  from: number;
  to: number;
};

export type SkyEvent = { t: number; title: string; note: string; atlas?: string };

export type Night = {
  /** the part of time shown: sunset to sunrise, or a full day where the Sun does neither */
  start: number;
  end: number;
  kind: "night" | "midnight-sun" | "polar-night";
  /** fully dark (Sun 18° down) from … to; null in the bright nights of a northern or southern summer */
  dark: [number, number] | null;
  sights: Sight[];
  moon: { lit: number; waxing: boolean; phase: number; rise: number | null; set: number | null; up: boolean };
};

export function altAz(obs: Observer, t: number, target: Pick<Target, "ra" | "dec" | "body">): { alt: number; az: number } {
  const date = new Date(t);
  if (target.body) {
    const e = Equator(target.body, date, obs, true, true);
    const h = Horizon(date, obs, e.ra, e.dec, "normal");
    return { alt: h.altitude, az: h.azimuth };
  }
  // J2000 instead of the equator of date: a third of a degree at most, fine for looking up
  const h = Horizon(date, obs, target.ra! / 15, target.dec!, "normal");
  return { alt: h.altitude, az: h.azimuth };
}
const sunAlt = (obs: Observer, t: number) => altAz(obs, t, { body: Body.Sun }).alt;

const POINTS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const compass = (az: number) => POINTS[Math.round((((az % 360) + 360) % 360) / 45) % 8];
/** "high in the south", "low in the north-east", "almost overhead" */
export const where = (alt: number, az: number) =>
  alt > 75 ? "almost overhead" : `${alt < 20 ? "low" : alt < 45 ? "partway up" : "high"} in the ${compass(az)}`;

export function moonName(phase: number): string {
  const names = ["New Moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full Moon", "Waning gibbous", "Last quarter", "Waning crescent"];
  // the four named moments get a narrow window of about a day either side
  const near = Math.round(phase / 90) % 4;
  const off = Math.abs(((phase - near * 90 + 540) % 360) - 180);
  return off < 9 ? names[near * 2] : names[Math.floor(phase / 90) * 2 + 1];
}

/** Every year around the same date; peak rates are for a perfect sky, so the notes stay modest. */
const SHOWERS: [month: number, day: number, name: string, dec: number, note: string][] = [
  [1, 3, "Quadrantids", 49, "Short and strong: the peak lasts only a few hours."],
  [4, 22, "Lyrids", 34, "About ten to twenty an hour under a dark sky."],
  [5, 6, "Eta Aquariids", -1, "Dust from Halley's comet, best before dawn and from the south."],
  [8, 12, "Perseids", 58, "The favourite of the northern summer, up to one a minute under a dark sky."],
  [10, 21, "Orionids", 16, "Fast meteors, also from Halley's comet."],
  [11, 17, "Leonids", 22, "Usually about ten an hour, very fast."],
  [12, 14, "Geminids", 33, "The richest shower of the year, and visible all evening."],
];

/** What is worth a date in the calendar, soonest first. Slower than the rest, so the page asks for it separately. */
export function skyEvents(place: Place, now: number): SkyEvent[] {
  const obs = new Observer(place.lat, place.lon, 0);
  const out: SkyEvent[] = [];
  const date = new Date(now);
  const full = SearchMoonPhase(180, date, 40), dark = SearchMoonPhase(0, date, 40);
  if (full) out.push({ t: full.date.getTime(), title: "Full Moon", note: "Beautiful to watch rise, but it drowns the faint stars.", atlas: "moon" });
  if (dark) out.push({ t: dark.date.getTime(), title: "New Moon", note: "The darkest nights of the month: the time for the Milky Way and galaxies.", atlas: "milky-way" });

  // the Moon passing a bright planet: the closest moment within a month
  const gap = (body: Body, t: number) => {
    const d = new Date(t);
    return AngleBetween(GeoVector(Body.Moon, d, true), GeoVector(body, d, true));
  };
  for (const body of [Body.Venus, Body.Mars, Body.Jupiter, Body.Saturn]) {
    let best = 999, at = now;
    const scan = (from: number, to: number, step: number) => {
      for (let t = from; t <= to; t += step) {
        const sep = gap(body, t);
        if (sep < best) [best, at] = [sep, t];
      }
    };
    scan(now, now + 28 * DAY, 12 * HOUR);
    scan(Math.max(now, at - 12 * HOUR), at + 12 * HOUR, HOUR);
    const sunSep = AngleBetween(GeoVector(body, new Date(at), true), GeoVector(Body.Sun, new Date(at), true));
    if (best < 7 && sunSep > 18)
      out.push({ t: at, title: `The Moon passes ${body}`, note: `About ${Math.max(1, Math.round(best))}° apart, on the nights around this date.`, atlas: "planet" });
  }

  // the next lunar eclipse this place can see, with the Moon really darkened (not only the faint outer shadow)
  let l = SearchLunarEclipse(date);
  for (let i = 0; i < 12; i++, l = NextLunarEclipse(l.peak)) {
    const t = l.peak.date.getTime();
    if (String(l.kind) === "penumbral" || altAz(obs, t, { body: Body.Moon }).alt < 3) continue;
    out.push({ t, title: `${String(l.kind) === "total" ? "Total" : "Partial"} lunar eclipse`, note: "Visible from here, no equipment needed.", atlas: "moon" });
    break;
  }
  const s = SearchLocalSolarEclipse(date, obs);
  if (s.peak.altitude > 0) {
    const pct = Math.round(s.obscuration * 100);
    const kind = String(s.kind);
    out.push({
      t: s.peak.time.date.getTime(),
      title: `${kind[0].toUpperCase()}${kind.slice(1)} solar eclipse`,
      note: `The Moon covers ${kind === "total" ? "all" : `${pct}%`} of the Sun seen from here. Never look without eclipse glasses.`,
      atlas: "sun",
    });
  }

  const year = date.getUTCFullYear();
  for (const [m, d, name, dec, note] of SHOWERS) {
    const t = [year, year + 1].map((y) => Date.UTC(y, m - 1, d, 12)).find((x) => x > now - DAY / 2)!;
    // the part of the sky they seem to come from has to rise high enough here at some hour
    const top = 90 - Math.abs(obs.latitude - dec);
    if (t < now + 120 * DAY && top > 15) out.push({ t, title: `${name} meteor shower`, note: `${note} Dates can shift by a day.`, atlas: "comet" });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function computeNight(place: Place, now: number): Night {
  const obs = new Observer(place.lat, place.lon, 0);
  const find = (dir: number, from: number) => SearchRiseSet(Body.Sun, obs, dir, new Date(from), 1.1)?.date.getTime() ?? null;
  const downNow = sunAlt(obs, now) < -0.3;
  let start = find(-1, downNow ? now - DAY : now);
  let end = start == null ? null : find(+1, start + MIN);
  let kind: Night["kind"] = "night";
  if (start == null || end == null) {
    kind = downNow ? "polar-night" : "midnight-sun";
    start = now;
    end = now + DAY;
  }
  const darkFrom = SearchAltitude(Body.Sun, obs, -1, new Date(start - HOUR), 1, -18)?.date.getTime() ?? null;
  const darkTo = darkFrom == null ? null : (SearchAltitude(Body.Sun, obs, +1, new Date(darkFrom + MIN), 1, -18)?.date.getTime() ?? null);
  const dark: Night["dark"] = darkFrom != null && darkTo != null && darkFrom < end && darkTo <= end ? [darkFrom, darkTo] : null;

  const step = 10 * MIN;
  const times: number[] = [];
  for (let t = start; t <= end; t += step) times.push(t);
  const suns = times.map((t) => sunAlt(obs, t));

  const mid = new Date((start + end) / 2);
  const targets: Target[] = [
    ...PLANETS.map(({ body, note, picture }): Target => {
      const mag = Illumination(body, mid).mag;
      return { id: body.toLowerCase(), name: body, body, mag, note, picture, atlas: "planet", how: mag < 4.5 ? "eye" : mag < 7 ? "binoculars" : "telescope" };
    }),
    ...DEEP,
  ];
  const sights: Sight[] = [];
  for (const g of targets) {
    // bright planets show in twilight; faint things need a dark sky and a clearer height
    const sunMax = g.mag < 1 && g.body ? -5 : g.body && g.mag < 4.5 ? -8 : -12;
    const low = g.body && g.mag < 4.5 ? 6 : 18;
    let s: Sight | null = null;
    times.forEach((t, i) => {
      if (suns[i] > sunMax) return;
      const p = altAz(obs, t, g);
      if (p.alt < low) return;
      if (!s) s = { ...g, best: t, ...p, from: t, to: t };
      s.to = t;
      if (p.alt > s.alt) Object.assign(s, { best: t, ...p });
    });
    if (s) sights.push(s);
  }

  const info = Illumination(Body.Moon, mid);
  const phase = MoonPhase(mid);
  const rise = SearchRiseSet(Body.Moon, obs, +1, new Date(start), 1.1)?.date.getTime() ?? null;
  const set = SearchRiseSet(Body.Moon, obs, -1, new Date(start), 1.1)?.date.getTime() ?? null;
  const within = (t: number | null) => (t != null && t <= end ? t : null);
  const up = times.some((t) => altAz(obs, t, { body: Body.Moon }).alt > 0);
  return {
    start, end, kind, dark, sights,
    moon: { lit: info.phase_fraction, waxing: phase < 180, phase, rise: within(rise), set: within(set), up },
  };
}

/** A spread of cities to start from; the first one in the reader's time zone is the default. */
export const CITIES: Place[] = (
  [
    ["Montréal", 45.5, -73.57, "America/Toronto"], ["Toronto", 43.65, -79.38, "America/Toronto"], ["New York", 40.71, -74.01, "America/New_York"],
    ["Québec", 46.81, -71.21, "America/Toronto"], ["Halifax", 44.65, -63.57, "America/Halifax"], ["Chicago", 41.88, -87.63, "America/Chicago"],
    ["Winnipeg", 49.9, -97.14, "America/Winnipeg"], ["Denver", 39.74, -104.99, "America/Denver"], ["Calgary", 51.05, -114.07, "America/Edmonton"],
    ["Phoenix", 33.45, -112.07, "America/Phoenix"], ["Los Angeles", 34.05, -118.24, "America/Los_Angeles"], ["Vancouver", 49.28, -123.12, "America/Vancouver"],
    ["Anchorage", 61.22, -149.9, "America/Anchorage"], ["Honolulu", 21.31, -157.86, "Pacific/Honolulu"], ["Mexico City", 19.43, -99.13, "America/Mexico_City"],
    ["Bogotá", 4.71, -74.07, "America/Bogota"], ["Lima", -12.05, -77.04, "America/Lima"], ["Santiago", -33.45, -70.67, "America/Santiago"],
    ["Buenos Aires", -34.6, -58.38, "America/Argentina/Buenos_Aires"], ["São Paulo", -23.55, -46.63, "America/Sao_Paulo"], ["Reykjavík", 64.15, -21.94, "Atlantic/Reykjavik"],
    ["London", 51.51, -0.13, "Europe/London"], ["Dublin", 53.35, -6.26, "Europe/Dublin"], ["Lisbon", 38.72, -9.14, "Europe/Lisbon"],
    ["Madrid", 40.42, -3.7, "Europe/Madrid"], ["Paris", 48.86, 2.35, "Europe/Paris"], ["Brussels", 50.85, 4.35, "Europe/Brussels"],
    ["Amsterdam", 52.37, 4.9, "Europe/Amsterdam"], ["Zurich", 47.38, 8.54, "Europe/Zurich"], ["Berlin", 52.52, 13.41, "Europe/Berlin"],
    ["Rome", 41.9, 12.5, "Europe/Rome"], ["Vienna", 48.21, 16.37, "Europe/Vienna"], ["Warsaw", 52.23, 21.01, "Europe/Warsaw"],
    ["Stockholm", 59.33, 18.07, "Europe/Stockholm"], ["Tromsø", 69.65, 18.96, "Europe/Oslo"], ["Athens", 37.98, 23.73, "Europe/Athens"],
    ["Kyiv", 50.45, 30.52, "Europe/Kyiv"], ["Istanbul", 41.01, 28.98, "Europe/Istanbul"], ["Cairo", 30.04, 31.24, "Africa/Cairo"],
    ["Casablanca", 33.57, -7.59, "Africa/Casablanca"], ["Dakar", 14.72, -17.47, "Africa/Dakar"], ["Lagos", 6.52, 3.38, "Africa/Lagos"],
    ["Nairobi", -1.29, 36.82, "Africa/Nairobi"], ["Johannesburg", -26.2, 28.05, "Africa/Johannesburg"], ["Dubai", 25.2, 55.27, "Asia/Dubai"],
    ["Delhi", 28.61, 77.21, "Asia/Kolkata"], ["Bangkok", 13.76, 100.5, "Asia/Bangkok"], ["Singapore", 1.35, 103.82, "Asia/Singapore"],
    ["Hong Kong", 22.32, 114.17, "Asia/Hong_Kong"], ["Beijing", 39.9, 116.41, "Asia/Shanghai"], ["Seoul", 37.57, 126.98, "Asia/Seoul"],
    ["Tokyo", 35.68, 139.69, "Asia/Tokyo"], ["Perth", -31.95, 115.86, "Australia/Perth"], ["Sydney", -33.87, 151.21, "Australia/Sydney"],
    ["Auckland", -36.85, 174.76, "Pacific/Auckland"],
  ] as [string, number, number, string][]
).map(([name, lat, lon, tz]) => ({ name, lat, lon, tz }));

/** The bright stars people know by name: [name, ra, dec]. */
export const STAR_NAMES: [string, number, number][] = [
  ["Sirius", 101.287, -16.716], ["Canopus", 95.988, -52.696], ["Arcturus", 213.915, 19.182], ["Alpha Centauri", 219.902, -60.834],
  ["Vega", 279.235, 38.784], ["Capella", 79.172, 45.998], ["Rigel", 78.634, -8.202], ["Procyon", 114.826, 5.225],
  ["Achernar", 24.429, -57.237], ["Betelgeuse", 88.793, 7.407], ["Altair", 297.696, 8.868], ["Aldebaran", 68.98, 16.509],
  ["Spica", 201.298, -11.161], ["Antares", 247.352, -26.432], ["Pollux", 116.329, 28.026], ["Fomalhaut", 344.413, -29.622],
  ["Deneb", 310.358, 45.28], ["Regulus", 152.093, 11.967], ["Castor", 113.65, 31.888], ["Polaris", 37.954, 89.264], ["Acrux", 186.65, -63.099],
];
