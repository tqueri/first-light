import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Reveal } from "@/components/reveal";
import { ScaleBackdrop } from "@/components/scale/backdrop";
import { Odometer } from "@/components/scale/odometer";
import { OBSERVABLE_RADIUS_GLY } from "@/lib/cosmology";
import { getGalleryRefs } from "@/lib/data";
import { esaDetailSize, esaImage, esaPage } from "@/lib/images";
import { STOPS } from "@/lib/scale-stops";

export const metadata: Metadata = {
  title: "The Scale of Everything",
  description:
    "A scroll-driven journey from Earth's surface to the most distant galaxy ever confirmed and the edge of the observable universe, through James Webb's images.",
};

const KEYS = STOPS.map((s) => s.key);

/** What the backdrop is made of, and where it stops being a photograph. */
const SCENE_NOTES: [string, string][] = [
  [
    "The Solar System",
    "The Earth, the Moon and the planets are where they were at 12:20 UTC on 25 December 2021, the minute Webb launched (JPL orbital elements, Meeus' lunar theory). The Earth is lit as it was then. Voyager 1 and 2 are at the distances they have reached today.",
  ],
  [
    "Earth, Moon, Sun",
    "Earth: NASA's Blue Marble and Black Marble maps. Moon: NASA's Lunar Reconnaissance Orbiter. Sun: NASA's Solar Dynamics Observatory in extreme ultraviolet (171 Å), five minutes before the launch. The gold is a colour given to light no eye can see.",
  ],
  [
    "Stars",
    "22,000 stars at their measured distances, from the HYG database (Hipparcos, Yale and Gliese catalogues, CC BY-SA 4.0). The Milky Way's glow in the sky is NASA's Deep Star Maps, built from Gaia.",
  ],
  [
    "The Milky Way from outside",
    "An illustration (NASA/JPL-Caltech/R. Hurt): nobody has seen our galaxy from there. The places marked on it are at their measured positions.",
  ],
  [
    "Galaxies",
    "43,000 galaxies from the 2MASS Redshift Survey, placed by their redshift. Each is drawn as a small photograph of a real galaxy (sixteen of them, from the Legacy Surveys and the Sloan survey), far larger than life, or it could not be seen at all. The empty band is where the Milky Way hides the view.",
  ],
  [
    "The deep universe",
    "93,000 quasars, one in eight of the Sloan Digital Sky Survey's catalogue (DR16Q), drawn with the same galaxy photographs. They redden with distance, as their light really does: the expansion of space stretches it towards the red, which is why Webb looks in the infrared. The wedges are where Sloan looked. The rest of the sky is not empty, only unmapped here.",
  ],
  [
    "The last sphere",
    "The Planck satellite's 2018 map of the cosmic microwave background (ESA and the Planck Collaboration), smoothed to one degree and shown in this site's colours: blue is colder, gold is hotter, by a few hundred millionths of a degree.",
  ],
];

