/* eslint-disable @next/next/no-img-element -- pictures come from Vercel Blob at their final size */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Crosshair } from "lucide-react";
import { GalleryKeys } from "@/components/gallery/gallery-keys";
import { Reveal } from "@/components/reveal";
import { BUILT_CREDIT, builtColours, builtLargest, builtShown, builtShownSize, builtSkyHref, builtSrcSet, getBuiltFeatured, getBuiltImage, getOfficialPicturesNear, type BuiltImage } from "@/lib/built";
import { fmtMjd, prettyTarget } from "@/lib/format";
import { decToDms, raToHms } from "@/lib/sky-math";

// Cache Components needs at least one: the featured pictures (or the Southern Ring, always built), the rest on demand.
export async function generateStaticParams() {
  const featured = await getBuiltFeatured();
  return featured.length ? featured.slice(0, 24).map((b) => ({ g: b.g })) : [{ g: "jw02733-o001_t001_nircam" }];
}

export async function generateMetadata({ params }: PageProps<"/gallery/built/[g]">): Promise<Metadata> {
  const { g } = await params;
  const b = await getBuiltImage(g);
  if (!b) return { title: "Picture not found" };
  return {
    title: `${prettyTarget(b.target)} · built here`,
    description: (b.caption ?? `A colour picture of ${prettyTarget(b.target)} assembled on deepframe from Webb's raw science data.`).slice(0, 200),
    openGraph: { images: [{ url: builtShown(b, 1024) }] },
  };
}

export default function BuiltPicturePage(props: PageProps<"/gallery/built/[g]">) {
  return (
    <Suspense fallback={<div className="h-[80svh] animate-pulse bg-ink-2 pt-16" />}>
      <Detail params={props.params} />
    </Suspense>
  );
}

/** Plain-language account of the picture when no AI explanation has been written yet. */
function fallbackText(b: BuiltImage): string {
  const what = b.kind ? `${b.kind.toLowerCase()}` : "patch of sky";
  const why = b.programme.title ? ` It was observed for a programme titled “${b.programme.title}”.` : "";
  return `Webb pointed its ${b.instrument === "MIRI" ? "mid-infrared camera, MIRI" : b.instrument === "NIRISS" ? "NIRISS camera" : "near-infrared camera, NIRCam"} at ${prettyTarget(b.target)}, a ${what}.${why} The picture combines ${b.filters.length === 1 ? "one filter" : `${b.filters.length} filters`}, each showing a different slice of infrared light that our eyes cannot see.`;
}

