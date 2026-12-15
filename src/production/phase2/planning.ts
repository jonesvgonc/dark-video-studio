import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Config } from "./config.ts";
import type { ArtifactType } from "./artifacts.ts";
import { affectedArtifactTypes } from "./artifacts.ts";
import { probe, workspace } from "../io.ts";
import { registry, type Context, type Stage } from "./graph.ts";
import { defaultGeminiRoutes } from "./llm-routing.ts";
import { collectVisualPaths, prepareVisualImport, readVisualManifest, summarizeVisualImport, visualImportManifestSchema } from "./visual-assets.ts";

export const outputTargets = ["research", "script", "narration-audio", "transcription", "storyboard", "visual-assets", "subtitles",
  "visual-prompts", "thumbnail", "youtube-titles", "youtube-metadata", "preview-video", "final-video", "production-package"] as const;
export type OutputTarget = (typeof outputTargets)[number];
export const outputTargetSchema = z.enum(outputTargets);
export const productionInputsSchema = z.strictObject({script: z.string().optional(), text: z.string().trim().min(1).max(60_000).optional(), audio: z.string().optional(),
  storyboard: z.string().optional(), assets: z.string().optional(), imageFiles:z.array(z.string()).default([]),
  imageDirectories:z.array(z.string()).default([]),visualManifestPath:z.string().optional(),visualAssetPolicy:z.enum(["ImportedAssetsOnly","HybridAssets","GeneratedAssetsOnly"]).optional(),
  visualPrompts:z.string().optional(),visualPromptPolicy:z.enum(["Automatic","ReviewBeforeGeneration","Manual","Hybrid"]).optional(),
  visualPromptParsing:z.enum(["lines","paragraphs","numbered-blocks"]).optional(),
  visualOrdering:z.enum(["Sequential","Uniform","Semantic","Manual","Storyboard","Hybrid"]).optional(),visualAllowReuse:z.boolean().optional(),
  generateVisualGaps:z.boolean().optional(),recursiveVisuals:z.boolean().default(false)}).prefault({});
export type ProductionInputs = z.input<typeof productionInputsSchema>;
type ResolvedProductionInputs = z.output<typeof productionInputsSchema>;

const targetStage: Record<OutputTarget, Stage> = {
  research: "research-validation", script: "script", "narration-audio": "narration", storyboard: "storyboard", "visual-prompts":"visual-prompts",
  transcription: "transcription",
  "visual-assets": "assets", subtitles: "subtitles", thumbnail: "thumbnail", "youtube-titles": "metadata",
  "youtube-metadata": "metadata", "preview-video": "preview", "final-video": "final", "production-package": "export",
};
const stageArtifact: Partial<Record<Stage, ArtifactType>> = {
  "audio-import": "audio-import", transcription: "transcription", alignment: "audio-alignment",
  research: "research", script: "script", storyboard: "storyboard", "visual-prompts":"visual-prompts", assets: "visual-assets", narration: "narration-audio",
  subtitles: "subtitles", thumbnail: "thumbnail", metadata: "youtube-metadata", preview: "preview-video", quality: "quality-report",
  timeline: "timeline", final: "final-video", export: "production-package",
};
const artifactForInput: Record<"script"|"audio"|"storyboard"|"assets"|"visualPrompts", ArtifactType> = {
  script: "script", audio: "source-audio", storyboard: "storyboard", assets: "visual-assets", visualPrompts:"visual-prompts",
};
const targetProviders: Partial<Record<Stage, (config: Config, inputs: ResolvedProductionInputs) => string[]>> = {
  "audio-import": () => ["FFprobe", "FFmpeg"], transcription: () => ["Faster Whisper"], alignment: () => ["local script/audio alignment"],
  research: (config) => config.providers.search === "catalog" ? ["reviewed research catalog"] : [config.providers.search],
  script: (config, inputs) => inputs.audio ? ["Faster Whisper"] : inputs.script ? [] : [config.providers.llm],
  storyboard: (config, inputs) => inputs.storyboard || (config.visualSource.policy==="ImportedAssetsOnly"&&Boolean(config.inputs.visualManifest||inputs.imageFiles.length||inputs.imageDirectories.length||inputs.visualManifestPath)) ? [] : [config.providers.llm],
  assets: (config, inputs) => config.visualSource.policy==="ImportedAssetsOnly"||
    (config.visualSource.policy==="HybridAssets"&&!((inputs.generateVisualGaps??config.visualSource.generateGapAssets))&&!inputs.generateVisualGaps)
    ? [] : [config.providers.image, config.providers.stock],
  narration: (config, inputs) => inputs.audio ? ["FFprobe", "FFmpeg"] : [config.providers.tts, "FFmpeg"],
  subtitles: (config) => [config.providers.transcription],
  preview: () => ["Remotion", "FFmpeg"], final: () => ["Remotion", "FFmpeg"],
  thumbnail: (config) => ["Remotion", ...(config.visualSource.policy === "ImportedAssetsOnly" && config.inputs.visualManifest
    ? [] : [config.providers.image])], metadata: (config) => [config.providers.llm],
};

