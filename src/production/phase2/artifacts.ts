import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { z } from "zod";
import { hashFile, workspace, writeJson, readJson } from "../io.ts";
import { configPath, projectState, safeId } from "./config.ts";

export const artifactTypes = ["research", "script", "source-audio", "narration-audio", "audio-import", "transcription", "audio-alignment", "storyboard", "visual-prompts", "visual-assets", "subtitles",
  "timeline", "thumbnail", "youtube-titles", "youtube-metadata", "preview-video", "quality-report", "final-video", "production-package"] as const;
export type ArtifactType = (typeof artifactTypes)[number];
export type ArtifactOrigin = "user-provided" | "generated" | "existing-project";
export type ArtifactRecord = {
  id: string;
  type: ArtifactType;
  origin: ArtifactOrigin;
  path: string;
  contentHash: string;
  version: number;
  dependencies: string[];
  generationStatus: "available" | "stale" | "missing";
  validation: {status: "not-run" | "passed" | "warning" | "failed"; details?: string};
  createdAt: string;
};
export type ArtifactRegistry = {version: 1; projectId: string; artifacts: ArtifactRecord[]};
const registryPath = (id: string) => join(projectState(id), "artifact-registry.json");
const safeExtension = (file: string, type: ArtifactType) => {
  const extension = extname(file).toLocaleLowerCase();
  const allowed: Record<ArtifactType, string[]> = {
    research: [".json"], script: [".md", ".txt", ".json", ".docx", ".srt"], timeline: [".json"],
    "source-audio": [".wav", ".mp3", ".m4a", ".aac", ".ogg", ".flac"],
    "narration-audio": [".wav"], "audio-import": [".json"],
    transcription: [".json", ".srt", ".vtt"], "audio-alignment": [".json"],
    storyboard: [".json"], "visual-prompts": [".json", ".txt", ".md", ".csv"], "visual-assets": [".json"], subtitles: [".srt", ".vtt"], thumbnail: [".png", ".jpg", ".jpeg"],
    "youtube-titles": [".json"], "youtube-metadata": [".json"], "preview-video": [".mp4"], "final-video": [".mp4"],
    "quality-report": [".json"], "production-package": [".json"],
  };
  if (!allowed[type].includes(extension)) throw new Error(`Unsupported ${type} file extension: ${extension || "(none)"}`);
  return extension;
};

const registrySchema = z.strictObject({version: z.literal(1), projectId: safeId, artifacts: z.array(z.strictObject({
  id: z.string().min(1), type: z.enum(artifactTypes), origin: z.enum(["user-provided", "generated", "existing-project"]),
  path: z.string().min(1), contentHash: z.string().regex(/^[a-f0-9]{64}$/), version: z.number().int().positive(),
  dependencies: z.array(z.string()), generationStatus: z.enum(["available", "stale", "missing"]),
  validation: z.strictObject({status: z.enum(["not-run", "passed", "warning", "failed"]), details: z.string().optional()}),
  createdAt: z.iso.datetime(),
}))});

export function readArtifactRegistry(projectId: string): ArtifactRegistry {
  const file = registryPath(projectId);
  if (!existsSync(file)) return {version: 1, projectId, artifacts: []};
  return registrySchema.parse(readJson(file));
}

export function writeArtifactRegistry(registry: ArtifactRegistry) {
  writeJson(registryPath(registry.projectId), registry);
}