async function Detail({ params }: { params: Promise<{ g: string }> }) {
  const { g } = await params;
  const b = await getBuiltImage(g);
  if (!b) notFound();
  const [featured, official] = await Promise.all([getBuiltFeatured(), getOfficialPicturesNear(b.ra, b.dec, b.size)]);
  const pos = featured.findIndex((f) => f.g === g);
  const prev = pos > 0 ? featured[pos - 1] : null;
  const next = pos >= 0 && pos < featured.length - 1 ? featured[pos + 1] : null;
  const name = prettyTarget(b.target);
  const colours = builtColours(b.filters);
  const sky = builtSkyHref(b);

  const rows: [string, React.ReactNode][] = [
    ["Target", name],
    ...(b.kind ? ([["Object type", b.kind]] as [string, string][]) : []),
    ["Camera", b.instrument],
    ["Filters", b.filters.join(", ")],
    ["Observed", fmtMjd(b.observed, { day: "numeric", month: "long", year: "numeric" })],
    ["Public since", fmtMjd(b.released, { day: "numeric", month: "long", year: "numeric" })],
    ["Sky position", `${raToHms(b.ra)} · ${decToDms(b.dec)}`],
    ["Field of view", `${(b.size * 60).toFixed(1)}′ across`],
    ["Picture", `${builtShownSize(b).width.toLocaleString("en-US")} × ${builtShownSize(b).height.toLocaleString("en-US")} px`],
  ];
  if (b.programme.id) rows.push(["Programme", <Link key="p" href={`/archive?q=${b.programme.id}`} className="link-underline">{b.programme.title ?? `#${b.programme.id}`}</Link>]);

  return (
    <article className="pt-16">
      {/* ── the picture ── */}
      <section className="relative border-b border-line bg-black">
        <a href={builtLargest(b)} target="_blank" rel="noreferrer" title="Open the full-size picture">
          <img
            src={builtShown(b, 2048)}
            srcSet={builtSrcSet(b)}
            sizes={`min(100vw, calc(min(80svh, 1000px) * ${(builtShownSize(b).width / Math.max(1, builtShownSize(b).height)).toFixed(3)}))`}
            alt={`Colour picture of ${name} built on deepframe from Webb ${b.instrument} data (${b.filters.join(", ")})`}
            {...builtShownSize(b)}
            className="mx-auto max-h-[min(80svh,1000px)] w-auto max-w-full object-contain"
          />
        </a>
        <span className="absolute left-5 top-5 rounded-full border border-gold/50 bg-ink/70 px-3 py-1 font-mono text-[10px] tracking-[0.2em] text-gold uppercase backdrop-blur md:left-8">
          Built here · from raw data
        </span>
      </section>

      {/* ── previous / next among the featured pictures ── */}
      <nav aria-label="Browse pictures built here" className="border-b border-line">
        <GalleryKeys prev={prev ? `/gallery/built/${prev.g}` : null} next={next ? `/gallery/built/${next.g}` : null} />
        <div className="mx-auto grid max-w-[1600px] grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 py-3 md:px-8">
          {prev ? <Neighbour b={prev} dir="prev" /> : <span />}
          <span className="flex items-center gap-3">
            <Link href={sky} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs text-fg-2 transition hover:border-gold hover:text-fg">
              <Crosshair className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">On the sky map</span>
              <span className="sm:hidden">Sky</span>
            </Link>
            {pos >= 0 && (
              <span className="font-mono text-[10.5px] tracking-[0.16em] text-muted tabular-nums">
                {pos + 1} / {featured.length}
              </span>
            )}
          </span>
          {next ? <Neighbour b={next} dir="next" /> : <span />}
        </div>
      </nav>

      <section className="mx-auto grid max-w-[1600px] gap-14 px-5 py-16 md:px-8 md:py-24 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-7 xl:col-span-8">
          <Link href="/gallery#built" className="eyebrow link-underline inline-flex items-center gap-2 hover:text-fg">
            <ArrowLeft className="h-3 w-3" /> Gallery · built here
          </Link>
          <h1 className="display mt-6 text-[clamp(2.4rem,5.6vw,5.6rem)]">{name}</h1>
          <div className="prose-space mt-10 max-w-3xl">
            {b.caption ? (
              <p>
                {b.caption}
                <span className="ml-1.5 font-mono text-[10px] text-dim" title="Written by an AI model that looked at this picture and the observation's details">
                  AI
                </span>
              </p>
            ) : (
              <p>{fallbackText(b)}</p>
            )}
            {b.programme.note && <p className="text-fg-2">Why Webb looked: {b.programme.note}</p>}
          </div>

          {/* official pictures of the same place: theirs, credited, never confused with this one */}
          <div className="mt-12 max-w-3xl rounded-sm border border-line p-5 text-[14px] leading-relaxed text-fg-2">
            {official.length ? (
              <>
                <p>
                  <span className="text-fg">This is not the official picture.</span> It was assembled automatically on
                  deepframe from the same public data. ESA/Webb&apos;s image specialists published their own, hand-crafted
                  picture{official.length > 1 ? "s" : ""} of this area:
                </p>
                <ul className="mt-3 space-y-1.5">
                  {official.map((p) => (
                    <li key={p.id}>
                      <Link href={`/gallery/${p.id}`} className="link-underline text-fg">
                        {p.title}
                      </Link>{" "}
                      <span className="text-muted">· {p.credit ?? "ESA/Webb"}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>
                <span className="text-fg">Assembled here, automatically.</span> We know of no official ESA/Webb picture of
                this observation, so this may be one of the few colour views of it anywhere.
              </p>
            )}
          </div>
        </div>

        <aside className="min-w-0 lg:col-span-5 xl:col-span-4">
          <div className="glass sticky top-24 rounded-sm p-6 md:p-7">
            <p className="eyebrow">About the picture</p>
            <dl className="mt-4 divide-y divide-line">
              {rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[8rem_1fr] gap-3 py-2.5 text-[13.5px]">
                  <dt className="text-muted">{k}</dt>
                  <dd className="min-w-0 text-fg">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-6 border-t border-line pt-5">
              <p className="eyebrow !text-[9.5px]">Credit</p>
              <p className="mt-2 text-[13px] leading-relaxed text-fg">{BUILT_CREDIT}</p>
            </div>
            <div className="mt-6 flex flex-col gap-2.5 text-[13px]">
              <Link href={sky} className="group flex items-center justify-between rounded-sm border border-line px-4 py-3 transition hover:border-line-2">
                Show it on the sky map
                <ArrowUpRight className="h-4 w-4 text-muted transition group-hover:text-fg" />
              </Link>
              {b.programme.id && (
                <Link href={`/archive?q=${b.programme.id}`} className="group flex items-center justify-between rounded-sm border border-line px-4 py-3 transition hover:border-line-2">
                  The raw frames in the archive
                  <ArrowUpRight className="h-4 w-4 text-muted transition group-hover:text-fg" />
                </Link>
              )}
            </div>
          </div>
        </aside>
      </section>

      {/* ── how it was made ── */}
      <section className="border-t border-line">
        <div className="mx-auto grid max-w-[1600px] gap-12 px-5 py-20 md:px-8 md:py-28 lg:grid-cols-12">
          <Reveal className="min-w-0 lg:col-span-5">
            <p className="eyebrow">How this picture was made</p>
            <h2 className="display mt-5 text-[clamp(1.9rem,3.2vw,3rem)]">From grayscale science files to colour.</h2>
            <div className="mt-8 flex flex-wrap gap-2">
              {colours.map((c) => (
                <span key={c.filter} className="flex items-center gap-2 rounded-full border border-line px-3 py-1.5 font-mono text-[11px] text-fg-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.hex }} />
                  {c.filter} · {c.um.toFixed(2)} μm
                </span>
              ))}
            </div>
            <p className="mt-4 text-[13px] text-muted">
              {colours.length > 1
                ? "Shortest wavelength shown blue, longest red: the same order as the colours of visible light, and the same colour rule as the official Webb pictures."
                : "A single filter: shown in a tint that hints at its wavelength."}
            </p>
          </Reveal>
          <ol className="min-w-0 space-y-6 text-[15px] leading-relaxed text-fg-2 lg:col-span-7">
            {[
              ["Download the science data", `The calibrated images for ${b.filters.length === 1 ? "the filter" : `each of the ${b.filters.length} filters`}, straight from NASA's public Webb archive (MAST): measurements of light, not pictures.`],
              ["Line them up on the sky", "Every file records exactly where on the sky each pixel points, so the filters are laid on top of each other using those coordinates."],
              ["Clean the background", "The faint glow of the sky, the detectors' readout stripes and the steps between overlapping exposures are measured and removed, the empty sky is made neutral grey, and the noisy edges of the mosaic are trimmed. Where one filter has a gap between its detectors, it is filled from the neighbouring filters, and star cores too bright for the detector are filled from around them, as Webb's own picture makers do."],
              ["Balance the colours", "The filters are scaled so that ordinary stars come out white; gas and dust then show their real differences in colour."],
              ["Bring out the faint parts", "One brightness curve lifts faint detail without washing out the bright cores, keeping each star's colour."],
              ["Smooth the noise", "Where the light is faint, grain is smoothed (colour noise more strongly); bright detail is left sharp."],
              ...(b.fine > 1
                ? [["Keep Webb's sharpness", "The colours are worked out on a coarser grid, then the fine detail (pinpoint stars, their spikes, thin filaments) is put back from Webb's own pixels, mostly from the short-wavelength filters where the telescope is sharpest, and only where it stands clear of the noise. No AI upscaling: every detail is in the data."]]
                : []),
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-6 border-t border-line pt-6 first:border-t-0 first:pt-0">
                <span className="font-mono text-xs text-gold">0{i + 1}</span>
                <div>
                  <p className="text-fg">{t}</p>
                  <p className="mt-1.5">{d}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </article>
  );
}

function Neighbour({ b, dir }: { b: BuiltImage; dir: "prev" | "next" }) {
  const name = prettyTarget(b.target);
  const thumb = (
    <span className="relative h-9 w-12 shrink-0 overflow-hidden rounded-sm border border-line bg-ink-2">
      <img src={builtShown(b, 256)} alt="" className="absolute inset-0 h-full w-full object-cover" />
    </span>
  );
  return (
    <Link
      href={`/gallery/built/${b.g}`}
      className={`group flex min-w-0 items-center gap-3 ${dir === "next" ? "justify-end" : ""}`}
      aria-label={`${dir === "prev" ? "Previous" : "Next"}: ${name}`}
    >
      {dir === "prev" ? (
        <>
          <ArrowLeft className="h-4 w-4 shrink-0 text-muted transition group-hover:-translate-x-0.5 group-hover:text-fg" />
          {thumb}
          <span className="hidden min-w-0 truncate text-sm text-fg-2 group-hover:text-fg sm:block">{name}</span>
        </>
      ) : (
        <>
          <span className="hidden min-w-0 truncate text-right text-sm text-fg-2 group-hover:text-fg sm:block">{name}</span>
          {thumb}
          <ArrowRight className="h-4 w-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-fg" />
        </>
      )}
    </Link>
  );
}
