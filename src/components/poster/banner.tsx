import { ArrowDown } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { checkPoster, FRAMES, money, PROMISE, SHIPPING, SIZES, zonedTime } from "@/lib/poster";
import met from "../../../public/images/posters/met.webp";
import { serif } from "./fonts";
import { Framed } from "./frame";
import { LiveSky } from "./live-sky";
import { Room } from "./room";

const FROM = Math.min(...Object.values(SIZES).map((s) => s.price));

/** The poster in public/images/posters/met.webp, for the moving sky drawn over it. */
const MET = checkPoster({ t: zonedTime("2019-10-04", "20:45", "America/New_York"), tz: "America/New_York", lat: 40.71, lon: -74.01, place: "New York", title: "The night we met", note: "", style: "night", size: "12x18", names: true, webb: "", design: "atlas" })!;

/** The first screen of the site: a poster on a wall, and the way to make one. */
export function PosterBanner() {
  return (
    <section data-stage className="relative overflow-hidden bg-ink lg:flex lg:min-h-[min(100svh,980px)] lg:items-center">
      <Room room="evening" priority sizes="(min-width: 1024px) 125vw, 280vw" className="relative h-[54svh] min-h-[340px] w-full [--ax:.42] [--ay:.5] [--zoom:1] lg:absolute lg:inset-0 lg:h-full lg:[--ax:.68] lg:[--ay:.42] lg:[--zoom:1.08]">
        <Framed size="12x18" frame="oak" sweep>
          <Image src={met} placeholder="blur" alt="A framed star map poster titled The night we met: the sky over New York on 4 October 2019" sizes="(min-width: 1024px) 340px, 220px" preload className="block h-full w-full" />
          <LiveSky poster={MET} />
        </Framed>
      </Room>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[54svh] min-h-[340px] bg-gradient-to-t from-ink via-transparent to-ink/60 lg:hidden" />
      <div className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(90deg,rgb(3_4_7/.92)_0%,rgb(3_4_7/.72)_34%,transparent_60%),linear-gradient(0deg,rgb(3_4_7/.75)_0%,transparent_24%)] lg:block" />

      <div className="relative mx-auto w-full max-w-[1600px] px-5 pb-16 pt-6 md:px-8 lg:py-32">
        <h1 className={`${serif.variable} max-w-[11ch] text-balance text-[clamp(3.2rem,7vw,7.4rem)] font-[family-name:var(--font-poster)] font-medium leading-[1.02] tracking-[-0.01em]`}>The sky on the night you met.</h1>
        <p className="mt-6 max-w-[44ch] text-[17px] leading-relaxed text-fg-2">
          Give us a date and a place. We draw every star that was above you at that minute, and print it for your wall.
        </p>
        <div className="mt-9 flex flex-wrap items-center gap-3">
          <Link href="/poster" className="inline-flex h-13 items-center rounded-full bg-gold px-8 text-[15px] font-medium text-ink transition hover:bg-fg">Make your star map</Link>
          <a href="#webb" className="inline-flex h-13 items-center gap-2.5 rounded-full border border-line-2 px-6 text-[15px] text-fg transition hover:border-fg">
            Explore the universe <ArrowDown className="h-4 w-4" aria-hidden />
          </a>
        </div>
        <p className="mt-6 text-sm text-muted">{money(FROM)} for the poster, {money(FRAMES.oak.price)} more with a frame. Free delivery from {money(SHIPPING.freeFrom)}. {PROMISE.time} to {SHIPPING.where}.</p>
      </div>
    </section>
  );
}
