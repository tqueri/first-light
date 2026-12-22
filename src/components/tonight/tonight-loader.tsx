"use client";

import dynamic from "next/dynamic";

/** Everything here depends on the reader's clock and place, so there is nothing to prepare on the server. */
export const TonightLoader = dynamic(() => import("./tonight-sky").then((m) => m.TonightSky), {
  ssr: false,
  loading: () => <div className="flex h-[100svh] min-h-[620px] items-center justify-center text-sm text-muted">Working out your sky…</div>,
});
