import type { MetadataRoute } from "next";
import { ATLAS_ENTRIES } from "@/lib/atlas";
import { getBuiltFeatured } from "@/lib/built";
import { getGallery } from "@/lib/data";
import { NAV, SHOP } from "@/lib/nav";
import { SITE_URL } from "@/lib/site";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [gallery, built] = await Promise.all([getGallery(), getBuiltFeatured()]);
  return [
    { url: SITE_URL },
    ...[SHOP.href, SHOP.also, ...NAV.map((n) => n.href)].map((href) => ({ url: SITE_URL + href })),
    ...ATLAS_ENTRIES.map((e) => ({ url: `${SITE_URL}/atlas/${e.slug}` })),
    ...gallery.map((g) => ({ url: `${SITE_URL}/gallery/${g.id}` })),
    ...built.map((b) => ({ url: `${SITE_URL}/gallery/built/${b.g}` })),
  ];
}
