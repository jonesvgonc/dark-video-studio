import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { formats, type Asset, type Format, type Manifest } from "../../model.ts";
import { fingerprint, fileMatches, hashFile, publicDir, root, readJson, sha256, writeJson, produceFile, workspace } from "../io.ts";
import type { Store } from "../store.ts";
import { approval, assetLicensingReport, covers, inspectMp4, movie, packageFiles, protectImportedAudioPeak, validateQuality } from "./finish.ts";
import {metadata} from "./metadata.ts";
import { acquire, generateChatterboxSpeech, generateGeminiSpeech, generateSpeech, importAudioSpeech, importVisualMedia, licensedInputs, localMedia, mixAudio, scenesFrom, subtitles,
  detectAudio, prepareImportedAudio,
  transcribeAudio } from "./media.ts";
import { alignScriptToAudio, segmentNarration, segmentNarrationByCount, timedWords, type AudioAlignment, type AudioTranscription } from "./audio-video.ts";
import { draftFromUserText, draftScript, investigate, makeStoryboard, generateStoryboard, validateResearch,
  type Draft, type Research, type ShotPlan } from "./research.ts";
import { safeId, type Config } from "./config.ts";
import { discoverResearchCatalogTopics, researchCatalogFingerprint } from "./research-catalogs.ts";
import { comfyPresets, comfyWorkflowRevision } from "./comfyui.ts";
import { narrationVoice, speechModelInputs } from "./neural-speech.ts";
import { resolveRuntimePaths } from "./runtime-paths.ts";
import { createConfiguredLlm } from "./gemini-llm.ts";
import { unloadOllamaModel } from "./adapters.ts";
import { generateYouTubeMetadataCopy } from "./llm-content.ts";
import { AwaitingApproval, type Journal, type Registry } from "./runner.ts";
import { buildProductionReport } from "./production-report.ts";
import { effectiveResearchRequirements, exportScriptContent, generateTemplateScript, resolveTemplate, type ScriptTemplate } from "./script-templates.ts";
import { resolveVideoTemplateWithOverrides } from "./video-templates.ts";
import { mapImportedVisuals, visualImportManifestSchema, type VisualImportManifest } from "./visual-assets.ts";
import { fromStoryboard, importVisualPrompts, loadVisualPrompts, resolveVisualPrompt, saveVisualPrompts,
  previewVisualPromptImport, visualPromptPath, visualPromptCollectionSchema, type VisualPromptCollection } from "./visual-prompts.ts";
import { assessTranscription } from "./subtitle-quality.ts";
import { applyTimelineEdits, readTimelineEdits, timelineEditPath } from "./timeline-edits.ts";
import { buildLocalManifest, buildImageDrivenManifest, localProductionFingerprint } from "./local-media-production.ts";
import { validateLocalMedia } from "./local-media-quality.ts";

type Value<T> = { value: T; files?: string[] };
type Exports = ReturnType<ReturnType<typeof packageFiles>["export"]>;
export function generatedScriptLengthBlocker(draft:Pick<Draft,"origin"|"durationAssessment">){
  if(draft.origin!=="generated"||!draft.durationAssessment.recommendShorterVideo)return undefined;
  return `Generated script estimates ${draft.durationAssessment.estimatedSeconds}s for a ${draft.durationAssessment.targetSeconds}s target. Add meaningful topic context or choose a shorter duration; narration and visual production were not started.`;
}
export function scriptProvenanceNote(origin:Draft["origin"]){
  if(origin==="user-provided")return "User-provided script; not independently fact-checked by this production.";
  if(origin==="existing-project")return "Script restored from an existing project artifact; the saved storyboard, fact IDs and research references are retained.";
  if(origin==="transcribed-audio")return "Script transcribed from user-provided narration audio; not independently fact-checked by this production.";
  return undefined;
}
type Output = {
  "local-media": Value<Manifest>;
  initialize: Value<string>;
  "audio-import": Value<ReturnType<typeof prepareImportedAudio>>;
  transcription: Value<AudioTranscription>;
  alignment: Value<AudioAlignment>;
  research: Value<Research>;
  "research-validation": Value<Research>;
  script: Value<Draft>;
  storyboard: Value<ShotPlan[]>;
  "visual-prompts": Value<VisualPromptCollection>;
  assets: Value<Awaited<ReturnType<typeof acquire>>>;
  narration: Value<ReturnType<typeof generateSpeech>>;
  subtitles: Value<ReturnType<typeof subtitles>>;
  "audio-mix": Value<ReturnType<typeof mixAudio>>;
  timeline: Value<Manifest>;
  composition: Value<Manifest>;
  preview: Value<Awaited<ReturnType<typeof movie>>>;
  quality: Value<ReturnType<typeof validateQuality>>;
  approval: Value<string>;
  final: Value<Awaited<ReturnType<typeof movie>>>;
  thumbnail: Value<string[]>;
  metadata: Value<ReturnType<typeof metadata>>;
  export: Value<Exports>;
};

export type Stage = keyof Output;
export type Context = {
  config: Config; store: Store; format: Format; output: string; formatOutput: string; renderVersion: string;
  journal?: Journal;
};
export function context(config: Config, store: Store, format: Format, journal?: Journal): Context {
  const output = join(workspace, "out", config.id, "phase2");
  const formatOutput = join(output, format);
  const renderVersion = fingerprint([
    "src/Composition.tsx", "src/Root.tsx", "src/model.ts", "src/production/phase2/finish.ts",
      "src/production/phase2/video-templates.ts", "src/video-text-presentation.ts", "src/production/phase2/media-direction.ts", "remotion.config.ts", "package-lock.json",
  ].map((file) => hashFile(join(root, file))));
  return { config, store, format, output, formatOutput, renderVersion, journal };
}

function save<T>(directory: string, name: string, value: T): Value<T> {
  const file = join(directory, name);
  writeJson(file, value);
  return { value, files: [file] };
}
const dir = publicDir;
function conciseThumbnailText(topic: string) {
  const stopWords = new Set(["a", "o", "as", "os", "um", "uma", "de", "do", "da", "dos", "das", "na", "no", "em", "e", "the", "of", "and", "in"]);
  const selected = topic.trim().split(/\s+/u).filter((word) => !stopWords.has(word.toLocaleLowerCase())).slice(0, 4).join(" ");
  return (selected || topic).slice(0, 42);
}
const generations = (config: Config) => Object.entries(config.scenes).filter(([, scene]) => scene.generation)
  .map(([id, scene]) => [id, scene.generation]);
const settings = (key: string) => process.env[key] ?? null;
const detectedLanguage = (transcription: AudioTranscription, fallback: Config["language"]): Config["language"] => {
  const code = (transcription.language ?? fallback).toLocaleLowerCase().split(/[-_]/u)[0];
  return code === "en" || code === "es" ? code : "pt";
};
function selectedScriptTemplate(config: Config, output: string): ScriptTemplate | undefined {
  const id = config.scriptTemplate.templateId ?? (!config.inputs.script ? "custom" : undefined);
  if (!id || config.inputs.narrationAudio) return undefined;
  let version = config.scriptTemplate.version;
  const generated = join(output, "script.json");
  if (!version && existsSync(generated)) {
    const saved = z.object({template: z.object({id: z.string(), version: z.number()}).nullable().optional()}).safeParse(readJson(generated));
    if (saved.success && saved.data.template?.id === id) version = saved.data.template.version;
  }
  return resolveTemplate(id, version);
}
export function scriptNeedsResearch(config: Config, output: string) {
  if (config.inputs.narrationAudio) return false;
  const alreadyReviewed = existsSync(join(output, "research.json"));
  const template = selectedScriptTemplate(config, output);
  if (config.inputs.script && !(template && config.scriptTemplate.reviseInput)) return alreadyReviewed;
  if (!template) return !config.inputs.script;
  const requirements=effectiveResearchRequirements(template);
  if (requirements.mode === "none") return false;
  if (requirements.mode === "required" || requirements.factualClaimsRequireSources) return true;
  const externalSearchEnabled=config.providers.search !== "catalog" || config.providers.researchSearchFallback !== "disabled";
  return alreadyReviewed || externalSearchEnabled || discoverResearchCatalogTopics(config.topic,config.catalog).length>0;
}
const importedStoryboardSchema = z.array(z.object({id: safeId, narration: z.array(z.string().trim().min(1)).min(1),
  heading: z.string().min(1), sourceIds: z.array(safeId).default([]), claimIds: z.array(safeId).default([])}).passthrough()).min(1);
