/**
 * One-sentence plain-English captions for observing programmes, so a visitor sees "what is Webb looking at,
 * and why" instead of a proposal title. Written by Claude from the programme's title, targets, MAST object
 * types and instruments only, once per programme, by the daily cron (a few per run), stored in
 * program_notes and shown labelled as AI-written.
 *
 * Off unless ANTHROPIC_API_KEY is set (add it in the Vercel project settings to turn captions on).
 */
import Anthropic from "@anthropic-ai/sdk";
import type { PrismaClient } from "@/generated/prisma/client";
import { builtColours, builtFile, getBuiltNeedingCaption, type BuiltImage } from "./built";
import { sql } from "./db";
import { kindOf } from "./kinds";

const MODEL = "claude-opus-5-5";
const WINDOW_DAYS = 120; // the home page shows releases from the last 120 days
const CONCURRENCY = 4;

const SYSTEM = `You write captions for deepframe, a website where astronomy enthusiasts (not scientists) follow what the James Webb Space Telescope has just observed.

Given an observing programme's official title, its targets, the object types the archive lists and the instruments used, write ONE sentence of at most 28 words saying in plain English what Webb looked at and why it is interesting.

Rules:
- Use only the information given, plus well-established general knowledge about the named objects. Do not invent results, measurements, distances or discoveries.
- Avoid jargon. If a technical term is needed, explain it in a few words.
- No programme numbers, no people's names, no quotation marks, no markdown.
- If the information is too thin to tell what the programme is about, simply describe what was observed.

Reply with the sentence only.`;

type Candidate = {
  pid: number;
  title: string | null;
  targets: string[] | null;
  classes: string[] | null;
  instruments: string[] | null;
  n_img: number;
  n_spec: number;
  n_other: number;
};

function prompt(c: Candidate): string {
  const kinds = [...new Set((c.classes ?? []).map(kindOf).filter(Boolean))];
  const data = [
    c.n_img && `${c.n_img} images`,
    c.n_spec && `${c.n_spec} spectra (light split into its colours)`,
    c.n_other && `${c.n_other} other data products`,
  ].filter(Boolean);
  return [
    `Programme title: ${c.title ?? "(none)"}`,
    `Targets: ${(c.targets ?? []).map((t) => t.replace(/_/g, " ")).join(", ") || "(none listed)"}`,
    `Object types (archive): ${kinds.join(", ") || "(none listed)"}`,
    `Instruments: ${(c.instruments ?? []).join(", ") || "(unknown)"}`,
    `Data released: ${data.join(", ")}`,
  ].join("\n");
}

/** Clean the reply; null if it isn't a usable single caption. */
function tidy(text: string): string | null {
  const s = text.replace(/\s+/g, " ").replace(/^["'“”]+|["'“”]+$/g, "").trim();
  return s.length >= 20 && s.length <= 320 && !/[#*`]/.test(s) ? s : null;
}

const BUILT_SYSTEM = `You write short explanations for deepframe, a website where astronomy enthusiasts (not scientists) explore data from the James Webb Space Telescope.

You are shown a colour picture that deepframe assembled automatically from Webb's public science data. It is NOT an official NASA, ESA or STScI image. You also get the facts the archive gives about the observation.

Write 2 or 3 sentences, at most 75 words: what the object or field is, what can be seen in this picture, and what the colours mean (each filter is a slice of infrared light; the shortest wavelength is shown blue and the longest orange).

Rules:
- Describe only what is visible in the picture, the facts given, and well-established general knowledge about a named object. Do not invent measurements, distances, discoveries or results.
- Never call it an official, famous or press image, and do not credit it to anyone.
- If the target name is only a catalogue code or a field label, describe the kind of object or field instead of guessing what it is.
- Plain English; explain any technical term in a few words. No markdown, no quotation marks, no programme numbers, no people's names.

Reply with the explanation only.`;

function builtFacts(b: BuiltImage): string {
  const colours = builtColours(b.filters);
  const names = ["blue", "cyan", "green", "yellow", "orange"];
  const shown = colours.map((c, i) => {
    const hue = colours.length === 1 ? "a pale tint" : colours.length === 2 ? (i ? "orange" : "blue") : i === colours.length - 1 ? "orange" : i === 0 ? "blue" : names[Math.round((i / (colours.length - 1)) * 4)];
    return `${c.filter} (${c.um.toFixed(2)} μm) shown ${hue}`;
  });
  return [
    `Target name (archive): ${(b.target ?? "unnamed").replace(/_/g, " ")}`,
    `Object type (archive): ${b.kind ?? "(none listed)"}`,
    `Camera: ${b.instrument}`,
    `Filters: ${shown.join("; ")}`,
    `Field of view: about ${(b.size * 60).toFixed(1)} arcminutes across`,
    `Programme title: ${b.programme.title ?? "(none)"}`,
    b.programme.note ? `Programme in plain English: ${b.programme.note}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** 2–3 sentence explanations of featured built pictures (src/lib/built.ts), written from the picture itself. */
export async function writeBuiltCaptions(
  db: PrismaClient,
  { max = 12, log = () => {} }: { max?: number; log?: (s: string) => void } = {},
): Promise<{ written: number; skipped: number; errors?: string[] } | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  const todo = await getBuiltNeedingCaption(max);
  if (!todo.length) return { written: 0, skipped: 0 };
  const client = new Anthropic();
  let written = 0;
  let skipped = 0;
  const errors: string[] = [];
  for (const b of todo) {
    try {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 2000,
        output_config: { effort: "low" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: BUILT_SYSTEM,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "url", url: builtFile(b.url, 1024) } },
              { type: "text", text: builtFacts(b) },
            ],
          },
        ],
      });
      const text = res.content.map((c) => (c.type === "text" ? c.text : "")).join("");
      const s = text.replace(/\s+/g, " ").replace(/^["'“”]+|["'“”]+$/g, "").trim();
      if (res.stop_reason === "refusal" || s.length < 40 || s.length > 700 || /[#*`]/.test(s)) {
        skipped++;
        if (errors.length < 3) errors.push(`built ${b.g}: unusable reply (stop ${res.stop_reason})`);
        continue;
      }
      await db.builtImage.update({ where: { g: b.g }, data: { caption: s, caption_model: res.model } });
      written++;
    } catch (e) {
      skipped++;
      const msg = e instanceof Anthropic.APIError ? `API error ${e.status}: ${e.message}` : (e as Error).message;
      log(`built caption ${b.g}: ${msg}`);
      if (errors.length < 3) errors.push(`built ${b.g}: ${msg}`.slice(0, 300));
      // the key, the request or the rate limit: every other call would fail the same way
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.BadRequestError || e instanceof Anthropic.NotFoundError || e instanceof Anthropic.RateLimitError) break;
    }
  }
  return errors.length ? { written, skipped, errors } : { written, skipped };
}

