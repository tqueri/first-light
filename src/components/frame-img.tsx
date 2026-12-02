/* eslint-disable @next/next/no-img-element -- deliberate, see below */

/**
 * An /api/frame image (already sized and long-cached by the CDN). A plain <img>: next/image adds a per-deploy
 * `dpl` query to local images, which would make every deploy throw the cache away and re-render them all.
 * Fills its positioned parent, like next/image's `fill`.
 */
export function FrameImg({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  return <img src={src} alt={alt} loading="lazy" decoding="async" className={`absolute inset-0 h-full w-full ${className}`} />;
}
