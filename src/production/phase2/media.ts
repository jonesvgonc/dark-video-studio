import { copyFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { z } from "zod";
import type { Caption } from "@remotion/captions";
import type { Asset, Format, Rights, Scene, TimedWord } from "../../model.ts";
import { illustration } from "../art.ts";
import { captions, sound, wav } from "../audio.ts";
import { decodePcm, ffmpeg, hashFile, probe, produceFile, publicDir, run, sha256, workspace } from "../io.ts";
import { cachedAsset, cachedAssetAsync, cachedAssetAsyncDetailed, localSpeech, original, zeroCost } from "../providers.ts";
import { GoogleAiService, type GoogleSpeechResponse } from "../google-ai.ts";
import { Store } from "../store.ts";
import { bridge, candidateSchema } from "./adapters.ts";
import { checkComfyUI, comfyWorkflowRevision, generateComfyImage, sd15Checkpoint, sd15ModelCard, validateComfyWorkflow } from "./comfyui.ts";
import type { Config, Replacement } from "./config.ts";
import { customVoiceBridge, isNeural, narrationVoice, neuralSpeech } from "./neural-speech.ts";
import { CHATTERBOX_SOURCE_REVISION, chatterboxWorker } from "./chatterbox-provider.ts";
import { planGeminiTtsBlocks, resolveGeminiTtsSettings } from "./gemini-tts.ts";
import { NarrationPostProcessor, boundarySilence, classifyPause } from "./narration-post-processor.ts";
import { importPexelsClip } from "./pexels.ts";
import type { ShotPlan } from "./research.ts";
import type { InspectedVisualAsset } from "./visual-assets.ts";
import type { Controls } from "./runner.ts";
import { transcriptionSchema, timedWords, type AudioTranscription } from "./audio-video.ts";
import { assessTranscription, normalizeSubtitleText, resolveLocalFont, segmentSubtitleWords, SubtitlePresetStore, validateSubtitleCues } from "./subtitle-quality.ts";

const pcmRate = 24000;
const receipt = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/).default("USD"),
  micros: z.number().int().nonnegative().default(0),
  estimatedMicros: z.number().int().nonnegative().optional(),
  actualKnown: z.boolean().default(false),
});

