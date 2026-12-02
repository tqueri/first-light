/**
 * Plain-language object type from MAST's target classification ("Galaxy; Spiral galaxies" → "Spiral galaxy").
 * Client-safe (no database imports). Returns null when MAST gives nothing usable.
 */
const SUB: [RegExp, string][] = [
  [/protoplanetary disk/i, "Planet-forming disc"],
  [/protostar|young stellar|pre-main sequence/i, "Newborn star"],
  [/brown dwarf/i, "Brown dwarf"],
  [/white dwarf/i, "White dwarf"],
  [/supernova remnant/i, "Supernova remnant"],
  [/supernova/i, "Supernova"],
  [/planetary nebula/i, "Planetary nebula"],
  [/herbig-haro/i, "Jet from a young star"],
  [/extrasolar planet|exoplanet|transiting/i, "Planet around another star"],
  [/wolf-rayet/i, "Massive dying star"],
  [/quasar/i, "Quasar"],
  [/active galactic|seyfert|agn/i, "Galaxy with an active black hole"],
  [/interacting|merging/i, "Colliding galaxies"],
  [/high-redshift|lyman/i, "Very distant galaxy"],
  [/spiral galax/i, "Spiral galaxy"],
  [/elliptical galax/i, "Elliptical galaxy"],
  [/dwarf galax|irregular galax/i, "Dwarf galaxy"],
  [/starburst/i, "Star-bursting galaxy"],
  [/gravitational lens/i, "Gravitational lens"],
  [/h ii region|emission nebula/i, "Glowing gas cloud"],
  [/dark interstellar|dense interstellar|molecular (gas|cloud)/i, "Cloud of gas and dust"],
  [/globular/i, "Globular star cluster"],
  [/open (star )?cluster/i, "Star cluster"],
  [/asteroid/i, "Asteroid"],
  [/comet/i, "Comet"],
  [/kuiper|trans-neptunian|tno/i, "Icy world beyond Neptune"],
  [/satellite|moon/i, "Moon"],
  [/planet/i, "Planet"],
  [/blank field|deep field/i, "Deep field"],
];

const TOP: Record<string, string> = {
  star: "Star",
  galaxy: "Galaxy",
  ism: "Gas and dust",
  "solar system": "Solar System",
  "clusters of galaxies": "Galaxy cluster",
  "stellar cluster": "Star cluster",
  calibration: "Telescope calibration",
};

export function kindOf(targetClass: string | null | undefined): string | null {
  if (!targetClass) return null;
  const [top, ...rest] = targetClass.split(";").map((s) => s.trim());
  const detail = rest.join("; ");
  if (/^calibrat/i.test(top)) return TOP.calibration;
  if (/^solar system/i.test(top) && /planet/i.test(detail) && !/satellite|moon/i.test(detail)) return "Planet";
  for (const [re, label] of SUB) if (re.test(detail)) return label;
  // MAST sometimes truncates the top level ("Gala", "Clusters of Ga"): match on the prefix
  const t = top.toLowerCase();
  for (const [k, v] of Object.entries(TOP)) if (t.length >= 3 && k.startsWith(t)) return v;
  if (/blank field/i.test(detail)) return "Deep field";
  return null;
}
