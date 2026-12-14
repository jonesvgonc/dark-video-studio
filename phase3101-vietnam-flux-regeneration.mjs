import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import os from "node:os";
import { createApplicationServices } from "./src/production/phase2/application.ts";
import { assetLicensingReport, movie, validateQuality } from "./src/production/phase2/finish.ts";
import { publicDir, workspace } from "./src/production/io.ts";

const sourceIds = ["vietnam-war-qwen35-4b", "vietnam-war-gemma4-e4b"];
const derivedId = "vietnam-war-gemma4-e4b-flux2-klein-4b";
const modelId = "diffusion_models:flux-2-klein-4b.safetensors";
const workflowId = "flux2-klein-4b";
const workflowVersion = 2;
const width = 768;
const height = 432;
const steps = 4;
const cfg = 1;
const sampler = "euler";
const scheduler = "simple";
const generatedAtStart = new Date().toISOString();
const operationStart = Date.now();
const app = createApplicationServices();
const hashBuffer = (buffer) => createHash("sha256").update(buffer).digest("hex");
const hashFile = (file) => hashBuffer(readFileSync(file));
const writeJson = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8"); };
const safeName = (value) => value.replace(/[^a-zA-Z0-9-]+/gu, "-").replace(/^-+|-+$/gu, "");
const escapeHtml = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const asRelativeUrl = (fromDir, file) => relative(fromDir, file).split(sep).join("/").split("/").map(encodeURIComponent).join("/");

function probe(file) {
  return JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file], { encoding: "utf8" }));
}

function mediaSummary(file) {
  const info = probe(file);
  return {
    path: resolve(file),
    sizeBytes: Number(info.format?.size ?? statSync(file).size),
    durationSeconds: Number(info.format?.duration),
    streams: (info.streams ?? []).map((stream) => ({
      type: stream.codec_type,
      codec: stream.codec_name,
      width: stream.width,
      height: stream.height,
      frameRate: stream.r_frame_rate,
      pixelFormat: stream.pix_fmt,
      colorRange: stream.color_range,
      durationSeconds: stream.duration ? Number(stream.duration) : undefined,
    })),
  };
}

