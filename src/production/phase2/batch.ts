import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { readJson, workspace } from "../io.ts";
import { outputTargetSchema, type OutputTarget } from "./planning.ts";
import { safeId, configSchema, type Config } from "./config.ts";
import { resolveTemplate } from "./script-templates.ts";
import { audioProcessingPresetNames, resolveNarrationProcessingPreset } from "./narration-post-processor.ts";
import { resolveVideoTemplate } from "./video-templates.ts";
import { ProductionProfileStore, applyProductionProfile } from "./production-profiles.ts";
import type { RenderProgressTelemetry } from "./render-telemetry.ts";
import { resolve } from "node:path";
import type { LocalProduction } from "./media-direction.ts";

export function resolveBatchMediaPaths(p:LocalProduction,base:string):LocalProduction {
  const clips=p.clips.map(c=>({...c,path:resolve(base,c.path)}));
  if(p.mode==="presenter")return {...p,clips,presenter:resolve(base,p.presenter),...(p.presentedContent?{presentedContent:resolve(base,p.presentedContent)}:{}),
    ...(p.externalAudio?{externalAudio:resolve(base,p.externalAudio)}:{}),...(p.script?{script:resolve(base,p.script)}:{}),
    ...(p.subtitles?{subtitles:resolve(base,p.subtitles)}:{})};
  if(p.mode==="mixed-continuous")return {...p,clips,narration:resolve(base,p.narration),...(p.subtitles?{subtitles:resolve(base,p.subtitles)}:{})};
  if(p.mode==="mixed-segmented")return {...p,clips,narrations:p.narrations.map(path=>resolve(base,path)),...(p.subtitles?{subtitles:resolve(base,p.subtitles)}:{})};
  return {...p,clips:p.clips.map(c=>({...c,path:resolve(base,c.path)}))};
}

export const batchStates = ["Pending", "Ready", "Running", "WaitingForConfiguration", "WaitingForAuthorization",
  "WaitingForQuota", "WaitingForProvider", "AwaitingApproval", "Completed", "Failed", "Paused", "Cancelled"] as const;
export type BatchState = typeof batchStates[number];
export type BatchResourceLimits={tts:number;ffmpeg:number;remotion:number};
const outputList = z.union([z.array(outputTargetSchema), z.string().transform((value) => value.split(",").map((part) => part.trim())).pipe(z.array(outputTargetSchema))]);
const configPatch = configSchema.partial().extend({
  audio: configSchema.shape.audio.unwrap().partial().optional(),
  audioProduction: z.strictObject({transcriptionLanguage:z.enum(["auto","pt","en","es"]).optional(),
    transcriptionProfile:z.enum(["fast","balanced","high-accuracy","custom"]).optional(),transcriptionBeamSize:z.number().int().min(1).max(12).optional(),
    normalize:z.boolean().optional(),noiseReduction:z.boolean().optional(),trimSilence:z.boolean().optional(),
    fadeInSeconds:z.number().min(0).max(8).optional(),fadeOutSeconds:z.number().min(0).max(8).optional(),
    backgroundMusicEnabled:z.boolean().optional(),soundEffectsEnabled:z.boolean().optional(),duckMusic:z.boolean().optional(),
    visualMinSeconds:z.number().min(2).max(30).optional(),visualTargetSeconds:z.number().min(3).max(45).optional(),
    visualMaxSeconds:z.number().min(4).max(60).optional()}).optional(),
  captions: configSchema.shape.captions.unwrap().partial().optional(),
  narrationProcessing: configSchema.shape.narrationProcessing.unwrap().partial().optional(),
  visualBible: configSchema.shape.visualBible.unwrap().partial().optional(),
  thumbnail: configSchema.shape.thumbnail.unwrap().partial().optional(),
  quality: configSchema.shape.quality.unwrap().partial().optional(),
  videoTemplate: configSchema.shape.videoTemplate.unwrap().partial().optional(),
});
const providerOverrideSchema=z.strictObject({llm:z.enum(["editorial","ollama","openai","gemini"]).optional(),
  search:z.enum(["catalog","searxng","brave"]).optional(),searchUrl:z.url().optional(),
  tts:z.enum(["espeak","windows-sapi","piper","kokoro","chatterbox","elevenlabs","gemini"]).optional(),image:z.enum(["illustration","comfyui"]).optional(),
  comfyui:z.record(z.string(),z.unknown()).optional(),stock:z.enum(["local-catalog","pexels","pixabay"]).optional(),
  transcription:z.enum(["aligned","faster-whisper"]).optional(),voice:z.string().trim().min(1).optional(),model:z.string().optional(),
  googleTts:z.object({model:z.string().optional(),voice:z.string().optional(),language:z.enum(["pt","pt-BR","en","en-US"]).optional(),
    narrationPreset:z.string().optional(),blockDurationSeconds:z.number().int().optional(),strategy:z.enum(["scene","block","full-script"]).optional(),
    accent:z.string().optional(),tone:z.string().optional(),speakingPace:z.string().optional(),emotionalIntensity:z.string().optional(),
    instructions:z.string().optional(),blockGenerations:z.record(z.string(),z.number().int()).optional()}).partial().optional(),
  googleTaskModels:z.record(z.string(),z.string()).optional(),googleTaskThinking:z.record(z.string(),z.string()).optional(),
  llmFallbacks:z.array(z.record(z.string(),z.unknown())).optional(),temperature:z.number().optional(),maxOutputTokens:z.number().int().optional(),
  contextLimitTokens:z.number().int().optional(),taskBatchSize:z.number().int().optional()}).partial();
const visualPacingSchema=z.strictObject({transcriptionLanguage:z.enum(["auto","pt","en","es"]).optional(),normalize:z.boolean().optional(),
  noiseReduction:z.boolean().optional(),trimSilence:z.boolean().optional(),fadeInSeconds:z.number().optional(),fadeOutSeconds:z.number().optional(),
  backgroundMusicEnabled:z.boolean().optional(),soundEffectsEnabled:z.boolean().optional(),duckMusic:z.boolean().optional(),
  visualMinSeconds:z.number().optional(),visualTargetSeconds:z.number().optional(),visualMaxSeconds:z.number().optional()}).partial();