const invalidation: Record<ArtifactType, ArtifactType[]> = {
  research: ["script", "storyboard", "visual-prompts", "visual-assets", "narration-audio", "subtitles", "timeline", "youtube-titles", "youtube-metadata",
    "preview-video", "final-video", "production-package"],
  script: ["storyboard", "visual-prompts", "narration-audio", "subtitles", "visual-assets", "timeline", "youtube-titles", "youtube-metadata",
    "preview-video", "final-video", "production-package"],
  "source-audio": ["audio-import", "transcription", "audio-alignment", "script", "storyboard", "visual-prompts", "visual-assets", "narration-audio", "subtitles", "timeline", "preview-video", "final-video", "production-package"],
  "narration-audio": ["subtitles", "timeline", "preview-video", "final-video", "production-package"],
  "audio-import": ["transcription", "audio-alignment", "script", "storyboard", "visual-prompts", "visual-assets", "narration-audio", "subtitles", "timeline", "preview-video", "final-video", "production-package"],
  transcription: ["audio-alignment", "script", "storyboard", "visual-prompts", "narration-audio", "subtitles", "timeline", "preview-video", "final-video", "production-package"],
  "audio-alignment": ["script", "storyboard", "visual-prompts", "subtitles", "timeline", "preview-video", "final-video", "production-package"],
  storyboard: ["visual-prompts", "visual-assets", "timeline", "preview-video", "final-video", "production-package"],
  "visual-prompts": ["visual-assets", "timeline", "preview-video", "quality-report", "final-video", "production-package"],
  "visual-assets": ["timeline", "preview-video", "quality-report", "final-video", "production-package"],
  subtitles: ["timeline", "preview-video", "final-video", "production-package"],
  timeline: ["preview-video", "quality-report", "final-video", "production-package"],
  thumbnail: ["production-package"], "youtube-titles": ["youtube-metadata", "production-package"],
  "youtube-metadata": ["production-package"], "preview-video": ["final-video", "production-package"],
  "quality-report": ["final-video", "production-package"], "final-video": ["production-package"], "production-package": [],
};

export function affectedArtifactTypes(changed: ArtifactType): ArtifactType[] {
  const seen = new Set<ArtifactType>();
  const visit = (type: ArtifactType) => {
    for (const downstream of invalidation[type]) if (!seen.has(downstream)) { seen.add(downstream); visit(downstream); }
  };
  visit(changed);
  return [...seen];
}

export function importUserArtifact(projectId: string, type: ArtifactType, sourcePath: string): ArtifactRecord {
  const source = resolve(sourcePath);
  if (!existsSync(source) || !statSync(source).isFile()) throw new Error(`Input artifact does not exist: ${source}`);
  const extension = safeExtension(source, type);
  const contentHash = hashFile(source);
  const directory = join(projectState(projectId), "inputs");
  mkdirSync(directory, {recursive: true});
  const destination = join(directory, `${type}-${contentHash}${extension}`);
  if (!existsSync(destination)) copyFileSync(source, destination);
  if (hashFile(destination) !== contentHash) throw new Error("Imported input failed SHA-256 verification");
  const registry = readArtifactRegistry(projectId);
  const previous = registry.artifacts.find(({type: currentType, contentHash: currentHash, origin}) =>
    currentType === type && currentHash === contentHash && origin === "user-provided");
  if (previous) return previous;
  const staleTypes = new Set<ArtifactType>([type, ...affectedArtifactTypes(type)]);
  registry.artifacts = registry.artifacts.map((artifact) => artifact.origin !== "user-provided" && staleTypes.has(artifact.type)
    ? {...artifact, generationStatus: "stale"} : artifact);
  const record: ArtifactRecord = {id: `${type}:${contentHash}`, type, origin: "user-provided", path: destination,
    contentHash, version: Math.max(0, ...registry.artifacts.filter((artifact) => artifact.type === type).map(({version}) => version)) + 1,
    dependencies: [], generationStatus: "available", validation: {status: "not-run"}, createdAt: new Date().toISOString()};
  registry.artifacts.push(record);
  writeArtifactRegistry(registry);
  return record;
}

