import { z } from "zod";
import { formats, motifs } from "../model.ts";

const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const text = z.string().trim().min(1);
const https = z.url({ protocol: /^https$/ });
const source = z.strictObject({
  id,
  title: text,
  publisher: text,
  url: https,
  reviewedOn: z.iso.date(),
});

const beat = z.strictObject({
  id,
  heading: text.max(32),
  label: text.max(42),
  visual: z.enum(motifs),
  direction: text,
  narration: z.array(text.max(66)).min(1).max(8),
  claimIds: z.array(id),
  stockId: id.optional(),
  seconds: z.number().int().min(3).max(90),
});

const briefSchema = z.strictObject({
  id,
  title: text.max(90),
  summary: text,
  language: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),
  durationSeconds: z.number().int().min(10).max(3600),
  sources: z.array(source).min(1),
  claims: z.array(z.strictObject({ id, summary: text, sourceIds: z.array(id).min(1) })).min(1),
  beats: z.array(beat).min(2),
  providers: z.strictObject({
    tts: id,
    voice: text,
    image: id,
    stock: id,
  }),
  stock: z.array(z.strictObject({
    id,
    file: text,
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    rights: z.strictObject({
      kind: z.literal("licensed"),
      owner: text,
      basis: text,
      licenseUrl: https,
      commercialUse: z.literal(true),
      derivativeUse: z.literal(true),
    }),
  })),
  thumbnail: z.strictObject({ title: text.max(30), subtitle: text.max(42) }),
  tags: z.array(text.max(60)).min(1).max(20),
});

export type Brief = z.infer<typeof briefSchema>;
export type StockItem = Brief["stock"][number];

export const FPS = 30;

export function parseBrief(value: unknown) {
  return briefSchema.parse(value);
}

function indexById<T extends { id: string }>(items: T[], name: string) {
  const entries = new Map(items.map((item) => [item.id, item]));
  if (entries.size !== items.length) throw new Error("Duplicate ID in " + name);
  return entries;
}

export function research(brief: Brief) {
  const sources = indexById(brief.sources, "sources");
  if (new Set(brief.sources.map(({ url }) => url)).size !== sources.size) {
    throw new Error("Duplicate source URL");
  }
  indexById(brief.claims, "claims");
  for (const claim of brief.claims) {
    for (const sourceId of claim.sourceIds) {
      if (!sources.has(sourceId)) throw new Error(claim.id + " references unknown source " + sourceId);
    }
  }
  return { sources: brief.sources, claims: brief.claims };
}

export function script(brief: Brief, evidence: ReturnType<typeof research>) {
  const claims = indexById(evidence.claims, "claims");
  indexById(brief.beats, "beats");
  const beats = brief.beats.map(({ id, narration, claimIds }) => {
    const sourceIds = new Set<string>();
    for (const claimId of claimIds) {
      const claim = claims.get(claimId);
      if (!claim) throw new Error(id + " references unknown claim " + claimId);
      claim.sourceIds.forEach((sourceId) => sourceIds.add(sourceId));
    }
    return { id, narration, claimIds, sourceIds: [...sourceIds] };
  });
  if (!beats.some(({ sourceIds }) => sourceIds.length)) throw new Error("Script has no sourced beats");
  return { beats, text: beats.map(({ narration }) => narration.join(" ")).join("\n\n") };
}

export function storyboard(brief: Brief, draft: ReturnType<typeof script>) {
  const stock = indexById(brief.stock, "stock");
  return draft.beats.map((beat, index) => {
    const { heading, label, visual, direction, seconds, stockId } = brief.beats[index];
    if (stockId && !stock.has(stockId)) throw new Error(beat.id + " references unknown stock " + stockId);
    return { ...beat, heading, label, visual, direction, seconds, stockId };
  });
}

export function segment(brief: Brief, board: ReturnType<typeof storyboard>) {
  let elapsedFrames = 0;
  const scenes = board.map(({ seconds, ...shot }) => {
    const durationFrames = seconds * FPS;
    const scene = {
      ...shot, startFrame: elapsedFrames, durationFrames,
      transition: { type: "fade-through-black" as const, frames: 12 },
    };
    elapsedFrames += durationFrames;
    return scene;
  });
  if (elapsedFrames !== brief.durationSeconds * FPS) {
    throw new Error("Scene lengths sum to " + elapsedFrames / FPS + "s. Expected " + brief.durationSeconds + "s.");
  }
  return { fps: FPS, durationFrames: elapsedFrames, formats, scenes };
}