export const batchItemSchema = z.strictObject({
  id: safeId.optional(), projectId: safeId.optional(), project: safeId.optional(), topic: z.string().trim().min(3).max(110).optional(),
  script: z.string().trim().min(1).optional(), scriptPath: z.string().trim().min(1).optional(),
  audio: z.string().trim().min(1).optional(), audioPath: z.string().trim().min(1).optional(),
  visualPrompts:z.string().trim().min(1).optional(),visualPromptPolicy:z.enum(["Automatic","ReviewBeforeGeneration","Manual","Hybrid"]).optional(),
  visualPromptParsing:z.enum(["lines","paragraphs","numbered-blocks"]).optional(),
  template: safeId.optional(), templateVersion: z.number().int().positive().optional(), language: z.enum(["pt", "en", "es"]).optional(),
  productionProfileId: safeId.optional(), productionProfileVersion: z.number().int().positive().optional(),
  videoTemplate: safeId.optional(), videoTemplateVersion: z.number().int().positive().optional(),
  duration: z.number().int().min(20).max(900).optional(), outputs: outputList.optional(), instructions: z.string().max(8000).optional(),
  providers: providerOverrideSchema.optional(), llmProvider: z.enum(["editorial","ollama","openai","gemini"]).optional(),
  ttsProvider: z.enum(["espeak","windows-sapi","piper","kokoro","chatterbox","elevenlabs","gemini"]).optional(),ttsModel:z.string().optional(),
  voice:z.string().optional(),narrationPreset:z.string().optional(),visualProvider:z.enum(["illustration","comfyui"]).optional(),
  audioProcessingPreset:z.enum(audioProcessingPresetNames).optional(),
  visualPacing:visualPacingSchema.optional(),fps:z.union([z.literal(30),z.literal(60)]).optional(),
  visualStyle: z.string().trim().min(1).max(300).optional(), approvalPolicy:z.enum(["inherited","review-each","batch-review"]).optional(),
  approvalStages:z.array(z.enum(["script","voice","storyboard","preview"])).optional(),
  priority: z.number().int().min(-1000).max(1000).default(0),
  config: configPatch.optional(), format: z.enum(["youtube", "shorts"]).optional(),resolution:z.enum(["youtube","shorts"]).optional(),
}).transform((item) => ({...item, format:item.resolution??item.format,projectId: item.projectId ?? item.project, script: item.script ?? item.scriptPath,
  audio: item.audio ?? item.audioPath}));
export type BatchItem = z.output<typeof batchItemSchema>;
export const batchDefaultsSchema = z.strictObject({
  template: safeId.optional(), templateVersion: z.number().int().positive().optional(), language: z.enum(["pt", "en", "es"]).optional(),
  productionProfileId: safeId.optional(), productionProfileVersion: z.number().int().positive().optional(),
  videoTemplate: safeId.optional(), videoTemplateVersion: z.number().int().positive().optional(),
  duration: z.number().int().min(20).max(900).optional(), outputs: outputList.default(["production-package"]),
  providers: providerOverrideSchema.optional(), visualStyle: z.string().trim().min(1).max(300).optional(),
  audioProcessingPreset:z.enum(audioProcessingPresetNames).optional(), config:configPatch.optional(),
  llmProvider: z.enum(["editorial", "ollama", "openai", "gemini"]).optional(), ttsProvider: z.enum(["espeak", "windows-sapi", "piper", "kokoro", "chatterbox", "elevenlabs", "gemini"]).optional(),
  ttsModel: z.string().trim().min(1).max(120).optional(), voice: z.string().trim().min(1).max(80).optional(),
  narrationPreset: z.enum(["historical-documentary", "military-documentary", "mystery", "horror", "technology", "science", "curiosities", "storytelling", "news"]).optional(),
  visualProvider: z.enum(["illustration", "comfyui"]).optional(), visualPacing: configPatch.shape.audioProduction.optional(),
  resolution: z.enum(["youtube", "shorts"]).optional(), fps: z.union([z.literal(30), z.literal(60)]).optional(),
  format: z.enum(["youtube", "shorts"]).default("youtube"), approvalPolicy: z.enum(["inherited", "review-each", "batch-review"]).default("inherited"),
  maxConcurrentProjects: z.number().int().min(1).max(8).default(1), policy: z.enum(["sequential", "resource-aware", "priority"]).default("sequential"),
  approvalStages:z.array(z.enum(["script","voice","storyboard","preview"])).default([]),
  maxDailyJobs: z.number().int().positive().optional(), maxBatchBudgetMicros: z.number().int().nonnegative().optional(),
  maxApiRequests: z.number().int().nonnegative().optional(), quotaSafetyReserve: z.number().min(0).max(.8).default(.2),
}).strict();
export type BatchDefaults = z.output<typeof batchDefaultsSchema>;
export type BatchJob = {id: string; batchId: string; projectId: string; topic: string; outputs: OutputTarget[]; format: "youtube" | "shorts";
  priority: number; approvalPolicy:"inherited"|"review-each"|"batch-review"; approvalStages:("script"|"voice"|"storyboard"|"preview")[];
  completedOutputs:OutputTarget[]; state: BatchState; config: Config; input: {script?: string; audio?: string;visualPrompts?:string}; error?: string; createdAt: string; updatedAt: string;
  startedAt?: string; endedAt?: string; processingMs:number; attempts: number; fingerprint: string;
  nextAvailableAt?: string;
  progress?: {stage: string; state: string; progress?: number; message?: string; telemetry?:RenderProgressTelemetry;updatedAt: string}};

function csvRows(text: string) {
  const rows: string[][] = []; let row: string[] = []; let field = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) { const char = text[i]!;
    if (quoted && char === '"' && text[i + 1] === '"') { field += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(field); field = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) { if (char === "\r" && text[i + 1] === "\n") i++; row.push(field); if (row.some((cell) => cell.trim())) rows.push(row); row = []; field = ""; }
    else field += char;
  }
  row.push(field); if (row.some((cell) => cell.trim())) rows.push(row);
  if (!rows.length) return [];
  const headers = rows.shift()!.map((header) => header.trim());
  return rows.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() ?? ""])));
}

