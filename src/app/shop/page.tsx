import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { serif } from "@/components/poster/fonts";
import { Framed } from "@/components/poster/frame";
import { IDEAS, ideaText } from "@/components/poster/ideas";
import { Room } from "@/components/poster/room";
import { FRAMES, GIFTS, money, PROMISE, SECOND, SELLER, SHIPPING, SIZES } from "@/lib/poster";
import met from "../../../public/images/posters/met.webp";
import wedding from "../../../public/images/posters/wedding.webp";
import bottle from "../../../public/images/products/bottle-met.webp";
import card from "../../../public/images/products/card-birthday.webp";
import mug from "../../../public/images/products/mug-met.webp";

export const metadata: Metadata = {
  title: "Shop",
  description: "The real sky over your place at your moment, printed on a framed poster, a print, a mug, a bottle or a card.",
};

const HEAD = `${serif.variable} font-[family-name:var(--font-poster)] font-medium leading-[1.02] tracking-[-0.01em]`;
const PICTURE = "relative block aspect-[4/5] w-full overflow-hidden rounded-md";
/** The first of the five takes two places until there is room for all of them side by side. */
const FIRST = "relative block aspect-[5/4] w-full overflow-hidden rounded-md md:aspect-[33/20] xl:aspect-[4/5]";
const framed = SIZES["12x18"].price + FRAMES.black.price;

/** Everything one can buy. Each opens the page where it is made. */
const PRODUCTS: { href: string; name: string; text: string; price: number; picture: ReactNode }[] = [
  {
    href: "/poster", name: "Framed poster", price: framed,
    text: "12 × 18 in, in a black, oak or white wooden frame. What you need to hang it comes with it.",
    picture: (
      <Room room="living" priority sizes="(min-width: 1280px) 30vw, 100vw" className={`${FIRST} [--zoom:1.35] md:[--zoom:1.05] xl:[--zoom:1.35]`}>
        <Framed size="12x18" frame="black"><Image src={met} placeholder="blur" preload sizes="(min-width: 1024px) 220px, 30vw" alt="Framed star map poster titled The night we met, on a green wall" className="block h-full w-full" /></Framed>
      </Room>
    ),
  },
  {
    href: "/poster?frame=none", name: "Poster", price: SIZES["12x18"].price,
    text: "Without a frame, 12 × 18 in or A3, on thick matte paper.",
    picture: (
      <Room room="bedroom" sizes="(min-width: 1024px) 40vw, 90vw" className={`${PICTURE} [--zoom:1.35]`}>
        <Framed size="12x18" frame="none"><Image src={wedding} placeholder="blur" sizes="(min-width: 1024px) 220px, 30vw" alt="Star map poster titled We said yes, without a frame" className="block h-full w-full" /></Framed>
      </Room>
    ),
  },
  {
    href: "/poster?on=mug", name: GIFTS.mug.label, price: GIFTS.mug.price,
    text: "Ceramic, 11 oz. The whole horizon of your night goes around it.",
    picture: <span className={PICTURE}><Image src={mug} fill placeholder="blur" sizes="(min-width: 1024px) 25vw, 50vw" alt="Mug with a night sky over a forest, titled The night we met" className="object-cover" /></span>,
  },
  {
    href: "/poster?on=bottle", name: GIFTS.bottle.label, price: GIFTS.bottle.price,
    text: "Stainless steel, 17 oz, black or white. A forest under your stars, all the way around.",
    picture: <span className={PICTURE}><Image src={bottle} fill placeholder="blur" sizes="(min-width: 1280px) 20vw, (min-width: 768px) 33vw, 50vw" alt="Black steel bottle with stars over a forest, titled The night we met" className="object-cover" /></span>,
  },
  {
    href: "/poster?on=card", name: GIFTS.card.label, price: GIFTS.card.price,
    text: "4 × 6 in, with its envelope. The sky they were born under in front, your words inside.",
    picture: <span className={PICTURE}><Image src={card} fill placeholder="blur" sizes="(min-width: 1024px) 25vw, 50vw" alt="Folded card with a star map, titled Happy birthday Emma, standing on its envelope" className="object-cover" /></span>,
  },
];

const PROMISES = [
  ["Made for you", `${PROMISE.time} by ${SELLER}.`],
  ["Delivery", `To ${SHIPPING.where}. ${money(SHIPPING.price)} per order, free from ${money(SHIPPING.freeFrom)}.`],
  ["One for each of you", `${SECOND.label} in the same order.`],
  ["If something is wrong", `${PROMISE.replace}.`],
];

export default function ShopPage() {
  return (
    <div className="mx-auto max-w-[1500px] px-5 pb-24 pt-24 md:px-8 lg:pt-32">
      <h1 className={`${HEAD} max-w-[18ch] text-balance text-[clamp(2.7rem,5vw,5rem)]`}>Your sky, on the wall or in your hands</h1>
      <p className="mt-5 max-w-[52ch] text-[17px] leading-relaxed text-fg-2">Pick a date and a place. We draw the real sky of that minute, every star where it was, and print it for you.</p>

      <ul className="mt-12 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:gap-x-5 xl:grid-cols-5">
        {PRODUCTS.map((p, i) => (
          <li key={p.href} data-stage className={i ? undefined : "col-span-2 xl:col-span-1"}>
            <Link href={p.href} className="group block">
              {p.picture}
              <span className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="text-xl font-light text-fg transition group-hover:text-gold xl:text-lg 2xl:text-xl">{p.name}</span>
                <span className="tabular-nums text-fg">{money(p.price)}</span>
              </span>
              <span className="mt-1.5 block text-sm leading-relaxed text-fg-2">{p.text}</span>
              {p.price >= SHIPPING.freeFrom && <span className="mt-1 block text-sm text-gold">Free delivery</span>}
            </Link>
          </li>
        ))}
      </ul>

      <h2 className={`${HEAD} mt-24 text-[clamp(2.2rem,3.4vw,3.3rem)]`}>Whose sky will it be?</h2>
      <p className="mt-3 text-[15px] text-fg-2">Start from one of these, then put in your own date, place and words.</p>
      <ul className="mt-9 grid grid-cols-2 gap-x-4 gap-y-9 md:grid-cols-3 lg:grid-cols-5 lg:gap-x-5">
        {IDEAS.map((i) => (
          <li key={i.id} data-stage>
            <Link href={`/poster?idea=${i.id}`} className="group block">
              <Room room={i.room} sizes="(min-width: 1024px) 28vw, 70vw" className={`${PICTURE} [--zoom:1.15]`}>
                <Framed size="12x18" frame={i.frame}><Image src={i.picture} placeholder="blur" sizes="(min-width: 768px) 180px, 120px" alt={ideaText(i)} className="block h-full w-full" /></Framed>
              </Room>
              <span className="mt-3.5 block text-[15px] text-fg transition group-hover:text-gold">{i.label}</span>
            </Link>
          </li>
        ))}
      </ul>

      <dl className="mt-20 grid gap-x-10 gap-y-7 border-t border-line pt-9 text-[15px] leading-relaxed sm:grid-cols-2 lg:grid-cols-4">
        {PROMISES.map(([name, text]) => <div key={name}><dt className="text-lg font-light text-fg">{name}</dt><dd className="mt-1.5 text-fg-2">{text}</dd></div>)}
      </dl>
    </div>
  );
}
