import type { Metadata } from "next";
import Link from "next/link";
import { TonightLoader } from "@/components/tonight/tonight-loader";

export const metadata: Metadata = {
  title: "Tonight",
  description:
    "The real sky above you tonight: which planets, star clusters and galaxies are up, when to go out and where to look, with or without binoculars.",
  openGraph: { images: [{ url: "/images/tonight-share.jpg", width: 1200, height: 630 }] },
};

export default function TonightPage() {
  return (
    <>
      <h1 className="sr-only">The sky tonight</h1>
      <TonightLoader />
      <section className="border-t border-line">
        <div className="mx-auto grid max-w-[1600px] gap-10 px-5 py-16 text-sm leading-relaxed text-muted md:grid-cols-3 md:px-8">
          <div>
            <h2 className="mb-3 text-base text-fg">Before you go out</h2>
            Give your eyes twenty minutes without a screen; they get far better in the dark. Check the weather too: this
            page does not know about clouds.
          </div>
          <div>
            <h2 className="mb-3 text-base text-fg">What is real</h2>
            The Moon, planets and stars are placed for your time and position. The hills are invented, and the Moon is
            drawn larger than it looks until you zoom in.
          </div>
          <div>
            <h2 className="mb-3 text-base text-fg">Do not expect the photographs</h2>
            To the eye a nebula or a galaxy is a soft grey glow, never colourful. Webb sees infrared light with a mirror
            6.5 m wide. Compare them in the <Link href="/gallery" className="text-fg-2 underline underline-offset-4 hover:text-gold">gallery</Link>.
          </div>
        </div>
      </section>
    </>
  );
}