const speechSettings = (config: Config) => config.inputs.narrationAudio ? ["imported-audio", hashFile(config.inputs.narrationAudio),
  config.inputs.script ? hashFile(config.inputs.script) : null, config.language, config.fps,
  config.audioProduction.normalize, config.audioProduction.noiseReduction, config.audioProduction.trimSilence,
  config.audioProduction.fadeInSeconds, config.audioProduction.fadeOutSeconds] : [
  config.providers.tts, config.providers.voice, config.narration, config.fps,
    config.narrationProcessing,
    config.inputs.script ? hashFile(config.inputs.script) : null,
    config.providers.googleTts, config.providers.chatterbox, config.voiceProfile?.snapshot, generations(config), settings("DVS_" + config.providers.tts.toUpperCase() + "_BRIDGE"),
    ...(config.providers.tts === "chatterbox" ? [settings("DVS_CHATTERBOX_PYTHON"),settings("DVS_CHATTERBOX_MODELS"),hashFile(resolveRuntimePaths().chatterboxWorker)] : []),
    ...["TTS_PROVIDER", "GOOGLE_TTS_MODEL", "GOOGLE_TTS_VOICE", "GOOGLE_TTS_LANGUAGE", "GOOGLE_TTS_NARRATION_PRESET",
      "GOOGLE_TTS_BLOCK_DURATION_SECONDS", "GOOGLE_TTS_MAX_RETRIES", "GOOGLE_TTS_NARRATION_STRATEGY", "GOOGLE_TTS_ACCENT",
      "GOOGLE_TTS_TONE", "GOOGLE_TTS_PACE", "GOOGLE_TTS_EMOTIONAL_INTENSITY", "GOOGLE_TTS_INSTRUCTIONS",
      "GOOGLE_AI_ENABLED", "GOOGLE_AI_FREE_TIER_ONLY"].map(settings),
    ...(speechModelInputs(config) ?? []),
  ];

