"use client";

import clsx from "clsx";
import { ChevronDown, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MENU, SHOP } from "@/lib/nav";
import { MirrorLogo } from "./mirror-logo";
import { useCart } from "./poster/cart";

const isAt = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

function CartLink() {
  const count = useCart().reduce((n, l) => n + l.qty, 0);
  return (
    <Link href="/cart" aria-label={count ? `Cart, ${count} ${count === 1 ? "item" : "items"}` : "Cart, empty"} className="relative flex h-10 w-10 items-center justify-center rounded-full text-fg-2 transition hover:text-fg">
      <ShoppingBag className="h-5 w-5" strokeWidth={1.6} aria-hidden />
      {count > 0 && <span className="absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold px-1 text-[11px] font-medium tabular-nums text-ink">{count}</span>}
    </Link>
  );
}

export function SiteNav() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  // The menu belongs to the page it was opened on, so navigating closes it without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  // the same for the groups of the wide menu
  const [group, setGroup] = useState<{ on: string; label: string } | null>(null);
  const shown = group?.on === pathname ? group.label : null;
  const bar = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!shown) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !bar.current?.contains(e.target as Node)) setGroup(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", away);
    };
  }, [shown]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const immersive = pathname === "/sky" || pathname === "/lab" || pathname === "/replay";

  return (
    <header
      className={clsx(
        "fixed inset-x-0 top-0 z-50 transition-[background,border-color,backdrop-filter] duration-500",
        scrolled || open || immersive
          ? "border-b border-line bg-ink/70 backdrop-blur-xl"
          : "border-b border-transparent",
      )}
    >
      <nav className="mx-auto flex h-16 max-w-[1600px] items-center gap-8 px-5 md:px-8">
        <Link href="/" className="group flex items-center gap-3" aria-label="deepframe — home">
          <MirrorLogo className="h-7 w-7 transition-transform duration-700 group-hover:rotate-[30deg]" />
          <span className="font-mono text-[12px] tracking-[0.32em] text-fg">DEEPFRAME</span>
        </Link>

        <ul ref={bar} className="hidden items-center gap-1 lg:flex">
          {[SHOP, ...MENU.direct].map((item) => {
            const active = isAt(pathname, item.href) || (item === SHOP && isAt(pathname, SHOP.also));
            return (
              <li key={item.href}>
                <Link href={item.href} className={clsx("relative block rounded-full px-3.5 py-2 text-sm transition-colors", item === SHOP ? "text-gold hover:text-fg" : active ? "text-fg" : "text-fg-2 hover:text-fg")}>
                  {item.label}
                  {active && <span className="absolute inset-x-3.5 -bottom-[14px] h-px bg-gold" />}
                </Link>
              </li>
            );
          })}
          {MENU.groups.map((g) => {
            const active = g.items.some((i) => isAt(pathname, i.href)), on = shown === g.label;
            return (
              <li key={g.label} className="relative">
                <button type="button" aria-expanded={on} onClick={() => setGroup(on ? null : { on: pathname, label: g.label })} className={clsx("relative flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm transition-colors", active || on ? "text-fg" : "text-fg-2 hover:text-fg")}>
                  {g.label}
                  <ChevronDown className={clsx("h-3.5 w-3.5 transition-transform", on && "rotate-180")} aria-hidden />
                  {active && <span className="absolute inset-x-3.5 -bottom-[14px] h-px bg-gold" />}
                </button>
                {on && (
                  <ul className="absolute left-0 top-[calc(100%+16px)] w-[340px] rounded-md border border-line-2 bg-ink-2 p-2 shadow-[0_24px_60px_rgb(0_0_0/.6)]">
                    {g.items.map((i) => (
                      <li key={i.href}>
                        <Link href={i.href} onClick={() => setGroup(null)} className="block rounded px-3.5 py-2.5 transition hover:bg-white/[.06]">
                          <span className={clsx("block text-[15px]", isAt(pathname, i.href) ? "text-gold" : "text-fg")}>{i.label}</span>
                          <span className="mt-0.5 block text-[13px] leading-snug text-muted">{i.blurb}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>

        <div className="ml-auto flex items-center gap-2">
          <CartLink />
          <button
            type="button"
            onClick={() => setOpenOn(open ? null : pathname)}
            className="flex h-9 w-9 flex-col items-center justify-center gap-1.5 rounded-full border border-line lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
          >
            <span className={clsx("h-px w-4 bg-fg transition", open && "translate-y-[3.5px] rotate-45")} />
            <span className={clsx("h-px w-4 bg-fg transition", open && "-translate-y-[3.5px] -rotate-45")} />
          </button>
        </div>
      </nav>

      {open && (
        // the header is fixed, so a menu taller than the screen has to scroll by itself (dvh: without the browser's bars)
        <div className="max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-t border-line bg-ink/95 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl lg:hidden">
          <ul>
            {[SHOP, ...MENU.direct].map((item) => (
              <li key={item.href} className="border-b border-line">
                <Link href={item.href} onClick={() => setOpenOn(null)} className={clsx("block py-3 text-2xl font-light tracking-tight", item === SHOP && "text-gold")}>{item.label}</Link>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-x-6 pt-5">
            {MENU.groups.map((g) => (
              <div key={g.label}>
                <p className="text-sm text-muted">{g.label}</p>
                <ul className="mt-1">
                  {g.items.map((i) => (
                    <li key={i.href}><Link href={i.href} onClick={() => setOpenOn(null)} className="block py-2.5 text-[17px] text-fg">{i.label}</Link></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </header>
  );
}
