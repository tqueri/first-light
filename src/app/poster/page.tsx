import type { Metadata } from "next";
import { DesignerLoader } from "@/components/poster/client-only";

export const metadata: Metadata = {
  title: "The sky on your date",
  description: "A printed map of the real sky over your place at your moment: the stars, planets and Moon of a birthday, a wedding or the night you met.",
};

export default function PosterPage() {
  return <DesignerLoader />;
}
