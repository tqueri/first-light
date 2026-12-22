"use client";

import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { fmtInt } from "@/lib/format";

export type IndexEntry = { slug: string; name: string; is: string; words: string; n: number | null; image: string | null };
export type IndexChapter = { id: string; title: string; intro: string; entries: IndexEntry[] };

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** The list of entries with a search box; on a wide screen the picture of the entry under the pointer stands beside it. */
export function AtlasIndex({ chapters }: { chapters: IndexChapter[] }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState<IndexEntry>(chapters[0].entries[0]);
  const words = plain(useDeferredValue(q)).split(/\s+/).filter(Boolean);
  /** 2: the name matches, 1: the text does, 0: neither */
  const score = (e: IndexEntry) => {
    const name = plain(e.name);
    if (words.every((w) => name.includes(w))) return 2;
    const all = `${name} ${plain(e.is)} ${plain(e.words)}`;
    return words.every((w) => all.includes(w)) ? 1 : 0;
  };
  const found = chapters.flatMap((c) => c.entries).filter(score).sort((a, b) => score(b) - score(a));
  const shown: IndexChapter[] = !words.length
    ? chapters
    : found.length
      ? [{ id: "found", title: `${found.length} found`, intro: "", entries: found }]
      : [];

  return (
    <div className="grid gap-x-16 lg:grid-cols-12">
      <div className="lg:col-span-7">
        <label className="block border-b border-line-2 focus-within:border-gold">
          <span className="sr-only">Search the Atlas</span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search: comet, dust, Einstein, gold…"
            className="w-full bg-transparent py-4 text-xl font-light outline-none placeholder:text-muted md:text-2xl"
          />
        </label>

        {shown.map((c) => (
          <section key={c.id} id={c.id} className="scroll-mt-24 pt-16">
            <h2 className="text-2xl font-light tracking-tight md:text-3xl">{c.title}</h2>
            {c.intro && <p className="mt-2 max-w-xl text-[15px] text-muted">{c.intro}</p>}
            <ul className="mt-6">
              {c.entries.map((e) => (
                <li key={e.slug} className="border-t border-line last:border-b">
                  <Link
                    href={`/atlas/${e.slug}`}
                    onPointerEnter={() => setAt(e)}
                    onFocus={() => setAt(e)}
                    className="group flex items-center gap-4 py-4"
                  >
                    {e.image && (
                      // eslint-disable-next-line @next/next/no-img-element -- ready-made thumbnails
                      <img src={e.image} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-sm object-cover lg:hidden" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block text-lg group-hover:text-gold">{e.name}</span>
                      <span className="block text-sm leading-relaxed text-muted">{e.is}</span>
                    </span>
                    {!!e.n && (
                      <span className="hidden shrink-0 text-right text-xs leading-tight text-muted sm:block">
                        <span className="block font-mono text-sm tabular-nums text-fg-2">{fmtInt(e.n)}</span>
                        {e.n === 1 ? "Webb look" : "Webb looks"}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!shown.length && (
          <p className="pt-16 text-[15px] text-muted">
            Nothing here about “{q}”. For a single object, try the{" "}
            <Link href="/archive" className="text-fg underline underline-offset-4">archive search</Link>.
          </p>
        )}
      </div>

      <div className="hidden lg:col-span-5 lg:block" aria-hidden>
        <div className="sticky top-24 h-[calc(100svh-8rem)] overflow-hidden rounded-sm bg-ink-2">
          {at.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={at.image} src={at.image} alt="" className="absolute inset-0 h-full w-full animate-[replay-in_.6s_ease-out_both] object-cover" />
          )}
          <p className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/90 to-transparent p-7 pt-28 text-2xl font-light leading-snug">
            {at.image ? at.name : at.is}
          </p>
        </div>
      </div>
    </div>
  );
}
