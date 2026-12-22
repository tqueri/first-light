import { Cormorant_Garamond } from "next/font/google";
import localFont from "next/font/local";

/** The serif of the drawings. Loaded only where one is shown. */
const letters = Cormorant_Garamond({ subsets: ["latin", "latin-ext"], style: ["normal", "italic"], variable: "--font-poster", preload: false });
/** Five signs of our own that the serif lacks: ♥ ★ ✦ ☾ ∞. Without them the printer would get an empty box for a heart. */
export const signs = localFont({ src: "./signs.woff2", variable: "--font-signs", preload: false, adjustFontFallback: false });
export const serif = { style: letters.style, variable: `${letters.variable} ${signs.variable}` };
/** The signs come first: the serif has a stand-in on some computers, with a heart of its own. */
export const SERIF = "var(--font-signs), var(--font-poster), serif";
