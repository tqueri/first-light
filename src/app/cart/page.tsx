import type { Metadata } from "next";
import { CartLoader } from "@/components/poster/client-only";
import { stripeIsTest } from "@/lib/stripe";

export const metadata: Metadata = { title: "Cart", robots: { index: false } };

export default function CartPage() {
  return (
    <div className="mx-auto min-h-[70svh] max-w-[1200px] px-5 pb-24 pt-28 md:px-8 md:pt-36">
      <h1 className="display mb-10 text-[clamp(2.2rem,4.4vw,4.2rem)]">Your cart</h1>
      <CartLoader test={stripeIsTest()} />
    </div>
  );
}
