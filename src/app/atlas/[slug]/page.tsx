import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment, Suspense } from "react";
import { cleanTitle } from "@/components/gallery/utils";
import { ATLAS_ENTRIES, atlasEntry } from "@/lib/atlas";
import { getAtlasCounts, getAtlasPictures } from "@/lib/atlas-data";
import { getGalleryRefs } from "@/lib/data";
import { fmtInt, prettyTarget } from "@/lib/format";
import { esaDetailSize, esaImage } from "@/lib/images";

export function generateStaticParams() {
  return ATLAS_ENTRIES.map((e) => ({ slug: e.slug }));
}

export async function generateMetadata({ params }: PageProps<"/atlas/[slug]">): Promise<Metadata> {
  const e = atlasEntry((await params).slug);
  if (!e) return { title: "Not in the Atlas" };
  const image = e.pictures?.length ? esaImage(e.pictures[0], "screen") : e.local?.src;
  return { title: e.name, description: e.is, ...(image && { openGraph: { images: [{ url: image }] } }) };
}

export default function AtlasEntryPage(props: PageProps<"/atlas/[slug]">) {
  return (
    <Suspense fallback={<div className="min-h-[100svh]" />}>
      <Entry params={props.params} />
    </Suspense>
  );
}

/** Text with [[slug]] / [[slug|words]] turned into links. */
function Linked({ text }: { text: string }) {
  return text.split(/(\[\[[^\]]+\]\])/).map((part, i) => {
    const m = /^\[\[([^|\]]+)(?:\|([^\]]+))?\]\]$/.exec(part);
    if (!m) return <Fragment key={i}>{part}</Fragment>;
    return (
      <Link key={i} href={`/atlas/${m[1]}`} className="text-fg underline decoration-gold/50 underline-offset-4 hover:text-gold">
        {m[2] ?? (m[1] === "sun" ? "Sun" : m[1] === "big-bang" ? "Big Bang" : m[1].replace(/-/g, " "))}
      </Link>
    );
  });
}