export default async function ScalePage() {
  const refs = await getGalleryRefs(STOPS.flatMap((s) => (s.image ? [s.image.id] : [])));

  return (
    <>
      <ScaleBackdrop keys={KEYS} />
      <section className="relative flex min-h-[100svh] items-end overflow-hidden">
        <div className="relative mx-auto w-full max-w-[1600px] px-5 pb-24 md:px-8">
          <p className="eyebrow animate-fade-up">A journey in {STOPS.length} stops</p>
          <h1 className="display mt-6 max-w-[14ch] animate-fade-up text-[clamp(3rem,9vw,10rem)] [animation-delay:150ms]">
            The Scale of Everything
          </h1>
          <p className="mt-8 max-w-xl animate-fade-up text-[17px] leading-relaxed text-fg-2 [animation-delay:300ms]">
            Scroll outward from Earth&apos;s surface. The counter tracks how far the light has travelled, from
            thousands of kilometres to billions of light-years. Every astronomical image along the way was taken by Webb.
          </p>
          <p className="mt-16 animate-fade-up font-mono text-[10px] tracking-[0.3em] text-dim uppercase [animation-delay:500ms]">
            ↓ Scroll
          </p>
        </div>
      </section>

      <div data-journey className="relative">
        {STOPS.map((s, i) => {
          const ref = s.image ? refs[s.image.id] : undefined;
          const flip = i % 2 === 1;
          return (
            <section key={s.key} data-stop data-logkm={Math.log10(s.km)} className="scale-stop relative">
              <div data-pin className="scale-pin flex items-center py-20">
                <div className="mx-auto grid w-full max-w-[1600px] items-center gap-12 px-5 md:grid-cols-12 md:px-8">
                  <div className={"scale-text md:col-span-5 " + (flip ? "md:order-2 md:col-start-8" : "")}>
                    <p className="font-mono text-[11px] text-gold">
                      {String(i + 1).padStart(2, "0")} / {String(STOPS.length).padStart(2, "0")}
                    </p>
                    <p className="eyebrow mt-6">{s.where}</p>
                    <h2 className="display mt-3 text-[clamp(2.4rem,min(5.5vw,9.5svh),5.4rem)]">{s.name}</h2>
                    <div className="prose-space mt-8 max-w-lg">
                      {s.body.map((p) => (
                        <p key={p.slice(0, 24)}>{p}</p>
                      ))}
                    </div>
                    {s.glyph && <p className="display mt-8 text-[clamp(1.6rem,2.6vw,2.6rem)] text-gradient-gold">{s.glyph}</p>}
                    {s.facts && (
                      <dl className="mt-8 grid max-w-xl grid-cols-2 gap-px overflow-hidden rounded-sm border border-line bg-line md:grid-cols-3">
                        {s.facts.map(([k, v]) => (
                          <div key={k} className="bg-ink px-4 py-3">
                            <dt className="eyebrow !text-[9px]">{k}</dt>
                            <dd className="mt-1 font-mono text-[13px] text-fg">{v}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>

                  <div
                    data-visual={s.image ? "image" : "scene"}
                    className={"md:col-span-7 " + (flip ? "md:order-1 md:col-start-1" : "md:col-start-6")}
                  >
                    {s.image ? (
                      <figure>
                        <div className="scale-picture brackets relative aspect-[4/3] overflow-hidden bg-ink-2">
                          <Image
                            src={esaImage(s.image.id, esaDetailSize(ref?.width, ref?.height))}
                            alt={ref?.title ?? s.name}
                            fill
                            sizes="(min-width: 768px) 58vw, 100vw"
                            quality={85}
                            className="object-cover transition duration-[2s] ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-[1.04]"
                            style={{ objectPosition: s.image.position ?? "50% 50%" }}
                          />
                        </div>
                        {ref && (
                          <figcaption className="mt-3 flex flex-wrap justify-between gap-2 font-mono text-[10px] text-muted">
                            <a href={esaPage(ref.id)} target="_blank" rel="noreferrer" className="link-underline">
                              {ref.title}
                            </a>
                            <span>{ref.credit}</span>
                          </figcaption>
                        )}
                      </figure>
                    ) : (
                      // no picture of its own: the scene behind the page is the picture, and this keeps its place
                      <div className="scale-open aspect-[4/2.4]" />
                    )}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <section data-epilogue className="relative overflow-hidden border-t border-line">
        <div className="relative mx-auto max-w-[1600px] px-5 py-40 text-center md:px-8">
          <Reveal>
            <p className="eyebrow">Epilogue</p>
            <p className="display mx-auto mt-8 text-[clamp(4rem,14vw,14rem)] text-gradient-gold">
              {OBSERVABLE_RADIUS_GLY.toFixed(1)}
            </p>
            <p className="mt-2 text-lg text-fg-2">billion light-years: the radius of everything we could ever see.</p>
            <p className="mx-auto mt-10 max-w-2xl text-[16px] leading-relaxed text-muted">
              The universe may well be far larger, possibly infinite. But light from beyond this horizon hasn&apos;t had
              time to reach us, and because expansion is accelerating, much of it never will. Everything Webb will
              ever photograph lies inside this sphere.
            </p>
            <div className="mt-14 flex flex-wrap justify-center gap-3">
              <Link
                href="/deep-time"
                className="inline-flex items-center gap-3 rounded-full bg-fg px-6 py-3.5 text-sm font-medium text-ink transition hover:bg-gold"
              >
                Explore deep time <ArrowUpRight className="h-4 w-4" />
              </Link>
              <Link href="/sky" className="inline-flex items-center gap-3 rounded-full border border-line-2 px-6 py-3.5 text-sm hover:border-fg">
                See where Webb and Roman looked
              </Link>
            </div>
          </Reveal>
        </div>
      </section>
      <section className="relative border-t border-line bg-ink">
        <div className="mx-auto max-w-[1600px] px-5 py-24 md:px-8 md:py-28">
          <div className="grid gap-12 md:grid-cols-12">
            <div className="md:col-span-4">
              <p className="eyebrow">About the scene</p>
              <h2 className="display mt-5 text-[clamp(1.8rem,3vw,2.8rem)]">One pull-back, all of it measured.</h2>
              <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-fg-2">
                The view behind this page backs away from the Earth without a cut. Distances are to scale all the way,
                and they are light-travel distances, like the counter. Anything smaller than a pixel is drawn as a
                dot, so you can still find it.
              </p>
            </div>
            <dl className="grid gap-x-10 gap-y-8 text-[13.5px] leading-relaxed text-muted sm:grid-cols-2 md:col-span-8">
              {SCENE_NOTES.map(([k, v]) => (
                <div key={k}>
                  <dt className="eyebrow !text-[9.5px] !text-gold">{k}</dt>
                  <dd className="mt-2">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>
      <Odometer />
    </>
  );
}