export async function writeCaptions(
  db: PrismaClient,
  { max = 20, log = () => {} }: { max?: number; log?: (s: string) => void } = {},
): Promise<{ written: number; skipped: number; errors?: string[] } | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null; // captions are opt-in
  const candidates = await sql<Candidate>(
    `select proposal_id as pid, max(title) as title,
       (array_agg(distinct target_name) filter (where target_name is not null))[1:8] as targets,
       (array_agg(distinct target_class) filter (where target_class is not null))[1:6] as classes,
       array_agg(distinct split_part(instrument, '/', 1)) filter (where instrument is not null) as instruments,
       count(*) filter (where product_type = 'image')::int as n_img,
       count(*) filter (where product_type = 'spectrum')::int as n_spec,
       count(*) filter (where product_type not in ('image', 'spectrum'))::int as n_other
     from products p
     where proposal_id is not null
       and coalesce(first_seen, to_timestamp((release_mjd - 40587) * 86400)) > now() - make_interval(days => $1)
       and not exists (select 1 from program_notes n where n.proposal_id = p.proposal_id)
     group by proposal_id
     order by max(coalesce(first_seen, to_timestamp((release_mjd - 40587) * 86400))) desc
     limit $2`,
    [WINDOW_DAYS, max],
  );
  if (!candidates.length) return { written: 0, skipped: 0 };

  const client = new Anthropic();
  let written = 0;
  let skipped = 0;
  let stop = false;
  // Kept in the run report (ingest_runs.note), so a failure can be diagnosed without calling the API again.
  const errors: string[] = [];
  const fail = (s: string) => {
    log(s);
    if (errors.length < 3) errors.push(s.slice(0, 300));
  };
  const queue = [...candidates];
  const worker = async () => {
    while (!stop && queue.length) {
      const c = queue.shift()!;
      try {
        const res = await client.beta.messages.create({
          model: MODEL,
          max_tokens: 2000,
          // A short, simple task: low effort keeps it quick and cheap.
          output_config: { effort: "low" },
          // If a safety classifier declines, the API retries on Anthropic's recommended fallback model.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: SYSTEM,
          messages: [{ role: "user", content: prompt(c) }],
        });
        if (res.stop_reason === "refusal") {
          skipped++;
          fail(`caption ${c.pid}: declined (${res.stop_details?.category ?? "no category"})`);
          continue;
        }
        const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
        const caption = tidy(text);
        if (!caption) {
          skipped++;
          fail(`caption ${c.pid}: unusable reply (stop ${res.stop_reason}): ${text.slice(0, 120)}`);
          continue;
        }
        await db.programNote.upsert({
          where: { proposal_id: c.pid },
          create: { proposal_id: c.pid, caption, model: res.model },
          update: { caption, model: res.model },
        });
        written++;
      } catch (e) {
        skipped++;
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
          stop = true;
          fail(`captions: the API key was rejected (${e.status}); stopping`);
        } else if (e instanceof Anthropic.RateLimitError) {
          stop = true;
          fail("captions: rate limited; the rest waits for the next run");
        } else if (e instanceof Anthropic.BadRequestError || e instanceof Anthropic.NotFoundError) {
          // the request itself is wrong (model, parameter, beta): every other call would fail the same way
          stop = true;
          fail(`captions: request rejected (${e.status}): ${e.message}; stopping`);
        } else if (e instanceof Anthropic.APIError) {
          fail(`caption ${c.pid}: API error ${e.status}: ${e.message}`);
        } else {
          fail(`caption ${c.pid}: ${(e as Error).message}`);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return errors.length ? { written, skipped, errors } : { written, skipped };
}
