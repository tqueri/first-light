"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Poster } from "@/lib/poster";

const SkyTurn = dynamic(() => import("./sky-view").then((m) => m.SkyTurn), { ssr: false });

/**
 * On the home page's poster the evening goes by: the stars turn for the four hours before the printed minute, and stop
 * there. Loaded after the page itself; plays again when the pointer comes back to the poster.
 */
export function LiveSky({ poster }: { poster: Poster }) {
  const [on, setOn] = useState(false);
  const from = useMemo(() => ({ ...poster, t: poster.t - 4 * 3_600_000 }), [poster]);
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    if (calm()) return;
    const id = setTimeout(() => setOn(true), 1800);
    return () => clearTimeout(id);
  }, []);
  const done = useCallback(() => setOn(false), []);
  return (
    <div className="absolute inset-0" onPointerEnter={() => !calm() && setOn(true)}>
      {on && <SkyTurn from={from} to={poster} seconds={9} onDone={done} />}
    </div>
  );
}