async function Entry({ params }: { params: PageProps<"/atlas/[slug]">["params"] }) {
  const { slug } = await params;
  const at = ATLAS_ENTRIES.findIndex((e) => e.slug === slug);
  if (at < 0) notFound();
  const e = ATLAS_ENTRIES[at];
  const prev = ATLAS_ENTRIES[at - 1], next = ATLAS_ENTRIES[at + 1];
  const [refs, counts, built] = await Promise.all([
    getGalleryRefs(e.pictures ?? []),
    getAtlasCounts(),
    e.match ? getAtlasPictures(e.match) : [],
  ]);
  const [lead, ...more] = (e.pictures ?? []).map((id) => refs[id]).filter(Boolean);
  const n = counts[e.slug] ?? 0;
  const facts = n ? [...e.facts, ["Webb has looked", `${fmtInt(n)} public observations`]] : e.facts;
  const crumb = "underline decoration-line-2 underline-offset-4 hover:text-gold";

  return (
    <article>
      <header className={`relative flex items-end overflow-hidden ${lead || e.local ? "min-h-[78svh]" : "pt-24"}`}>
        {(lead || e.local) && (
          <>
            <Image
              src={lead ? esaImage(lead.id, esaDetailSize(lead.width, lead.height)) : e.local!.src}
              alt={lead ? cleanTitle(lead.title).title : e.local!.alt}
              fill
              priority
              sizes="100vw"
              quality={85}
              className="object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/45 to-ink/10" />
            {/* keeps the menu readable over a bright picture */}
            <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-ink/85 to-transparent" />
          </>
        )}
        <div className="relative mx-auto w-full max-w-[1600px] px-5 pb-12 pt-32 md:px-8">
          <nav aria-label="Breadcrumb" className="text-sm text-fg-2">
            <Link href="/atlas" className={crumb}>Atlas</Link>
            <span className="mx-2 text-muted">/</span>
            <Link href={`/atlas#${e.chapter.id}`} className={crumb}>{e.chapter.title}</Link>
          </nav>
          <h1 className="display mt-5 max-w-[16ch] text-[clamp(2.8rem,8vw,8rem)]">{e.name}</h1>
          <p className="mt-6 max-w-3xl text-xl font-light leading-snug md:text-2xl">{e.is}</p>
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] px-5 md:px-8">
        {lead && (
          <p className="text-xs text-muted">
            Picture: <Link href={`/gallery/${lead.id}`} className="underline underline-offset-4 hover:text-fg">{cleanTitle(lead.title).title}</Link>
            {lead.credit && ` · ${lead.credit}`}
          </p>
        )}
        {!lead && e.local && <p className="text-xs text-muted">Picture: {e.local.credit}</p>}

        <div className="grid gap-x-16 gap-y-12 py-16 md:py-24 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <div className="prose-space max-w-[62ch]">
              {e.text.map((t) => (
                <p key={t}><Linked text={t} /></p>
              ))}
            </div>
            {e.go && (
              <Link href={e.go.href} className="mt-10 inline-flex items-center gap-3 rounded-full bg-fg px-6 py-3 text-sm font-medium text-ink transition hover:bg-gold">
                {e.go.label} <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </div>
          <dl className="lg:col-span-5">
            {facts.map(([k, v]) => (
              <div key={k} className="border-t border-line py-4 last:border-b">
                <dt className="text-sm text-muted">{k}</dt>
                <dd className="mt-1 text-xl font-light">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        {more.length > 0 && (
          <section className="border-t border-line py-14">
            <h2 className="text-2xl font-light tracking-tight">More pictures</h2>
            <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {more.map((p) => (
                <li key={p.id}>
                  <Link href={`/gallery/${p.id}`} className="group block">
                    <span className="relative block aspect-[4/3] overflow-hidden rounded-sm bg-black">
                      <Image
                        src={esaImage(p.id, "thumb700x")}
                        alt=""
                        fill
                        sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
                        className="object-cover transition duration-700 group-hover:scale-[1.04]"
                      />
                    </span>
                    <span className="mt-3 block text-sm text-fg-2 group-hover:text-gold">{cleanTitle(p.title).title}</span>
                    {p.credit && <span className="mt-1 block truncate text-xs text-muted">{p.credit}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {built.length > 0 && (
          <section className="border-t border-line py-14">
            <h2 className="text-2xl font-light tracking-tight">Built here from the raw data</h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
              Observations that Webb&apos;s archive files under this kind of object, turned into colour on deepframe. The
              object itself can be small in a wide field.
            </p>
            <ul className="mt-8 grid grid-cols-2 gap-5 lg:grid-cols-4">
              {built.map((p) => (
                <li key={p.g}>
                  <Link href={`/gallery/built/${p.g}`} className="group block">
                    <span className="relative block aspect-square overflow-hidden rounded-sm bg-black">
                      {/* eslint-disable-next-line @next/next/no-img-element -- already sized webp files on Blob */}
                      <img src={`${p.url}/c1024.webp`} alt="" loading="lazy" className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.04]" />
                    </span>
                    <span className="mt-3 block truncate text-sm text-fg-2 group-hover:text-gold">{prettyTarget(p.target)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <nav aria-label="Next and previous entries" className="flex justify-between gap-6 border-t border-line py-12">
          {prev ? (
            <Link href={`/atlas/${prev.slug}`} className="flex items-center gap-4 text-fg-2 hover:text-gold">
              <ArrowLeft className="h-5 w-5 shrink-0" /> <span className="text-lg font-light md:text-2xl">{prev.name}</span>
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link href={`/atlas/${next.slug}`} className="flex items-center gap-4 text-right hover:text-gold">
              <span className="text-lg font-light md:text-2xl">{next.name}</span> <ArrowRight className="h-5 w-5 shrink-0" />
            </Link>
          )}
        </nav>
      </div>
    </article>
  );
}