export function parseBatchInput(text: string, filename = "ideas.txt"): {items: unknown[]; defaults?: unknown} {
  const ext = filename.split(".").at(-1)?.toLocaleLowerCase();
  if (ext === "json") { const value = JSON.parse(text) as unknown; if (Array.isArray(value)) return {items: value};
    const document = z.object({items: z.array(z.unknown()), defaults: z.unknown().optional()}).parse(value); return document; }
  if (ext === "csv") return {items: csvRows(text)};
  if (ext === "txt") return {items: text.split(/\r?\n/u).map((topic) => topic.trim()).filter(Boolean).map((topic) => ({topic}))};
  throw new Error("Batch input must be .txt, .csv or .json");
}

function merge<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return base;
  const result = {...(base as Record<string, unknown>)};
  for (const [key, value] of Object.entries(patch)) {
    const current = result[key];
    result[key] = value && typeof value === "object" && !Array.isArray(value) && current && typeof current === "object" && !Array.isArray(current)
      ? merge(current, value) : value;
  }
  return result as T;
}

export function resolveBatchConfig(base: Config, item: BatchItem, defaults: BatchDefaults): Config {
  let profileBase = base;
  const selectedProfileId = item.productionProfileId ?? defaults.productionProfileId;
  const selectedProfileVersion = item.productionProfileId ? item.productionProfileVersion : defaults.productionProfileVersion;
  if (selectedProfileId) {
    const store = new ProductionProfileStore();
    try {
      const profile = store.get(selectedProfileId, selectedProfileVersion);
      if (!profile) throw new Error(`Production Profile not found: ${selectedProfileId}${selectedProfileVersion ? ` v${selectedProfileVersion}` : ""}`);
      profileBase = applyProductionProfile(base, profile) as Config;
    } finally { store.close(); }
  }
  const googleTts = {...defaults.providers?.googleTts, ...(defaults.ttsModel ? {model: defaults.ttsModel} : {}),
    ...(defaults.narrationPreset ? {narrationPreset: defaults.narrationPreset} : {})};
  const providerDefaults = {...defaults.providers,
    ...(defaults.llmProvider ? {llm: defaults.llmProvider} : {}), ...(defaults.ttsProvider ? {tts: defaults.ttsProvider} : {}),
    ...(Object.keys(googleTts).length ? {googleTts} : {}), ...(defaults.voice ? {voice: defaults.voice} : {}),
    ...(defaults.visualProvider ? {image: defaults.visualProvider} : {})};
  Object.assign(providerDefaults,{...(item.llmProvider?{llm:item.llmProvider}:{}),...(item.ttsProvider?{tts:item.ttsProvider}:{}),
    ...(item.ttsModel?{googleTts:{...googleTts,model:item.ttsModel}}:{}),...(item.narrationPreset?{googleTts:{...googleTts,narrationPreset:item.narrationPreset}}:{}),
    ...(item.voice?{voice:item.voice}:{}),...(item.visualProvider?{image:item.visualProvider}:{})});
  const patch = merge(merge({} as Record<string, unknown>, Object.keys(providerDefaults).length ? {providers: providerDefaults} : {}), {
    ...(item.language ? {language: item.language} : defaults.language ? {language: defaults.language} : {}),
    ...(item.duration ? {duration: item.duration} : defaults.duration ? {duration: defaults.duration} : {}),
    ...(defaults.config ?? {}),
    ...(item.providers ? {providers: item.providers} : {}), ...(item.config ?? {}),
    ...((item.visualStyle??defaults.visualStyle) ? {thumbnail: {visualStyle: item.visualStyle??defaults.visualStyle},
      visualBible:{...(base.visualBible??{colorPalette:["deep charcoal","muted gold"],lightingStyle:"cinematic directional lighting",
        cameraStyle:"documentary camera language",historicalPeriod:"",environments:[],recurringCharacters:[],
        consistencyRequirements:["Keep a consistent art direction throughout the project."],negativePromptRules:["No readable text or watermark."]}),
        artDirection:item.visualStyle??defaults.visualStyle}} : {}),
    ...(defaults.visualPacing ? {audioProduction: defaults.visualPacing} : {}), ...(item.visualPacing ? {audioProduction: item.visualPacing} : {}),
    ...(item.fps ?? defaults.fps ? {fps:item.fps ?? defaults.fps}:{}),
    ...(item.template || defaults.template ? {scriptTemplate: {...(item.template ? {templateId: item.template} : {templateId: defaults.template}),
      ...((item.templateVersion ?? defaults.templateVersion) ? {version: item.templateVersion ?? defaults.templateVersion} : {}),
      ...(item.instructions ? {instructions: item.instructions} : {})}} : item.instructions ? {scriptTemplate: {instructions: item.instructions}} : {}),
    ...((item.videoTemplate ?? defaults.videoTemplate) ? {videoTemplate: {templateId: item.videoTemplate ?? defaults.videoTemplate,
      version: item.videoTemplate ? item.videoTemplateVersion : defaults.videoTemplateVersion, overrides: {}}} : {}),
  });
  const result = configSchema.parse(merge(profileBase, patch));
  const audioPreset = item.audioProcessingPreset ?? defaults.audioProcessingPreset;
  if (audioPreset) {
    const processingOverrides = (item.config?.narrationProcessing ?? defaults.config?.narrationProcessing ?? {}) as Partial<typeof result.narrationProcessing>;
    result.narrationProcessing = {...resolveNarrationProcessingPreset(audioPreset), ...processingOverrides, preset: audioPreset};
  }
  if (!item.template && !item.templateVersion && defaults.template && result.scriptTemplate.templateId) {
    result.scriptTemplate.templateId = defaults.template;
  }
  const templateId = item.template ?? defaults.template;
  const templateVersion = item.templateVersion ?? defaults.templateVersion;
  if (templateId) result.scriptTemplate.version = resolveTemplate(templateId, templateVersion).version;
  const selectedVideoTemplateId = item.videoTemplate ?? defaults.videoTemplate;
  if (selectedVideoTemplateId) {
    const selected = resolveVideoTemplate(selectedVideoTemplateId,item.videoTemplate ? item.videoTemplateVersion : defaults.videoTemplateVersion);
    result.videoTemplate = {templateId:selected.id,version:selected.version,overrides:result.videoTemplate.overrides};
    result.fps = selected.frameRate;
    result.audioProduction = {...result.audioProduction,visualMinSeconds:selected.visualPacing.minimumSeconds,
      visualTargetSeconds:selected.visualPacing.averageSeconds,visualMaxSeconds:selected.visualPacing.maximumSeconds};
  }
  if (item.script) result.inputs.script = item.script;
  if (item.audio) result.inputs.narrationAudio = item.audio;
  if(item.visualPrompts)result.inputs.visualPrompts=item.visualPrompts;
  if(item.visualPromptPolicy)result.visualPromptPolicy=item.visualPromptPolicy;
  if(item.visualPromptParsing)result.visualPromptParsing=item.visualPromptParsing;
  return result;
}

