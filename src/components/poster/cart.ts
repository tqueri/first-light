"use client";

import { useSyncExternalStore } from "react";
import { MAX_LINES, MAX_QTY } from "@/lib/poster";

/** The cart lives in this browser only: a list of poster codes and how many of each. */
export type CartLine = { code: string; qty: number };
const KEY = "deepframe:cart";
const NONE: CartLine[] = [];
let last: { raw: string | null; lines: CartLine[] } = { raw: null, lines: NONE };
/** used when the browser blocks storage */
let memory: string | null = null;
const listeners = new Set<() => void>();

function read(): CartLine[] {
  let raw = memory;
  try {
    raw = localStorage.getItem(KEY) ?? memory;
  } catch {
    // blocked: keep what is in memory
  }
  if (raw === last.raw) return last.lines;
  let lines = NONE;
  try {
    const x = JSON.parse(raw ?? "[]") as CartLine[];
    if (Array.isArray(x)) lines = x.filter((l) => typeof l?.code === "string" && Number.isInteger(l.qty) && l.qty > 0).slice(0, MAX_LINES);
  } catch {
    // damaged: start again with an empty cart
  }
  last = { raw, lines };
  return lines;
}
function write(lines: CartLine[]) {
  memory = JSON.stringify(lines);
  try {
    localStorage.setItem(KEY, memory);
  } catch {
    // the cart then lasts until the page closes
  }
  listeners.forEach((f) => f());
}
function subscribe(f: () => void) {
  listeners.add(f);
  window.addEventListener("storage", f);
  return () => {
    listeners.delete(f);
    window.removeEventListener("storage", f);
  };
}

export const useCart = () => useSyncExternalStore(subscribe, read, () => NONE);
/** False when the cart is full. */
export function addToCart(code: string): boolean {
  const lines = read(), same = lines.find((l) => l.code === code);
  if (!same && lines.length >= MAX_LINES) return false;
  write(same ? lines.map((l) => (l === same ? { ...l, qty: Math.min(MAX_QTY, l.qty + 1) } : l)) : [...lines, { code, qty: 1 }]);
  return true;
}
export const setQty = (code: string, qty: number) => write(read().flatMap((l) => (l.code !== code ? [l] : qty > 0 ? [{ code, qty: Math.min(MAX_QTY, qty) }] : [])));
export const clearCart = () => write([]);
