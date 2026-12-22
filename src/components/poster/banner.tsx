import { ArrowDown } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { FRAMES, money, PROMISE, SHIPPING, SIZES } from "@/lib/poster";
import met from "../../../public/images/posters/met.webp";
import { serif } from "./fonts";
import { Framed } from "./frame";
import { Room } from "./room";

const FROM = Math.min(...Object.values(SIZES).map((s) => s.price));

/** The first screen of the site: a poster on a wall, and the way to make one. */
export function PosterBanner() {
  return (
    <section data-stage className="relative flex min-h-svh flex-col overflow-hidden bg-ink lg:justify-center">
      {/* on a phone the wall takes the height that the words leave, and fades out behind them */}
      <div className="relative min-h-[236px] flex-1 lg:absolute lg:inset-0">
        <Room room="evening" priority quality={97} sizes="(min-width: 1024px) max(108vw, 192vh), 280vw" className="absolute inset-x-0 -bottom-24 top-0 [--ax:.42] [--ay:.46] [--zoom:1.4] lg:bottom-0 lg:[--ax:.68] lg:[--ay:.42] lg:[--zoom:1.08]">
          <Framed size="12x18" frame="black" sweep>
            <Image src={met} placeholder="blur" alt="A framed star map poster titled The night we met: the sky over New York on 4 October 2019" sizes="(min-width: 1024px) 24vw, 220px" preload className="block h-full w-full" />
          </Framed>
        </Room>
        <div className="pointer-events-none absolute inset-x-0 -bottom-24 top-0 bg-gradient-to-t from-ink via-transparent to-ink/60 lg:hidden" />
      </div>
      <div className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(90deg,rgb(3_4_7/.92)_0%,rgb(3_4_7/.72)_34%,transparent_60%),linear-gradient(0deg,rgb(3_4_7/.75)_0%,transparent_24%)] lg:block" />

      <div className="relative mx-auto w-full max-w-[1600px] px-5 pb-8 pt-5 md:px-8 lg:py-32">
        <h1 className={`${serif.variable} max-w-[11ch] text-balance text-[clamp(2.8rem,7vw,7.4rem)] font-[family-name:var(--font-poster)] font-medium leading-[1.02] tracking-[-0.01em]`}>The sky on the night you met.</h1>
        <p className="mt-4 max-w-[44ch] text-base leading-relaxed text-fg-2 lg:mt-6 lg:text-[17px]">
          Give us a date and a place. We draw every star that was above you at that minute, and print it for your wall.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3 lg:mt-9">
          <Link href="/poster" className="inline-flex h-13 items-center rounded-full bg-gold px-8 text-[15px] font-medium text-ink transition hover:bg-fg">Make your star map</Link>
          <a href="#webb" aria-label="Explore the universe" className="inline-flex h-13 w-13 items-center justify-center gap-2.5 rounded-full border border-line-2 text-[15px] text-fg transition hover:border-fg sm:w-auto sm:px-6">
            <span className="hidden sm:inline">Explore the universe</span> <ArrowDown className="h-4 w-4" aria-hidden />
          </a>
        </div>
        <p className="mt-4 max-w-[62ch] text-sm leading-relaxed text-muted lg:mt-6">From {money(FROM)}, or {money(SIZES["12x18"].price + FRAMES.black.price)} framed with free delivery. {PROMISE.time} to {SHIPPING.where}. <Link href="/shop" className="text-fg-2 underline decoration-line-2 underline-offset-4 transition hover:text-gold">See the whole shop</Link></p>
      </div>
    </section>
  );
}