function sourceProject(id) {
  const phase = join(workspace, "out", id, "phase2");
  const configPath = join(workspace, ".studio", id, "phase2", "project.json");
  const files = {
    config: configPath,
    manifest: join(phase, "manifest.json"),
    storyboard: join(phase, "storyboard.json"),
    prompts: join(phase, "visual-prompts.json"),
    assets: join(phase, "assets.json"),
    narration: join(phase, "narration.json"),
    subtitlesSrt: join(phase, "subtitles.srt"),
    subtitlesVtt: join(phase, "subtitles.vtt"),
    productionReport: join(phase, "youtube", "production-report.json"),
    finalQualityReport: join(phase, "youtube", "final-quality-report.json"),
  };
  for (const path of Object.values(files)) if (!existsSync(path)) throw new Error(`${id} is missing required artifact ${path}`);
  const config = JSON.parse(readFileSync(files.config, "utf8"));
  const manifest = JSON.parse(readFileSync(files.manifest, "utf8"));
  const prompts = JSON.parse(readFileSync(files.prompts, "utf8"));
  const report = JSON.parse(readFileSync(files.productionReport, "utf8"));
  const quality = JSON.parse(readFileSync(files.finalQualityReport, "utf8"));
  if (quality.passed !== true) throw new Error(`${id} does not have a passing final quality report`);
  const finalCandidates = readdirSync(join(phase, "youtube"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^final-.*\.mp4$/iu.test(entry.name))
    .map((entry) => join(phase, "youtube", entry.name));
  const finalFile = finalCandidates.find((candidate) => {
    try { const media = mediaSummary(candidate); return media.streams.some((stream) => stream.type === "video" && stream.codec === "h264") && media.streams.some((stream) => stream.type === "audio" && stream.codec === "aac"); }
    catch { return false; }
  });
  if (!finalFile) throw new Error(`${id} has no valid final H.264/AAC MP4`);
  const selectedImages = manifest.assets.filter((asset) => asset.kind === "image" && asset.provider === "comfyui");
  const scenes = manifest.scenes;
  if (!Array.isArray(scenes) || !scenes.length) throw new Error(`${id} has no production scenes`);
  if (scenes.some((scene) => !scene.visualAssetIds?.length)) throw new Error(`${id} has a scene with no mapped visual asset`);
  for (const image of selectedImages) if (!existsSync(join(publicDir, image.path))) throw new Error(`Missing original generated image ${image.path}`);
  for (const scene of scenes) {
    const prompt = prompts.prompts.find((item) => item.sceneId === scene.id);
    if (!prompt?.positive) throw new Error(`Missing original positive image prompt for scene ${scene.id}`);
  }
  return { id, phase, files, config, manifest, prompts, report, quality, finalFile, finalMedia: mediaSummary(finalFile), selectedImages };
}

const sources = sourceIds.map(sourceProject);
const eligible = sources.filter((source) => source.finalMedia.streams.some((stream) => stream.type === "video" && stream.width === 1920 && stream.height === 1080 && stream.frameRate === "30/1"));
if (!eligible.length) throw new Error("No complete 1920x1080, 30 FPS documentary with a passing final MP4 was found");
eligible.sort((a, b) => Date.parse(b.report.generatedAt) - Date.parse(a.report.generatedAt));
const source = eligible[0];
const originalNarrationFile = resolve(publicDir, source.manifest.assets.find((asset) => asset.kind === "narration").path);
const originalMixAsset = source.manifest.assets.find((asset) => asset.id === source.manifest.production.mixAssetId);
if (!originalMixAsset) throw new Error("Original manifest does not identify the final audio mix asset");
const originalMixFile = resolve(publicDir, originalMixAsset.path);
const originalNarrationHash = hashFile(originalNarrationFile);
const originalMixHash = hashFile(originalMixFile);
const originalFinalHash = hashFile(source.finalFile);
const originalVideoDuration = source.finalMedia.durationSeconds;

const modelDiscovery = await app.visualIntelligence.models("http://127.0.0.1:8188");
const model = modelDiscovery.data?.models?.find((item) => item.id === modelId);
if (modelDiscovery.status !== "completed" || model?.installationStatus !== "installed" || model?.validationStatus !== "validated") {
  throw new Error(`The pinned FLUX.2 Klein 4B model is not validated: ${JSON.stringify(modelDiscovery.blockingIssues ?? [])}`);
}
const workflowRegistry = await app.visualIntelligence.workflows();
const workflow = workflowRegistry.data?.items?.find((item) => item.id === workflowId && item.version === workflowVersion);
if (workflowRegistry.status !== "completed" || workflow?.validationStatus !== "validated") {
  throw new Error(`The pinned FLUX.2 Klein 4B workflow ${workflowId}@${workflowVersion} is not validated: status=${workflowRegistry.status}, validation=${workflow?.validationStatus ?? "missing"}`);
}
if (model.negativePromptBehavior !== "unsupported") throw new Error("The selected model's negative-conditioning behavior differs from the validated workflow assumptions");
if (!model.supportedResolutions.some(([w, h]) => w === width && h === height)) throw new Error("The requested landscape resolution is not supported by the selected model");

const derivedConfigPath = join(workspace, ".studio", derivedId, "phase2", "project.json");
let derivedConfig;
if (existsSync(derivedConfigPath)) {
  derivedConfig = app.project.get(derivedId).data;
  if (!derivedConfig) throw new Error(`Could not resume derived project ${derivedId}`);
} else {
  const seedConfig = structuredClone(source.config);
  seedConfig.id = derivedId;
  seedConfig.providers.comfyui = {
    ...seedConfig.providers.comfyui,
    endpoint: "http://127.0.0.1:8188",
    checkpoint: "flux-2-klein-4b.safetensors",
    workflowTemplate: resolve(workspace, "src/production/phase2/flux2-klein-4b-api.json"),
    generationConcurrency: 1,
  };
  seedConfig.renderAuthorization = "authorized-direct-final";
  const created = app.project.create(seedConfig, workspace);
  if (created.status !== "completed" || !created.data) throw new Error(`Could not create the derived project: ${JSON.stringify(created.blockingIssues ?? [])}`);
  derivedConfig = created.data.config;
}

const derivedPhase = join(workspace, "out", derivedId, "phase2");
const visualRoot = join(derivedPhase, "visual-regeneration");
const checkpointRoot = join(visualRoot, "checkpoints");
const newMediaPath = `generated/${derivedId}/media`;
const newMediaDirectory = join(publicDir, newMediaPath);
const finalDirectory = join(derivedPhase, "youtube");
mkdirSync(checkpointRoot, { recursive: true });
mkdirSync(newMediaDirectory, { recursive: true });
mkdirSync(finalDirectory, { recursive: true });

const copiedSourceFiles = [];
for (const name of ["research.json", "research.before-supplement.json", "script.md", "script.json", "script.txt", "storyboard.json", "narration.json", "subtitles.srt", "subtitles.vtt", "subtitle-quality.json", "visual-prompts.json"]) {
  const from = join(source.phase, name);
  if (!existsSync(from)) continue;
  const to = join(derivedPhase, name);
  if (!existsSync(to)) copyFileSync(from, to);
  copiedSourceFiles.push({ name, source: from, derived: to, sourceSha256: hashFile(from), derivedSha256: hashFile(to), byteIdentical: hashFile(from) === hashFile(to) });
}

const imageRows = [];
const sceneById = new Map(source.manifest.scenes.map((scene) => [scene.id, scene]));
const promptsByScene = new Map(source.prompts.prompts.map((prompt) => [prompt.sceneId, prompt]));
const originalAssetById = new Map(source.manifest.assets.map((asset) => [asset.id, asset]));
const replacements = new Map();
const environmentSamples = [];
const sampleResources = () => {
  let gpu;
  try {
    const raw = execFileSync("nvidia-smi", ["--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"], { encoding: "utf8", timeout: 3000 }).trim().split(",").map((value) => Number(value.trim()));
    if (raw.length === 2 && raw.every(Number.isFinite)) gpu = { usedMiB: raw[0], totalMiB: raw[1] };
  } catch { /* GPU telemetry is optional; the generation calls still report their actual results. */ }
  environmentSamples.push({ at: new Date().toISOString(), ramUsedBytes: os.totalmem() - os.freemem(), ...(gpu ? { gpu } : {}) });
};
const samplingTimer = setInterval(sampleResources, 1500);
sampleResources();

try {
  const orderedScenes = [...source.manifest.scenes].sort((a, b) => a.startFrame - b.startFrame);
  for (let index = 0; index < orderedScenes.length; index += 1) {
    const scene = orderedScenes[index];
    const scenePrompt = promptsByScene.get(scene.id);
    if (!scenePrompt) throw new Error(`No original prompt available for ${scene.id}`);
    const originalAssetId = scene.visualAssetIds?.[0];
    const originalAsset = originalAssetById.get(originalAssetId);
    if (!originalAsset || originalAsset.kind !== "image") throw new Error(`Scene ${scene.id} does not map to exactly one original generated image`);
    const originalImagePath = resolve(publicDir, originalAsset.path);
    const checkpointPath = join(checkpointRoot, `${String(index + 1).padStart(2, "0")}-${safeName(scene.id)}.json`);
    const newSeed = 3101400 + index;
    let checkpoint;
    if (existsSync(checkpointPath)) {
      const previous = JSON.parse(readFileSync(checkpointPath, "utf8"));
      if (existsSync(previous.nativePath) && hashFile(previous.nativePath) === previous.sha256 && previous.validation?.valid) checkpoint = previous;
    }
    if (!checkpoint) {
      const attemptStarted = Date.now();
      const response = await app.visualStudio.standalone.generate({
        prompt: scenePrompt.positive,
        negativePrompt: scenePrompt.negative ?? "",
        modelId,
        workflowId,
        workflowVersion,
        qualityPresetId: "balanced",
        width,
        height,
        seed: newSeed,
        steps,
        cfg,
        sampler,
        scheduler,
        enhancement: "disabled",
        bypassCache: false,
        endpoint: "http://127.0.0.1:8188",
      });
      if (response.status !== "completed" || !response.data?.path) {
        throw new Error(`FLUX.2 generation failed for ${scene.id}: ${JSON.stringify(response.blockingIssues ?? response.warnings ?? [])}`);
      }
      const rawPath = resolve(response.data.path);
      const validation = response.data.metadata?.validation;
      if (!validation?.valid || validation.width !== width || validation.height !== height) {
        throw new Error(`Technical image QC failed for ${scene.id}: ${JSON.stringify(validation ?? null)}`);
      }
      const sha256 = hashFile(rawPath);
      const nativePath = join(newMediaDirectory, `${String(index + 1).padStart(2, "0")}-${safeName(scene.id)}-${sha256.slice(0, 12)}.png`);
      if (!existsSync(nativePath)) copyFileSync(rawPath, nativePath);
      checkpoint = {
        version: 1,
        sceneId: scene.id,
        originalImageId: originalAssetId,
        originalImagePath,
        originalImageSha256: hashFile(originalImagePath),
        originalPrompt: scenePrompt.positive,
        originalSeed: originalAsset.seed ?? null,
        newImageId: sha256,
        nativePath,
        sha256,
        modelId,
        workflow: `${workflowId}@${workflowVersion}`,
        generationSeed: newSeed,
        generationParameters: { width, height, steps, cfg, sampler, scheduler, negativePromptApplied: false, enhancement: "disabled" },
        nativeResolution: `${width}x${height}`,
        generationMs: response.data.metadata?.generationMs ?? Date.now() - attemptStarted,
        totalCallMs: Date.now() - attemptStarted,
        cached: response.data.cached === true,
        validation,
        attempts: 1,
        completedAt: new Date().toISOString(),
      };
      writeJson(checkpointPath, checkpoint);
    }
    const newAsset = {
      ...originalAsset,
      id: checkpoint.newImageId,
      path: `${newMediaPath}/${checkpoint.nativePath.split(sep).at(-1)}`,
      provider: "comfyui",
      sha256: checkpoint.sha256,
      rights: {
        kind: "original",
        owner: "Dark Video Studio project",
        basis: "Conceptual documentary illustration generated locally with Comfy-Org FLUX.2 Klein 4B (Apache-2.0 model license): https://huggingface.co/Comfy-Org/Flux-2-Klein-4B",
      },
    };
    replacements.set(originalAssetId, newAsset);
    imageRows.push({ ...checkpoint, originalImagePath, originalModelId: originalAsset.rights.basis, newAssetPath: resolve(publicDir, newAsset.path), technicalQc: "passed" });
    console.log(JSON.stringify({ stage: "image-generation", index: index + 1, total: orderedScenes.length, sceneId: scene.id, cached: checkpoint.cached, generationMs: checkpoint.generationMs, image: checkpoint.nativePath }));
  }
} finally {
  clearInterval(samplingTimer);
}

if (imageRows.length !== source.manifest.scenes.length) throw new Error("Not every visual slot received a FLUX.2 image");
if (new Set(imageRows.map((row) => row.sha256)).size !== imageRows.length) throw new Error("Duplicate generated image file hashes detected");

const manifest = structuredClone(source.manifest);
manifest.projectId = derivedId;
manifest.assets = manifest.assets.flatMap((asset) => asset.kind === "image"
  ? replacements.has(asset.id) ? [replacements.get(asset.id)] : []
  : [asset]);
for (const scene of manifest.scenes) {
  const oldIds = scene.visualAssetIds ?? (scene.visualAssetId ? [scene.visualAssetId] : []);
  const newIds = oldIds.map((id) => replacements.get(id)?.id ?? id);
  scene.visualAssetIds = newIds;
  scene.visualAssetId = newIds[0];
}
manifest.production.visualAssetPolicy = "GeneratedAssetsOnly";
manifest.production.visualAssetReport = {
  revision: "visual-only-regeneration",
  sourceProjectId: source.id,
  provider: "ComfyUI local",
  modelId,
  workflow: `${workflowId}@${workflowVersion}`,
  generatedImageCount: imageRows.length,
  originalPromptReuse: "exact-positive-text; no LLM enhancement",
  externalInferenceRequests: 0,
};

const revisionFile = join(visualRoot, "visual-timeline-revision.json");
writeJson(revisionFile, {
  version: 1,
  kind: "visual-only-derived-revision",
  sourceProjectId: source.id,
  derivedProjectId: derivedId,
  createdAt: new Date().toISOString(),
  originalManifestSha256: hashFile(source.files.manifest),
  scenes: manifest.scenes.map((scene) => ({
    sceneId: scene.id,
    startFrame: scene.startFrame,
    endFrame: scene.startFrame + scene.durationFrames,
    durationFrames: scene.durationFrames,
    originalAssetId: source.manifest.scenes.find((old) => old.id === scene.id)?.visualAssetId,
    newAssetId: scene.visualAssetId,
    camera: scene.camera,
    transition: scene.transition,
    positivePrompt: promptsByScene.get(scene.id).positive,
  })),
  preserved: { durationFrames: manifest.durationFrames, fps: manifest.fps, narrationId: manifest.narration.assetId, narrationHash: originalNarrationHash, mixAssetId: manifest.production.mixAssetId, mixHash: originalMixHash },
});

for (const asset of manifest.assets.filter((item) => item.kind !== "image")) {
  const oldPath = resolve(publicDir, source.manifest.assets.find((old) => old.id === asset.id).path);
  const extension = extname(oldPath);
  const name = `${safeName(asset.kind)}-${asset.id.slice(0, 12)}${extension}`;
  const newPath = join(newMediaDirectory, name);
  if (!existsSync(newPath)) copyFileSync(oldPath, newPath);
  asset.path = `${newMediaPath}/${name}`;
  if (hashFile(newPath) !== asset.sha256) throw new Error(`Copied audio asset did not preserve content hash for ${asset.id}`);
}

const manifestPath = join(derivedPhase, "manifest.json");
writeJson(manifestPath, manifest);
writeJson(join(derivedPhase, "assets.json"), {
  ...JSON.parse(readFileSync(source.files.assets, "utf8")),
  assets: manifest.assets.map((asset) => ({ id: asset.id, path: asset.path, provider: asset.provider, sha256: asset.sha256, kind: asset.kind })),
  byScene: Object.fromEntries(manifest.scenes.map((scene) => [scene.id, { ids: scene.visualAssetIds ?? [], concepts: true }])),
  generatedImages: imageRows.length,
  reusedAssets: manifest.assets.length - imageRows.length,
  sourceProjectId: source.id,
  visualRevision: "FLUX.2 Klein 4B",
});
writeJson(join(derivedPhase, "visual-timeline.json"), {
  projectId: derivedId,
  sourceProjectId: source.id,
  sourcePolicy: "GeneratedAssetsOnly",
  ordering: "Storyboard",
  scenes: manifest.scenes.map((scene) => ({ sceneId: scene.id, startFrame: scene.startFrame, endFrame: scene.startFrame + scene.durationFrames, durationFrames: scene.durationFrames, assets: scene.visualAssetIds ?? [] })),
  unusedAssets: [],
  warnings: [],
});

const originalPublication = join(source.phase, "youtube", "publication-package");
for (const item of ["metadata.json", "description.txt", "sources.md", "thumbnails.json", "thumbnail.png", "thumbnail-alt.png", "thumbnail-3.png"]) {
  const from = join(source.phase, "youtube", item);
  if (existsSync(from) && !existsSync(join(finalDirectory, item))) copyFileSync(from, join(finalDirectory, item));
}
const originalSourcesText = readFileSync(join(finalDirectory, "sources.md"), "utf8");
const sourceReferencesSection = originalSourcesText.split("## Media rights")[0] ?? originalSourcesText;
writeFileSync(join(finalDirectory, "sources.md"), `${sourceReferencesSection.trimEnd()}\n\n## Media rights\n${manifest.assets.map((asset) =>
  `- ${asset.kind} · ${asset.rights.owner} · ${asset.rights.basis}`).join("\n")}\n`, "utf8");
writeJson(join(finalDirectory, "asset-licensing-report.json"), assetLicensingReport(derivedId, manifest.assets, modelId));
writeJson(join(finalDirectory, "cost-report.json"), {
  currencyUnit: "micro",
  projectId: derivedId,
  sourceProjectId: source.id,
  charges: [
    { provider: "comfyui-local", currency: "USD", operations: imageRows.filter((row) => !row.cached).length, totalMicros: 0, estimatedMicros: 0, externalCostUsd: 0 },
    { provider: "remotion-local-render", currency: "USD", operations: 1, totalMicros: 0, estimatedMicros: 0, externalCostUsd: 0 },
    { provider: "ffmpeg-local-format-conversion", currency: "USD", operations: 1, totalMicros: 0, estimatedMicros: 0, externalCostUsd: 0 },
  ],
  usage: { llmRequests: 0, llmTokens: 0, ttsRequests: 0, externalInferenceRequests: 0 },
  note: "Local compute electricity is not metered here; no paid inference or external API requests were made.",
});
for (const item of ["thumbnail.png", "thumbnail-alt.png", "thumbnail-3.png"]) {
  const from = join(originalPublication, item);
  const target = join(finalDirectory, `original-${item}`);
  if (existsSync(from) && !existsSync(target)) copyFileSync(from, target);
}

const digest = hashBuffer(JSON.stringify({ manifest, modelId, workflowId, workflowVersion, render: "direct-final-v1" }));
const renderStarted = Date.now();
const renderTimer = setInterval(sampleResources, 1500);
sampleResources();
let renderResult;
try {
  renderResult = await movie(derivedConfig, manifest, "youtube", finalDirectory, false, {
    signal: new AbortController().signal,
    report: (message, details) => console.log(JSON.stringify({ stage: "render", at: new Date().toISOString(), message, details })),
  }, digest);
} finally {
  clearInterval(renderTimer);
}
const renderingTimeMs = Date.now() - renderStarted;
const remotionSourceFile = renderResult.file.replace(/\.mp4$/iu, "-remotion-source.mp4");
if (!existsSync(remotionSourceFile)) copyFileSync(renderResult.file, remotionSourceFile);
const compatibilityStarted = Date.now();
const compatibilityTemp = renderResult.file.replace(/\.mp4$/iu, ".yuv420p.tmp.mp4");
execFileSync("ffmpeg", ["-hide_banner", "-nostats", "-loglevel", "warning", "-i", remotionSourceFile,
  "-map", "0:v:0", "-map", "0:a:0", "-vf", "scale=in_range=full:out_range=tv:out_color_matrix=bt709:flags=lanczos",
  "-c:v", "libx264", "-preset", "medium", "-crf", String(derivedConfig.quality.crf), "-pix_fmt", "yuv420p",
  "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
  "-c:a", "copy", "-movflags", "+faststart", "-y", compatibilityTemp], { stdio: "inherit" });
const compatibleProbe = probe(compatibilityTemp);
const compatibleVideo = compatibleProbe.streams.find((stream) => stream.codec_type === "video");
const compatibleAudio = compatibleProbe.streams.find((stream) => stream.codec_type === "audio");
if (compatibleVideo?.codec_name !== "h264" || compatibleVideo.pix_fmt !== "yuv420p" || compatibleVideo.width !== 1920 ||
  compatibleVideo.height !== 1080 || compatibleVideo.r_frame_rate !== "30/1" || compatibleAudio?.codec_name !== "aac") {
  throw new Error("The final MP4 did not meet the requested H.264/AAC/yuv420p/1920x1080/30 FPS configuration");
}
renameSync(compatibilityTemp, renderResult.file);
const formatCompatibilityProcessingMs = Date.now() - compatibilityStarted;
const finalMedia = mediaSummary(renderResult.file);
const speech = JSON.parse(readFileSync(source.files.narration, "utf8"));
const mixPath = resolve(publicDir, manifest.assets.find((asset) => asset.id === manifest.production.mixAssetId).path);
const finalQuality = validateQuality(derivedConfig, manifest, "youtube", renderResult.file, speech, [], mixPath, 1);
if (!finalQuality.passed) throw new Error(`Final technical quality control failed: ${JSON.stringify(finalQuality.findings)}`);
writeJson(join(finalDirectory, "final-quality-report.json"), finalQuality);

if (hashFile(originalNarrationFile) !== originalNarrationHash || hashFile(originalMixFile) !== originalMixHash || hashFile(source.finalFile) !== originalFinalHash) {
  throw new Error("An original narration, mix or final video changed during the visual regeneration operation");
}
if (Math.abs(finalMedia.durationSeconds - originalVideoDuration) > 1 / source.manifest.fps + .01) {
  throw new Error(`New MP4 duration differs from original by more than one frame: ${finalMedia.durationSeconds} vs ${originalVideoDuration}`);
}

const galleryPath = join(visualRoot, "before-after-gallery.html");
const galleryDirectory = dirname(galleryPath);
const imageCards = imageRows.map((row, index) => {
  const scene = sceneById.get(row.sceneId);
  const original = source.manifest.assets.find((asset) => asset.id === scene.visualAssetId);
  const originalPath = resolve(publicDir, original.path);
  const prompt = row.originalPrompt;
  const seconds = (scene.durationFrames / source.manifest.fps).toFixed(2);
  return `<article class="scene"><header><h2>Scene ${String(index + 1).padStart(2, "0")} · ${escapeHtml(scene.id)}</h2><span>${seconds}s</span></header><div class="pair"><section><h3>Original · ${escapeHtml(source.id)}</h3><img src="${escapeHtml(asRelativeUrl(galleryDirectory, originalPath))}" loading="lazy" alt="Original ${escapeHtml(scene.id)}"></section><section><h3>FLUX.2 Klein 4B · ${escapeHtml(row.generationMs)} ms · QC ${escapeHtml(row.technicalQc)}</h3><img src="${escapeHtml(asRelativeUrl(galleryDirectory, row.newAssetPath))}" loading="lazy" alt="FLUX.2 ${escapeHtml(scene.id)}"></section></div><details><summary>Prompt original reutilizado (inalterado)</summary><pre>${escapeHtml(prompt)}</pre></details></article>`;
}).join("\n");
const originalFinalRelative = asRelativeUrl(galleryDirectory, source.finalFile);
const newFinalRelative = asRelativeUrl(galleryDirectory, renderResult.file);
writeFileSync(galleryPath, `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vietnam War · comparação FLUX.2 Klein 4B</title><style>:root{color-scheme:dark}body{font:16px/1.5 system-ui,sans-serif;background:#0c1016;color:#e9edf3;margin:0;padding:2rem;max-width:1500px;margin-inline:auto}h1{font-size:2rem}a{color:#93c5fd}.videos,.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}.videos{margin:1.5rem 0}.video{border:1px solid #344050;border-radius:12px;padding:1rem;background:#151b24}.video video{width:100%;height:auto;background:#000}.scene{margin:2rem 0;padding:1.2rem;border:1px solid #344050;border-radius:12px;background:#151b24}.scene header{display:flex;justify-content:space-between;align-items:center}.pair img{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;background:#05070a;border-radius:8px}.pair section{min-width:0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#0c1016;padding:1rem;border-radius:8px;max-height:22rem;overflow:auto}.note{color:#cbd5e1}.badge{display:inline-block;padding:.2rem .6rem;border-radius:1rem;background:#20332b;color:#a7f3d0}@media(max-width:800px){body{padding:1rem}.videos,.pair{grid-template-columns:1fr}}</style><h1>Vietnam War — comparação visual</h1><p class="note">Projeto original: <code>${escapeHtml(source.id)}</code> · revisão derivada: <code>${escapeHtml(derivedId)}</code> · ${imageRows.length} cenas. Prompts positivos copiados exatamente; imagens e MP4 originais preservados.</p><p><span class="badge">Recriações visuais geradas por IA · não são fotografias de arquivo</span></p><div class="videos"><section class="video"><h2>MP4 original</h2><video controls preload="none" src="${escapeHtml(originalFinalRelative)}"></video><p><a href="${escapeHtml(originalFinalRelative)}">Abrir MP4 original</a></p></section><section class="video"><h2>MP4 FLUX.2 Klein 4B</h2><video controls preload="none" src="${escapeHtml(newFinalRelative)}"></video><p><a href="${escapeHtml(newFinalRelative)}">Abrir novo MP4</a></p></section></div><p>Origem: ${escapeHtml(source.id)} · modelo original: SD 1.5 (${escapeHtml(source.id.includes("gemma") ? "pinned in project assets" : "see asset licensing report")}) · modelo novo: <code>${escapeHtml(modelId)}</code> · workflow <code>${escapeHtml(workflowId)}@${workflowVersion}</code> · zero chamadas LLM/TTS e zero inferência externa.</p>${imageCards}</html>`, "utf8");

const generationTimes = imageRows.filter((row) => !row.cached).map((row) => row.generationMs).sort((a, b) => a - b);
const median = generationTimes.length ? generationTimes.length % 2 ? generationTimes[(generationTimes.length - 1) / 2] : (generationTimes[generationTimes.length / 2 - 1] + generationTimes[generationTimes.length / 2]) / 2 : 0;
const maxGpu = environmentSamples.reduce((max, sample) => Math.max(max, sample.gpu?.usedMiB ?? 0), 0);
const maxRam = environmentSamples.reduce((max, sample) => Math.max(max, sample.ramUsedBytes), 0);
const generatedFiles = imageRows.map((row) => ({ sceneId: row.sceneId, path: row.newAssetPath, sha256: row.sha256 }));
const report = {
  version: 1,
  operation: "Vietnam War visual-only FLUX.2 Klein 4B regeneration",
  startedAt: generatedAtStart,
  completedAt: new Date().toISOString(),
  selectedOriginalProject: source.id,
  originalSelectionReason: "Most recent production report with a passing technical report and valid 1920x1080/30 fps final MP4 among the two requested project candidates.",
  derivedProjectId: derivedId,
  originalModel: source.selectedImages.map((asset) => ({ assetId: asset.id, modelBasis: asset.rights.basis })),
  newModel: { id: modelId, architecture: model.architecture, license: model.license, workflow: `${workflowId}@${workflowVersion}` },
  counts: { originalGeneratedImages: source.selectedImages.length, visualSlots: manifest.scenes.length, newGeneratedImages: imageRows.filter((row) => !row.cached).length, reusedGeneratedImages: imageRows.filter((row) => row.cached).length, successfulImages: imageRows.length, failedImages: 0, boundedTechnicalRetries: imageRows.reduce((sum, row) => sum + Math.max(0, row.attempts - 1), 0) },
  imageGeneration: { width, height, steps, cfg, sampler, scheduler, sequential: true, averageGenerationMs: generationTimes.length ? generationTimes.reduce((sum, value) => sum + value, 0) / generationTimes.length : 0, medianGenerationMs: median, totalGenerationMs: generationTimes.reduce((sum, value) => sum + value, 0), images: imageRows },
  renderingTimeMs,
  formatCompatibilityProcessingMs,
  totalRenderingTimeMs: renderingTimeMs + formatCompatibilityProcessingMs,
  totalOperationTimeMs: Date.now() - operationStart,
  resources: { sampledPeakVramMiB: maxGpu || null, vramTotalMiB: environmentSamples.find((sample) => sample.gpu)?.gpu.totalMiB ?? null, sampledPeakRamUsedBytes: maxRam, sampleCount: environmentSamples.length, limitation: "GPU/RAM peaks are sampled observations during this operation, not hardware profiler measurements." },
  video: { original: source.finalMedia, regenerated: finalMedia, durationDifferenceSeconds: finalMedia.durationSeconds - originalVideoDuration, originalSha256: originalFinalHash, newSha256: hashFile(renderResult.file), qualityControl: finalQuality },
  reusedArtifacts: ["research", "script.md/json/txt", "narration.wav and narration blocks", "audio mix", "subtitles.srt/vtt", "storyboard", "exact positive prompts", "scene order, frame times and transitions", "video template", "YouTube titles, description, tags and source references", "original thumbnails and original MP4"],
  invalidatedDownstreamArtifacts: ["visual asset references", "visual timeline revision", "composition render output", "final MP4 quality report"],
  byteIdentity: { narration: { sha256: originalNarrationHash, unchanged: hashFile(originalNarrationFile) === originalNarrationHash }, audioMix: { sha256: originalMixHash, unchanged: hashFile(originalMixFile) === originalMixHash }, copiedSourceFiles },
  usage: { llmRequests: 0, llmTokens: 0, ttsRequests: 0, externalInferenceRequests: 0, externalInferenceCostUsd: 0 },
  finalTechnicalQc: { passed: finalQuality.passed, findings: finalQuality.findings },
  generatedFiles,
  paths: { originalFinalMp4: source.finalFile, remotionSourceMp4: remotionSourceFile, newFinalMp4: renderResult.file, newImageCollection: newMediaDirectory, timelineRevision: revisionFile, comparisonGallery: galleryPath, report: join(visualRoot, "regeneration-report.json") },
  warnings: ["Generated historical visuals are illustrative reconstructions and not archival photographs.", "Subjective aesthetic and historical scene fidelity require owner review; only technical QC is automated."],
};
writeJson(join(visualRoot, "regeneration-report.json"), report);
writeJson(join(finalDirectory, "production-report.json"), {
  version: 1,
  projectId: derivedId,
  sourceProjectId: source.id,
  topic: manifest.title,
  generatedAt: new Date().toISOString(),
  productionMode: "visual-only-derived-revision",
  productionState: "Completed",
  originalProjectPreserved: true,
  stages: { research: "reused", script: "reused", narration: "reused", transcription: "reused", subtitles: "reused", storyboard: "reused", visualAssets: "regenerated-local-flux2-klein-4b", timeline: "preserved-with-new-visual-references", finalRender: "completed-and-qc-passed" },
  images: { generatedImages: report.counts.newGeneratedImages, reusedAssets: report.counts.reusedGeneratedImages, totalVisualAssets: imageRows.length },
  narrationDurationSeconds: speech.seconds,
  renderingTimeMs: renderingTimeMs + formatCompatibilityProcessingMs,
  remotionRenderingTimeMs: renderingTimeMs,
  formatCompatibilityProcessingMs,
  api: { llmRequests: 0, ttsRequests: 0, estimatedTokens: 0, actualTokens: 0, externalInferenceRequests: 0 },
  estimatedProductionCost: [{ provider: "comfyui-local", currency: "USD", operations: report.counts.newGeneratedImages, totalMicros: 0, externalInferenceCostUsd: 0 }],
  quality: finalQuality.passed ? "Passed" : "Failed",
  errors: [],
  warnings: report.warnings,
  visualRegenerationReport: report.paths.report,
});

console.log(JSON.stringify({ stage: "completed", projectId: derivedId, selectedOriginalProject: source.id, images: imageRows.length, renderingTimeMs, finalVideo: renderResult.file, gallery: galleryPath, report: report.paths.report, qualityPassed: finalQuality.passed }, null, 2));
