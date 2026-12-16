import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve, basename } from "node:path";
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { z } from "zod";
import { formats, type Format, type Manifest } from "../../model.ts";
import { fingerprint, hashFile, probe, publicDir, readJson, workspace, writeJson } from "../io.ts";
import { Store } from "../store.ts";
import { checkOllama, checkSearxng, providerChecks } from "./adapters.ts";
import { checkComfyUI, comfySettings } from "./comfyui.ts";
import { configPath, configSchema, createProject, getConfig, projectState, safeId, type Config } from "./config.ts";
import { context, registry, type Stage } from "./graph.ts";
import { checkPexels } from "./pexels.ts";
import { Journal, type ExecutionResult } from "./runner.ts";
import { stockCommand } from "./stock-cli.ts";
import { detectAudio, generateGeminiVoicePreview } from "./media.ts";
import { chatterboxWorker, CHATTERBOX_SOURCE_REVISION } from "./chatterbox-provider.ts";
import { resolveRuntimePaths } from "./runtime-paths.ts";
import { neuralSpeech } from "./neural-speech.ts";
import { AudioConfigurationStore } from "./audio-configuration.ts";
import { geminiVoicePresets } from "./gemini-tts.ts";
import { GoogleAiService, googleAiSettings, googleTtsModels } from "../google-ai.ts";
import { GoogleQuotaManager } from "../google-quota.ts";
import { inspectGoogleAiConfiguration } from "../google-ai-config.ts";
import { runGoogleSmokeTest } from "../google-ai-smoke.ts";
import { writeProductionReport } from "./production-report.ts";
import { availableArtifactTypes, importUserArtifact, syncProjectArtifacts } from "./artifacts.ts";
import { outputStage, outputTargetSchema, productionInputsSchema } from "./planning.ts";
import { presetTemplates, resolveTemplate, ScriptTemplateStore } from "./script-templates.ts";
import { BatchStore, batchDefaultsSchema, batchItemSchema, batchFingerprint, newBatchId, parseBatchInput, resolveBatchConfig, resolveBatchMediaPaths } from "./batch.ts";
import { createApplicationServices, type AudioBatchInput } from "./application.ts";
import { resolveVideoTemplate, videoTemplatePresets } from "./video-templates.ts";
import { resolveNarrationProcessingPreset } from "./narration-post-processor.ts";
import { cloudCredentialStatus, discoverCloudModels, LocalLlmQuotaLedger, type CloudLlmProvider } from "./cloud-llm.ts";
import { inspectMediaSequence, inspectLocalProduction, resolveLocalProductionFile, saveDirectionRevision } from "./local-media-import.ts";
import { discoverLocalMediaBatch } from "./batch-local-media.ts";
import { directionSchema } from "./media-direction.ts";

function updateStoredProductionReport(projectId: string, patch: Record<string, unknown>) {
  const file = join(workspace, "out", projectId, "phase2", "youtube", "production-report.json");
  if (!existsSync(file)) return;
  const current = readJson(file) as Record<string, unknown>;
  writeJson(file, { ...current, ...patch, generatedAt: new Date().toISOString() });
}

function configureProjectTemplate(config: ReturnType<typeof getConfig>, values: Record<string, unknown>, pin = false) {
  if (typeof values.template === "string") config.scriptTemplate.templateId = safeId.parse(values.template);
  if (typeof values["template-version"] === "string") config.scriptTemplate.version = z.coerce.number().int().positive().parse(values["template-version"]);
  if (values["revise-script"] === true) config.scriptTemplate.reviseInput = true;
  const id = config.scriptTemplate.templateId;
  if (id && (pin || config.scriptTemplate.version)) {
    let version = config.scriptTemplate.version;
    if (version === undefined) {
      const file = join(workspace, "out", config.id, "phase2", "script.json");
      if (existsSync(file)) {
        const prior = z.object({template: z.object({id: z.string(), version: z.number()}).nullable().optional()}).safeParse(readJson(file));
        if (prior.success && prior.data.template?.id === id) version = prior.data.template.version;
      }
      version ??= resolveTemplate(id).version;
    } else resolveTemplate(id, version);
    config.scriptTemplate.version = version;
  }
  return config;
}

export function isPhase2(args: string[]) {
  return ["project", "pipeline", "stage", "scene", "stock", "providers", "tts", "audio", "google", "llm", "production", "template", "video-template", "batch", "research", "visual-assets","visual-prompts","visual-lab","subtitles","subtitle-presets","local-media"].includes(args[0]) ||
    (args[0] === "render" && ["preview", "final"].includes(args[1]));
}

const commands: Record<string, string[]> = {
  project: ["create", "list", "status", "approve", "export", "apply-video-template", "render-preview"],
  research: ["catalog", "draft"],
  pipeline: ["run", "resume", "pause", "cancel"],
  stage: ["run", "retry"],
  scene: ["regenerate"],
  stock: ["search", "approve"],
  render: ["preview", "final"],
  providers: ["check", "use-ollama", "use-searxng", "use-comfyui", "use-pexels"],
  tts: ["preview", "regenerate-block"],
  audio: ["preset"],
  google: ["quota", "models", "usage", "queue", "config", "smoke", "billing"],
  llm: ["models", "quota", "config"],
  production: ["plan", "run", "resume"],
  "local-media":["validate","plan","run","sequence","direction-import","direction-export"],
    batch: ["create", "import", "import-local-media", "import-audio", "plan-audio", "import-projects", "plan-projects", "list", "plan", "run", "pause", "resume", "cancel", "status", "retry-failed", "report", "approve"],
  template: ["create", "list", "show", "update", "duplicate", "delete", "import", "export", "validate"],
  "video-template": ["create", "list", "show", "update", "duplicate", "delete", "import", "export", "validate"],
  "visual-assets":["validate","import","replace","show","analyze","export-timeline"],
  "visual-prompts":["preview-import","import","list","show","edit","reorder","approve","approve-all","reject","lock","unlock","export","set-policy"],
  "visual-lab":["hardware","models","validate-model","workflows","import-workflow","styles","style-show","style-save","style-duplicate","style-import","style-export","quality-presets","quality-save","quality-show","quality-export","bible","art-direction","quality","inspect","upscale","repair-plan","repair-candidates","repair-report","candidate","capacity","benchmark-report"],
  subtitles:["analyze","set-profile","repair"],"subtitle-presets":["list","show","create","update","import","export","apply"],
};
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
function batchView(value: unknown, json = false) {
  if (json) { print(value); return; }
  if (Array.isArray(value)) { console.log(value.map((row) => { const item=row as Record<string,unknown>; return `${item.id}  ${item.state}  ${item.topic ?? ""}`; }).join("\n") || "No batches"); return; }
  const item=value as Record<string,unknown>;
  if (Array.isArray(item.jobs)) console.log(`Batch ${item.id ?? item.batchId}: ${item.state}\n`+item.jobs.map((raw)=>{const job=raw as Record<string,unknown>;
    return `  ${job.id??job.jobId}  ${job.state??"plan"}  ${job.projectId}  ${job.topic??""}${job.error?" · "+job.error:""}`;}).join("\n"));
  else console.log(Object.entries(item).map(([key,val])=>`${key}: ${typeof val==="object"?JSON.stringify(val):String(val)}`).join("\n"));
}
function batchStatesSafe(state: string): import("./batch.ts").BatchState | undefined {
  return ["Pending","Ready","Running","WaitingForConfiguration","WaitingForAuthorization","WaitingForQuota","WaitingForProvider",
    "AwaitingApproval","Completed","Failed","Paused","Cancelled"].includes(state)
    ? state as import("./batch.ts").BatchState : undefined;
}
function batchTargetsWithApprovals(requested: import("./planning.ts").OutputTarget[], stages: readonly string[]) {
  const result=[...new Set(requested)];const hasVideo=result.some((target)=>["preview-video","final-video","production-package"].includes(target));
  if(hasVideo){
    const checkpoints:[string,import("./planning.ts").OutputTarget][]=[["script","script"],["voice","narration-audio"],
      ["storyboard","storyboard"],["preview","preview-video"]];
    const inserts=checkpoints.filter(([stage,target])=>stages.includes(stage)&&!result.includes(target)).map(([,target])=>target);
    return [...inserts,...result];
  }
  return result;
}

