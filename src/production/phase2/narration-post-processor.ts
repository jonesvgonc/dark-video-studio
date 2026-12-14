import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { ffmpeg, probe, run } from "../io.ts";
import { customNarrationProcessingDefaults } from "./narration-processing-defaults.ts";

export const audioProcessingPresetNames = ["original", "natural", "dynamic", "documentary", "cinematic", "custom"] as const;
export type AudioProcessingPresetName = (typeof audioProcessingPresetNames)[number];

export const narrationProcessingOptionsSchema = z.strictObject({
  silenceThresholdDb: z.number().min(-70).max(-20), minSilenceSeconds: z.number().min(.1).max(3),
  trimLeadingSilence: z.boolean(), trimTrailingSilence: z.boolean(), speechProtectionMarginMs: z.number().int().min(0).max(500),
  sentenceContinuationMs: z.number().int().min(0).max(900), sentenceBoundaryMs: z.number().int().min(0).max(900),
  paragraphBoundaryMs: z.number().int().min(0).max(1200), topicTransitionMs: z.number().int().min(0).max(1600),
  chapterTransitionMs: z.number().int().min(0).max(2000), dramaticPauseMs: z.number().int().min(0).max(4000).optional(),
  maxAutomaticBoundaryPauseMs: z.number().int().min(0).max(900), reduceInternalSilence: z.boolean(),
  internalSilenceReductionRatio: z.number().min(0).max(.8), loudnessNormalization: z.boolean(), targetLufs: z.number().min(-23).max(-12),
  truePeakDb: z.number().min(-6).max(-1),
});
export type NarrationProcessingOptions = z.infer<typeof narrationProcessingOptionsSchema>;

const presetValues: Record<AudioProcessingPresetName, NarrationProcessingOptions> = {
  original: {silenceThresholdDb: -48, minSilenceSeconds: .4, trimLeadingSilence: false, trimTrailingSilence: false,
    speechProtectionMarginMs: 180, sentenceContinuationMs: 150, sentenceBoundaryMs: 300, paragraphBoundaryMs: 500,
    topicTransitionMs: 750, chapterTransitionMs: 1000, maxAutomaticBoundaryPauseMs: 900, reduceInternalSilence: false,
    internalSilenceReductionRatio: 0, loudnessNormalization: false, targetLufs: -19, truePeakDb: -2},
  natural: {silenceThresholdDb: -45, minSilenceSeconds: .4, trimLeadingSilence: true, trimTrailingSilence: true,
    speechProtectionMarginMs: 180, sentenceContinuationMs: 150, sentenceBoundaryMs: 300, paragraphBoundaryMs: 500,
    topicTransitionMs: 750, chapterTransitionMs: 1000, maxAutomaticBoundaryPauseMs: 900, reduceInternalSilence: false,
    internalSilenceReductionRatio: 0, loudnessNormalization: false, targetLufs: -19, truePeakDb: -2},
  dynamic: {silenceThresholdDb: -45, minSilenceSeconds: .4, trimLeadingSilence: true, trimTrailingSilence: true,
    speechProtectionMarginMs: 200, sentenceContinuationMs: 150, sentenceBoundaryMs: 300, paragraphBoundaryMs: 500,
    topicTransitionMs: 750, chapterTransitionMs: 1000, maxAutomaticBoundaryPauseMs: 900, reduceInternalSilence: false,
    internalSilenceReductionRatio: 0, loudnessNormalization: true, targetLufs: -18, truePeakDb: -2},
  documentary: {silenceThresholdDb: -45, minSilenceSeconds: .4, trimLeadingSilence: true, trimTrailingSilence: true,
    speechProtectionMarginMs: 180, sentenceContinuationMs: 150, sentenceBoundaryMs: 300, paragraphBoundaryMs: 500,
    topicTransitionMs: 750, chapterTransitionMs: 1000, maxAutomaticBoundaryPauseMs: 900, reduceInternalSilence: false,
    internalSilenceReductionRatio: 0, loudnessNormalization: true, targetLufs: -19, truePeakDb: -2},
  cinematic: {silenceThresholdDb: -48, minSilenceSeconds: .5, trimLeadingSilence: true, trimTrailingSilence: true,
    speechProtectionMarginMs: 220, sentenceContinuationMs: 180, sentenceBoundaryMs: 350, paragraphBoundaryMs: 600,
    topicTransitionMs: 900, chapterTransitionMs: 1200, maxAutomaticBoundaryPauseMs: 900, reduceInternalSilence: false,
    internalSilenceReductionRatio: 0, loudnessNormalization: true, targetLufs: -20, truePeakDb: -2.5},
  custom: {...customNarrationProcessingDefaults},
};

export function resolveNarrationProcessingPreset(name: AudioProcessingPresetName, overrides: Partial<NarrationProcessingOptions> = {}) {
  return narrationProcessingOptionsSchema.parse({...presetValues[name], ...overrides});
}
export function narrationProcessingPresets() {
  return Object.entries(presetValues).map(([id, options]) => ({id, options: {...options}}));
}

