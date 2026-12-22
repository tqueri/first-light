import { Cormorant_Garamond } from "next/font/google";

/** The serif of the Atlas design. Loaded only where a poster is drawn. */
export const serif = Cormorant_Garamond({ subsets: ["latin", "latin-ext"], style: ["normal", "italic"], variable: "--font-poster", preload: false });
