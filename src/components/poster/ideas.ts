import type { StaticImageData } from "next/image";
import type { DesignKey, FrameKey, StyleKey } from "@/lib/poster";
import birth from "../../../public/images/posters/birth.webp";
import met from "../../../public/images/posters/met.webp";
import missed from "../../../public/images/posters/missed.webp";
import sky from "../../../public/images/posters/sky.webp";
import wedding from "../../../public/images/posters/wedding.webp";
import type { RoomKey } from "./room";

export type Idea = { id: string; label: string; title: string; note: string; style: StyleKey; design: DesignKey; frame: Exclude<FrameKey, "none">; room: RoomKey; picture: StaticImageData };
/** Starting points: a look and words to change. The pictures are real posters of these; /poster?idea=birth opens one. */
export const IDEAS: Idea[] = [
  { id: "birth", label: "A birth", title: "Hello, little one", note: "The sky at your very first breath", style: "paper", design: "bold", frame: "black", room: "nursery", picture: birth },
  { id: "wedding", label: "A wedding", title: "We said yes", note: "And every star was there to see it", style: "night", design: "dome", frame: "black", room: "bedroom", picture: wedding },
  { id: "met", label: "The night you met", title: "The night we met", note: "", style: "night", design: "bold", frame: "black", room: "living", picture: met },
  { id: "missed", label: "Someone you miss", title: "Always up there", note: "Look up, and I am not so far", style: "night", design: "atlas", frame: "black", room: "living", picture: missed },
  { id: "sky", label: "Just the sky", title: "", note: "", style: "night", design: "full", frame: "white", room: "bedroom", picture: sky },
];
export const ideaText = (i: Idea) => (i.title ? `Star map poster titled ${i.title}` : "Poster with stars from edge to edge and no text");
