"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import { clearCart } from "./cart";

const wait = () => <div className="flex min-h-[80svh] items-center justify-center text-sm text-muted">Placing the stars…</div>;

/** The designer starts from the reader's own time zone and the cart from their browser: nothing to prepare on the server. */
export const DesignerLoader = dynamic(() => import("./designer").then((m) => m.PosterDesigner), { ssr: false, loading: wait });
export const CartLoader = dynamic(() => import("./cart-view").then((m) => m.CartView), { ssr: false, loading: () => <p className="py-10 text-muted">Opening your cart…</p> });
export const PrintLoader = dynamic(() => import("./print-sheet").then((m) => m.PrintSheet), { ssr: false, loading: wait });

/** Rendered once an order is paid. */
export function EmptyCart() {
  useEffect(() => clearCart(), []);
  return null;
}
