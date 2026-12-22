import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintLoader } from "@/components/poster/client-only";
import { decodePoster, MAX_CODE, sidesOf } from "@/lib/poster";
import { posterSigned } from "@/lib/poster-sign";

export const metadata: Metadata = { title: "Print file", robots: { index: false, follow: false }, referrer: "no-referrer" };

type SP = Promise<Record<string, string | string[] | undefined>>;

/** The print file of a paid poster, or one face of a card (?side=inside). Only the signed link written into the Stripe order opens it. */
export default function PrintPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<div className="min-h-[80svh]" />}>
      <Sheet searchParams={searchParams} />
    </Suspense>
  );
}

async function Sheet({ searchParams }: { searchParams: SP }) {
  const { p, s, side = "front" } = await searchParams;
  if (typeof p !== "string" || typeof s !== "string" || p.length > MAX_CODE || !posterSigned(p, s)) notFound();
  const poster = decodePoster(p);
  const faces = poster ? sidesOf(poster) : [], face = faces.find((f) => f.side === side);
  if (!poster || !face) notFound();
  return <PrintLoader poster={poster} side={face.side} links={faces.map((f) => ({ side: f.side, href: `/poster/print?p=${p}&s=${s}&side=${f.side}` }))} />;
}
