import { createHash } from "node:crypto";
import { z } from "zod";

export const transcriptionSchema = z.object({
  text: z.string().default(""),
  language: z.string().optional(),
  languageProbability: z.number().min(0).max(1).optional(),
  durationMs: z.number().nonnegative().optional(),
  segments: z.array(z.object({text: z.string(), startMs: z.number().nonnegative(), endMs: z.number().positive(),
    confidence: z.number().min(0).max(1).optional(), noSpeechProbability: z.number().min(0).max(1).optional()}).refine((value) => value.endMs > value.startMs))
    .default([]),
  words: z.array(z.object({text: z.string().trim().min(1), startMs: z.number().nonnegative(), endMs: z.number().positive(),
    confidence: z.number().min(0).max(1).optional()}).refine((value) => value.endMs > value.startMs)).default([]),
});
export type AudioTranscription = z.output<typeof transcriptionSchema>;

export type TimedNarrationScene = {id: string; text: string; startMs: number; endMs: number; confidence?: number};
export type AudioAlignment = {
  status: "no-original-script" | "aligned" | "review-required";
  sourceOfTruth: "recorded-audio";
  originalScriptSha256?: string;
  transcriptionSha256: string;
  wordErrorRate?: number;
  omittedScriptWords: string[];
  additionalSpokenWords: string[];
  reorderedSentences: {transcriptSentence: string; likelyScriptPosition: number}[];
  matches: number;
  substitutions: {scriptWord: string; spokenWord: string; startMs?: number; endMs?: number}[];
  warnings: string[];
};

const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const clean = (value: string) => value.replace(/\s+([,.;:!?])/gu, "$1").replace(/\s+/gu, " ").trim();

export function timedWords(transcription: AudioTranscription) {
  if (transcription.words.length) return transcription.words;
  return transcription.segments.flatMap((segment) => {
    const tokens = segment.text.trim().split(/\s+/u).filter(Boolean);
    const length = Math.max(1, segment.endMs - segment.startMs);
    return tokens.map((text, index) => ({text, startMs: segment.startMs + length * index / tokens.length,
      endMs: segment.startMs + length * (index + 1) / tokens.length, confidence: segment.confidence}));
  });
}

