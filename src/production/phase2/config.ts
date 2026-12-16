import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { readJson, root, workspace, writeJson } from "../io.ts";
import { motifs } from "../../model.ts";
import { comfySettings } from "./comfyui.ts";
import { customVoiceBridge, neuralStatus } from "./neural-speech.ts";
import { pexelsSelection } from "./pexels.ts";
import { llmTasks } from "./llm-routing.ts";
import { audioProcessingPresetNames, narrationProcessingOptionsSchema, resolveNarrationProcessingPreset } from "./narration-post-processor.ts";
import { resolveVideoTemplate, resolveVideoTemplateWithOverrides } from "./video-templates.ts";
import { visualAssetPolicies, visualOrderingStrategies } from "./visual-assets.ts";
import { localProductionSchema } from "./media-direction.ts";

export const safeId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const modelId = z.string().trim().min(1).max(180).regex(/^~?[A-Za-z0-9][A-Za-z0-9._:/-]*$/);
export const lang = z.enum(["pt", "en", "es"]);
export const googleTtsPresets = ["historical-documentary", "military-documentary", "mystery", "horror", "technology",
  "science", "curiosities", "storytelling", "news"] as const;
const ttsProvider = z.enum(["espeak", "windows-sapi", "piper", "kokoro", "chatterbox", "elevenlabs", "gemini"]);
const ttsDefault = process.env.TTS_PROVIDER?.trim() ? ttsProvider.parse(process.env.TTS_PROVIDER.trim()) : "espeak";
const googleTtsSettings = z.strictObject({
  model: modelId.optional(), voice: z.string().trim().min(1).max(80).optional(),
  language: z.enum(["pt", "pt-BR", "en", "en-US"]).optional(),
  narrationPreset: z.enum(googleTtsPresets).optional(),
  blockDurationSeconds: z.number().int().min(10).max(600).optional(),
  strategy: z.enum(["scene", "block", "full-script"]).optional(),
  accent: z.string().trim().min(1).max(120).optional(), tone: z.string().trim().min(1).max(120).optional(),
  speakingPace: z.string().trim().min(1).max(80).optional(), emotionalIntensity: z.string().trim().min(1).max(80).optional(),
  instructions: z.string().trim().min(1).max(600).optional(),
  blockGenerations: z.record(safeId, z.number().int().nonnegative()).default({}),
}).prefault({});
const settings = z.strictObject({
  llm: z.enum(["editorial", "ollama", "openai", "gemini", "groq", "openrouter"]).default("editorial"),
  llmRoutingPreset:z.enum(["free-cloud-quality","free-cloud-balanced","free-cloud-high-volume","groq-only","google-free-only","openrouter-free-only","local-only","custom"]).default("custom"),
  ollamaEndpoint: z.url({protocol:/^https?$/u}).refine((value)=>{const endpoint=new URL(value);return !endpoint.username&&!endpoint.password&&!endpoint.search&&!endpoint.hash&&endpoint.pathname==="/";},{message:"Use an Ollama HTTP(S) origin without credentials, path, query or fragment"}).transform((value)=>new URL(value).origin).optional(),
  search: z.enum(["catalog", "searxng", "brave"]).default("catalog"),
  researchSearchFallback: z.enum(["disabled", "searxng", "brave"]).default("searxng"),
  searchUrl: z.url({ protocol: /^https?$/ }).optional(),
  tts: ttsProvider.default(ttsDefault),
  image: z.enum(["illustration", "comfyui"]).default("illustration"),
  comfyui: comfySettings.optional(),
  comfyuiEndpoint: comfySettings.shape.endpoint.optional(),
  comfyuiCheckpoint: z.string().trim().min(1).max(300).optional(),
  stock: z.enum(["local-catalog", "pexels", "pixabay"]).default("local-catalog"),
  transcription: z.enum(["aligned", "faster-whisper"]).default("aligned"),
  voice: z.string().trim().min(1).optional(),
  googleTts: googleTtsSettings,
  chatterbox: z.strictObject({model: z.literal("multilingual-v3").default("multilingual-v3"),
    languageId: z.enum(["pt", "en", "es", "fr"]).optional(),
    exaggeration: z.number().min(0).max(2).default(.5), cfgWeight: z.number().min(0).max(1).default(.5),
    referenceAudioPath: z.string().min(1).optional(), referenceAudioSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  }).prefault({}),
  model: z.string().trim().min(1).optional(),
  googleTaskModels: z.partialRecord(z.enum(llmTasks), modelId).default({}),
  googleTaskThinking: z.partialRecord(z.enum(llmTasks), z.enum(["minimal", "low", "medium", "high"])).default({}),
  llmFallbacks: z.array(z.strictObject({ provider: z.enum(["gemini", "ollama", "groq", "openrouter"]), model: modelId })).max(3).default([]),
  llmTaskRouting: z.partialRecord(z.enum(llmTasks), z.strictObject({
    provider: z.enum(["gemini", "ollama", "groq", "openrouter"]), model: modelId,
  })).default({}),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(256).max(32768).default(8192),
  contextLimitTokens: z.number().int().min(1024).max(1048576).default(100000),
  taskBatchSize: z.number().int().min(1).max(32).default(16),
});