export class BatchStore {
  private readonly db: DatabaseSync;
  constructor(file = `${workspace}/.studio/batches.sqlite`) {
    mkdirSync(dirname(file), {recursive: true}); this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS batches (id TEXT PRIMARY KEY, state TEXT NOT NULL, defaults TEXT NOT NULL, policy TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS batch_jobs (id TEXT PRIMARY KEY, batch_id TEXT NOT NULL, project_id TEXT NOT NULL, topic TEXT NOT NULL,
      outputs TEXT NOT NULL, format TEXT NOT NULL, priority INTEGER NOT NULL, state TEXT NOT NULL, config TEXT NOT NULL, input TEXT NOT NULL,
      approval_policy TEXT NOT NULL DEFAULT 'inherited',approval_stages TEXT NOT NULL DEFAULT '[]',completed_outputs TEXT NOT NULL DEFAULT '[]',
      manager_pid INTEGER,worker_pid INTEGER,run_started_at TEXT,processing_ms INTEGER NOT NULL DEFAULT 0,fingerprint TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, started_at TEXT, ended_at TEXT,
      attempts INTEGER NOT NULL DEFAULT 0, error TEXT, stage_progress TEXT, FOREIGN KEY(batch_id) REFERENCES batches(id));
      CREATE INDEX IF NOT EXISTS batch_jobs_schedule ON batch_jobs(batch_id,state,priority DESC,created_at);
      CREATE TABLE IF NOT EXISTS batch_resource_leases(resource TEXT PRIMARY KEY,batch_id TEXT NOT NULL,job_id TEXT NOT NULL,manager_pid INTEGER NOT NULL,acquired_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS batch_events (id INTEGER PRIMARY KEY, batch_id TEXT NOT NULL, job_id TEXT, time TEXT NOT NULL,
      event TEXT NOT NULL, details TEXT);`);
    const columns=this.db.prepare("PRAGMA table_info(batch_jobs)").all().map((row)=>String((row as {name:string}).name));
    const batchColumns=this.db.prepare("PRAGMA table_info(batches)").all().map(row=>String((row as {name:string}).name));
    if(!batchColumns.includes("auto_start")){
      this.db.exec("ALTER TABLE batches ADD COLUMN auto_start INTEGER NOT NULL DEFAULT 0");
      this.db.exec("UPDATE batches SET auto_start=1 WHERE paused=0 AND id IN (SELECT batch_id FROM batch_jobs WHERE state='Running' OR (state='Ready' AND attempts>0))");
    }
    if(!columns.includes("stage_progress"))this.db.exec("ALTER TABLE batch_jobs ADD COLUMN stage_progress TEXT");
    if(!columns.includes("approval_policy"))this.db.exec("ALTER TABLE batch_jobs ADD COLUMN approval_policy TEXT NOT NULL DEFAULT 'inherited'");
    if(!columns.includes("approval_stages"))this.db.exec("ALTER TABLE batch_jobs ADD COLUMN approval_stages TEXT NOT NULL DEFAULT '[]'");
    if(!columns.includes("completed_outputs"))this.db.exec("ALTER TABLE batch_jobs ADD COLUMN completed_outputs TEXT NOT NULL DEFAULT '[]'");
    if(!columns.includes("manager_pid"))this.db.exec("ALTER TABLE batch_jobs ADD COLUMN manager_pid INTEGER");
    if(!columns.includes("worker_pid"))this.db.exec("ALTER TABLE batch_jobs ADD COLUMN worker_pid INTEGER");
    if(!columns.includes("run_started_at"))this.db.exec("ALTER TABLE batch_jobs ADD COLUMN run_started_at TEXT");
    if(!columns.includes("processing_ms"))this.db.exec("ALTER TABLE batch_jobs ADD COLUMN processing_ms INTEGER NOT NULL DEFAULT 0");
    if(!columns.includes("next_available_at"))this.db.exec("ALTER TABLE batch_jobs ADD COLUMN next_available_at TEXT");
    const legacyQuotaWaits=this.db.prepare("SELECT id,error FROM batch_jobs WHERE state='WaitingForQuota' AND next_available_at IS NULL AND error IS NOT NULL")
      .all() as {id:string;error:string}[];
    for(const row of legacyQuotaWaits){const match=row.error.match(/waiting until\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/iu);
      if(match)this.db.prepare("UPDATE batch_jobs SET next_available_at=? WHERE id=? AND state='WaitingForQuota'").run(match[1],row.id);}
    const running=this.db.prepare("SELECT id,batch_id,manager_pid,worker_pid FROM batch_jobs WHERE state='Running'").all() as
      {id:string;batch_id:string;manager_pid:number|null;worker_pid:number|null}[];
    for(const job of running){let managerAlive=false;if(job.manager_pid){try{process.kill(job.manager_pid,0);managerAlive=true;}catch{/* previous batch process is gone */}}
      if(managerAlive)continue;if(job.worker_pid){try{process.kill(job.worker_pid,"SIGTERM");}catch{/* child already stopped */}}
      this.db.prepare(`UPDATE batch_jobs SET state='Ready',manager_pid=NULL,worker_pid=NULL,
        processing_ms=processing_ms+COALESCE(CAST((julianday('now')-julianday(run_started_at))*86400000 AS INTEGER),0),run_started_at=NULL,updated_at=? WHERE id=?`)
        .run(new Date().toISOString(),job.id);
      this.db.prepare("INSERT INTO batch_events(batch_id,job_id,time,event,details) VALUES(?,?,?,?,?)").run(job.batch_id,job.id,new Date().toISOString(),"Recovered",JSON.stringify({previousState:"Running"}));}
    const leases=this.db.prepare("SELECT DISTINCT manager_pid FROM batch_resource_leases").all() as {manager_pid:number}[];
    for(const lease of leases){let alive=true;try{process.kill(lease.manager_pid,0);}catch{alive=false;}if(!alive)this.db.prepare("DELETE FROM batch_resource_leases WHERE manager_pid=?").run(lease.manager_pid);}
    this.db.exec("UPDATE batches SET state='Ready',updated_at=datetime('now') WHERE state='Running' AND NOT EXISTS (SELECT 1 FROM batch_jobs WHERE batch_id=batches.id AND state='Running')");
  }
  close() { this.db.close(); }
  create(id: string, defaults: BatchDefaults, jobs: Omit<BatchJob,"state"|"createdAt"|"updatedAt"|"attempts"|"completedOutputs"|"processingMs">[], autoStart=false) {
    const now = new Date().toISOString(); this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO batches(id,state,defaults,policy,created_at,updated_at,auto_start) VALUES(?,?,?,?,?,?,?)")
        .run(id,"Ready",JSON.stringify(defaults),defaults.policy,now,now,Number(autoStart));
      const insert = this.db.prepare(`INSERT INTO batch_jobs(id,batch_id,project_id,topic,outputs,format,priority,state,config,input,approval_policy,approval_stages,completed_outputs,fingerprint,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const job of jobs) insert.run(job.id,id,job.projectId,job.topic,JSON.stringify(job.outputs),job.format,job.priority,"Ready",
        JSON.stringify(job.config),JSON.stringify(job.input),job.approvalPolicy,JSON.stringify(job.approvalStages),"[]",job.fingerprint,now,now);
      this.event(id,null,"Created",{jobs:jobs.length}); this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  enableRecovery(id:string){this.db.prepare("UPDATE batches SET auto_start=1 WHERE id=?").run(id);}
  recordRunnerFailure(id:string,message:string){
    const rows=this.db.prepare("SELECT id FROM batch_jobs WHERE batch_id=? AND (state IN ('Ready','Pending') OR (state='Running' AND manager_pid=?))").all(id,process.pid) as {id:string}[];
    for(const row of rows)this.setJob(id,row.id,"Failed",{message});
    this.updateBatch(id);
  }
  private event(batch: string, job: string|null, event: string, detail?: unknown) {
    this.db.prepare("INSERT INTO batch_events(batch_id,job_id,time,event,details) VALUES(?,?,?,?,?)")
      .run(batch,job,new Date().toISOString(),event,detail === undefined ? null : JSON.stringify(detail));
  }
  private acquire(resources:string[],batch:string,job:string){if(!resources.length)return true;this.db.exec("BEGIN IMMEDIATE");
    try{const legacy=this.db.prepare("SELECT 1 FROM batch_resource_leases WHERE resource=? LIMIT 1");
      for(const resource of resources){const base=resource.startsWith("ffmpeg-processing:")?"ffmpeg-processing":resource.startsWith("remotion-render:")?"remotion-render":undefined;
        if(base&&legacy.get(base)){this.db.exec("ROLLBACK");return false;}}
      const insert=this.db.prepare("INSERT OR IGNORE INTO batch_resource_leases(resource,batch_id,job_id,manager_pid,acquired_at) VALUES(?,?,?,?,?)");
      let acquired=true;for(const resource of resources){const result=insert.run(resource,batch,job,process.pid,new Date().toISOString());if(result.changes===0){acquired=false;break;}}
      if(acquired)this.db.exec("COMMIT");else this.db.exec("ROLLBACK");return acquired;
    }catch(error){this.db.exec("ROLLBACK");throw error;}}
  private release(batch:string,job:string){this.db.prepare("DELETE FROM batch_resource_leases WHERE batch_id=? AND job_id=?").run(batch,job);}
  get(id: string) { const batch = this.db.prepare("SELECT * FROM batches WHERE id=?").get(id) as Record<string,unknown>|undefined;
    if (!batch) throw new Error("Batch not found: "+id);
    return {id, state: batch.state as string, autoStart:Boolean(batch.auto_start),paused:Boolean(batch.paused),defaults: JSON.parse(String(batch.defaults)) as BatchDefaults,
      jobs: this.jobs(id), createdAt: batch.created_at, updatedAt: batch.updated_at}; }
  list() { return (this.db.prepare("SELECT id,state,created_at,updated_at,auto_start,paused FROM batches ORDER BY created_at DESC").all() as Record<string,unknown>[])
    .map((row) => ({id:row.id,state:row.state,autoStart:Boolean(row.auto_start),paused:Boolean(row.paused),createdAt:row.created_at,updatedAt:row.updated_at,...this.counts(String(row.id))})); }
  resourceUsage(){const rows=this.db.prepare(`SELECT CASE WHEN resource LIKE 'tts-generation:%' THEN 'tts' WHEN resource LIKE 'ffmpeg-processing:%' THEN 'ffmpeg'
    WHEN resource LIKE 'remotion-render:%' THEN 'remotion' WHEN resource LIKE 'comfyui:%' THEN 'comfyui' ELSE 'other' END AS provider,
    COUNT(DISTINCT resource) AS activeSlots,COUNT(DISTINCT job_id) AS activeJobs FROM batch_resource_leases GROUP BY provider`).all() as {provider:string;activeSlots:number;activeJobs:number}[];
    return {observedAt:new Date().toISOString(),active:rows};}
  jobs(id: string) { return (this.db.prepare("SELECT * FROM batch_jobs WHERE batch_id=? ORDER BY priority DESC,created_at,id").all(id) as Record<string,unknown>[]).map((row): BatchJob => ({
    id:String(row.id),batchId:String(row.batch_id),projectId:String(row.project_id),topic:String(row.topic),outputs:JSON.parse(String(row.outputs)) as OutputTarget[],
    format:row.format as BatchJob["format"],priority:Number(row.priority),state:row.state as BatchState,config:JSON.parse(String(row.config)) as Config,
    input:JSON.parse(String(row.input)) as BatchJob["input"],approvalPolicy:(row.approval_policy??"inherited") as BatchJob["approvalPolicy"],
    approvalStages:JSON.parse(String(row.approval_stages??"[]")) as BatchJob["approvalStages"],completedOutputs:JSON.parse(String(row.completed_outputs??"[]")) as OutputTarget[],
    fingerprint:String(row.fingerprint),createdAt:String(row.created_at),updatedAt:String(row.updated_at),
    startedAt:row.started_at ? String(row.started_at):undefined,endedAt:row.ended_at?String(row.ended_at):undefined,
    processingMs:Number(row.processing_ms??0),attempts:Number(row.attempts),error:row.error?String(row.error):undefined,
    ...(row.next_available_at?{nextAvailableAt:String(row.next_available_at)}:{}),
    ...(row.stage_progress?{progress:JSON.parse(String(row.stage_progress)) as BatchJob["progress"]}:{})})); }
  counts(id: string) { const rows=this.db.prepare("SELECT state,COUNT(*) AS count FROM batch_jobs WHERE batch_id=? GROUP BY state").all(id) as {state:string;count:number}[];
    return Object.fromEntries(batchStates.map((state) => [state,rows.find((row)=>row.state===state)?.count??0])); }
  private updateBatch(id: string) { const counts=this.counts(id); const total=Object.values(counts).reduce((sum,count)=>sum+Number(count),0);
    const state=counts.Running?"Running":counts.Ready||counts.Pending?"Ready":counts.WaitingForQuota?"WaitingForQuota":counts.AwaitingApproval?"AwaitingApproval":
      counts.WaitingForConfiguration?"WaitingForConfiguration":counts.WaitingForAuthorization?"WaitingForAuthorization":counts.WaitingForProvider?"WaitingForProvider":
      counts.Failed?"Failed":counts.Paused?"Paused":counts.Cancelled===total?"Cancelled":"Completed";
    this.db.prepare("UPDATE batches SET state=?,updated_at=? WHERE id=?").run(state,new Date().toISOString(),id); return state; }
  async run(id: string, worker: (job: BatchJob) => Promise<{state:BatchState;detail?:unknown}>, maxConcurrent?:number, resourceLimits:BatchResourceLimits={tts:1,ffmpeg:1,remotion:1}) {
    const batch=this.get(id); const cap=batch.defaults.policy==="sequential"?1:Math.min(maxConcurrent??batch.defaults.maxConcurrentProjects,batch.defaults.maxConcurrentProjects);
    const activeJobs=new Set<Promise<void>>();
    const slots=(resource:string,limit:number)=>Array.from({length:Math.max(1,Math.min(8,Math.floor(limit)||1))},(_,index)=>`${resource}:${index+1}`);
    const resources=(job:BatchJob)=>[
      ...(job.config.providers.image==="comfyui"&&job.outputs.some((target)=>["visual-assets","thumbnail","preview-video","final-video","production-package"].includes(target))
        ?["comfyui:"+(job.config.providers.comfyui?.endpoint??"default")]:[]),
      ...(job.outputs.some((target)=>["preview-video","final-video","production-package"].includes(target))?slots("remotion-render",resourceLimits.remotion):[]),
      ...(!job.input.audio&&job.outputs.some((target)=>["narration-audio","subtitles","preview-video","final-video","production-package"].includes(target))
        ?slots("tts-generation",resourceLimits.tts):[]),
      ...(job.outputs.some((target)=>["narration-audio","subtitles","preview-video","final-video","production-package"].includes(target))?slots("ffmpeg-processing",resourceLimits.ffmpeg):[]),
    ];
    const runOne=async(job:BatchJob)=>{const now=new Date().toISOString();this.db.prepare("UPDATE batch_jobs SET state='Running',manager_pid=?,worker_pid=NULL,run_started_at=?,started_at=COALESCE(started_at,?),ended_at=NULL,updated_at=?,attempts=attempts+1,error=NULL WHERE id=?").run(process.pid,now,now,now,job.id);
      this.event(id,job.id,"Running",{attempt:job.attempts+1});
      try {const result=await worker({...job,state:"Running",attempts:job.attempts+1});this.setJob(id,job.id,result.state,result.detail);}
      catch(error){this.setJob(id,job.id,"Failed",{error:error instanceof Error?error.message:String(error)});}};
    while(true){if(this.paused(id))break;
      if(batch.defaults.maxDailyJobs){const day=new Date();day.setUTCHours(0,0,0,0);const started=this.db.prepare("SELECT COUNT(*) AS count FROM batch_jobs WHERE batch_id=? AND started_at>=?")
        .get(id,day.toISOString()) as {count:number};if(Number(started.count)>=batch.defaults.maxDailyJobs){this.event(id,null,"DailyTargetReached",{limit:batch.defaults.maxDailyJobs});this.pause(id);break;}}
      const active=this.db.prepare("SELECT COUNT(*) AS count FROM batch_jobs WHERE batch_id=? AND state='Running'").get(id) as {count:number};
      const available=Math.max(0,cap-Number(active.count));
      const ready=this.db.prepare(`SELECT id FROM batch_jobs WHERE batch_id=? AND state IN ('Ready','Pending')
        ORDER BY CASE WHEN ?='sequential' THEN 0 ELSE priority END DESC,created_at,id LIMIT 64`).all(id,batch.defaults.policy) as {id:string}[];
      const selected:{job:BatchJob;resources:string[]}[]=[];
      for(const row of ready){if(selected.length>=available)break;const job=this.jobs(id).find((candidate)=>candidate.id===row.id)!;const locks=resources(job);
        if(!this.acquire(locks,id,job.id))continue;selected.push({job,resources:locks});}
      if(!selected.length){if(activeJobs.size){await Promise.race(activeJobs);continue;}if(ready.length){await new Promise((resolve)=>setTimeout(resolve,500));continue;}break;}
      for(const {job} of selected){
        const holder:{promise?:Promise<void>}={};const task=runOne(job).finally(()=>{this.release(id,job.id);if(holder.promise)activeJobs.delete(holder.promise);});
        holder.promise=task;activeJobs.add(task);}
      if(activeJobs.size)await Promise.race(activeJobs);
    }
    return {state:this.updateBatch(id),...this.counts(id),jobs:this.jobs(id)};
  }
  private paused(id:string){return Boolean((this.db.prepare("SELECT paused FROM batches WHERE id=?").get(id) as {paused:number}).paused);}
  setWorkerPid(batch:string,id:string,pid:number){this.db.prepare("UPDATE batch_jobs SET worker_pid=? WHERE batch_id=? AND id=? AND state='Running'").run(pid,batch,id);}
  setProgress(batch:string,id:string,event:{stage:string;state:string;progress?:number;message?:string;telemetry?:RenderProgressTelemetry}){
    const progress={stage:event.stage.slice(0,80),state:event.state.slice(0,40),
      ...(typeof event.progress==="number"&&Number.isFinite(event.progress)?{progress:Math.max(0,Math.min(1,event.progress))}:{}),
      ...(event.message?{message:event.message.slice(0,240)}:{}),...(event.telemetry?{telemetry:event.telemetry}:{}),updatedAt:new Date().toISOString()};
    this.db.prepare("UPDATE batch_jobs SET stage_progress=?,updated_at=? WHERE batch_id=? AND id=?").run(JSON.stringify(progress),progress.updatedAt,batch,id);
    this.event(batch,id,"StageProgress",progress);
    return progress;
  }
  completeOutput(batch:string,id:string,output:OutputTarget){const job=this.jobs(batch).find((candidate)=>candidate.id===id);if(!job)throw new Error("Batch job not found");
    const outputs=job.completedOutputs.includes(output)?job.completedOutputs:[...job.completedOutputs,output];
    this.db.prepare("UPDATE batch_jobs SET completed_outputs=?,updated_at=? WHERE batch_id=? AND id=?").run(JSON.stringify(outputs),new Date().toISOString(),batch,id);
    this.event(batch,id,"OutputCompleted",{output});}
  setJob(batch:string,id:string,state:BatchState,detail?:unknown){const now=new Date().toISOString();const current=this.db.prepare("SELECT state,run_started_at FROM batch_jobs WHERE batch_id=? AND id=?").get(batch,id) as {state:string;run_started_at:string|null}|undefined;
    if(current?.state==="Cancelled")return;
    const duration=current?.run_started_at?Math.max(0,Date.now()-Date.parse(current.run_started_at)):0;
    const next=detail&&typeof detail==="object"?(detail as {nextAvailableAt?:unknown}).nextAvailableAt:undefined;
    const nextAvailableAt=state==="WaitingForQuota"&&typeof next==="string"&&Number.isFinite(Date.parse(next))?next:null;
    this.db.prepare("UPDATE batch_jobs SET state=?,manager_pid=NULL,worker_pid=NULL,run_started_at=NULL,processing_ms=processing_ms+?,updated_at=?,ended_at=?,error=?,next_available_at=? WHERE id=? AND batch_id=?")
    .run(state,duration,now,now,detail && typeof detail==="object"?(detail as {error?:string;message?:string}).error??(detail as {message?:string}).message??null:null,nextAvailableAt,id,batch);
    this.event(batch,id,state,detail);this.updateBatch(batch);}
  resumeDueQuotaJobs(batch:string,now=new Date()){const timestamp=now.toISOString();const result=this.db.prepare("UPDATE batch_jobs SET state='Ready',next_available_at=NULL,updated_at=?,error=NULL WHERE batch_id=? AND state='WaitingForQuota' AND next_available_at IS NOT NULL AND next_available_at<=?").run(timestamp,batch,timestamp);
    if(result.changes)this.event(batch,null,"QuotaWaitElapsed",{jobs:result.changes,at:timestamp});this.updateBatch(batch);return Number(result.changes);}
  pause(id:string){this.db.prepare("UPDATE batches SET paused=1,state='Paused',updated_at=? WHERE id=?").run(new Date().toISOString(),id);this.db.prepare("UPDATE batch_jobs SET state='Paused',updated_at=? WHERE batch_id=? AND state IN ('Ready','Pending')").run(new Date().toISOString(),id);this.event(id,null,"Paused");}
  resume(id:string){this.db.prepare("UPDATE batches SET paused=0,updated_at=? WHERE id=?").run(new Date().toISOString(),id);this.db.prepare("UPDATE batch_jobs SET state='Ready',updated_at=? WHERE batch_id=? AND state IN ('Paused','WaitingForQuota','WaitingForProvider','WaitingForConfiguration','WaitingForAuthorization')").run(new Date().toISOString(),id);this.event(id,null,"Resumed");this.updateBatch(id);}
  cancel(id:string,job?:string){const active=this.db.prepare("SELECT worker_pid FROM batch_jobs WHERE batch_id=? AND state='Running' AND (? IS NULL OR id=?)").all(id,job??null,job??null) as {worker_pid:number|null}[];
    for(const row of active)if(row.worker_pid){try{process.kill(row.worker_pid,"SIGTERM");}catch{/* worker exited */}}
    const now=new Date().toISOString();this.db.prepare("UPDATE batch_jobs SET state='Cancelled',ended_at=?,updated_at=?,manager_pid=NULL,worker_pid=NULL WHERE batch_id=? AND state NOT IN ('Completed','Failed','Cancelled') AND (? IS NULL OR id=?)").run(now,now,id,job??null,job??null);this.event(id,job??null,"Cancelled");this.updateBatch(id);}
  retryFailed(id:string,job?:string){const now=new Date().toISOString();this.db.prepare("UPDATE batch_jobs SET state='Ready',ended_at=NULL,updated_at=?,error=NULL WHERE batch_id=? AND state='Failed' AND (? IS NULL OR id=?)").run(now,id,job??null,job??null);this.event(id,job??null,"RetryFailed");this.updateBatch(id);}
  updateFailedScriptConfig(batch:string,id:string,config:Config){
    const row=this.db.prepare("UPDATE batch_jobs SET config=?,updated_at=?,fingerprint=? WHERE batch_id=? AND id=? AND state IN ('Failed','Ready','Paused')")
      .run(JSON.stringify(config),new Date().toISOString(),batchFingerprint(config),batch,id);
    if(!row.changes)throw new Error("Select a ready, failed or paused job before changing its configuration.");
    this.event(batch,id,"ScriptConfigurationUpdated");
  }
  prepareRetry(id:string,job:string){const now=new Date().toISOString();const row=this.db.prepare("UPDATE batch_jobs SET state='Ready',ended_at=NULL,updated_at=?,error=NULL,next_available_at=NULL,manager_pid=NULL,worker_pid=NULL WHERE batch_id=? AND id=? AND state IN ('Failed','AwaitingApproval','Cancelled')").run(now,id,job);if(!row.changes)throw new Error("Select a failed, cancelled or approval-waiting job before preparing it for retry.");this.event(id,job,"RetryPrepared");this.updateBatch(id);this.db.prepare("UPDATE batches SET paused=0,state='Ready',updated_at=? WHERE id=?").run(now,id);}
  errorHistory(limit=50){if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new Error("Error history limit must be between 1 and 100");return this.db.prepare(`SELECT id AS jobId,batch_id AS batchId,project_id AS projectId,state,updated_at AS occurredAt,error,stage_progress AS stageProgress
    FROM batch_jobs WHERE error IS NOT NULL OR state IN ('Failed','WaitingForConfiguration','WaitingForAuthorization','WaitingForQuota','WaitingForProvider')
    ORDER BY updated_at DESC,id LIMIT ?`).all(limit) as {jobId:string;batchId:string;projectId:string;state:BatchState;occurredAt:string;error:string|null;stageProgress:string|null}[];}
  report(id:string){const batch=this.get(id);const elapsed=batch.jobs.reduce((sum,job)=>sum+job.processingMs,0);
    const uniqueProjects=[...new Map(batch.jobs.filter((job)=>job.attempts>0).map((job)=>[job.projectId+":"+job.format,job])).values()];
    const reports=uniqueProjects.map((job)=>{const path=join(workspace,"out",job.projectId,"phase2",job.format,"production-report.json");
      if(!existsSync(path)) return undefined;try{return {projectId:job.projectId,job,report:readJson(path) as Record<string,unknown>};}catch{return undefined;}})
      .filter((row):row is {projectId:string;job:BatchJob;report:Record<string,unknown>}=>Boolean(row));
    const sum=(selector:(row:Record<string,unknown>)=>number)=>reports.reduce((total,entry)=>total+selector(entry.report),0);
    const apiConsumption={llmRequests:sum((row)=>Number((row.api as Record<string,unknown>|undefined)?.llmRequests??0)),
      ttsRequests:sum((row)=>Number((row.api as Record<string,unknown>|undefined)?.ttsRequests??0)),
      actualTokens:sum((row)=>Number((row.api as Record<string,unknown>|undefined)?.actualTokens??0)),
      estimatedTokens:sum((row)=>Number((row.api as Record<string,unknown>|undefined)?.estimatedTokens??0))};
    const costs=reports.flatMap(({report})=>Array.isArray(report.estimatedProductionCost)?report.estimatedProductionCost as Record<string,unknown>[]:[]);
    const warnings=reports.flatMap(({job,report})=>Array.isArray(report.qualityFindings)
      ?report.qualityFindings.map((finding)=>({projectId:job.projectId,finding})):[]);
    const audioDuration=sum((row)=>Number(row.narrationDurationSeconds??0));
    const imageCount=sum((row)=>Number((row.images as Record<string,unknown>|undefined)?.generatedImages??0));
    const renderedDuration=reports.reduce((total,{job})=>{
      if(!job.outputs.some((target)=>["preview-video","final-video","production-package"].includes(target)))return total;
      const directory=join(workspace,"out",job.projectId,"phase2",job.format);
      const video=existsSync(directory)?readdirSync(directory).some((file)=>file==="preview.mp4"||file.startsWith("final-")&&file.endsWith(".mp4")):false;
      if(!video)return total;
      const manifestPath=join(directory,"manifest.json");if(!existsSync(manifestPath))return total;
      try{const manifest=readJson(manifestPath) as {durationFrames:number;fps:number};return total+manifest.durationFrames/manifest.fps;}catch{return total;}
    },0);
    return {batchId:id,state:batch.state,totalJobs:batch.jobs.length,completed:batch.jobs.filter(j=>j.state==="Completed").length,
      pending:batch.jobs.filter(j=>["Pending","Ready"].includes(j.state)).length,failed:batch.jobs.filter(j=>j.state==="Failed").length,
      waiting:batch.jobs.filter(j=>j.state.startsWith("Waiting")||j.state==="AwaitingApproval").length,paused:batch.jobs.filter(j=>j.state==="Paused").length,
      totalProcessingTimeMs:elapsed,apiConsumption,generatedAudioDurationSeconds:audioDuration,
      generatedImageCount:imageCount,renderedVideoDurationSeconds:renderedDuration,
      estimatedCosts:costs,warnings,errors:batch.jobs.filter(j=>j.error).map(j=>({jobId:j.id,projectId:j.projectId,error:j.error})),jobs:batch.jobs};}
}

export function batchFingerprint(value: unknown) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
export function newBatchId() { return "batch-"+randomUUID().slice(0,8); }