function sentencesFromWords(words: ReturnType<typeof timedWords>, maxDurationMs = Number.POSITIVE_INFINITY) {
  const sentences: {text: string; startMs: number; endMs: number; confidence?: number}[] = [];
  let pending: typeof words = [];
  const flush = () => {
    if (!pending.length) return;
    const confidences = pending.flatMap(({confidence}) => confidence === undefined ? [] : [confidence]);
    sentences.push({text: clean(pending.map(({text}) => text).join(" ")), startMs: pending[0]!.startMs,
      endMs: pending.at(-1)!.endMs, ...(confidences.length ? {confidence: confidences.reduce((sum, item) => sum + item, 0) / confidences.length} : {})});
    pending = [];
  };
  for (const word of words) {
    if (pending.length && word.startMs - pending.at(-1)!.endMs >= 900) flush();
    pending.push(word);
    if (/[.!?…][”’"')\]]*$/.test(word.text) || word.endMs - pending[0]!.startMs >= maxDurationMs) flush();
  }
  flush();
  return sentences;
}

export function segmentNarration(transcription: AudioTranscription, settings: {minSeconds: number; targetSeconds: number; maxSeconds: number}): TimedNarrationScene[] {
  const words = timedWords(transcription);
  if (!words.length) throw new Error("Faster Whisper returned no timestamped words for audio scene segmentation");
  const sentences = sentencesFromWords(words, settings.maxSeconds * 1000);
  const groups: typeof sentences[] = [];
  let current: typeof sentences = [];
  const minMs = settings.minSeconds * 1000;
  const targetMs = settings.targetSeconds * 1000;
  const maxMs = settings.maxSeconds * 1000;
  const push = () => { if (current.length) groups.push(current); current = []; };
  for (const sentence of sentences) {
    const currentStart = current[0]?.startMs ?? sentence.startMs;
    const currentEnd = current.at(-1)?.endMs ?? sentence.endMs;
    const sentenceDuration = sentence.endMs - sentence.startMs;
    const currentDuration = currentEnd - currentStart;
    const gap = current.length ? sentence.startMs - currentEnd : 0;
    const shouldCut = current.length && (currentDuration >= maxMs || currentDuration + gap + sentenceDuration > maxMs ||
      (currentDuration >= minMs && (currentDuration >= targetMs || gap >= 700)));
    if (shouldCut) push();
    current.push(sentence);
    if (sentence.endMs - sentence.startMs >= maxMs) push();
  }
  push();
  return groups.map((group, index) => ({id: `audio-scene-${String(index + 1).padStart(3, "0")}`,
    text: clean(group.map(({text}) => text).join(" ")), startMs: index ? Math.floor((groups[index - 1]!.at(-1)!.endMs + group[0]!.startMs) / 2) : 0,
    endMs: index === groups.length - 1 ? Math.max(transcription.durationMs ?? 0, group.at(-1)!.endMs)
      : Math.floor((group.at(-1)!.endMs + groups[index + 1]![0]!.startMs) / 2),
    ...(group.some(({confidence}) => confidence !== undefined)
      ? {confidence: group.flatMap(({confidence}) => confidence === undefined ? [] : [confidence])
        .reduce((sum, item, _index, all) => sum + item / all.length, 0)} : {})}));
}

/** Split a recording into exactly one ordered narration interval per supplied visual asset. */
export function segmentNarrationByCount(transcription: AudioTranscription, count: number): TimedNarrationScene[] {
  const words = timedWords(transcription);
  if (!Number.isInteger(count) || count < 1) throw new Error("Visual asset count must be a positive integer");
  if (count > words.length) throw new Error(`Cannot assign ${count} unique visual assets to only ${words.length} timestamped words`);
  const durationMs = Math.max(transcription.durationMs ?? 0, words.at(-1)!.endMs);
  const cuts: number[] = [0];
  let previous = 0;
  for (let segment = 1; segment < count; segment++) {
    const remaining = count - segment;
    const targetTime = durationMs * segment / count;
    const low = previous + 1;
    const high = words.length - remaining;
    let nearest = low;
    for (let index = low + 1; index <= high; index++) {
      const currentTime = (words[index - 1]!.endMs + words[index]!.startMs) / 2;
      const nearestTime = (words[nearest - 1]!.endMs + words[nearest]!.startMs) / 2;
      const currentCost = Math.abs(currentTime - targetTime) + (/[.!?…][”’"')\]]*$/.test(words[index - 1]!.text) ? 0 : durationMs * .015);
      const nearestCost = Math.abs(nearestTime - targetTime) + (/[.!?…][”’"')\]]*$/.test(words[nearest - 1]!.text) ? 0 : durationMs * .015);
      if (currentCost < nearestCost) nearest = index;
    }
    cuts.push(nearest);
    previous = nearest;
  }
  cuts.push(words.length);
  return Array.from({length: count}, (_, index) => {
    const startIndex = cuts[index]!;
    const endIndex = cuts[index + 1]!;
    const first = words[startIndex]!;
    const last = words[endIndex - 1]!;
    const confidences = words.slice(startIndex, endIndex).flatMap(({confidence}) => confidence === undefined ? [] : [confidence]);
    const startMs = index === 0 ? 0 : (words[startIndex - 1]!.endMs + first.startMs) / 2;
    const endMs = index === count - 1 ? durationMs : (last.endMs + words[endIndex]!.startMs) / 2;
    return {id: `audio-scene-${String(index + 1).padStart(3, "0")}`,
      text: clean(words.slice(startIndex, endIndex).map(({text}) => text).join(" ")), startMs, endMs,
      ...(confidences.length ? {confidence: confidences.reduce((sum, item) => sum + item, 0) / confidences.length} : {})};
  });
}

export function alignScriptToAudio(script: string | undefined, transcription: AudioTranscription, scriptHash?: string): AudioAlignment {
  const spoken = timedWords(transcription);
  const transcriptWords = normalize(spoken.map(({text}) => text).join(" "));
  const scriptWords = normalize(script ?? "");
  const transcriptionHash = createHashText(JSON.stringify(transcription));
  if (!script?.trim()) return {status: "no-original-script", sourceOfTruth: "recorded-audio", transcriptionSha256: transcriptionHash,
    omittedScriptWords: [], additionalSpokenWords: [], reorderedSentences: [], matches: 0, substitutions: [],
    warnings: ["No original script was provided; the transcript follows recorded audio."]};

  const rows = Array.from({length: scriptWords.length + 1}, () => new Uint32Array(transcriptWords.length + 1));
  for (let i = 0; i <= scriptWords.length; i++) rows[i]![0] = i;
  for (let j = 0; j <= transcriptWords.length; j++) rows[0]![j] = j;
  for (let i = 1; i <= scriptWords.length; i++) for (let j = 1; j <= transcriptWords.length; j++) {
    rows[i]![j] = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1,
      rows[i - 1]![j - 1]! + Number(scriptWords[i - 1] !== transcriptWords[j - 1]));
  }
  const operations: {kind: "match" | "substitution" | "omission" | "addition"; script?: number; spoken?: number}[] = [];
  let i = scriptWords.length;
  let j = transcriptWords.length;
  while (i || j) {
    if (i && j && scriptWords[i - 1] === transcriptWords[j - 1] && rows[i]![j] === rows[i - 1]![j - 1]) {
      operations.push({kind: "match", script: --i, spoken: --j});
    } else if (i && j && rows[i]![j] === rows[i - 1]![j - 1]! + 1) {
      operations.push({kind: "substitution", script: --i, spoken: --j});
    } else if (i && rows[i]![j] === rows[i - 1]![j]! + 1) operations.push({kind: "omission", script: --i});
    else operations.push({kind: "addition", spoken: --j});
  }
  operations.reverse();
  const substitutions = operations.filter(({kind}) => kind === "substitution").map(({script: scriptIndex, spoken: spokenIndex}) => ({
    scriptWord: scriptWords[scriptIndex!]!, spokenWord: spokenWordsAt(spoken, spokenIndex!).text,
    startMs: spokenWordsAt(spoken, spokenIndex!).startMs, endMs: spokenWordsAt(spoken, spokenIndex!).endMs,
  }));
  const omittedScriptWords = operations.filter(({kind}) => kind === "omission").map(({script: index}) => scriptWords[index!]!);
  const additionalSpokenWords = operations.filter(({kind}) => kind === "addition").map(({spoken: index}) => spokenWordsAt(spoken, index!).text);
  const matches = operations.filter(({kind}) => kind === "match").length;
  const errors = omittedScriptWords.length + additionalSpokenWords.length + substitutions.length;
  const wordErrorRate = errors / Math.max(1, scriptWords.length);
  const warnings = [
    omittedScriptWords.length ? `${omittedScriptWords.length} original-script word(s) were not detected in the recording.` : "",
    additionalSpokenWords.length ? `${additionalSpokenWords.length} spoken word(s) differ from the script; preserve them as improvisation.` : "",
    substitutions.length ? `${substitutions.length} word substitution(s) need review; no script text was inserted into subtitles.` : "",
    wordErrorRate > .2 ? `Script/audio mismatch is significant (WER ${(wordErrorRate * 100).toFixed(1)}%).` : "",
  ].filter(Boolean);
  const scriptSentences = [...new Intl.Segmenter("und", {granularity: "sentence"}).segment(script)]
    .map(({segment}) => normalize(segment)).filter((tokens) => tokens.length);
  let lastPosition = -1;
  const reorderedSentences = transcription.segments.flatMap(({text}) => {
    const tokens = normalize(text);
    if (!tokens.length || !scriptSentences.length) return [];
    const score = (candidate: string[]) => {
      const source = new Set(candidate);
      return tokens.filter((token) => source.has(token)).length / Math.max(1, new Set(tokens).size);
    };
    const ranked = scriptSentences.map((candidate, position) => ({position, score: score(candidate)}))
      .sort((left, right) => right.score - left.score);
    const best = ranked[0];
    if (!best || best.score < .55) return [];
    const outOfOrder = best.position < lastPosition;
    lastPosition = best.position;
    return outOfOrder ? [{transcriptSentence: text, likelyScriptPosition: best.position + 1}] : [];
  });
  if (reorderedSentences.length) warnings.push(`${reorderedSentences.length} spoken sentence(s) appear out of original-script order.`);
  return {status: wordErrorRate > .2 ? "review-required" : "aligned", sourceOfTruth: "recorded-audio",
    originalScriptSha256: scriptHash, transcriptionSha256: transcriptionHash, wordErrorRate,
    omittedScriptWords, additionalSpokenWords, reorderedSentences, matches, substitutions, warnings};
}

function spokenWordsAt(words: ReturnType<typeof timedWords>, index: number) { return words[index]!; }
function createHashText(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