export function syncProjectArtifacts(projectId: string, format: "youtube" | "shorts", discoveredOrigin: "generated" | "existing-project" = "generated") {
  const output = join(workspace, "out", projectId, "phase2");
  const formatOutput = join(output, format);
  const narrationFile = join(output, "narration.json");
  const narrationAudio = existsSync(narrationFile) ? (readJson(narrationFile) as {file?: string}).file : undefined;
  const packageDirectory = existsSync(formatOutput) ? readdirSync(formatOutput, {withFileTypes: true})
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("package-"))
    .map((entry) => join(formatOutput, entry.name, "package-receipt.json")).find(existsSync) : undefined;
  const finalVideoPath = existsSync(formatOutput) ? readdirSync(formatOutput, {withFileTypes: true})
    .filter((entry) => entry.isFile() && /^final-[a-f0-9]+\.mp4$/iu.test(entry.name))
    .map((entry) => join(formatOutput, entry.name)).sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)[0]
    ?? join(formatOutput, "final.mp4") : join(formatOutput, "final.mp4");
  const candidates: {type: ArtifactType; path: string}[] = [
    {type: "research", path: join(output, "research.json")}, {type: "script", path: join(output, "script.md")},
    {type: "script", path: join(output, "script.txt")}, {type: "script", path: join(output, "script.json")},
    {type: "audio-import", path: join(output, "audio-import.json")},
    {type: "transcription", path: join(output, "transcription.json")},
    {type: "audio-alignment", path: join(output, "audio-script-alignment.json")},
    {type: "storyboard", path: join(output, "storyboard.json")}, {type:"visual-prompts",path:join(output,"visual-prompts.json")},
    {type: "visual-assets", path: join(output, "assets.json")},
    ...(narrationAudio ? [{type: "narration-audio" as const, path: narrationAudio}] : []), {type: "subtitles", path: join(output, "subtitles.srt")},
    {type: "timeline", path: join(output, "manifest.json")},
    {type: "thumbnail", path: join(formatOutput, "thumbnail.png")}, {type: "youtube-titles", path: join(formatOutput, "metadata.json")},
    {type: "youtube-metadata", path: join(formatOutput, "metadata.json")}, {type: "preview-video", path: join(formatOutput, "preview.mp4")},
    {type: "quality-report", path: join(formatOutput, "quality-report.json")},
    {type: "final-video", path: finalVideoPath},
    ...(packageDirectory ? [{type: "production-package" as const, path: packageDirectory}] : []),
  ];
  const registry = readArtifactRegistry(projectId);
  const projectConfig = existsSync(configPath(projectId))
    ? readJson(configPath(projectId)) as {inputs?: {script?: string; narrationAudio?: string; storyboard?: string; visualAssets?: string;visualManifest?:string;visualPrompts?:string};renderAuthorization?:string}
    : {};
  const projectInputs = projectConfig.inputs ?? {};
  const directFinal = projectConfig.renderAuthorization === "authorized-direct-final";
  const dependencyTypes: Partial<Record<ArtifactType, ArtifactType[]>> = {
    script: existsSync(join(output, "research.json")) ? ["research"] : [],
    storyboard: projectInputs.storyboard ? [] : ["script"],
    "visual-prompts":projectInputs.visualPrompts?[]:["storyboard"],
    "visual-assets": projectInputs.visualAssets ? [] : ["storyboard"],
    transcription: ["narration-audio"], "audio-alignment": ["transcription", "script"],
    "audio-import": ["narration-audio"], "narration-audio": ["script", "audio-import"], subtitles: ["narration-audio", "transcription", "audio-alignment"], thumbnail: [],
    timeline: ["storyboard", "script", "visual-assets", "narration-audio", "subtitles", "research"],
    "youtube-titles": ["script"], "youtube-metadata": ["script", "research", "storyboard"],
    "preview-video": ["visual-assets", "narration-audio", "subtitles"],
    "quality-report": [...(directFinal ? ["timeline" as const] : ["preview-video" as const]), "narration-audio", "subtitles"],
    "final-video": directFinal ? ["quality-report", "timeline"] : ["preview-video", "quality-report"],
    "production-package": ["final-video", "thumbnail", "youtube-metadata"],
  };
  for (const candidate of candidates) {
    if (!existsSync(candidate.path) || !statSync(candidate.path).isFile()) continue;
    const contentHash = hashFile(candidate.path);
    const existingRecord = registry.artifacts.find(({type, contentHash: existingHash, origin}) =>
      type === candidate.type && contentHash === existingHash && origin !== "user-provided");
    if (existingRecord) {
      if (existingRecord.generationStatus !== "available") registry.artifacts = registry.artifacts.map((artifact) =>
        artifact.id === existingRecord.id ? {...artifact, generationStatus: "available", validation: {status: "passed"}} : artifact);
      continue;
    }
    const dependencyIds = (dependencyTypes[candidate.type] ?? []).flatMap((type) => {
      const dependency = [...registry.artifacts].reverse().find((artifact) => artifact.type === type && artifact.generationStatus === "available");
      return dependency ? [dependency.id] : [];
    });
    const changedTypes = new Set<ArtifactType>([candidate.type, ...affectedArtifactTypes(candidate.type)]);
    registry.artifacts = registry.artifacts.map((artifact) => changedTypes.has(artifact.type) &&
      artifact.origin !== "user-provided" ? {...artifact, generationStatus: "stale"} : artifact);
    const record: ArtifactRecord = {id: `${candidate.type}:${contentHash}`, type: candidate.type, origin: discoveredOrigin,
      path: candidate.path, contentHash, version: Math.max(0, ...registry.artifacts.filter(({type}) => type === candidate.type)
        .map(({version}) => version)) + 1,
      dependencies: dependencyIds, generationStatus: "available", validation: {status: "passed"}, createdAt: new Date().toISOString()};
    registry.artifacts.push(record);
  }
  const qualityPath = join(formatOutput, "quality-report.json");
  const quality = existsSync(qualityPath) ? readJson(qualityPath) as {passed?: boolean; findings?: {severity: string; code: string}[]} : undefined;
  registry.artifacts = registry.artifacts.map((artifact) => artifact.type === "preview-video" && quality
    ? {...artifact, validation: {status: quality.passed ? "passed" : "failed", details: `${quality.findings?.length ?? 0} quality finding(s)`}}
    : artifact);
  writeArtifactRegistry(registry);
  return registry;
}

