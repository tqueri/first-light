/* eslint-disable @next/next/no-img-element -- pictures come from Vercel Blob at their final size */
import Link from "next/link";
import { Crosshair } from "lucide-react";
import { builtColours, builtShown, builtSkyHref, type BuiltImage } from "@/lib/built-shared";
import { prettyTarget } from "@/lib/format";

type Item = Pick<BuiltImage, "g" | "url" | "crop" | "filters" | "target" | "kind" | "instrument" | "ra" | "dec" | "size">;

/** A horizontal, snap-scrolling row of pictures built on deepframe (home page, gallery). */
export function BuiltStrip({ items }: { items: Item[] }) {
  return (
    <div className="-mx-5 mt-12 flex snap-x gap-4 overflow-x-auto px-5 pb-4 md:-mx-8 md:px-8">
      {items.map((b) => (
        <figure key={b.g} className="group w-[300px] shrink-0 snap-start md:w-[340px]">
          <Link href={`/gallery/built/${b.g}`} className="relative block aspect-[4/3] overflow-hidden rounded-sm border border-line bg-black">
            <img
              src={builtShown(b, 1024)}
              alt={`Colour picture of ${prettyTarget(b.target)} built on deepframe from Webb ${b.instrument} data`}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105"
            />
            <span className="absolute left-3 top-3 rounded-full border border-gold/50 bg-ink/70 px-2 py-0.5 font-mono text-[9.5px] tracking-[0.18em] text-gold uppercase backdrop-blur">
              Built here
            </span>
            <span className="absolute bottom-3 left-3 flex gap-1" title={b.filters.join(", ")}>
              {builtColours(b.filters).map((c) => (
                <span key={c.filter} className="h-1.5 w-4 rounded-full" style={{ background: c.hex }} />
              ))}
            </span>
          </Link>
          <figcaption className="mt-3 flex items-start justify-between gap-3">
            <Link href={`/gallery/built/${b.g}`} className="min-w-0">
              <p className="truncate text-sm group-hover:text-gold">{prettyTarget(b.target)}</p>
              <p className="mt-1 truncate font-mono text-[10.5px] text-muted">
                {b.kind ? `${b.kind} · ` : ""}
                {b.instrument} · {b.filters.length} filter{b.filters.length > 1 ? "s" : ""}
              </p>
            </Link>
            <Link
              href={builtSkyHref(b)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[11px] text-fg-2 transition hover:border-gold hover:text-fg"
              title="Show where it is on the sky map"
            >
              <Crosshair className="h-3 w-3" /> Sky
            </Link>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
