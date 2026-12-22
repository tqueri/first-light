import type { Metadata } from "next";
import { AtlasIndex, type IndexChapter } from "@/components/atlas/atlas-index";
import { ATLAS, ATLAS_ENTRIES } from "@/lib/atlas";
import { getAtlasCounts } from "@/lib/atlas-data";
import { esaImage } from "@/lib/images";

export const metadata: Metadata = {
  title: "Atlas",
  description: `What everything out there is, in plain language: ${ATLAS_ENTRIES.length} short entries on planets, stars, galaxies, black holes and the universe itself, with Webb's pictures and data.`,
  openGraph: { images: [{ url: esaImage("weic2316a", "screen") }] },
};

export default async function AtlasPage() {
  const counts = await getAtlasCounts();
  const chapters: IndexChapter[] = ATLAS.map((c) => ({
    id: c.id,
    title: c.title,
    intro: c.intro,
    entries: c.entries.map((e) => ({
      slug: e.slug,
      name: e.name,
      is: e.is,
      words: [...e.text.map((t) => t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")), ...e.facts.flat()].join(" "),
      n: counts[e.slug] ?? null,
      image: e.pictures?.length ? esaImage(e.pictures[0], "thumb700x") : (e.local?.src ?? null),
    })),
  }));
  return (
    <div className="mx-auto max-w-[1600px] px-5 pb-32 pt-36 md:px-8 md:pt-44">
      <h1 className="display max-w-[14ch] text-[clamp(3rem,8vw,8rem)]">What is out there?</h1>
      <p className="mb-14 mt-8 max-w-xl text-[17px] leading-relaxed text-fg-2">
        {ATLAS_ENTRIES.length} short answers, from the rocks next door to the edge of what is known. Look something up, or
        start at the top and read it like a book.
      </p>
      <AtlasIndex chapters={chapters} />
    </div>
  );
}
