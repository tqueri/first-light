export const NAV = [
  { href: "/scale", label: "Scale", blurb: "From Earth to the edge of the observable universe" },
  { href: "/sky", label: "Sky", blurb: "Every public Webb observation and Roman's wide pictures, on the real sky" },
  { href: "/tonight", label: "Tonight", blurb: "The sky above you this evening, and what to look for" },
  { href: "/replay", label: "Replay", blurb: "The whole mission in minutes: where Webb turned, and what it saw" },
  { href: "/atlas", label: "Atlas", blurb: "What everything out there is, from asteroids to dark energy" },
  { href: "/findings", label: "Findings", blurb: "Original discoveries from the whole archive" },
  { href: "/gallery", label: "Gallery", blurb: "The flagship images, at full resolution" },
  { href: "/lab", label: "Lab", blurb: "Build a colour image from raw Webb frames" },
  { href: "/deep-time", label: "Deep Time", blurb: "Redshift, lookback time and the first galaxies" },
  { href: "/worlds", label: "Worlds", blurb: "Reading the air of alien planets" },
  { href: "/archive", label: "Archive", blurb: "Search the raw public archive" },
] as const;

/** The menu bar: a few direct links, the rest in two groups. Everything in NAV has to appear in one of them. */
type Href = (typeof NAV)[number]["href"];
const pick = (...hrefs: Href[]) => hrefs.map((h) => NAV.find((n) => n.href === h)!);
/** The shop opens the page where one makes a poster, a mug, a bottle or a card, which belongs to it. */
export const SHOP = { href: "/shop", label: "Shop", blurb: "The sky on your date, on posters, mugs, bottles and cards", also: "/poster" } as const;
export const MENU = {
  direct: pick("/sky", "/tonight", "/gallery"),
  groups: [
    { label: "Learn", items: pick("/scale", "/atlas", "/deep-time", "/worlds") },
    { label: "Webb data", items: pick("/replay", "/findings", "/lab", "/archive") },
  ],
};