function runBatchJob(project: string, snapshot: string, outputs: string[], format: string, input: {script?:string;audio?:string;visualPrompts?:string},
  safetyReserve=.2,onSpawn?: (pid:number)=>void,onProgress?: (event:{stage:string;state:string;progress?:number;message?:string})=>void) {
  return new Promise<{state:string;detail?:unknown}>((resolvePromise,reject)=>{
    const args=["--env-file-if-exists=.env","src/production/cli.ts","production","run","--project",project,"--resolved-config",snapshot,
      "--outputs",outputs.join(","),"--format",format,"--progress"];
    if(input.script) args.push("--script",input.script); if(input.audio) args.push("--audio",input.audio);
    if(input.visualPrompts) args.push("--visual-prompts",input.visualPrompts);
    const child=spawn(process.execPath,args,{cwd:workspace,windowsHide:true,stdio:["ignore","pipe","pipe"],
      env:{...process.env,GOOGLE_AI_BATCH_SAFETY_MARGIN:String(safetyReserve)}});
    onSpawn?.(child.pid ?? 0); let stdout=""; let stderr=""; let progressBuffer="";
    child.stdout.setEncoding("utf8").on("data",(chunk:string)=>stdout+=chunk);
    child.stderr.setEncoding("utf8").on("data",(chunk:string)=>{stderr+=chunk;progressBuffer+=chunk;
      const lines=progressBuffer.split(/\r?\n/u);progressBuffer=lines.pop()??"";
      for(const line of lines){try{const event=JSON.parse(line) as {type?:string;stage?:string;message?:string;details?:{rendered?:number;total?:number}};
        if(!event.type||!event.stage)continue;const details=event.details;
        onProgress?.({stage:event.stage,state:event.type,...(details?.total?{progress:(details.rendered??0)/details.total}:{}),
          ...(event.message?{message:event.message}:{})});}catch{/* Other diagnostics remain available in the worker error details. */}}
    });
    child.once("error",reject);
    child.once("close",(code)=>{
      let parsed:Record<string,unknown>|undefined;
      try{const matches=[...stdout.matchAll(/\{\s*"requestId"/gu)];const marker=matches.at(-1)?.index??-1;
        parsed=JSON.parse(marker>=0?stdout.slice(marker):stdout) as Record<string,unknown>;}catch{/* CLI may have emitted a non-JSON diagnostic */}
      const state=String(parsed?.state ?? (code===0?"Completed":"Failed"));
      if(code!==0 && !["Failed","Cancelled"].includes(state)) reject(new Error(stderr.trim() || `Production process exited ${code}`));
      else resolvePromise({state,detail:parsed ?? {stdout:stdout.slice(-4000),stderr:stderr.slice(-4000)}});
    });
  });
}
const explain = () => print({ commands, stages: Object.keys(registry), options: {
  project: "project ID", config: "project configuration JSON", format: "youtube | shorts",
  through: "target stage", progress: "emit JSON lines to stderr", kind: "render | publish",
  model: "Ollama model name from providers check",
  url: "SearXNG or local ComfyUI base URL",
  checkpoint: "ComfyUI checkpoint name from providers check",
  query: "Pexels video search keywords",
  video: "Pexels video ID from stock search",
  requests: "external Google API request count for quota reconciliation",
  tokens: "external Google API token count for quota reconciliation",
  at: "ISO timestamp for externally consumed quota (defaults to now)",
  outputs: "comma-separated targets: research,script,narration-audio,storyboard,visual-assets,subtitles,thumbnail,youtube-titles,youtube-metadata,preview-video,final-video,production-package",
  script: "user-provided Markdown or text script file",
  audio: "user-provided narration audio file",
  "transcription-language": "auto | pt | en | es for imported narration audio",
  "thumbnail-text": "short, deterministic thumbnail text, independent of the video title",
  "thumbnail-style": "thumbnail visual direction; ComfyUI never renders readable type",
  "thumbnail-preset": "editorial-split | centered-title | bold-bottom | minimalist",
  "voice-direction": "custom narration instruction for Gemini TTS",
  storyboard: "user-provided storyboard JSON file",
  assets: "user-provided assets.json manifest with verified hashes and rights",
  "image-file": "repeatable imported image or video path (PNG/JPEG/WebP/BMP/TIFF/MP4/MOV/WebM)",
  "image-dir": "repeatable image/video directory; defaults to ImportedAssetsOnly",
  "visual-manifest": "visual asset manifest in JSON or CSV format",
  "visual-prompts": "repeatable/imported visual prompt file in TXT, Markdown, CSV or JSON",
  "visual-prompt-policy": "Automatic | ReviewBeforeGeneration | Manual | Hybrid",
  "asset-policy": "ImportedAssetsOnly | HybridAssets | GeneratedAssetsOnly",
  "asset-ordering": "Sequential | Uniform | Semantic | Manual | Storyboard | Hybrid",
  "allow-visual-reuse": "allow supplied visuals to cover additional narration scenes",
  "generate-visual-gaps": "allow image generation for visual gaps under HybridAssets only",
  "direct-final-authorized": "record explicit per-project authorization to skip preview and human render approval; final QC still runs",
  "video-template": "select a pinned Video Template for a new or existing project",
  "audio-processing-preset": "original | natural | dynamic | documentary | cinematic | custom",
  "transcription-provider": "aligned | faster-whisper",
  "no-visual-reuse": "do not reuse imported visuals to cover additional scenes",
  "no-burn-subtitles": "keep subtitles external and do not burn them into video",
  "transcription-profile":"Faster Whisper profile: fast|balanced|high-accuracy|custom",
  request: "persisted production request ID for recovery",
  batch: "persisted batch ID", job: "batch job ID",
  template: "script-template ID to pin to a project",
  "template-version": "explicit saved script-template version",
  "template-file": "JSON file used by template create, update, import or validate",
  "revise-script": "explicitly ask the selected template to revise an imported script",
  directory: "audio directory for batch import-audio or plan-audio",
  "audio-file": "repeatable audio path for audio batch import",
  recursive: "recursively scan an audio directory",
} });

export async function phaseMain(args: string[]) {
  try { await phaseMainImpl(args); }
  finally { chatterboxWorker.close(); }
}

async function phaseMainImpl(args: string[]) {
  const app = createApplicationServices();
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      project: { type: "string" }, config: { type: "string" }, topic: { type: "string" },
      "local-media-file":{type:"string"},
      batch: {type: "string"}, job: {type: "string"}, defaults: {type: "string"}, policy: {type: "string"},
      "max-concurrent": {type: "string"}, priority: {type: "string"},
      model: { type: "string" }, checkpoint: { type: "string" },
      voice: { type: "string" }, preset: { type: "string" }, text: { type: "string" }, output: { type: "string" },
      video: { type: "string" }, query: { type: "string" },
      outputs: { type: "string" }, script: { type: "string" }, audio: { type: "string" },
      storyboard: { type: "string" }, assets: { type: "string" }, request: { type: "string" },
      "image-file":{type:"string",multiple:true},"image-dir":{type:"string",multiple:true},"visual-manifest":{type:"string"},
      "visual-prompts":{type:"string"},"visual-prompt-policy":{type:"string"},"prompt-parsing":{type:"string"},
      ids:{type:"string"},positive:{type:"string"},negative:{type:"string"},clean:{type:"boolean"},
      "fact-ids":{type:"string"},
      style:{type:"string"},"prompt-mode":{type:"string"},"quality-preset":{type:"string"},prompt:{type:"string"},scene:{type:"string"},"scene-index":{type:"string"},"workflow-name":{type:"string"},
      scale:{type:"string"},"generation-seconds":{type:"string"},"usable-rate":{type:"string"},images:{type:"string"},
      "asset-policy":{type:"string"},"asset-ordering":{type:"string"},"allow-visual-reuse":{type:"boolean"},
      "generate-visual-gaps":{type:"boolean"},"recursive-visuals":{type:"boolean"},
      "direct-final-authorized":{type:"boolean"},
      "no-visual-reuse":{type:"boolean"},"no-burn-subtitles":{type:"boolean"},
      "transcription-profile":{type:"string"},"beam-size":{type:"string"},"preset-id":{type:"string"},"version":{type:"string"},
      url: { type: "string" },
      "resolved-config": {type: "string"},
      language: { type: "string" }, duration: { type: "string" }, fps: { type: "string" },
      "transcription-language": { type: "string" },
      template: { type: "string" }, "template-version": { type: "string" }, "template-file": { type: "string" },
      "video-template":{type:"string"},"audio-processing-preset":{type:"string"},"transcription-provider":{type:"string"},
      name: { type: "string" }, id: { type: "string" }, file: { type: "string" },
      directory: { type: "string" }, "audio-file": {type:"string",multiple:true}, recursive:{type:"boolean"},
      "thumbnail-text": { type: "string" }, "thumbnail-style": { type: "string" }, "thumbnail-preset": { type: "string" },
      "thumbnail-width": {type: "string"}, "thumbnail-height": {type: "string"}, "thumbnail-variations": {type: "string"},
      "voice-direction": { type: "string" }, "tts-model": { type: "string" }, "tts-provider": {type: "string"}, "voice-profile": {type:"string"},
      exaggeration:{type:"string"},"cfg-weight":{type:"string"},
      format: { type: "string" }, through: { type: "string" }, run: { type: "string" },
      kind: { type: "string" }, reviewer: { type: "string" }, fingerprint: { type: "string" },
      progress: { type: "boolean" }, help: { type: "boolean" }, dryRun: { type: "boolean" },
      "dry-run": { type: "boolean" },
      confirm: { type: "boolean" },
      "billing-project": {type:"string"},
      json: { type: "boolean" },
      "revise-script": { type: "boolean" },
      requests: { type: "string" }, tokens: { type: "string" }, at: { type: "string" },
    },
  });
  if(positionals[0]==="local-media"){
    const action=positionals[1];
    if(action==="batch-plan"){if(!values.directory)throw new Error("Pass --directory with project directories");
      const batch=discoverLocalMediaBatch(resolve(values.directory));print(batch);if(batch.errors.length)process.exitCode=1;return;}
    if(action==="direction-import"){
      if(!values.file||!values.project)throw new Error("Pass --file and --project");
      print(saveDirectionRevision(safeId.parse(values.project),readJson(resolve(values.file))));return;
    }
    if(action==="direction-export"){
      if(!values.file||!values.output)throw new Error("Pass --file with a direction revision and --output");
      const revision=readJson(resolve(values.file)) as {direction:unknown};
      writeJson(resolve(values.output),directionSchema.parse(revision.direction));print({file:resolve(values.output)});return;
    }
    if(action==="sequence"){if(!values.directory)throw new Error("Pass --directory with the media directory");print(inspectMediaSequence(values.directory));return;}
    if(!values.file)throw new Error("Pass --file with a local media production JSON manifest");
    const localProduction=resolveLocalProductionFile(values.file);
    if(action==="validate"||action==="plan"){print(inspectLocalProduction(localProduction));return;}
    inspectLocalProduction(localProduction);
    if(action!=="run")throw new Error("Use local-media validate, plan or run");
    const id=safeId.parse(values.project);const topic=values.topic??id;
    if(!existsSync(configPath(id)))createProject({id,topic,localProduction,visualSource:{policy:"ImportedAssetsOnly"}},process.cwd());
    else throw new Error("Project already exists; use production resume or update its configuration explicitly");
    const config=getConfig(id);const result=await app.production.runStage(config,(values.format??"youtube") as Format,"preview");
    print(result);if(result.status==="failed"||result.status==="blocked")process.exitCode=1;return;
  }
  const [category, action, operand] = positionals;
  if (values.progress) app.subscribe((event) => console.error(JSON.stringify(event)));
  if (!action || values.help) { explain(); return; }
  const command = category + " " + action;
  const isCloudModelDiscovery = category === "llm" && action === "models" && operand === "discover";
  const maxPositionals = isCloudModelDiscovery ? 4 : 3;
  if (!Object.hasOwn(commands, category) || !commands[category].includes(action) || positionals.length > maxPositionals) {
    throw new Error("Unknown Phase 2 command " + command);
  }
  if(category==="research"){
    if(action==="catalog"&&operand==="list"){const result=app.researchCatalogs.list();print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="catalog"&&operand==="match"){
      if(!values.topic)throw new Error("Use research catalog match --topic <subject> [--project <project-id>]");
      const result=app.researchCatalogs.match(values.topic,values.project);print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(action==="draft"&&operand==="show"){
      if(!values.project)throw new Error("Use research draft show --project <project-id>");
      const result=app.researchCatalogs.draft(values.project);print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(action==="draft"&&operand==="approve"){
      if(!values.project||!values.id||!values["fact-ids"]||!values.reviewer)
        throw new Error("Use research draft approve --project <project-id> --id <catalog-id> --fact-ids <fact-id,...> --reviewer <name> after reviewing the draft sources and claims");
      const result=app.researchCatalogs.approve({projectId:values.project,catalogId:values.id,
        factIds:values["fact-ids"].split(",").map((id)=>safeId.parse(id.trim())),reviewer:values.reviewer});
      print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    throw new Error("Use research catalog list|match, research draft show or research draft approve");
  }
  if(category==="visual-lab"){
    const id=values.id??operand;const file=values.file?resolve(values.file):undefined;
    if(action==="hardware"){const result=await app.visualIntelligence.hardware(values.url);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="models"){const result=await app.visualIntelligence.models(values.url);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="validate-model"){if(!values.model)throw new Error("Use visual-lab validate-model --model <model-id> [--url <comfyui-origin]");const result=await app.visualIntelligence.validateModel(values.model,values.url);print(result);if(result.status!=="completed"||result.data?.valid===false)process.exitCode=1;return;}
    if(action==="workflows"){const result=await app.visualIntelligence.workflows();print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="import-workflow"){if(!file||!values.id||!values.name)throw new Error("Use visual-lab import-workflow --file <api-workflow.json> --id <slug> --name <display-name> [--url <comfyui-origin]");const result=await app.visualIntelligence.importWorkflow(file,values.id,values.name,values.url);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="styles"){print(app.visualIntelligence.styles.list());return;}
    if(action==="style-show"){if(!id)throw new Error("Use visual-lab style-show <style-id> [--version <n>]");const result=app.visualIntelligence.styles.get(id,values.version?Number(values.version):undefined);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="style-save"||action==="style-import"){if(!file)throw new Error(`Use visual-lab ${action} --file <style.json>`);const result=app.visualIntelligence.styles.save(readJson(file));print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="style-export"){if(!id||!values.output)throw new Error("Use visual-lab style-export <style-id> --output <style.json> [--version <n>]");const result=app.visualIntelligence.styles.export(id,values.version?Number(values.version):undefined);if(result.data)writeJson(resolve(values.output),result.data);print({...result,file:resolve(values.output)});return;}
    if(action==="style-duplicate"){if(!operand||!values.id||!values.name)throw new Error("Use visual-lab style-duplicate <style-id> --id <new-id> --name <display-name>");const result=app.visualIntelligence.styles.duplicate(operand,values.id,values.name);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="quality-presets"){print(app.visualIntelligence.qualityPresets.list());return;}
    if(action==="quality-show"){if(!operand)throw new Error("Use visual-lab quality-show <preset-id> [--version <n>]");const result=app.visualIntelligence.qualityPresets.get(operand,values.version?Number(values.version):undefined);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="quality-save"){if(!file)throw new Error("Use visual-lab quality-save --file <quality-preset.json>");const result=app.visualIntelligence.qualityPresets.save(readJson(file));print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="quality-export"){if(!operand||!values.output)throw new Error("Use visual-lab quality-export <preset-id> --output <preset.json>");const result=app.visualIntelligence.qualityPresets.export(operand,values.version?Number(values.version):undefined);if(result.data)writeJson(resolve(values.output),result.data);print({...result,file:resolve(values.output)});return;}
    if(action==="bible"){if(!values.project)throw new Error("Use visual-lab bible --project <project-id> [--style <style-id>]");const result=app.visualIntelligence.bible.generate(values.project,values.style);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="art-direction"){if(!values.topic||!values.text)throw new Error("Use visual-lab art-direction --topic <topic> --text <spoken-scene> [--scene-index <n>] [--project <id>] [--style <id]");const result=app.visualIntelligence.artDirection({topic:values.topic,narration:values.text,index:values["scene-index"]?Number(values["scene-index"]):0,...(values.project?{projectId:values.project}:{}),...(values.style?{styleId:values.style}:{})});print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="quality"){if(!file)throw new Error("Use visual-lab quality --file <image.png>");const result=app.visualIntelligence.quality.validate(file);print(result);if(result.status!=="completed"||result.data?.valid===false)process.exitCode=1;return;}
    if(action==="inspect"){if(!values.directory)throw new Error("Use visual-lab inspect --directory <image-directory>");const result=app.visualIntelligence.quality.inspectDirectory(resolve(values.directory));print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="upscale"){if(!file||!values.output)throw new Error("Use visual-lab upscale --file <input.png> --output <derived.png> [--scale 2]");const result=app.visualIntelligence.quality.upscale(file,resolve(values.output),values.scale?Number(values.scale):2);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="repair-plan"){if(!values.project)throw new Error("Use visual-lab repair-plan --project <project-id> [--ids scene-1,scene-2]");const result=app.visualIntelligence.repair.plan(values.project,values.ids?.split(",").map((id)=>id.trim()).filter(Boolean));print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="repair-candidates"){if(!values.project)throw new Error("Use visual-lab repair-candidates --project <project-id> [--ids scene-1,scene-2]");const plan=app.visualIntelligence.repair.plan(values.project,values.ids?.split(",").map((id)=>id.trim()).filter(Boolean));if(plan.status!=="completed"||!plan.data)throw new Error(plan.blockingIssues.join("; ")||"Repair plan unavailable");const rows=[];for(const scene of plan.data.selectedScenes){const result=await app.visualIntelligence.candidates.generate({projectId:values.project,sceneId:scene.sceneId,narration:scene.narration});rows.push({sceneId:scene.sceneId,result});if(result.status!=="completed"){console.error(JSON.stringify({sceneId:scene.sceneId,blockingIssues:result.blockingIssues}));break;}}print({projectId:values.project,generated:rows.filter(({result})=>result.status==="completed").length,results:rows});if(rows.some(({result})=>result.status!=="completed"))process.exitCode=1;return;}
    if(action==="repair-report"){if(!values.project)throw new Error("Use visual-lab repair-report --project <project-id>");const result=app.visualIntelligence.repair.report(values.project);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="candidate"){if(!values.project||!values.scene||!values.text)throw new Error("Use visual-lab candidate --project <project-id> --scene <scene-id> --text <narrated-content> [--prompt <exact-manual-prompt>] [--style <style-id>] [--prompt-mode disabled|append-style|prepend-style|model-aware|full-art-direction]");const mode=values["prompt-mode"]?z.enum(["disabled","append-style","prepend-style","model-aware","full-art-direction"]).parse(values["prompt-mode"]):"disabled";const result=await app.visualIntelligence.candidates.generate({projectId:values.project,sceneId:values.scene,narration:values.text,...(values.prompt?{prompt:values.prompt}:{}),...(values.negative!==undefined?{negativePrompt:values.negative}:{}),...(values.style?{styleId:values.style}:{}),...(values["quality-preset"]?{qualityPreset:values["quality-preset"]}:{}),enhancement:mode});print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(action==="capacity"){if(!values["generation-seconds"]||!values["usable-rate"]||!values.images)throw new Error("Use visual-lab capacity --generation-seconds <measured-seconds> --usable-rate <0-1> --images <count>");const result=app.visualIntelligence.benchmark.capacity({averageGenerationSeconds:Number(values["generation-seconds"]),usableRate:Number(values["usable-rate"]),images:Number(values.images)});print(result);return;}
    if(action==="benchmark-report"){if(!values.project)throw new Error("Use visual-lab benchmark-report --project <project-id>");const result=app.visualIntelligence.benchmark.report(values.project);print(result);if(result.status!=="completed")process.exitCode=1;return;}
  }
  if (category === "project" && (command === "project apply-video-template" || command === "project render-preview")) {
    if (!values.project) throw new Error(`${command} requires --project <id>`);
    if (command === "project apply-video-template") {
      if (!values.template) throw new Error("Use project apply-video-template --project <id> --template <video-template-id> [--template-version <n>] [--file <overrides.json>]");
      const overrides = values.file ? readJson(resolve(values.file)) as Record<string,unknown> : {};
      const result = app.project.applyVideoTemplate(values.project, values.template,
        values["template-version"] ? z.coerce.number().int().positive().parse(values["template-version"]) : undefined, overrides);
      print(result); if (result.status === "blocked" || result.status === "failed") process.exitCode = 1; return;
    }
    const format = values.format === undefined ? undefined : z.enum(["youtube","shorts"]).parse(values.format);
    const result = await app.project.renderPreview(values.project, format);
    print(result); if (result.status === "blocked" || result.status === "failed") process.exitCode = 1; return;
  }
  if (category === "video-template") {
    const fileValue = values.file ?? values["template-file"];
    const readVideoTemplate = () => { if (!fileValue) throw new Error(`video-template ${action} requires --file <template.json>`);
      return JSON.parse(readFileSync(resolve(fileValue),"utf8")) as unknown; };
    const version = values["template-version"] ? z.coerce.number().int().positive().parse(values["template-version"]) : undefined;
    const slug = (name:string) => name.normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase().replace(/[^a-z0-9]+/gu,"-").replace(/^-|-$/gu,"").slice(0,56);
    if (command === "video-template list") { print(app.videoTemplates.list().data); return; }
    if (command === "video-template show") { if (!operand) throw new Error("Use video-template show <id> [--template-version <n>]"); print(app.videoTemplates.export(operand,version).data); return; }
    if (command === "video-template create") { const template=fileValue?readVideoTemplate():{...videoTemplatePresets.find(({id})=>id==="documentary")!,
        id:values.id??(values.name?slug(values.name):""),name:values.name??""}; print({created:true,template:app.videoTemplates.create(template).data}); return; }
    if (command === "video-template validate") { const result=app.videoTemplates.validate(readVideoTemplate()); print({valid:result.status==="completed",...result}); if(result.status!=="completed")process.exitCode=1;return; }
    if (command === "video-template import") { print({imported:true,template:app.videoTemplates.import(readVideoTemplate()).data}); return; }
    if (command === "video-template update") { if(!operand)throw new Error("Use video-template update <id> --file <template.json>"); print({updated:true,template:app.videoTemplates.update(operand,readVideoTemplate()).data});return; }
    if (command === "video-template duplicate") { if(!operand||!values.name)throw new Error("Use video-template duplicate <id> --id <new-id> --name <name>"); print({duplicated:true,template:app.videoTemplates.duplicate(operand,values.id??slug(values.name),values.name).data});return; }
    if (command === "video-template delete") { if(!operand)throw new Error("Use video-template delete <id>"); app.videoTemplates.delete(operand);print({deleted:operand});return; }
    if (command === "video-template export") { if(!operand||!values.output)throw new Error("Use video-template export <id> --output <file.json> [--template-version <n>]");
      const target=resolve(values.output);const template=app.videoTemplates.export(operand,version).data!;mkdirSync(dirname(target),{recursive:true});writeFileSync(target,JSON.stringify(template,null,2)+"\n");print({exported:true,file:target,id:template.id,version:template.version});return; }
  }
  if (category === "batch") {
    const store=new BatchStore();
    try {
      const batchId=values.batch ?? operand;
      if(command==="batch list"){batchView(app.batches.list().data,Boolean(values.json));return;}
      if(command==="batch import-audio"||command==="batch plan-audio"||command==="batch import-projects"||command==="batch plan-projects"){
        const projectDirectoryCommand=command.endsWith("-projects");
        const manifestFile=values.file?resolve(values.file):undefined;
        if(!manifestFile&&!values.directory&&!(values["audio-file"]?.length))
          throw new Error(`${command} requires --directory <audio-folder>, one or more --audio-file <path>, or --file <manifest.csv|manifest.json>`);
        const manifest=manifestFile?parseBatchInput(readFileSync(manifestFile,"utf8"),basename(manifestFile)):undefined;
        const defaultsFile=values.defaults?readJson(resolve(values.defaults)):undefined;
        const defaultsRaw=(defaultsFile??manifest?.defaults??{}) as Record<string,unknown>;
        const defaults={...defaultsRaw,...(values.policy?{policy:values.policy}:{}),
          ...(values["max-concurrent"]?{maxConcurrentProjects:Number(values["max-concurrent"])}:{})};
        const input:AudioBatchInput={files:values["audio-file"]??[],directories:values.directory?[values.directory]:[],recursive:Boolean(values.recursive)||projectDirectoryCommand,
          ...(projectDirectoryCommand?{projectDirectories:true}:{}),
          baseDirectory:manifestFile?dirname(manifestFile):values.directory?resolve(values.directory):workspace,
          ...(manifest?{items:manifest.items}:{}),defaults};
        const result=command==="batch plan-audio"||command==="batch plan-projects"?app.batches.preflightAudio(input):app.batches.importAudio(input);
        if(result.status==="blocked"||result.status==="failed")process.exitCode=1;
        if(values.json)print(result);
        else {
          const detail=result.data as {preflight?:Record<string,unknown>;batchId?:string|null;state?:string}|undefined;
          const preflight=(detail?.preflight??detail) as Record<string,unknown>|undefined;
          console.log(`${command}: ${String(preflight?.validFiles??0)} valid file(s), ${String(preflight?.uniqueProductionJobs??0)} unique production job(s), `+
            `${String(preflight?.duplicateFiles??0)} duplicate(s), ${String(preflight?.matchingScripts??0)} matching script(s).`);
          if(detail?.batchId)console.log(`Batch ${detail.batchId}: ${detail.state??"Ready"}`);
          if(Array.isArray(preflight?.blockingConfigurationIssues)&&preflight.blockingConfigurationIssues.length)
            console.log(`Blocking configuration: ${(preflight.blockingConfigurationIssues as string[]).join("; ")}`);
          for(const row of (Array.isArray(preflight?.invalidFiles)?preflight.invalidFiles:[]) as {path:string;error:string}[])
            console.log(`Invalid: ${row.path} · ${row.error}`);
          for(const warning of (Array.isArray(preflight?.warnings)?preflight.warnings:[]) as string[])console.log(`Warning: ${warning}`);
        }
        return;
      }
      if(command==="batch create"||command==="batch import"||command==="batch import-local-media"){
        const fileValue=values.file;
        if(command==="batch import-local-media"&&!values.directory)throw new Error("Pass --directory with project directories");
        if(command!=="batch import-local-media"&&!fileValue&&!values.text)throw new Error("batch create requires --file <ideas.txt|items.csv|items.json> or --text");
        const source=fileValue?resolve(fileValue):undefined;
        const discovered=command==="batch import-local-media"?discoverLocalMediaBatch(resolve(values.directory!)):undefined;
        if(discovered?.errors.length)console.warn(JSON.stringify(discovered.errors));
        if(discovered&&!discovered.items.length)throw new Error("No valid local media projects found");
        const document:{items:unknown[];defaults?:unknown}=discovered?{items:discovered.items}:
          parseBatchInput(source?readFileSync(source,"utf8"):String(values.text),source?basename(source):"ideas.txt");
        const defaultsRaw=z.record(z.string(),z.unknown()).parse(values.defaults?readJson(resolve(values.defaults)):document.defaults ?? {});
        if(defaultsRaw.resolution&&!defaultsRaw.format)defaultsRaw.format=defaultsRaw.resolution;
        const defaults=batchDefaultsSchema.parse({...defaultsRaw,...(values.policy?{policy:values.policy}:{}),
          ...(values["max-concurrent"]?{maxConcurrentProjects:Number(values["max-concurrent"])}:{})});
        const batch=newBatchId();
        const parsedItems=document.items.map((row)=>{
          if(row&&typeof row==="object"&&!Array.isArray(row)){
            const raw={...(row as Record<string,unknown>)};
            if(typeof raw.duration==="string")raw.duration=Number(raw.duration);
            if(typeof raw.priority==="string")raw.priority=Number(raw.priority);
            if(typeof raw.templateVersion==="string")raw.templateVersion=Number(raw.templateVersion);
            if(typeof raw.outputs==="string")raw.outputs=raw.outputs.split(",").map((value)=>value.trim());
            if(typeof raw.config==="string")raw.config=JSON.parse(raw.config);
            return batchItemSchema.parse(raw);
          }
          return batchItemSchema.parse({topic:String(row)});
        });
        const jobs=[];const newProjects:Config[]=[];const seen=new Map<string,string>();const duplicates: {index:number;duplicateOf:string}[]=[];
        for(let index=0;index<parsedItems.length;index++){
          const item=parsedItems[index]!;const outputs=batchTargetsWithApprovals(item.outputs ?? defaults.outputs,
            item.approvalStages??defaults.approvalStages);
          const input={...(item.script?{script:resolve(source?dirname(source):workspace,item.script)}:{}),
            ...(item.audio?{audio:resolve(source?dirname(source):workspace,item.audio)}:{}),
            ...(item.visualPrompts?{visualPrompts:resolve(source?dirname(source):workspace,item.visualPrompts)}:{})};
          for(const [kind,path] of Object.entries(input))if(!existsSync(path))throw new Error(`Batch item ${index+1}: ${kind} file not found: ${path}`);
          let projectId=item.projectId;
          let base;
          if(projectId){base=getConfig(projectId);if(item.topic&&item.topic!==base.topic)throw new Error(`Batch item ${index+1}: topic does not match existing project ${projectId}`);}
          else{
            if(!item.topic)throw new Error(`Batch item ${index+1} must include topic or existing projectId`);
            const slug=item.topic.normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase().replace(/[^a-z0-9]+/gu,"-").replace(/^-|-$/gu,"").slice(0,42)||"project";
            projectId=safeId.parse(item.id ?? `${slug}-${batch.slice(-8)}`);
            if(existsSync(configPath(projectId)))throw new Error(`Batch project already exists: ${projectId}; use projectId to target it explicitly`);
            base=configSchema.parse({id:projectId,topic:item.topic,language:item.language??defaults.language??"pt",duration:item.duration??defaults.duration??60,
              ...(defaults.fps?{fps:defaults.fps}:{})});
          }
          const resolved=resolveBatchConfig(base,item,defaults);
          if(resolved.localProduction){resolved.localProduction=resolveBatchMediaPaths(resolved.localProduction,source?dirname(source):workspace);
            inspectLocalProduction(resolved.localProduction,resolved.fps);}
          if(input.visualPrompts)resolved.inputs.visualPrompts=input.visualPrompts;
          const jobId=`job-${randomUUID().slice(0,12)}`;
          const signature=batchFingerprint({topic:resolved.topic,outputs,format:item.format??defaults.format,
            config:{...resolved,id:""},scriptHash:input.script&&existsSync(input.script)?fingerprint(readFileSync(input.script)):undefined,
            audioHash:input.audio&&existsSync(input.audio)?fingerprint(readFileSync(input.audio)):undefined,
            visualPromptsHash:input.visualPrompts&&existsSync(input.visualPrompts)?fingerprint(readFileSync(input.visualPrompts)):undefined});
          const prior=seen.get(signature);if(prior){duplicates.push({index:index+1,duplicateOf:prior});continue;}seen.set(signature,jobId);
          if(!item.projectId)newProjects.push(resolved);
          jobs.push({id:jobId,batchId:batch,projectId,topic:resolved.topic,outputs,format:item.format??defaults.format,
            priority:item.priority+(Number(values.priority)||0),approvalPolicy:item.approvalPolicy??defaults.approvalPolicy,
            approvalStages:item.approvalStages??defaults.approvalStages,config:resolved,input,fingerprint:signature});
        }
        if(!jobs.length)throw new Error("No unique batch jobs remain after duplicate detection");
        for(const project of newProjects)createProject(project,workspace);
        app.batches.create(defaults,jobs,batch);
        const result={id:batch,state:"Ready",jobCount:jobs.length,duplicates,defaults,jobs:jobs.map(({id,projectId,topic,outputs,priority})=>({id,projectId,topic,outputs,priority}))};
        batchView(result,Boolean(values.json));return;
      }
      if(!batchId)throw new Error(`${command} requires --batch <id>`);
      if(command==="batch status"){batchView(app.batches.get(batchId).data,Boolean(values.json));return;}
      if(command==="batch plan"){
        const batch=app.batches.get(batchId).data!;const plans=batch.jobs.map((job)=>({jobId:job.id,projectId:job.projectId,plan:app.production.plan(job.config,job.outputs,job.input,availableArtifactTypes(job.projectId)).data}));
        batchView({batchId,state:batch.state,estimatedApiRequests:plans.flatMap(({plan})=>plan?.estimatedApiUsage ?? []).reduce((sum,row)=>sum+row.requests,0),
          policy:batch.defaults,jobs:plans},Boolean(values.json));return;
      }
      if(command==="batch report"){
        const report=app.batches.report(batchId).data;const path=join(workspace,".studio","batches",batchId,"report.json");writeJson(path,report);
        batchView({...report,file:path},Boolean(values.json));return;
      }
      if(command==="batch pause"){batchView(app.batches.pause(batchId).data,Boolean(values.json));return;}
      if(command==="batch cancel"){batchView(app.batches.cancel(batchId,values.job).data,Boolean(values.json));return;}
      if(command==="batch retry-failed"){batchView(app.batches.retryFailed(batchId,values.job).data,Boolean(values.json));return;}
      if(command==="batch approve"){
        const approved=app.batches.approve(batchId,values.job ?? "",values.reviewer);
        if(approved.status!=="completed")throw new Error(approved.blockingIssues.join("; "));
        batchView(approved.data,Boolean(values.json));return;
      }
      if(command==="batch resume")app.batches.resume(batchId);
      const currentBatch=store.get(batchId);
      const pendingJobs=currentBatch.jobs.filter((job)=>["Ready","Pending"].includes(job.state));
      const estimatedRequests=pendingJobs.reduce((sum,job)=>sum+app.production.plan(job.config,job.outputs,job.input,availableArtifactTypes(job.projectId))
        .estimatedResourceConsumption.reduce((total,row)=>total+row.requests,0),0);
      const priorUsage=store.report(batchId).apiConsumption as {llmRequests:number;ttsRequests:number};
      if(currentBatch.defaults.maxApiRequests!==undefined&&priorUsage.llmRequests+priorUsage.ttsRequests+estimatedRequests>currentBatch.defaults.maxApiRequests){
        store.pause(batchId);throw new Error(`Batch API request ceiling would be exceeded: ${priorUsage.llmRequests+priorUsage.ttsRequests} consumed + ${estimatedRequests} estimated > ${currentBatch.defaults.maxApiRequests}`);}
      const result=(await app.batches.run(batchId,async(job)=>{
        const report=store.report(batchId) as {estimatedCosts?:{currency?:string;totalMicros?:number;estimatedMicros?:number}[]};
        const currentCost=(report.estimatedCosts??[]).reduce((sum,row)=>sum+Number(row.totalMicros??0)+Number(row.estimatedMicros??0),0);
        if(currentBatch.defaults.maxBatchBudgetMicros!==undefined&&currentCost>currentBatch.defaults.maxBatchBudgetMicros){store.pause(batchId);return {state:"Paused" as const,detail:{error:`Batch budget ceiling exceeded (${currentCost} micros)`}};}
        const directory=join(workspace,".studio","batches",batchId,"jobs");mkdirSync(directory,{recursive:true});
        const snapshot=join(directory,job.id+".project.json");writeJson(snapshot,job.config);
        for(const target of job.outputs){if(job.completedOutputs.includes(target))continue;
          const completed=await runBatchJob(job.projectId,snapshot,[target],job.format,job.input,store.get(batchId).defaults.quotaSafetyReserve,
            (pid)=>{if(pid)store.setWorkerPid(batchId,job.id,pid);},(event)=>{app.batches.progress(batchId,job.id,event);});
          const state=batchStatesSafe(completed.state)??"Failed";
          if(state!=="Completed")return {state,detail:completed.detail};
          store.completeOutput(batchId,job.id,target);
          const approvalStage:Record<string,string>={script:"script","narration-audio":"voice",storyboard:"storyboard","preview-video":"preview"};
          if(job.approvalPolicy==="review-each"||(approvalStage[target]&&job.approvalStages.includes(approvalStage[target] as typeof job.approvalStages[number])))
            return {state:"AwaitingApproval",detail:{target,approvalStage:approvalStage[target]??"output"}};
        }
        if(job.approvalPolicy==="batch-review")return {state:"AwaitingApproval",detail:{approvalPolicy:job.approvalPolicy,completedOutputs:job.completedOutputs}};
        return {state:"Completed",detail:{completedOutputs:job.outputs}};
      })).data;
      batchView(result,Boolean(values.json));return;
    } finally {store.close();}
  }
  if(category==="visual-assets"){
    const input={files:values["image-file"]??[],directories:values["image-dir"]??[],manifestPath:values["visual-manifest"],
      recursive:Boolean(values["recursive-visuals"]),sourcePolicy:values["asset-policy"]?z.enum(["ImportedAssetsOnly","HybridAssets","GeneratedAssetsOnly"]).parse(values["asset-policy"]):undefined,
      ordering:values["asset-ordering"]?z.enum(["Sequential","Uniform","Semantic","Manual","Storyboard","Hybrid"]).parse(values["asset-ordering"]):undefined,
      allowReuse:values["allow-visual-reuse"],generateGapAssets:values["generate-visual-gaps"]};
    if(command==="visual-assets validate"){
      const result=app.visualAssets.preflight(input);print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(!values.project)throw new Error(`${command} requires --project <id>`);
    if(command==="visual-assets show"){print(app.visualAssets.get(values.project));return;}
    if(command==="visual-assets analyze"){print(app.visualAssets.analyze(values.project));return;}
    if(command==="visual-assets export-timeline"){print(app.visualAssets.exportTimeline(values.project,values.format as "youtube"|"shorts"|undefined));return;}
    if(command==="visual-assets import"||command==="visual-assets replace"){
      const result=app.visualAssets.import(values.project,input);print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
  }
  if(category==="subtitles"){
    if(command==="subtitles repair"){
      if(!values.project)throw new Error("Use subtitles repair --project <id>; this runs Faster Whisper locally and preserves the existing subtitle files.");
      const result=await app.subtitles.repairFromAudio(values.project);print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(command==="subtitles analyze"){
      if(!values.file)throw new Error("Use subtitles analyze --file <subtitles.srt> [--preset-id documentary] [--version 1]");
      const result=app.subtitles.analyze(resolve(values.file),values["preset-id"]??"documentary",values.version?Number(values.version):undefined);
      print(result);if(result.status!=="completed"||!(result.data as {passed?:boolean}|undefined)?.passed)process.exitCode=1;return;
    }
    if(command==="subtitles set-profile"){
      if(!values.project||!values["transcription-profile"])throw new Error("Use subtitles set-profile --project <id> --transcription-profile fast|balanced|high-accuracy|custom [--beam-size 1..12]");
      const config=getConfig(values.project);config.audioProduction.transcriptionProfile=z.enum(["fast","balanced","high-accuracy","custom"]).parse(values["transcription-profile"]);
      if(values["beam-size"])config.audioProduction.transcriptionBeamSize=z.coerce.number().int().min(1).max(12).parse(values["beam-size"]);
      writeJson(configPath(values.project),config);print({projectId:values.project,profile:config.audioProduction.transcriptionProfile,beamSize:config.audioProduction.transcriptionBeamSize});return;
    }
  }
  if(category==="subtitle-presets"){
    if(command==="subtitle-presets list"){print(app.subtitles.listPresets());return;}
    if(command==="subtitle-presets show"){if(!operand)throw new Error("Use subtitle-presets show <id> [--version 1]");print(app.subtitles.showPreset(operand,values.version?Number(values.version):undefined));return;}
    if(command==="subtitle-presets apply"){if(!values.project||!operand)throw new Error("Use subtitle-presets apply <id> --project <id> [--version 1]");print(app.subtitles.applyPreset(values.project,operand,values.version?Number(values.version):undefined));return;}
    if(command==="subtitle-presets create"||command==="subtitle-presets update"||command==="subtitle-presets import"){
      if(!values.file)throw new Error(`${command} requires --file <preset.json>`);const raw=readJson(resolve(values.file));
      const result=command==="subtitle-presets import"?app.subtitles.importPreset(raw):command==="subtitle-presets update"?
        app.subtitles.updatePreset(String((raw as {id?:string}).id??operand??""),raw as Parameters<typeof app.subtitles.updatePreset>[1]):
          app.subtitles.createPreset(raw as Parameters<typeof app.subtitles.createPreset>[0]);
      print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(command==="subtitle-presets export"){
      if(!operand||!values.output)throw new Error("Use subtitle-presets export <id> --output <preset.json> [--version 1]");
      const result=app.subtitles.exportPreset(operand,values.version?Number(values.version):undefined);if(result.data)writeJson(resolve(values.output),result.data);print({...result,file:resolve(values.output)});return;
    }
  }
  if(category==="visual-prompts"){
    if(!values.project)throw new Error(`${command} requires --project <id>`);
    const parsing=values["prompt-parsing"]?z.enum(["lines","paragraphs","numbered-blocks"]).parse(values["prompt-parsing"]):undefined;
    if(command==="visual-prompts preview-import"){
      if(!values.file)throw new Error("Use visual-prompts preview-import --project <id> --file <prompts.txt> [--prompt-parsing lines|paragraphs|numbered-blocks]");
      const result=app.visualPrompts.previewImport(values.project,resolve(values.file),parsing);print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(command==="visual-prompts import"){
      if(!values.file)throw new Error("Use visual-prompts import --project <id> --file <prompts.txt|md|csv|json> [--visual-prompt-policy Manual]");
      const policy=values["visual-prompt-policy"]?z.enum(["Automatic","ReviewBeforeGeneration","Manual","Hybrid"]).parse(values["visual-prompt-policy"]):"Manual";
      const result=app.visualPrompts.import(values.project,resolve(values.file),{parsing,policy});print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(command==="visual-prompts list"){const result=app.visualPrompts.list(values.project);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(command==="visual-prompts show"){if(!operand)throw new Error("Use visual-prompts show <prompt-id> --project <id>");const result=app.visualPrompts.show(values.project,operand);print(result);if(result.status!=="completed")process.exitCode=1;return;}
    if(command==="visual-prompts edit"){
      if(!operand)throw new Error("Use visual-prompts edit <prompt-id> --project <id> [--positive <text>] [--negative <text>]");
      const result=app.visualPrompts.edit(values.project,operand,{...(values.positive?{positive:values.positive}:{}),...(values.negative!==undefined?{negative:values.negative}:{})});
      print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(command==="visual-prompts reorder"){
      if(!values.ids)throw new Error("Use visual-prompts reorder --project <id> --ids prompt-1,prompt-2");
      const result=app.visualPrompts.reorder(values.project,values.ids.split(",").map((id)=>id.trim()).filter(Boolean));print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(command==="visual-prompts approve"||command==="visual-prompts approve-all"||command==="visual-prompts reject"||
      command==="visual-prompts lock"||command==="visual-prompts unlock"){
      const ids=values.ids?.split(",").map((id)=>id.trim()).filter(Boolean)??[];
      const result=command==="visual-prompts reject"?app.visualPrompts.reject(values.project,ids):
        command==="visual-prompts lock"?app.visualPrompts.lock(values.project,ids):
          command==="visual-prompts unlock"?app.visualPrompts.unlock(values.project,ids):app.visualPrompts.approve(values.project,ids);
      print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(command==="visual-prompts export"){
      if(!values.output)throw new Error("Use visual-prompts export --project <id> --output <prompts.txt|md|csv|json> [--ids ...] [--clean]");
      const result=app.visualPrompts.export(values.project,resolve(values.output),{...(values.ids?{ids:values.ids.split(",").map((id)=>id.trim())}:{}),
        ...(values.clean?{clean:true}:{})});print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
    if(command==="visual-prompts set-policy"){
      if(!values["visual-prompt-policy"])throw new Error("Use visual-prompts set-policy --project <id> --visual-prompt-policy Automatic|ReviewBeforeGeneration|Manual|Hybrid");
      const result=app.visualPrompts.configure(values.project,z.enum(["Automatic","ReviewBeforeGeneration","Manual","Hybrid"]).parse(values["visual-prompt-policy"]));
      print(result);if(result.status!=="completed")process.exitCode=1;return;
    }
  }
  if (category === "template") {
    const store = new ScriptTemplateStore();
    const fileValue = values["template-file"] ?? values.file;
    const readTemplateFile = () => {
      if (!fileValue) throw new Error(`template ${action} requires --file <template.json>`);
      return JSON.parse(readFileSync(resolve(fileValue), "utf8")) as unknown;
    };
    const parseVersion = () => values["template-version"] === undefined ? undefined
      : z.coerce.number().int().positive().parse(values["template-version"]);
    const slug = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 56);
    try {
      if (command === "template list") { print(app.templates.list().data); return; }
      if (command === "template validate") {
        const result = app.templates.validate(readTemplateFile());
        print({valid: result.status === "completed", ...result});
        if (result.status !== "completed") process.exitCode = 1;
        return;
      }
      if (command === "template create") {
        const name = values.name?.trim();
        const template = fileValue ? readTemplateFile() : {...presetTemplates.find(({id}) => id === "custom")!, id: values.id ?? (name ? slug(name) : ""), name: name ?? ""};
        const result = app.templates.create({...template as object, ...(values.id ? {id: values.id} : {}), ...(name ? {name} : {})}).data;
        print({created: true, template: result}); return;
      }
      if (command === "template import") { print({imported: true, template: app.templates.import(readTemplateFile()).data}); return; }
      if (command === "template show") {
        if (!operand) throw new Error("Use template show <id> [--template-version <n>]");
        const result = app.templates.export(operand, parseVersion()).data; print(result); return;
      }
      if (command === "template update") {
        if (!operand) throw new Error("Use template update <id> --file <template.json>");
        const changes = fileValue ? readTemplateFile() : values.name ? {name: values.name} : undefined;
        if (!changes) throw new Error("template update requires --file or --name");
        print({updated: true, template: app.templates.update(operand, changes).data}); return;
      }
      if (command === "template duplicate") {
        if (!operand || !values.name) throw new Error("Use template duplicate <id> --name \"Copy name\" [--id copy-id]");
        print({duplicated: true, template: app.templates.duplicate(operand, values.id ?? slug(values.name), values.name).data}); return;
      }
      if (command === "template delete") {
        if (!operand) throw new Error("Use template delete <id>");
        app.templates.delete(operand); print({deleted: operand}); return;
      }
      if (command === "template export") {
        if (!operand || !values.output) throw new Error("Use template export <id> --output <template.json> [--template-version <n>]");
        const target = resolve(values.output); const value = app.templates.export(operand, parseVersion()).data!;
        mkdirSync(dirname(target), {recursive: true}); writeFileSync(target, JSON.stringify(value, null, 2) + "\n");
        print({exported: true, file: target, id: value.id, version: value.version}); return;
      }
    } finally { store.close(); }
  }
  if (category === "google") {
    if (!operand || !commands.google.includes(action) ||
      !({ quota: ["status", "reconcile"], models: ["list"], usage: ["report"], queue: ["status", "resume"],
        config: ["validate"], smoke: ["test"], billing: ["import"] } as Record<string, string[]>)[action]?.includes(operand)) {
      throw new Error("Use google config validate, google quota status|reconcile, google models list, google usage report, google billing import, google queue status|resume or google smoke test");
    }
    if (command === "google smoke") {
      if (operand !== "test" || !values.project) throw new Error("Use google smoke test --project <existing-project-id> after google config validate reports no blockers.");
      const smoke = await runGoogleSmokeTest(values.project);
      const manager = new GoogleQuotaManager();
      try {
        const usage = manager.usage(values.project) as {model: string; operation: string; requests: number; retried: number; estimatedTokens: number;
          actualTokens: number; successful: number; failed: number}[];
        const configurationAudit = inspectGoogleAiConfiguration(process.env, manager, getConfig(values.project));
        const sum = (rows: typeof usage, field: keyof typeof usage[number]) => rows.reduce((total, row) => total + Number(row[field] ?? 0), 0);
        updateStoredProductionReport(values.project, {
          productionState: "AwaitingApproval",
          resumeStage: "script",
          voiceApproval: {state: "AwaitingApproval", sample: smoke.tts.file, durationSeconds: smoke.tts.durationSeconds,
            requiredAction: "Review the generated Brazilian Portuguese voice sample and approve its quality before resuming production."},
          smokeTest: smoke,
          configurationAudit,
          api: {llmRequests: sum(usage.filter(({operation}) => operation === "generateContent"), "requests"),
            ttsRequests: sum(usage.filter(({operation, model}) => operation === "interactions.create" || /tts/i.test(model)), "requests"),
            estimatedTokens: sum(usage, "estimatedTokens"), actualTokens: sum(usage, "actualTokens"),
            failedRequests: sum(usage, "failed"), retriedRequests: sum(usage, "retried"), rows: usage},
        });
      } finally { manager.close(); }
      print(smoke);
      return;
    }
    if(command==="google billing"&&operand==="import"){
      if(!values.file||!values["billing-project"]||!values.confirm)throw new Error("Use google billing import --file <normalized-google-billing.csv> --billing-project <configured-google-project-id> --confirm");
      const file=resolve(values.file);if(!existsSync(file))throw new Error(`Billing CSV not found: ${file}`);
      const result=app.quota.importGoogleBillingCsv(readFileSync(file,"utf8"),values["billing-project"]);
      if(result.status!=="completed"||!result.data)throw new Error(result.blockingIssues?.join("; ")??"Google billing import failed");
      if(values.json)print(result.data);else console.log(`Imported ${result.data.snapshots} Google billing month snapshot(s) for project ${result.data.projectId}. Source SHA-256: ${result.data.sourceDigest}.`);return;
    }
    const manager = new GoogleQuotaManager();
    const output = (value: unknown, lines: string[]) => values.json ? print(value) : console.log(lines.join("\n"));
    if (command === "google config") {
      const project = values.project ? getConfig(values.project) : undefined;
      const report = inspectGoogleAiConfiguration(process.env, manager, project);
      if (values.project && report.blockingIssues.length) {
        const authorizationBlocked = report.blockingIssues.some((issue) => /confirmed|approved|authorization/i.test(issue));
        const providerBlocked = report.blockingIssues.some((issue) => /provider|unavailable/i.test(issue));
        const state = authorizationBlocked ? "WaitingForAuthorization" : providerBlocked ? "WaitingForProvider" : "WaitingForConfiguration";
        updateStoredProductionReport(values.project, {productionState: state, configurationAudit: report});
      }
      output(report, [
        `API key present: ${report.apiKeyPresent}; API enabled: ${report.apiEnabled}`,
        `Google project: ${report.googleProjectId ?? "not configured"}; user confirmed free tier: ${report.userConfirmedFreeTierEligibility}; independently verified: no`,
        `Approved models: ${report.approvedModels.join(", ") || "none"}`,
        `Selected LLM: ${report.selectedModels.llm}; JSON: ${report.selectedModels.structuredJson}; TTS: ${report.selectedModels.tts} (${report.selectedModels.ttsProvider})`,
        `Task routing: ${Object.entries(report.taskRouting).map(([task, model]) => `${task}=${model}`).join(", ")}`,
        `Configured fallbacks: ${report.fallbackModels.join(", ") || "none"}`,
        ...Object.entries(report.estimatedAvailableRequests).map(([model, estimate]) =>
          `${model}: estimated ${estimate.availableNow} available request(s) now (RPM ${estimate.requestsByRpm}, TPM ${estimate.requestsByTpm}, RPD ${estimate.requestsByRpd}, ${estimate.estimatedTokensPerRequest} tokens/request assumption)`),
        ...report.blockingIssues.map((issue) => `BLOCKED: ${issue}`), ...report.warnings.map((warning) => `WARNING: ${warning}`),
        `Requests authorized by configuration: ${report.authorizedForRequests}`,
      ]);
      manager.close();
      return;
    }
    if (command === "google quota" && operand === "reconcile") {
      if (!values.model || values.requests === undefined || values.tokens === undefined) {
        throw new Error("Use google quota reconcile --model <exact-api-model-id> --requests <count> --tokens <total> [--at <ISO timestamp>]");
      }
      const reportedAt = values.at ? new Date(values.at) : new Date();
      const reconciliation = manager.reconcileExternalUsage(values.model, Number(values.requests), Number(values.tokens), reportedAt);
      output(reconciliation, [`Recorded ${reconciliation.requests} external request(s) and ${reconciliation.tokens} token(s) against ${reconciliation.model} in project ${reconciliation.project} at ${reconciliation.reportedAt}.`]);
      manager.close();
      return;
    }
    if (command === "google quota") {
      if (operand !== "status") throw new Error("Use google quota status");
      const status = manager.status();
      output(status, status.map((entry) => `${entry.model} [${entry.project}] RPM ${entry.minute.requests}/${entry.limits.rpm} · TPM ${entry.minute.tokens}/${entry.limits.tpm} · RPD ${entry.day.requests}/${entry.limits.rpd} · next reset ${entry.day.resetsAt}`).concat(
        `FreeTierOnly=${manager.freeTierOnly}; confirmed=${manager.freeTierConfirmed}; approved models=${[...manager.approvedModels].join(", ") || "none"}`));
      return;
    }
    if (command === "google usage") {
      if (operand !== "report") throw new Error("Use google usage report");
      const report = manager.usage();
      output(report, (report as { project: string; model: string; requests: number; successful: number; failed: number;
        retried: number; estimatedTokens: number; actualTokens: number }[]).map((entry) =>
        `${entry.project} / ${entry.model}: ${entry.requests} requests, ${entry.successful} successful, ${entry.failed} failed, ${entry.retried} retries, estimated ${entry.estimatedTokens} tokens, actual ${entry.actualTokens}`));
      return;
    }
    if (command === "google queue" && operand === "status") {
      const queue = manager.queue();
      output(queue, (queue as { id: string; scopeId: string | null; model: string; operation: string; state: string;
        nextAvailableAt: string | null }[]).map((entry) => `${entry.state} ${entry.scopeId ?? "unscoped"} / ${entry.model} / ${entry.operation} · next ${entry.nextAvailableAt ?? "now"}`));
      return;
    }
    if (command === "google queue" && operand === "resume") {
      const resumed = manager.resumeReady();
      const dueScopes = new Set((resumed.ready as {scopeId: string | null}[]).flatMap(({scopeId}) => scopeId ? [scopeId] : []));
      const projects: unknown[] = [];
      for (const scopeValue of dueScopes) {
        const scopeId = String(scopeValue);
        if (!existsSync(configPath(scopeId))) continue;
        const config = getConfig(scopeId);
        const journal = new Journal(join(projectState(scopeId), "journal.sqlite"));
        const store = new Store(join(workspace, ".studio", scopeId), "phase2");
        try {
          const pending = journal.snapshot().runs.find((run) => run.state === "WaitingForQuota");
          const target = String(pending?.target ?? "");
          const format = String(pending?.format ?? "");
          if (!pending || !Object.hasOwn(registry, target) || !Object.hasOwn(formats, format)) continue;
          const result = (await app.production.runStage(config, format as Format, target as Stage, {store, journal})).data!.result as ExecutionResult<Stage, {value: unknown; files?: string[]}>;
          projects.push({ project: scopeId, result });
        } finally { journal.close(); store.close(); }
      }
      output({ ...resumed, projects }, [`Moved ${resumed.resumed} due queue item(s) to Ready.`, ...projects.map((entry) => JSON.stringify(entry)),
        resumed.waiting.length ? `${resumed.waiting.length} request(s) remain paused until their availability time.` : "No requests remain paused."]);
      return;
    }
    if (command !== "google models" || operand !== "list") throw new Error("Use google models list");
    const service = new GoogleAiService();
    const models = await service.listModels();
    const inventory = models.map(({ name, displayName, supportedActions, inputTokenLimit, outputTokenLimit }) => ({
      name, displayName, supportedActions, inputTokenLimit, outputTokenLimit,
      quota: manager.limits[name], freeTierApproved: manager.approvedModels.has(name),
    }));
    const registeredTts = Object.entries(googleTtsModels).map(([name, limits]) => ({ name,
      displayName: name === "gemini-3.8-flash-tts" ? "Gemini 3.8 Flash TTS" : "Gemini 3.8 Flash Lite TTS",
      supportedActions: ["audioGeneration"], inputTokenLimit: limits.inputTokenLimit,
      outputTokenLimit: limits.outputTokenLimit, quota: manager.limits[name], freeTierApproved: manager.approvedModels.has(name) }));
    const registryModels = Object.values(googleAiSettings().models);
    const allModels = [...new Map([...inventory, ...registeredTts].map((entry) => [entry.name, entry])).values()].map((entry) => ({ ...entry,
      configured: registryModels.includes(entry.name) || entry.name === (process.env.GOOGLE_TTS_MODEL?.trim() || "gemini-3.8-flash-tts") }));
    output(allModels, allModels.map((entry) => `${entry.name} · ${entry.displayName ?? ""} · ${entry.supportedActions.join(", ")} · quota ${entry.quota ? `${entry.quota.rpm} RPM / ${entry.quota.tpm} TPM / ${entry.quota.rpd} RPD` : "not configured"} · FreeTierOnly approved=${entry.freeTierApproved}`));
    return;
  }
  if (category === "production") {
    const topicInput = values.topic ?? values.text?.replace(/\s+/gu, " ").trim().slice(0, 110);
    const topicSlug = topicInput?.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
    const id = safeId.parse(values.project ?? (topicSlug ? `documentary-${topicSlug}` : undefined));
    const requestFile = (key: string) => join(projectState(id), "requests", key + ".json");
    const requestSchema = z.object({id: safeId, projectId: safeId, outputs: z.array(outputTargetSchema),
      format: z.enum(["youtube", "shorts"]), state: z.string(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime().optional(),
      results: z.array(z.unknown()).default([])})
      .passthrough();
    let storedRequest: z.output<typeof requestSchema> | undefined;
    let requestId: string | undefined;
    if (command === "production resume") {
      const selectedId = values.request ?? operand;
      if (selectedId) {
        requestId = safeId.parse(selectedId);
        storedRequest = requestSchema.parse(readJson(requestFile(requestId)));
      } else {
        const requestsDirectory = join(projectState(id), "requests");
        const pending = existsSync(requestsDirectory) ? readdirSync(requestsDirectory).filter((name) => name.endsWith(".json"))
          .map((name) => { try { return requestSchema.parse(readJson(join(requestsDirectory, name))); } catch { return undefined; } })
          .filter((request): request is z.output<typeof requestSchema> => request?.projectId === id && request.state !== "Completed")
          .sort((left, right) => Date.parse(right.updatedAt ?? right.createdAt) - Date.parse(left.updatedAt ?? left.createdAt))[0] : undefined;
        if (pending) { storedRequest = pending; requestId = pending.id; }
      }
      if (!storedRequest) throw new Error("No saved production request is available to resume; pass --request <id> to select one.");
    }
    const format = (storedRequest?.format ?? values.format ?? "youtube") as Format;
    if (!Object.hasOwn(formats, format)) throw new Error("Unknown production format");
    let configExists = existsSync(configPath(id));
    if (command === "production run" && !configExists) {
      const initialSource=typeof values.audio==="string"?values.audio:typeof values.script==="string"?values.script:typeof values.storyboard==="string"?values.storyboard:undefined;
      const initialTopic=topicInput??(initialSource?basename(initialSource).replace(/\.[^.]+$/u,"").replace(/[._-]+/gu," "):values.text?"Imported script production":undefined);
      if (!initialTopic) throw new Error("Creating a project with production run requires --topic, --text, --script or --audio");
      createProject({id, topic: initialTopic, ...(values.language ? {language: values.language} : {}),
        ...(values.duration ? {duration: Number(values.duration)} : {}), ...(values.fps ? {fps: Number(values.fps)} : {})}, process.cwd());
      configExists = true;
    }
    if (!configExists && !topicInput&&!values.audio&&!values.script&&!values.text&&!values.storyboard&&!values["image-dir"]&&!values["image-file"])
      throw new Error("A new production plan requires a topic, script, narration, storyboard or visual assets; an existing project requires --project <id>");
    const resolvedSnapshot = values["resolved-config"] ? configSchema.parse(readJson(resolve(values["resolved-config"]))) : undefined;
    if(resolvedSnapshot && resolvedSnapshot.id!==id)throw new Error("Resolved batch config project ID does not match --project");
    const topicSource=typeof values.audio==="string"?values.audio:typeof values.script==="string"?values.script:typeof values.storyboard==="string"?values.storyboard:undefined;
    const generatedTopic=topicInput??(topicSource?basename(topicSource).replace(/\.[^.]+$/u,"").replace(/[._-]+/gu," "):"Imported visual production");
    let config = configureProjectTemplate(resolvedSnapshot ?? (configExists ? getConfig(id) : configSchema.parse({id, topic: generatedTopic,
      ...(values.language ? {language: values.language} : {}), ...(values.duration ? {duration: Number(values.duration)} : {}),
      ...(values.fps ? {fps: Number(values.fps)} : {})})), values, command !== "production plan");
    if (values["direct-final-authorized"]) config.renderAuthorization = "authorized-direct-final";
    if (values["video-template"]) {
      const selected = resolveVideoTemplate(safeId.parse(values["video-template"]));
      config.videoTemplate = {templateId: selected.id, version: selected.version, overrides: {}};
    }
    if(values["visual-prompt-policy"])config.visualPromptPolicy=z.enum(["Automatic","ReviewBeforeGeneration","Manual","Hybrid"]).parse(values["visual-prompt-policy"]);
    if(values["prompt-parsing"])config.visualPromptParsing=z.enum(["lines","paragraphs","numbered-blocks"]).parse(values["prompt-parsing"]);
    if (values.language) config.language = configSchema.shape.language.parse(values.language);
    if (values["tts-provider"]) config.providers.tts = z.enum(["espeak", "windows-sapi", "piper", "kokoro", "chatterbox", "elevenlabs", "gemini"])
      .parse(values["tts-provider"]);
    if (values.voice) config.providers.voice = values.voice;
    if (values.preset) config.providers.googleTts.narrationPreset = values.preset as typeof config.providers.googleTts.narrationPreset;
    if (values["tts-model"]) config.providers.googleTts.model = values["tts-model"];
    if (values["voice-direction"]) config.providers.googleTts.instructions = values["voice-direction"];
    if (values["thumbnail-text"]) config.thumbnail.text = values["thumbnail-text"];
    if (values["thumbnail-style"]) config.thumbnail.visualStyle = values["thumbnail-style"];
    if (values["thumbnail-preset"]) config.thumbnail.compositionPreset = z.enum(["editorial-split", "centered-title", "bold-bottom", "minimalist"])
      .parse(values["thumbnail-preset"]);
    if (values["thumbnail-width"]) config.thumbnail.width = z.coerce.number().int().parse(values["thumbnail-width"]);
    if (values["thumbnail-height"]) config.thumbnail.height = z.coerce.number().int().parse(values["thumbnail-height"]);
    if (values["thumbnail-variations"]) config.thumbnail.variations = z.coerce.number().int().parse(values["thumbnail-variations"]);
    if (values.duration && (values.outputs?.split(",").includes("script"))) config.scriptTemplate.targetDurationSeconds = Number(values.duration);
    config = configSchema.parse(config);
    if (values["transcription-language"]) config.audioProduction.transcriptionLanguage = z.enum(["auto", "pt", "en", "es"])
      .parse(values["transcription-language"]);
    if(values["transcription-profile"])config.audioProduction.transcriptionProfile=z.enum(["fast","balanced","high-accuracy","custom"])
      .parse(values["transcription-profile"]);
    if(values["beam-size"])config.audioProduction.transcriptionBeamSize=z.coerce.number().int().min(1).max(12).parse(values["beam-size"]);
    if (values["transcription-provider"]) config.providers.transcription = z.enum(["aligned", "faster-whisper"])
      .parse(values["transcription-provider"]);
    if (values["audio-processing-preset"]) {
      const preset = z.enum(["original", "natural", "dynamic", "documentary", "cinematic", "custom"])
        .parse(values["audio-processing-preset"]);
      config.narrationProcessing = {preset, ...resolveNarrationProcessingPreset(preset)};
    }
    if (values["no-burn-subtitles"]) config.captions.burn = false;
    if (values.topic && configExists && values.topic.trim() !== config.topic) {
      throw new Error("The supplied topic differs from this project's saved topic. Create a separate project to avoid invalidating reviewed artifacts.");
    }
    const sourceInputs = productionInputsSchema.parse({script: values.script, audio: values.audio,
      text: values.text, storyboard: values.storyboard, assets: values.assets,imageFiles:values["image-file"]??[],imageDirectories:values["image-dir"]??[],
      visualManifestPath:values["visual-manifest"],visualPrompts:values["visual-prompts"],
      visualPromptPolicy:values["visual-prompt-policy"]?z.enum(["Automatic","ReviewBeforeGeneration","Manual","Hybrid"]).parse(values["visual-prompt-policy"]):undefined,
      visualPromptParsing:values["prompt-parsing"]?z.enum(["lines","paragraphs","numbered-blocks"]).parse(values["prompt-parsing"]):undefined,
      visualAssetPolicy:values["asset-policy"],visualOrdering:values["asset-ordering"],
      visualAllowReuse:values["no-visual-reuse"]?false:values["allow-visual-reuse"],generateVisualGaps:values["generate-visual-gaps"],recursiveVisuals:Boolean(values["recursive-visuals"])});
    if (sourceInputs.text && sourceInputs.script) throw new Error("Supply either --text or --script, not both");
    const requestedOutputs = storedRequest?.outputs ?? (values.outputs
      ? values.outputs.split(",").map((output) => outputTargetSchema.parse(output.trim()))
      : command === "production plan" ? [] : ["production-package" as const]);
    if (!requestedOutputs.length) throw new Error("Use production plan --outputs <comma-separated-targets>");
    if (command === "production resume" && !storedRequest) throw new Error("Production request was not found");
    if (command === "production plan" || values.dryRun || values["dry-run"]) {
      const plan = app.production.plan(config, requestedOutputs, sourceInputs, configExists ? availableArtifactTypes(id) : []).data!;
      print(plan);
      if (plan.missingDependencies.length) process.exitCode = 1;
      return;
    }
    if (command === "production run") {
      if (sourceInputs.text) {
        const inputDirectory = join(projectState(id), "inputs");
        mkdirSync(inputDirectory, {recursive: true});
        const inputFile = join(inputDirectory, "inline-script-" + fingerprint(sourceInputs.text) + ".txt");
        if (!existsSync(inputFile)) writeFileSync(inputFile, sourceInputs.text, "utf8");
        sourceInputs.script = inputFile;
      }
      if (configExists) syncProjectArtifacts(id, format, "existing-project");
      const paths: ["script"|"audio"|"storyboard"|"assets"|"visualPrompts", "script" | "narrationAudio" | "storyboard" | "visualAssets" | "visualPrompts"][] = [
        ["script", "script"], ["audio", "narrationAudio"], ["storyboard", "storyboard"], ["assets", "visualAssets"],
        ["visualPrompts","visualPrompts"],
      ];
      for (const [sourceKey, configKey] of paths) {
        const source = sourceInputs[sourceKey];
        if (!source) continue;
        const type = sourceKey === "audio" ? "source-audio" : sourceKey === "assets" ? "visual-assets" : sourceKey === "visualPrompts" ? "visual-prompts" : sourceKey;
        const imported = importUserArtifact(id, type, source);
        config.inputs[configKey] = imported.path;
        if(sourceKey==="visualPrompts")config.visualPromptPolicy=sourceInputs.visualPromptPolicy??"Manual";
        if (sourceKey === "script") config.inputs.scriptOrigin = [resolve(join(workspace, "out", id, "phase2", "script.md")),
          resolve(join(workspace, "out", id, "phase2", "youtube", "audio-continuity-original", "script.md"))].includes(resolve(source))
          ? "existing-project" : "user-provided";
      }
      if(sourceInputs.imageFiles.length||sourceInputs.imageDirectories.length||sourceInputs.visualManifestPath){
        const imported=app.visualAssets.import(id,{files:sourceInputs.imageFiles,directories:sourceInputs.imageDirectories,
          manifestPath:sourceInputs.visualManifestPath,recursive:sourceInputs.recursiveVisuals,sourcePolicy:sourceInputs.visualAssetPolicy,
          ordering:sourceInputs.visualOrdering,allowReuse:sourceInputs.visualAllowReuse,generateGapAssets:sourceInputs.generateVisualGaps});
        if(!imported.data)throw new Error(imported.blockingIssues.join("; ")||"Visual asset import failed");
        config.inputs.visualManifest=(imported.data as {path:string}).path;
        config.visualSource.policy=sourceInputs.visualAssetPolicy??"ImportedAssetsOnly";
        if(sourceInputs.visualOrdering)config.visualSource.ordering=sourceInputs.visualOrdering;
        if(sourceInputs.visualAllowReuse!==undefined)config.visualSource.allowReuse=sourceInputs.visualAllowReuse;
        if(sourceInputs.generateVisualGaps!==undefined)config.visualSource.generateGapAssets=sourceInputs.generateVisualGaps;
      }
      if(!resolvedSnapshot)writeJson(configPath(id), config);
    } else if (command === "production resume") {
      writeJson(configPath(id), config);
    }
    const plan = app.production.plan(config, requestedOutputs, {}, availableArtifactTypes(id)).data!;
    if (plan.missingDependencies.length) throw new Error("Production plan has missing dependencies: " + plan.missingDependencies.join("; "));
    const requestKey = requestId ?? randomUUID();
    const file = requestFile(requestKey);
    const request = storedRequest ?? {id: requestKey, projectId: id, outputs: requestedOutputs, format, state: "Running",
      createdAt: new Date().toISOString(), results: [] as unknown[]};
    request.state = "Running";
    writeJson(file, request);
    const journal = new Journal(join(projectState(id), "journal.sqlite"));
    const store = new Store(join(workspace, ".studio", id), "phase2");
    const cancel = new AbortController();
    const interrupt = () => cancel.abort(new Error("Production request interrupted"));
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", interrupt);
    const results: Record<string, unknown>[] = [];
    try {
      const current = context(config, store, format, journal);
      const targetStages = [...new Set(requestedOutputs.map(outputStage))].sort((left, right) => {
        const leftIndex = plan.requiredStages.indexOf(left);
        const rightIndex = plan.requiredStages.indexOf(right);
        return (leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex) - (rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex);
      });
      for (const target of targetStages) {
        const result = (await app.production.runStage(config, format, target, {store, journal, signal: cancel.signal})).data!.result as ExecutionResult<Stage, {value: unknown; files?: string[]}>;
        const summary: Record<string, unknown> = {target, runId: result.id, state: result.state,
          ...(result.state === "Completed" ? {files: result.artifact.files,
            ...(target === "quality" ? {quality: result.artifact.value} : {})} :
            {message: result.message, ...(result.stage ? {stage: result.stage} : {})})};
        results.push(summary);
        const assetFile = join(current.output, "assets.json");
        const assetStats = existsSync(assetFile) ? z.object({generatedImages: z.number().default(0), reusedAssets: z.number().default(0),
          assets: z.array(z.object({kind: z.string()})).default([])}).passthrough().parse(readJson(assetFile)) : undefined;
        const narrationFile = join(current.output, "narration.json");
        const narrationDurationSeconds = existsSync(narrationFile) ? z.object({seconds: z.number()}).parse(readJson(narrationFile)).seconds : undefined;
        if (target !== "export") writeProductionReport({config, format, store, journal, formatOutput: current.formatOutput,
          runId: result.id, state: result.state, narrationDurationSeconds,
          assetStats: assetStats ? {generatedImages: assetStats.generatedImages, reusedAssets: assetStats.reusedAssets,
            totalVisualAssets: assetStats.assets.filter(({kind}) => kind === "image" || kind === "footage").length} : undefined});
        const manifestFile = join(current.output, "manifest.json");
        if (existsSync(manifestFile) && journal.snapshot(result.id).stages.some(({stage, state}) => stage === "timeline" &&
          (state === "Completed" || state === "Skipped"))) writeJson(join(publicDir, "generated", "active.json"), readJson(manifestFile) as Manifest);
        syncProjectArtifacts(id, format);
        request.results = [...request.results, summary];
        request.state = result.state;
        request.updatedAt = new Date().toISOString();
        writeJson(file, request);
      }
      const qualityFailure = results.some((result) => result.target === "quality" &&
        (result.quality as {passed?: boolean} | undefined)?.passed === false);
      const failed = results.find((result) => result.state !== "Completed");
      request.state = qualityFailure ? "QualityFailed" : String(failed?.state ?? "Completed");
      request.updatedAt = new Date().toISOString();
      writeJson(file, request);
      const registrySnapshot = syncProjectArtifacts(id, format);
      print({requestId: requestKey, project: id, state: request.state, requestedOutputs, plan,
        results, artifacts: registrySnapshot.artifacts.length});
      if (qualityFailure || results.some((result) => result.state === "Failed" || result.state === "Cancelled")) process.exitCode = 1;
    } finally {
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", interrupt);
      journal.close();
      store.close();
    }
    return;
  }
  if (command === "project create") {
    const file = values.config && resolve(values.config);
    const input = file ? z.record(z.string(), z.unknown()).parse(readJson(file)) : {};
    const result = app.project.create({ ...input,
      ...((operand || values.project) ? { id: operand ?? values.project } : {}),
      ...(values.topic ? { topic: values.topic } : {}),
      ...(values.language ? { language: values.language } : {}),
      ...(values.duration ? { duration: Number(values.duration) } : {}),
      ...(values.fps ? { fps: Number(values.fps) } : {}),
      ...((values.template || values["template-version"] || values["revise-script"])
        ? {scriptTemplate: {...(input.scriptTemplate as Record<string, unknown> | undefined),
          ...(values.template ? {templateId: values.template} : {}),
          ...(values["template-version"] ? {version: Number(values["template-version"])} : {}),
          ...(values["revise-script"] ? {reviseInput: true} : {})}} : {}),
    }, file ? dirname(file) : process.cwd()).data!;
    configureProjectTemplate(result.config, {}, true);
    writeJson(result.file, result.config);
    print(result);
    return;
  }
  if (command === "project list") { print(app.project.list().data); return; }
  if (command === "providers check") { print(await providerChecks(values.project ? getConfig(values.project) : undefined)); return; }
  if (command === "llm models" && operand === "discover") {
    const provider = positionals[3];
    if (provider !== "groq" && provider !== "openrouter") throw new Error("Use llm models discover <groq|openrouter>; this explicit operation contacts the provider API.");
    const models = await discoverCloudModels(provider as CloudLlmProvider);
    print({provider,discovered:models.length,models:models.map(({id,name,contextLength,maxOutputTokens,supportedParameters,inputPrice,outputPrice,freeTierEligible,freeTierEvidence,commercialUse,verificationUrl})=>({id,name,contextLength,maxOutputTokens,supportedParameters,inputPrice,outputPrice,freeTierEligible,freeTierEvidence,commercialUse,verificationUrl}))});return;
  }
  if (command === "llm quota" && operand === "status") { const ledger=new LocalLlmQuotaLedger();try{print({safetyReserve:Number(process.env.DVS_LLM_QUOTA_SAFETY_RESERVE??"0.2"),usage:ledger.report()});}finally{ledger.close();}return; }
  if (command === "llm config" && operand === "validate") {
    const groq=cloudCredentialStatus("groq"),openrouter=cloudCredentialStatus("openrouter");
    print({freeOnly:process.env.DVS_LLM_FREE_ONLY?.trim().toLowerCase()!=="false",providers:{groq:{credentialConfigured:groq.configured,freeTierConfirmed:/^(true|1|yes)$/iu.test(process.env.GROQ_FREE_TIER_CONFIRMED??""),approvedModels:(process.env.GROQ_FREE_TIER_APPROVED_MODELS??"").split(",").map(value=>value.trim()).filter(Boolean),commercialUseApproved:(process.env.DVS_LLM_COMMERCIAL_APPROVED_MODELS??"").split(",").map(value=>value.trim()).filter(value=>value.startsWith("groq/")),quotasConfigured:Boolean(process.env.GROQ_QUOTAS_JSON)},openrouter:{credentialConfigured:openrouter.configured,freeTierConfirmed:/^(true|1|yes)$/iu.test(process.env.OPENROUTER_FREE_TIER_CONFIRMED??""),approvedCommercialModels:(process.env.DVS_LLM_COMMERCIAL_APPROVED_MODELS??"").split(",").map(value=>value.trim()).filter(value=>value.startsWith("openrouter/"))}},apiKeysPrinted:false});return;
  }
  if (category === "audio" && action === "preset" && operand === "list") { print(app.audio.processingPresets().data); return; }
  if (category === "audio" && action === "preset" && operand === "set") {
    if (!values.project || !values.preset) throw new Error("Use audio preset set --project <id> --preset <original|natural|dynamic|documentary|cinematic|custom>");
    const result = app.audio.setProcessingPreset(values.project, values.preset);
    if (result.status !== "completed") throw new Error(result.blockingIssues.join("; "));
    print(result.data); return;
  }
  if (command === "tts preview") {
      const provider=z.enum(["gemini","chatterbox","piper","kokoro"]).parse(values["tts-provider"]??"gemini");
      if (provider === "chatterbox") {
      const languageId=z.enum(["pt","en","es","fr"]).parse(values.language??"pt");
      const text=values.text??({pt:"Esta é uma amostra local do Chatterbox Multilingual V3 em português brasileiro. Avalie a pronúncia, a clareza e o ritmo da voz.",
        en:"This is a local Chatterbox Multilingual V3 sample. Listen for pronunciation, clarity and pacing.",
        es:"Esta es una muestra local de Chatterbox Multilingual V3. Evalúe la pronunciación, la claridad y el ritmo de la voz.",
        fr:"Voici un échantillon local de Chatterbox Multilingual V3. Évaluez la prononciation, la clarté et le rythme de la voix."})[languageId];
      const profileId=values["voice-profile"]?safeId.parse(values["voice-profile"]):undefined;
      const profile=profileId?new AudioConfigurationStore().getVoice(profileId):undefined;
      if(profileId&&!profile)throw new Error(`Voice profile not found: ${profileId}`);
      if(profile&&profile.provider!=="any"&&profile.provider!=="chatterbox")throw new Error("Voice profile belongs to another TTS provider");
      const reference=profile?.source==="user-cloned"?profile.referenceAudioPath:undefined;
      if(profile?.source==="user-cloned"&&(!reference||!profile.referenceAudioSha256||hashFile(reference)!==profile.referenceAudioSha256||profile.speakerConsentConfirmed!==true))throw new Error("Voice profile reference or speaker authorization is invalid");
      const defaultPath=join(resolveRuntimePaths().chatterbox,"Samples","previews",`${languageId}-${profileId??"default"}-${Date.now()}.wav`);
      const output=resolve(values.output??defaultPath);mkdirSync(dirname(output),{recursive:true});
      const exaggeration=z.coerce.number().min(0).max(2).default(.5).parse(values.exaggeration);
      const cfgWeight=z.coerce.number().min(0).max(1).default(.5).parse(values["cfg-weight"]);
      await chatterboxWorker.synthesize({text,languageId,output,...(reference?{audioPromptPath:reference}:{}),exaggeration,cfgWeight});
      const inspected=probe(output),audio=inspected.streams.find(stream=>stream.codec_type==="audio"),duration=Number(inspected.format?.duration);
      if(!audio||!Number.isFinite(duration)||duration<.2)throw new Error("Chatterbox preview failed audio validation");
      const diagnostics=detectAudio(output);
      print({provider:"chatterbox",model:"multilingual-v3",sourceRevision:CHATTERBOX_SOURCE_REVISION,languageId,profileId:profileId??null,
        file:output,durationSeconds:duration,sampleRate:Number(audio.sample_rate),channels:audio.channels,codec:audio.codec_name,
        peakDb:diagnostics.peakDb,watermark:"PerTh retained"});
      chatterboxWorker.close();return;
    }
      if(provider==="piper"||provider==="kokoro"){
        const language=z.enum(["pt","en","es"]).parse(values.language??"pt");
        const defaultVoices={piper:{pt:"pt_BR-cadu-medium",en:"en_US-libritts_r-medium",es:"es_ES-sharvard-medium"},kokoro:{pt:"pf_dora",en:"af_heart",es:"ef_dora"}};
        const voice=values.voice??defaultVoices[provider][language];
        const text=values.text??({pt:"Esta é uma amostra local de voz em português brasileiro.",en:"This is a local voice sample in English.",es:"Esta es una muestra local de voz en español."})[language];
        const output=resolve(values.output??join(resolveRuntimePaths().chatterbox,"Samples","previews",`${provider}-${language}-${voice}-${Date.now()}.wav`));
        mkdirSync(dirname(output),{recursive:true});
        const start=Date.now();neuralSpeech(provider,voice,language).synthesize(text,1,output);
        const inspected=probe(output),audio=inspected.streams.find(stream=>stream.codec_type==="audio"),duration=Number(inspected.format?.duration);
        if(!audio||!Number.isFinite(duration)||duration<.2)throw new Error(`${provider} preview failed audio validation`);
        const diagnostics=detectAudio(output);print({provider,model:voice,language,file:output,durationSeconds:duration,generationSeconds:(Date.now()-start)/1000,
          sampleRate:Number(audio.sample_rate),channels:audio.channels,codec:audio.codec_name,peakDb:diagnostics.peakDb});return;
      }
    const language = values.language === "en" ? "en-US" : values.language === "pt" || !values.language ? "pt-BR" : undefined;
    if (!language) throw new Error("TTS preview --language must be pt or en");
    const model = values.model ?? process.env.GOOGLE_TTS_MODEL ?? "gemini-3.8-flash-tts";
    const voice = values.voice ?? process.env.GOOGLE_TTS_VOICE ?? "Kore";
    const preset = values.preset ?? process.env.GOOGLE_TTS_NARRATION_PRESET ?? "historical-documentary";
    if (!Object.hasOwn(geminiVoicePresets, preset)) throw new Error("Unknown Gemini TTS preset");
    const text = values.text ?? (language === "pt-BR"
      ? "Durante séculos, este lugar guardou uma história que quase desapareceu. Hoje, novas evidências ajudam a reconstruir o que realmente aconteceu."
      : "For centuries, this place held a story that nearly disappeared. Today, new evidence helps us reconstruct what really happened.");
    const output = resolve(values.output ?? join(workspace, ".studio", "tts-preview", `${language}-${voice}-${preset}.wav`));
    print(await generateGeminiVoicePreview({ text, model, voice, language,
      style: geminiVoicePresets[preset as keyof typeof geminiVoicePresets], output }));
    return;
  }
  if (command === "tts regenerate-block") {
    const config = getConfig(values.project!);
    const blockId = safeId.parse(operand);
    config.providers.googleTts.blockGenerations[blockId] = (config.providers.googleTts.blockGenerations[blockId] ?? 0) + 1;
    writeJson(configPath(config.id), config);
    const store = new Store(join(workspace, ".studio", config.id), "phase2");
    const journal = new Journal(join(projectState(config.id), "journal.sqlite"));
    try {
      const format = values.format ?? "youtube";
      if (!Object.hasOwn(formats, format)) throw new Error("Unknown format");
      const result = (await app.production.runStage(config, format as Format, "narration", {store, journal, retry: true})).data!.result;
      print({ blockId, generation: config.providers.googleTts.blockGenerations[blockId], result });
      return;
    } finally { journal.close(); store.close(); }
  }
  const id = safeId.parse(values.project);
  if (command === "stock search" || command === "stock approve") {
    print(await stockCommand(command === "stock search" ? "search" : "approve", id, operand, values));
    return;
  }
  if (command === "providers use-pexels") {
    const checked = await checkPexels(true);
    if (!checked.available) throw new Error(checked.requirement);
    const store = new Store(join(workspace, ".studio", id), "phase2");
    try {
      const project = getConfig(id);
      project.providers.stock = "pexels";
      writeJson(configPath(id), project);
      print({ project: id, provider: "pexels" });
      return;
    } finally { store.close(); }
  }
  if (command === "providers use-comfyui") {
    const store = new Store(join(workspace, ".studio", id), "phase2");
    try {
      const project = getConfig(id);
      const current = project.providers.comfyui;
      const result = await checkComfyUI(values.url ?? current?.endpoint, values.checkpoint?.trim() || current?.checkpoint);
      if (!result.available || !result.model) throw new Error(result.requirement);
      const settings = comfySettings.parse({ endpoint: result.endpoint, checkpoint: result.model });
      project.providers.image = "comfyui";
      project.providers.comfyui = settings;
      writeJson(configPath(id), project);
      print({ project: id, provider: "comfyui", ...settings });
      return;
    } finally { store.close(); }
  }
  if (command === "providers use-searxng") {
    const checked = await checkSearxng(values.url ?? getConfig(id).providers.searchUrl);
    if (!checked.available || !checked.endpoint) throw new Error(checked.requirement);
    const store = new Store(join(workspace, ".studio", id), "phase2");
    try {
      const project = getConfig(id);
      project.providers.search = "searxng";
      project.providers.searchUrl = checked.endpoint;
      writeJson(configPath(id), project);
      print({ project: id, provider: "searxng", endpoint: checked.endpoint, probeResults: checked.results });
      return;
    } finally { store.close(); }
  }
  if (command === "providers use-ollama") {
    const configured = getConfig(id).providers;
    const requested = values.model?.trim() || (configured.llm === "ollama" ? configured.model : undefined);
    const checked = await checkOllama(requested);
    if (!checked.available || !checked.model) throw new Error(checked.requirement);
    const store = new Store(join(workspace, ".studio", id), "phase2");
    try {
      const project = getConfig(id);
      project.providers.llm = "ollama";
      project.providers.model = checked.model;
      writeJson(configPath(id), project);
      print({ project: id, provider: "ollama", model: checked.model });
      return;
    } finally { store.close(); }
  }
  const config = getConfig(id);
  if (category === "stage" || command === "pipeline run" || command === "pipeline resume") {
    configureProjectTemplate(config, values, true);
    if (config.scriptTemplate.templateId) writeJson(configPath(id), config);
  }
  const directory = projectState(id);
  const journal = new Journal(join(directory, "journal.sqlite"));
  try {
    if (command === "project status") { print({ project: config, ...journal.snapshot(values.run) }); return; }
    if (command === "pipeline cancel") {
      const requested = app.production.control(id, "cancel", values.run).data?.changed ?? false;
      print({ requested });
      if (!requested) process.exitCode = 1;
      return;
    }
    if (command === "pipeline pause") {
      const requested = app.production.control(id, "pause", values.run).data?.changed ?? false;
      print({requested});
      if (!requested) process.exitCode = 1;
      return;
    }
    const prior = command === "pipeline resume" ? journal.snapshot(values.run).runs.find((run) => !values.run || run.id === values.run) : undefined;
    if (command === "pipeline resume" && !prior) throw new Error("No matching pipeline execution to resume");
    if (command === "pipeline resume" && prior?.state === "Paused") journal.resume(String(prior.id));
    const requestedFormat = values.format ?? prior?.format ?? "youtube";
    if (typeof requestedFormat !== "string" || !Object.hasOwn(formats, requestedFormat)) throw new Error("Unknown format");
    const format = requestedFormat as Format;
    const target = command === "project approve" ? (values.kind === "publish" ? "export" : "approval")
      : command === "project export" ? "export"
      : command === "render preview" ? "preview" : command === "render final" ? "final"
      : category === "stage" ? operand
      : values.through ?? prior?.target ?? (category === "scene" ? "timeline" : "export");
    if (typeof target !== "string" || !Object.hasOwn(registry, target)) throw new Error("Specify a valid stage");
    if (command === "project approve" && (!["render", "publish"].includes(values.kind ?? "") ||
      !values.reviewer?.trim() || !values.fingerprint?.match(/^[a-f0-9]{64}$/))) {
      throw new Error("Approval requires --kind render|publish, --reviewer, and the current --fingerprint");
    }
    const store = new Store(join(workspace, ".studio", id), "phase2");
    const cancel = new AbortController();
    const interrupt = () => cancel.abort(new Error("Pipeline interrupted"));
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", interrupt);
    try {
      const current = context(config, store, format, journal);
      if (command === "scene regenerate") {
        const scene = safeId.parse(operand);
        const file = join(current.output, "storyboard.json");
        if (!existsSync(file) || !z.array(z.object({ id: safeId })).parse(readJson(file)).some(({ id }) => id === scene)) {
          throw new Error("Generate a storyboard and select an existing scene ID");
        }
        const state = config.scenes[scene] ?? { generation: 0 };
        config.scenes[scene] = { ...state, generation: state.generation + 1 };
        writeJson(configPath(id), config);
      }
      const result = (await app.production.runStage(config, format, target as Stage, {
        store, journal, retry: command === "stage retry", signal: cancel.signal,
      })).data!.result as ExecutionResult<Stage, {value: unknown; files?: string[]}>;
      const assetFile = join(current.output, "assets.json");
      const assetStats = existsSync(assetFile)
        ? z.object({generatedImages: z.number().default(0), reusedAssets: z.number().default(0),
          assets: z.array(z.object({kind: z.string()})).default([])}).passthrough().parse(readJson(assetFile))
        : undefined;
      const narrationFile = join(current.output, "narration.json");
      const narrationDurationSeconds = existsSync(narrationFile)
        ? z.object({seconds: z.number()}).parse(readJson(narrationFile)).seconds : undefined;
      if (target !== "export") writeProductionReport({config, format, store, journal, formatOutput: current.formatOutput, runId: result.id,
        state: result.state, narrationDurationSeconds,
        assetStats: assetStats ? {generatedImages: assetStats.generatedImages, reusedAssets: assetStats.reusedAssets,
          totalVisualAssets: assetStats.assets.filter(({kind}) => kind === "image" || kind === "footage").length} : undefined});
      const manifestFile = join(current.output, "manifest.json");
      const completed = journal.snapshot(result.id).stages;
      if (completed.some(({ stage, state }) => stage === "timeline" && (state === "Completed" || state === "Skipped"))) {
        writeJson(join(publicDir, "generated", "active.json"), readJson(manifestFile) as Manifest);
      }
      if (command === "project approve") {
        const detail = z.object({ action: z.enum(["render", "publish"]), fingerprint: z.string() }).safeParse(
          "details" in result ? result.details : undefined,
        );
        if (result.state !== "AwaitingApproval" || !detail.success || detail.data.action !== values.kind ||
          detail.data.fingerprint !== values.fingerprint) {
          print(result);
          throw new Error("The supplied fingerprint does not match the current approval request");
        }
        const { action: kind, fingerprint: digest } = detail.data;
        store.approve(kind, format, digest, values.reviewer!.trim());
        print({ approved: kind, format, fingerprint: digest });
        return;
      }
      if (result.state === "Completed") {
        const artifact = result.artifact;
        print({ id: result.id, state: result.state, stage: target, files: artifact.files,
          ...(target === "quality" ? { quality: artifact.value } : {}),
          ...(target === "export" ? { package: artifact.value } : {}),
        });
      } else print(result);
      if (result.state === "Failed" || (target === "quality" && result.state === "Completed" &&
        !z.object({ passed: z.literal(true) }).safeParse(result.artifact.value).success)) process.exitCode = 1;
      if (result.state === "Cancelled") process.exitCode = 130;
    } finally {
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", interrupt);
      store.close();
    }
  } finally { journal.close(); }
}
