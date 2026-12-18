import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { configPath, configSchema, createProject, getConfig, googleTtsPresets, listProjects, projectState, safeId, type Config } from "./config.ts";
import { context, registry, type Stage } from "./graph.ts";
import { outputStage, outputTargets, outputTargetSchema, planProduction, productionInputsSchema, type OutputTarget, type ProductionInputs } from "./planning.ts";
import { execute, Journal, type ExecutionResult } from "./runner.ts";
import { Store } from "../store.ts";
import { fingerprint, hashFile, probe, root, run, workspace, writeJson } from "../io.ts";
import { availableArtifactTypes, importUserArtifact, readArtifactRegistry, syncProjectArtifacts, type ArtifactType } from "./artifacts.ts";
import { ScriptTemplateStore, presetTemplates, scriptTemplateSchema, resolveTemplate, templateInputIssues } from "./script-templates.ts";
import { productionProfileDefaultFields } from "./production-profiles.ts";
import type { GeneralSettings } from "./general-settings.ts";
import { createCreativeStudioServices } from "./creative-services.ts";
import { BatchStore, batchDefaultsSchema, batchItemSchema, batchFingerprint, newBatchId, parseBatchInput,
  resolveBatchConfig, type BatchDefaults, type BatchJob } from "./batch.ts";
import { collectAudioPaths, inspectAudioFile, matchCompanionScript, structuredScriptToMarkdown } from "./audio-batch.ts";
import { GoogleQuotaManager } from "../google-quota.ts";
import { estimateGoogleListPrice, googleTariffs, GOOGLE_PRICING_REVIEWED_AT, GOOGLE_PRICING_SOURCE } from "../google-tariffs.ts";
import { googleAiSettings, googleTtsModels } from "../google-ai.ts";
import { GoogleBillingReconciliationStore, parseGoogleBillingSnapshotCsv } from "../google-billing-reconciliation.ts";
import { googleCredentialStatus } from "../secure-credentials.ts";
import { defaultGeminiRoutes, geminiTextModels, llmTasks } from "./llm-routing.ts";
import { geminiVoicePresets } from "./gemini-tts.ts";
import { audioProcessingPresetNames, narrationProcessingPresets, resolveNarrationProcessingPreset } from "./narration-post-processor.ts";
import { VideoTemplateStore, videoTemplatePresets, videoTemplateSchema, resolveVideoTemplateWithOverrides } from "./video-templates.ts";
import { analyzeVisualMetadata, collectVisualPaths, prepareVisualImport, readVisualManifest, summarizeVisualImport, visualImportManifestSchema } from "./visual-assets.ts";
import { editVisualPrompt, exportVisualPrompts, importVisualPrompts, loadVisualPrompts, previewVisualPromptImport, saveVisualPrompts,
  setVisualPromptStatus, visualPromptPath, type VisualPromptPolicy } from "./visual-prompts.ts";
import { analyzeSubtitleFile, assessTranscription, segmentSubtitleWords, SubtitlePresetStore, subtitlePresetSchema,
  resolveLocalFont, validateSubtitleCues, type SubtitlePresetInput } from "./subtitle-quality.ts";
import { detectAudio, prepareImportedAudio, transcribeAudio } from "./media.ts";
import type { RenderProgressTelemetry } from "./render-telemetry.ts";
import { captions as writeSrt } from "../audio.ts";
import { chatterboxRuntimeStatus, chatterboxWorker } from "./chatterbox-provider.ts";
import { benchmarkSummary, candidatePolicy, detectHardware, discoverImageModels, estimateProductionCapacity,
  generateArtDirectedConcept, generateVisualBible, importImageWorkflow, importImageWorkflowOffline, exportImageWorkflow, listImageWorkflowVersions, inspectImageDirectory, listImageWorkflows,
  loadVisualBible, resolveModelPrompt, saveVisualBible, seedFor, upscaleLocalImage, validateGeneratedImage, validateImageModel,
  visualRegistryStatus, ImageQualityPresetStore, imageQualityPresetSchema, VisualStyleStore, workflowPresets, listVisualBibleTemplates, getVisualBibleTemplate,
  saveVisualBibleTemplate, duplicateVisualBibleTemplate, resolveProjectImageQualityPreset, getWorkflowPreferences, saveWorkflowPreferences, resolveImageWorkflowTemplate, assertStandaloneWorkflowSelection,
  updateImageWorkflowBindings, validateImageWorkflowContract } from "./visual-intelligence.ts";
import { checkComfyUI, comfySettings, defaultComfyUrl, generateComfyImage, validateComfyWorkflow } from "./comfyui.ts";
import { archiveVisualAsset, deleteSavedVisualPrompt, deleteVisualAssetReference, duplicateVisualAssetReference, getVisualAsset, listSavedVisualPrompts, listSavedVisualPromptVersions, listVisualAssets, lockVisualPrompt, registerVisualAsset, saveVersionedVisualPrompt, setVisualAssetThumbnailRights, thumbnailReferenceRightsSchema, updateVisualAsset } from "./visual-library.ts";
import { archiveProject, dashboardSummary, deleteProjectMetadata, duplicateProject, listProjectSummaries, renameProject } from "./project-management.ts";
import { createDraftId, deleteWizardDraft, getWizardDraft, listWizardDrafts, saveWizardDraft } from "./ui-workspace.ts";
import { browseLocalFiles, inspectLocalFile, readLocalText } from "./ui-workspace.ts";
import { analyzeSilence, removeSilence } from "./silence-editor.ts";
import { approveResearchCatalogDraft, discoverResearchCatalogTopics, listResearchCatalogs, readResearchCatalogDraft } from "./research-catalogs.ts";
import { persistTimelineEdits, readTimelineEdits, validateTimelineEdits } from "./timeline-edits.ts";
import { ProductionProfileStore, applyProductionProfile, mergeProductionProfileUpdate, productionProfileSchema, type ProductionProfile } from "./production-profiles.ts";
import { GeneralSettingsStore, generalSettingsSchema, effectiveBatchConcurrency } from "./general-settings.ts";
import { analyzeProjectConfigImpact } from "./configuration-impact.ts";
import { resolveConfigurationInheritance, resetConfigurationOverride } from "./configuration-inheritance.ts";
import { createSqliteBackup, listSqliteBackups, readSqliteBackup, restoreSqliteBackupIsolated, readSqliteBackupRetention, previewSqliteBackupPrune, pruneSqliteBackups, compareSqliteBackups } from "./safe-backup.ts";
import { AudioConfigurationStore, buildClonedVoiceProfile, voiceProfileSchema, audioPresetSchema } from "./audio-configuration.ts";
import { authorizeChannelProfileForMetadata, YoutubeConfigurationStore } from "./youtube-configuration.ts";
import { checkOllama, localProviderDiagnostics, providerChecks } from "./adapters.ts";
import { createConfigurationBundle, parseConfigurationBundle, previewConfigurationBundle, dependencyKey, configurationBundleReferences } from "./configuration-bundles.ts";
import { ConfigurationRegistryStateStore, configurationRegistryKindSchema } from "./configuration-registry-state.ts";
import { cloudCredentialStatus, discoverCloudModels, LocalLlmQuotaLedger, type CloudLlmProvider } from "./cloud-llm.ts";
import { inspectLocalProduction, resolveLocalProductionFile, readOriginalScript, saveDirectionRevision, listDirectionRevisions } from "./local-media-import.ts";
import { localProductionSchema } from "./media-direction.ts";
import {alignPresenterDirection,parsePresenterDirectionScript} from "./presenter-script-direction.ts";

export type ValidationError = { path: string; code: string; message: string };
export type ResourceEstimate = { provider: string; operation: string; requests: number; basis: string };
export type AudioBatchInput = {files?: string[]; directories?: string[]; recursive?: boolean; baseDirectory?: string;
  items?: unknown[]; defaults?: unknown;projectDirectories?:boolean;selectedProjectIds?:string[]};
export type ApplicationResponse<T> = {
  requestId: string;
  status: "completed" | "accepted" | "blocked" | "failed";
  data?: T;
  validationErrors: ValidationError[];
  warnings: string[];
  blockingIssues: string[];
  availableActions: string[];
  requiredInputs: string[];
  generatedOutputs: { type: string; path?: string; status: string }[];
  estimatedResourceConsumption: ResourceEstimate[];
};

export type ApplicationProgressEvent =
  | { type: "stage-started"; requestId: string; runId: string; stage: string; attempt: number }
  | { type: "stage-progress"; requestId: string; runId: string; stage: string; message: string; details?: unknown }
  | { type: "render-progress"; requestId: string; runId: string; stage: string; projectId:string; telemetry:RenderProgressTelemetry }
  | { type: "stage-completed"; requestId: string; runId: string; stage: string }
  | { type: "stage-failed"; requestId: string; runId: string; stage: string; message: string }
  | { type: "waiting-for-configuration" | "waiting-for-authorization" | "waiting-for-quota" | "waiting-for-provider"; requestId: string; runId: string; stage?: string; message: string }
  | { type: "awaiting-approval" | "paused" | "cancelled" | "job-completed"; requestId: string; runId: string; stage?: string; message?: string }
  | { type: "artifact-generated"; requestId: string; runId: string; stage: string; files: string[] };

export type ProgressListener = (event: ApplicationProgressEvent) => void;
const response = <T>(data: T, additions: Partial<ApplicationResponse<T>> = {}): ApplicationResponse<T> => ({
  requestId: randomUUID(), status: "completed", data, validationErrors: [], warnings: [], blockingIssues: [],
  availableActions: [], requiredInputs: [], generatedOutputs: [], estimatedResourceConsumption: [], ...additions,
});
const validationErrors = (issues: z.ZodIssue[]): ValidationError[] => issues.map((issue) => ({
  path: issue.path.join("."), code: issue.code, message: issue.message,
}));
function projectVisualScene(projectId:string,sceneId:string){
  const output=join(workspace,"out",projectId,"phase2");const boardPath=join(output,"storyboard.json"),assetsPath=join(output,"assets.json");
  const board=existsSync(boardPath)?JSON.parse(readFileSync(boardPath,"utf8")) as {scenes?:Record<string,unknown>[]}|Record<string,unknown>[]:undefined;
  const scenes=Array.isArray(board)?board:board?.scenes??[];const scene=scenes.find((item)=>item.id===sceneId);
  const assets=existsSync(assetsPath)?JSON.parse(readFileSync(assetsPath,"utf8")) as {assets:{id:string;path:string;provider:string;sha256:string;settings?:Record<string,unknown>}[];byScene:Record<string,{ids:string[]}>}:undefined;
  const id=assets?.byScene?.[sceneId]?.ids?.[0];const asset=assets?.assets.find((item)=>item.id===id);const originalImage=asset?join(workspace,"public",asset.path):undefined;
  return{scene,originalImage:originalImage&&existsSync(originalImage)?originalImage:undefined,asset};
}

function mapProgress(requestId: string, raw: unknown): ApplicationProgressEvent | undefined {
  if (!raw || typeof raw !== "object") return;
  const item = raw as {runId?: string; stage?: string; state?: string; attempt?: number; message?: string; details?: unknown};
  if (!item.runId || !item.stage) return;
  const common = {requestId, runId: item.runId, stage: item.stage};
  if (item.state === "Running") {
    const telemetry=item.details&&typeof item.details==="object"?(item.details as {renderTelemetry?:RenderProgressTelemetry}).renderTelemetry:undefined;
    if(telemetry)return {type:"render-progress",...common,projectId:telemetry.projectId,telemetry};
    return item.message === "Executing stage"
    ? {type: "stage-started", ...common, attempt: item.attempt ?? 1}
    : {type: "stage-progress", ...common, message: item.message ?? "In progress", details: item.details};
  }
  if (item.state === "Completed" || item.state === "Skipped") return {type: "stage-completed", ...common};
  if (item.state === "Failed") return {type: "stage-failed", ...common, message: item.message ?? "Stage failed"};
  if (item.state === "WaitingForConfiguration") return {type: "waiting-for-configuration", ...common, message: item.message ?? "Waiting for configuration"};
  if (item.state === "WaitingForAuthorization") return {type: "waiting-for-authorization", ...common, message: item.message ?? "Waiting for authorization"};
  if (item.state === "WaitingForQuota") return {type: "waiting-for-quota", ...common, message: item.message ?? "Waiting for quota"};
  if (item.state === "WaitingForProvider") return {type: "waiting-for-provider", ...common, message: item.message ?? "Waiting for provider"};
  if (item.state === "AwaitingApproval") return {type: "awaiting-approval", ...common, message: item.message};
  if (item.state === "Paused") return {type: "paused", ...common, message: item.message};
  if (item.state === "Cancelled") return {type: "cancelled", ...common, message: item.message};
  return;
}