export type SilenceInterval = {start: number; end: number; duration: number};
export function detectSilenceIntervals(file: string, thresholdDb = -45, minSilenceSeconds = .4): SilenceInterval[] {
  const result = run("ffmpeg", ["-hide_banner", "-nostdin", "-i", file, "-af",
    `silencedetect=noise=${thresholdDb}dB:d=${minSilenceSeconds}`, "-f", "null", "-"], false, process.env, true);
  const duration = Number(probe(file).format?.duration ?? 0);
  const intervals: SilenceInterval[] = [];
  let open: number | undefined;
  for (const match of result.matchAll(/silence_start:\s*([\d.]+)/g)) open = Number(match[1]);
  const events = [...result.matchAll(/silence_(start|end):\s*([\d.]+)(?:\s*\|\s*silence_duration:\s*([\d.]+))?/g)];
  for (const event of events) {
    if (event[1] === "start") open = Number(event[2]);
    else if (open !== undefined) {
      const end = Number(event[2]); intervals.push({start: open, end, duration: end - open}); open = undefined;
    }
  }
  if (open !== undefined && duration >= open) intervals.push({start: open, end: duration, duration: duration - open});
  return intervals;
}

export function boundarySilence(file: string, thresholdDb = -45, minSilenceSeconds = .4): {durationSeconds: number; leadingSeconds: number; trailingSeconds: number; internalSeconds: number; intervals: SilenceInterval[]} {
  const durationSeconds = Number(probe(file).format?.duration);
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error("Cannot analyze an invalid or empty audio file");
  const intervals = detectSilenceIntervals(file, thresholdDb, minSilenceSeconds);
  const leading = intervals.find(({start}) => start <= .04);
  const trailing = [...intervals].reverse().find(({end}) => end >= durationSeconds - .04);
  const boundary = new Set([leading, trailing].filter((x) => x !== undefined));
  return {durationSeconds, leadingSeconds: leading?.duration ?? 0, trailingSeconds: trailing?.duration ?? 0,
    internalSeconds: intervals.filter((interval) => !boundary.has(interval)).reduce((sum, item) => sum + item.duration, 0), intervals};
}

export class NarrationPostProcessor {
  readonly options: NarrationProcessingOptions;
  constructor(options: NarrationProcessingOptions) { this.options = narrationProcessingOptionsSchema.parse(options); }

  process(input: string, output: string) {
    const before = boundarySilence(input, this.options.silenceThresholdDb, this.options.minSilenceSeconds);
    const protection = (this.options.speechProtectionMarginMs / 1000).toFixed(3);
    const filters: string[] = [];
    const leadingTrim = this.options.trimLeadingSilence ? Math.max(0, before.leadingSeconds - Number(protection)) : 0;
    const trailingTrim = this.options.trimTrailingSilence ? Math.max(0, before.trailingSeconds - Number(protection)) : 0;
    const trimStart = leadingTrim >= this.options.minSilenceSeconds ? leadingTrim : 0;
    const trimEnd = trailingTrim >= this.options.minSilenceSeconds ? before.durationSeconds - trailingTrim : before.durationSeconds;
    if (trimStart > 0 || trimEnd < before.durationSeconds) {
      if (trimEnd <= trimStart) throw new Error("Silence trimming would remove all narration; review the source audio");
      filters.push(`atrim=start=${trimStart.toFixed(3)}:end=${trimEnd.toFixed(3)}`, "asetpts=PTS-STARTPTS");
    }
    if (this.options.reduceInternalSilence && before.internalSeconds > 0) {
      const retainedSilence = this.options.minSilenceSeconds * (1 - this.options.internalSilenceReductionRatio);
      filters.push(`silenceremove=stop_periods=-1:stop_duration=${this.options.minSilenceSeconds}:stop_threshold=${this.options.silenceThresholdDb}dB:stop_silence=${retainedSilence.toFixed(3)}`);
    }
    if (this.options.loudnessNormalization) filters.push(`loudnorm=I=${this.options.targetLufs}:TP=${this.options.truePeakDb}:LRA=7`);
    mkdirSync(dirname(output), {recursive: true});
    ffmpeg(["-i", input, ...(filters.length ? ["-af", filters.join(",")] : []), "-vn", "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", output]);
    const after = boundarySilence(output, this.options.silenceThresholdDb, this.options.minSilenceSeconds);
    return {before, after, removedLeadingSeconds: Math.max(0, before.leadingSeconds - after.leadingSeconds),
      removedTrailingSeconds: Math.max(0, before.trailingSeconds - after.trailingSeconds), file: output};
  }
}

export type PauseKind = "continuation" | "sentence" | "paragraph" | "topic" | "chapter" | "dramatic";
export function semanticPauseMs(kind: PauseKind, options: NarrationProcessingOptions): number {
  if (kind === "dramatic") return options.dramaticPauseMs ?? options.chapterTransitionMs;
  return ({continuation: options.sentenceContinuationMs, sentence: options.sentenceBoundaryMs, paragraph: options.paragraphBoundaryMs,
    topic: options.topicTransitionMs, chapter: options.chapterTransitionMs})[kind];
}
export function classifyPause(previousText: string, nextText: string, options: NarrationProcessingOptions, kind?: PauseKind): {kind: PauseKind; milliseconds: number} {
  const resolved = kind ?? (/\n\s*\n/u.test(previousText) ? "paragraph" : /[.!?…]["'”’)]*\s*$/u.test(previousText) ? "sentence" : "continuation");
  const raw = semanticPauseMs(resolved, options);
  return {kind: resolved, milliseconds: ["topic", "chapter", "dramatic"].includes(resolved) ? raw : Math.min(raw, options.maxAutomaticBoundaryPauseMs)};
}