export const registry: Registry<Context, Output> = {
  "local-media":{
    version:1,deps:["initialize"],inputs:({config})=>localProductionFingerprint(config),
    run:async({config,store,output},_get,controls)=>{const value=config.localProduction?.mode==="images-to-video"
      ?await buildImageDrivenManifest(store,config,output,controls):buildLocalManifest(store,config,output);
      const result=save(output,"local-media-manifest.json",value);return {...result,files:[...result.files!,...value.assets.map(a=>join(publicDir,a.path))]};},
  },
  initialize: {
    version: 1,
    inputs: ({ config }) => config.id,
    run: ({ config, output }) => save(output, "project.json", config.id),
  },
  "audio-import": {
    version: 1, deps: ["initialize"], inputs: ({config}) => config.inputs.narrationAudio ? [hashFile(config.inputs.narrationAudio),
      config.audioProduction.normalize, config.audioProduction.noiseReduction, config.audioProduction.trimSilence,
      config.audioProduction.fadeInSeconds, config.audioProduction.fadeOutSeconds] : null,
    run: ({config, store, output}) => {
      const value = prepareImportedAudio(store, config);
      const report = save(output, "audio-import.json", value);
      return {...report, value, files: [...report.files!, value.file]};
    },
  },
  transcription: {
    version: 2, deps: ({config}) => config.inputs.narrationAudio ? ["audio-import"] : [],
    inputs: ({config}) => config.inputs.narrationAudio ? [config.audioProduction.transcriptionLanguage,config.audioProduction.transcriptionProfile,
      config.audioProduction.transcriptionBeamSize,settings("DVS_FASTER_WHISPER_BRIDGE"),settings("DVS_WHISPER_MODEL"),
      settings("DVS_WHISPER_DEVICE"),settings("DVS_WHISPER_COMPUTE_TYPE")] : null,
    run: ({config, output}, get, {report}) => {
      if (!config.inputs.narrationAudio) throw new Error("Audio transcription stage requires imported narration audio");
      const preparation = get("audio-import").value;
      report("Transcribing imported narration", {language: config.audioProduction.transcriptionLanguage, seconds: preparation.seconds});
      const value = transcribeAudio(preparation.file,config.audioProduction.transcriptionLanguage,
        config.audioProduction.transcriptionProfile,config.audioProduction.transcriptionBeamSize);
      if (!value.text.trim() || !value.segments.length) throw new Error("Faster Whisper returned no transcript segments for the imported narration");
      const quality=assessTranscription(value.text,value.words,value.durationMs??preparation.seconds*1000);
      if(quality.status==="invalid")throw new Error(`Faster Whisper transcript failed Unicode/timing quality validation (${quality.issueCodes.join(", ")}); inspect transcription.json and verify the bridge output encoding.`);
      return save(output, "transcription.json", value);
    },
  },
  alignment: {
    version: 1, deps: ({config}) => config.inputs.narrationAudio ? ["transcription"] : [],
    inputs: ({config}) => config.inputs.narrationAudio ? [config.inputs.script ? hashFile(config.inputs.script) : null] : null,
    run: ({config, output}, get) => save(output, "audio-script-alignment.json", alignScriptToAudio(
      config.inputs.script ? readFileSync(config.inputs.script, "utf8") : undefined, get("transcription").value,
      config.inputs.script ? hashFile(config.inputs.script) : undefined)),
  },
  research: {
    version: 4, deps: ["initialize"], attempts: 3,
    inputs: ({ config }) => [config.topic, config.providers.search, config.providers.researchSearchFallback,
      config.researchAssessment, hashFile(config.catalog), researchCatalogFingerprint(), settings("DVS_SEARXNG_URL"),
      ...(config.providers.search !== "catalog" ||
        (config.providers.search === "catalog" && config.providers.researchSearchFallback !== "disabled")
        ? [config.providers.searchUrl, config.language] : [])],
    run: async ({ config, store, output }, _get, { signal }) => {
      const evidence = await investigate(config, signal);
      if (evidence.searchProvider) store.recordUsage(evidence.searchProvider, fingerprint(config.topic), {
        currency: "USD", micros: 0, actualKnown: evidence.searchProvider === "searxng",
      });
      return save(output, "research.json", evidence);
    },
  },
  "research-validation": {
    version: 3, deps: ["research"],
    inputs: ({ config, output }) => {const template=selectedScriptTemplate(config,output);return [config.duration, config.researchReviewPolicy,
      config.researchAssessment,template?effectiveResearchRequirements(template):{mode:"required",factualClaimsRequireSources:true}];},
    run: ({ config, output }, get) => {const template=selectedScriptTemplate(config,output);
      return {value:validateResearch(config,get("research").value,template?effectiveResearchRequirements(template):{mode:"required",factualClaimsRequireSources:true})};},
  },
  script: {
    version: 8, deps: ({config, output}) => {
      if (config.inputs.narrationAudio) return ["transcription", "alignment"];
      const template = selectedScriptTemplate(config, output);
      if (config.inputs.script && !(template && config.scriptTemplate.reviseInput)) {
        return existsSync(join(output, "research.json")) ? ["research-validation"] : [];
      }
      if (template) return scriptNeedsResearch(config, output) ? ["research-validation"] : [];
      return config.inputs.script ? existsSync(join(output, "research.json")) ? ["research-validation"] : [] : ["research-validation"];
    }, attempts: 3,
    validateCheckpoint: (_context, artifact) => {
      const value=artifact.value as Partial<Draft>;
      return Boolean(value.durationAssessment && value.sections?.length);
    },
    inputs: ({ config, output }) => [config.topic, config.language, config.duration, config.audience, config.style, config.callToAction,
      config.scriptTemplate, selectedScriptTemplate(config, output) ? [selectedScriptTemplate(config, output)!.id, selectedScriptTemplate(config, output)!.version] : null,
      config.inputs.script ? hashFile(config.inputs.script) : null,
      config.inputs.narrationAudio ? hashFile(config.inputs.narrationAudio) : null,
      ...(config.inputs.script || config.inputs.narrationAudio ? [] : [config.providers.llm, config.providers.model,
        settings("DVS_OLLAMA_MODEL"), settings("DVS_OLLAMA_URL"), settings("DVS_OPENAI_MODEL"),
      config.providers.googleTaskModels, config.providers.googleTaskThinking, config.providers.llmFallbacks, config.providers.temperature,
      config.providers.maxOutputTokens, config.providers.contextLimitTokens,
        settings("GOOGLE_AI_ENABLED"), settings("GOOGLE_AI_FREE_TIER_ONLY")]),
      ...(config.inputs.narrationAudio ? [config.audioProduction.visualMinSeconds, config.audioProduction.visualTargetSeconds,
        config.audioProduction.visualMaxSeconds] : []),
      ...(config.inputs.script || config.inputs.narrationAudio ? [] : [Object.entries(config.scenes)
        .filter(([, value]) => value.narration).map(([id, value]) => [id, value.narration])])],
    run: async ({ config, store, output }, get, { signal }) => {
      let draft: Draft;
      let templateMetadata: Awaited<ReturnType<typeof generateTemplateScript>>["structured"] | undefined;
      let creatorProfileReference: Awaited<ReturnType<typeof generateTemplateScript>>["creatorProfileReference"];
      if (config.inputs.narrationAudio) {
        const transcription = get("transcription").value;
        if (!transcription.text.trim()) throw new Error("Faster Whisper returned an empty transcript for the supplied narration audio");
        const timed = segmentNarration(transcription, {minSeconds: config.audioProduction.visualMinSeconds,
          targetSeconds: config.audioProduction.visualTargetSeconds, maxSeconds: config.audioProduction.visualMaxSeconds});
        draft = draftFromUserText(config, timed.map((scene, index) => `## Audio scene ${String(index + 1).padStart(3, "0")}\n\n${scene.text}`).join("\n\n"), "transcribed-audio");
        draft.language = detectedLanguage(transcription, config.language);
      } else {
        const template = selectedScriptTemplate(config, output);
        if (config.inputs.script && !(template && config.scriptTemplate.reviseInput)) {
          draft = draftFromUserText(config, readFileSync(config.inputs.script, "utf8"), config.inputs.scriptOrigin ?? "user-provided");
          if (config.inputs.scriptOrigin === "existing-project" && config.inputs.storyboard) {
            const savedBoard = importedStoryboardSchema.parse(readJson(config.inputs.storyboard));
            draft.sections = draft.sections.map((section, index) => {
              const match = savedBoard.find((scene) => scene.heading === section.heading) ?? savedBoard[index];
              return match ? {...section, id: match.id, facts: match.claimIds, sourceIds: match.sourceIds} : section;
            });
          }
        } else if (template) {
          const shouldAttachResearch = scriptNeedsResearch(config,output);
          const generated = await generateTemplateScript(config, template, shouldAttachResearch ? get("research-validation").value : undefined,
            signal, undefined, config.inputs.script ? readFileSync(config.inputs.script, "utf8") : undefined);
          draft = {...generated.draft, usage: generated.draft.usage};
          templateMetadata = generated.structured;
          creatorProfileReference = generated.creatorProfileReference;
          if (config.providers.llm !== "editorial") for (const [operation, usage] of Object.entries(generated.draft.usage as Record<string, unknown> ?? {})) {
            store.recordUsage(config.providers.llm, fingerprint([template.id, template.version, generated.structured, operation, usage]),
              {currency: "USD", micros: 0, actualKnown: config.providers.llm === "ollama"});
          }
        } else if (config.inputs.script) draft = draftFromUserText(config, readFileSync(config.inputs.script, "utf8"), config.inputs.scriptOrigin ?? "user-provided");
        else draft = await draftScript(config, get("research-validation").value, signal);
      }
      // Persist a validated short draft so the user can inspect it. The
      // downstream storyboard gate still requires a duration decision.
      const sections = draft.origin ? draft.sections : draft.sections.map((section) => ({
        ...section, paragraphs: config.scenes[section.id]?.narration ?? section.paragraphs,
      }));
      const value = {...draft, sections};
      if (draft.origin && !config.inputs.narrationAudio && sections.some(({sourceIds}) => sourceIds.length)) {
        const researchFile = join(output, "research.json");
        if (!existsSync(researchFile)) throw new Error("Imported script references source IDs but this project has no reviewed research artifact");
        const known = new Set(z.array(z.string()).parse((readJson(researchFile) as Research).sources.map(({id}) => id)));
        const unknown = sections.flatMap(({sourceIds}) => sourceIds).filter((id) => !known.has(id));
        if (unknown.length) throw new Error("Imported script refers to unreviewed source IDs: " + [...new Set(unknown)].join(", "));
      }
      if (!draft.origin && config.providers.llm !== "editorial") store.recordUsage(config.providers.llm, fingerprint(draft.topic), {
        currency: "USD", micros: 0, actualKnown: config.providers.llm === "ollama",
      });
      const exported = exportScriptContent({...value, sections}, templateMetadata);
      const markdown = join(output, "script.md");
      const textFile = join(output, "script.txt");
      const jsonFile = join(output, "script.json");
      const provenanceNote=scriptProvenanceNote(value.origin);
      const editorial = [exported.markdown.trimEnd(),
        ...(provenanceNote ? ["## Provenance\n\n" + provenanceNote] : []),
        "## Research decisions (not narration)",
        `Requested duration: ${value.durationAssessment.targetSeconds}s; estimated from this draft: ${value.durationAssessment.estimatedSeconds}s.`,
        value.durationAssessment.recommendation ?? "The draft length is within the preliminary target range; measured narration duration remains authoritative.",
        ...(value.research.decisions.length ? ["Conflict decisions:", ...value.research.decisions.map(({key, strategy, rationale, approvedClaimId}) =>
          `- ${key}: ${strategy ?? "review"}${approvedClaimId ? `; approved claim ${approvedClaimId}` : ""}. ${rationale}`)] : []),
      ].join("\n\n") + "\n";
      if (config.inputs.scriptOrigin === "existing-project" && config.inputs.script) {
        produceFile(markdown, (file) => copyFileSync(config.inputs.script!, file));
      } else produceFile(markdown, (file) => writeFileSync(file, editorial));
      writeFileSync(textFile, exported.cleanText.trim() + "\n");
      writeJson(jsonFile, {...exported.json, templateSnapshot: templateMetadata?.template ?? null,
        ...(creatorProfileReference?{creatorProfileReference}:{}),
        digest: exported.digest});
      return { value, files: [markdown, textFile, jsonFile] };
    },
  },
  storyboard: {
    version: 9, deps: ({config}) => (config.inputs.narrationAudio
      ? [...(config.inputs.storyboard ? [] : ["script" as const]), "transcription" as const]
      : config.inputs.storyboard ? [] : ["script"]),
    inputs: ({ config }) => config.inputs.storyboard ? [hashFile(config.inputs.storyboard)] : [config.visualBible, config.providers.llm,config.visualPromptPolicy,config.scriptApproval,
      config.providers.googleTaskModels, config.providers.googleTaskThinking, config.providers.llmFallbacks,
      config.providers.taskBatchSize, config.providers.maxOutputTokens,
      [config.audioProduction.visualMinSeconds, config.audioProduction.visualTargetSeconds, config.audioProduction.visualMaxSeconds], generations(config),
      Object.entries(config.scenes).filter(([, value]) => value.motif || value.media)
        .map(([id, value]) => [id, value.motif, value.media?.map(({ kind }) => kind)])],
    run: async ({ config, output }, get, { signal }) => {
      if(!config.inputs.narrationAudio&&!config.inputs.storyboard){
        const script=get("script").value;
        const blocker=generatedScriptLengthBlocker(script);
        const spoken=script.sections.map((section)=>section.paragraphs.join(" ")).join("\n\n").trim();
        const approval=config.scriptApproval;
        const approved=Boolean(approval&&approval.scriptDigest===fingerprint(spoken)&&
          approval.shorterDurationSeconds===script.durationAssessment.estimatedSeconds);
        if(blocker&&!approved)throw new AwaitingApproval(blocker,{kind:"script-duration",action:"review-script-or-adjust-duration"});
      }
      if (!config.inputs.narrationAudio) {
        const localImported=config.inputs.visualManifest&&config.visualSource.policy==="ImportedAssetsOnly";
        return save(output,"storyboard.json",config.inputs.storyboard
          ? importedStoryboardSchema.parse(readJson(config.inputs.storyboard)) as ShotPlan[]
          : (localImported||config.visualPromptPolicy==="Manual")?makeStoryboard(config,get("script").value):await generateStoryboard(config,get("script").value,signal,undefined,
            resolveVideoTemplateWithOverrides(config.videoTemplate.templateId,config.videoTemplate.version,config.videoTemplate.overrides).storyboardInstructions));
      }
      const transcription = get("transcription").value;
      const importedManifest = config.inputs.visualManifest && config.visualSource.policy === "ImportedAssetsOnly"
        ? visualImportManifestSchema.parse(readJson(config.inputs.visualManifest)) as VisualImportManifest : undefined;
      const manualPromptCount=config.visualPromptPolicy==="Manual"&&config.inputs.visualPrompts
        ? loadVisualPrompts(config.id)?.prompts.length??previewVisualPromptImport(config.inputs.visualPrompts,{projectId:config.id,parsing:config.visualPromptParsing}).promptCount
        : undefined;
      const exactVisualCount=importedManifest&&!config.inputs.storyboard&&!config.visualSource.allowReuse&&["Sequential","Hybrid"].includes(importedManifest.ordering)
        ? importedManifest.assets.length : !config.inputs.storyboard?manualPromptCount:undefined;
      const timed = exactVisualCount
        ? segmentNarrationByCount(transcription, exactVisualCount)
        : segmentNarration(transcription, {minSeconds: config.audioProduction.visualMinSeconds,
          targetSeconds: config.audioProduction.visualTargetSeconds, maxSeconds: config.audioProduction.visualMaxSeconds});
      const sectionText = timed.map(({text}, index) => `## Audio scene ${String(index + 1).padStart(3, "0")}\n\n${text}`).join("\n\n");
      const transcriptDraft = draftFromUserText(config, sectionText, "transcribed-audio");
      transcriptDraft.language = detectedLanguage(transcription, config.language);
      if (config.inputs.storyboard) {
        const supplied = importedStoryboardSchema.parse(readJson(config.inputs.storyboard)) as ShotPlan[];
        const count = supplied.length;
        const rawWords = timedWords(transcription);
        if (count > rawWords.length) throw new Error("Imported storyboard has more scenes than timestamped words; combine scenes or add audio timestamps");
        const hasExplicitTimes = supplied.every((scene) => (scene as ShotPlan).audioStartMs !== undefined && (scene as ShotPlan).audioEndMs !== undefined);
        const boundaries = supplied.map((scene, index) => {
          const explicit = scene as ShotPlan;
          if (hasExplicitTimes) return {startMs: explicit.audioStartMs!, endMs: explicit.audioEndMs!};
          const firstWord = Math.floor(index * rawWords.length / count);
          const nextWord = Math.floor((index + 1) * rawWords.length / count);
          return {startMs: index ? rawWords[firstWord]!.startMs : 0,
            endMs: index === count - 1 ? (transcription.durationMs ?? rawWords.at(-1)!.endMs) : rawWords[nextWord]!.startMs};
        });
        return save(output, "storyboard.json", supplied.map((scene, index) => {
          const spokenContent = rawWords.filter(({startMs}) => startMs >= boundaries[index]!.startMs && startMs < boundaries[index]!.endMs)
            .map(({text}) => text).join(" ").trim();
          if (!spokenContent) throw new Error(`Imported storyboard scene ${scene.id} has no spoken audio in its assigned interval`);
          const claimIds = timed.flatMap((row, i) => row.endMs > boundaries[index]!.startMs && row.startMs < boundaries[index]!.endMs
            ? [`claim-audio-scene-${String(i + 1).padStart(3, "0")}`] : []);
          const sourceRow = scene as ShotPlan;
          const composition = sourceRow.composition ?? (["establishing", "wide", "medium", "close-up", "detail"] as const)[index % 5]!;
          return {...sourceRow, narration: [spokenContent], spokenContent, audioStartMs: boundaries[index]!.startMs,
            audioEndMs: boundaries[index]!.endMs, sourceIds: [], claimIds: claimIds.length ? claimIds : [`claim-audio-scene-001`],
            motif: sourceRow.motif ?? (["earth", "departure", "signal", "evidence", "archive"] as const)[index % 5]!,
            composition, visualDescription: sourceRow.visualDescription ?? `${sourceRow.heading}: visual context for the recorded narration.`,
            imagePrompt: sourceRow.imagePrompt ?? `${sourceRow.heading}, ${spokenContent.slice(0, 300)}, coherent with the project visual bible`,
            keywords: sourceRow.keywords?.length ? sourceRow.keywords : [sourceRow.heading],
            camera: sourceRow.camera ?? (["ken-burns", "pan", "zoom", "parallax"] as const)[index % 4]!,
            animation: sourceRow.animation ?? (index % 3 ? "chapter-title" : "lower-third"),
            transition: sourceRow.transition ?? (["crossfade", "slide", "fade-through-black"] as const)[index % 3]!,
            historicalReconstruction: sourceRow.historicalReconstruction ?? false,
            onScreen: sourceRow.onScreen ?? "", soundEffects: sourceRow.soundEffects ?? [], concepts: sourceRow.concepts ?? true};
        }));
      }
      const visualConfig = {...config, language: transcriptDraft.language};
      const localImported = config.inputs.visualManifest && config.visualSource.policy === "ImportedAssetsOnly";
      const visualBoard = localImported||config.visualPromptPolicy==="Manual" ? makeStoryboard(visualConfig, transcriptDraft) : await generateStoryboard(visualConfig, transcriptDraft, signal, undefined,
        resolveVideoTemplateWithOverrides(config.videoTemplate.templateId, config.videoTemplate.version, config.videoTemplate.overrides).storyboardInstructions);
      if (visualBoard.length !== timed.length) throw new Error("Generated visual storyboard does not match the semantic audio scene count");
      return save(output, "storyboard.json", visualBoard.map((scene, index) => ({...scene, id: timed[index]!.id,
        narration: [timed[index]!.text], spokenContent: timed[index]!.text, audioStartMs: timed[index]!.startMs,
        audioEndMs: timed[index]!.endMs, sourceIds: [], claimIds: [`claim-${scene.id}`]})));
    },
  },
  "visual-prompts": {
    version: 1,
    deps: ({config}) => config.visualPromptPolicy === "Manual" && (config.inputs.visualPrompts || existsSync(visualPromptPath(config.id))) ? [] : ["storyboard"],
    inputs: ({config,output}) => [config.visualPromptPolicy,config.visualPromptParsing,
      config.inputs.visualPrompts && existsSync(config.inputs.visualPrompts) ? hashFile(config.inputs.visualPrompts) : null,
      loadVisualPrompts(config.id)?.prompts.map(({id,version,sceneId,slotId,order,positive,negative,approval})=>
        ({id,version,sceneId,slotId,order,positive,negative,approval})) ?? null,
      config.visualBible,config.visualSource.ordering,config.audioProduction.visualMinSeconds,
      config.audioProduction.visualTargetSeconds,config.audioProduction.visualMaxSeconds,
      existsSync(join(output,"storyboard.json"))?hashFile(join(output,"storyboard.json")):null],
    run: ({config,output},get) => {
      let collection=loadVisualPrompts(config.id);
      if(config.inputs.visualPrompts&&existsSync(config.inputs.visualPrompts)){
        collection=importVisualPrompts(config.inputs.visualPrompts,{projectId:config.id,policy:config.visualPromptPolicy,parsing:config.visualPromptParsing});
      }
      if(config.visualPromptPolicy==="Manual"&&!collection)throw new Error("Manual visual prompt policy requires an imported prompt collection");
      if(config.visualPromptPolicy!=="Manual"){
        const generated=fromStoryboard(config.id,get("storyboard").value,config.visualPromptPolicy);
        collection=collection??generated;
        if(collection&&generated.prompts.length){
          const manualByScene=new Map(collection.prompts.filter((prompt)=>prompt.sceneId).map((prompt)=>[prompt.sceneId!,prompt]));
          const promptRows=generated.prompts.map((prompt,index)=>manualByScene.get(prompt.sceneId??"")??collection!.prompts[index]??prompt);
          collection=saveVisualPrompts({...generated,prompts:promptRows,updatedAt:new Date().toISOString()});
        }
      }
      if(!collection)throw new Error("No visual prompts were produced or imported");
      const file=join(output,"visual-prompts.json");
      const normalized=visualPromptCollectionSchema.parse(collection);
      writeJson(file,normalized);
      return {value:normalized,files:[file]};
    },
  },
  assets: {
    version: 7, deps: ({config}) => config.inputs.visualAssets ? [] : config.inputs.visualManifest&&config.visualSource.policy==="ImportedAssetsOnly"
      ? ["storyboard"] : ["storyboard","visual-prompts"],
    inputs: ({ config, format }) => config.inputs.visualAssets ? [hashFile(config.inputs.visualAssets)] : config.inputs.visualManifest ? [hashFile(config.inputs.visualManifest), config.visualSource,
      config.videoTemplate, format] : [config.providers.image,
      config.providers.stock, generations(config),
      config.providers.image === "comfyui" ? [comfyWorkflowRevision, config.providers.comfyui, settings("DVS_COMFYUI_BRIDGE")] : null,
      settings("DVS_PEXELS_BRIDGE"), settings("DVS_PIXABAY_BRIDGE"),
      config.providers.stock === "pexels" ? [format, Object.entries(config.scenes)
        .filter(([, scene]) => scene.pexels?.[format]).map(([id, scene]) => [id, scene.pexels?.[format]])] : null,
      licensedInputs(Object.values(config.scenes).flatMap((scene) => scene.media ?? []))],
    run: async ({ config, store, output, format }, get, controls) => {
      if(config.providers.image==="comfyui"&&config.providers.llm==="ollama"&&config.providers.model&&config.providers.ollamaEndpoint&&
        config.visualSource.policy!=="ImportedAssetsOnly"&&!config.inputs.visualAssets){
        await unloadOllamaModel(config.providers.model,config.providers.ollamaEndpoint,fetch,controls.signal);
      }
      let value: Awaited<ReturnType<typeof acquire>>;
      if (config.inputs.visualManifest&&config.visualSource.policy!=="GeneratedAssetsOnly") {
        const importedManifest=visualImportManifestSchema.parse(readJson(config.inputs.visualManifest)) as VisualImportManifest;
        if(importedManifest.sourcePolicy!==config.visualSource.policy)throw new Error("Imported visual source policy differs from the project policy; reimport assets to update the policy safely");
        if(importedManifest.invalidFiles.length&&importedManifest.sourcePolicy==="ImportedAssetsOnly")throw new Error("ImportedAssetsOnly contains invalid assets: "+importedManifest.invalidFiles.map(({path,error})=>`${path}: ${error}`).join("; "));
        const board=get("storyboard").value;
        const mapped=board.length?mapImportedVisuals(importedManifest,board,{allowEmpty:importedManifest.sourcePolicy==="HybridAssets"&&importedManifest.generateGapAssets}):{byScene:{},warnings:[],unusedAssets:[],reusedAssetCount:0,sceneCount:0};
        const importedAssets=importedManifest.assets.map((source)=>importVisualMedia(store,config,source,{
          ...(source.fit?{fit:source.fit}:{}),focalX:source.focalX??.5,focalY:source.focalY??.5,
          backgroundMode:source.backgroundMode??config.visualSource.backgroundMode,backgroundColor:source.backgroundColor??config.visualSource.backgroundColor,
          ...(source.camera?{camera:source.camera}:{}),...(source.transition?{transition:source.transition}:{})}));
        const importedIdMap=new Map(importedManifest.assets.map((source,index)=>[source.id,importedAssets[index]!.id]));
        const remapAssignments=(mapping:Record<string,{ids:string[];concepts:boolean}>)=>Object.fromEntries(Object.entries(mapping).map(([sceneId,item])=>
          [sceneId,{...item,ids:item.ids.map((assetId)=>importedIdMap.get(assetId)??assetId)}]));
        const visualReport={...mapped,importedAssetIds:importedAssets.map(({id})=>id),sourcePolicy:importedManifest.sourcePolicy,
          ordering:importedManifest.ordering,invalidFiles:importedManifest.invalidFiles,duplicates:importedManifest.duplicates,
          generatedImages:0,reusedAssets:mapped.reusedAssetCount,importedAssets:importedAssets.length,
          importedAssetSources:importedManifest.assets.map((source,index)=>({assetId:importedAssets[index]!.id,originalPath:source.path,
            importedPath:importedAssets[index]!.path,contentHash:source.sha256,mediaType:source.mediaType,filename:source.filename})),
          coverageLimitations:mapped.warnings,unusedAssets:mapped.unusedAssets};
        let finalByScene=remapAssignments(mapped.byScene as Record<string,{ids:string[];concepts:boolean}>);
        let generatedAssets:Asset[]=[];
        if(importedManifest.sourcePolicy==="HybridAssets"&&importedManifest.generateGapAssets){
          const gaps=board.filter(({id})=>!(mapped.byScene as Record<string,{ids:string[]}>)[id]?.ids.length);
          if(gaps.length){const generated=await acquire(store,config,gaps,controls,format);generatedAssets=generated.assets;
            finalByScene={...finalByScene,...Object.fromEntries(gaps.map(({id})=>[id,generated.byScene[id]]))};}
        }
        if(importedManifest.sourcePolicy==="ImportedAssetsOnly"&&generatedAssets.length)throw new Error("ImportedAssetsOnly quality guard detected generated visual assets");
        value={assets:[...importedAssets,...generatedAssets],byScene:finalByScene as Record<string,{ids:string[];concepts:boolean}>,
          fallbacks:[],stockCandidates:[],generatedImages:generatedAssets.length,reusedAssets:mapped.reusedAssetCount,
          report:{...visualReport,generatedImages:generatedAssets.length,generatedAssetIds:generatedAssets.map(({id})=>id)}
        } as unknown as Awaited<ReturnType<typeof acquire>>;
        writeJson(join(output,"visual-timeline.json"),{projectId:config.id,sourcePolicy:importedManifest.sourcePolicy,ordering:importedManifest.ordering,
          scenes:board.map((scene)=>({sceneId:scene.id,audioStartMs:scene.audioStartMs,audioEndMs:scene.audioEndMs,
            assets:(finalByScene as Record<string,{ids:string[]}>)[scene.id]?.ids??[]})),unusedAssets:mapped.unusedAssets,warnings:mapped.warnings});
      } else if (config.inputs.visualAssets) {
        const rightsSchema = z.discriminatedUnion("kind", [
          z.object({kind: z.literal("original"), owner: z.string().trim().min(1), basis: z.string().trim().min(1)}),
          z.object({kind: z.literal("licensed"), owner: z.string().trim().min(1), basis: z.string().trim().min(1),
            licenseUrl: z.url({protocol: /^https$/}), sourceUrl: z.url({protocol: /^https$/}).optional(),
            creatorUrl: z.url({protocol: /^https$/}).optional(), commercialUse: z.literal(true), derivativeUse: z.literal(true)}),
        ]);
        const imported = z.object({assets: z.array(z.object({id: safeId, kind: z.enum(["image", "footage"]), path: z.string().min(1),
          provider: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/), rights: rightsSchema})),
          byScene: z.record(z.string(), z.object({ids: z.array(z.string()), concepts: z.boolean()}).passthrough()),
          generatedImages: z.number().int().nonnegative(), reusedAssets: z.number().int().nonnegative()}).passthrough()
          .parse(readJson(config.inputs.visualAssets)) as Awaited<ReturnType<typeof acquire>>;
        const assetIds = imported.assets.map(({id}) => id);
        if (new Set(assetIds).size !== assetIds.length) throw new Error("Imported visual asset manifest contains duplicate asset IDs");
        const knownAssetIds = new Set(assetIds);
        const unknownAssetIds = Object.values(imported.byScene).flatMap(({ids}) => ids).filter((id) => !knownAssetIds.has(id));
        if (unknownAssetIds.length) throw new Error("Imported visual asset manifest references unknown asset IDs: " + [...new Set(unknownAssetIds)].join(", "));
        for (const asset of imported.assets) {
          const file = resolve(dir, asset.path);
          const rel = relative(dir, file);
          if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel) || !fileMatches(file, asset.sha256)) {
            throw new Error(`Imported visual asset failed path or SHA-256 validation: ${asset.path}`);
          }
        }
        value = imported;
      } else if(config.visualSource.policy==="ImportedAssetsOnly") {
        throw new Error("ImportedAssetsOnly requires a validated visual asset manifest; ComfyUI and stock providers were not initialized.");
      } else {
        const board=get("storyboard").value;
        const collection=get("visual-prompts").value;
        const pending=collection.prompts.filter((prompt)=>prompt.approval!=="approved"&&prompt.approval!=="locked");
        if(pending.length&&config.visualPromptPolicy!=="Automatic")throw new AwaitingApproval(`${pending.length} visual prompt(s) require approval before image generation`,
          {stage:"visual-prompts",pendingPromptIds:pending.map(({id})=>id),policy:config.visualPromptPolicy});
        const promptsByScene=new Map(collection.prompts.filter(({sceneId})=>sceneId).map((prompt)=>[prompt.sceneId!,prompt]));
        const promptRows=[...collection.prompts].sort((a,b)=>a.order-b.order);
        const promptFor=(sceneId:string,index:number)=>promptsByScene.get(sceneId)??promptRows[index];
        if(config.visualPromptPolicy==="Manual"&&board.some((scene,index)=>!promptFor(scene.id,index)))
          throw new Error("Manual prompt policy requires one supplied prompt for every storyboard scene, unless prompts have explicit scene assignments");
        const promptAssignments=new Map<string,string>();
        const promptedBoard=board.map((scene,index)=>{const prompt=promptFor(scene.id,index);if(!prompt)return scene;
          promptAssignments.set(prompt.id,scene.id);
          const resolved=resolveVisualPrompt(prompt,collection.global);
          return {...scene,imagePrompt:resolved.positive,negativePrompt:resolved.negative};});
        value=await acquire(store,config,promptedBoard,controls,format);
        const assetsByScene=new Map(Object.entries(value.byScene).flatMap(([sceneId,slot])=>slot.ids.map((id)=>[sceneId,id] as const)));
        collection.prompts=collection.prompts.map((prompt)=>{const sceneId=prompt.sceneId??promptAssignments.get(prompt.id);const assetId=sceneId?assetsByScene.get(sceneId):undefined;
          const asset=value.assets.find(({id})=>id===assetId);return asset?{...prompt,...(sceneId?{sceneId}:{}),generation:"completed" as const,
            assets:[...prompt.assets,{path:asset.path,hash:asset.sha256}],selectedAsset:asset.path,updatedAt:new Date().toISOString()}:prompt;});
        collection.updatedAt=new Date().toISOString();saveVisualPrompts(collection);
      }
      const report = save(output, "assets.json", value);
      return { value, files: [...report.files!, ...(config.inputs.visualManifest&&existsSync(join(output,"visual-timeline.json"))?[join(output,"visual-timeline.json")]:[]),
        ...value.assets.map(({ path }) => join(dir, path))] };
    },
  },
  narration: {
    version: 5, deps: ({config}) => (config.inputs.narrationAudio
      ? ["script", "audio-import", "transcription"] as Stage[] : ["script"]),
    inputs: ({ config, output }) => [speechSettings(config), config.inputs.narrationAudio && existsSync(join(output, "storyboard.json"))
      ? hashFile(join(output, "storyboard.json")) : null],
    run: async ({ config, store, output }, get, controls) => {
      const script = get("script").value;
      let board: ShotPlan[];
      if (config.inputs.narrationAudio) {
        try { board = get("storyboard").value; }
        catch (cause) {
          if (!(cause instanceof Error) || cause.message !== "Dependency is unavailable: storyboard") throw cause;
          board = segmentNarration(get("transcription").value, {minSeconds: config.audioProduction.visualMinSeconds,
            targetSeconds: config.audioProduction.visualTargetSeconds, maxSeconds: config.audioProduction.visualMaxSeconds})
            .map(({id, text, startMs, endMs}) => ({id, narration: [text], spokenContent: text,
              audioStartMs: startMs, audioEndMs: endMs} as ShotPlan));
        }
      } else board = makeStoryboard(config, script);
      const value = config.inputs.narrationAudio ? importAudioSpeech(config, board, get("audio-import").value, get("transcription").value, controls)
        : config.providers.tts === "gemini"
          ? await generateGeminiSpeech(store, config, board, controls)
          : config.providers.tts === "chatterbox"
            ? await generateChatterboxSpeech(store, config, board, controls)
          : generateSpeech(store, config, board, controls);
      const report = save(output, "narration.json", value);
      return { value, files: [...report.files!, value.file, ...new Set(value.parts.map(({ file }) => file))] };
    },
  },
  subtitles: {
    version: 3, deps: ({config}) => config.inputs.narrationAudio ? ["narration", "transcription", "alignment"] : ["narration"],
    inputs: ({ config }) => [config.providers.transcription,config.captions,config.audioProduction.transcriptionProfile,
      config.audioProduction.transcriptionBeamSize,settings("DVS_FASTER_WHISPER_BRIDGE"),settings("DVS_WHISPER_MODEL")],
    run: ({ config, output }, get, controls) => {
      const value = subtitles(config,get("narration").value,output,controls,
        config.inputs.narrationAudio ? get("transcription").value : undefined,
        config.inputs.narrationAudio ? get("alignment").value : undefined);
      const qualityFile=join(output,"subtitle-quality.json");writeJson(qualityFile,value.quality);
      return {value,files:[value.srt,value.vtt,qualityFile]};
    },
  },
  "audio-mix": {
    version: 1, deps: ["narration"],
    inputs: ({ config }) => [config.audio.lufs, licensedInputs([config.audio.music, config.audio.effect].filter((x) => x !== undefined))],
    run: ({ config, store }, get) => {
      const value = mixAudio(store, config, get("narration").value);
      return { value, files: [value.file, ...value.assets.map(({ path }) => join(dir, path))] };
    },
  },
  timeline: {
    version: 6, deps: ({config, output}) => config.localProduction?["local-media"]:(["storyboard", "script", "assets", "narration", "subtitles", "audio-mix",
      ...(scriptNeedsResearch(config, output) ? ["research-validation"] : [])] as Stage[]),
    inputs: ({ config }) => [config.theme,config.captions,config.videoTemplate,config.audioProduction.transcriptionProfile,
      config.audioProduction.transcriptionBeamSize,existsSync(timelineEditPath(config.id))?hashFile(timelineEditPath(config.id)):"no-timeline-edits"],
    run: ({ config, output }, get) => {
      if(config.localProduction)return save(output,"manifest.json",applyTimelineEdits(get("local-media").value,readTimelineEdits(config.id)));
      const board = get("storyboard").value;
      const evidence = scriptNeedsResearch(config, output) ? get("research-validation").value : undefined;
      const script = get("script").value;
      const { cues, words } = get("subtitles").value;
      const speech = get("narration").value;
      const mix = get("audio-mix").value;
      const visuals = get("assets").value;
      const videoTemplate = resolveVideoTemplateWithOverrides(config.videoTemplate.templateId, config.videoTemplate.version, config.videoTemplate.overrides);
      const transitionType = ({"hard-cut": "crossfade", crossfade: "crossfade", dissolve: "crossfade", fade: "fade-through-black",
        slide: "slide", "fade-through-black": "fade-through-black"} as const)[videoTemplate.transition.type];
      const transitionFrames = videoTemplate.transition.type === "hard-cut" ? 0 : Math.round(config.fps * videoTemplate.transition.durationMs / 1000);
      const value: Manifest = {
        version: 1, projectId: config.id, title: config.topic,
        language: (speech.providerDetails?.language ?? config.language) === "pt" ? "pt-BR" : speech.providerDetails?.language ?? config.language,
        fps: config.fps, durationFrames: speech.durationFrames, formats,
        sources: evidence?.sources.map(({ accessedOn, ...rest }) => ({ ...rest, reviewedOn: accessedOn })) ?? [],
        claims: evidence ? evidence.narrativeFacts.map(({id, copy, sourceIds}) => ({id, sourceIds,
          summary: copy[config.language], origin: "reviewed-research" as const})) : script.sections.flatMap(({facts, paragraphs, sourceIds}) =>
          facts.map((id) => ({id, sourceIds, summary: paragraphs.join(" "), origin: script.origin === "transcribed-audio"
            ? "transcribed-audio" as const : script.origin === "existing-project" ? "restored-project-script" as const : "user-provided-script" as const}))),
        researchPolicy: selectedScriptTemplate(config, output) ? effectiveResearchRequirements(selectedScriptTemplate(config, output)!) : {
          mode: script.origin === "generated" ? "required" : "none", factualClaimsRequireSources: script.origin === "generated"},
        script: script.sections.flatMap(({ paragraphs }) => paragraphs).join("\n\n"),
        scriptOrigin: script.origin ?? "generated",
        scenes: scenesFrom(board, speech, visuals, config.fps).map((scene) => ({...scene,
          transition: {type: transitionType, frames: Math.min(transitionFrames, scene.durationFrames - 1)}})),
        assets: [...new Map([...visuals.assets, speech.asset, mix.asset, ...mix.assets].map((asset) => [asset.id, asset])).values()],
        narration: { assetId: speech.asset.id, provider: config.inputs.narrationAudio ? "user-audio" : config.providers.tts,
          voice: config.inputs.narrationAudio ? "recorded narration" : narrationVoice(config), cues, ...(speech.providerDetails ? {
            model: speech.providerDetails.model, language: speech.providerDetails.language,
            narrationPreset: speech.providerDetails.preset, strategy: speech.providerDetails.strategy,
            blockDurationSeconds: speech.providerDetails.blockDurationSeconds, blockIds: speech.providerDetails.blockIds,
          } : {}) },
        sound: mix.plan,
        thumbnail: { title: config.topic.slice(0, 46),
          subtitle: ({ pt: "DOCUMENTÁRIO", en: "DOCUMENTARY", es: "DOCUMENTAL" }[script.language]) },
        production: {mixAssetId:mix.asset.id,theme:config.theme,
          captions:{...config.captions,preset:get("subtitles").value.preset},words,timelineActual:true,videoTemplate,
          visualAssetPolicy:config.visualSource.policy,visualOrdering:config.visualSource.ordering,
          visualAssetReport:(visuals as typeof visuals & {report?:unknown}).report??null },
      };
      return save(output, "manifest.json", applyTimelineEdits(value,readTimelineEdits(config.id)));
    },
  },
  composition: {
    version: 1, deps: ["timeline"],
    inputs: ({ renderVersion }) => renderVersion,
    run: ({ output, renderVersion }, get) => {
      const value = get("timeline").value;
      const report = save(output, "composition.json", { renderVersion, layouts: value.formats, fps: value.fps });
      return { value, files: report.files };
    },
  },
  preview: {
    version: 1, deps: ["composition"],
    inputs: ({ format, config }) => [format, config.quality.previewScale],
    run: async ({ config, format, formatOutput }, get, controls) => {
      const value = await movie(config, get("composition").value, format, formatOutput, true, controls);
      return { value, files: [value.file] };
    },
  },
  quality: {
    version: 4, deps: ({config}) => config.localProduction?["composition",...(config.renderAuthorization==="authorized-direct-final"?[]:["preview" as const])]:[...(config.renderAuthorization === "authorized-direct-final" ? [] : ["preview" as const]),
      "composition", "narration", "subtitles", "audio-mix"],
    inputs: ({ format, config }) => [format, config.renderAuthorization],
    run: ({ config, format, formatOutput }, get) => config.localProduction?(()=>{
      const manifest=get("composition").value;
      const file=config.renderAuthorization==="authorized-direct-final"?undefined:get("preview").value.file;
      const result=validateLocalMedia(manifest,file);
      const video=file?inspectMp4(file,manifest,format,config.quality.previewScale):undefined;
      return save(formatOutput,"quality-report.json",{...result,passed:result.passed&&(!video||video.valid),format,video,
        audio:undefined,targetDuration:config.duration,captionCount:manifest.narration.cues.length,narrationDiagnostics:null});
    })():save(formatOutput, "quality-report.json", validateQuality(
      config, get("composition").value, format,
      config.renderAuthorization === "authorized-direct-final" ? undefined : get("preview").value.file,
      get("narration").value, get("subtitles").value.mismatches, get("audio-mix").value.file,
    )),
  },
  approval: {
    version: 1, deps: ["quality", "preview", "composition"], volatile: true,
    inputs: ({ format, config }) => [format, config.quality],
    run: ({ store, format, config, renderVersion }, get) => {
      const quality = get("quality");
      if (!quality.value.passed) throw new Error("Quality checks failed. Read " + quality.files?.[0]);
      const preview = get("preview").value;
      const digest = fingerprint([renderVersion, get("composition").value, preview.hash, quality.value, format, config.quality]);
      return { value: approval(store, "render", format, digest, { preview: preview.file, quality: quality.files?.[0] }) };
    },
  },
  final: {
    version: 3, deps: ({config}) => config.renderAuthorization === "authorized-direct-final"
      ? ["quality", "composition"] : ["approval", "composition"],
    inputs: ({ format, config }) => [format, config.quality.crf, config.renderAuthorization],
    run: async ({ config, format, formatOutput, renderVersion }, get, controls) => {
      const digest = config.renderAuthorization === "authorized-direct-final"
        ? fingerprint([renderVersion, get("composition").value, get("quality").value, format, config.quality])
        : get("approval").value;
      const expectedFile=join(formatOutput,"final-"+digest.slice(0,16)+".mp4");
      const reusable=existsSync(expectedFile)&&inspectMp4(expectedFile,get("composition").value,format,1).valid;
      let value = reusable ? {file:expectedFile,hash:hashFile(expectedFile)}
        : await movie(config, get("composition").value, format, formatOutput, false, controls, digest);
      if (config.localProduction) {
        if(!inspectMp4(value.file,get("composition").value,format,1).valid)throw new Error("Final local media MP4 failed validation");
        const report=join(formatOutput,"final-quality-report.json");
        const quality=validateLocalMedia(get("composition").value,value.file);
        writeJson(report,{...quality,mode:config.localProduction.mode,video:inspectMp4(value.file,get("composition").value,format,1)});
        if(!quality.passed)throw new Error("Local media final quality validation failed: "+report);
        return {value,files:[value.file,report]};
      }
      if (config.renderAuthorization === "authorized-direct-final") {
        const protectsImportedAudio=config.inputs.narrationAudio && get("narration").value.providerDetails?.strategy === "imported-audio";
        const sourcePeakDb=protectsImportedAudio?detectAudio(get("audio-mix").value.file).peakDb:undefined;
        const gain=protectsImportedAudio
          ? reusable ? {reductionDb:(detectAudio(value.file).peakDb??sourcePeakDb??0)-(sourcePeakDb??0),sourcePeakDb}
            : protectImportedAudioPeak(value.file,get("audio-mix").value.file,Math.min(config.narrationProcessing.truePeakDb,-2),get("composition").value,format)
          : {reductionDb: 0, sourcePeakDb};
        if (gain.reductionDb < 0) value = {...value, hash: hashFile(value.file)};
        const quality = validateQuality(config, get("composition").value, format, value.file, get("narration").value,
          get("subtitles").value.mismatches, value.file, 1);
        Object.assign(quality, {audioPeakProtection: {reductionDb: gain.reductionDb, sourcePeakDb: gain.sourcePeakDb,
          applied: gain.reductionDb < 0, method: reusable ? "measured from reusable final; no repeated processing" : "fixed gain reduction; no compression, time stretch or silence removal"}});
        const finalQualityReport=join(formatOutput,"final-quality-report.json");
        writeJson(finalQualityReport, quality);
        if (!quality.passed) throw new Error("Final MP4 failed post-render quality validation; see final-quality-report.json");
        return {value, files: [value.file, finalQualityReport]};
      }
      return { value, files: [value.file] };
    },
  },
  thumbnail: {
    version: 5, deps: ({config}) => config.visualSource.policy === "ImportedAssetsOnly" && config.inputs.visualManifest ? ["assets"] : [],
    inputs: ({ config, format, output }) => [format, config.topic, config.language, config.theme, config.cover,
      config.thumbnail, config.visualBible, config.providers.image, config.providers.comfyui,
      config.visualSource.policy, config.inputs.visualManifest && existsSync(config.inputs.visualManifest) ? hashFile(config.inputs.visualManifest) : null,
      generations(config),
      config.inputs.script && existsSync(config.inputs.script) ? hashFile(config.inputs.script) :
        existsSync(join(output, "script.txt")) ? hashFile(join(output, "script.txt")) : null,
      licensedInputs(config.thumbnail.referenceImages)],
    run: async ({ config, store, format, formatOutput, output }, get, controls) => {
      mkdirSync(formatOutput, {recursive: true});
      const importedScript = config.inputs.script && existsSync(config.inputs.script) ? readFileSync(config.inputs.script, "utf8")
        : existsSync(join(output, "script.txt")) ? readFileSync(join(output, "script.txt"), "utf8") : "";
      const content = (importedScript || config.topic).slice(0, 2400);
      const thumbnailText = config.thumbnail.text ?? config.cover.title ?? conciseThumbnailText(config.topic);
      const baseDraft = draftFromUserText(config, content, "user-provided");
      const seedScene = makeStoryboard(config, baseDraft)[0]!;
      const compositions = ["dramatic close-up with strong negative space", "wide environmental frame with subject to one side",
        "bold layered foreground and atmospheric background", "minimal geometric framing around one clear subject"];
      const thumbnailBoard = Array.from({length: config.thumbnail.variations}, (_, index) => ({...seedScene,
        id: `thumbnail-${index + 1}`, heading: thumbnailText, narration: [content.slice(0, 180)],
        composition: ["close-up", "wide shot", "environmental shot", "detail shot"][index % 4] as ShotPlan["composition"],
        imagePrompt: [config.thumbnail.visualStyle, `Topic: ${config.topic}`,
          compositions[index % compositions.length], config.thumbnail.compositionInstructions, config.thumbnail.instructions,
          `Variation ${index + 1}; distinct crop, subject placement, lighting or camera angle`,
          "No letters, words, typography, logos or watermark in the generated image", seedScene.imagePrompt].filter(Boolean).join(". ")}));
      const thumbnailFormat = config.thumbnail.height > config.thumbnail.width ? "shorts" as const : "youtube" as const;
      const thumbnailConfig = {...config, providers: {...config.providers, stock: "local-catalog" as const,
        ...(config.providers.comfyui ? {comfyui: {...config.providers.comfyui,
          resolution: thumbnailFormat === "shorts" ? "portrait" as const : "landscape" as const}} : {})}};
      const importedOnly = config.visualSource.policy === "ImportedAssetsOnly" && Boolean(config.inputs.visualManifest);
      const visualAssets = importedOnly ? get("assets").value
        : await acquire(store, thumbnailConfig, thumbnailBoard, controls, thumbnailFormat);
      const references: Asset[] = config.thumbnail.referenceImages.map((reference) => ({...localMedia(store, config, reference), provider: "thumbnail-reference"}));
      const generatedByScene = new Map(thumbnailBoard.map((scene, index) => [scene.id, importedOnly
        ? visualAssets.assets.filter(({kind}) => kind === "image" || kind === "footage")[index]
        : visualAssets.assets.find(({id}) => visualAssets.byScene[scene.id]?.ids.includes(id))]));
      const manifest: Manifest = {version: 1, projectId: config.id, title: config.topic,
        language: config.language === "pt" ? "pt-BR" : config.language, fps: config.fps,
        durationFrames: config.fps, formats, sources: [], claims: [], script: "", scriptOrigin: "generated",
        scenes: [], assets: [...visualAssets.assets, ...references], narration: {assetId: "", provider: config.providers.tts, voice: narrationVoice(config), cues: []},
        sound: {musicAssetId: "", effects: []}, thumbnail: {title: thumbnailText,
          subtitle: config.cover.subtitle ?? ({pt: "DOCUMENTÁRIO", en: "DOCUMENTARY", es: "DOCUMENTAL"}[config.language])},
        production: {mixAssetId: "", theme: config.cover.theme ?? config.theme, captions: config.captions, words: [],
          cover: {...config.cover, compositionPreset: config.thumbnail.compositionPreset,
            layout: ["centered-title", "minimalist"].includes(config.thumbnail.compositionPreset) ? "centered" : "split",
            ...(config.thumbnail.compositionPreset === "bold-bottom" ? {typography: "sans" as const} : {})}}};
      const backgrounds = thumbnailBoard.map((scene) => generatedByScene.get(scene.id)).filter((asset): asset is Asset => Boolean(asset));
      if (backgrounds.length !== thumbnailBoard.length) throw new Error("Thumbnail visual generation did not produce every requested variation");
      const value = await covers(manifest, format, formatOutput, controls, {variationAssets: backgrounds,
        variationCount: config.thumbnail.variations, width: config.thumbnail.width, height: config.thumbnail.height});
      const metadataFile = join(formatOutput, "thumbnails.json");
      writeJson(metadataFile, {projectId: config.id, provider: importedOnly ? "user-provided-assets" : config.providers.image,
        model: importedOnly ? null : config.providers.comfyui?.checkpoint,
        visualStyle: config.thumbnail.visualStyle, compositionPreset: config.thumbnail.compositionPreset,
        compositionTemplate:config.thumbnail.compositionTemplateId?{id:config.thumbnail.compositionTemplateId,version:config.thumbnail.compositionTemplateVersion}:undefined,text: thumbnailText,
        variations: backgrounds.map((asset, index) => {
          const scene = thumbnailBoard[index]!;
          const generation = config.scenes[scene.id]?.generation ?? 0;
          const derivedSeed = Number.parseInt(sha256(JSON.stringify([config.id, scene.id, generation])).slice(0, 8), 16);
          const comfy = thumbnailConfig.providers.comfyui;
          const dimensions = comfy?.width && comfy.height ? {width: comfy.width, height: comfy.height}
            : thumbnailFormat === "shorts" ? comfyPresets.portrait : comfyPresets.landscape;
          return {file: value[index], ...(importedOnly ? {sourceAsset: asset} : {seed: comfy?.seed ?? derivedSeed, generation, prompt: scene.imagePrompt}),
            settings: {compositionPreset: config.thumbnail.compositionPreset, ...(importedOnly ? {} : {checkpoint: comfy?.checkpoint, ...dimensions, steps: comfy?.steps, cfg: comfy?.cfg,
              sampler: comfy?.sampler, scheduler: comfy?.scheduler, denoise: comfy?.denoise,
              negativePrompt: comfy?.negativePrompt})},
            asset, licensing: asset.rights};
        })});
      return { value, files: [...value, metadataFile] };
    },
  },
  metadata: {
    version: 8, deps: ({config, output}) => (["script",
      ...(scriptNeedsResearch(config, output) || existsSync(join(output, "research.json")) ? ["research-validation"] : [])] as Stage[]),
    inputs: ({ config, format, output }) => [format, config.youtubeMetadata,
      existsSync(join(output, "manifest.json")) ? hashFile(join(output, "manifest.json")) : null,
      config.providers.llm, config.providers.googleTaskModels,
      config.providers.googleTaskThinking, config.providers.llmFallbacks, config.providers.temperature, config.providers.maxOutputTokens],
    run: async ({ config, format, formatOutput, store }, get, { signal }) => {
      const script = get("script").value;
      const metadataConfig = config.inputs.narrationAudio ? {...config, language: script.language} : config;
      const evidenceBase = scriptNeedsResearch(config, context(config, store, format).output) || existsSync(join(context(config, store, format).output, "research.json"))
        ? get("research-validation").value : undefined;
      const evidence = evidenceBase ? {...evidenceBase,
        warnings: [...new Set([...evidenceBase.warnings, ...script.research.warnings])],
        assessment: {...evidenceBase.assessment,
          warnings: [...new Set([...evidenceBase.assessment.warnings, ...script.research.warnings])]}} : undefined;
      const sourceIds = new Set(evidence?.sources.map(({id}) => id) ?? []);
      const sceneFrames = Math.max(1, Math.floor(config.duration * config.fps / Math.max(1, script.sections.length)));
      const manifest: Manifest = {
        version: 1, projectId: config.id, title: config.topic,
        language: config.language === "pt" ? "pt-BR" : config.language, fps: config.fps,
        durationFrames: config.duration * config.fps, formats,
        sources: evidence?.sources.map(({accessedOn, ...rest}) => ({...rest, reviewedOn: accessedOn})) ?? [],
        claims: evidence?.narrativeFacts.map(({id, copy, sourceIds: ids}) => ({id, sourceIds: ids,
          summary: copy[config.language], origin: "reviewed-research" as const})) ?? [],
        researchPolicy: selectedScriptTemplate(config, context(config, store, format).output)
          ? effectiveResearchRequirements(selectedScriptTemplate(config, context(config, store, format).output)!) : {
          mode: script.origin === "generated" ? "required" : "none", factualClaimsRequireSources: script.origin === "generated"},
        script: script.sections.flatMap(({paragraphs}) => paragraphs).join("\n\n"), scriptOrigin: script.origin ?? "generated",
        scenes: script.sections.map((section, index) => ({id: section.id, heading: section.heading,
          label: section.heading, visual: section.motif, direction: "Metadata context only; no visual asset generated.",
          narration: section.paragraphs, sourceIds: evidence ? section.sourceIds.filter((id) => sourceIds.has(id)) : [],
          claimIds: section.facts, startFrame: index * sceneFrames,
          durationFrames: sceneFrames, transition: {type: "crossfade" as const, frames: 12}, historicalReconstruction: false})),
        assets: [], narration: {assetId: "", provider: config.providers.tts, voice: narrationVoice(config), cues: []},
        sound: {musicAssetId: "", effects: []},
        thumbnail: {title: config.cover.title ?? config.topic.slice(0, 46),
          subtitle: config.cover.subtitle ?? ({pt: "DOCUMENTÁRIO", en: "DOCUMENTARY", es: "DOCUMENTAL"}[config.language])},
        production: {mixAssetId: "", theme: config.theme, captions: config.captions, words: [], cover: config.cover},
      };
      const measuredTimeline = join(context(config, store, format).output, "manifest.json");
      const metadataManifest = existsSync(measuredTimeline) ? readJson(measuredTimeline) as Manifest : manifest;
      let generated: { titles: string[]; intro: string; tags: string[]; thumbnailText: {title: string; subtitle: string} } | undefined;
      const llm = createConfiguredLlm(metadataConfig);
      if (llm) {
        const { usage, ...copy } = await generateYouTubeMetadataCopy(metadataConfig, script, llm, signal);
        generated = copy;
        store.recordUsage(config.providers.llm, fingerprint(["metadataGeneration", config.id, format, copy, usage]), {
          currency: "USD", micros: 0, actualKnown: config.providers.llm === "ollama",
        });
      }
      const research = evidence ?? {sources: [], warnings: script.research.warnings, decisions: [], excludedClaims: [],
          assessment: {status: "RequiresHumanReview" as const, narrativeFactCount: 0, unresolvedConflicts: 0,
          coveredAreas: [], recommendations: ["Provide or review research before treating metadata as fact-checked."], warnings: script.research.warnings,
          dimensions: Object.fromEntries(["topicCoverage", "sourceReliability", "relevance", "narrativeCompleteness",
            "historicalContext", "supportingEvidence", "originalScriptPotential"].map((key) => [key,
            {rating: "poor", rationale: "No reviewed research artifact was available."}])) as Research["assessment"]["dimensions"]}};
      const value = metadata(metadataConfig, metadataManifest, research, format, formatOutput, generated);
      return { value, files: Object.values(value) };
    },
  },
  export: {
    version: 5, volatile: true, deps: ({config, output}) => (["timeline", "thumbnail", "metadata", "quality", "final", "preview", "narration",
      "subtitles", "script", "storyboard",
      ...(scriptNeedsResearch(config, output) ? ["research"] : [])] as Stage[]),
    run: ({ output, formatOutput, store, format, config, journal }, get) => {
      const cost = join(formatOutput, "cost-report.json");
      writeJson(cost, { currencyUnit: "micro", charges: store.status().costs, usage: get("script").value.usage,
        providers: config.providers });
      const visuals = get("assets").value;
      const productionReportFile = store.stage("production-report",
        [get("timeline").value, get("quality").value, get("preview").value.hash, get("final").value.hash, store.status().costs],
        () => {
          const snapshot = journal?.snapshot();
          const report = buildProductionReport({config, format, formatOutput, store, journal,
            runId: typeof snapshot?.runs[0]?.id === "string" ? snapshot.runs[0].id : undefined,
            state: "awaiting-publication-approval", narrationDurationSeconds: get("narration").value.seconds,
            assetStats: {generatedImages: visuals.generatedImages, reusedAssets: visuals.reusedAssets,
              totalVisualAssets: visuals.assets.filter(({kind}) => kind === "image" || kind === "footage").length}});
          const file = join(formatOutput, "production-report.json");
          writeJson(file, report);
          return file;
        }, (file) => [file]);
      const thumb = get("thumbnail").value;
      const captions = get("subtitles").value;
      const meta = get("metadata").value;
      const licensing = join(formatOutput, "asset-licensing-report.json");
      writeJson(licensing, assetLicensingReport(config.id, get("timeline").value.assets,
        config.providers.comfyui?.checkpoint));
      const reviewedResearch = join(output, "research.json");
      const unverifiedResearch = join(formatOutput, "research-unverified.json");
      const includeReviewedResearch = scriptNeedsResearch(config, output) && existsSync(reviewedResearch);
      if (!includeReviewedResearch) writeJson(unverifiedResearch, {topic: config.topic,
        assessment: {status: "RequiresHumanReview"}, sources: [], verified: [],
        warnings: ["No independently reviewed research artifact was supplied. User-provided narration or script remains unverified."]});
      const candidate = packageFiles(formatOutput, {
        "final.mp4": get("final").value.file, "preview.mp4": get("preview").value.file,
        "thumbnail.png": thumb[0], "thumbnail-alt.png": thumb[1], "narration.wav": get("narration").value.file,
        "subtitles.srt": captions.srt, "subtitles.vtt": captions.vtt, "script.md": get("script").files![0],
        "research.json": includeReviewedResearch ? get("research").files![0] : unverifiedResearch,
        "storyboard.json": get("storyboard").files![0], "manifest.json": get("timeline").files![0],
        "script.txt": join(output, "script.txt"), "script.json": join(output, "script.json"),
        ...(config.inputs.narrationAudio ? {"transcription.json": join(output, "transcription.json"),
          "audio-import.json": join(output, "audio-import.json"), "audio-script-alignment.json": join(output, "audio-script-alignment.json"),
          ["original-narration" + extname(config.inputs.narrationAudio)]: config.inputs.narrationAudio,
          ...(config.inputs.script ? {["alignment-reference-script" + extname(config.inputs.script)]: config.inputs.script} : {})} : {}),
        "metadata.json": meta.json, "description.txt": meta.description, "sources.md": meta.sources,
        "asset-licensing-report.json": licensing,
        "quality-report.json": get("final").files?.find((path)=>path.endsWith("final-quality-report.json"))??get("quality").files![0],
        "cost-report.json": cost, "production-report.json": productionReportFile,
      });
      approval(store, "publish", format, candidate.digest, { final: get("final").value.file, preview: get("preview").value.file,
        metadata: meta.json, thumbnail: thumb[0], cost });
      const value = candidate.export();
      return { value, files: value.files };
    },
  },
};
