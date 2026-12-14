import { readdirSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { hashFile, probe } from "../io.ts";

export const supportedBatchAudioExtensions = new Set([".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg"]);
const companionExtensions = new Set([".txt", ".md", ".json"]);

export type AudioInspection = {path: string; valid: true; sha256: string; sizeBytes: number; durationSeconds: number;
  container: string; codec: string; sampleRate: number; channels: number} |
  {path: string; valid: false; error: string};

export function collectAudioPaths(options: {files?: string[]; directories?: string[]; recursive?: boolean; baseDirectory?: string}) {
  const base = resolve(options.baseDirectory ?? process.cwd());
  const files: string[] = [], ignored: string[] = [];
  const push = (path: string, explicit: boolean) => {
    const absolute = resolve(base, path);
    if (!supportedBatchAudioExtensions.has(extname(absolute).toLocaleLowerCase())) {
      if (explicit) ignored.push(absolute + " (unsupported audio extension)");
      return;
    }
    if (!files.includes(absolute)) files.push(absolute);
  };
  for (const file of options.files ?? []) push(file, true);
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, {withFileTypes: true})) {
      const path = join(directory, entry.name);
      if (entry.isFile()) push(path, false);
      else if (entry.isDirectory() && options.recursive) visit(path);
    }
  };
  for (const directory of options.directories ?? []) {
    const absolute = resolve(base, directory);
    try {
      if (!statSync(absolute).isDirectory()) ignored.push(absolute + " (not a directory)");
      else visit(absolute);
    } catch { ignored.push(absolute + " (directory unavailable)"); }
  }
  return {files, ignored};
}

export function inspectAudioFile(file: string): AudioInspection {
  const path = resolve(file);
  try {
    if (!statSync(path).isFile()) return {path, valid: false, error: "Audio input is not a file"};
    if (!supportedBatchAudioExtensions.has(extname(path).toLocaleLowerCase())) return {path, valid: false,
      error: "Supported formats: WAV, MP3, M4A, AAC, FLAC and OGG"};
    const media = probe(path);
    const stream = media.streams.find(({codec_type}) => codec_type === "audio");
    const durationSeconds = Number(media.format?.duration ?? stream?.duration);
    if (!stream || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return {path, valid: false,
      error: "FFprobe could not find a decodable audio stream with a measurable duration"};
    return {path, valid: true, sha256: hashFile(path), sizeBytes: statSync(path).size, durationSeconds,
      container: media.format?.format_name ?? extname(path).slice(1), codec: stream.codec_name ?? "unknown",
      sampleRate: Number(stream.sample_rate ?? 0), channels: Number(stream.channels ?? 0)};
  } catch (error) {
    return {path, valid: false, error: error instanceof Error ? error.message : String(error)};
  }
}

export function matchCompanionScript(audioPath: string, explicitPath?: string, baseDirectory = dirname(audioPath)) {
  const directory = resolve(baseDirectory);
  if (explicitPath) return {scriptPath: resolve(directory, explicitPath), candidates: [resolve(directory, explicitPath)], ambiguous: false, explicit: true};
  const target = basename(audioPath, extname(audioPath)).toLocaleLowerCase();
  let candidates: string[] = [];
  try {
    candidates = readdirSync(dirname(audioPath), {withFileTypes: true}).filter((entry) => entry.isFile()).map(({name}) => join(dirname(audioPath), name))
      .filter((path) => basename(path, extname(path)).toLocaleLowerCase() === target && companionExtensions.has(extname(path).toLocaleLowerCase()))
      .sort((a, b) => a.localeCompare(b));
  } catch { /* A missing sidecar directory is equivalent to no companion script. */ }
  return {scriptPath: candidates.length === 1 ? candidates[0] : undefined, candidates, ambiguous: candidates.length > 1, explicit: false};
}

export function structuredScriptToMarkdown(text: string) {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error("Structured companion script is not valid JSON"); }
  if (!value || typeof value !== "object" || !Array.isArray((value as {sections?: unknown}).sections)) {
    throw new Error("Structured script JSON must contain a sections array");
  }
  const document = value as {project?: {topic?: string}; topic?: string; sections: Record<string, unknown>[]};
  const lines = [`# ${String(document.project?.topic ?? document.topic ?? "Recorded narration").trim()}`];
  for (const [index, section] of document.sections.entries()) {
    const heading = String(section.heading ?? section.name ?? `Section ${index + 1}`).trim();
    const raw = section.spokenText ?? section.narration ?? section.paragraphs ?? section.text;
    const paragraphs = Array.isArray(raw) ? raw.filter((line): line is string => typeof line === "string") :
      typeof raw === "string" ? [raw] : [];
    if (!paragraphs.length) throw new Error(`Structured script section ${heading} contains no narration text`);
    lines.push(`\n## ${heading}\n\n${paragraphs.join("\n\n")}`);
  }
  return lines.join("\n") + "\n";
}