export type ProductionPlan = {
  projectId: string;
  topic: string;
  dryRun: true;
  requestedOutputs: OutputTarget[];
  availableInputs: {type: string; path?: string; status: "available" | "missing" | "not-provided"}[];
  requiredStages: Stage[];
  skippedStages: {stage: Stage; reason: string}[];
  missingDependencies: string[];
  requiredProviders: string[];
  estimatedApiUsage: {provider: string; operation: string; requests: number; basis: string}[];
  approvalCheckpoints: string[];
  localProcessing: {targetDurationSeconds: number; fps: number; visualAssetCount: number | null; visualAssetEstimateBasis: string; renderTargets: string[];
    visualSourcePolicy?:string;visualOrdering?:string;visualManifest?:unknown;imageGenerationProvidersRequired?:string[];ttsRequired?:boolean};
};

function validInput(path: string | undefined) { return path ? path.startsWith("inline:") || existsSync(path) : false; }

export function planProduction(config: Config, requested: OutputTarget[], rawInputs: ProductionInputs = {},
  existing: ArtifactType[] = []): ProductionPlan {
  if (!requested.length) throw new Error("Request at least one production output");
  const inputs=productionInputsSchema.parse(rawInputs);
  const targets = [...new Set(requested)];
  const configInputs = {script: inputs.text ? "inline:script" : inputs.script ?? config.inputs.script, audio: inputs.audio ?? config.inputs.narrationAudio,
    storyboard: inputs.storyboard ?? config.inputs.storyboard, assets: inputs.assets ?? config.inputs.visualAssets,
    visualPrompts:inputs.visualPrompts??config.inputs.visualPrompts,visualManifest:inputs.visualManifestPath??config.inputs.visualManifest};
  const allInputs = {script:configInputs.script,audio:configInputs.audio,storyboard:configInputs.storyboard,assets:configInputs.assets,visualPrompts:configInputs.visualPrompts};
  const inputFiles = Object.entries(allInputs) as [keyof typeof artifactForInput, string | undefined][];
  const availableInputs:ProductionPlan["availableInputs"] = inputFiles.map(([key, path]) => ({type: artifactForInput[key], path,
    status: !path ? "not-provided" as const : validInput(path) ? "available" as const : "missing" as const}));
  for(const path of inputs.imageFiles)availableInputs.push({type:"user-image-or-video",path,status:validInput(path)?"available":"missing"});
  for(const path of inputs.imageDirectories)availableInputs.push({type:"visual-directory",path,status:validInput(path)?"available":"missing"});
  if(inputs.visualManifestPath)availableInputs.push({type:"visual-manifest",path:inputs.visualManifestPath,status:validInput(inputs.visualManifestPath)?"available":"missing"});
  const missingDependencies = availableInputs.filter(({status}) => status === "missing").map(({type, path}) => `${type} file not found: ${path}`);
  const invalidated = new Set<ArtifactType>();
  for (const [key, path] of inputFiles) {
    if (!inputs[key] || !path || !validInput(path)) continue;
    const changed = artifactForInput[key];
    invalidated.add(changed);
    for (const downstream of affectedArtifactTypes(changed)) invalidated.add(downstream);
  }
  if(inputs.imageFiles.length||inputs.imageDirectories.length||inputs.visualManifestPath||inputs.assets||config.inputs.visualManifest){
    invalidated.add("visual-assets");
    for(const downstream of affectedArtifactTypes("visual-assets"))invalidated.add(downstream);
  }
  const available = new Set<ArtifactType>([...existing].filter((type) => !invalidated.has(type)));
  const selectedPolicy=inputs.visualAssetPolicy??((inputs.imageFiles.length||inputs.imageDirectories.length||configInputs.visualManifest||allInputs.assets)?"ImportedAssetsOnly":config.visualSource.policy);
  let visualManifestSummary:ReturnType<typeof summarizeVisualImport>|undefined;
  if(inputs.imageFiles.length||inputs.imageDirectories.length||inputs.visualManifestPath){
    try {
      const manifest=inputs.visualManifestPath?readVisualManifest(inputs.visualManifestPath):undefined;
      visualManifestSummary=summarizeVisualImport(prepareVisualImport({files:inputs.imageFiles,directories:inputs.imageDirectories,manifest,
        baseDirectory:inputs.visualManifestPath?undefined:process.cwd(),sourcePolicy:selectedPolicy,ordering:inputs.visualOrdering??config.visualSource.ordering,
        allowReuse:inputs.visualAllowReuse??config.visualSource.allowReuse,generateGapAssets:inputs.generateVisualGaps??config.visualSource.generateGapAssets,recursive:inputs.recursiveVisuals}));
      if(selectedPolicy==="ImportedAssetsOnly"&&visualManifestSummary.invalidFiles.length)missingDependencies.push(`${visualManifestSummary.invalidFiles.length} invalid visual input(s) are not permitted under ImportedAssetsOnly`);
      if(selectedPolicy==="ImportedAssetsOnly"&&visualManifestSummary.validAssets===0)missingDependencies.push("ImportedAssetsOnly requires at least one valid local image or video");
    } catch(error) { missingDependencies.push(`Visual preflight failed: ${error instanceof Error?error.message:String(error)}`); }
  } else if (configInputs.visualManifest && existsSync(configInputs.visualManifest)) {
    try {
      const raw = readVisualManifest(configInputs.visualManifest) as Record<string, unknown>;
      const resolved = Object.fromEntries(Object.entries(raw).filter(([key]) => key !== "baseDirectory"));
      visualManifestSummary = summarizeVisualImport(visualImportManifestSchema.parse(resolved));
    }
    catch (error) { missingDependencies.push(`Saved visual manifest is invalid: ${error instanceof Error?error.message:String(error)}`); }
  }
  const planningConfig = {...config, visualSource:{...config.visualSource,policy:selectedPolicy,
    ...(inputs.visualOrdering?{ordering:inputs.visualOrdering}:{}),...(inputs.visualAllowReuse===undefined?{}:{allowReuse:inputs.visualAllowReuse}),
    ...(inputs.generateVisualGaps===undefined?{}:{generateGapAssets:inputs.generateVisualGaps})},inputs: {script: allInputs.script, narrationAudio: allInputs.audio,
    storyboard: allInputs.storyboard, visualAssets: allInputs.assets,visualManifest:configInputs.visualManifest,
    visualPrompts:configInputs.visualPrompts},visualPromptPolicy:inputs.visualPromptPolicy??config.visualPromptPolicy,
    visualPromptParsing:inputs.visualPromptParsing??config.visualPromptParsing};
  const output = join(workspace, "out", config.id, "phase2");
  const graphContext = {config: planningConfig, output, formatOutput: join(output, "youtube"), format: "youtube"} as Context;
  const requiredStages: Stage[] = [];
  const skippedStages: ProductionPlan["skippedStages"] = [];
  const visiting = new Set<Stage>();
  const visited = new Set<Stage>();
  const visit = (stage: Stage) => {
    if (visited.has(stage)) return;
    if (visiting.has(stage)) throw new Error(`Production graph contains a dependency cycle at ${stage}`);
    visiting.add(stage);
    const output = stageArtifact[stage];
    if (output && available.has(output)) {
      skippedStages.push({stage, reason: `A hash-verified ${output} artifact is available; execution will verify its checkpoint.`});
      visiting.delete(stage);
      visited.add(stage);
      return;
    }
    const definition = registry[stage];
    const dependencies = typeof definition.deps === "function" ? definition.deps(graphContext) : definition.deps ?? [];
    dependencies.forEach(visit);
    visiting.delete(stage);
    visited.add(stage);
    requiredStages.push(stage);
  };
  const localStages:Stage[]=["initialize","local-media","timeline","composition"];
  if(config.localProduction){
    for(const target of targets){
      if(target==="preview-video")localStages.push("preview");
      else if(target==="final-video")localStages.push("quality",...(config.renderAuthorization==="approval-required"?["approval" as const]:[]),"final");
      else throw new Error("Local mixed-media and presenter projects currently support preview-video and final-video targets");
    }
    requiredStages.push(...new Set(localStages));
  }else for (const target of targets) visit(targetStage[target]);
  for (const [key, path] of inputFiles) if (path && !validInput(path)) missingDependencies.push(`${key} input is unavailable`);
  if (!config.topic.trim() && !allInputs.script && !allInputs.audio) missingDependencies.push("A topic, script or narration audio is required");
  const requiredProviders = [...new Set(requiredStages.flatMap((stage) => targetProviders[stage]?.(planningConfig, {...allInputs,...inputs}) ?? []))];
  if(config.localProduction){
    requiredProviders.push("FFmpeg","FFprobe","Remotion");
    if(config.localProduction.mode==="images-to-video")requiredProviders.push(config.providers.llm,config.providers.tts);
  }
  let measuredAudioSeconds: number | undefined;
  if (allInputs.audio && existsSync(allInputs.audio)) {
    try { measuredAudioSeconds = Number(probe(allInputs.audio).format?.duration); } catch { /* the audio-import stage will report FFprobe errors */ }
    if (measuredAudioSeconds === undefined || !Number.isFinite(measuredAudioSeconds) || measuredAudioSeconds <= 0) measuredAudioSeconds = undefined;
  }
  const timelineSeconds = measuredAudioSeconds ?? config.duration;
  const discoveredVisuals=inputs.imageFiles.length||inputs.imageDirectories.length
    ? collectVisualPaths({files:inputs.imageFiles,directories:inputs.imageDirectories,recursive:inputs.recursiveVisuals}).files.length
    : visualManifestSummary?.validAssets;
  const visualAssetCount = discoveredVisuals ?? (allInputs.audio
    ? Math.max(1, Math.ceil(timelineSeconds / config.audioProduction.visualTargetSeconds)) : null);
  const requests = new Map<string, {provider: string; operation: string; requests: number; basis: string}>();
  const addRequest = (provider: string, operation: string, count: number, basis: string) => {
    const key = provider + ":" + operation;
    const previous = requests.get(key);
    requests.set(key, {provider, operation, requests: (previous?.requests ?? 0) + count, basis});
  };
  if(config.localProduction?.mode==="images-to-video"){
    if(["gemini","groq","openrouter"].includes(config.providers.llm))addRequest(config.providers.llm,"image-driven-script",1,"one structured script request before caching");
    if(config.providers.tts==="gemini")addRequest("google-gemini-tts","narration-blocks",Math.max(1,Math.ceil(config.duration/(config.providers.googleTts.blockDurationSeconds??120))),"estimate based on configured duration");
  }
  if (requiredStages.includes("script") && !allInputs.script && !allInputs.audio && config.providers.llm === "gemini") {
    addRequest("google-gemini", "script-generation", 1, "one structured script request; research facts remain source-validated");
  }
  const needsSemanticPlanning=selectedPolicy!=="ImportedAssetsOnly";
  if (requiredStages.includes("storyboard") && !allInputs.storyboard && config.providers.llm === "gemini" && needsSemanticPlanning) {
    const storyboardModel = config.providers.googleTaskModels.storyboardGeneration ?? defaultGeminiRoutes.storyboardGeneration;
    const promptModel = config.providers.googleTaskModels.imagePromptGeneration ?? defaultGeminiRoutes.imagePromptGeneration;
    const estimatedScenes = visualAssetCount ?? Math.max(1, Math.ceil(config.duration / config.audioProduction.visualTargetSeconds));
    const batches = Math.ceil(estimatedScenes / config.providers.taskBatchSize);
    const requests = batches * (promptModel === storyboardModel ? 1 : 2);
    addRequest("google-gemini", "storyboard-and-image-prompts", requests,
      `${batches} batched request(s) estimated from ${estimatedScenes} visual scenes at ${config.providers.taskBatchSize} scenes per request; semantic boundaries may change the count`);
  }
  if (requiredStages.includes("narration") && !allInputs.audio && config.providers.tts === "gemini") {
    const blockSeconds = config.providers.googleTts.blockDurationSeconds ?? 120;
    addRequest("google-gemini-tts", "narration-blocks", Math.ceil(config.duration / blockSeconds),
      `upper-bound estimate based on ${blockSeconds}-second blocks; free-tier quota is not reserved in a dry run`);
  }
  if (requiredStages.includes("metadata") && config.providers.llm === "gemini") {
    addRequest("google-gemini", "youtube-metadata", 1, "one metadata request if not served from the response cache");
  }
  const approvalCheckpoints = [
    ...((targets.includes("final-video") || targets.includes("production-package")) && config.renderAuthorization !== "authorized-direct-final"
      ? ["Human approval before final rendering"] : []),
    ...(targets.includes("production-package") ? ["Independent human approval before publication package export"] : []),
  ];
  const visualProvidersRequired=requiredProviders.filter((provider)=>provider===config.providers.image||provider===config.providers.stock);
  const resolvedProviders=selectedPolicy==="ImportedAssetsOnly"?requiredProviders.filter((provider)=>provider!==config.providers.image&&provider!==config.providers.stock):requiredProviders;
  return {projectId: config.id, topic: config.topic, dryRun: true, requestedOutputs: targets, availableInputs,
    requiredStages: [...new Set(requiredStages)], skippedStages, missingDependencies,
    requiredProviders:resolvedProviders,
    estimatedApiUsage: [...requests.values()], approvalCheckpoints,
    localProcessing: {targetDurationSeconds: Math.ceil(timelineSeconds), fps: config.fps, visualAssetCount,
      visualAssetEstimateBasis: visualAssetCount === null ? "unknown until a script or storyboard exists" :
        `measured narration duration ${timelineSeconds.toFixed(1)}s ÷ ${config.audioProduction.visualTargetSeconds}s target pacing; semantic segmentation may adjust this estimate`,
      renderTargets: targets.filter((target) => ["preview-video", "final-video", "production-package"].includes(target)),
      visualSourcePolicy:selectedPolicy,visualOrdering:inputs.visualOrdering??config.visualSource.ordering,visualManifest:visualManifestSummary,
      imageGenerationProvidersRequired:selectedPolicy==="ImportedAssetsOnly"?[]:visualProvidersRequired,
      ttsRequired:requiredStages.includes("narration")&&!allInputs.audio}};
}

export function outputStage(target: OutputTarget) { return targetStage[target]; }
export function artifactStage(type: ArtifactType): Stage | undefined {
  return (Object.entries(stageArtifact).find(([, artifact]) => artifact === type)?.[0]) as Stage | undefined;
}
export function inputStage(key: "script"|"audio"|"storyboard"|"assets") {
  return {script: "script", audio: "audio-import", storyboard: "storyboard", assets: "assets"}[key] as Stage;
}
