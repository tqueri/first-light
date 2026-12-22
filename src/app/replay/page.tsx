import type { Metadata } from "next";
import Link from "next/link";
import { ReplayPlayer } from "@/components/replay/replay-player";

export const metadata: Metadata = {
  title: "Replay",
  description:
    "Watch the James Webb Space Telescope's whole mission in minutes: every public observation in the order it was made, where the telescope turned, and the pictures it brought back.",
  openGraph: { images: [{ url: "/images/replay-share.jpg", width: 1200, height: 630 }] },
};

export default function ReplayPage() {
  return (
    <>
      <section className="relative h-[100svh] min-h-[600px] pt-16">
        <ReplayPlayer />
      </section>

      <section className="border-t border-line">
        <div className="mx-auto max-w-[1600px] px-5 py-24 md:px-8 md:py-32">
          <h2 className="display max-w-[18ch] text-[clamp(2.2rem,4.4vw,4.2rem)]">Webb can never look back at the Sun.</h2>
          <div className="prose-space mt-10 max-w-[62ch]">
            <p>
              Its mirror has to stay below −220 °C, so the sunshield must always stand between the telescope and the
              Sun. That leaves a ring of sky, 85° to 135° away from the Sun, where Webb is allowed to point: the gold
              band on the globe.
            </p>
            <p>
              As Webb circles the Sun with the Earth, the ring sweeps over the whole sky. Most targets come into reach
              twice a year. Only two small patches, around the poles of the Earth&apos;s orbit, can be watched all year.
            </p>
          </div>

          <div className="mt-20 grid gap-10 border-t border-line pt-12 text-sm leading-relaxed text-muted md:grid-cols-3">
            <div>
              <h3 className="mb-3 text-base text-fg">What is real</h3>
              The date, place and instrument of every observation come from NASA&apos;s MAST archive. The Sun and the
              allowed ring are computed for each date. Pictures were built on deepframe from the data of the observation
              being shown; they are not official images.
            </div>
            <div>
              <h3 className="mb-3 text-base text-fg">What is simplified</h3>
              You see the globe of the sky from outside, with Webb far too large at its centre. While playing, Webb turns
              to one observation every few seconds and the others only light up. Pause and use the arrow keys to go
              through every one. The path between two targets is drawn, not recorded.
            </div>
            <div>
              <h3 className="mb-3 text-base text-fg">What is missing</h3>
              Only public data is here. Many observations stay private to their team for up to a year, so the last twelve
              months look quieter than they were. For the same reason, Webb has turned more than the counter says. To see the
              places themselves, open the <Link href="/sky" className="text-fg-2 underline underline-offset-4 hover:text-gold">sky map</Link>.
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
