import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SiteFooter } from "@/components/site-footer";
import { SiteNav } from "@/components/site-nav";
import { esaImage } from "@/lib/images";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "deepframe — The universe through Webb's eyes",
    template: "%s · deepframe",
  },
  description:
    "An interactive explorer built on the public data of the James Webb Space Telescope: every observation on the real sky, the flagship images at full resolution, raw frames you can colour yourself, and the cosmology behind the first galaxies.",
  openGraph: { siteName: "deepframe", type: "website", images: [{ url: esaImage("weic2205a", "screen") }] },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#030407",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body className="grain min-h-dvh">
        <SiteNav />
        <main>{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