export function localMedia(store: Store, config: Config, source: Replacement) {
  if (!existsSync(source.file) || hashFile(source.file) !== source.sha256) {
    throw new Error("Local media does not match its reviewed SHA-256: " + source.file);
  }
  const visual = source.kind === "footage" || source.kind === "image";
  const stream = probe(source.file).streams.find((item) => item.codec_type === (visual ? "video" : "audio"));
  if (!stream || (visual && ((stream.width ?? 0) < 320 || (stream.height ?? 0) < 180))) {
    throw new Error("Invalid media stream or resolution below 320 × 180: " + source.file);
  }
  const rights: Rights = {
    kind: "licensed", owner: source.owner, basis: source.attribution, licenseUrl: source.licenseUrl,
    commercialUse: true, derivativeUse: true,
  };
  const extension = source.kind === "image" ? "png" : source.kind === "footage" ? "mp4" : "wav";
  return cachedAsset(store, config.id, source.kind, "reviewed-local",
    [source.kind, source.sha256, rights], extension, (output) => {
      const input = ["-i", source.file];
      const options = source.kind === "image" ? ["-frames:v", "1", "-update", "1"]
        : source.kind === "footage" ? ["-an", "-map", "0:v:0", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
          "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
          : ["-vn", "-ac", "1", "-ar", String(pcmRate), "-c:a", "pcm_s16le"];
      ffmpeg([...input, ...options, output]);
      if (hashFile(source.file) !== source.sha256) throw new Error("Local media changed during import");
      return { rights, charge: zeroCost };
    }).asset;
}

export function importVisualMedia(store: Store, config: Config, source: InspectedVisualAsset, presentation?: Asset["presentation"]) {
  if (!existsSync(source.path) || hashFile(source.path) !== source.sha256) throw new Error(`Imported visual changed after validation: ${source.path}`);
  const stream=probe(source.path).streams.find(({codec_type})=>codec_type==="video");
  if(!stream||!stream.width||!stream.height)throw new Error(`Imported visual has no measurable video/image stream: ${source.path}`);
  const kind=source.mediaType==="footage"?"footage" as const:"image" as const;
  const rights=original(`User-provided visual asset; source file preserved: ${source.path}`);
  const extension=kind==="footage"?"mp4":"png";
  const asset=cachedAsset(store,config.id,kind,"user-provided",[source.sha256,source.mediaType],extension,(output)=>{
    const options=kind==="image"?["-frames:v","1","-update","1"]:
      ["-an","-map","0:v:0","-vf","scale=trunc(iw/2)*2:trunc(ih/2)*2","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart"];
    ffmpeg(["-i",source.path,...options,output]);
    if(hashFile(source.path)!==source.sha256)throw new Error(`Imported visual changed while preparing its derivative: ${source.path}`);
    const derivative=probe(output).streams.find(({codec_type})=>codec_type==="video");
    if(!derivative||!derivative.width||!derivative.height)throw new Error(`FFmpeg produced an invalid visual derivative for ${source.filename}`);
    return {rights,charge:zeroCost};
  }).asset;
  return presentation?{...asset,presentation}:asset;
}

function createIllustration(store: Store, config: Config, plot: ShotPlan) {
  const nonce = config.scenes[plot.id]?.generation ?? 0;
  const key = [1, plot.id, plot.motif, plot.imagePrompt, nonce];
  return cachedAsset(store, config.id, "image", "illustration", key, "svg", (path) => {
    const seed = Number.parseInt(sha256(JSON.stringify(key)).slice(0, 8), 16);
    const tint = seed % 36 + (plot.motif === "earth" || plot.motif === "departure" ? 188 : 23);
    const y = 100 + seed % 135;
    const art = illustration(plot.motif).replace("</svg>", `
      <circle cx="500" cy="500" r="${436 + seed % 28}" fill="none"
        stroke="hsl(${tint},70%,70%)" stroke-opacity=".28" stroke-dasharray="2 11"/>
      <path d="M130 ${y}h50v-25m640 725v25h-50" fill="none" stroke="hsl(${tint},60%,70%)" stroke-opacity=".5"/>
      </svg>`);
    writeFileSync(path, art);
    return { rights: original("Original conceptual illustration"), charge: zeroCost };
  }).asset;
}

async function createComfyImage(store: Store, config: Config, plot: ShotPlan, signal: AbortSignal,
  report: Controls["report"], format: Format) {
  const settings = config.providers.comfyui;
  if (!settings) throw new Error("Configure a checkpoint with providers use-comfyui --project " + config.id);
  const generation = config.scenes[plot.id]?.generation ?? 0;
  const seed = Number.parseInt(sha256(JSON.stringify([config.id, plot.id, generation])).slice(0, 8), 16);
  const chosen = settings.width && settings.height ? {width: settings.width, height: settings.height}
    : settings.resolution === "portrait" || format === "shorts" ? {width: 432, height: 768}
      : settings.resolution === "square" ? {width: 768, height: 768}
        : settings.resolution === "landscape" ? {width: 1280, height: 720} : {width: 768, height: 432};
  const negativePrompt = [settings.negativePrompt, ...(config.visualBible?.negativePromptRules ?? []), plot.negativePrompt].filter(Boolean).join(", ");
  const key = [comfyWorkflowRevision, settings, chosen, plot.imagePrompt, negativePrompt, seed];
  const result = await cachedAssetAsyncDetailed(store, config.id, "image", "comfyui", key, "png", async (output) => {
    const requestKey = sha256(JSON.stringify({project:config.id,stage:"visual-assets",key}));
    const png = await generateComfyImage(settings, plot.imagePrompt, seed, signal, {negativePrompt, ...chosen,
      owner:{projectId:config.id,stage:"visual-assets",requestKey},
      onProgress: ({state, promptId, elapsedMs,queueWaitMs,executionMs,queuePosition,progress}) =>
        report("ComfyUI " + state, {scene: plot.id, promptId, elapsedMs,queueWaitMs,executionMs,queuePosition,progress,seed, ...chosen})});
    signal.throwIfAborted();
    writeFileSync(output, png);
    const image = probe(output).streams[0];
    if (image?.codec_name !== "png" || image.width !== chosen.width || image.height !== chosen.height) {
      throw new Error("Unexpected ComfyUI image dimensions or codec");
    }
    const modelCard = settings.checkpoint === sd15Checkpoint ? " (" + sd15ModelCard + ")" : "";
    return {
      rights: original("Conceptual illustration generated locally with ComfyUI / " + settings.checkpoint + modelCard),
      charge: zeroCost,
    };
  });
  return {asset: result.value.asset, reused: result.reused};
}

export async function acquire(store: Store, config: Config, board: ShotPlan[], controls: Controls, format: Format = "youtube") {
  const assets = new Map<string, Asset>();
  const byScene: Record<string, { ids: string[]; concepts: boolean }> = {};
  const fallbacks: { scene: string; from: string; to: string }[] = [];
  const stockCandidates: unknown[] = [];
  let generatedImages = 0;
  let reusedAssets = 0;
  if (config.providers.image === "comfyui" && !process.env.DVS_COMFYUI_BRIDGE?.trim()) {
    const settings = config.providers.comfyui;
    if (!settings) throw new Error("Configure a checkpoint with providers use-comfyui --project " + config.id);
    const checked = await checkComfyUI(settings.endpoint, settings.checkpoint);
    if (!checked.available) throw new Error(checked.requirement);
    controls.report("Validating ComfyUI workflow", {endpoint: settings.endpoint, checkpoint: settings.checkpoint});
    await validateComfyWorkflow(settings, controls.signal);
  }
  for (const plot of board) {
    controls.signal.throwIfAborted();
    controls.report("Acquiring assets", { scene: plot.id });
    const manual = config.scenes[plot.id]?.media;
    const stock = config.providers.stock === "pexels" ? config.scenes[plot.id]?.pexels?.[format] : undefined;
    let selected: Asset[];
    if (manual) {
      if (manual.some(({ kind }) => kind !== "image" && kind !== "footage")) throw new Error("Scene replacement must be visual");
      selected = manual.map((source) => localMedia(store, config, source));
    } else if (stock) {
      selected = [await importPexelsClip(store, config.id, plot.id, { format, candidate: stock }, controls.signal)];
    } else {
      if (config.providers.stock === "pixabay" || (config.providers.stock === "pexels" && process.env.DVS_PEXELS_BRIDGE?.trim())) {
        const provider = config.providers.stock;
        try {
          const candidates = z.array(candidateSchema).parse(bridge(provider, "discover", {
            keywords: plot.keywords, kind: "image",
          }));
          stockCandidates.push({ scene: plot.id, provider, candidates });
        } catch {
          fallbacks.push({ scene: plot.id, from: provider, to: "local-catalog" });
        }
      }
      if (config.providers.image === "comfyui" && !process.env.DVS_COMFYUI_BRIDGE?.trim()) {
        try {
          const image = await createComfyImage(store, config, plot, controls.signal, controls.report, format);
          selected = [image.asset];
          if (image.reused) reusedAssets++;
          else generatedImages++;
        } catch (cause) {
          controls.signal.throwIfAborted();
          const message = cause instanceof Error ? cause.message : String(cause);
          throw new Error("Scene " + plot.id + ": " + message, { cause });
        }
      } else if (config.providers.image === "comfyui") {
        try {
          selected = [cachedAsset(store, config.id, "image", "comfyui",
            [plot.imagePrompt, process.env.DVS_COMFYUI_BRIDGE, config.scenes[plot.id]?.generation ?? 0], "png", (output) => {
              const charge = receipt.parse(bridge("comfyui", "generate", { prompt: plot.imagePrompt, width: 1024, height: 1024, output }));
              const image = probe(output).streams[0];
              if (image?.codec_name !== "png" || (image.width ?? 0) < 768 || (image.height ?? 0) < 768) {
                throw new Error("Unexpected generated image resolution or codec");
              }
              return { rights: original("Provider-generated conceptual reconstruction"), charge };
            }).asset];
        } catch {
          fallbacks.push({ scene: plot.id, from: "comfyui", to: "illustration" });
          selected = [createIllustration(store, config, plot)];
        }
      } else selected = [createIllustration(store, config, plot)];
    }
    const unique = [...new Map(selected.map((asset) => [asset.sha256, asset])).values()];
    unique.forEach((asset) => assets.set(asset.id, asset));
    byScene[plot.id] = { ids: unique.map(({ id }) => id), concepts: !manual || manual.some(({ archival }) => !archival) };
  }
  return { assets: [...assets.values()], byScene, fallbacks, stockCandidates, generatedImages, reusedAssets };
}

export function licensedInputs(entries: Replacement[]) {
  return entries.map((entry) => [entry, existsSync(entry.file) ? hashFile(entry.file) : "missing"]);
}

export function splitSpeech(paragraphs: string[], language: Config["language"], neural: boolean) {
  if (neural) {
    const segmenter = new Intl.Segmenter(language, { granularity: "sentence" });
    return paragraphs.flatMap((text) => [...segmenter.segment(text)].map(({ segment }) => segment.trim()).filter(Boolean));
  }
  return paragraphs.flatMap((paragraph) => paragraph.match(/[^.!?…]+(?:[.!?…]+|$)/gu) ?? [paragraph])
    .flatMap((sentence) => {
      const words = sentence.trim().split(/\s+/u);
      const lines: string[] = [];
      let phrase = "";
      for (const word of words) {
        if (phrase && phrase.length + word.length > 70) {
          lines.push(phrase);
          phrase = "";
        }
        phrase = phrase ? phrase + " " + word : word;
      }
      if (phrase) lines.push(phrase);
      return lines;
    });
}

type Part = { id: string; text: string; scene: string; asset: Asset; file: string; durationMs: number; blockId?: string;
  processing?: {before: {leadingSeconds: number; trailingSeconds: number}; after: {leadingSeconds: number; trailingSeconds: number}} };
type TimedPart = Part & { startMs: number; endMs: number };
type SceneTime = { id: string; startFrame: number; durationFrames: number };
export type Speech = { asset: Asset; file: string; parts: TimedPart[]; scenes: SceneTime[]; durationFrames: number; seconds: number;
  audioDiagnostics?: {preset: string; originalDurationSeconds: number; processedDurationSeconds: number; detectedLeadingSilenceSeconds: number;
    detectedTrailingSilenceSeconds: number; insertedSemanticPausesMs: {afterPartId: string; kind: string; milliseconds: number; naturalBoundaryMs: number}[];
    maxOrdinaryBoundaryMs: number};
  providerDetails?: { model: string; language: string; preset: string; strategy: "scene" | "block" | "full-script" | "imported-audio";
    blockDurationSeconds: number; blockIds: string[] } };

export function transcribeAudio(file: string, language: "auto" | Config["language"] = "auto",
  profile: Config["audioProduction"]["transcriptionProfile"] = "balanced", beamSize = 5): AudioTranscription {
  return transcriptionSchema.parse(bridge("faster-whisper", "transcribe", {file, language, profile, beamSize}));
}

function selectedSubtitlePreset(config:Config){const store=new SubtitlePresetStore();try{
  const selected=store.get(config.captions.presetId,config.captions.presetVersion);
  if(!selected)throw new Error(`Pinned subtitle preset ${config.captions.presetId}@${config.captions.presetVersion} is unavailable`);
  return selected;
}finally{store.close();}}

export type AudioPreparation = {
  asset: Asset; file: string; seconds: number; operations: string[];
  source: {sha256: string; format: string; codec: string; sampleRate: number; channels: number; durationSeconds: number};
  processed: {codec: string; sampleRate: number; channels: number; durationSeconds: number};
};

export function prepareImportedAudio(store: Store, config: Config): AudioPreparation {
  const source = config.inputs.narrationAudio;
  if (!source || !existsSync(source)) throw new Error("Imported narration audio is unavailable");
  const extension = extname(source).toLocaleLowerCase();
  if (![".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg"].includes(extension)) {
    throw new Error(`Unsupported narration audio extension: ${extension || "(none)"}`);
  }
  const sourceProbe = probe(source);
  const stream = sourceProbe.streams.find(({codec_type}) => codec_type === "audio");
  const sourceDuration = Number(sourceProbe.format?.duration);
  if (!stream || !Number.isFinite(sourceDuration) || sourceDuration <= 0) {
    throw new Error("FFprobe did not find a valid audio stream and duration in the imported file");
  }
  const sourceHash = hashFile(source);
  const options = config.audioProduction;
  const processing = {normalize: options.normalize, noiseReduction: options.noiseReduction, trimSilence: options.trimSilence,
    fadeInSeconds: options.fadeInSeconds, fadeOutSeconds: options.fadeOutSeconds};
  const operations = ["convert-to-pcm-s16le-24000hz-mono"];
  if (options.normalize) operations.push("loudness-normalization");
  if (options.noiseReduction) operations.push("noise-reduction");
  if (options.trimSilence) operations.push("leading-trailing-silence-trim");
  if (options.fadeInSeconds) operations.push("fade-in");
  if (options.fadeOutSeconds) operations.push("fade-out");
  const cached = cachedAsset(store, config.id, "narration", "user-audio", [sourceHash, processing], "wav", (output) => {
    const filters = [
      ...(options.trimSilence ? ["silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.04,areverse",
        "silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.04,areverse"] : []),
      ...(options.noiseReduction ? ["afftdn=nf=-25"] : []),
      ...(options.normalize ? ["loudnorm=I=-18:TP=-1.5:LRA=11"] : []),
    ];
    const needsFade = options.fadeInSeconds > 0 || options.fadeOutSeconds > 0;
    const intermediate = needsFade ? output.replace(/\.wav$/iu, ".before-fade.wav") : output;
    try {
      ffmpeg(["-i", source, "-vn", "-ac", "1", "-ar", String(pcmRate), "-c:a", "pcm_s16le",
        ...(filters.length ? ["-af", filters.join(",")] : []), intermediate]);
      if (needsFade) {
        const duration = Number(probe(intermediate).format?.duration);
        if (!Number.isFinite(duration) || duration <= 0) throw new Error("Processed narration duration is invalid");
        if (options.fadeInSeconds + options.fadeOutSeconds >= duration) throw new Error("Audio fades must be shorter than the narration duration");
        const fades = [options.fadeInSeconds ? `afade=t=in:d=${options.fadeInSeconds}` : "",
          options.fadeOutSeconds ? `afade=t=out:st=${Math.max(0, duration - options.fadeOutSeconds)}:d=${options.fadeOutSeconds}` : ""]
          .filter(Boolean).join(",");
        ffmpeg(["-i", intermediate, "-af", fades, "-ac", "1", "-ar", String(pcmRate), "-c:a", "pcm_s16le", output]);
      }
    } finally { if (needsFade) rmSync(intermediate, {force: true}); }
    return {rights: original("User-provided narration audio; converted locally without changing playback speed"), charge: zeroCost};
  });
  const durationSeconds = Number(probe(cached.file).format?.duration);
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error("Imported narration audio has no measurable duration");
  const processedStream = probe(cached.file).streams.find(({codec_type}) => codec_type === "audio");
  if (!processedStream) throw new Error("Processed narration has no audio stream");
  return {asset: cached.asset, file: cached.file, seconds: durationSeconds, operations,
    source: {sha256: sourceHash, format: sourceProbe.format?.format_name ?? "unknown", codec: stream.codec_name ?? "unknown",
      sampleRate: Number(stream.sample_rate ?? 0), channels: stream.channels ?? 0, durationSeconds: sourceDuration},
    processed: {codec: processedStream.codec_name ?? "unknown", sampleRate: Number(processedStream.sample_rate ?? 0),
      channels: processedStream.channels ?? 0, durationSeconds}};
}

export function importAudioSpeech(config: Config, board: ShotPlan[], preparation: AudioPreparation,
  transcription: AudioTranscription, controls: Controls): Speech {
  const durationSeconds = preparation.seconds;
  const fps = config.fps;
  const totalFrames = Math.max(1, Math.round(durationSeconds * fps));
  const scenes = board.map((plot) => {
    if (plot.audioStartMs === undefined || plot.audioEndMs === undefined || plot.audioEndMs <= plot.audioStartMs) {
      throw new Error(`Audio storyboard scene ${plot.id} has no valid transcription timestamps`);
    }
    const startFrame = Math.round(plot.audioStartMs * fps / 1000);
    const endFrame = Math.min(totalFrames, Math.round(plot.audioEndMs * fps / 1000));
    return {id: plot.id, startFrame, durationFrames: endFrame - startFrame};
  });
  if (scenes.some(({durationFrames}) => durationFrames <= 0) || scenes[0]?.startFrame !== 0 ||
    scenes.at(-1)!.startFrame + scenes.at(-1)!.durationFrames !== totalFrames ||
    scenes.some((scene, index) => index > 0 && scene.startFrame !== scenes[index - 1]!.startFrame + scenes[index - 1]!.durationFrames)) {
    throw new Error("Audio storyboard scene boundaries must cover the measured narration timeline without gaps");
  }
  const parts = board.map((plot, index): TimedPart => {
    const scene = scenes[index]!;
    const startMs = Math.round(scene.startFrame * 1000 / fps);
    const endMs = Math.round((scene.startFrame + scene.durationFrames) * 1000 / fps);
    const text = plot.spokenContent ?? plot.narration.join(" ").trim();
    return {id: plot.id + "-1", text, scene: plot.id, asset: preparation.asset, file: preparation.file,
      durationMs: Math.max(1, endMs - startMs), startMs, endMs};
  });
  controls.report("Imported recorded narration and attached Whisper timestamps", {durationSeconds,
    audioHash: preparation.source.sha256, detectedLanguage: transcription.language, sceneCount: scenes.length});
  return {asset: preparation.asset, file: preparation.file, parts, scenes, durationFrames: totalFrames, seconds: durationSeconds,
    providerDetails: {model: "user-provided-audio", language: transcription.language ?? config.language, preset: "user-provided", strategy: "imported-audio",
      blockDurationSeconds: 0, blockIds: []}};
}

export function allocateTimeline(lengths: { id: string; milliseconds: number }[], target: number, fps: number) {
  const floor = lengths.map(({ milliseconds }) => Math.max(2 * fps, Math.ceil(milliseconds * fps / 1000)));
  const minimum = floor.reduce((sum, frames) => sum + frames, 0);
  const total = Math.max(minimum, Math.round(target * fps));
  const slack = total - minimum;
  let startFrame = 0;
  const scenes = lengths.map(({ id }, index) => {
    const durationFrames = floor[index] + Math.floor(slack * (index + 1) / lengths.length) - Math.floor(slack * index / lengths.length);
    const scene = { id, startFrame, durationFrames };
    startFrame += durationFrames;
    return scene;
  });
  return { scenes, durationFrames: total };
}

function processedTtsParts(store: Store, config: Config, sourceParts: Part[]) {
  const processingOptions = {...config.narrationProcessing};
  Reflect.deleteProperty(processingOptions, "preset");
  const processor = new NarrationPostProcessor(processingOptions);
  return sourceParts.map((part) => {
    const processed = cachedAsset(store, config.id, "narration", "narration-post-processor",
      [1, part.asset.sha256, config.narrationProcessing], "wav", (output) => {
        processor.process(part.file, output);
        return {rights: part.asset.rights, charge: zeroCost};
      });
    const durationMs = Number(probe(processed.file).format?.duration) * 1000;
    if (!Number.isFinite(durationMs) || durationMs < 40) throw new Error("Narration post-processing produced an empty block: " + part.id);
    const before = boundarySilence(part.file, config.narrationProcessing.silenceThresholdDb, config.narrationProcessing.minSilenceSeconds);
    const after = boundarySilence(processed.file, config.narrationProcessing.silenceThresholdDb, config.narrationProcessing.minSilenceSeconds);
    return {...part, asset: processed.asset, file: processed.file, durationMs,
      processing: {before: {leadingSeconds: before.leadingSeconds, trailingSeconds: before.trailingSeconds},
        after: {leadingSeconds: after.leadingSeconds, trailingSeconds: after.trailingSeconds}}};
  });
}

function assembleTtsNarration(store: Store, config: Config, board: ShotPlan[], sourceParts: Part[], cacheProvider: string) {
  const fitted = processedTtsParts(store, config, sourceParts);
  const byScene = new Map<string, Part[]>();
  for (const part of fitted) byScene.set(part.scene, [...(byScene.get(part.scene) ?? []), part]);
  const options = config.narrationProcessing;
  const pausePlan: {afterPartId: string; kind: string; milliseconds: number; naturalBoundaryMs: number}[] = [];
  const offsets = new Map<string, number>();
  const lengths = board.map((scene, sceneIndex) => {
    const sceneParts = byScene.get(scene.id) ?? [];
    let length = 0;
    for (let index = 0; index < sceneParts.length; index++) {
      const part = sceneParts[index]!;
      offsets.set(part.id, length);
      length += part.durationMs;
      const next = sceneParts[index + 1] ?? (sceneIndex < board.length - 1 ? byScene.get(board[sceneIndex + 1]!.id)?.[0] : undefined);
      if (!next) continue;
      const sameScene = next.scene === part.scene;
      const pause = classifyPause(part.text, next.text, options, sameScene ? undefined : "paragraph");
      const currentReport = part.processing?.after;
      const nextReport = next.processing?.after;
      const naturalBoundaryMs = Math.round(1000 * ((currentReport?.trailingSeconds ?? 0) + (nextReport?.leadingSeconds ?? 0)));
      const inserted = Math.max(0, pause.milliseconds - naturalBoundaryMs);
      pausePlan.push({afterPartId: part.id, kind: pause.kind, milliseconds: inserted, naturalBoundaryMs});
      length += inserted;
    }
    return {id: scene.id, milliseconds: Math.max(1, length)};
  });
  const desiredSeconds = lengths.reduce((sum, row) => sum + row.milliseconds, 0) / 1000;
  const timeline = allocateTimeline(lengths, desiredSeconds, config.fps);
  const seconds = timeline.durationFrames / config.fps;
  const track = Buffer.alloc(Math.round(seconds * pcmRate) * 2);
  const timed: TimedPart[] = [];
  for (const scene of timeline.scenes) {
    const sceneParts = byScene.get(scene.id) ?? [];
    const sceneStart = scene.startFrame * 1000 / config.fps;
    for (const part of sceneParts) {
      const relativeStart = offsets.get(part.id) ?? 0;
      const pcm = decodePcm(part.file, "anull", pcmRate);
      const startMs = Math.round(sceneStart + relativeStart);
      const startSample = Math.round(startMs * pcmRate / 1000);
      if ((startSample + pcm.length / 2) * 2 > track.length) throw new Error("Narration assembly exceeds the measured timeline");
      pcm.copy(track, startSample * 2);
      const endMs = Math.round(startMs + pcm.length * 500 / pcmRate);
      timed.push({...part, startMs, endMs});
    }
  }
  const ordered = [...timed].sort((a, b) => a.startMs - b.startMs);
  const merged = cachedAsset(store, config.id, "narration", cacheProvider,
    [2, config.narrationProcessing, timeline, ordered.map(({startMs, asset}) => [startMs, asset.sha256]), pausePlan], "wav", (output) => {
      wav(output, track);
      if (!probe(output).streams.some(({codec_type, codec_name}) => codec_type === "audio" && codec_name === "pcm_s16le")) {
        throw new Error("Audio assembly produced an invalid PCM narration track");
      }
      return {rights: original("Continuous narration processed locally from cached source blocks"), charge: zeroCost};
    });
  return {timeline, seconds, parts: ordered, asset: merged.asset, file: merged.file,
    audioDiagnostics: {preset: config.narrationProcessing.preset,
      originalDurationSeconds: sourceParts.reduce((sum, part) => sum + part.durationMs, 0) / 1000,
      processedDurationSeconds: fitted.reduce((sum, part) => sum + part.durationMs, 0) / 1000,
      detectedLeadingSilenceSeconds: sourceParts.reduce((sum, part) => sum + (fitted.find((item) => item.id === part.id)?.processing?.before.leadingSeconds ?? 0), 0),
      detectedTrailingSilenceSeconds: sourceParts.reduce((sum, part) => sum + (fitted.find((item) => item.id === part.id)?.processing?.before.trailingSeconds ?? 0), 0),
      insertedSemanticPausesMs: pausePlan,
      maxOrdinaryBoundaryMs: Math.max(0, ...pausePlan.filter(({kind}) => !["topic", "chapter", "dramatic"].includes(kind))
        .map(({milliseconds, naturalBoundaryMs}) => milliseconds + naturalBoundaryMs))}};
}

export function generateSpeech(store: Store, config: Config, board: ShotPlan[], controls: Controls): Speech {
  const { tts } = config.providers;
  if (tts === "gemini" || tts === "chatterbox") throw new Error(`${tts} TTS must run through its async narration provider`);
  const voice = narrationVoice(config);
  const bridgePath = isNeural(tts) ? customVoiceBridge(tts) : undefined;
  const native = isNeural(tts) && !customVoiceBridge(tts) ? neuralSpeech(tts, voice, config.language) : undefined;
  const { rate, pronunciation } = config.narration;
  const parts = board.flatMap((plot) => {
    controls.report("Generating narration segments", { scene: plot.id });
    return splitSpeech(plot.narration, config.language, isNeural(tts)).map((text, index): Part => {
      let speech = text;
      for (const [term, replacement] of Object.entries(pronunciation)) speech = speech.replaceAll(term, replacement);
      const nonce = config.scenes[plot.id]?.generation ?? 0;
      const recipe = [2, speech, config.language, rate, voice, nonce ? plot.id + ":" + nonce : null];
      const settings = native?.identity ?? (bridgePath ? [bridgePath] : []);
      const raw = cachedAsset(store, config.id, "narration", tts,
        [...recipe, ...settings], "wav", (output) => {
          const request = { text: speech, voice, language: config.language, rate };
          if (tts === "espeak" || tts === "windows-sapi") return localSpeech(tts).synthesize(request, output);
          if (native) native.synthesize(speech, rate, output);
          const charge = native ? zeroCost : receipt.parse(bridge(tts, "synthesize", { ...request, output }));
          if (!probe(output).streams.some(({ codec_type }) => codec_type === "audio")) {
            throw new Error("Speech adapter did not return valid WAV audio");
          }
          return { rights: original("Synthesized narration using " + tts), charge };
        });
      const normalized = raw;
      const durationMs = Number(probe(normalized.file).format?.duration) * 1000;
      if (!Number.isFinite(durationMs) || durationMs < 40) throw new Error("Narration is empty: " + plot.id);
      return { id: plot.id + "-" + (index + 1), text, scene: plot.id, asset: normalized.asset, file: normalized.file, durationMs };
    });
  });
  const assembled = assembleTtsNarration(store, config, board, parts, "assembled-narration");
  const attribution = native && tts === "kokoro" ? " · https://huggingface.co/hexgrad/Kokoro-82M"
    : native && voice === "pt_BR-cadu-medium" ? " · https://huggingface.co/rhasspy/piper-voices/blob/main/pt/pt_BR/cadu/medium/MODEL_CARD" : "";
  assembled.asset.rights = original("Original documentary narration · " + tts + " / " + voice + attribution);
  return {...assembled.timeline, seconds: assembled.seconds, parts: assembled.parts, asset: assembled.asset, file: assembled.file,
    audioDiagnostics: assembled.audioDiagnostics};
}

export async function generateChatterboxSpeech(store: Store, config: Config, board: ShotPlan[], controls: Controls): Promise<Speech> {
  const settings = config.providers.chatterbox;
  const profile = config.voiceProfile?.snapshot as Record<string, unknown> | undefined;
  const referenceAudioPath = settings.referenceAudioPath ?? (typeof profile?.referenceAudioPath === "string" ? profile.referenceAudioPath : undefined);
  const referenceAudioSha256 = settings.referenceAudioSha256 ?? (typeof profile?.referenceAudioSha256 === "string" ? profile.referenceAudioSha256 : undefined);
  if (referenceAudioPath) {
    if (!existsSync(referenceAudioPath) || !referenceAudioSha256 || hashFile(referenceAudioPath) !== referenceAudioSha256) {
      throw new Error("Chatterbox reference audio is missing or no longer matches its approved SHA-256");
    }
    if (profile?.source === "user-cloned" && (profile.speakerConsentConfirmed !== true || !profile.speakerAuthorization)) {
      throw new Error("Chatterbox voice profile is missing explicit speaker authorization");
    }
  }
  const voice = narrationVoice(config);
  const languageId = settings.languageId ?? config.language;
  const parts: Part[] = [];
  for (const plot of board) {
    controls.signal.throwIfAborted();
    const texts = splitSpeech(plot.narration, config.language, true);
    for (let index = 0; index < texts.length; index++) {
      controls.signal.throwIfAborted();
      const text = texts[index]!;
      let speech = text;
      for (const [term, replacement] of Object.entries(config.narration.pronunciation)) speech = speech.replaceAll(term, replacement);
      const id = `${plot.id}-${index + 1}`;
      controls.report("Generating local Chatterbox narration", {scene: plot.id, part: index + 1, totalParts: texts.length,
        model: settings.model, languageId, voiceProfile: config.voiceProfileRef?.id ?? "default"});
      const nonce = config.scenes[plot.id]?.generation ?? 0;
      const pace = Number(profile?.pace ?? 1) * config.narration.rate;
      if (!Number.isFinite(pace) || pace < .5 || pace > 2) throw new Error("Chatterbox speaking pace must resolve between 0.5× and 2×");
      const exaggeration = typeof profile?.emotionalIntensity === "number" ? Math.max(0, Math.min(2, .3 + profile.emotionalIntensity * .7)) : settings.exaggeration;
      const identity = {version: 2, provider: "chatterbox", sourceRevision: CHATTERBOX_SOURCE_REVISION, model: settings.model, text: speech, voice, languageId,
        referenceAudioSha256: referenceAudioPath ? referenceAudioSha256 : null,
          exaggeration, cfgWeight: settings.cfgWeight, pace,
          profileVersion: config.voiceProfileRef?.version ?? null,
          profileTone: typeof profile?.tone === "string" ? profile.tone : "",
          profileInstructions: typeof profile?.instructions === "string" ? profile.instructions : "",
        generation: nonce ? `${plot.id}:${nonce}` : null};
      const raw = await cachedAssetAsync(store, config.id, "narration", "chatterbox", identity, "wav", async output => {
        await chatterboxWorker.synthesize({text: speech, languageId, output, ...(referenceAudioPath ? {audioPromptPath: referenceAudioPath} : {}),
          exaggeration, cfgWeight: settings.cfgWeight}, {signal: controls.signal,
          onProgress: event => controls.report("Chatterbox worker " + event, {scene: plot.id, part: index + 1})});
        const audioInfo = probe(output);
        const audioStream = audioInfo.streams.find(({codec_type}) => codec_type === "audio");
        const duration = Number(audioInfo.format?.duration ?? audioStream?.duration);
        if (!audioStream || !Number.isFinite(duration) || duration < .2) throw new Error("Chatterbox returned corrupt or empty narration for " + id);
        const diagnostics = detectAudio(output);
        if (diagnostics.peakDb === undefined || diagnostics.peakDb >= 0) throw new Error("Chatterbox narration is silent or clipped for " + id);
        return {rights: original(`Local Chatterbox Multilingual V3 synthesis · ${voice} · PerTh audio watermark retained`), charge: zeroCost};
      });
      const paced = pace === 1 ? raw : cachedAsset(store, config.id, "narration", "chatterbox-paced", [raw.asset.sha256, pace], "wav", output => {
        ffmpeg(["-i",raw.file,"-map","0:a:0","-af",`atempo=${pace}`,"-c:a","pcm_s16le",output]);
        return {rights:raw.asset.rights,charge:zeroCost};
      });
      const durationMs = Number(probe(paced.file).format?.duration) * 1000;
      if (!Number.isFinite(durationMs) || durationMs < 200) throw new Error("Chatterbox narration is too short: " + id);
      parts.push({id, text, scene: plot.id, asset: paced.asset, file: paced.file, durationMs});
    }
  }
  if (!parts.length) throw new Error("The storyboard contains no narration for Chatterbox");
  const assembled = assembleTtsNarration(store, config, board, parts, "assembled-chatterbox-narration");
  assembled.asset.rights = original(`Original documentary narration · Chatterbox Multilingual V3 / ${voice} · PerTh watermark retained`);
  return {...assembled.timeline, seconds: assembled.seconds, parts: assembled.parts, asset: assembled.asset, file: assembled.file,
    audioDiagnostics: assembled.audioDiagnostics};
}

function writeGeminiAudio(response: GoogleSpeechResponse, output: string) {
  if (response.mimeType === "audio/wav" && response.audio.subarray(0, 4).toString() === "RIFF" &&
    response.audio.subarray(8, 12).toString() === "WAVE") {
    writeFileSync(output, response.audio);
  } else if ((response.mimeType === "audio/l16" || response.mimeType === "audio/pcm") &&
    (response.sampleRate ?? pcmRate) === pcmRate && (response.channels ?? 1) === 1 && response.audio.length % 2 === 0) {
    wav(output, response.audio);
  } else {
    throw new Error("Gemini TTS returned unsupported or malformed audio (" + response.mimeType + ")");
  }
}

function geminiTtsCharge() {
  // Gemini token usage and its dated public-list-price reference are reported by
  // the shared Google quota ledger. Keep this asset receipt non-monetary to avoid
  // presenting a tariff estimate as a charge or counting it twice.
  return { currency: "USD", micros: 0, actualKnown: false };
}

export async function generateGeminiSpeech(store: Store, config: Config, board: ShotPlan[], controls: Controls): Promise<Speech> {
  const settings = resolveGeminiTtsSettings(config);
  const service = new GoogleAiService({ quotaScopeId: config.id });
  const blocks = planGeminiTtsBlocks(board, config, settings);
  if (!blocks.length) throw new Error("The storyboard contains no narration for Gemini TTS");
  const byScene = new Map<string, Part[]>();
  for (const block of blocks) {
    controls.signal.throwIfAborted();
    controls.report("Generating Gemini narration block", { blockId: block.id, scene: block.scene,
      model: settings.model, voice: settings.voice, generation: block.generation });
    let speech = block.text;
    for (const [term, replacement] of Object.entries(config.narration.pronunciation)) speech = speech.replaceAll(term, replacement);
    const identity = { version: 1, provider: "gemini", text: speech, model: settings.model, voice: settings.voice,
      language: settings.language, direction: settings.direction, preset: settings.preset, strategy: settings.strategy,
      blockDurationSeconds: settings.blockDurationSeconds, rate: config.narration.rate, generation: block.generation };
    const raw = await cachedAssetAsync(store, config.id, "narration", "gemini", identity, "wav", async (output) => {
      const response = await service.generateSpeech({ model: settings.model, text: speech, voice: settings.voice,
        language: settings.language, style: settings.direction, signal: controls.signal, maxRetries: settings.maxRetries, scopeId: config.id });
      writeGeminiAudio(response, output);
      const audio = probe(output);
      const stream = audio.streams.find(({ codec_type }) => codec_type === "audio");
      const duration = Number(audio.format?.duration ?? stream?.duration);
      if (!stream || stream.codec_name !== "pcm_s16le" || !Number.isFinite(duration) || duration < .2) {
        throw new Error("Gemini TTS returned corrupt or empty audio for block " + block.id);
      }
      const wordCount = speech.trim().split(/\s+/u).length;
      const minimumSeconds = wordCount / 260 * 60 * .65;
      const maximumSeconds = wordCount / 70 * 60 * 1.35;
      if (wordCount >= 12 && (duration < minimumSeconds || duration > maximumSeconds)) {
        throw new Error("Gemini TTS block duration is inconsistent with its script; review or regenerate block " + block.id);
      }
      const audioCheck = detectAudio(output);
      if (audioCheck.peakDb === undefined || audioCheck.peakDb >= 0) {
        throw new Error("Gemini TTS block is silent or clipped: " + block.id);
      }
      return { rights: original("Gemini text-to-speech · " + settings.model + " / " + settings.voice),
        charge: geminiTtsCharge() };
    });
    const normalized = cachedAsset(store, config.id, "narration", "normalized-gemini-speech", [raw.asset.sha256, "pcm24k-mono-v1"],
      "wav", (output) => {
        ffmpeg(["-i", raw.file, "-map", "0:a:0", "-vn", "-af", "highpass=f=65,acompressor=threshold=0.1:ratio=1.7:attack=12:release=100",
          "-ac", "1", "-ar", String(pcmRate), "-c:a", "pcm_s16le", output]);
        return { rights: raw.asset.rights, charge: zeroCost };
      });
    const durationMs = Number(probe(normalized.file).format?.duration) * 1000;
    if (!Number.isFinite(durationMs) || durationMs < 200) throw new Error("Gemini narration block is too short: " + block.id);
    const part: Part = { id: block.id, blockId: block.id, text: block.text, scene: block.scene,
      asset: normalized.asset, file: normalized.file, durationMs };
    byScene.set(block.scene, [...(byScene.get(block.scene) ?? []), part]);
  }
  const allBlocks = [...byScene.values()].flat();
  const processedBlocks = processedTtsParts(store, config, allBlocks);
  if (settings.strategy === "full-script") {
    const part = processedBlocks[0];
    if (!part) throw new Error("Gemini full-script response did not produce narration audio");
    const pcm = decodePcm(part.file, "anull", pcmRate);
    const durationMs = pcm.length * 500 / pcmRate;
    const totalWords = board.reduce((sum, scene) => sum + scene.narration.join(" ").trim().split(/\s+/u).filter(Boolean).length, 0);
    const lengths = board.map((scene) => ({ id: scene.id, milliseconds: Math.max(1,
      durationMs * scene.narration.join(" ").trim().split(/\s+/u).filter(Boolean).length / Math.max(1, totalWords)) }));
    const timeline = allocateTimeline(lengths, durationMs / 1000, config.fps);
    const seconds = timeline.durationFrames / config.fps;
    const track = Buffer.alloc(Math.round(seconds * pcmRate) * 2);
    pcm.copy(track, 0);
    const timed: TimedPart[] = [{ ...part, scene: board[0]?.id ?? part.scene, startMs: 0, endMs: durationMs }];
    const merged = cachedAsset(store, config.id, "narration", "assembled-gemini-full-script",
      [settings.model, settings.voice, settings.language, settings.preset, timeline, part.asset.sha256], "wav", (output) => {
        wav(output, track);
        return { rights: original("Continuous Gemini documentary narration · " + settings.model + " / " + settings.voice), charge: zeroCost };
      });
    return { ...timeline, seconds, parts: timed, asset: merged.asset, file: merged.file,
      audioDiagnostics: {preset: config.narrationProcessing.preset, originalDurationSeconds: allBlocks.reduce((sum, block) => sum + block.durationMs, 0) / 1000,
        processedDurationSeconds: part.durationMs / 1000,
        detectedLeadingSilenceSeconds: processedBlocks.reduce((sum, block) => sum + (block.processing?.before.leadingSeconds ?? 0), 0),
        detectedTrailingSilenceSeconds: processedBlocks.reduce((sum, block) => sum + (block.processing?.before.trailingSeconds ?? 0), 0),
        insertedSemanticPausesMs: [], maxOrdinaryBoundaryMs: 0},
      providerDetails: { model: settings.model, language: settings.language, preset: settings.preset,
        strategy: settings.strategy, blockDurationSeconds: settings.blockDurationSeconds, blockIds: [part.id] } };
  }
  const assembled = assembleTtsNarration(store, config, board, allBlocks, "assembled-gemini-narration");
  return { ...assembled.timeline, seconds: assembled.seconds, parts: assembled.parts, asset: assembled.asset, file: assembled.file,
    audioDiagnostics: assembled.audioDiagnostics,
    providerDetails: { model: settings.model, language: settings.language, preset: settings.preset,
      strategy: settings.strategy, blockDurationSeconds: settings.blockDurationSeconds, blockIds: assembled.parts.map(({ id }) => id) } };
}

export async function generateGeminiVoicePreview(options: { text: string; model: string; voice: string;
  language: "pt-BR" | "en-US"; style: string; output: string; store?: Store; scopeId?: string; service?: GoogleAiService }) {
  const scopeId = options.scopeId ?? "voice-preview";
  const service = options.service ?? new GoogleAiService({ quotaScopeId: scopeId });
  const ownsService = !options.service;
  const store = options.store ?? new Store(join(workspace, ".studio", "tts-preview-cache"), "gemini-preview-v1");
  const ownsStore = !options.store;
  try {
    const generated = await cachedAssetAsyncDetailed(store, "gemini-voice-preview", "narration", "gemini-tts-preview", {
      version: 1, text: options.text, model: options.model, voice: options.voice, language: options.language, style: options.style,
    }, "wav", async (temp) => {
      const response = await service.generateSpeech({ model: options.model, text: options.text, voice: options.voice,
        language: options.language, style: options.style, scopeId });
      writeGeminiAudio(response, temp);
      const stream = probe(temp).streams.find(({ codec_type }) => codec_type === "audio");
      const durationSeconds = Number(probe(temp).format?.duration ?? stream?.duration);
      const quality = detectAudio(temp);
      if (!stream || stream.codec_name !== "pcm_s16le" || !Number.isFinite(durationSeconds) || durationSeconds < .2 ||
        quality.peakDb === undefined || quality.peakDb >= 0) {
        throw new Error("Preview audio failed WAV, duration or clipping validation");
      }
      return { rights: original("Gemini text-to-speech preview · " + options.model + " / " + options.voice),
        charge: geminiTtsCharge() };
    });
    produceFile(options.output, (temp) => { copyFileSync(generated.value.file, temp); return undefined; });
    return { file: options.output, model: options.model, voice: options.voice, language: options.language,
      durationSeconds: Number(probe(options.output).format?.duration), cacheHit: generated.reused };
  } finally {
    if (ownsStore) store.close();
    if (ownsService) service.close();
  }
}

const speechTokens = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

function transcriptDiffers(expected: string, actual: string) {
  const expectedTokens = speechTokens(expected);
  const actualTokens = speechTokens(actual);
  const rows = Array.from({length: actualTokens.length + 1}, (_, index) => index);
  for (let row = 1; row <= expectedTokens.length; row++) {
    let diagonal = rows[0];
    rows[0] = row;
    for (let column = 1; column <= actualTokens.length; column++) {
      const above = rows[column];
      rows[column] = Math.min(rows[column] + 1, rows[column - 1] + 1,
        diagonal + Number(expectedTokens[row - 1] !== actualTokens[column - 1]));
      diagonal = above;
    }
  }
  const wordErrorRate = rows[actualTokens.length] / Math.max(1, expectedTokens.length);
  const numericTokens = (value: string) => value.replace(/\b\d{1,3}(?:\.\d{3})+\b/g,
    (group) => group.replace(/\./g, "")).match(/\d+/g) ?? [];
  const expectedNumbers = numericTokens(expected);
  const actualNumbers = numericTokens(actual);
  return wordErrorRate > 0.2 || (expectedNumbers.length > 0 && expectedNumbers.join(" ") !== actualNumbers.join(" "));
}

export function subtitles(config: Config, speech: Speech, directory: string, controls: Controls,
  suppliedTranscription?: AudioTranscription, alignment?: {status: string; warnings: string[]; wordErrorRate?: number}) {
  const preset=selectedSubtitlePreset(config);
  const words: TimedWord[] = [];
  const mismatches: string[] = [];
  const spokenSentences = new Set<string>();
  const ids = new Set(speech.parts.map(({ id }) => id));
  const importedTranscript = speech.providerDetails?.strategy === "imported-audio"
    ? suppliedTranscription ?? (config.providers.transcription === "faster-whisper" ? transcribeAudio(speech.file, config.language) : undefined)
    : undefined;
  if (importedTranscript) {
    if (alignment?.status === "review-required") mismatches.push("audio-script:significant-mismatch");
    const timestamps = timedWords(importedTranscript);
    words.push(...timestamps.map(({text, startMs, endMs}) => ({text, startMs, endMs})));
  }
  if (Object.keys(config.captions.corrections).some((id) => !ids.has(id))) {
    throw new Error("Caption correction references an unknown narration segment");
  }
  const sceneCues = speech.parts.map((part): Caption => {
    const correction = config.captions.corrections[part.id];
    if (config.providers.transcription === "faster-whisper" && !importedTranscript) {
      controls.report("Transcribing " + part.id);
      const result = transcribeAudio(part.file, config.language,config.audioProduction.transcriptionProfile,config.audioProduction.transcriptionBeamSize);
      if (transcriptDiffers(correction ?? part.text, result.text)) mismatches.push(part.id);
      if (config.providers.tts === "gemini") {
        const segmenter = new Intl.Segmenter("und", { granularity: "sentence" });
        for (const { segment } of segmenter.segment(result.text)) {
          const sentence = speechTokens(segment).join("");
          if (sentence.length < 16) continue;
          if (spokenSentences.has(sentence) && !mismatches.includes(part.id)) mismatches.push(part.id);
          spokenSentences.add(sentence);
        }
      }
      let lastEnd = 0;
      for (const word of result.words ?? []) {
        if (word.startMs < lastEnd || word.endMs <= word.startMs || word.endMs > part.durationMs + 20) {
          throw new Error("Invalid word alignment for " + part.id);
        }
        lastEnd = word.endMs;
        if (!correction) words.push({
          text: word.text, startMs: part.startMs + word.startMs, endMs: Math.min(part.endMs, part.startMs + word.endMs),
        });
      }
    }
    return { text: correction ?? part.text, startMs: part.startMs, endMs: part.endMs, timestampMs: part.startMs, confidence: null };
  });
  const cues = words.length ? segmentSubtitleWords(words,preset,speech.seconds*1000) : sceneCues.map((cue)=>{
    const normalized=normalizeSubtitleText(cue.text);if(normalized.issues.length)throw new Error(`Subtitle text contains invalid Unicode: ${normalized.issues.join(", ")}`);
    return {...cue,text:normalized.text};});
  const transcriptQuality=importedTranscript?assessTranscription(importedTranscript.text,importedTranscript.words,speech.seconds*1000):null;
  const timingQuality=validateSubtitleCues(cues,speech.seconds*1000,preset);
  const font=resolveLocalFont(preset.fontFamily);
  const quality={passed:timingQuality.passed&&transcriptQuality?.status!=="invalid"&&font.available,
    profile:config.audioProduction.transcriptionProfile,preset:{id:preset.id,version:preset.version},
    transcript:transcriptQuality,timing:timingQuality,font,generatedAt:new Date().toISOString(),warnings:[
      ...(!importedTranscript?["No source transcript was provided to subtitle QC; this run used the generated narration text."]:[]),
      ...(transcriptQuality?.status==="warning"?transcriptQuality.issueCodes:[]),
      ...(!font.available?[`Font ${preset.fontFamily} is not installed locally; renderer will use its configured fallback.`]:[]),
      ...(mismatches.length?["Audio/script differences are retained in audio alignment QC; subtitle text follows the recording."]:[]),
    ]};
  const srt = join(directory, "subtitles.srt");
  const vtt = join(directory, "subtitles.vtt");
  captions(cues, speech.seconds * 1000, srt);
  const stamp = (ms: number) => new Date(ms).toISOString().slice(11, 23);
  const content = cues.map(({ startMs, endMs, text }) => stamp(startMs) + " --> " + stamp(endMs) + "\n" + text).join("\n\n");
  produceFile(vtt, (file) => writeFileSync(file, "WEBVTT\n\n" + content + "\n"));
  return { cues, words, srt, vtt, mismatches,quality,preset };
}

export function mixAudio(store: Store, config: Config, speech: Speech) {
  if (config.audio.music && config.audio.music.kind !== "music") throw new Error("Background track must have kind music");
  if (config.audio.effect && config.audio.effect.kind !== "effect") throw new Error("Transition audio must have kind effect");
  const recordedInput = speech.providerDetails?.strategy === "imported-audio";
  const backgroundMusic = !recordedInput || config.audioProduction.backgroundMusicEnabled || Boolean(config.audio.music);
  const addEffects = !recordedInput || config.audioProduction.soundEffectsEnabled || Boolean(config.audio.effect);
  if (recordedInput && !backgroundMusic && !addEffects) {
    return {asset: speech.asset, assets: [], file: speech.file,
      plan: {musicAssetId: speech.asset.id, effects: [] as {assetId: string; frame: number; durationFrames: number}[]}};
  }
  const score = sound(store, config, speech.scenes, speech.durationFrames, config.fps);
  const music = config.audio.music ? localMedia(store, config, config.audio.music) : score.assets[0];
  const effect = config.audio.effect ? localMedia(store, config, config.audio.effect) : score.assets[1];
  const effectPlacements = addEffects ? score.sound.effects : [];
  const voiceFilter = recordedInput ? config.audioProduction.normalize ? "loudnorm=I=-19:TP=-2:LRA=7" : "anull"
    : "highpass=f=70,loudnorm=I=-19:TP=-2:LRA=7";
  const filter = [
    `[0:a]${voiceFilter},asplit=2[voice][side]`,
    "[1:a]volume=" + (backgroundMusic ? ".20" : "0") + ",afade=t=in:d=0.65,afade=t=out:st=" +
      Math.max(0, speech.seconds - 1.4) + ":d=1.4[bed]",
    recordedInput && !config.audioProduction.duckMusic ? "[bed][side]amix=inputs=2:normalize=0[duck]"
      : "[bed][side]sidechaincompress=threshold=.015:ratio=8:attack=8:release=270[duck]",
    ...effectPlacements.map(({ frame }, index) =>
      "[2:a]adelay=" + Math.round(frame / config.fps * 1000) + ":all=1,volume=.22[fx" + index + "]"),
  ];
  // Split the effects source once per independent placement.
  if (effectPlacements.length > 1) {
    const outputs = effectPlacements.map((_, index) => "[sourcefx" + index + "]").join("");
    filter.splice(3, 0, "[2:a]asplit=" + effectPlacements.length + outputs);
    for (let index = 0; index < effectPlacements.length; index++) {
      filter[index + 4] = filter[index + 4].replace("[2:a]", "[sourcefx" + index + "]");
    }
  }
  const effects = effectPlacements.map((_, index) => "[fx" + index + "]").join("");
  filter.push("[voice][duck]" + effects + "amix=inputs=" + (2 + effectPlacements.length) +
    ":duration=first:normalize=0,loudnorm=I=" + config.audio.lufs +
    ":TP=-1.5:LRA=8,alimiter=limit=.84:level=false[out]");
  const mix = cachedAsset(store, config.id, "music", "ffmpeg-mix",
    [speech.asset.sha256, music.sha256, effect.sha256, filter, speech.seconds], "wav", (output) => {
      ffmpeg(["-i", speech.file, "-stream_loop", "-1", "-i", join(publicDir, music.path), "-i", join(publicDir, effect.path),
        "-filter_complex", filter.join(";"), "-map", "[out]", "-t", String(speech.seconds), "-ac", "2", "-ar", "48000",
        "-c:a", "pcm_s16le", output]);
      return { rights: original("Mix of the assets credited in the package"), charge: zeroCost };
    });
  return { asset: mix.asset, assets: [music, effect], file: mix.file,
    plan: { musicAssetId: music.id, effects: score.sound.effects.map((entry) => ({ ...entry, assetId: effect.id })) } };
}

export function detectAudio(file: string) {
  const result = run("ffmpeg", ["-hide_banner", "-nostdin", "-i", file, "-af",
    "silencedetect=n=-38dB:d=0.45,volumedetect", "-f", "null", "-"], false, process.env, true);
  const peak = /max_volume:\s*(-?[\d.]+) dB/.exec(result);
  const silence = [...result.matchAll(/silence_end:\s*([\d.]+)\s*\| silence_duration:\s*([\d.]+)/g)]
    .map((match) => ({ start: Number(match[1]) - Number(match[2]), end: Number(match[1]) }));
  return { peakDb: peak ? Number(peak[1]) : undefined, silence };
}

export function scenesFrom(board: ShotPlan[], speech: Speech, visuals: Awaited<ReturnType<typeof acquire>>, fps: number): Scene[] {
  return board.map((shot, index) => {
    const timing = speech.scenes[index];
    const visual = visuals.byScene[shot.id];
    const primaryAsset=visuals.assets.find(({id})=>id===visual.ids[0]);
    return {
      ...timing, heading: shot.heading, label: "CHAPTER " + String(index + 1).padStart(2, "0"),
      visual: shot.motif, direction: shot.visualDescription, narration: shot.narration,
      claimIds: shot.claimIds, sourceIds: shot.sourceIds, camera: (():Scene["camera"]=>{
        const camera=primaryAsset?.presentation?.camera;
        if(camera==="static")return undefined;
        if(camera==="zoom-in"||camera==="zoom-out")return "zoom";
        if(camera==="pan-horizontal"||camera==="pan-vertical")return "pan";
        return camera??shot.camera;
      })(), animation: shot.animation,
      concepts: visual.concepts, historicalReconstruction: shot.historicalReconstruction,
      onScreen: shot.onScreen,
      visualAssetIds: visual.ids, visualAssetId: visual.ids[0],
      transition: { type: (primaryAsset?.presentation?.transition??shot.transition)==="slide"?"slide":
        (primaryAsset?.presentation?.transition??shot.transition)==="fade-through-black"||
        (primaryAsset?.presentation?.transition??shot.transition)==="fade"?"fade-through-black":"crossfade",
        frames:(primaryAsset?.presentation?.transition??shot.transition)==="hard-cut"?0:Math.round(fps*.4) },
    };
  });
}