export function availableArtifactTypes(projectId: string): ArtifactType[] {
  const artifactRegistry = readArtifactRegistry(projectId);
  const recordedOutputTypes = new Set(artifactRegistry.artifacts.filter(({origin}) => origin !== "user-provided").map(({type}) => type));
  const registered = artifactRegistry.artifacts.filter(({generationStatus, path, contentHash}) =>
    generationStatus === "available" && existsSync(path) && hashFile(path) === contentHash)
    .filter(({origin}) => origin !== "user-provided").map(({type}) => type);
  const output = join(workspace, "out", projectId, "phase2");
  const formatOutput = join(output, "youtube");
  const narrationJson = join(output, "narration.json");
  const narration = existsSync(narrationJson) ? (readJson(narrationJson) as {file?: string}).file : undefined;
  const packageReceipt = existsSync(formatOutput) ? readdirSync(formatOutput, {withFileTypes: true})
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("package-"))
    .map((entry) => join(formatOutput, entry.name, "package-receipt.json")).find(existsSync) : undefined;
  const discovered: [ArtifactType, string][] = [
    ["research", join(output, "research.json")], ["script", join(output, "script.md")],
    ["storyboard", join(output, "storyboard.json")], ["visual-assets", join(output, "assets.json")],
    ...(narration ? [["narration-audio", narration] as [ArtifactType, string]] : []),
    ["subtitles", join(output, "subtitles.srt")], ["timeline", join(output, "manifest.json")], ["thumbnail", join(formatOutput, "thumbnail.png")],
    ["youtube-titles", join(formatOutput, "metadata.json")], ["youtube-metadata", join(formatOutput, "metadata.json")],
    ["preview-video", join(formatOutput, "preview.mp4")], ["quality-report", join(formatOutput, "quality-report.json")],
    ["final-video", join(formatOutput, "final.mp4")],
    ...(packageReceipt ? [["production-package", packageReceipt] as [ArtifactType, string]] : []),
  ];
  const legacy = discovered.filter(([type, path]) => !recordedOutputTypes.has(type) && existsSync(path) && statSync(path).isFile() &&
    /^[a-f0-9]{64}$/.test(hashFile(path)))
    .map(([type]) => type);
  return [...new Set([...registered, ...legacy])];
}