const visualBible = z.strictObject({
  artDirection: z.string().trim().min(1).max(600),
  colorPalette: z.array(z.string().trim().min(1).max(80)).min(2).max(12),
  lightingStyle: z.string().trim().min(1).max(300),
  cameraStyle: z.string().trim().min(1).max(300),
  historicalPeriod: z.string().trim().max(200).default(""),
  environments: z.array(z.string().trim().min(1).max(250)).max(16).default([]),
  recurringCharacters: z.array(z.string().trim().min(1).max(250)).max(12).default([]),
  consistencyRequirements: z.array(z.string().trim().min(1).max(250)).min(1).max(20),
  negativePromptRules: z.array(z.string().trim().min(1).max(250)).min(1).max(20),
}).strict();

const replacement = z.strictObject({
  file: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/),
  kind: z.enum(["image", "footage", "music", "effect"]),
  owner: z.string().trim().min(1), attribution: z.string().trim().min(1),
  licenseUrl: z.url({ protocol: /^https$/ }), commercialUse: z.literal(true), derivativeUse: z.literal(true),
  archival: z.boolean().default(false),
});

const scene = z.strictObject({
  generation: z.number().int().nonnegative().default(0),
  narration: z.array(z.string().trim().min(1).max(240)).min(1).max(12).optional(),
  motif: z.enum(motifs).optional(),
  media: z.array(replacement).min(1).max(8).optional(),
  pexels: z.partialRecord(pexelsSelection.shape.format, pexelsSelection.shape.candidate).optional(),
});
export const configSchema = z.strictObject({
  localProduction:localProductionSchema.optional(),
  id: safeId, topic: z.string().trim().min(3).max(110), language: lang.default("pt"),
  productionProfile: z.strictObject({id:safeId,version:z.number().int().positive(),snapshot:z.record(z.string(),z.unknown())}).optional(),
  projectOverrides: z.record(z.string(),z.unknown()).default({}),
  voiceProfile: z.strictObject({id:safeId,version:z.number().int().positive(),snapshot:z.record(z.string(),z.unknown())}).optional(),
  audioProcessingProfile: z.strictObject({id:safeId,version:z.number().int().positive(),snapshot:z.record(z.string(),z.unknown())}).optional(),
  voiceProfileRef: z.strictObject({id:safeId,version:z.number().int().positive()}).optional(),
  audioProcessingProfileRef: z.strictObject({id:safeId,version:z.number().int().positive()}).optional(),
  visualQualityPresetRef: z.strictObject({id:safeId,version:z.number().int().positive()}).optional(),
  renderAuthorization: z.enum(["approval-required", "authorized-direct-final"]).default("approval-required"),
  scriptApproval: z.strictObject({shorterDurationSeconds:z.number().int().min(15).max(7200),
    scriptDigest:z.string().regex(/^[a-f0-9]{64}$/),approvedAt:z.iso.datetime()}).optional(),
  duration: z.number().int().min(20).max(900).default(60),
  audience: z.string().trim().min(1).max(120).default("general"),
  style: z.enum(["cinematic", "investigative", "neutral"]).default("cinematic"),
  callToAction: z.string().trim().min(1).max(100).optional(),
  scriptTemplate: z.strictObject({templateId: safeId.optional(), version: z.number().int().positive().optional(),
    instructions: z.string().max(8000).default(""), targetDurationSeconds: z.number().int().min(15).max(7200).optional(),
    speakingRateWpm: z.number().int().min(60).max(260).optional(), reviseInput: z.boolean().default(false),
    creatorInformation: z.string().max(4000).default(""),creatorProfileRef:z.strictObject({id:safeId,version:z.number().int().positive()} ).optional(),
    shareCreatorProfileForScript:z.boolean().default(false)}).prefault({}),
  videoTemplate: z.strictObject({templateId: safeId.default("documentary"), version: z.number().int().positive().default(1),
    overrides: z.record(z.string(), z.unknown()).default({})}).prefault({}),
  inputs: z.strictObject({script: z.string().min(1).optional(), scriptOrigin: z.enum(["user-provided", "existing-project"]).optional(), narrationAudio: z.string().min(1).optional(),
    storyboard: z.string().min(1).optional(), visualAssets: z.string().min(1).optional(), visualManifest: z.string().min(1).optional(),
    visualPrompts: z.string().min(1).optional()}).prefault({}),
  visualPromptPolicy: z.enum(["Automatic", "ReviewBeforeGeneration", "Manual", "Hybrid"]).default("Automatic"),
  visualPromptParsing: z.enum(["lines","paragraphs","numbered-blocks"]).default("lines"),
  visualSource: z.strictObject({policy:z.enum(visualAssetPolicies).default("GeneratedAssetsOnly"),
    ordering:z.enum(visualOrderingStrategies).default("Hybrid"),allowReuse:z.boolean().default(true),generateGapAssets:z.boolean().default(false),
    backgroundMode:z.enum(["solid","blurred"]).default("solid"),backgroundColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#080910")}).prefault({}),
  catalog: z.string().min(1).default(join(root, "projects/research-catalog.json")),
  researchReviewPolicy: z.enum(["strict", "balanced", "manual"]).default("balanced"),
  researchAssessment: z.strictObject({preferredFactCount: z.number().int().min(1).max(200).default(12)}).prefault({}),
  providers: settings.prefault({}),
  visualBible: visualBible.optional(),
  fps: z.union([z.literal(30), z.literal(60)]).default(30),
  quality: z.strictObject({ previewScale: z.union([z.literal(.25), z.literal(.5)]).default(.5),
    crf: z.number().int().min(12).max(35).default(17) }).prefault({}),
  narration: z.strictObject({ rate: z.number().finite().min(.75).max(1.35).default(1),
    pauseMs: z.number().int().min(70).max(900).default(160),
    pronunciation: z.record(z.string().min(1), z.string().min(1)).default({}) }).prefault({}),
  narrationProcessing: z.strictObject({preset: z.enum(audioProcessingPresetNames), ...narrationProcessingOptionsSchema.shape})
    .prefault({preset: "documentary", ...resolveNarrationProcessingPreset("documentary")}),
  audio: z.strictObject({ lufs: z.number().min(-23).max(-12).default(-16), music: replacement.optional(),
    effect: replacement.optional() }).prefault({}),
  audioProduction: z.strictObject({
    transcriptionLanguage: z.enum(["auto", "pt", "en", "es"]).default("auto"),
    transcriptionProfile: z.enum(["fast", "balanced", "high-accuracy", "custom"]).default("balanced"),
    transcriptionBeamSize: z.number().int().min(1).max(12).default(5),
    normalize: z.boolean().default(false), noiseReduction: z.boolean().default(false), trimSilence: z.boolean().default(false),
    fadeInSeconds: z.number().min(0).max(8).default(0), fadeOutSeconds: z.number().min(0).max(8).default(0),
    backgroundMusicEnabled: z.boolean().default(false), soundEffectsEnabled: z.boolean().default(false), duckMusic: z.boolean().default(true),
    visualMinSeconds: z.number().min(2).max(30).default(4), visualTargetSeconds: z.number().min(3).max(45).default(8),
    visualMaxSeconds: z.number().min(4).max(60).default(15),
  }).refine((settings) => settings.visualMinSeconds <= settings.visualTargetSeconds &&
    settings.visualTargetSeconds <= settings.visualMaxSeconds, "Visual pacing must satisfy min <= target <= max").prefault({}),
  theme: z.enum(["archive", "midnight"]).default("archive"),
  captions: z.strictObject({ burn: z.boolean().default(true), highlight: z.boolean().default(true),
    fontScale: z.number().min(.7).max(1.3).default(1),
    presetId: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).default("documentary"),
    presetVersion: z.number().int().positive().default(1),
    corrections: z.record(z.string(), z.string().trim().min(1).max(240)).default({}) }).prefault({}),
  cover: z.strictObject({ title: z.string().min(1).max(46).optional(),
    subtitle: z.string().min(1).max(44).optional(), theme: z.enum(["archive", "midnight"]).optional(),
    typography: z.enum(["serif", "sans"]).default("serif"),
    layout: z.enum(["split", "centered"]).default("split") }).prefault({}),
  thumbnail: z.strictObject({text: z.string().trim().min(1).max(42).optional(),
    visualStyle: z.string().trim().min(1).max(300).default("cinematic documentary, high contrast, no text"),
    compositionPreset: z.enum(["editorial-split", "centered-title", "bold-bottom", "minimalist"]).default("editorial-split"),
    compositionTemplateId:safeId.optional(),compositionTemplateVersion:z.number().int().positive().optional(),
    compositionInstructions:z.string().max(1200).default(""),
    instructions: z.string().max(2000).default(""), variations: z.number().int().min(1).max(4).default(2),
    width: z.number().int().min(256).max(3840).default(1280), height: z.number().int().min(144).max(2160).default(720),
    referenceImages: z.array(replacement).max(4).default([])}).prefault({}).superRefine((settings, context) => {
      const ratio = settings.width / settings.height;
      if (Math.abs(ratio - 16 / 9) > .01 && Math.abs(ratio - 9 / 16) > .01) {
        context.addIssue({code: "custom", path: ["width"], message: "Thumbnail output must use a 16:9 or 9:16 aspect ratio"});
      }
      if (settings.referenceImages.some(({kind}) => kind !== "image")) {
        context.addIssue({code: "custom", path: ["referenceImages"], message: "Thumbnail references must be licensed image assets"});
      }
    }),
  youtubeMetadata: z.strictObject({descriptionTemplateId:safeId.optional(),descriptionTemplateVersion:z.number().int().positive().optional(),
    descriptionBlocks: z.array(z.string().trim().min(1).max(3000)).max(12).default([]),
    channelProfile:z.strictObject({id:safeId,version:z.number().int().positive(),snapshot:z.record(z.string(),z.unknown())}).optional(),
    includeChapters: z.boolean().default(true), includeDisclosure: z.boolean().default(false)}).prefault({}),
  scenes: z.record(safeId, scene).default({}),
});

export type Config = z.output<typeof configSchema>;
export type Replacement = z.output<typeof replacement>;
export function projectState(id: string) { return join(workspace, ".studio", safeId.parse(id), "phase2"); }
export function configPath(id: string) { return join(projectState(id), "project.json"); }
export function getConfig(id: string) {
  const config = configSchema.parse(readJson(configPath(id)));
  const environmentProvider = process.env.TTS_PROVIDER?.trim();
  if (environmentProvider) config.providers.tts = ttsProvider.parse(environmentProvider);
  return config;
}

export function createProject(raw: unknown, configDirectory: string) {
  const config = configSchema.parse(raw);
  const explicitVideoTemplate = z.object({videoTemplate: z.object({templateId: z.string().optional()}).optional()}).parse(raw).videoTemplate?.templateId;
  if (!explicitVideoTemplate && process.env.DVS_DEFAULT_VIDEO_TEMPLATE?.trim()) {
    const selected = resolveVideoTemplate(safeId.parse(process.env.DVS_DEFAULT_VIDEO_TEMPLATE.trim()));
    config.videoTemplate = {templateId: selected.id, version: selected.version, overrides: {}};
  } else if (!Object.hasOwn(raw as object,"videoTemplate") ||
    (explicitVideoTemplate && !Object.hasOwn((raw as {videoTemplate?:object}).videoTemplate ?? {},"version"))) {
    const selected=resolveVideoTemplate(config.videoTemplate.templateId);
    config.videoTemplate={templateId:selected.id,version:selected.version,overrides:config.videoTemplate.overrides};
  } else resolveVideoTemplate(config.videoTemplate.templateId, config.videoTemplate.version);
  const selectedVideoTemplate = resolveVideoTemplateWithOverrides(config.videoTemplate.templateId, config.videoTemplate.version, config.videoTemplate.overrides);
  if (z.object({fps:z.number().optional()}).safeParse(raw).success && !Object.hasOwn(raw as object,"fps")) config.fps=selectedVideoTemplate.frameRate;
  if (!Object.hasOwn(raw as object,"audioProduction")) config.audioProduction={...config.audioProduction,
    visualMinSeconds:selectedVideoTemplate.visualPacing.minimumSeconds,visualTargetSeconds:selectedVideoTemplate.visualPacing.averageSeconds,
    visualMaxSeconds:selectedVideoTemplate.visualPacing.maximumSeconds};
  const file = configPath(config.id);
  if (existsSync(file)) throw new Error("Project already exists: " + config.id);
  const explicitVoice = z.object({ providers: z.object({ tts: z.string().optional(), voice: z.string().optional() }).optional() })
    .parse(raw).providers;
  if (!explicitVoice?.tts && !explicitVoice?.voice && !process.env.TTS_PROVIDER?.trim()) {
    if (!customVoiceBridge("piper") && neuralStatus("piper", config).available) config.providers.tts = "piper";
    else if (!customVoiceBridge("kokoro") && neuralStatus("kokoro", config).available) config.providers.tts = "kokoro";
  }
  config.catalog = resolve(configDirectory, config.catalog);
  if(config.localProduction){
    const p=config.localProduction;
    p.clips=p.clips.map(c=>({...c,path:resolve(configDirectory,c.path)}));
    if(p.mode==="presenter"){p.presenter=resolve(configDirectory,p.presenter);if(p.presentedContent)p.presentedContent=resolve(configDirectory,p.presentedContent);if(p.externalAudio)p.externalAudio=resolve(configDirectory,p.externalAudio);if(p.script)p.script=resolve(configDirectory,p.script);if(p.subtitles)p.subtitles=resolve(configDirectory,p.subtitles);}
    else if(p.mode==="mixed-continuous"){p.narration=resolve(configDirectory,p.narration);if(p.subtitles)p.subtitles=resolve(configDirectory,p.subtitles);}
    else if(p.mode==="mixed-segmented"){p.narrations=p.narrations.map(path=>resolve(configDirectory,path));if(p.subtitles)p.subtitles=resolve(configDirectory,p.subtitles);}
  }
  for (const key of ["script", "narrationAudio", "storyboard", "visualAssets", "visualManifest"] as const) {
    const input = config.inputs[key];
    if (input) config.inputs[key] = resolve(configDirectory, input);
  }
  const providedVisualSource = z.object({visualSource:z.object({policy:z.enum(visualAssetPolicies)}).optional(),
    inputs:z.object({visualManifest:z.string().optional(),visualAssets:z.string().optional()}).optional()}).parse(raw);
  if (!providedVisualSource.visualSource?.policy && (providedVisualSource.inputs?.visualManifest || providedVisualSource.inputs?.visualAssets)) {
    config.visualSource.policy="ImportedAssetsOnly";
  }
  if (config.providers.comfyui?.workflowTemplate) config.providers.comfyui.workflowTemplate = resolve(configDirectory, config.providers.comfyui.workflowTemplate);
  const normalize = (media: Replacement) => { media.file = resolve(configDirectory, media.file); };
  for (const override of Object.values(config.scenes)) override.media?.forEach(normalize);
  if (config.audio.music) normalize(config.audio.music);
  if (config.audio.effect) normalize(config.audio.effect);
  writeJson(file, config);
  return { config, file };
}

export function listProjects() {
  const directory = join(workspace, ".studio");
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && safeId.safeParse(entry.name).success && existsSync(configPath(entry.name)))
    .map(({ name }) => getConfig(name))
    .map(({ id, topic, duration, language }) => ({ id, topic, duration, language }));
}
