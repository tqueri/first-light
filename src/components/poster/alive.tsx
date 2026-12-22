"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Makes a framed poster answer the mouse like an object one walks past: it turns a few degrees, and through --tx and
 * --ty (-1 to 1) its shadow and the reflection in the glass move too (frame.tsx). Reacts to the nearest [data-stage].
 * `still` holds it flat while a film is drawn over it. Nothing happens on touch screens or with reduced motion.
 */
export function Alive({ still = false, children }: { still?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const e = box.current!, area = e.closest<HTMLElement>("[data-stage]") ?? e;
    if (still || !matchMedia("(hover: hover) and (pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0, tx = 0, ty = 0, x = 0, y = 0;
    const set = () => {
      e.style.setProperty("--tx", x.toFixed(4));
      e.style.setProperty("--ty", y.toFixed(4));
    };
    const step = () => {
      x += (tx - x) * 0.1;
      y += (ty - y) * 0.1;
      set();
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(step) : 0;
    };
    const to = (a: number, b: number) => {
      [tx, ty] = [a, b];
      raf ||= requestAnimationFrame(step);
    };
    const move = (ev: PointerEvent) => {
      const r = area.getBoundingClientRect();
      to(((ev.clientX - r.left) / r.width) * 2 - 1, ((ev.clientY - r.top) / r.height) * 2 - 1);
    };
    const leave = () => to(0, 0);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", leave);
      [x, y] = [0, 0];
      set();
    };
  }, [still]);
  return (
    <div ref={box} style={{ transform: "perspective(calc(var(--mm) * 1500)) rotateX(calc(var(--ty, 0) * -5deg)) rotateY(calc(var(--tx, 0) * 8deg))" }}>
      {children}
    </div>
  );
}