export function createApplicationServices(options: {providerChecks?: typeof providerChecks} = {}) {
  const listeners = new Set<ProgressListener>();
  const publish = (event: ApplicationProgressEvent) => listeners.forEach((listener) => listener(event));
  const settingsStore=new GeneralSettingsStore();
  const generalSettings={
    get:()=>response(settingsStore.get()),
    resolveScopes:(input:{profileId?:string;profileVersion?:number;projectOverrides?:unknown})=>{const rawOverrides=input.projectOverrides??{};const overrides=generalSettingsSchema.partial().safeParse(rawOverrides);if(!overrides.success)return response<null>(null,{status:"blocked",validationErrors:validationErrors(overrides.error.issues)});const supplied=rawOverrides&&typeof rawOverrides==="object"&&!Array.isArray(rawOverrides)?rawOverrides as Record<string,unknown>:{};const projectValues=Object.fromEntries(Object.keys(supplied).map((key)=>[key,(overrides.data as Record<string,unknown>)[key]]));
      const layers:{scope:"application-defaults"|"production-profile"|"project-override";values:Record<string,unknown>}[]=[{scope:"application-defaults",values:settingsStore.get()}];
      if(input.profileId){const selected=productionProfiles.get(input.profileId,input.profileVersion);if(!selected.data||selected.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:selected.blockingIssues});const profile=selected.data as ProductionProfile;const d=profile.defaults;const specified=new Set(profile.specifiedDefaults);const values:Record<string,unknown>={};
        const direct:[typeof productionProfileDefaultFields[number],keyof GeneralSettings][]=[["mode","mode"],["format","format"],["language","language"],["duration","duration"],["fps","fps"],["outputs","outputs"],["videoTemplate","videoTemplateId"],["llmProvider","llmProvider"],["googleTaskModels","googleTaskModels"],["ttsProvider","ttsProvider"],["imageProvider","imageProvider"],["visualPolicy","visualPolicy"],["visualOrdering","visualOrdering"],["subtitlePreset","subtitlePresetId"],["audioProcessingPreset","audioProcessingPreset"],["voiceProfile","voiceProfile"],["audioProcessingProfile","audioProcessingProfile"]];
        for(const [profileField,settingField] of direct)if(specified.has(profileField)){const value=profileField==="videoTemplate"?d.videoTemplate.id:profileField==="scriptTemplate"?d.scriptTemplate.id??null:d[profileField];values[settingField as string]=value;}
        if(specified.has("scriptTemplate"))values.scriptTemplateId=d.scriptTemplate.id??null;
        if(specified.has("policy"))values.approvalPolicy=d.policy==="save-draft"?"save-draft":d.policy==="queue"?"queue":"preview-approval";
        layers.push({scope:"production-profile",values});}
      layers.push({scope:"project-override",values:projectValues});const resolved=resolveConfigurationInheritance(layers);const settings=generalSettingsSchema.parse(resolved.config);return response({settings,provenance:resolved.provenance,precedence:resolved.precedence});},
    reset:()=>response(settingsStore.reset(),{warnings:["Global defaults were restored for new productions; existing projects are unchanged."]}),
    update:(raw:unknown)=>{const parsed=generalSettingsSchema.safeParse({...settingsStore.get(),...raw as object});if(!parsed.success)return response<null>(null,{status:"blocked",validationErrors:validationErrors(parsed.error.issues)});
      const value=parsed.data;if(videoTemplates.get(value.videoTemplateId).status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:[`Unknown default Video Template: ${value.videoTemplateId}`]});
      if(value.scriptTemplateId&&!templates.get(value.scriptTemplateId).data)return response<null>(null,{status:"blocked",blockingIssues:[`Unknown default Script Template: ${value.scriptTemplateId}`]});
      if(subtitles.showPreset(value.subtitlePresetId).status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:[`Unknown default subtitle preset: ${value.subtitlePresetId}`]});
      if(value.voiceProfile&&!audioConfigurationStore.getVoice(value.voiceProfile.id,value.voiceProfile.version))return response<null>(null,{status:"blocked",blockingIssues:[`Unknown default Voice Profile: ${value.voiceProfile.id} v${value.voiceProfile.version}`]});
      if(value.audioProcessingProfile&&!audioConfigurationStore.getProcessingPreset(value.audioProcessingProfile.id,value.audioProcessingProfile.version))return response<null>(null,{status:"blocked",blockingIssues:[`Unknown default Audio Processing Preset: ${value.audioProcessingProfile.id} v${value.audioProcessingProfile.version}`]});
      return response(settingsStore.update(value));},
  };
  const production = {
    localMedia:{validate:(file:string)=>{try{inspectLocalFile(file,"all");const p=resolveLocalProductionFile(file);
      const paths=[...p.clips.map(c=>c.path),...(p.mode==="presenter"?[p.presenter,p.presentedContent,p.externalAudio,p.script,p.subtitles]:
        p.mode==="mixed-continuous"?[p.narration,p.subtitles]:p.mode==="mixed-segmented"?[...p.narrations,p.subtitles]:[])];
      for(const path of paths)if(path)inspectLocalFile(path,"all");
        inspectLocalProduction(p);return response(p);}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
      inspectConfig:(p:import("./media-direction.ts").LocalProduction)=>{try{
        const paths=[...p.clips.map(c=>c.path),...(p.mode==="presenter"?[p.presenter,p.presentedContent,p.externalAudio,p.script,p.subtitles]:
          p.mode==="mixed-continuous"?[p.narration,p.subtitles]:p.mode==="mixed-segmented"?[...p.narrations,p.subtitles]:[])];
        for(const path of paths)if(path)inspectLocalFile(path,"all");
        return response(inspectLocalProduction(p));
      }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
      saveDirection:saveDirectionRevision,listDirection:listDirectionRevisions,schema:localProductionSchema,
      alignScript:(input:{presenterVideo:string;scriptFile?:string;scriptText?:string;language?:"auto"|"pt"|"en"|"es"})=>{try{
        const presenter=inspectLocalFile(input.presenterVideo,"video");if(!presenter.valid)throw new Error("Invalid presenter video: "+input.presenterVideo);
        const checkedScript=input.scriptFile?inspectLocalFile(input.scriptFile,"script"):undefined;if(checkedScript&&!checkedScript.valid)throw new Error("Invalid presenter script file: "+input.scriptFile);
        const scriptText=input.scriptText?.trim()||(checkedScript?.valid?readOriginalScript(checkedScript.path).original:"");
        if(!scriptText)throw new Error("Presenter script text or an imported script file is required");
        const parsed=parsePresenterDirectionScript(scriptText);const transcription=transcribeAudio(input.presenterVideo,input.language??"auto");
        const duration=Number(probe(presenter.path).format?.duration??0);if(!Number.isFinite(duration)||duration<=0)throw new Error("Could not determine presenter video duration");
        return response({...alignPresenterDirection(parsed,transcription.words,duration),parse:parsed,transcription:{language:transcription.language,wordCount:transcription.words.length,durationMs:transcription.durationMs}});
      }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    },
    capabilities: () => response({
      modes:[
        {id:"idea-to-video",name:"Ideia para vídeo",inputs:["topic"],outputs:["research","script","storyboard","visual-assets","narration-audio","subtitles","preview-video","final-video"]},
        {id:"script-to-video",name:"Roteiro para vídeo",inputs:["script"],outputs:["storyboard","visual-assets","narration-audio","subtitles","preview-video","final-video"]},
        {id:"audio-to-video",name:"Áudio para vídeo",inputs:["audio","script?"],outputs:["transcription","storyboard","visual-assets","subtitles","preview-video","final-video"]},
        {id:"audio-images",name:"Áudio + imagens locais",inputs:["audio","image-directory"],outputs:["transcription","storyboard","subtitles","preview-video","final-video"],defaultVisualPolicy:"ImportedAssetsOnly"},
        {id:"mixed-continuous",name:"Mixed media · continuous narration",inputs:["local-media-manifest"],outputs:["preview-video","final-video"],defaultVisualPolicy:"ImportedAssetsOnly"},
        {id:"images-to-video",name:"Images to complete video",inputs:["local-media-manifest"],outputs:["preview-video","final-video"],defaultVisualPolicy:"ImportedAssetsOnly"},
        {id:"mixed-segmented",name:"Mixed media · segmented narration",inputs:["local-media-manifest"],outputs:["preview-video","final-video"],defaultVisualPolicy:"ImportedAssetsOnly"},
        {id:"presenter",name:"Presenter Video Production",inputs:["presenter-video","presented-content-video?","presenter-script?","external-audio?"],outputs:["preview-video","final-video"],defaultVisualPolicy:"ImportedAssetsOnly"},
        {id:"audio-prompts",name:"Áudio + prompts visuais",inputs:["audio","visual-prompts"],outputs:["transcription","storyboard","visual-assets","subtitles","preview-video","final-video"]},
        {id:"script-audio",name:"Roteiro + áudio",inputs:["script","audio"],outputs:["transcription","alignment","storyboard","visual-assets","subtitles","preview-video","final-video"]},
        {id:"standalone",name:"Gerador independente",inputs:["topic?","script?","audio?"],outputs:[...outputTargets]},
      ],outputs:outputTargets,formats:["youtube","shorts"],visualPolicies:["ImportedAssetsOnly","HybridAssets","GeneratedAssetsOnly"],
      visualOrdering:["Sequential","Uniform","Semantic","Manual","Storyboard","Hybrid"],billingPolicy:"FREE_ONLY",
      launchPolicies:["save-draft","direct-final","preview-approval","queue"],
    }),
    plan(config: Config, outputs: OutputTarget[], inputs: ProductionInputs = {}, existing?: ArtifactType[]) {
      const inputCheck = productionInputsSchema.safeParse(inputs);
      const outputCheck = z.array(outputTargetSchema).min(1).safeParse(outputs);
      if (!inputCheck.success || !outputCheck.success) return response<null>(null, {status: "blocked",
        validationErrors: [...(inputCheck.success ? [] : validationErrors(inputCheck.error.issues)),
          ...(outputCheck.success ? [] : validationErrors(outputCheck.error.issues))]});
      const checked = inputCheck.data;
      const plan = planProduction(config, outputCheck.data, checked, existing ?? availableArtifactTypes(config.id));
      const issues=[...plan.missingDependencies];
      if(plan.requiredStages.includes("script")&&config.scriptTemplate.templateId&&!config.inputs.narrationAudio
        &&(!config.inputs.script||config.scriptTemplate.reviseInput)){
        try{
          const template=resolveTemplate(config.scriptTemplate.templateId,config.scriptTemplate.version);
          const source=config.inputs.script&&existsSync(config.inputs.script)?readFileSync(config.inputs.script,"utf8"):undefined;
          issues.push(...templateInputIssues(config,template,source??checked.text));
        }catch(error){issues.push(error instanceof Error?error.message:String(error));}
      }
      if(plan.requiredProviders.includes(config.providers.llm)&&["ollama","groq","openrouter","openai"].includes(config.providers.llm)
        &&!config.providers.model&&!Object.keys(config.providers.llmTaskRouting).length)
        issues.push(`Selecione um modelo para ${config.providers.llm} na configuração do projeto.`);
      return response(plan, {status: issues.length ? "blocked" : "completed",
        blockingIssues: issues, requiredInputs: plan.availableInputs.filter((item) => item.status === "missing").map((item) => item.type),
        estimatedResourceConsumption: plan.estimatedApiUsage});
    },
    async runStage(config: Config, format: "youtube" | "shorts", stage: Stage, options: {signal?: AbortSignal; retry?: boolean; store?: Store; journal?: Journal; resumeRunId?:string} = {}) {
      if (!Object.hasOwn(registry, stage)) throw new Error(`Unknown production stage: ${stage}`);
      const requestId = randomUUID();
      const journal = options.journal ?? new Journal(join(workspace, ".studio", config.id, "phase2", "journal.sqlite"));
      const store = options.store ?? new Store(join(workspace, ".studio", config.id), "phase2");
      const ownsJournal = !options.journal, ownsStore = !options.store;
      try {
        const current = context(config, store, format, journal);
        const result = await execute(journal, registry, current, stage, {format, signal: options.signal, retry: options.retry,resumeRunId:options.resumeRunId,
          progress: (raw) => { const event = mapProgress(requestId, raw); if (event) publish(event); }});
        const data = result as ExecutionResult<Stage, {value: unknown; files?: string[]}>;
        if (data.state === "Completed") {
          const files = data.artifact.files ?? [];
          if (files.length) publish({type: "artifact-generated", requestId, runId: data.id, stage, files});
          publish({type: "job-completed", requestId, runId: data.id, stage, message: "Production stage finished"});
        }
        const mapped = data.state === "WaitingForConfiguration" ? "waiting-for-configuration" : data.state === "WaitingForQuota" || data.state === "WaitingForAuthorization" ? "waiting-for-quota"
          : data.state === "WaitingForProvider" ? "waiting-for-provider" : data.state === "AwaitingApproval" ? "awaiting-approval"
          : data.state === "Cancelled" ? "cancelled" : data.state === "Completed" ? "completed" : "failed";
        return response({runId: data.id, result: data}, {status: mapped === "completed" ? "completed" : mapped === "failed" ? "failed" : "accepted",
          generatedOutputs: data.state === "Completed" ? (data.artifact.files ?? []).map((path) => ({type: stage, path, status: "available"})) : [],
          availableActions: mapped === "completed" ? [] : mapped === "cancelled" ? ["resume"] : ["resume", "inspect"]});
      } finally { if (ownsStore) store.close(); if (ownsJournal) journal.close(); }
    },
    waitingQuotaRuns() {
      const items: {projectId:string;runId:string;target:Stage;format:"youtube"|"shorts";stage:Stage;provider?:string;model?:string;scope?:string;kind?:string;message?:string;nextAvailableAt:string}[]=[];
      for(const project of listProjects()) {
        const journal=new Journal(join(workspace,".studio",project.id,"phase2","journal.sqlite"));
        try {
          for(const run of journal.waitingQuotaRuns() as {id:string;target:string;format:string;state:string}[]) {
            if(!Object.hasOwn(registry,run.target)||!(run.format==="youtube"||run.format==="shorts"))continue;
          const snapshot=journal.snapshot(run.id);
            const waitEvent=[...(snapshot.events as {run?:string;stage:string|null;event:string;message?:string;details:string|null}[])].reverse()
              .find((event)=>event.run===run.id&&event.event==="WaitingForQuota"&&event.details);
            if(!waitEvent?.details)continue;
            try {
              const details=JSON.parse(waitEvent.details) as {nextAvailableAt?:string;provider?:string;model?:string;scope?:string;kind?:string};
              const parsedProvider=waitEvent.message?.match(/for\s+(groq|openrouter)\/(.+?);/u);
              const provider=details.provider??parsedProvider?.[1];const model=details.model??parsedProvider?.[2];
              if(details.nextAvailableAt&&Number.isFinite(Date.parse(details.nextAvailableAt)))items.push({projectId:project.id,runId:run.id,
                target:run.target as Stage,format:run.format,stage:(waitEvent.stage??run.target) as Stage,
                ...(provider?{provider}:{}),...(model?{model}:{}),...(typeof details.scope==="string"?{scope:details.scope}:provider?{scope:"account"}:{}),
                ...(typeof details.kind==="string"?{kind:details.kind}:{}),
                ...(waitEvent.message?{message:waitEvent.message}:{}),nextAvailableAt:details.nextAvailableAt});
            } catch { /* Only trustworthy persisted deadlines are auto-resumed. */ }
          }
        } finally { journal.close(); }
      }
      return response(items);
    },
    async resumeQuotaRun(projectId:string,runId:string) {
      try {
        const config=getConfig(projectId);const journal=new Journal(join(workspace,".studio",projectId,"phase2","journal.sqlite"));
        try {
          const snapshot=journal.snapshot(runId);const run=(snapshot.runs as {id:string;target:string;format:string;state:string}[]).find((item)=>item.id===runId);
          if(!run||run.state!=="WaitingForQuota"||!Object.hasOwn(registry,run.target)||!(run.format==="youtube"||run.format==="shorts"))
            return response<null>(null,{status:"blocked",blockingIssues:["The saved production run is not waiting for quota"]});
          if(!(journal.waitingQuotaRuns() as {id:string}[]).some((item)=>item.id===runId))
            return response<null>(null,{status:"blocked",blockingIssues:["This is a historical quota wait; only the latest production run can resume"]});
          const waitEvent=[...(snapshot.events as {run?:string;stage:string|null;event:string;details:string|null}[])].reverse().find((event)=>event.run===runId&&event.event==="WaitingForQuota"&&event.details);
          const details=waitEvent?.details?JSON.parse(waitEvent.details) as {nextAvailableAt?:string}:{};
          if(!details.nextAvailableAt||Date.parse(details.nextAvailableAt)>Date.now())return response({projectId,runId,state:"WaitingForQuota",nextAvailableAt:details.nextAvailableAt});
          return await production.runStage(config,run.format as "youtube"|"shorts",run.target as Stage,{journal,resumeRunId:runId});
        } finally { journal.close(); }
      } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); }
    },
    async runTargets(config: Config, format: "youtube" | "shorts", outputs: OutputTarget[], inputs: ProductionInputs = {}, options: {signal?: AbortSignal; onProgress?: ProgressListener} = {}) {
      const executionConfig:Config=structuredClone(config);
      let executionInputs=inputs;
      if(inputs.imageFiles?.length||inputs.imageDirectories?.length||inputs.visualManifestPath){
        const imported=visualAssets.import(config.id,{files:inputs.imageFiles,directories:inputs.imageDirectories,manifestPath:inputs.visualManifestPath,
          recursive:inputs.recursiveVisuals,sourcePolicy:inputs.visualAssetPolicy,ordering:inputs.visualOrdering,allowReuse:inputs.visualAllowReuse,
          generateGapAssets:inputs.generateVisualGaps});
        if(!imported.data)return {...imported,status:"blocked" as const};
        executionConfig.inputs.visualManifest=(imported.data as {path:string}).path;
        executionConfig.visualSource.policy=inputs.visualAssetPolicy??"ImportedAssetsOnly";
        if(inputs.visualOrdering)executionConfig.visualSource.ordering=inputs.visualOrdering;
        if(inputs.visualAllowReuse!==undefined)executionConfig.visualSource.allowReuse=inputs.visualAllowReuse;
        if(inputs.generateVisualGaps!==undefined)executionConfig.visualSource.generateGapAssets=inputs.generateVisualGaps;
        executionInputs={...inputs,imageFiles:[],imageDirectories:[],visualManifestPath:undefined};
      }
      const planResult = production.plan(executionConfig, outputs, executionInputs);
      if (!planResult.data || planResult.blockingIssues.length) return {...planResult, status: "blocked" as const};
      const plan = planResult.data;
      const requestId = planResult.requestId;
      const journal = new Journal(join(workspace, ".studio", executionConfig.id, "phase2", "journal.sqlite"));
      const store = new Store(join(workspace, ".studio", executionConfig.id), "phase2");
      const results: unknown[] = [];
      try {
        const currentConfig: Config = structuredClone(executionConfig);
        if (executionInputs.text) {
          const directory = join(projectState(executionConfig.id), "inputs"); mkdirSync(directory, {recursive: true});
          const file = join(directory, `inline-script-${randomUUID()}.txt`); writeFileSync(file, executionInputs.text, "utf8");
          currentConfig.inputs.script = importUserArtifact(executionConfig.id, "script", file).path;
        }
        for (const [key, artifactType, configKey] of [["script", "script", "script"], ["audio", "source-audio", "narrationAudio"],
        ["storyboard", "storyboard", "storyboard"], ["assets", "visual-assets", "visualAssets"],
        ["visualPrompts","visual-prompts","visualPrompts"]] as const) {
          const path = executionInputs[key];
          if (!path) continue;
          const imported = importUserArtifact(executionConfig.id, artifactType, path);
          currentConfig.inputs[configKey] = imported.path;
        }
        if(executionInputs.visualPromptPolicy)currentConfig.visualPromptPolicy=executionInputs.visualPromptPolicy;
        if(executionInputs.visualPromptParsing)currentConfig.visualPromptParsing=executionInputs.visualPromptParsing;
        const current = context(currentConfig, store, format, journal);
        for (const stage of [...new Set(outputs.map(outputStage))].sort((a, b) => plan.requiredStages.indexOf(a) - plan.requiredStages.indexOf(b))) {
          if (options.signal?.aborted) break;
          const result = await execute(journal, registry, current, stage, {format, signal: options.signal,
            progress: (raw) => { const mapped = mapProgress(requestId, raw); if (mapped) { publish(mapped); options.onProgress?.(mapped); } }});
          results.push({target: stage, result});
          if (result.state !== "Completed") break;
          if (result.artifact.files?.length) publish({type: "artifact-generated", requestId, runId: result.id, stage, files: result.artifact.files});
          syncProjectArtifacts(executionConfig.id, format);
        }
        const state = (results.at(-1) as {result?: {state?: string}} | undefined)?.result?.state ?? "Completed";
        const lastRunId = (results.at(-1) as {result?: {id?: string}} | undefined)?.result?.id;
        if (state === "Completed" && lastRunId) {
          const event: ApplicationProgressEvent = {type: "job-completed", requestId, runId: lastRunId, message: "Production request finished"};
          publish(event); options.onProgress?.(event);
        }
        return response({projectId: executionConfig.id, plan, results, state}, {status: state === "Completed" ? "completed" : ["Failed", "Cancelled"].includes(state) ? "failed" : "accepted",
          generatedOutputs: results.flatMap((entry) => { const r = (entry as {result?: {state?: string; artifact?: {files?: string[]}}}).result; return r?.state === "Completed" ? (r.artifact?.files ?? []).map((path) => ({type: "generated", path, status: "available"})) : []; }),
          availableActions: state === "Completed" ? [] : ["resume", "inspect"], estimatedResourceConsumption: plan.estimatedApiUsage});
      } finally { store.close(); journal.close(); }
    },
    control(projectId: string, operation: "pause" | "cancel" | "resume", runId?: string) {
      const journal = new Journal(join(workspace, ".studio", projectId, "phase2", "journal.sqlite"));
      try {
        const changed = operation === "pause" ? journal.pause(runId) : operation === "cancel" ? journal.cancel(runId)
          : runId ? journal.resume(runId) : false;
        return response({projectId, runId, operation, changed}, {status: changed ? "accepted" : "failed",
          availableActions: changed ? ["inspect", operation === "pause" ? "resume" : "retry"] : ["inspect"]});
      } finally { journal.close(); }
    },
  };

  function resolveProjectProviderDefaults(input:unknown) {
    const raw=input&&typeof input==="object"&&!Array.isArray(input)?input as Record<string,unknown>:{};
    const configured=generalSettings.get().data!;
    const supplied=raw.providers&&typeof raw.providers==="object"&&!Array.isArray(raw.providers)?raw.providers as Record<string,unknown>:{};
    const providers:Record<string,unknown>={llm:configured.llmProvider,llmRoutingPreset:configured.llmRoutingPreset,tts:configured.ttsProvider,
      transcription:configured.transcriptionProvider,image:configured.imageProvider,googleTaskModels:configured.googleTaskModels,
      llmTaskRouting:configured.llmTaskRouting,llmFallbacks:configured.llmFallbacks,...supplied};
    const language=raw.language??configured.language;
    const configuredVoiceLanguage=configured.ttsVoice?.startsWith("pt_BR-")?"pt":configured.ttsVoice?.startsWith("en_")?"en":configured.ttsVoice?.startsWith("es_")?"es":undefined;
    if(!providers.voice&&configured.ttsVoice&&providers.tts===configured.ttsProvider
      &&(!configuredVoiceLanguage||configuredVoiceLanguage===language))providers.voice=configured.ttsVoice;
    if(providers.tts==="gemini"){
      const tts=providers.googleTts&&typeof providers.googleTts==="object"?providers.googleTts as Record<string,unknown>:{};
      providers.googleTts={...tts,...(configured.ttsModel&&!tts.model?{model:configured.ttsModel}:{}),...(configured.ttsVoice&&!tts.voice?{voice:configured.ttsVoice}:{})};
    }
    if(providers.llm==="ollama"){
      if(!providers.model&&configured.ollamaModel)providers.model=configured.ollamaModel;
      if(!providers.ollamaEndpoint&&configured.ollamaEndpoint)providers.ollamaEndpoint=configured.ollamaEndpoint;
    }
    if(providers.image==="comfyui"){
      if(!providers.comfyuiEndpoint&&configured.comfyuiEndpoint)providers.comfyuiEndpoint=configured.comfyuiEndpoint;
      if(!providers.comfyuiCheckpoint&&configured.comfyuiCheckpoint)providers.comfyuiCheckpoint=configured.comfyuiCheckpoint;
      const selected=providers.comfyui&&typeof providers.comfyui==="object"?providers.comfyui as Record<string,unknown>:{};
      const checkpoint=String(selected.checkpoint??providers.comfyuiCheckpoint??"");
      const endpoint=String(selected.endpoint??providers.comfyuiEndpoint??defaultComfyUrl);
      const workflowId=String(selected.workflowId??(checkpoint===configured.comfyuiCheckpoint?configured.comfyuiWorkflowId:"")??"");
      const workflowVersion=Number(selected.workflowVersion??configured.comfyuiWorkflowVersion??1);
      if(checkpoint&&workflowId)providers.comfyui=comfySettings.parse({...selected,endpoint,checkpoint,workflowId,workflowVersion,workflowTemplate:resolveImageWorkflowTemplate(workflowId,workflowVersion)});
      else if(checkpoint)providers.comfyui=comfySettings.parse({...selected,endpoint,checkpoint});
    }
    return {...raw,providers};
  }

  const project = {
    list: () => response(listProjects()),
    catalog: (includeArchived=false) => response(listProjectSummaries(includeArchived)),
    dashboard: () => response(dashboardSummary()),
    get: (id: string) => response(getConfig(id)),
    prepare: (input:unknown) => {
      try {
        const parsed=configSchema.safeParse(resolveProjectProviderDefaults(input));
        return parsed.success?response(parsed.data):response<null>(null,{status:"blocked",validationErrors:validationErrors(parsed.error.issues)});
      } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); }
    },
    create: (input: unknown, directory = process.cwd()) => {
      try {return response(createProject(resolveProjectProviderDefaults(input),directory));}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}
    },
    saveInlineInput:(id:string,kind:"script"|"visualPrompts",text:string)=>{try{safeId.parse(id);if(!text.trim()||text.length>60_000)throw new Error("Text input must contain 1 to 60000 characters");const config=getConfig(id);const directory=join(projectState(id),"inputs");mkdirSync(directory,{recursive:true});const path=join(directory,`${kind}-${fingerprint(text)}.txt`);if(!existsSync(path))writeFileSync(path,text,"utf8");config.inputs[kind]=path;writeJson(configPath(id),config);return response({projectId:id,kind,path,characters:text.length});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    rename: (id:string,topic:string) => {try{return response(renameProject(id,topic));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    duplicate: (id:string,newId:string,topic?:string) => {try{return response(duplicateProject(id,newId,topic));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    archive: (id:string,archived=true) => {try{return response(archiveProject(id,archived));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    deleteMetadata: (id:string,confirmed:boolean) => {if(!confirmed)return response<null>(null,{status:"blocked",blockingIssues:["Explicit confirmation is required to delete project metadata"]});
      try{return response(deleteProjectMetadata(id),{warnings:["Only project metadata was removed; generated artifacts, imported copies and original source files were preserved."]});}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    validate: (raw:unknown) => {const parsed=configSchema.safeParse(raw);return parsed.success?response(parsed.data):response<null>(null,{status:"blocked",validationErrors:validationErrors(parsed.error.issues)});},
    drafts:{createId:createDraftId,save:(input:unknown)=>{try{return response(saveWizardDraft(input));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
      get:(id:string)=>{try{const draft=getWizardDraft(id);return draft?response(draft):response<null>(null,{status:"failed",blockingIssues:["Draft not found"]});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
      list:()=>response(listWizardDrafts()),remove:(id:string)=>{try{return response(deleteWizardDraft(id));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}}},
    applyVideoTemplate(id: string, templateId: string, version?: number, overrides: Record<string, unknown> = {}) {
      const config = getConfig(id);
      const base = resolveVideoTemplateWithOverrides(templateId, version, overrides);
      config.videoTemplate = {templateId: base.id, version: base.version, overrides};
      config.fps = base.frameRate;
      writeJson(configPath(id), config);
      return response({projectId: id, videoTemplate: base, pinnedVersion: `${base.id}@${base.version}`,
        preservedInputs: ["audio", "transcription", "script", "storyboard", "visual-assets", "narration"],
        invalidatedOutputs: ["timeline", "composition", "preview", "quality", "final", "production-package"]},
      {warnings: ["Compatible storyboard and visual assets are retained. If the new storyboard instructions require different scene content, regenerate storyboard or selected visuals explicitly."],
        availableActions: ["render preview", "review preview", "approve final render"]});
    },
    async renderPreview(id: string, format?: "youtube" | "shorts", options: {signal?: AbortSignal} = {}) {
      const config = getConfig(id);
      const template = resolveVideoTemplateWithOverrides(config.videoTemplate.templateId, config.videoTemplate.version, config.videoTemplate.overrides);
      const selectedFormat = format ?? (template.defaultAspectRatio === "9:16" ? "shorts" : "youtube");
      return production.runStage(config, selectedFormat, "preview", options);
    },
  };
  const localFiles={
    roots:()=>response(browseLocalFiles()),
    browse:(path?:string,filter?:"all"|"audio"|"images"|"script"|"prompts"|"video")=>{try{return response(browseLocalFiles(path,filter));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    readText:(path:string,filter?:"script"|"prompts")=>{try{return response(readLocalText(path,filter));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    inspect:(path:string,filter?:"all"|"audio"|"images"|"script"|"prompts"|"video")=>{try{const base=inspectLocalFile(path,filter);const audio=filter==="audio"?inspectAudioFile(base.path):undefined;return response({...base,...(audio?{audio}:{})},{status:audio&&!audio.valid?"blocked":"completed",blockingIssues:audio&&!audio.valid?[audio.error??"Invalid audio file"]:[]});}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const silenceEditor={
    analyze:async(raw:unknown)=>{try{const analysis=await analyzeSilence(raw,(file,mediaType)=>inspectLocalFile(file,mediaType).path);return response({...analysis,analysisId:analysis.id},{generatedOutputs:[]});}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    remove:async(raw:unknown)=>{try{const result=await removeSilence(raw);return response(result,{generatedOutputs:[{type:result.mediaType==="video"?"edited-video":"edited-audio",path:result.output,status:"available"}]});}
      catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const videoTemplates = {
    list: () => { const store = new VideoTemplateStore(); try { return response(store.list()); } finally { store.close(); } },
    versions: (id:string) => { const store = new VideoTemplateStore(); try { return response(store.versions(id)); } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); } finally { store.close(); } },
    get: (id: string, version?: number) => { const store = new VideoTemplateStore(); try { const value = store.get(id, version); return value ? response(value) : response<null>(null, {status:"failed",blockingIssues:[`Video template not found: ${id}`]}); } finally { store.close(); } },
    validate: (template: unknown) => { const parsed = videoTemplateSchema.safeParse(template); return parsed.success ? response(parsed.data)
      : response<null>(null,{status:"blocked",validationErrors:validationErrors(parsed.error.issues)}); },
    create: (template: unknown) => { const store = new VideoTemplateStore(); try { return response(store.create(template)); } finally { store.close(); } },
    update: (id: string, changes: unknown) => { const store = new VideoTemplateStore(); try { return response(store.update(id, changes)); } finally { store.close(); } },
    duplicate: (id: string, newId: string, name: string) => { const store = new VideoTemplateStore(); try { return response(store.duplicate(id,newId,name)); } finally { store.close(); } },
    delete: (id: string) => { const store = new VideoTemplateStore(); try { store.delete(id); return response({id,deleted:true}); } finally { store.close(); } },
    import: (template: unknown) => { const store = new VideoTemplateStore(); try { return response(store.import(template)); } finally { store.close(); } },
    export: (id: string, version?: number) => { const store = new VideoTemplateStore(); try { return response(store.export(id,version)); } finally { store.close(); } },
    presets: () => response(videoTemplatePresets.map(({id,name,version,category,defaultAspectRatio,layout})=>({id,name,version,category,defaultAspectRatio,layout}))),
  };
  const templates = {
    list: (options:{includeArchived?:boolean}={}) => { const store = new ScriptTemplateStore(); try { return response(store.list(options)); } finally { store.close(); } },
    versions: (id:string) => { const store = new ScriptTemplateStore(); try { return response(store.versions(id)); } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); } finally { store.close(); } },
    get: (id: string, version?: number, includeArchived=false) => { const store = new ScriptTemplateStore(); try { const value = store.get(id, version, includeArchived); return value ? response(value) : response<null>(null, {status: "failed", blockingIssues: [`Template not found: ${id}`]}); } finally { store.close(); } },
    validate: (template: unknown) => { const parsed = scriptTemplateSchema.safeParse(template); return parsed.success ? response(parsed.data)
      : response<null>(null, {status: "blocked", validationErrors: validationErrors(parsed.error.issues)}); },
    create: (template: unknown) => { const store = new ScriptTemplateStore(); try { return response(store.create(template)); } finally { store.close(); } },
    update: (id: string, changes: unknown) => { const store = new ScriptTemplateStore(); try { return response(store.update(id, changes)); } finally { store.close(); } },
    reviseFromVersion: (id:string, version:number) => { const store = new ScriptTemplateStore(); try { return response(store.reviseFromVersion(id,version)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } finally { store.close(); } },
    duplicate: (id: string, newId: string, name: string) => { const store = new ScriptTemplateStore(); try { return response(store.duplicate(id, newId, name)); } finally { store.close(); } },
    delete: (id: string) => { const store = new ScriptTemplateStore(); try { store.delete(id); return response({id, deleted: true}); } finally { store.close(); } },
    restore: (id:string) => { const store = new ScriptTemplateStore(); try { return response(store.restore(id)); } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); } finally { store.close(); } },
    import: (template: unknown) => { const store = new ScriptTemplateStore(); try { return response(store.import(template)); } finally { store.close(); } },
    export: (id: string, version?: number) => { const store = new ScriptTemplateStore(); try { return response(store.export(id, version)); } finally { store.close(); } },
  };
  const artifacts = {
    list: (projectId: string) => response(readArtifactRegistry(projectId).artifacts),
    import: (projectId: string, type: ArtifactType, path: string) => response(importUserArtifact(projectId, type, path)),
    sync: (projectId: string, format: "youtube" | "shorts") => response(syncProjectArtifacts(projectId, format)),
  };
  const visualAssets = {
    metadata:()=>response({sourcePolicies:["ImportedAssetsOnly","HybridAssets","GeneratedAssetsOnly"],orderingStrategies:["Sequential","Uniform","Semantic","Manual","Storyboard","Hybrid"],
      imageFormats:["png","jpg","jpeg","webp","bmp","tif","tiff"],videoFormats:["mp4","mov","webm"],defaultPolicy:"ImportedAssetsOnly",
      defaultOrdering:"Hybrid",manifestFormats:["json","csv"],externalAnalysisRequiresAuthorization:true}),
    preflight(input:{files?:string[];directories?:string[];manifestPath?:string;recursive?:boolean;sourcePolicy?:Config["visualSource"]["policy"];ordering?:Config["visualSource"]["ordering"];allowReuse?:boolean;generateGapAssets?:boolean;baseDirectory?:string}) {
      try {
        const manifest=input.manifestPath?readVisualManifest(input.manifestPath):undefined;
        const resolved=prepareVisualImport({...input,manifest});
        return response({...summarizeVisualImport(resolved),manifest:resolved});
      } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); }
    },
    import(projectId:string,input:{files?:string[];directories?:string[];manifestPath?:string;recursive?:boolean;sourcePolicy?:Config["visualSource"]["policy"];ordering?:Config["visualSource"]["ordering"];allowReuse?:boolean;generateGapAssets?:boolean;baseDirectory?:string}) {
      try {
        const config=getConfig(projectId);
        const manifest=input.manifestPath?readVisualManifest(input.manifestPath):undefined;
        const resolved=prepareVisualImport({...input,manifest});
        if(!resolved.assets.length&&resolved.sourcePolicy!=="GeneratedAssetsOnly"&&!(resolved.sourcePolicy==="HybridAssets"&&resolved.generateGapAssets)) throw new Error("No usable imported visual assets were found");
        if(resolved.invalidFiles.length&&resolved.sourcePolicy==="ImportedAssetsOnly") throw new Error("ImportedAssetsOnly cannot proceed with invalid files: "+resolved.invalidFiles.map(({path,error})=>`${path}: ${error}`).join("; "));
        const directory=join(projectState(projectId),"inputs");mkdirSync(directory,{recursive:true});
        const path=join(directory,`visual-import-${fingerprint(resolved)}.json`);writeJson(path,resolved);
        config.inputs.visualManifest=path;config.visualSource={...config.visualSource,policy:resolved.sourcePolicy,ordering:resolved.ordering,
          allowReuse:resolved.allowReuse,generateGapAssets:resolved.generateGapAssets};
        writeJson(configPath(projectId),config);
        return response({projectId,path,summary:summarizeVisualImport(resolved),manifest:resolved},{warnings:resolved.warnings,
          generatedOutputs:[{type:"visual-import-manifest",path,status:"available"}]});
      } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); }
    },
    validate(input:{files?:string[];directories?:string[];manifestPath?:string;recursive?:boolean;sourcePolicy?:Config["visualSource"]["policy"];ordering?:Config["visualSource"]["ordering"];allowReuse?:boolean;generateGapAssets?:boolean;baseDirectory?:string}){
      return visualAssets.preflight(input);
    },
    replace(projectId:string,input:{files?:string[];directories?:string[];manifestPath?:string;recursive?:boolean;sourcePolicy?:Config["visualSource"]["policy"];ordering?:Config["visualSource"]["ordering"];allowReuse?:boolean;generateGapAssets?:boolean;baseDirectory?:string}){
      return visualAssets.import(projectId,input);
    },
    get(projectId:string) { try {const config=getConfig(projectId);if(!config.inputs.visualManifest)throw new Error("Project has no imported visual manifest");return response(visualImportManifestSchema.parse(JSON.parse(readFileSync(config.inputs.visualManifest,"utf8"))));}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});} },
    analyze(projectId:string){
      try{
        const config=getConfig(projectId);if(!config.inputs.visualManifest)throw new Error("Import visual assets before requesting metadata analysis");
        const manifest=visualImportManifestSchema.parse(JSON.parse(readFileSync(config.inputs.visualManifest,"utf8")));
        const directory=join(projectState(projectId),"visual-analysis");mkdirSync(directory,{recursive:true});
        const cachePath=join(directory,`${fingerprint({hashes:manifest.assets.map(({sha256})=>sha256),topic:config.topic,analysis:"metadata-only-v1"})}.json`);
        if(existsSync(cachePath))return response({path:cachePath,analysis:JSON.parse(readFileSync(cachePath,"utf8")),cached:true});
        const analysis=analyzeVisualMetadata(manifest,config.topic);writeJson(cachePath,analysis);
        return response({path:cachePath,analysis,cached:false},{generatedOutputs:[{type:"visual-analysis",path:cachePath,status:"available"}],
          warnings:["Analysis uses only filenames, user descriptions and user tags; no image contents were uploaded or visually inferred."]});
      }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}
    },
    exportTimeline(projectId:string,format:"youtube"|"shorts"="youtube") {
      const path=join(workspace,"out",projectId,"phase2","visual-timeline.json");
      if(!existsSync(path))return response<null>(null,{status:"blocked",blockingIssues:["Visual timeline is not available; complete storyboard and visual asset planning first"]});
      return response({path,timeline:JSON.parse(readFileSync(path,"utf8")),format});
    },
  };
  const visualPrompts = {
    metadata:()=>response({sourcePolicies:["Automatic","ReviewBeforeGeneration","Manual","Hybrid"],
      importFormats:["txt","md","csv","json"],exportFormats:["txt","md","csv","json"],
      parsingStrategies:["lines","paragraphs","numbered-blocks"],approvalStates:["pending","approved","rejected","locked"],
      globalCompositionPolicies:["exact","append","prepend","merge"]}),
    previewImport:(projectId:string,file:string,parsing?:"lines"|"paragraphs"|"numbered-blocks")=>{
      try{return response(previewVisualPromptImport(file,{projectId,parsing}));}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}
    },
    import:(projectId:string,file:string,options:{parsing?:"lines"|"paragraphs"|"numbered-blocks";policy?:VisualPromptPolicy;replace?:boolean}={})=>{
      try{
        const source=importUserArtifact(projectId,"visual-prompts",file);
        const collection=importVisualPrompts(source.path,{projectId,...options});
        const config=getConfig(projectId);config.inputs.visualPrompts=source.path;config.visualPromptPolicy=options.policy??"Manual";
        config.visualPromptParsing=options.parsing??"lines";writeJson(configPath(projectId),config);
        return response({collection,sourceArtifact:source,path:visualPromptPath(projectId)},{generatedOutputs:[{type:"visual-prompts",path:visualPromptPath(projectId),status:"available"}]});
      }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}
    },
    list:(projectId:string)=>{const value=loadVisualPrompts(projectId);return value?response(value):response<null>(null,{status:"blocked",blockingIssues:["Project has no visual prompt collection"]});},
    show:(projectId:string,id:string)=>{const value=loadVisualPrompts(projectId);const prompt=value?.prompts.find(({id:promptId})=>promptId===id);
      return prompt?response(prompt):response<null>(null,{status:"blocked",blockingIssues:["Visual prompt was not found"]});},
    edit:(projectId:string,id:string,change:{positive?:string;negative?:string;generationSettings?:Record<string,unknown>})=>{
      try{return response(editVisualPrompt(projectId,id,change));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}
    },
    reorder:(projectId:string,ids:string[])=>{try{const collection=loadVisualPrompts(projectId);if(!collection)throw new Error("Project has no visual prompt collection");
      if(ids.length!==collection.prompts.length||new Set(ids).size!==ids.length||ids.some((id)=>!collection.prompts.some((prompt)=>prompt.id===id)))throw new Error("Reorder must contain every prompt ID exactly once");
      collection.prompts=ids.map((id,index)=>({...collection.prompts.find((prompt)=>prompt.id===id)!,order:index+1,updatedAt:new Date().toISOString()}));
      collection.updatedAt=new Date().toISOString();return response(saveVisualPrompts(collection));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    approve:(projectId:string,ids:string[]=[])=>{try{return response(setVisualPromptStatus(projectId,ids,"approved"));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    reject:(projectId:string,ids:string[]=[])=>{try{return response(setVisualPromptStatus(projectId,ids,"rejected"));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    lock:(projectId:string,ids:string[]=[])=>{try{return response(setVisualPromptStatus(projectId,ids,"locked"));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    unlock:(projectId:string,ids:string[])=>{try{return response(setVisualPromptStatus(projectId,ids,"pending"));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    export:(projectId:string,file:string,filter:{ids?:string[];status?:"approved"|"pending"|"rejected";clean?:boolean}={})=>{
      try{const collection=loadVisualPrompts(projectId);if(!collection)throw new Error("Project has no visual prompt collection");return response(exportVisualPrompts(collection,file,filter));}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}
    },
    configure:(projectId:string,policy:VisualPromptPolicy)=>{try{const config=getConfig(projectId);config.visualPromptPolicy=policy;writeJson(configPath(projectId),config);
      return response({projectId,policy,collection:loadVisualPrompts(projectId)});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const subtitles = {
    metadata:()=>response({transcriptionProfiles:["fast","balanced","high-accuracy","custom"],presets:["disabled","external-only","classic","documentary","accessible","dynamic","shorts","custom"],
      supportedExports:["SRT","VTT"],normalization:"UTF-8 NFC",llmCorrectionRequiresExplicitFreeTierAuthorization:true}),
    validateFont:(family:string)=>response({family,available:resolveLocalFont(family).available}),
    listPresets:()=>{const store=new SubtitlePresetStore();try{return response(store.list());}finally{store.close();}},
    versions:(id:string)=>{const store=new SubtitlePresetStore();try{return response(store.versions(id));}finally{store.close();}},
    showPreset:(id:string,version?:number)=>{const store=new SubtitlePresetStore();try{const preset=store.get(id,version);return preset?response(preset):response<null>(null,{status:"blocked",blockingIssues:[`Subtitle preset not found: ${id}`]});}finally{store.close();}},
    createPreset:(input:SubtitlePresetInput)=>{const store=new SubtitlePresetStore();try{return response(store.create(input));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    duplicatePreset:(id:string,newId:string,name?:string)=>{const store=new SubtitlePresetStore();try{return response(store.duplicate(id,newId,name));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    updatePreset:(id:string,input:Partial<SubtitlePresetInput>)=>{const store=new SubtitlePresetStore();try{return response(store.update(id,input));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    exportPreset:(id:string,version?:number)=>{const store=new SubtitlePresetStore();try{return response(store.export(id,version));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    importPreset:(input:unknown)=>{const store=new SubtitlePresetStore();try{return response(store.import(input));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    applyPreset:(projectId:string,id:string,version?:number)=>{const config=getConfig(projectId);const store=new SubtitlePresetStore();try{const preset=store.get(id,version);if(!preset)throw new Error(`Subtitle preset not found: ${id}`);
      config.captions.presetId=preset.id;config.captions.presetVersion=preset.version;writeJson(configPath(projectId),config);
      return response({projectId,preset:{id:preset.id,version:preset.version},availableActions:["regenerate subtitles","rerender preview"]});
    }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    analyze:(file:string,presetId="documentary",version?:number)=>{const store=new SubtitlePresetStore();try{const preset=store.get(presetId,version);if(!preset)throw new Error(`Subtitle preset not found: ${presetId}`);return response(analyzeSubtitleFile(file,preset));}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    repairFromAudio:(projectId:string)=>{
      let cache:Store|undefined;
      try{
        const config=getConfig(projectId);if(!config.inputs.narrationAudio)throw new Error("Subtitle repair requires the project's original narration audio input");
        cache=new Store(join(workspace,".studio",projectId),"phase2");const prepared=prepareImportedAudio(cache,config);
        const transcription=transcribeAudio(prepared.file,config.audioProduction.transcriptionLanguage,
          config.audioProduction.transcriptionProfile,config.audioProduction.transcriptionBeamSize);
        const quality=assessTranscription(transcription.text,transcription.words,transcription.durationMs??prepared.seconds*1000);
        if(quality.status==="invalid")throw new Error(`Local Faster Whisper output failed quality validation: ${quality.issueCodes.join(", ")}`);
        const presets=new SubtitlePresetStore();let preset;try{preset=presets.get(config.captions.presetId,config.captions.presetVersion);}finally{presets.close();}
        if(!preset)throw new Error(`Pinned subtitle preset ${config.captions.presetId}@${config.captions.presetVersion} is unavailable`);
        const cues=segmentSubtitleWords(transcription.words,preset,transcription.durationMs??prepared.seconds*1000);
        const cueQuality=validateSubtitleCues(cues,transcription.durationMs??prepared.seconds*1000,preset);
        if(!cueQuality.passed)throw new Error("Repaired subtitle cues failed timing validation: "+cueQuality.problems.join(", "));
        const revision=fingerprint({projectId,audio:prepared.source.sha256,transcription,captionPreset:[preset.id,preset.version]}).slice(0,16);
        const directory=join(projectState(projectId),"subtitle-revisions",revision);mkdirSync(directory,{recursive:true});
        const transcriptFile=join(directory,"transcription.json"),srtFile=join(directory,"subtitles.srt"),vttFile=join(directory,"subtitles.vtt");
        writeJson(transcriptFile,transcription);writeSrt(cues,transcription.durationMs??prepared.seconds*1000,srtFile);
        const stamp=(ms:number)=>{const hours=Math.floor(ms/3_600_000),minutes=Math.floor(ms%3_600_000/60_000),seconds=Math.floor(ms%60_000/1000),millis=Math.floor(ms%1000);
          return `${String(hours).padStart(2,"0")}:${String(minutes).padStart(2,"0")}:${String(seconds).padStart(2,"0")}.${String(millis).padStart(3,"0")}`;};
        writeFileSync(vttFile,"WEBVTT\n\n"+cues.map(({startMs,endMs,text})=>`${stamp(startMs)} --> ${stamp(endMs)}\n${text}`).join("\n\n")+"\n","utf8");
        const oldTranscript=join(workspace,"out",projectId,"phase2","transcription.json");
        const report={projectId,revision,sourceAudio:{path:config.inputs.narrationAudio,sha256:hashFile(config.inputs.narrationAudio)},
          priorTranscript:existsSync(oldTranscript)?{path:oldTranscript,sha256:hashFile(oldTranscript)}:null,
          repairedTranscript:{path:transcriptFile,sha256:hashFile(transcriptFile)},subtitles:{srt:{path:srtFile,sha256:hashFile(srtFile)},vtt:{path:vttFile,sha256:hashFile(vttFile)}},
          profile:config.audioProduction.transcriptionProfile,language:transcription.language,durationMs:transcription.durationMs,
          words:transcription.words.length,cues:cues.length,unicode:quality,readability:cueQuality,preset:{id:preset.id,version:preset.version},
          generatedAt:new Date().toISOString(),providers:{fasterWhisper:"local",llm:0,tts:0,comfyui:0,externalApis:0},
          originalOutputsPreserved:true,fullVideoRenderPerformed:false};
        const reportFile=join(directory,"subtitle-repair-report.json");writeJson(reportFile,report);
        return response(report,{generatedOutputs:[transcriptFile,srtFile,vttFile,reportFile].map((path)=>({type:"subtitle-revision",path,status:"available"})),
          warnings:quality.status==="warning"?quality.issueCodes:[]});
      }catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}
      finally{cache?.close();}
    },
    validatePreset:(input:unknown)=>{const parsed=subtitlePresetSchema.safeParse(input);return parsed.success?response(parsed.data):response<null>(null,{status:"blocked",validationErrors:validationErrors(parsed.error.issues)});},
  };
  const timelineStudio = {
    get:(projectId:string)=>{try{const file=join(workspace,"out",safeId.parse(projectId),"phase2","manifest.json");if(!existsSync(file))throw new Error("Render timeline is not available yet; generate the project preview inputs first");const manifest=JSON.parse(readFileSync(file,"utf8")) as import("../../model.ts").Manifest;return response({manifest,edits:readTimelineEdits(projectId)??null});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    save:(projectId:string,input:unknown)=>{try{safeId.parse(projectId);const file=join(workspace,"out",projectId,"phase2","manifest.json");if(!existsSync(file))throw new Error("Render timeline is not available yet");const manifest=JSON.parse(readFileSync(file,"utf8")) as import("../../model.ts").Manifest;const edits=validateTimelineEdits(manifest,input);persistTimelineEdits(manifest,edits);return response({projectId,edits,invalidatedOutputs:["timeline","composition","preview-video","quality-report","final-video","production-package"],availableActions:["review edits","render preview"]},{warnings:["Edits are saved as a project-local revision and enter the existing Remotion graph when timeline/render stages are resumed."]});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  type AudioCandidate = {index: number; audio: Extract<ReturnType<typeof inspectAudioFile>, {valid: true}>; item?: ReturnType<typeof batchItemSchema.parse>;
    scriptPath?: string; scriptCandidates: string[]; scriptAmbiguous: boolean; scriptError?: string; projectId: string;
    topic: string; config?: Config; outputs: OutputTarget[]; plan?: ReturnType<typeof planProduction>; duplicateOf?: string; collisionDisambiguated?: boolean;
    visualDirectory?:string;visualManifestPath?:string};
  const inspectAudioBatch = (input: AudioBatchInput) => {
    const baseDirectory = resolve(input.baseDirectory ?? process.cwd());
    const itemRows = (input.items ?? []).map((raw, index) => {
      try {
        const item = batchItemSchema.parse(raw);
        const path = item.audio ? resolve(baseDirectory, item.audio) : undefined;
        if (!path && !item.projectId) throw new Error("An audio batch item requires audio path or an existing projectId");
        const existingConfig = item.projectId&&existsSync(configPath(item.projectId)) ? getConfig(item.projectId) : undefined;
        const existingAudio = existingConfig?.inputs.narrationAudio;
        return {index, item, path: path ?? existingAudio, existingConfig};
      } catch (error) { return {index, error: error instanceof Error ? error.message : String(error)}; }
    });
    const itemByPath = new Map<string, ReturnType<typeof batchItemSchema.parse>>();
    const projectByPath = new Map<string, Config>();
    const exactPathDuplicates: {path: string; duplicateOf: string; projectId?: string; reason: "batch-content" | "existing-project"}[] = [];
    const fileItems = itemRows.flatMap((row) => {
      if ("error" in row || !row.path) return [];
      const path = resolve(row.path);
      if (itemByPath.has(path)) {
        exactPathDuplicates.push({path, duplicateOf: path, reason: "batch-content"});
        return [];
      }
      itemByPath.set(path, row.item);
      if (row.existingConfig) projectByPath.set(path, row.existingConfig);
      return [path];
    });
    const discovery = collectAudioPaths({files: [...(input.files ?? []), ...fileItems], directories: input.directories,
      recursive: input.recursive, baseDirectory});
    const rawDefaults = input.defaults && typeof input.defaults === "object" && !Array.isArray(input.defaults)
      ? input.defaults as Record<string, unknown> : {};
    const rawProviders = rawDefaults.providers && typeof rawDefaults.providers === "object" && !Array.isArray(rawDefaults.providers)
      ? rawDefaults.providers as Record<string, unknown> : {};
    const defaults = batchDefaultsSchema.parse({...rawDefaults,
      visualProvider: rawDefaults.visualProvider ?? "comfyui",
      audioProcessingPreset: rawDefaults.audioProcessingPreset ?? "original",
      providers: {...rawProviders, image: rawProviders.image ?? "comfyui", transcription: rawProviders.transcription ?? "faster-whisper"}});
    const projectAmbiguities=new Set<string>();
    const projectAmbiguityIssues:{path:string;error:string}[]=[];
    if(input.projectDirectories){
      const byDirectory=new Map<string,string[]>();
      for(const path of discovery.files){const directory=resolve(path,"..");byDirectory.set(directory,[...(byDirectory.get(directory)??[]),path]);}
      for(const [directory,paths] of byDirectory)if(paths.length>1){projectAmbiguities.add(directory);projectAmbiguityIssues.push({path:directory,error:`Ambiguous project folder contains ${paths.length} narration candidates; provide a per-project manifest selecting one file.`});}
    }
    const inspected = discovery.files.filter((path)=>!projectAmbiguities.has(resolve(path,".."))).map((path) => ({path, audio: inspectAudioFile(path), item: itemByPath.get(path), existingConfig: projectByPath.get(path)}));
    const seen = new Map<string, string>();
    const existingAudioHashes = new Map<string, string>();
    for (const project of listProjects()) {
      for (const artifact of readArtifactRegistry(project.id).artifacts) {
        if (artifact.type === "source-audio" && artifact.generationStatus === "available") existingAudioHashes.set(artifact.contentHash, project.id);
      }
    }
    const candidates: AudioCandidate[] = [];
    const duplicates = [...exactPathDuplicates];
    const warnings: string[] = [];
    const invalidFiles: {path: string; error: string}[] = discovery.ignored.map((path) => ({path, error: "Unsupported or unavailable audio source"}));
    invalidFiles.push(...projectAmbiguityIssues);
    itemRows.forEach((row) => { if ("error" in row) invalidFiles.push({path: `manifest item ${row.index + 1}`, error: row.error ?? "Invalid audio manifest item"});
      else if (!row.path) invalidFiles.push({path: `manifest item ${row.index + 1}`, error: `Project ${row.item.projectId ?? "(unknown)"} has no imported audio file`}); });
    let index = 0;
    for (const entry of inspected) {
      index++;
      if (!entry.audio.valid) { invalidFiles.push({path: entry.path, error: entry.audio.error}); continue; }
      const previous = seen.get(entry.audio.sha256);
      if (previous) { duplicates.push({path: entry.path, duplicateOf: previous, reason: "batch-content"}); continue; }
      seen.set(entry.audio.sha256, entry.path);
      const existingProject = entry.existingConfig;
      const alreadyImported = existingAudioHashes.get(entry.audio.sha256);
      if (alreadyImported && (!existingProject || alreadyImported !== existingProject.id)) {
        duplicates.push({path: entry.path, duplicateOf: alreadyImported, projectId: alreadyImported, reason: "existing-project"}); continue;
      }
      const item = entry.item;
      if (existingProject?.inputs.narrationAudio && hashFile(existingProject.inputs.narrationAudio) !== entry.audio.sha256) {
        invalidFiles.push({path: entry.path, error: `Audio content differs from the audio already assigned to project ${existingProject.id}`}); continue;
      }
      const companion = matchCompanionScript(entry.path, item?.script, baseDirectory);
      const scriptPath = companion.scriptPath;
      let scriptError: string | undefined;
      if (companion.ambiguous) warnings.push(`Ambiguous companion scripts for ${entry.path}: ${companion.candidates.join(", ")}`);
      if (scriptPath) {
        if (!existsSync(scriptPath)) scriptError = `Companion script not found: ${scriptPath}`;
        else try {
          const content = readFileSync(scriptPath, "utf8");
          if (extname(scriptPath).toLocaleLowerCase() === ".json") structuredScriptToMarkdown(content);
          else if (!content.trim()) scriptError = `Companion script is empty: ${scriptPath}`;
        } catch (error) { scriptError = error instanceof Error ? error.message : String(error); }
      }
      if (scriptError) { invalidFiles.push({path: entry.path, error: scriptError}); continue; }
      const topic = (item?.topic ?? basename(entry.path, extname(entry.path)).replace(/[._-]+/gu, " ").replace(/\s+/gu, " ").trim()).slice(0, 110);
      const slug = topic.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 42) || "recording";
      let projectId = existingProject?.id ?? item?.projectId ?? item?.id ?? safeId.parse(`audio-${slug}-${entry.audio.sha256.slice(0, 8)}`);
      let collisionDisambiguated = false;
      if (!existingProject && existsSync(configPath(projectId))) {
        if (item?.projectId || item?.id) { invalidFiles.push({path: entry.path, error: `Project already exists and will not be overwritten: ${projectId}`}); continue; }
        const stem = projectId.slice(0, 54);
        let suffix = 2;
        while (existsSync(configPath(projectId))) projectId = safeId.parse(`${stem}-${suffix++}`);
        collisionDisambiguated = true;
        warnings.push(`Project identifier collision for ${entry.path}; assigned ${projectId} without replacing the existing project.`);
      }
      const duration = Math.min(900, Math.max(20, Math.round(item?.duration ??
        (rawDefaults.duration === undefined ? entry.audio.durationSeconds : defaults.duration ?? entry.audio.durationSeconds))));
      const baseConfig = existingProject ?? configSchema.parse({id: projectId, topic: topic || `Recording ${index}`, language: item?.language ?? defaults.language ?? "pt",
        duration, providers: {image: "comfyui", transcription: "faster-whisper"}});
      const resolvedItem = batchItemSchema.parse({...item, projectId, topic, audio: entry.path,
        ...(scriptPath ? {script: scriptPath} : {}), duration});
      const resolved = resolveBatchConfig(baseConfig, resolvedItem, defaults);
      const projectDirectory=resolve(entry.path,"..");
      const imageDirectory=join(projectDirectory,"images");
      const visualManifestCandidates=[join(projectDirectory,"visual-manifest.json"),join(projectDirectory,"visual-assets.json"),join(imageDirectory,"manifest.json")];
      const visualManifestPath=visualManifestCandidates.find((path)=>existsSync(path));
      const visualDirectory=existsSync(imageDirectory)?imageDirectory:undefined;
      resolved.id = projectId;
      resolved.inputs.narrationAudio = entry.path;
      if (scriptPath) resolved.inputs.script = scriptPath;
      if(visualDirectory||visualManifestPath)resolved.visualSource.policy="ImportedAssetsOnly";
      const outputs = item?.outputs ?? defaults.outputs;
      const plan = planProduction(resolved, outputs, {audio: entry.path, ...(scriptPath ? {script: scriptPath} : {}),
        ...(visualDirectory?{imageDirectories:[visualDirectory],visualAssetPolicy:"ImportedAssetsOnly" as const}:{}),
        ...(visualManifestPath?{visualManifestPath,visualAssetPolicy:"ImportedAssetsOnly" as const}:{})},
        existingProject ? availableArtifactTypes(projectId) : []);
      candidates.push({index, audio: entry.audio, item, scriptPath, scriptCandidates: companion.candidates,
        scriptAmbiguous: companion.ambiguous, projectId, topic: resolved.topic, config: resolved, outputs, plan,
        collisionDisambiguated,...(visualDirectory?{visualDirectory}:{}),...(visualManifestPath?{visualManifestPath}:{})});
    }
    for (const row of itemRows) {
      if (!("error" in row) && row.path && !inspected.some((entry) => entry.path === resolve(row.path!))) {
        invalidFiles.push({path: row.path, error: "Manifest audio file uses an unsupported extension or was not discovered"});
      }
    }
    const seconds = candidates.reduce((total, candidate) => total + candidate.audio.durationSeconds, 0);
    const sceneEstimate = candidates.reduce((total, candidate) => total + Math.ceil(candidate.audio.durationSeconds /
      candidate.config!.audioProduction.visualTargetSeconds), 0);
    const importedVisualCount=candidates.reduce((total,candidate)=>total+(candidate.visualDirectory?collectVisualPaths({directories:[candidate.visualDirectory],baseDirectory:candidate.visualDirectory}).files.length:
      candidate.visualManifestPath?Number((candidate.plan?.localProcessing.visualAssetCount??0)):0),0);
    const visualTargeted = candidates.some(({outputs}) => outputs.some((target) => ["visual-assets", "preview-video", "final-video", "production-package"].includes(target)));
    const imageCount = visualTargeted ? candidates.reduce((total,candidate)=>{
      const policy=candidate.config?.visualSource.policy??"GeneratedAssetsOnly";
      const generate=policy==="GeneratedAssetsOnly"||policy==="HybridAssets"&&candidate.config?.visualSource.generateGapAssets;
      return total+(generate?Math.max(0,Math.ceil(candidate.audio.durationSeconds/(candidate.config?.audioProduction.visualTargetSeconds??8))-
        (policy==="HybridAssets"? (candidate.visualDirectory?collectVisualPaths({directories:[candidate.visualDirectory]}).files.length:0):0)):0);
    },0) : 0;
    const llmRequests = candidates.flatMap(({plan}) => plan?.estimatedApiUsage ?? []).filter(({provider}) => provider === "gemini" || provider === "ollama")
      .reduce((total, row) => total + row.requests, 0);
    const sourceBytes = inspected.filter(({audio}) => audio.valid).reduce((sum, entry) => sum + (entry.audio.valid ? entry.audio.sizeBytes : 0), 0);
    const estimatedStorageBytes = {sourceAudioActualBytes: sourceBytes,
      generatedMediaMinimumBytes: sourceBytes + imageCount * 2_000_000 + Math.ceil(seconds / 60) * 2_000_000,
      generatedMediaMaximumBytes: sourceBytes + imageCount * 8_000_000 + Math.ceil(seconds / 60) * 12_000_000,
      basis: "Planning range: 2–8 MB per still image and 2–12 MB per rendered video minute; actual codecs, image formats and effects vary."};
    return {baseDirectory, defaults, candidates, invalidFiles, duplicates, warnings, inspected, seconds, sceneEstimate, imageCount, llmRequests,
      estimatedStorageBytes, preflight: {detectedAudioFiles: discovery.files.length + invalidFiles.filter(({error}) => error.includes("extension")).length,
        detectedImageFiles:importedVisualCount,
        validFiles: inspected.filter(({audio}) => audio.valid).length, uniqueProductionJobs: candidates.length,
        duplicateFiles: duplicates.length, matchingScripts: candidates.filter(({scriptPath}) => Boolean(scriptPath)).length,
        ambiguousCompanionScripts: candidates.filter(({scriptAmbiguous}) => scriptAmbiguous).length,
        invalidFiles, duplicates, warnings, totalNarrationDurationSeconds: seconds,
        totalNarrationDurationFormatted: `${Math.floor(seconds / 60)}m ${(seconds % 60).toFixed(0)}s`, estimatedVisualScenes: sceneEstimate,
        estimatedImageGenerationWorkload: imageCount, estimatedLlmRequests: llmRequests, estimatedStorageBytes,
        requiredProviders: [...new Set(candidates.flatMap(({plan}) => plan?.requiredProviders ?? []))],
        blockingConfigurationIssues: [...new Set(candidates.flatMap(({plan}) => plan?.missingDependencies ?? []))],
        jobs: candidates.map(({index, audio, item, scriptPath, scriptCandidates, scriptAmbiguous, projectId, topic, outputs, plan, collisionDisambiguated}) => ({
          index, projectId, topic, audioPath: audio.path, audio: {durationSeconds: audio.durationSeconds, container: audio.container,
            codec: audio.codec, sampleRate: audio.sampleRate, channels: audio.channels, sizeBytes: audio.sizeBytes, sha256: audio.sha256},
          mode: scriptPath ? "script-and-audio-to-video" : "audio-to-video", scriptPath, companionCandidates: scriptCandidates,
          companionAmbiguous: scriptAmbiguous, existingProjectId: item?.projectId, collisionDisambiguated,
          outputs, visualDirectory:candidates.find((candidate)=>candidate.index===index)?.visualDirectory,
          visualSourcePolicy:candidates.find((candidate)=>candidate.index===index)?.config?.visualSource.policy,
          estimatedVisualScenes: Math.ceil(audio.durationSeconds / (candidates.find((candidate) => candidate.index === index)?.config?.audioProduction.visualTargetSeconds ?? 8)),
          requiredProviders: plan?.requiredProviders ?? [], estimatedApiUsage: plan?.estimatedApiUsage ?? [], blockingConfigurationIssues: plan?.missingDependencies ?? []}))}};
  };
  const batches = {
    validateItem: (input: unknown) => { const parsed = batchItemSchema.safeParse(input); return parsed.success ? response(parsed.data) : response<null>(null, {status: "blocked", validationErrors: validationErrors(parsed.error.issues)}); },
    validateDefaults: (input: unknown): ApplicationResponse<BatchDefaults | null> => { const parsed = batchDefaultsSchema.safeParse(input); return parsed.success ? response(parsed.data) : response<BatchDefaults | null>(null, {status: "blocked", validationErrors: validationErrors(parsed.error.issues)}); },
    parse: (text: string, filename?: string) => response(parseBatchInput(text, filename)),
    preflightAudio: (input: AudioBatchInput) => {
      try { return response(inspectAudioBatch(input).preflight); }
      catch (error) { return response<null>(null, {status: "blocked", blockingIssues: [error instanceof Error ? error.message : String(error)]}); }
    },
    importAudio: (input: AudioBatchInput) => {
      let prepared: ReturnType<typeof inspectAudioBatch>;
      try { prepared = inspectAudioBatch(input); }
      catch (error) { return response<null>(null, {status: "blocked", blockingIssues: [error instanceof Error ? error.message : String(error)]}); }
      const candidates=input.selectedProjectIds===undefined?prepared.candidates:prepared.candidates.filter(({projectId})=>input.selectedProjectIds!.includes(projectId));
      const unmatchedSelection=(input.selectedProjectIds??[]).filter((id)=>!prepared.candidates.some((candidate)=>candidate.projectId===id));
      if(unmatchedSelection.length)return response<null>(null,{status:"blocked",blockingIssues:[`Selected batch items are not valid preflight jobs: ${unmatchedSelection.join(", ")}`]});
      if (!candidates.length) return response({preflight: prepared.preflight, batchId: null, createdJobs: []}, {
        status: "blocked", warnings: prepared.warnings, blockingIssues: ["No unique valid audio jobs are available to import"],
      });
      const batchId = newBatchId();
      const jobs: Omit<BatchJob, "state" | "createdAt" | "updatedAt" | "attempts" | "completedOutputs" | "processingMs">[] = [];
      const importErrors: {path: string; error: string}[] = [];
      for (const candidate of candidates) {
        try {
          let config = candidate.config!;
          const existingProject = candidate.item?.projectId && existsSync(configPath(candidate.item.projectId))
            ? getConfig(candidate.item.projectId) : undefined;
          let audioPath = candidate.audio.path;
          let scriptPath = candidate.scriptPath;
          if (!existingProject) {
            const audioArtifact = importUserArtifact(config.id, "source-audio", candidate.audio.path);
            audioPath = audioArtifact.path;
            if (scriptPath) {
              if (extname(scriptPath).toLocaleLowerCase() === ".json") {
                importUserArtifact(config.id, "script", scriptPath);
                const converted = structuredScriptToMarkdown(readFileSync(scriptPath, "utf8"));
                const directory = join(projectState(config.id), "inputs");
                mkdirSync(directory, {recursive: true});
                const normalized = join(directory, `structured-script-${fingerprint(converted)}.md`);
                if (!existsSync(normalized)) writeFileSync(normalized, converted, "utf8");
                scriptPath = importUserArtifact(config.id, "script", normalized).path;
              } else scriptPath = importUserArtifact(config.id, "script", scriptPath).path;
            }
            config.inputs.narrationAudio = audioPath;
            if (scriptPath) { config.inputs.script = scriptPath; config.inputs.scriptOrigin = "user-provided"; }
            config = createProject(config, workspace).config;
            writeJson(configPath(config.id), config);
          } else {
            config = candidate.config!;
            audioPath = config.inputs.narrationAudio ?? audioPath;
            scriptPath = config.inputs.script ?? scriptPath;
          }
          const jobId = `job-${randomUUID().slice(0, 12)}`;
          const outputs = candidate.outputs;
          const inputPaths = {audio: audioPath, ...(scriptPath ? {script: scriptPath} : {})};
          config.inputs.narrationAudio = audioPath;
          if (scriptPath) { config.inputs.script = scriptPath; config.inputs.scriptOrigin ??= "user-provided"; }
          if(candidate.visualDirectory||candidate.visualManifestPath){
            const importedVisuals=visualAssets.import(config.id,{directories:candidate.visualDirectory?[candidate.visualDirectory]:[],
              ...(candidate.visualManifestPath?{manifestPath:candidate.visualManifestPath}:{}),sourcePolicy:"ImportedAssetsOnly",ordering:"Hybrid"});
            if(!importedVisuals.data)throw new Error(importedVisuals.blockingIssues.join("; ")||"Visual asset import failed");
            const visualInfo=importedVisuals.data as {path:string};config.inputs.visualManifest=visualInfo.path;
            config.visualSource.policy="ImportedAssetsOnly";config.visualSource.ordering="Hybrid";
          }
          const signature = batchFingerprint({audioHash: candidate.audio.sha256,
            scriptHash: scriptPath && existsSync(scriptPath) ? hashFile(scriptPath) : undefined,
            outputs, format: candidate.item?.format ?? prepared.defaults.format, config: {...config, id: ""}});
          jobs.push({id: jobId, batchId, projectId: config.id, topic: config.topic, outputs,
            format: candidate.item?.format ?? prepared.defaults.format, priority: candidate.item?.priority ?? 0,
            approvalPolicy: candidate.item?.approvalPolicy ?? prepared.defaults.approvalPolicy,
            approvalStages: candidate.item?.approvalStages ?? prepared.defaults.approvalStages,
            config, input: inputPaths, fingerprint: signature});
        } catch (error) { importErrors.push({path: candidate.audio.path, error: error instanceof Error ? error.message : String(error)}); }
      }
      if (!jobs.length) return response({preflight: prepared.preflight, batchId: null, createdJobs: [], importErrors}, {
        status: "failed", warnings: prepared.warnings, blockingIssues: ["All valid audio files failed while being imported"],
      });
      const store = new BatchStore();
      try {
        store.create(batchId, prepared.defaults, jobs);
        const result = {batchId, state: "Ready", preflight: prepared.preflight, jobs: store.get(batchId).jobs,
          importErrors, duplicateImportsSkipped: prepared.duplicates};
        return response(result, {status: "completed", warnings: [...prepared.warnings, ...importErrors.map(({path, error}) => `${path}: ${error}`)],
          blockingIssues: prepared.preflight.blockingConfigurationIssues});
      } finally { store.close(); }
    },
    list: () => { const store = new BatchStore(); try { return response(store.list()); } finally { store.close(); } },
    resourceUsage:() => { const store=new BatchStore();try{return response(store.resourceUsage());}finally{store.close();}},
    create: (defaults: unknown, jobs: Omit<BatchJob, "state" | "createdAt" | "updatedAt" | "attempts" | "completedOutputs" | "processingMs">[], batchId = newBatchId(), autoStart=false) => {
      const validated = batchDefaultsSchema.parse(defaults); const store = new BatchStore(); const id = batchId;
      try { store.create(id, validated, jobs,autoStart); return response(store.get(id)); } finally { store.close(); }
    },
    enableRecovery:(id:string)=>{const store=new BatchStore();try{store.get(id);store.enableRecovery(id);return response(true);}finally{store.close();}},
    runnerFailure:(id:string,message:string)=>{const store=new BatchStore();try{store.recordRunnerFailure(id,message);return response(true);}finally{store.close();}},
    get: (id: string) => { const store = new BatchStore(); try { return response(store.get(id)); } finally { store.close(); } },
    errorHistory:(limit=50)=>{const store=new BatchStore();try{const items=store.errorHistory(limit).map((row)=>{const message=(row.error??"").toLowerCase();const category=/quota|rate.?limit|429/u.test(message)?"quota":/credential|unauthori[sz]ed|forbidden|\b401\b|\b403\b/u.test(message)?"authorization":/config|invalid|missing|required/u.test(message)?"configuration":/timeout|econn|connection|unavailable/u.test(message)?"provider":"production";const summaries:Record<string,string>={quota:"Etapa pausada por quota ou limite do provedor.",authorization:"Autorização do provedor precisa ser revisada.",configuration:"Configuração ou entrada da etapa precisa ser revisada.",provider:"Provedor local ou remoto indisponível.",production:"A etapa de produção falhou; consulte o projeto para detalhes."};let stage:string|undefined;try{const progress=row.stageProgress?JSON.parse(row.stageProgress) as {stage?:unknown}:undefined;if(typeof progress?.stage==="string"&&/^[a-z0-9-]{1,80}$/iu.test(progress.stage))stage=progress.stage;}catch{/* malformed progress remains omitted */}return{batchId:row.batchId,jobId:row.jobId,projectId:row.projectId,state:row.state,occurredAt:row.occurredAt,category,message:summaries[category],...(stage?{stage}:{})};});return response({limit,items});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    progress: (id: string, jobId: string, event: {stage: string; state: string; progress?: number; message?: string;telemetry?:RenderProgressTelemetry}) => {
      const store = new BatchStore(); try { return response(store.setProgress(id, jobId, event)); } finally { store.close(); }
    },
    pause: (id: string) => { const store = new BatchStore(); try { store.pause(id); return response(store.get(id)); } finally { store.close(); } },
    resume: (id: string) => { const store = new BatchStore(); try { store.resume(id); return response(store.get(id)); } finally { store.close(); } },
    resumeDueQuotaJobs: (id:string,now=new Date()) => {const store=new BatchStore();try{return response({batchId:id,resumedJobs:store.resumeDueQuotaJobs(id,now),batch:store.get(id)});}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:"Could not resume quota-waiting jobs"]});}finally{store.close();}},
    cancel: (id: string, jobId?: string) => { const store = new BatchStore(); try { store.cancel(id, jobId); return response(store.get(id)); } finally { store.close(); } },
    retryFailed: (id: string, jobId?: string) => { const store = new BatchStore(); try { store.retryFailed(id, jobId); return response(store.get(id)); } finally { store.close(); } },
    prepareRetry:(id:string,jobId:string)=>{const store=new BatchStore();try{store.prepareRetry(id,jobId);return response(store.get(id));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:"Could not prepare retry"]});}finally{store.close();}},
    retryCancelled:(id:string,jobId:string)=>{const store=new BatchStore();try{store.prepareRetry(id,jobId);return response(store.get(id));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:"Could not retry cancelled job"]});}finally{store.close();}},
    acceptShorterScript:(batchId:string,jobId:string)=>{
      const store=new BatchStore();
      try{
        const job=store.jobs(batchId).find(item=>item.id===jobId);if(!job||!(job.state==="Ready"||job.state==="Failed"||job.state==="AwaitingApproval"||job.state==="Paused"||job.state==="Cancelled"))throw new Error("Selecione o trabalho aguardando aprovação do roteiro.");
        const file=join(workspace,"out",job.projectId,"phase2","script.json");if(!existsSync(file))throw new Error("O roteiro estruturado salvo não foi encontrado.");
        const raw=JSON.parse(readFileSync(file,"utf8")) as {sections?:{narration?:string[]}[];project?:{durationAssessment?:{estimatedSeconds?:number;recommendShorterVideo?:boolean}}};
        const estimated=raw.project?.durationAssessment?.estimatedSeconds;if(!raw.project?.durationAssessment?.recommendShorterVideo||!Number.isSafeInteger(estimated)||!raw.sections?.length)throw new Error("O roteiro salvo não contém uma recomendação válida de duração menor.");
        const spoken=raw.sections.map(section=>(section.narration??[]).join(" ")).join("\n\n").trim();if(!spoken)throw new Error("Não foi possível calcular a impressão digital do texto narrado.");
        const approve=(current:Config)=>configSchema.parse({...current,scriptApproval:{shorterDurationSeconds:estimated,scriptDigest:fingerprint(spoken),approvedAt:new Date().toISOString()}});
        const next=approve(job.config);writeJson(configPath(job.projectId),approve(getConfig(job.projectId)));store.updateFailedScriptConfig(batchId,jobId,next);
        if(job.state==="AwaitingApproval")store.prepareRetry(batchId,jobId);
        return response({batchId,jobId,projectId:job.projectId,approvedDurationSeconds:estimated,started:false});
      }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:"Could not record duration approval"]});}finally{store.close();}
    },
    repairOllamaModel:async(batchId:string,jobId:string,model:string)=>{
      const store=new BatchStore();
      try{
        const job=store.jobs(batchId).find(item=>item.id===jobId);
        if(!job||job.state!=="Failed"||job.config.providers.llm!=="ollama")throw new Error("Selecione um trabalho com falha que use Ollama.");
        const inventory=await checkOllama(model,fetch,job.config.providers.ollamaEndpoint);
        if(!inventory.available||!inventory.models.includes(model))throw new Error("O modelo selecionado não está instalado no Ollama configurado.");
        const change=(current:Config)=>configSchema.parse({...current,providers:{...current.providers,model,
          llmTaskRouting:{}}});
        const next=change(job.config);
        const project=change(getConfig(job.projectId));
        writeJson(configPath(job.projectId),project);
        store.updateFailedScriptConfig(batchId,jobId,next);
        return response({projectId:job.projectId,jobId,model});
      }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}
      finally{store.close();}
    },
    repairScript:(batchId:string,jobId:string,raw:unknown)=>{
      const store=new BatchStore();
      try{
        const patch=z.strictObject({templateId:safeId,version:z.number().int().positive(),creatorInformation:z.string().max(4000).default("")}).parse(raw);
        const job=store.jobs(batchId).find(item=>item.id===jobId);
        if(!job||job.state!=="Failed")throw new Error("Selecione um trabalho com falha.");
        if(job.completedOutputs.includes("script"))throw new Error("O roteiro já foi concluído. Use a revisão de roteiro para preservar a versão aprovada.");
        const template=resolveTemplate(patch.templateId,patch.version);
        const change=(current:Config)=>configSchema.parse({...current,scriptTemplate:{...current.scriptTemplate,
          templateId:template.id,version:template.version,creatorInformation:patch.creatorInformation,
          creatorProfileRef:undefined,shareCreatorProfileForScript:false}});
        const next=change(job.config);
        const source=next.inputs.script&&existsSync(next.inputs.script)?readFileSync(next.inputs.script,"utf8"):undefined;
        const issues=templateInputIssues(next,template,source);
        if(issues.length)return response<null>(null,{status:"blocked",blockingIssues:issues});
        const project=change(getConfig(job.projectId));
        writeJson(configPath(job.projectId),project);
        store.updateFailedScriptConfig(batchId,jobId,next);
        return response({projectId:job.projectId,jobId});
      }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}
      finally{store.close();}
    },
    report: (id: string) => { const store = new BatchStore(); try { return response(store.report(id)); } finally { store.close(); } },
    run: async (id: string, worker: Parameters<BatchStore["run"]>[1], maxConcurrency?: number) => {
      const resourceSettings=settingsStore.get().resources;const globalLimit=resourceSettings.maxConcurrentProjects;const store = new BatchStore(); try { const batch=store.get(id);const effectiveLimit=effectiveBatchConcurrency(globalLimit,batch.defaults.maxConcurrentProjects,maxConcurrency);return response(await store.run(id, worker, effectiveLimit,{tts:resourceSettings.maxConcurrentTts,ffmpeg:resourceSettings.maxConcurrentFfmpeg,remotion:resourceSettings.maxConcurrentRemotion})); } finally { store.close(); }
    },
    runProduction: async(id:string) => batches.run(id,async(job)=>{
      for(const target of job.outputs){if(job.completedOutputs.includes(target))continue;
        let lastRenderProgressPersistAt=0;
        const result=await production.runTargets(job.config,job.format,[target],job.input,{onProgress:(event)=>{
          if(event.type==="render-progress"){
            const now=Date.now();if(now-lastRenderProgressPersistAt<5000&&event.telemetry.stage!=="completed"&&event.telemetry.stage!=="failed"&&event.telemetry.stage!=="cancelled")return;
            lastRenderProgressPersistAt=now;batches.progress(id,job.id,{stage:event.stage,state:event.telemetry.stage,
              progress:event.telemetry.progressPercentage/100,message:"Rendering frames",telemetry:event.telemetry});return;
          }
          batches.progress(id,job.id,{stage:event.stage??target,state:event.type,message:"message" in event?event.message:""});
        }});
        const data=result.data as {state?:string;results?:{result?:{state?:string;message?:string;details?:{provider?:string;model?:string;scope?:string;kind?:string;nextAvailableAt?:string}}}[]}|undefined;const state=data?.state??(result.status==="completed"?"Completed":"Failed");
        const waiting=data?.results?.map(({result:stageResult})=>stageResult).find((stageResult)=>stageResult?.state==="WaitingForQuota");
        const details=waiting?.details;
        const stageFailure=data?.results?.map(({result:stageResult})=>stageResult).find((stageResult)=>stageResult?.state===state);
        const message=result.blockingIssues.join("; ")||stageFailure?.message||waiting?.message||state;
        if(state!=="Completed")return {state:(new Set(["WaitingForConfiguration","WaitingForAuthorization","WaitingForQuota","WaitingForProvider","AwaitingApproval","Paused","Cancelled","Failed"]).has(state)?state:"Failed") as import("./batch.ts").BatchState,
          detail:{message,...(state==="WaitingForQuota"&&details?.nextAvailableAt?{nextAvailableAt:details.nextAvailableAt,quotaProvider:details.provider,quotaModel:details.model,quotaScope:details.scope,quotaKind:details.kind}:{})}};
        const store=new BatchStore();try{store.completeOutput(id,job.id,target);}finally{store.close();}
      }
      return {state:"Completed" as const};
    }),
    approve: (id: string, jobId: string, reviewer = "local-user") => {
      const store = new BatchStore(); try {
        const job = store.jobs(id).find((candidate) => candidate.id === jobId);
        if (!job || job.state !== "AwaitingApproval") return response<null>(null, {status: "blocked", blockingIssues: ["Select a batch job in AwaitingApproval state"]});
        const complete = job.completedOutputs.length === job.outputs.length;
        store.setJob(id, job.id, complete ? "Completed" : "Ready", {approvedBy: reviewer, approvedAt: new Date().toISOString(), completedOutputs: job.completedOutputs});
        return response(store.get(id));
      } finally { store.close(); }
    },
  };
      const providers = {
    ollamaModels:async(endpoint?:string)=>{try{return response(await checkOllama(undefined,fetch,endpoint));}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:"Ollama model discovery failed"]});}},
    discoverLlmModels:async(provider:string)=>{if(provider!=="groq"&&provider!=="openrouter")return response<null>(null,{status:"blocked",blockingIssues:["Choose Groq or OpenRouter for explicit model discovery"]});try{return response(await discoverCloudModels(provider as CloudLlmProvider));}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:"Model discovery failed"]});}},
    llmUsage:()=>{const ledger=new LocalLlmQuotaLedger();try{return response({safetyReserve:Number(process.env.DVS_LLM_QUOTA_SAFETY_RESERVE??"0.2"),items:ledger.report()});}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:"Quota report failed"]});}finally{ledger.close();}},
    checkConnections:async(projectId?:string,providerIds?:readonly string[])=>{try{const selected=projectId?getConfig(safeId.parse(projectId)):undefined;const scope=providerIds===undefined?undefined:z.array(z.enum(["google-ai","google-tts"])).min(1).safeParse(providerIds);if(scope&&!scope.success)return response<null>(null,{status:"blocked",validationErrors:validationErrors(scope.error.issues),blockingIssues:["Choose only explicitly supported remote diagnostic providers"]});return response(await (options.providerChecks??providerChecks)(selected,scope?{providerIds:scope.data}:undefined));}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    localDiagnostics:async(projectId?:string)=>{try{const selected=projectId?getConfig(safeId.parse(projectId)):undefined;return response(await localProviderDiagnostics(selected));}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    configuration: () => {
      const env = googleAiSettings();
      const defaults = configSchema.parse({id: "metadata", topic: "Configuration defaults"});
      return response({google: {enabled: env.enabled, projectId: env.quotaProjectId, credentialAvailable: googleCredentialStatus().configured,
        freeTierOnly: env.freeTierOnly, userConfirmedFreeTier: env.freeTierConfirmed, approvedModels: env.freeTierModels},
        llm: ["editorial", "ollama", "openai", "gemini", "groq", "openrouter"],
        llmRoutingPresets:["free-cloud-quality","free-cloud-balanced","free-cloud-high-volume","groq-only","google-free-only","openrouter-free-only","local-only","custom"],
        llmProviderStatus:{groq:{credentialConfigured:cloudCredentialStatus("groq").configured,discoveryRequiresExplicitAction:true,freeEligibilityRequiresManualConfirmation:true},
          openrouter:{credentialConfigured:cloudCredentialStatus("openrouter").configured,discoveryRequiresExplicitAction:true,freeEligibilityRequiresManualConfirmation:true}},
        search: ["catalog", "searxng", "brave"],
        narration: ["espeak", "windows-sapi", "piper", "kokoro", "chatterbox", "elevenlabs", "gemini"], images: ["illustration", "comfyui"],
        stock: ["local-catalog", "pexels", "pixabay"], transcription: ["aligned", "faster-whisper"],
        textModels: Object.entries(geminiTextModels).map(([id, capability]) => ({id, capabilities: capability})),
        taskRouting:{tasks:llmTasks,defaults:defaultGeminiRoutes},
        ttsModels: Object.entries(googleTtsModels).map(([id, capability]) => ({id, capabilities: capability})),
        audioProcessingPresets: narrationProcessingPresets(), videoTemplates: videoTemplatePresets.map(({id,name,version,category,defaultAspectRatio,defaultResolution,frameRate,layout})=>({id,name,version,category,defaultAspectRatio,defaultResolution,frameRate,layout})),
        subtitlePresets:(()=>{const store=new SubtitlePresetStore();try{return store.list();}finally{store.close();}})(),
        presentationOptions: {layouts: videoTemplatePresets.length ? ["full-screen-image","full-screen-video","image-with-text","split-screen","picture-in-picture","collage","educational","news","custom"] : [],
          transitions:["hard-cut","crossfade","dissolve","fade","slide","fade-through-black"],cameraMovements:["static","zoom-in","zoom-out","pan-horizontal","pan-vertical","ken-burns","parallax"],
          layers:Object.keys(videoTemplatePresets[0]!.layers),subtitlePolicies:["disabled","external-only","burned-in","external-and-burned-in"]},
        narrationPresets: googleTtsPresets,
        voiceProfiles: audioConfigurationStore.listVoices(),
        configurableAudioProcessingPresets: audioConfigurationStore.listProcessingPresets(),
        ttsVoiceOptions: [...Object.keys(googleTtsModels).flatMap((model)=>Object.keys(geminiVoicePresets).map((id)=>({id,label:id,provider:"gemini",modelScoped:true,model}))),
          {id:"pt_BR-cadu-medium",label:"Piper · Português (Brasil)",provider:"piper",language:"pt"},{id:"en_US-lessac-medium",label:"Piper · English (US)",provider:"piper",language:"en"},{id:"es_ES-sharvard-medium",label:"Piper · Español",provider:"piper",language:"es"},
          {id:"pf_dora",label:"Kokoro · Português",provider:"kokoro",language:"pt"},{id:"af_heart",label:"Kokoro · English",provider:"kokoro",language:"en"},{id:"ef_dora",label:"Kokoro · Español",provider:"kokoro",language:"es"},
          {id:"default",label:"Chatterbox · Multilingual V3",provider:"chatterbox",language:"multi"}],
        voices: {geminiPresets: Object.keys(geminiVoicePresets), piper: {pt: "pt_BR-cadu-medium", en: "en_US-lessac-medium", es: "es_ES-sharvard-medium"},
          kokoro: {pt: "pf_dora", en: "af_heart", es: "ef_dora"}, chatterbox: {model:"multilingual-v3",languages:["pt","en","es","fr"]}}, templates: presetTemplates.map(({id, name, version}) => ({id, name, version})),
        visualStyles: ["cinematic", "investigative", "neutral"], inputTypes: ["topic", "script", "audio", "storyboard", "visual-assets", "existing-project"],
        outputTargets, fields: [
          {name: "id", required: true, type: "slug", validation: "lowercase letters, digits and hyphens; max 64"},
          {name: "topic", required: true, type: "string", validation: "3–110 characters"},
          {name: "language", required: false, type: "enum", default: defaults.language ?? "pt", options: ["pt", "en", "es"]},
          {name: "duration", required: false, type: "integer", default: defaults.duration ?? 60, validation: "20–900 seconds"},
          {name: "audience", required: false, type: "string", default: defaults.audience},
          {name: "style", required: false, type: "enum", default: defaults.style, options: ["cinematic", "investigative", "neutral"]},
          {name: "fps", required: false, type: "integer", default: defaults.fps},
          {name: "providers", required: false, type: "provider-selection", default: defaults.providers},
        ], rules: {apiKey: "environment only; never serialized", projectLocal: true, providersUseExistingRegistry: true}});
    },
    validateProject: (raw: unknown) => { const result = configSchema.safeParse(raw); return result.success ? response(result.data) : response<null>(null, {status: "blocked", validationErrors: result.error.issues.map((issue) => ({path: issue.path.join("."), code: issue.code, message: issue.message}))}); },
  };
  const readBundleDependency=(dependency:{kind:string;id:string;version:number})=>{
    if(dependency.kind==="script-template")return templates.get(dependency.id,dependency.version).data;
    if(dependency.kind==="video-template")return videoTemplates.get(dependency.id,dependency.version).data;
    if(dependency.kind==="subtitle-preset")return subtitles.showPreset(dependency.id,dependency.version).data;
    if(dependency.kind==="voice-profile")return audioConfigurationStore.getVoice(dependency.id,dependency.version);
    if(dependency.kind==="audio-processing-preset")return audioConfigurationStore.getProcessingPreset(dependency.id,dependency.version);
    return new ImageQualityPresetStore().get(dependency.id,dependency.version);
  };
  const bundleDependencyVersions=(dependency:{kind:string;id:string;version:number})=>{
    if(dependency.kind==="script-template")return templates.versions(dependency.id).data??[];
    if(dependency.kind==="video-template")return videoTemplates.versions(dependency.id).data??[];
    if(dependency.kind==="subtitle-preset")return subtitles.versions(dependency.id).data??[];
    if(dependency.kind==="voice-profile")return audioConfigurationStore.listVoiceVersions(dependency.id);
    if(dependency.kind==="audio-processing-preset")return audioConfigurationStore.listProcessingPresetVersions(dependency.id);
    return new ImageQualityPresetStore().versions(dependency.id);
  };
  const validateBundleDependency=(dependency:{kind:string;snapshot:unknown})=>{
    if(dependency.kind==="script-template")return scriptTemplateSchema.parse(dependency.snapshot);
    if(dependency.kind==="video-template")return videoTemplateSchema.parse(dependency.snapshot);
    if(dependency.kind==="subtitle-preset")return subtitlePresetSchema.parse(dependency.snapshot);
    if(dependency.kind==="voice-profile")return voiceProfileSchema.parse(dependency.snapshot);
    if(dependency.kind==="audio-processing-preset")return audioPresetSchema.parse(dependency.snapshot);
    return imageQualityPresetSchema.parse(dependency.snapshot);
  };
  const planBundleDependencies=(bundle:ReturnType<typeof parseConfigurationBundle>)=>bundle.dependencies.map((dependency)=>{
    const snapshot=validateBundleDependency(dependency);const versions=bundleDependencyVersions(dependency);const existing=versions.map(({version})=>({version,snapshot:readBundleDependency({...dependency,version})})).find((item)=>JSON.stringify(item.snapshot)===JSON.stringify(snapshot));
    if(existing)return{kind:dependency.kind,sourceId:dependency.id,sourceVersion:dependency.version,action:"reuse" as const,targetId:dependency.id,targetVersion:existing.version,snapshot};
    let targetId=dependency.id;
    if(versions.length){const suffix=fingerprint(snapshot).slice(0,8);targetId=`${dependency.id.slice(0,46)}-bundle-${suffix}`;let index=2;while(bundleDependencyVersions({...dependency,id:targetId}).length)targetId=`${dependency.id.slice(0,43)}-bundle-${suffix}-${index++}`;}
    return{kind:dependency.kind,sourceId:dependency.id,sourceVersion:dependency.version,action:"import" as const,targetId,targetVersion:1,snapshot};
  });
  const productionProfiles = {
    list:(options:{includeArchived?:boolean;query?:string}={})=>{const store=new ProductionProfileStore();try{return response(store.list(options).map(item=>store.get(item.id,item.version)).filter(Boolean));}finally{store.close();}},
    get:(id:string,version?:number)=>{const store=new ProductionProfileStore();try{const item=store.get(id,version);return item?response(item):response<null>(null,{status:"failed",blockingIssues:[`Production Profile not found: ${id}`]});}finally{store.close();}},
    saveFromProject:(projectId:string,input:{id:string;name:string;category?:ProductionProfile["category"]})=>{try{safeId.parse(projectId);const config=getConfig(projectId);const videoCheck=videoTemplates.get(config.videoTemplate.templateId,config.videoTemplate.version);if(videoCheck.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:[`Video Template ${config.videoTemplate.templateId} v${config.videoTemplate.version} is unavailable`]});if(config.scriptTemplate.templateId){const scriptCheck=templates.get(config.scriptTemplate.templateId,config.scriptTemplate.version);if(scriptCheck.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:[`Script Template ${config.scriptTemplate.templateId} is unavailable`]});}const subtitleCheck=subtitles.showPreset(config.captions.presetId,config.captions.presetVersion);if(subtitleCheck.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:[`Subtitle Preset ${config.captions.presetId} v${config.captions.presetVersion} is unavailable`]});if(config.voiceProfileRef&&!audioConfigurationStore.getVoice(config.voiceProfileRef.id,config.voiceProfileRef.version))return response<null>(null,{status:"blocked",blockingIssues:[`Voice Profile ${config.voiceProfileRef.id} v${config.voiceProfileRef.version} is unavailable`]});if(config.audioProcessingProfileRef&&!audioConfigurationStore.getProcessingPreset(config.audioProcessingProfileRef.id,config.audioProcessingProfileRef.version))return response<null>(null,{status:"blocked",blockingIssues:[`Audio Processing Preset ${config.audioProcessingProfileRef.id} v${config.audioProcessingProfileRef.version} is unavailable`]});try{new ImageQualityPresetStore().get(config.visualQualityPresetRef?.id??"balanced",config.visualQualityPresetRef?.version??1);}catch{return response<null>(null,{status:"blocked",blockingIssues:[`Image Quality Preset ${config.visualQualityPresetRef?.id??"balanced"} v${config.visualQualityPresetRef?.version??1} is unavailable`]});}const scriptTemplate=config.scriptTemplate.templateId?{id:config.scriptTemplate.templateId,...(config.scriptTemplate.version?{version:config.scriptTemplate.version}:{})}:{};const templateId=config.videoTemplate.templateId;const format=templateId.includes("short")?"shorts":"youtube";const pinnedDefaults=config.productionProfile?.snapshot.defaults as {mode?:ProductionProfile["defaults"]["mode"]}|undefined;const mode=pinnedDefaults?.mode??(config.inputs.narrationAudio?(config.inputs.visualAssets?"audio-images":"audio-to-video"):config.inputs.script?"script-to-video":"idea-to-video");const defaults={mode,format,language:config.language,duration:config.duration,audience:config.audience,style:config.style,fps:config.fps,outputs:["preview-video" as const],scriptTemplate,videoTemplate:{id:templateId,version:config.videoTemplate.version},ttsProvider:config.providers.tts,voice:config.providers.voice,voiceProfile:config.voiceProfileRef??null,audioProcessingProfile:config.audioProcessingProfileRef??null,qualityPreset:config.visualQualityPresetRef??{id:"balanced",version:1},imageProvider:config.providers.image,visualPolicy:config.visualSource.policy,visualOrdering:config.visualSource.ordering,subtitlePreset:config.captions.presetId,audioProcessingPreset:config.narrationProcessing.preset,policy:"preview-approval" as const,llmProvider:config.providers.llm};const store=new ProductionProfileStore();try{return response(store.create({id:input.id,name:input.name,category:input.category??"custom",description:`Saved from project ${projectId}.`,defaults}));}finally{store.close();}}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    versions:(id:string)=>{const store=new ProductionProfileStore();try{return response(store.versions(id));}finally{store.close();}},
    bundle:(id:string,version?:number)=>{const store=new ProductionProfileStore();try{const profile=store.get(id,version);if(!profile)return response<null>(null,{status:"failed",blockingIssues:[`Production Profile not found: ${id}`]});const snapshots=new Map<string,unknown>();for(const dependency of configurationBundleReferences(profile)){const snapshot=readBundleDependency(dependency);if(!snapshot)throw new Error(`Referenced dependency is unavailable: ${dependencyKey(dependency)}`);snapshots.set(dependencyKey(dependency),snapshot);}return response(createConfigurationBundle(profile,snapshots));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    previewBundle:(raw:unknown)=>{try{const bundle=parseConfigurationBundle(raw);const plan=planBundleDependencies(bundle);const store=new ProductionProfileStore();try{return response(previewConfigurationBundle(bundle,store.list({includeArchived:true}).map((item)=>item.id),plan));}finally{store.close();}}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:"Invalid configuration bundle"]});}},
    importBundle:(raw:unknown,newId?:string,confirmed=false)=>{try{if(!confirmed)return response<null>(null,{status:"blocked",blockingIssues:["Explicit confirmation is required to import a configuration bundle"]});const bundle=parseConfigurationBundle(raw);const dependencyPlan=planBundleDependencies(bundle);const preview=productionProfiles.previewBundle(bundle);if(!preview.data||preview.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:preview.blockingIssues});const check=preview.data as {profileIdConflict:boolean};if(check.profileIdConflict&&!newId)return response<null>(null,{status:"blocked",blockingIssues:["Profile ID already exists; choose a new ID in the preview before importing"]});const id=newId??bundle.profile.id;safeId.parse(id);const targetStore=new ProductionProfileStore();try{if(targetStore.list({includeArchived:true}).some(item=>item.id===id))return response<null>(null,{status:"blocked",blockingIssues:[`Production Profile ID already exists: ${id}`]});}finally{targetStore.close();}
      for(const item of dependencyPlan){if(item.action!=="import")continue;const snapshot={...(item.snapshot as Record<string,unknown>),id:item.targetId,version:1};if(item.kind==="script-template")templates.import(snapshot);else if(item.kind==="video-template")videoTemplates.import(snapshot);else if(item.kind==="subtitle-preset")subtitles.importPreset(snapshot);else if(item.kind==="voice-profile")audioConfigurationStore.saveVoice(snapshot);else if(item.kind==="audio-processing-preset")audioConfigurationStore.saveProcessingPreset(snapshot);else new ImageQualityPresetStore().import(snapshot);}
      const profile=structuredClone(bundle.profile);for(const item of dependencyPlan){if(item.kind==="script-template"&&profile.defaults.scriptTemplate.id===item.sourceId&&profile.defaults.scriptTemplate.version===item.sourceVersion){profile.defaults.scriptTemplate={id:item.targetId,version:item.targetVersion};}
        else if(item.kind==="video-template"&&profile.defaults.videoTemplate.id===item.sourceId&&profile.defaults.videoTemplate.version===item.sourceVersion)profile.defaults.videoTemplate={id:item.targetId,version:item.targetVersion};
        else if(item.kind==="subtitle-preset"&&profile.defaults.subtitlePreset===item.sourceId)profile.defaults.subtitlePreset=item.targetId;
        else if(item.kind==="voice-profile"&&profile.defaults.voiceProfile?.id===item.sourceId&&profile.defaults.voiceProfile.version===item.sourceVersion)profile.defaults.voiceProfile={id:item.targetId,version:item.targetVersion};
        else if(item.kind==="audio-processing-preset"&&profile.defaults.audioProcessingProfile?.id===item.sourceId&&profile.defaults.audioProcessingProfile.version===item.sourceVersion)profile.defaults.audioProcessingProfile={id:item.targetId,version:item.targetVersion};
        else if(item.kind==="image-quality-preset"&&profile.defaults.qualityPreset?.id===item.sourceId&&profile.defaults.qualityPreset.version===item.sourceVersion)profile.defaults.qualityPreset={id:item.targetId,version:item.targetVersion};}
      const store=new ProductionProfileStore();try{return response(store.create({...profile,id,version:1,createdAt:undefined,updatedAt:undefined}),{warnings:[`Resolved ${dependencyPlan.filter((item)=>item.action==="import").length} bundled dependencies; ${dependencyPlan.filter((item)=>item.action==="reuse").length} exact local dependencies were reused.`]});}finally{store.close();}}
      catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    validate:(raw:unknown)=>{const parsed=productionProfileSchema.safeParse(raw);return parsed.success?response(parsed.data):response<null>(null,{status:"blocked",validationErrors:validationErrors(parsed.error.issues)});},
    create:(raw:unknown)=>{const store=new ProductionProfileStore();try{const profile=productionProfileSchema.parse(raw);if(profile.defaults.voiceProfile&&!audioConfigurationStore.getVoice(profile.defaults.voiceProfile.id,profile.defaults.voiceProfile.version))return response<null>(null,{status:"blocked",blockingIssues:[`Voice Profile ${profile.defaults.voiceProfile.id} v${profile.defaults.voiceProfile.version} was not found`]});if(profile.defaults.audioProcessingProfile&&!audioConfigurationStore.getProcessingPreset(profile.defaults.audioProcessingProfile.id,profile.defaults.audioProcessingProfile.version))return response<null>(null,{status:"blocked",blockingIssues:[`Audio Processing Preset ${profile.defaults.audioProcessingProfile.id} v${profile.defaults.audioProcessingProfile.version} was not found`]});if(profile.defaults.qualityPreset)try{new ImageQualityPresetStore().get(profile.defaults.qualityPreset.id,profile.defaults.qualityPreset.version);}catch{return response<null>(null,{status:"blocked",blockingIssues:[`Image Quality Preset ${profile.defaults.qualityPreset.id} v${profile.defaults.qualityPreset.version} was not found`]});}return response(store.create(profile));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    update:(id:string,change:unknown)=>{const store=new ProductionProfileStore();try{const current=store.get(id);if(!current)return response<null>(null,{status:"blocked",blockingIssues:[`Production Profile not found: ${id}`]});const profile=mergeProductionProfileUpdate(current,change);if(profile.defaults.voiceProfile&&!audioConfigurationStore.getVoice(profile.defaults.voiceProfile.id,profile.defaults.voiceProfile.version))return response<null>(null,{status:"blocked",blockingIssues:[`Voice Profile ${profile.defaults.voiceProfile.id} v${profile.defaults.voiceProfile.version} was not found`]});if(profile.defaults.audioProcessingProfile&&!audioConfigurationStore.getProcessingPreset(profile.defaults.audioProcessingProfile.id,profile.defaults.audioProcessingProfile.version))return response<null>(null,{status:"blocked",blockingIssues:[`Audio Processing Preset ${profile.defaults.audioProcessingProfile.id} v${profile.defaults.audioProcessingProfile.version} was not found`]});if(profile.defaults.qualityPreset)try{new ImageQualityPresetStore().get(profile.defaults.qualityPreset.id,profile.defaults.qualityPreset.version);}catch{return response<null>(null,{status:"blocked",blockingIssues:[`Image Quality Preset ${profile.defaults.qualityPreset.id} v${profile.defaults.qualityPreset.version} was not found`]});}return response(store.update(id,profile));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    duplicate:(id:string,newId:string,name:string)=>{const store=new ProductionProfileStore();try{return response(store.duplicate(id,newId,name));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    archive:(id:string,active:boolean)=>{const store=new ProductionProfileStore();try{return response(store.archive(id,active));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    export:(id:string,version?:number)=>{const store=new ProductionProfileStore();try{return response(store.export(id,version));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    import:(raw:unknown)=>{const store=new ProductionProfileStore();try{return response(store.import(raw));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    resolve:(raw:unknown,id:string)=>{const store=new ProductionProfileStore();try{const profile=store.get(id);if(!profile)return response<null>(null,{status:"blocked",blockingIssues:[`Production Profile not found: ${id}`]});const parsed=configSchema.safeParse(applyProductionProfile(raw as Record<string,unknown>,profile));return parsed.success?response({profile,config:parsed.data}):response<null>(null,{status:"blocked",validationErrors:validationErrors(parsed.error.issues)});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    previewProject:(projectId:string,id:string,version?:number)=>{const store=new ProductionProfileStore();try{const profile=store.get(id,version);if(!profile)return response<null>(null,{status:"blocked",blockingIssues:[`Production Profile not found: ${id}`]});const current=getConfig(projectId);const selected=audioConfiguration.resolveForProduction(applyProductionProfile(current,profile));if(!selected.data||selected.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:selected.blockingIssues});const checked=configSchema.safeParse(selected.data);if(!checked.success)return response<null>(null,{status:"blocked",validationErrors:validationErrors(checked.error.issues)});
       const next=checked.data;const artifactAnalysis=analyzeProjectConfigImpact(current as unknown as Record<string,unknown>,next as unknown as Record<string,unknown>,readArtifactRegistry(projectId).artifacts);
       const {changedFields,affectedOutputs,availableArtifacts,artifactImpact}=artifactAnalysis;
       const currentProject=listProjectSummaries(true).find((item)=>item.id===projectId);
       const configDiff=changedFields.map((field)=>({field,before:Object.hasOwn(current,field)?(current as unknown as Record<string,unknown>)[field]:null,after:Object.hasOwn(next,field)?(next as unknown as Record<string,unknown>)[field]:null}));
      return response({projectId,profile:{id:profile.id,version:profile.version,name:profile.name},changedFields,configDiff,affectedOutputs,availableArtifacts,
         artifactImpact,
        requiresConfirmation:true,blockedWhileProjectRunning:currentProject?.status==="Running",projectState:currentProject?.status??"Draft"},
      {availableActions:["review changed fields",...(currentProject?.status==="Running"?[]:["confirm and apply profile"])],blockingIssues:currentProject?.status==="Running"?["Pause the active project before changing its production profile."]:[]});
    }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{store.close();}},
    applyProject:(projectId:string,id:string,version:number|undefined,confirmed:boolean)=>{if(!confirmed)return response<null>(null,{status:"blocked",blockingIssues:["Explicit confirmation is required before applying a profile to an existing project"]});const preview=productionProfiles.previewProject(projectId,id,version);if(!preview.data||preview.status!=="completed"||preview.blockingIssues.length)return response<null>(null,{status:"blocked",blockingIssues:preview.blockingIssues.length?preview.blockingIssues:["Profile impact preview failed"]});
      const store=new ProductionProfileStore();try{const profile=store.get(id,version);if(!profile)return response<null>(null,{status:"blocked",blockingIssues:[`Production Profile not found: ${id}`]});const current=getConfig(projectId);const selected=audioConfiguration.resolveForProduction(applyProductionProfile(current,profile));if(!selected.data||selected.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:selected.blockingIssues});const parsed=configSchema.safeParse(selected.data);if(!parsed.success)return response<null>(null,{status:"blocked",validationErrors:validationErrors(parsed.error.issues)});writeJson(configPath(projectId),parsed.data);
        return response({projectId,profile:{id:profile.id,version:profile.version},changedFields:preview.data.changedFields,invalidatedOutputs:preview.data.affectedOutputs,preservedInputs:["user-provided source files","imported audio","imported visual assets","completed research artifacts"]},
          {warnings:["The saved project configuration now pins the selected profile version. Existing generated artifacts remain on disk; the dependency planner will regenerate affected outputs only when requested."],availableActions:["inspect project", "plan affected outputs", "render preview"]});}finally{store.close();}},
    pin:(raw:unknown,id?:string)=>{const store=new ProductionProfileStore();try{const candidate=id?store.get(id):undefined;if(id&&!candidate)return response<null>(null,{status:"blocked",blockingIssues:[`Production Profile not found: ${id}`]});const value=candidate?{...(raw as object),productionProfile:{id:candidate.id,version:candidate.version,snapshot:candidate}}:raw;const parsed=configSchema.safeParse(value);return parsed.success?response(parsed.data):response<null>(null,{status:"blocked",validationErrors:validationErrors(parsed.error.issues)});}finally{store.close();}},
  };
  const configurationImpact={
    previewProfileAcrossProjects:(profileId:string,version?:number)=>{const selected=productionProfiles.get(profileId,version);if(!selected.data||selected.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:selected.blockingIssues});const profile=selected.data as ProductionProfile;const projects=listProjectSummaries(true);const rows=projects.map((project)=>{const result=productionProfiles.previewProject(project.id,profileId,version);return result.data?{projectId:project.id,topic:project.topic,state:project.status,changedFields:result.data.changedFields,affectedOutputs:result.data.affectedOutputs,artifactImpact:result.data.artifactImpact,blocked:result.blockingIssues}: {projectId:project.id,topic:project.topic,state:project.status,blocked:result.blockingIssues};});
      const batchRows:{batchId:string;jobId:string;projectId:string;state:BatchJob["state"];outputs:OutputTarget[];changedFields:string[];affectedOutputs:OutputTarget[];artifactImpact:{artifactId:string;artifactType:ArtifactType;changedFields:string[];dependencyArtifactIds:string[]}[];pinnedProfile?:{id:string;version:number}}[]=[];const batchCatalog=(batches.list().data??[]) as {id:string}[];
      for(const batch of batchCatalog){const stored=batches.get(batch.id).data as {jobs:BatchJob[]}|null|undefined;for(const job of stored?.jobs??[]){try{const candidate=configSchema.parse(applyProductionProfile(job.config,profile));const analysis=analyzeProjectConfigImpact(job.config as unknown as Record<string,unknown>,candidate as unknown as Record<string,unknown>,readArtifactRegistry(job.projectId).artifacts);batchRows.push({batchId:batch.id,jobId:job.id,projectId:job.projectId,state:job.state,outputs:job.outputs,changedFields:analysis.changedFields,affectedOutputs:analysis.affectedOutputs as OutputTarget[],artifactImpact:analysis.artifactImpact,...(job.config.productionProfile?{pinnedProfile:{id:job.config.productionProfile.id,version:job.config.productionProfile.version}}:{})});}catch{/* malformed legacy jobs remain visible in the persistent queue but cannot be compared */}}}
      return response({profileId,version,projects:rows,batches:batchRows,summary:{projects:rows.length,affected:rows.filter(item=>"affectedOutputs" in item&&(item.affectedOutputs?.length??0)>0).length,blocked:rows.filter(item=>item.blocked.length>0).length,batchJobs:batchRows.length,affectedBatchJobs:batchRows.filter(item=>item.affectedOutputs.length>0).length}});},
  };
  const quota = {
    status: () => { const manager = new GoogleQuotaManager(); try { return response(manager.status()); } finally { manager.close(); } },
    configuration:()=>{const manager=new GoogleQuotaManager();try{return response(manager.configuration());}finally{manager.close();}},
    configureModel:(model:string,limits:{rpm:number;tpm:number;rpd:number})=>{const manager=new GoogleQuotaManager();try{return response(manager.setLimits(model,limits));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{manager.close();}},
    configureSafetyMargin:(value:number)=>{const manager=new GoogleQuotaManager();try{return response(manager.setBatchSafetyMargin(value));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{manager.close();}},
    usage: (scope?: string) => { const manager = new GoogleQuotaManager(); try { return response(manager.usage(scope)); } finally { manager.close(); } },
    costReport:()=>{const projects=listProjectSummaries(true);const rows:{projectId:string;provider:string;currency:string;operations:number;actualMicros:number;estimatedMicros:number;unknownOperations:number}[]=[];const warnings:string[]=[];let scanned=0;
      for(const project of projects){const file=join(workspace,".studio",project.id,"studio.sqlite");if(!existsSync(file))continue;let db:DatabaseSync|undefined;try{db=new DatabaseSync(file,{readOnly:true});const columns=new Set((db.prepare("PRAGMA table_info(charges)").all() as {name:string}[]).map(column=>column.name));if(!columns.size)continue;const actual=columns.has("actual_known")?"actual_known":"1";const estimated=columns.has("estimated_micros")?"estimated_micros":"NULL";const data=db.prepare(`SELECT provider,currency,COUNT(*) AS operations,SUM(CASE WHEN ${actual}=1 THEN micros ELSE 0 END) AS actualMicros,SUM(${estimated}) AS estimatedMicros,COUNT(*)-SUM(${actual}) AS unknownOperations FROM charges GROUP BY provider,currency`).all() as {provider:string;currency:string;operations:number;actualMicros:number|null;estimatedMicros:number|null;unknownOperations:number|null}[];scanned++;for(const row of data)rows.push({projectId:project.id,provider:row.provider,currency:row.currency,operations:Number(row.operations),actualMicros:Number(row.actualMicros??0),estimatedMicros:Number(row.estimatedMicros??0),unknownOperations:Number(row.unknownOperations??0)});}catch{warnings.push(`Cost ledger unavailable for project ${project.id}`);}finally{db?.close();}}
      const totalsMap=new Map<string,{provider:string;currency:string;projects:number;operations:number;actualMicros:number;estimatedMicros:number;unknownOperations:number}>();for(const row of rows){const key=`${row.provider}:${row.currency}`;const total=totalsMap.get(key)??{provider:row.provider,currency:row.currency,projects:0,operations:0,actualMicros:0,estimatedMicros:0,unknownOperations:0};total.projects++;total.operations+=row.operations;total.actualMicros+=row.actualMicros;total.estimatedMicros+=row.estimatedMicros;total.unknownOperations+=row.unknownOperations;totalsMap.set(key,total);}const googleBilling=new GoogleBillingReconciliationStore();const billingProject=googleAiSettings().quotaProjectId;const quotaManager=new GoogleQuotaManager();let googleListPriceReference;try{googleListPriceReference=estimateGoogleListPrice(quotaManager.tariffUsage());}finally{quotaManager.close();}return response({scope:"local-project-cost-ledgers",projectsScanned:scanned,totals:[...totalsMap.values()],projects:rows,externalGoogleBilling:billingProject?googleBilling.list(billingProject):[],googleListPriceReference,googleTariffCatalog:{source:GOOGLE_PRICING_SOURCE,reviewedAt:GOOGLE_PRICING_REVIEWED_AT,models:googleTariffs.map(({model,tier,inputUnit,outputUnit,rates})=>({model,tier,inputUnit,outputUnit,rates}))},warnings,limitations:["Provider receipts are aggregated as recorded; absent receipts are not converted into zero-cost claims.","Estimates are application/provider receipts, not independent invoices or guaranteed prices.","Imported Google Cloud Billing totals are project-level invoice-month snapshots; they cannot be attributed to Dark Video Studio operations without billing labels.","Cloud Billing exports can be delayed or adjusted; imported rows reflect only the selected export snapshot.","Google token usage and quotas remain in their separate ledger.","Google list-price references are hypothetical tariff estimates and do not state that Free Tier requests were billed or authorize paid usage."]});},
    importGoogleBillingCsv:(csv:string,projectId:string)=>{try{const configured=googleAiSettings().quotaProjectId;if(!configured)return response<null>(null,{status:"blocked",blockingIssues:["Configure GOOGLE_AI_PROJECT_ID before importing Google billing totals"]});if(projectId!==configured)return response<null>(null,{status:"blocked",blockingIssues:["Billing export project must exactly match the configured Google AI project"]});const parsed=parseGoogleBillingSnapshotCsv(csv,configured);const store=new GoogleBillingReconciliationStore();return response(store.import(parsed));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    reconcileExternalUsage:(input:{model:string;requests:number;tokens:number;reportedAt?:string})=>{const manager=new GoogleQuotaManager();try{const reportedAt=input.reportedAt?new Date(input.reportedAt):new Date();if(input.reportedAt&&!Number.isFinite(reportedAt.getTime()))return response<null>(null,{status:"blocked",blockingIssues:["Reported timestamp must be a valid ISO date"]});return response(manager.reconcileExternalUsage(input.model,input.requests,input.tokens,reportedAt));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}finally{manager.close();}},
  };
  const audioConfigurationStore = new AudioConfigurationStore();
  const audioConfiguration = {
    voices:()=>response(audioConfigurationStore.listVoices()),
    voiceVersions:(id:string)=>response(audioConfigurationStore.listVoiceVersions(id)),
    voice:(id:string,version?:number)=>{const item=audioConfigurationStore.getVoice(id,version);return item?response(item):response<null>(null,{status:"failed",blockingIssues:[`Voice profile not found: ${id}`]});},
    saveVoice:(raw:unknown)=>{try{return response(audioConfigurationStore.saveVoice(raw));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    duplicateVoice:(id:string,newId:string,name?:string)=>{try{return response(audioConfigurationStore.duplicateVoice(id,newId,name));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    duplicateProcessingPreset:(id:string,newId:string,name?:string)=>{try{return response(audioConfigurationStore.duplicateProcessingPreset(id,newId,name));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    processingPresets:()=>response(audioConfigurationStore.listProcessingPresets()),
    processingPresetVersions:(id:string)=>response(audioConfigurationStore.listProcessingPresetVersions(id)),
    resolveForProduction:(raw:unknown)=>{
      if(!raw||typeof raw!=="object"||Array.isArray(raw))return response<null>(null,{status:"blocked",blockingIssues:["Production configuration must be an object"]});
      try{
        const config=structuredClone(raw) as Record<string,unknown>;
        const refs={voice:config.voiceProfileRef as {id:string;version:number}|undefined,audio:config.audioProcessingProfileRef as {id:string;version:number}|undefined};
        if(refs.voice){const profile=audioConfigurationStore.getVoice(refs.voice.id,refs.voice.version);if(!profile)throw new Error(`Voice Profile ${refs.voice.id} v${refs.voice.version} was not found`);
          const providers={...((config.providers??{}) as Record<string,unknown>)};const selected=String(providers.tts??"espeak");if(profile.provider!=="any"&&profile.provider!==selected)throw new Error(`Voice Profile provider '${profile.provider}' does not match selected TTS provider '${selected}'`);
          providers.voice=profile.voice;if(selected==="gemini"){const googleTts={...((providers.googleTts??{}) as Record<string,unknown>),voice:profile.voice,...(profile.accent?{accent:profile.accent}:{}),...(profile.tone?{tone:profile.tone}:{}),...(profile.instructions?{instructions:profile.instructions}:{})};providers.googleTts=googleTts;}
          config.providers=providers;config.voiceProfile={id:profile.id,version:profile.version,snapshot:profile};
        }
        if(refs.audio){const preset=audioConfigurationStore.getProcessingPreset(refs.audio.id,refs.audio.version);if(!preset)throw new Error(`Audio Processing Preset ${refs.audio.id} v${refs.audio.version} was not found`);
          config.audioProcessingProfile={id:preset.id,version:preset.version,snapshot:preset};config.narrationProcessing={preset:"custom",...preset.options};
        }
        return response(config);
      }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}
    },
    saveProcessingPreset:(raw:unknown)=>{try{return response(audioConfigurationStore.saveProcessingPreset(raw));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const voiceStudio = {
    runtime: async()=>{try{return response(await chatterboxRuntimeStatus());}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:"Chatterbox health check failed"]});}},
    importReference: (raw:unknown)=>{try{
      const input=z.strictObject({id:safeId,name:z.string().trim().min(1).max(100),file:z.string().min(1),language:z.enum(["pt","en","es","multi"]).default("multi"),accent:z.string().max(120).default(""),tone:z.string().max(240).default(""),pace:z.number().min(.5).max(2).default(1),emotionalIntensity:z.number().min(0).max(1).default(.35),instructions:z.string().max(2000).default(""),speakerAuthorization:z.enum(["self","licensed","explicit-consent"]),speakerConsentConfirmed:z.literal(true),speakerAttribution:z.string().max(500).default("")}).parse(raw);
      const checked=localFiles.inspect(input.file,"audio");if(checked.status!=="completed"||!checked.data)throw new Error(checked.blockingIssues[0]??"Reference audio is outside the authorized local audio roots");
        const source=checked.data.path,inspected=probe(source),stream=inspected.streams.find(({codec_type})=>codec_type==="audio"),duration=Number(inspected.format?.duration);
      if(!stream||!Number.isFinite(duration)||duration<1)throw new Error("Reference must be a valid audio file at least one second long");
        const diagnostics=detectAudio(source),silenceSeconds=diagnostics.silence.reduce((total,interval)=>total+Math.max(0,interval.end-interval.start),0);
        const quality={durationSeconds:duration,sampleRate:stream.sample_rate?Number(stream.sample_rate):undefined,channels:stream.channels,peakDb:diagnostics.peakDb,silenceSeconds};
      const reference=audioConfigurationStore.importVoiceReferenceAudio(input.id,source);
        const profile=audioConfigurationStore.saveVoice(buildClonedVoiceProfile(input,reference,quality));
        const warnings=[...(quality.peakDb!==undefined&&quality.peakDb>-.5?["Reference audio is near digital clipping; a cleaner recording may improve voice similarity."]:[]),...(silenceSeconds>duration*.25?["Reference audio contains more than 25% detected silence; consider a shorter clean speech sample."]:[])];
        return response({profile,reference:{...reference,...quality},warnings,originalPreserved:true});
    }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    preview: async(raw:unknown)=>{try{
        const input=z.strictObject({text:z.string().trim().min(3).max(1200),languageId:z.enum(["pt","en","es","fr"]),profileId:safeId.optional(),exaggeration:z.number().min(0).max(2).optional(),cfgWeight:z.number().min(0).max(1).default(.5),pace:z.number().min(.5).max(2).optional()}).parse(raw);
      const profile=input.profileId?audioConfigurationStore.getVoice(input.profileId):undefined;
      if(input.profileId&&!profile)throw new Error(`Voice profile not found: ${input.profileId}`);
      if(profile&&profile.provider!=="any"&&profile.provider!=="chatterbox")throw new Error("Voice profile belongs to another TTS provider");
      const audioPromptPath=profile?.source==="user-cloned"?profile.referenceAudioPath:undefined;
      if(profile?.source==="user-cloned"&&(!audioPromptPath||!profile.referenceAudioSha256||hashFile(audioPromptPath)!==profile.referenceAudioSha256||profile.speakerConsentConfirmed!==true))throw new Error("Voice profile reference or speaker authorization is invalid");
      const outputDirectory=join(workspace,".studio","voice-library","previews");mkdirSync(outputDirectory,{recursive:true});
      const file=join(outputDirectory,`${input.profileId??"chatterbox-default"}-${randomUUID()}.wav`);
        const pace=input.pace??profile?.pace??1;
        const exaggeration=input.exaggeration??(typeof profile?.emotionalIntensity==="number"?.3+profile.emotionalIntensity*.7:.5);
        const rawFile=pace===1?file:`${file}.raw.wav`;
        const workerResult=await chatterboxWorker.synthesize({text:input.text,languageId:input.languageId,output:rawFile,...(audioPromptPath?{audioPromptPath}:{}),exaggeration,cfgWeight:input.cfgWeight});
        if(pace!==1){run("ffmpeg",["-hide_banner","-nostdin","-y","-i",rawFile,"-map","0:a:0","-af",`atempo=${pace}`,"-c:a","pcm_s16le",file],false,process.env);unlinkSync(rawFile);}
      const inspected=probe(file),durationSeconds=Number(inspected.format?.duration),stream=inspected.streams.find(({codec_type})=>codec_type==="audio");
      if(!stream||!Number.isFinite(durationSeconds)||durationSeconds<.2)throw new Error("Generated preview audio failed validation");
        const diagnostics=detectAudio(file);
        return response({file,durationSeconds,sampleRate:stream.sample_rate?Number(stream.sample_rate):undefined,sha256:hashFile(file),provider:"chatterbox",model:"multilingual-v3",profileId:input.profileId??null,languageId:input.languageId,pace,exaggeration,cfgWeight:input.cfgWeight,peakDb:diagnostics.peakDb,peakLimited:workerResult.peakLimited??false});
    }catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    profiles:()=>response(audioConfigurationStore.listVoices().filter(profile=>profile.provider==="chatterbox").map(profile=>({...profile,versions:audioConfigurationStore.listVoiceVersions(profile.id)}))),
    updateProfile:(raw:unknown)=>{try{
      const input=z.strictObject({id:safeId,expectedVersion:z.number().int().positive(),name:z.string().trim().min(1).max(100),accent:z.string().max(120),tone:z.string().max(240),pace:z.number().min(.5).max(2),emotionalIntensity:z.number().min(0).max(1),instructions:z.string().max(2000)}).parse(raw);
      const current=audioConfigurationStore.getVoice(input.id);
      if(!current||current.provider!=="chatterbox")throw new Error(`Chatterbox voice profile not found: ${input.id}`);
      if(current.version!==input.expectedVersion)throw new Error(`Voice profile changed since it was loaded (current v${current.version}); reload before saving`);
      const profile=audioConfigurationStore.saveVoice({...current,...input});
      return response({profile,versions:audioConfigurationStore.listVoiceVersions(profile.id)});
    }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    compareVersions:(id:string,fromVersion:number,toVersion:number)=>{try{return response(audioConfigurationStore.compareVoiceVersions(safeId.parse(id),z.number().int().positive().parse(fromVersion),z.number().int().positive().parse(toVersion)));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const projectConfiguration={
    get:(projectId:string)=>{try{const config=getConfig(projectId);const resolved=generalSettings.resolveScopes({profileId:config.productionProfile?.id,profileVersion:config.productionProfile?.version,projectOverrides:config.projectOverrides});if(!resolved.data||resolved.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:resolved.blockingIssues});return response({projectId,overrides:config.projectOverrides,effective:resolved.data.settings,provenance:resolved.data.provenance,stored:{language:config.language,duration:config.duration,fps:config.fps,videoTemplate:config.videoTemplate,scriptTemplate:config.scriptTemplate,providers:config.providers,visualSource:config.visualSource,captions:config.captions,narrationProcessing:config.narrationProcessing}});}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    update:(projectId:string,raw:unknown)=>{try{const config=getConfig(projectId);const patch=generalSettingsSchema.partial().safeParse(raw);if(!patch.success)return response<null>(null,{status:"blocked",validationErrors:validationErrors(patch.error.issues)});const supplied=raw&&typeof raw==="object"&&!Array.isArray(raw)?raw as Record<string,unknown>:{};const changed=Object.keys(supplied);const normalized=Object.fromEntries(changed.map(key=>[key,(patch.data as Record<string,unknown>)[key]]));const overrides={...config.projectOverrides,...normalized};return projectConfiguration.commit(projectId,config,overrides,changed);}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    reset:(projectId:string,path:string)=>{try{const config=getConfig(projectId);const overrides=resetConfigurationOverride(config.projectOverrides,path);return projectConfiguration.commit(projectId,config,overrides,[path.split(".")[0]!]);}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    commit:(projectId:string,current:Config,overrides:Record<string,unknown>,changedFields:string[])=>{try{const resolved=generalSettings.resolveScopes({profileId:current.productionProfile?.id,profileVersion:current.productionProfile?.version,projectOverrides:overrides});if(!resolved.data||resolved.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:resolved.blockingIssues});const value=resolved.data.settings;const changed=new Set(changedFields);let next:Config=configSchema.parse({...current,projectOverrides:overrides});
      if(changed.has("language"))next={...next,language:value.language};
      if(changed.has("duration"))next={...next,duration:value.duration};
      if(changed.has("fps"))next={...next,fps:value.fps};
      if(changed.has("visualPolicy")||changed.has("visualOrdering"))next={...next,visualSource:{...next.visualSource,...(changed.has("visualPolicy")?{policy:value.visualPolicy}:{}),...(changed.has("visualOrdering")?{ordering:value.visualOrdering}:{})}};
      if(changed.has("videoTemplateId")){const video=videoTemplates.get(value.videoTemplateId);if(!video.data||video.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:[`Video Template ${value.videoTemplateId} was not found`]});next={...next,videoTemplate:{...next.videoTemplate,templateId:video.data.id,version:video.data.version}};}
      if(changed.has("scriptTemplateId")){if(value.scriptTemplateId){const script=templates.get(value.scriptTemplateId);if(!script.data||script.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:[`Script Template ${value.scriptTemplateId} was not found`]});next={...next,scriptTemplate:{...next.scriptTemplate,templateId:script.data.id,version:script.data.version}};}else next={...next,scriptTemplate:{...next.scriptTemplate,templateId:undefined,version:undefined}};}
      if([...changed].some((field)=>["llmProvider","llmRoutingPreset","llmTaskRouting","llmFallbacks","ttsProvider","ttsVoice","ttsModel","transcriptionProvider","imageProvider","googleTaskModels","ollamaEndpoint","ollamaModel","comfyuiEndpoint","comfyuiCheckpoint","comfyuiWorkflowId","comfyuiWorkflowVersion"].includes(field)))next={...next,providers:{...next.providers,...(changed.has("llmProvider")?{llm:value.llmProvider}:{}),...(changed.has("llmRoutingPreset")?{llmRoutingPreset:value.llmRoutingPreset}:{}),...(changed.has("ttsProvider")?{tts:value.ttsProvider}:{}),...(changed.has("ttsVoice")?{voice:value.ttsVoice}:{}),...(changed.has("ttsModel")?{googleTts:{...next.providers.googleTts,model:value.ttsModel}}:{}),...(changed.has("transcriptionProvider")?{transcription:value.transcriptionProvider}:{}),...(changed.has("imageProvider")?{image:value.imageProvider}:{}),...(changed.has("googleTaskModels")?{googleTaskModels:value.googleTaskModels}:{}),...(changed.has("llmTaskRouting")?{llmTaskRouting:value.llmTaskRouting}:{}),...(changed.has("llmFallbacks")?{llmFallbacks:value.llmFallbacks}:{}),...(changed.has("ollamaEndpoint")?{ollamaEndpoint:value.ollamaEndpoint}:{}),...(changed.has("ollamaModel")?{model:value.ollamaModel}:{}),...(changed.has("comfyuiEndpoint")?{comfyuiEndpoint:value.comfyuiEndpoint}:{}),...(changed.has("comfyuiCheckpoint")?{comfyuiCheckpoint:value.comfyuiCheckpoint}:{}),...(changed.has("comfyuiWorkflowId")?{comfyuiWorkflowId:value.comfyuiWorkflowId}:{}),...(changed.has("comfyuiWorkflowVersion")?{comfyuiWorkflowVersion:value.comfyuiWorkflowVersion}:{})}};
      if(["comfyuiEndpoint","comfyuiCheckpoint","comfyuiWorkflowId","comfyuiWorkflowVersion"].some((field)=>changed.has(field))){const endpoint=value.comfyuiEndpoint??defaultComfyUrl;const checkpoint=value.comfyuiCheckpoint;const workflowId=value.comfyuiWorkflowId;const workflowVersion=value.comfyuiWorkflowVersion??1;const workflowTemplate=workflowId?resolveImageWorkflowTemplate(workflowId,workflowVersion):next.providers.comfyui?.workflowTemplate;next={...next,providers:{...next.providers,comfyui:endpoint&&checkpoint?comfySettings.parse({...next.providers.comfyui,endpoint,checkpoint,...(workflowId?{workflowId,workflowVersion,workflowTemplate}:{})}):undefined}};}
      if(changed.has("voiceProfile")){
        next={...next,...(value.voiceProfile?{voiceProfileRef:value.voiceProfile}:{voiceProfileRef:undefined,voiceProfile:undefined})};
        if(!value.voiceProfile){const providers={...next.providers,voice:undefined};if(providers.googleTts)providers.googleTts={...providers.googleTts,voice:undefined,accent:undefined,tone:undefined,instructions:undefined};next={...next,providers};}
      }
      if(changed.has("audioProcessingProfile"))next={...next,...(value.audioProcessingProfile?{audioProcessingProfileRef:value.audioProcessingProfile}:{audioProcessingProfileRef:undefined,audioProcessingProfile:undefined})};
      if(changed.has("audioProcessingPreset"))next={...next,narrationProcessing:{preset:value.audioProcessingPreset,...resolveNarrationProcessingPreset(value.audioProcessingPreset)}};
      if(changed.has("subtitlePresetId")){const subtitle=subtitles.showPreset(value.subtitlePresetId);if(!subtitle.data||subtitle.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:[`Subtitle Preset ${value.subtitlePresetId} was not found`]});next={...next,captions:{...next.captions,presetId:subtitle.data.id,presetVersion:subtitle.data.version}};}
      if(changed.has("visualPolicy")||changed.has("visualOrdering")||changed.has("videoTemplateId")||changed.has("scriptTemplateId")||changed.has("subtitlePresetId")||changed.has("voiceProfile")||changed.has("audioProcessingPreset")||changed.has("audioProcessingProfile")){const audioResolved=audioConfiguration.resolveForProduction(next);if(!audioResolved.data||audioResolved.status!=="completed")return response<null>(null,{status:"blocked",blockingIssues:audioResolved.blockingIssues});next=configSchema.parse(audioResolved.data);}
      writeJson(configPath(projectId),next);return projectConfiguration.get(projectId);}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const youtubeConfigurationStore=new YoutubeConfigurationStore();
  const youtubeConfiguration={
    descriptions:()=>response(youtubeConfigurationStore.descriptions()),
    descriptionVersions:(id:string)=>response(youtubeConfigurationStore.descriptionVersionList(id)),
    description:(id:string,version?:number)=>{const item=youtubeConfigurationStore.description(id,version);return item?response(item):response<null>(null,{status:"failed",blockingIssues:[`Description template not found: ${id}`]});},
    saveDescription:(raw:unknown)=>{try{return response(youtubeConfigurationStore.saveDescription(raw));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    duplicateDescription:(id:string,newId:string,name?:string)=>{try{return response(youtubeConfigurationStore.duplicateDescription(id,newId,name));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    thumbnails:()=>response(youtubeConfigurationStore.thumbnails()),
    thumbnailVersions:(id:string)=>response(youtubeConfigurationStore.thumbnailVersionList(id)),
    thumbnail:(id:string,version?:number)=>{const item=youtubeConfigurationStore.thumbnail(id,version);return item?response(item):response<null>(null,{status:"failed",blockingIssues:[`Thumbnail template not found: ${id}`]});},
    saveThumbnail:(raw:unknown)=>{try{return response(youtubeConfigurationStore.saveThumbnail(raw));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    duplicateThumbnail:(id:string,newId:string,name?:string)=>{try{return response(youtubeConfigurationStore.duplicateThumbnail(id,newId,name));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    applyToConfig:(config:Config,selection:import("./youtube-configuration.ts").YoutubeTemplateSelection)=>{try{return response(youtubeConfigurationStore.applyToConfig(config,selection));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    applyChannelProfile:(config:Config,profile:import("./creative-studio.ts").ChannelProfile,explicitlyAuthorized:boolean)=>{try{return response(authorizeChannelProfileForMetadata(config,profile,explicitlyAuthorized));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const backups={
    list:()=>response(listSqliteBackups()),
    retention:()=>response(readSqliteBackupRetention()),
    previewPrune:(keepNewest:number)=>{try{return response(previewSqliteBackupPrune(keepNewest));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    prune:(keepNewest:number,confirmed:boolean)=>{try{return response(pruneSqliteBackups(keepNewest,confirmed));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    create:()=>{try{const result=createSqliteBackup();return response({id:result.manifest.id,createdAt:result.manifest.createdAt,databaseCount:result.manifest.databaseCount,items:result.manifest.items.map(item=>({file:item.file,bytes:item.bytes,sha256:item.sha256}))});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    inspect:(id:string)=>{try{const result=readSqliteBackup(id);return response({manifest:result.manifest,checks:result.checks,valid:result.valid,restorePlan:result.restorePlan});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    compare:(leftId:string,rightId:string)=>{try{return response(compareSqliteBackups(leftId,rightId));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    restoreIsolated:(id:string)=>{try{return response(restoreSqliteBackupIsolated(id));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const render = { preview: (config: Config, store: Store, journal: Journal, signal?: AbortSignal) => production.runStage(config, "youtube", "preview", {store, journal, signal}),
    final: (config: Config, store: Store, journal: Journal, signal?: AbortSignal) => production.runStage(config, "youtube", "final", {store, journal, signal}) };
  const approval = { request: (config: Config, format: "youtube" | "shorts", store?: Store, journal?: Journal) => production.runStage(config, format, "approval", {store, journal}) };
  const content = Object.fromEntries(outputTargets.map((target) => [target.replace(/-([a-z])/gu, (_match, char: string) => char.toUpperCase()),
    (config: Config, format: "youtube" | "shorts", options?: {signal?: AbortSignal}) => production.runStage(config, format, outputStage(target), options)]));
  const audio = {import: (config: Config, format: "youtube" | "shorts", options?: {signal?: AbortSignal}) => production.runStage(config, format, "audio-import", options),
    narration: content.narrationAudio, processingPresets: () => response(narrationProcessingPresets()),
    setProcessingPreset(projectId: string, preset: string) {
      if (!audioProcessingPresetNames.includes(preset as (typeof audioProcessingPresetNames)[number])) {
        return response<null>(null, {status: "blocked", blockingIssues: [`Unknown narration processing preset: ${preset}`]});
      }
      const config = getConfig(projectId);
      config.narrationProcessing = {preset: preset as typeof config.narrationProcessing.preset,
        ...resolveNarrationProcessingPreset(preset as typeof config.narrationProcessing.preset)};
      writeJson(configPath(projectId), config);
      return response({projectId, narrationProcessing: config.narrationProcessing}, {availableActions: ["run narration stage", "inspect audio diagnostics"]});
    }};
  const visualIntelligence = {
    metadata: () => response({qualityPresets:new ImageQualityPresetStore().list(),candidateModes:["single","multiple","regenerate-on-failure","manual","automatic"],
      promptEnhancementModes:["disabled","append-style","prepend-style","model-aware","full-art-direction"],interpretationStrategies:["literal","contextual","metaphor","environmental","character","object","educational","historical"],
      defaultWorkflow:"built-in-sd15-basic",manualPromptPolicy:"Exact user prompts are preserved by default; enhancement is opt-in",paidProviders:[]}),
    hardware: async (endpoint?:string) => { try { return response(await detectHardware({endpoint})); } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    models: async (endpoint?:string) => { try { return response(await discoverImageModels({endpoint})); } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    validateModel: async (id:string,endpoint?:string) => { try { return response(await validateImageModel(id,{endpoint})); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    workflows: async (endpoint?:string) => { try { const catalog=await discoverImageModels({endpoint});const workflows=listImageWorkflows();const active=await checkComfyUI(endpoint);
      if(active.available){const settings=comfySettings.parse({checkpoint:active.model});await validateComfyWorkflow(settings);const builtin=workflows.find((item)=>item.id==="built-in-sd15-basic");if(builtin)builtin.validationStatus="validated";}
      return response({items:workflows,presets:workflowPresets(catalog.models,workflows),serverAvailable:catalog.serverAvailable,customNodesActive:catalog.customNodesActive,installedCustomNodes:catalog.installedCustomNodes});
      }catch(error){return response<null>(null,{status:"failed",warnings:[error instanceof Error?error.message:String(error)]});} },
    importWorkflow: async (file:string,id:string,name:string,endpoint?:string) => { try { return response(await importImageWorkflow(file,id,name,{endpoint})); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    workflowRegistry:{
      importOffline:(file:string,id:string,name:string)=>{try{return response(importImageWorkflowOffline(file,id,name));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
      versions:(id:string)=>response(listImageWorkflowVersions(id)),
      export:(id:string,version?:number)=>{try{return response(exportImageWorkflow(id,version));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
      updateBindings:(id:string,version:number,bindings:unknown)=>{try{const updated=updateImageWorkflowBindings(id,version,bindings);return response(updated,{warnings:["This creates a new immutable workflow revision. ComfyUI runtime compatibility remains separate and is not inferred from local graph validation."]});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
      validate:(id:string,version?:number)=>{try{const workflow=exportImageWorkflow(id,version);const report=validateImageWorkflowContract(workflow);return response({workflow:{id:workflow.id,version:workflow.version,validationStatus:workflow.validationStatus},...report},{status:report.valid?"completed":"blocked",blockingIssues:report.errors,warnings:report.warnings});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
      preferences:()=>response(getWorkflowPreferences()),
      savePreferences:(raw:unknown)=>{try{return response(saveWorkflowPreferences(raw),{warnings:["Selecting a workflow does not certify ComfyUI compatibility; production validates nodes and model bindings before generation."]});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    },
    registry: () => response(visualRegistryStatus()),
    styles: {
      list: () => response(new VisualStyleStore().list()),
      versions: (id:string) => response(new VisualStyleStore().versions(id)),
      get: (id:string,version?:number) => { try { return response(new VisualStyleStore().get(id,version)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      save: (input:unknown) => { try { return response(new VisualStyleStore().save(input)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      duplicate: (id:string,nextId:string,name:string) => { try { return response(new VisualStyleStore().duplicate(id,nextId,name)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      export: (id:string,version?:number) => { try { return response(new VisualStyleStore().export(id,version)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      import: (raw:unknown) => { try { return response(new VisualStyleStore().import(raw)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    },
    bibleTemplates: {
      list: () => response(listVisualBibleTemplates()),
      get: (id:string,version?:number) => { try { return response(getVisualBibleTemplate(id,version)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      save: (input:unknown) => { try { return response(saveVisualBibleTemplate(input)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      duplicate: (id:string,nextId:string,name:string) => { try { return response(duplicateVisualBibleTemplate(id,nextId,name)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      applyToProject: (projectId:string,id:string,version:number) => { try { if(!Number.isInteger(version)||version<1)throw new Error("An explicit positive Visual Bible template version is required");const template=getVisualBibleTemplate(id,version);const safeProjectId=safeId.parse(projectId);const bible=saveVisualBible({...template,projectId:safeProjectId,id:`visual-bible-${safeProjectId}`,sourceTemplateId:template.id,sourceTemplateVersion:template.version});return response(bible,{warnings:["The reusable Visual Bible was copied as a new project version. Existing prompts and images were preserved."],generatedOutputs:[{type:"visual-bible",path:join(workspace,".studio","visual-registry","bibles",`${safeProjectId}.json`),status:"available"}]}); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    },
    qualityPresets: {
      list: () => response(new ImageQualityPresetStore().list()),
      versions: (id:string) => response(new ImageQualityPresetStore().versions(id)),
      get: (id:string,version?:number) => { try { return response(new ImageQualityPresetStore().get(id,version)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      save: (preset:unknown) => { try { return response(new ImageQualityPresetStore().save(preset)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      duplicate: (id:string,newId:string,name?:string) => { try { return response(new ImageQualityPresetStore().duplicate(id,newId,name)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      export: (id:string,version?:number) => { try { return response(new ImageQualityPresetStore().export(id,version)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    },
    bible: {
      get: (projectId:string) => { try { const bible=loadVisualBible(projectId); return bible?response(bible):response<null>(null,{status:"blocked",blockingIssues:["Project has no saved Visual Bible"]}); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      save: (projectId:string,input:Record<string,unknown>) => {try{const bible=saveVisualBible({...input,projectId,id:`visual-bible-${safeId.parse(projectId)}`,name:String(input.name??getConfig(projectId).topic)});return response(bible,{warnings:["Visual Bible changes do not regenerate existing prompts or images; review dependency impact and regenerate selected assets explicitly."],generatedOutputs:[{type:"visual-bible",path:join(workspace,".studio","visual-registry","bibles",`${projectId}.json`),status:"available"}]});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
      generate: (projectId:string,styleId?:string) => { try { const config=getConfig(projectId);const style=styleId?new VisualStyleStore().get(styleId):undefined;
        const bible=generateVisualBible({projectId,topic:config.topic,language:config.language,style});config.visualBible={artDirection:bible.artDirection,colorPalette:bible.colorPalette,
          lightingStyle:bible.lighting,cameraStyle:bible.cameraLanguage.join("; "),historicalPeriod:"",environments:bible.environments.map(({description})=>description),
          recurringCharacters:bible.characters.map(({physicalDescription})=>physicalDescription),consistencyRequirements:bible.compositionRules,negativePromptRules:bible.prohibitedElements};writeJson(configPath(projectId),config);
        return response(bible,{generatedOutputs:[{type:"visual-bible",path:join(projectState(projectId),"visual-registry-bible.json"),status:"available"}]});
      } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    },
    artDirection: (input:{projectId?:string;topic:string;narration:string;index:number;previous?:{subject:string;composition:string}[];styleId?:string}) => {
      try { const style=input.styleId?new VisualStyleStore().get(input.styleId):undefined;const bible=input.projectId?loadVisualBible(input.projectId):undefined;
        return response(generateArtDirectedConcept({...input,style,bible})); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); }
    },
    resolvePrompt: (input:Parameters<typeof resolveModelPrompt>[0]) => { try { return response(resolveModelPrompt(input)); } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    quality: {
      validate: (file:string,options?:{expectedWidth?:number;expectedHeight?:number;allowTransparency?:boolean;minimumContrast?:number}) => { try { return response(validateGeneratedImage(file,options)); } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      inspectDirectory: (directory:string) => { try { return response(inspectImageDirectory(directory)); } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      upscale: (input:string,output:string,scale=2) => { try { return response(upscaleLocalImage(input,output,scale),{generatedOutputs:[{type:"derived-image",path:output,status:"available"}]}); } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
    },
    candidates: {
      policy: (mode:"single"|"multiple"|"regenerate-on-failure"|"manual"|"automatic",count:number,maxAttempts:number) => response(candidatePolicy(mode,count,maxAttempts)),
      generate: async (input:{projectId:string;sceneId:string;narration:string;prompt?:string;negativePrompt?:string;styleId?:string;qualityPreset?:string;enhancement?:"disabled"|"append-style"|"prepend-style"|"model-aware"|"full-art-direction";seed?:number;signal?:AbortSignal}) => {
        try {
          const config=getConfig(input.projectId);if(config.visualSource.policy==="ImportedAssetsOnly")throw new Error("ImportedAssetsOnly forbids image generation and provider initialization");
          if(config.providers.image!=="comfyui"||!config.providers.comfyui)throw new Error("Select and configure ComfyUI for this project before generating an image candidate");
          const sceneId=safeId.parse(input.sceneId);const style=new VisualStyleStore().get(input.styleId??"technology-game-development");const persistedBible=loadVisualBible(input.projectId);
          const bible=persistedBible??(config.visualBible?{id:`visual-bible-${input.projectId}`,projectId:input.projectId,name:config.topic,version:1,artDirection:config.visualBible.artDirection,
            medium:style.artisticMedium,colorPalette:config.visualBible.colorPalette,lighting:config.visualBible.lightingStyle,compositionRules:config.visualBible.consistencyRequirements,
            cameraLanguage:config.visualBible.cameraStyle.split("; "),environments:config.visualBible.environments.map((description,index)=>({id:`environment-${index+1}`,description,period:"",materials:[],lighting:"",objects:[]})),characters:[],context:config.visualBible.historicalPeriod,
            recurringElements:[],motifs:[],prohibitedElements:config.visualBible.negativePromptRules,referenceImages:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}:undefined);
          const quality=resolveProjectImageQualityPreset(new ImageQualityPresetStore(),config.visualQualityPresetRef,input.qualityPreset);const source=projectVisualScene(input.projectId,sceneId);
          const inventory=await discoverImageModels({endpoint:config.providers.comfyui.endpoint});const selectedModel=inventory.models.find((entry)=>entry.id.endsWith(":"+config.providers.comfyui!.checkpoint));
          if(!selectedModel)throw new Error("The configured ComfyUI model is not present in the validated local model inventory");
          const sceneNarration=input.narration||String(source.scene?.spokenContent??(Array.isArray(source.scene?.narration)?(source.scene?.narration as string[]).join(" "):""));
          if(!sceneNarration.trim())throw new Error("Provide the real narrated content for this storyboard scene");
          const concept=generateArtDirectedConcept({topic:config.topic,narration:sceneNarration,index:Number(sceneId.match(/\d+/u)?.[0]??0),bible,style});const manual=Boolean(input.prompt);
          const mode=input.enhancement??"disabled";const resolved=resolveModelPrompt({original:input.prompt??concept.prompt,source:manual?"user":"generated",architecture:selectedModel.architecture,mode,style,bible});
          const seed=input.seed??seedFor("scene-derived",{projectId:input.projectId,sceneId});const directory=join(projectState(input.projectId),"visual-candidates",sceneId);mkdirSync(directory,{recursive:true});
          const cacheKey=fingerprint({sceneNarration,prompt:resolved.resolved,negativePrompt:input.negativePrompt??concept.negativePrompt,provider:"comfyui",model:config.providers.comfyui.checkpoint,
            workflow:config.providers.comfyui.workflowTemplate??"built-in-sd15-basic",styleId:style.id,styleVersion:style.version,bibleVersion:bible?.version,qualityId:quality.id,qualityVersion:quality.version,seed});
          for(const existing of readdirSync(directory).filter((name)=>name.endsWith(".json"))){try{const prior=JSON.parse(readFileSync(join(directory,existing),"utf8")) as {cacheKey?:string;file?:string};if(prior.cacheKey===cacheKey&&prior.file&&existsSync(prior.file))return response({file:prior.file,metadataFile:join(directory,existing),metadata:prior,cached:true},{warnings:["Reused a cached candidate; no ComfyUI request was made."],generatedOutputs:[{type:"image-candidate",path:prior.file,status:"available"}]});}catch{/* a corrupt prior candidate metadata file is ignored */}}
          const started=Date.now();
          const negativePrompt=selectedModel.negativePromptBehavior==="supported"?(input.negativePrompt??(manual?"":concept.negativePrompt)):"";
          const buffer=await generateComfyImage(config.providers.comfyui,resolved.resolved,seed,input.signal??new AbortController().signal,{negativePrompt,
            width:quality.width,height:quality.height,steps:quality.steps,cfg:quality.cfg,sampler:quality.sampler,scheduler:quality.scheduler,denoise:quality.denoise,
            owner:{projectId:input.projectId,stage:"visual-candidate",requestKey:cacheKey}});
          const version=Date.now();const file=join(directory,`candidate-v${version}.png`);writeFileSync(file,buffer);
          const validation=validateGeneratedImage(file);const meta={version:1,projectId:input.projectId,sceneId:input.sceneId,file,originalPrompt:resolved.original,resolvedPrompt:resolved.resolved,negativePrompt,
            cacheKey,narration:sceneNarration,originalImage:source.originalImage,originalPromptForScene:source.scene?.imagePrompt,originalConcept:source.scene?.visualDescription,
            promptFormat:resolved.format,enhancement:mode,model:config.providers.comfyui.checkpoint,modelArchitecture:selectedModel.architecture,workflow:config.providers.comfyui.workflowTemplate??"built-in-sd15-basic",seed,
            qualityPreset:{id:quality.id,version:quality.version},settings:{steps:quality.steps,cfg:quality.cfg,sampler:quality.sampler,scheduler:quality.scheduler,width:quality.width,height:quality.height,aspectRatio:quality.aspectRatio,seedPolicy:quality.seedPolicy},
            visualBibleVersion:bible?.version,styleId:style?.id,styleVersion:style?.version,generatedAt:new Date().toISOString(),generationMs:Date.now()-started,validation,approval:"pending",originalAssetPreserved:true};
          const metadataFile=file.replace(/\.png$/u,".json");const candidateMeta={...meta,reviewStatus:"pending-human-review",semanticAdherence:"not-automated-no-compatible-local-vision-model",technicalQuality:validation.valid?"passed":"failed"};writeJson(metadataFile,candidateMeta);return response({file,metadataFile,metadata:candidateMeta},{generatedOutputs:[{type:"image-candidate",path:file,status:"needs-review"},
            {type:"image-candidate-metadata",path:metadataFile,status:"available"}],warnings:validation.warnings});
        } catch(error) { return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]}); }
      },
    },
    benchmark: {
      summarize: (rows:{seconds:number;valid:boolean;vramMiB?:number;bytes:number}[]) => response(benchmarkSummary(rows)),
      capacity: (input:{averageGenerationSeconds:number;usableRate:number;averageUpscaleSeconds?:number;images:number;modelLoadSeconds?:number;contentionFactor?:number;averageImageBytes?:number}) => response(estimateProductionCapacity(input)),
      report: (projectId:string) => {try{const directory=join(projectState(safeId.parse(projectId)),"visual-candidates");if(!existsSync(directory))throw new Error("No generated image candidates are available for this project");const rows:Record<string,unknown>[]=[];for(const scene of readdirSync(directory,{withFileTypes:true}).filter((entry)=>entry.isDirectory()))for(const name of readdirSync(join(directory,scene.name)).filter((item)=>item.endsWith(".json"))){const metadataPath=join(directory,scene.name,name);const item=JSON.parse(readFileSync(metadataPath,"utf8")) as Record<string,unknown>;const image=typeof item.file==="string"?item.file:metadataPath.replace(/\.json$/u,".png");if(typeof item.generationMs==="number"&&item.validation&&typeof item.validation==="object")rows.push({...item,file:image,reviewStatus:item.reviewStatus??"pending-human-review",semanticAdherence:item.semanticAdherence??"not-automated-no-compatible-local-vision-model"});}if(!rows.length)throw new Error("No benchmarkable image candidate metadata was found");const summary=benchmarkSummary(rows.map((item)=>({seconds:Number(item.generationMs)/1000,valid:Boolean((item.validation as {valid?:boolean}).valid),bytes:existsSync(String(item.file??""))?statSync(String(item.file)).size:0})));const result={version:1,projectId,generatedAt:new Date().toISOString(),provider:"ComfyUI local",model:rows[0]?.model,workflow:rows[0]?.workflow,qualityPreset:rows[0]?.qualityPreset,summary,candidates:rows.map(({sceneId,file,generationMs,validation,settings,seed,approval,reviewStatus,semanticAdherence})=>({sceneId,file,generationMs,validation,settings,seed,approval,reviewStatus,semanticAdherence})),limitations:["No compatible local vision model was installed; prompt adherence remains pending human review.","Technical checks detect corrupt, blank, low-detail and near-duplicate images but cannot rate aesthetics or narrative relevance."]};const file=join(directory,"visual-benchmark-report.json");writeJson(file,result);return response({...result,file},{generatedOutputs:[{type:"visual-benchmark-report",path:file,status:"available"}]});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    },
  repair: {
      plan: (projectId:string,requestedIds?:string[]) => { try { const config=getConfig(projectId);const audio=existsSync(config.inputs.narrationAudio??"")?config.inputs.narrationAudio:undefined;
        const storyboardPath=join(workspace,"out",projectId,"phase2","storyboard.json");const storyboard=existsSync(storyboardPath)?JSON.parse(readFileSync(storyboardPath,"utf8")) as {scenes?:{id:string;narration?:string[];spokenContent?:string;imagePrompt?:string;visualDescription?:string}[]}|{id:string;narration?:string[];spokenContent?:string;imagePrompt?:string;visualDescription?:string}[]:undefined;
        const sourceScenes=Array.isArray(storyboard)?storyboard:storyboard?.scenes??[];const assetsPath=join(workspace,"out",projectId,"phase2","assets.json");
        const assetsManifest=existsSync(assetsPath)?JSON.parse(readFileSync(assetsPath,"utf8")) as {assets:{id:string;path:string;provider:string;sha256:string}[];byScene:Record<string,{ids:string[]}>}:undefined;const assetsById=new Map((assetsManifest?.assets??[]).map((asset)=>[asset.id,asset]));
        const chosen=requestedIds?.length?sourceScenes.filter((scene)=>requestedIds.includes(scene.id)):sourceScenes.slice(0,10);
        const scenes=chosen.map((scene,index)=>{const narration=scene.spokenContent??scene.narration?.join(" ")??"";const originalAsset=assetsById.get(assetsManifest?.byScene[scene.id]?.ids?.[0]??"");const originalImage=originalAsset?join(workspace,"public",originalAsset.path):undefined;
          return{sceneId:scene.id,narration,originalPrompt:scene.imagePrompt??"",originalConcept:scene.visualDescription??"",originalImage:originalImage&&existsSync(originalImage)?originalImage:undefined,
            originalProvider:originalAsset?.provider,originalContentHash:originalAsset?.sha256,improved:generateArtDirectedConcept({topic:config.topic,narration,index,bible:loadVisualBible(projectId)})};});
        return response({projectId,topic:config.topic,audioPreserved:Boolean(audio),storyboardAvailable:Boolean(storyboard),selectedScenes:scenes,originalsDirectory:join(workspace,".studio","comfyui","source","output","dvs"),candidatesDirectory:join(projectState(projectId),"visual-candidates"),recommendation:"Generate one local candidate per selected scene, keep each original untouched, and inspect a side-by-side comparison before approving replacement."},
          {warnings:scenes.length?[]:["No saved storyboard artifact found for this project; repair candidates require scene IDs and narration text."],availableActions:["generate isolated visual candidate","review comparison","approve candidate"]});
      } catch(error) { return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]}); } },
      report: (projectId:string) => { try { const directory=join(projectState(projectId),"visual-candidates");if(!existsSync(directory))throw new Error("No visual candidates are available for comparison");
        const rows:Record<string,unknown>[]=[];for(const sceneDir of readdirSync(directory,{withFileTypes:true}).filter((item)=>item.isDirectory()))for(const item of readdirSync(join(directory,sceneDir.name)).filter((name)=>name.endsWith(".json"))){
          const metadataPath=join(directory,sceneDir.name,item);const meta=JSON.parse(readFileSync(metadataPath,"utf8")) as Record<string,unknown>;const candidateFile=typeof meta.file==="string"?meta.file:metadataPath.replace(/\.json$/u,".png");if(existsSync(candidateFile)){rows.push({...meta,file:candidateFile,reviewStatus:meta.reviewStatus??"pending-human-review",semanticAdherence:meta.semanticAdherence??"not-automated-no-compatible-local-vision-model"});}}
        if(!rows.length)throw new Error("No generated visual candidates are available for comparison");const reportFile=join(directory,"comparison-report.html");const escape=(v:string)=>v.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
        const local=(file:string)=>relative(dirname(reportFile),file).replaceAll("\\","/").split("/").map(encodeURIComponent).join("/");
        const cards=rows.map((row)=>{const original=typeof row.originalImage==="string"&&existsSync(row.originalImage)?`<img src="${escape(local(row.originalImage))}" alt="Original" loading="lazy">`:`<div class="missing">Original image unavailable</div>`;
          const candidate=typeof row.file==="string"?`<img src="${escape(local(row.file))}" alt="New ComfyUI candidate" loading="lazy">`:"";
          return`<article><h2>${escape(String(row.sceneId??"Scene"))}</h2><p>${escape(String(row.narration??""))}</p><div class="pair"><section><h3>Original · ${escape(String(row.model??"ComfyUI"))}</h3>${original}<pre>${escape(String(row.originalPrompt??""))}</pre></section><section><h3>Candidate · ${escape(String(row.model??"ComfyUI"))}</h3>${candidate}<pre>${escape(String(row.resolvedPrompt??""))}</pre><p>seed ${escape(String(row.seed??""))} · ${escape(String(row.generationMs??""))} ms · quality ${escape(JSON.stringify(row.validation??{}))}</p></section></div><p class="state">Approval: ${escape(String(row.approval??"pending"))}; originals are preserved.</p></article>`;}).join("\n");
        writeFileSync(reportFile,`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Comparativo visual · ${escape(projectId)}</title><style>body{font:16px system-ui;background:#101319;color:#eceff4;margin:2rem}article{border:1px solid #38404c;border-radius:12px;padding:1.25rem;margin:1.5rem 0;background:#191e27}h1,h2,h3{margin:.35rem 0 .7rem}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}section img{width:100%;height:auto;aspect-ratio:16/9;object-fit:contain;background:#080a0e;border-radius:8px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#0c0f14;padding:1rem;border-radius:8px;max-height:16rem;overflow:auto}.state{color:#f0c674}.missing{padding:4rem 1rem;background:#0c0f14;color:#999}@media(max-width:800px){.pair{grid-template-columns:1fr}}</style><h1>Comparação de imagens</h1><p>${escape(projectId)} · ${rows.length} candidatos · nenhum original foi substituído</p>${cards}</html>\n`,"utf8");
        return response({projectId,path:reportFile,candidateCount:rows.length,rows},{generatedOutputs:[{type:"visual-repair-comparison",path:reportFile,status:"available"}]});
      }catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});} },
    },
  };
  const visualLibrary = {
    list:(options?:Parameters<typeof listVisualAssets>[0])=>response(listVisualAssets(options)),
    get:(id:string)=>{const item=getVisualAsset(safeId.parse(id));return item?response(item):response<null>(null,{status:"failed",blockingIssues:["Visual asset not found"]});},
    import:(input:{path:string;title?:string;tags?:string[];projectId?:string;sceneId?:string})=>{try{const checked=inspectLocalFile(input.path,"images");const report=validateGeneratedImage(checked.path);if(!report.valid)throw new Error("Image validation failed: "+report.issues.join(", "));const item=registerVisualAsset({title:input.title?.trim()||basename(checked.name,extname(checked.name)),path:checked.path,hash:report.contentHash,source:"imported",width:report.width??0,height:report.height??0,format:report.format??extname(checked.path).slice(1),sizeBytes:statSync(checked.path).size,projectId:input.projectId,sceneId:input.sceneId,qualityStatus:report.valid?"passed":"failed",tags:input.tags??[],metadata:{validation:report,origin:"user-provided"}});return response(item,{warnings:report.warnings,generatedOutputs:[{type:"visual-library-image",path:item.path,status:"available"}]});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    update:(id:string,changes:Parameters<typeof updateVisualAsset>[1])=>{try{return response(updateVisualAsset(safeId.parse(id),changes));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    setThumbnailRights:(id:string,raw:unknown|null)=>{try{const asset=getVisualAsset(safeId.parse(id));if(!asset)return response<null>(null,{status:"blocked",blockingIssues:["Visual asset not found"]});const checked=response(inspectLocalFile(asset.path,"images"));if(checked.status!=="completed"||!checked.data)return response<null>(null,{status:"blocked",blockingIssues:["Thumbnail reference must remain inside an approved local image root"]});if(hashFile(checked.data.path)!==asset.hash)return response<null>(null,{status:"blocked",blockingIssues:["Image content changed since it was added to the Visual Library; re-import and review it before use"]});const rights=raw===null?null:thumbnailReferenceRightsSchema.parse(raw);return response(setVisualAssetThumbnailRights(asset.id,rights));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    resolveThumbnailReferences:(projectId:string,ids:string[])=>{try{safeId.parse(projectId);if(ids.length>4||new Set(ids).size!==ids.length)throw new Error("Select up to four different thumbnail reference images");const references=ids.map(id=>{const asset=getVisualAsset(safeId.parse(id));if(!asset||asset.archived)throw new Error(`Visual reference ${id} is unavailable or archived`);if(asset.projectId&&asset.projectId!==projectId)throw new Error(`Visual reference ${id} belongs to another project`);if(asset.approval!=="approved"||asset.qualityStatus!=="passed")throw new Error(`Visual reference ${id} must pass quality checks and receive human approval`);const rights=thumbnailReferenceRightsSchema.parse(asset.metadata.thumbnailReferenceRights);const checked=response(inspectLocalFile(asset.path,"images"));if(checked.status!=="completed"||!checked.data)throw new Error(`Visual reference ${id} is outside approved local image roots`);if(hashFile(checked.data.path)!==asset.hash)throw new Error(`Visual reference ${id} changed after its rights review`);return{file:checked.data.path,sha256:asset.hash,kind:"image" as const,owner:rights.owner,attribution:rights.attribution,licenseUrl:rights.licenseUrl,commercialUse:true as const,derivativeUse:true as const,archival:rights.archival};});return response(references);}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    archive:(id:string,archived:boolean)=>{try{return response(archiveVisualAsset(safeId.parse(id),archived));}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    duplicate:(id:string)=>{try{return response(duplicateVisualAssetReference(safeId.parse(id)));}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    remove:(id:string,confirmed:boolean)=>{try{return response(deleteVisualAssetReference(safeId.parse(id),confirmed));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    prompts:{list:(query?:string)=>response(listSavedVisualPrompts(query)),versions:(id:string)=>response(listSavedVisualPromptVersions(safeId.parse(id))),save:(input:Parameters<typeof saveVersionedVisualPrompt>[0])=>{try{return response(saveVersionedVisualPrompt(input));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},lock:(id:string,locked:boolean)=>{try{return response(lockVisualPrompt(safeId.parse(id),locked));}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}},remove:(id:string,confirmed:boolean)=>{try{return response(deleteSavedVisualPrompt(safeId.parse(id),confirmed));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}}},
  };
  const visualStudio = {
    standalone: {
      generate: async(input:{prompt:string;negativePrompt?:string;modelId:string;workflowId?:string;workflowVersion?:number;qualityPresetId?:string;styleId?:string;width?:number;height?:number;seed?:number;steps?:number;cfg?:number;sampler?:string;scheduler?:string;enhancement?:"disabled"|"append-style"|"prepend-style"|"full-art-direction";bypassCache?:boolean;signal?:AbortSignal;endpoint?:string})=>{
        try{
          if(!input.prompt.trim())throw new Error("Enter a positive image prompt");
          const inventory=await discoverImageModels({endpoint:input.endpoint});const model=inventory.models.find(item=>item.id===input.modelId);
          if(!model||model.installationStatus!=="installed"||model.validationStatus!=="validated")throw new Error("Select an installed, validated ComfyUI image model");
          const prefs=getWorkflowPreferences();const defaultRef=prefs.defaultWorkflow??{id:"built-in-sd15-basic",version:1};const workflowId=input.workflowId??defaultRef.id;const workflowVersion=input.workflowVersion??(input.workflowId?listImageWorkflowVersions(workflowId).at(-1)?.version:defaultRef.version)??1;const workflow=workflowId==="built-in-sd15-basic"?listImageWorkflows().find(item=>item.id===workflowId&&item.version===workflowVersion):listImageWorkflowVersions(workflowId).find(item=>item.version===workflowVersion);
          assertStandaloneWorkflowSelection(workflow,model.architecture);
          const style=input.styleId?new VisualStyleStore().get(input.styleId):undefined;
          const quality=new ImageQualityPresetStore().get(input.qualityPresetId??"balanced");
          const positive=resolveModelPrompt({original:input.prompt,source:"user",architecture:model.architecture,mode:input.enhancement??"disabled",style}).resolved;
          const negative=model.negativePromptBehavior==="supported"?input.negativePrompt??"":"";
          const seed=input.seed??seedFor("scene-derived",{projectId:"standalone-visual",sceneId:fingerprint({positive,model:model.id,workflow:workflow.id}).slice(0,48)});
          const width=input.width??quality.width,height=input.height??quality.height;
          const settings=comfySettings.parse({endpoint:inventory.endpoint,checkpoint:model.id.split(":").at(-1),workflowTemplate:resolveImageWorkflowTemplate(workflow.id,workflow.version),width,height,steps:input.steps??Number(workflow.sampling.steps??prefs.parameters.steps??quality.steps),cfg:input.cfg??Number(workflow.sampling.cfg??prefs.parameters.cfg??quality.cfg),sampler:input.sampler??String(workflow.sampling.sampler??prefs.parameters.sampler??quality.sampler),scheduler:input.scheduler??String(workflow.sampling.scheduler??prefs.parameters.scheduler??quality.scheduler),denoise:workflow.bindings.denoise?Number(workflow.sampling.denoise??prefs.parameters.denoise??quality.denoise):quality.denoise,negativePrompt:negative});
          await validateComfyWorkflow(settings,input.signal);
          const cacheKey=fingerprint({model:model.id,modelHash:model.fileHash,workflow:workflow.id,version:workflow.version,prompt:positive,negative,seed,width,height,steps:settings.steps,cfg:settings.cfg,sampler:settings.sampler,scheduler:settings.scheduler,quality:quality.id,styleId:style?.id,styleVersion:style?.version});
          const directory=join(workspace,".studio","visual-library","generated");mkdirSync(directory,{recursive:true});const metadataPath=join(directory,`${cacheKey}.json`);if(!input.bypassCache&&existsSync(metadataPath)){const previous=JSON.parse(readFileSync(metadataPath,"utf8")) as {path:string;assetId?:string;metadata?:Record<string,unknown>};if(existsSync(previous.path)){const asset=previous.assetId?getVisualAsset(previous.assetId):undefined;return response({asset:asset??null,path:previous.path,metadata:previous.metadata,cached:true},{warnings:["Reused an identical local image generation; no ComfyUI request was made."],generatedOutputs:[{type:"visual-library-image",path:previous.path,status:"available"}]});}}
          const started=Date.now();const png=await generateComfyImage(settings,positive,seed,input.signal??new AbortController().signal,{negativePrompt:negative,width,height,steps:settings.steps,cfg:settings.cfg,sampler:settings.sampler,scheduler:settings.scheduler,owner:{projectId:"standalone-visual",stage:"visual-library",requestKey:cacheKey}});
          const path=join(directory,`${cacheKey}${input.bypassCache?`-${randomUUID().slice(0,8)}`:""}.png`);writeFileSync(path,png);const report=validateGeneratedImage(path,{expectedWidth:width,expectedHeight:height});const asset=registerVisualAsset({title:`${input.prompt.trim().slice(0,70)}${input.prompt.trim().length>70?"…":""}`,path,hash:report.contentHash,source:"generated",width:report.width??width,height:report.height??height,format:"png",sizeBytes:statSync(path).size,prompt:positive,negativePrompt:negative,model:model.displayName,workflow:workflow.id,seed,generationMs:Date.now()-started,qualityStatus:report.valid?"passed":"failed",tags:[],metadata:{modelId:model.id,modelArchitecture:model.architecture,modelLicense:model.license,workflowVersion:workflow.version,qualityPresetId:quality.id,qualityPresetVersion:quality.version,styleId:style?.id,styleVersion:style?.version,settings:{width,height,steps:settings.steps,cfg:settings.cfg,sampler:settings.sampler,scheduler:settings.scheduler,seed},validation:report,cacheKey}});
          const result={path,asset,metadata:{model,workflow:{id:workflow.id,name:workflow.name,version:workflow.version},qualityPreset:{id:quality.id,version:quality.version},settings:{width,height,steps:settings.steps,cfg:settings.cfg,sampler:settings.sampler,scheduler:settings.scheduler,seed},generationMs:asset.generationMs,validation:report}};writeJson(input.bypassCache?path.replace(/\.png$/u,".json"):metadataPath,{path,assetId:asset.id,metadata:result.metadata});return response(result,{warnings:[...report.warnings,...(model.license.includes("Unknown")?["Verify the image checkpoint license before commercial distribution."]:[])],generatedOutputs:[{type:"visual-library-image",path,status:report.valid?"needs-review":"failed"},{type:"visual-library-metadata",path:input.bypassCache?path.replace(/\.png$/u,".json"):metadataPath,status:"available"}]});
        }catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}
      },
      import:visualLibrary.import,
    },
  };
  const creative = createCreativeStudioServices({
    runNarration: (config, signal) => production.runStage(config, "youtube", "narration", {signal}),
    inspectAudio: (path) => {
      const authorized = inspectLocalFile(path, "audio");
      return inspectAudioFile(authorized.path);
    },
    readScript: (path) => readLocalText(path, "script"),
    ttsProviders: () => ["piper", "kokoro", "windows-sapi", "espeak", "gemini"],
  });
  const creativeStudio = {
    metadata: () => response({features:["script-library","script-versioning","script-approval","script-locking","section-regeneration","creator-profiles","channel-profiles","audio-library","waveform","audio-analysis","transcription","script-alignment","non-destructive-processing","audio-export"],
      storage:"SQLite under .studio/creative-studio.sqlite", externalCallsRequireExplicitAction:true,
      ttsProviders:["piper","kokoro","windows-sapi","espeak","gemini"], audioProcessingPresets:audioProcessingPresetNames,
      scriptTemplates:templates.list().data?.map((item:{id:string;name:string;version:number})=>({id:item.id,name:item.name,version:item.version}))??[]}),
    ...creative,
  };
  const registryStateStore=new ConfigurationRegistryStateStore();
  const configurationRegistries={
    filter:(rawKind:unknown,records:{id:string}[],archivedOnly=false)=>{try{return response(registryStateStore.filter(configurationRegistryKindSchema.parse(rawKind),records,archivedOnly));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    setArchived:(rawKind:unknown,id:string,archived:boolean)=>{try{const kind=configurationRegistryKindSchema.parse(rawKind);const exists=kind==="script"?templates.list({includeArchived:true}).data?.some((row:{id:string})=>row.id===id):kind==="video"?videoTemplates.list().data?.some((row:{id:string})=>row.id===id):kind==="subtitle"?subtitles.listPresets().data?.some((row:{id:string})=>row.id===id):kind==="style"?visualIntelligence.styles.list().data?.some((row:{id:string})=>row.id===id):kind==="quality"?visualIntelligence.qualityPresets.list().data?.some((row:{id:string})=>row.id===id):kind==="bible"?visualIntelligence.bibleTemplates.list().data?.some((row:{id:string})=>row.id===id):kind==="voice"?audioConfiguration.voices().data?.some((row:{id:string})=>row.id===id):kind==="audio-processing"?audioConfiguration.processingPresets().data?.some((row:{id:string})=>row.id===id):kind==="youtube-description"?youtubeConfiguration.descriptions().data?.some((row:{id:string})=>row.id===id):youtubeConfiguration.thumbnails().data?.some((row:{id:string})=>row.id===id);if(!exists)throw new Error(`Configuration registry record not found: ${kind}/${id}`);return response(registryStateStore.setArchived(kind,id,archived));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const researchCatalogs={
    list:()=>{try{return response(listResearchCatalogs());}catch(error){return response<null>(null,{status:"failed",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    match:(topic:string,projectId?:string)=>{try{if(topic.trim().length<3)throw new Error("Topic must contain at least three characters");const selected=projectId?getConfig(projectId).catalog:join(root,"projects/research-catalog.json");return response(discoverResearchCatalogTopics(topic,selected).map(({catalogId,topic:item,score})=>({catalogId,aliases:item.aliases,score})));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    draft:(projectId:string)=>{try{const draft=readResearchCatalogDraft(projectId);return draft?response(draft):response<null>(null,{status:"failed",blockingIssues:[`Research catalog draft not found for ${projectId}`]});}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
    approve:(input:{projectId:string;catalogId:string;factIds:string[];reviewer:string})=>{try{return response(approveResearchCatalogDraft(input));}catch(error){return response<null>(null,{status:"blocked",blockingIssues:[error instanceof Error?error.message:String(error)]});}},
  };
  const service = {project, production, content, templates, videoTemplates, subtitles, researchCatalogs, configurationRegistries, productionProfiles, projectConfiguration, configurationImpact, generalSettings, backups, audioConfiguration, voiceStudio, youtubeConfiguration, timelineStudio, audio, creativeStudio, silenceEditor, visualAssets, visualPrompts, visualIntelligence, visualLibrary, visualStudio, batches, providers, quota, render, approval, artifacts, localFiles,
    subscribe(listener: ProgressListener) { listeners.add(listener); return () => listeners.delete(listener); }};
  return service;
}

export type ApplicationServices = ReturnType<typeof createApplicationServices>;
