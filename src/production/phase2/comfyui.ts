import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { runExclusiveGpuInference } from "./gpu-inference.ts";

export const defaultComfyUrl = "http://127.0.0.1:8188";
export const comfyUrl = z.url({protocol: /^https?$/}).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.search && !url.hash && url.pathname === "/";
}, "Use a ComfyUI HTTP(S) origin without credentials, path, query or fragment").transform((value) => new URL(value).origin);

export const comfyPresets = {
  preview: {width: 768, height: 432},
  landscape: {width: 1280, height: 720},
  portrait: {width: 432, height: 768},
  square: {width: 768, height: 768},
} as const;

export const comfySettings = z.strictObject({
  endpoint: comfyUrl.default(defaultComfyUrl),
  checkpoint: z.string().trim().min(1).max(300),
  workflowTemplate: z.string().trim().min(1).optional(),
  workflowId: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64).optional(),
  workflowVersion: z.number().int().positive().optional(),
  resolution: z.enum(["preview", "landscape", "portrait", "square"]).default("preview"),
  width: z.number().int().min(256).max(2048).multipleOf(16).optional(),
  height: z.number().int().min(256).max(2048).multipleOf(16).optional(),
  negativePrompt: z.string().trim().max(2000).default("text, letters, watermark, logos, collage, border, distorted subject, blurry"),
  seed: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  steps: z.number().int().min(1).max(100).default(24),
  cfg: z.number().min(0).max(30).default(6.5),
  sampler: z.string().trim().min(1).max(80).default("euler"),
  scheduler: z.string().trim().min(1).max(80).default("normal"),
  denoise: z.number().min(0).max(1).default(1),
  timeoutMs: z.number().int().min(10_000).max(7_200_000).default(1_800_000),
  queueTimeoutMs: z.number().int().min(10_000).max(86_400_000).default(7_200_000),
  stallTimeoutMs: z.number().int().min(30_000).max(3_600_000).default(300_000),
  pollIntervalMs: z.number().int().min(250).max(10_000).default(1_000),
  generationConcurrency: z.number().int().min(1).max(4).default(1),
}).superRefine((settings, context) => {
  if (Boolean(settings.width) !== Boolean(settings.height)) context.addIssue({code: "custom", message: "Set both ComfyUI width and height together"});
});
type Settings = z.output<typeof comfySettings>;

export const comfyWorkflowRevision = 2;
export const sd15Checkpoint = "v1-5-pruned-emaonly-fp16.safetensors";
export const sd15ModelCard = "https://huggingface.co/Comfy-Org/stable-diffusion-1.5";

async function request(endpoint: string, path: string, init: RequestInit) {
  const result = await fetch(endpoint + path, { ...init, redirect: "error" });
  if (!result.ok) {
    await result.body?.cancel();
    throw new Error("ComfyUI " + path.split("?")[0] + " returned HTTP " + result.status);
  }
  return result;
}

type Workflow = Record<string, {class_type: string; inputs: Record<string, unknown>}>;
type WorkflowValidation = {endpoint: string; checkpoint: string; nodeCount: number; outputNodes: string[]; graph: Workflow};
const validatedWorkflows = new Map<string, Promise<WorkflowValidation>>();
const workflowSchema = z.record(z.string(), z.object({class_type: z.string(), inputs: z.record(z.string(), z.unknown())}));
const placeholders = new Set(["__DVS_CHECKPOINT__", "__DVS_POSITIVE_PROMPT__", "__DVS_NEGATIVE_PROMPT__", "__DVS_WIDTH__",
  "__DVS_HEIGHT__", "__DVS_SEED__", "__DVS_STEPS__", "__DVS_CFG__", "__DVS_SAMPLER__", "__DVS_SCHEDULER__", "__DVS_DENOISE__"]);
function builtInWorkflow() {
  return {
    "1": {class_type: "CheckpointLoaderSimple", inputs: {ckpt_name: "__DVS_CHECKPOINT__"}},
    "2": {class_type: "CLIPTextEncode", inputs: {clip: ["1", 1], text: "__DVS_POSITIVE_PROMPT__"}},
    "3": {class_type: "CLIPTextEncode", inputs: {clip: ["1", 1], text: "__DVS_NEGATIVE_PROMPT__"}},
    "4": {class_type: "EmptyLatentImage", inputs: {width: "__DVS_WIDTH__", height: "__DVS_HEIGHT__", batch_size: 1}},
    "5": {class_type: "KSampler", inputs: {model: ["1", 0], positive: ["2", 0], negative: ["3", 0], latent_image: ["4", 0],
      seed: "__DVS_SEED__", steps: "__DVS_STEPS__", cfg: "__DVS_CFG__", sampler_name: "__DVS_SAMPLER__",
      scheduler: "__DVS_SCHEDULER__", denoise: "__DVS_DENOISE__"}},
    "6": {class_type: "VAEDecode", inputs: {samples: ["5", 0], vae: ["1", 2]}},
    "7": {class_type: "SaveImage", inputs: {images: ["6", 0], filename_prefix: "dvs/scene"}},
  };
}
export function defaultComfyWorkflow() { return builtInWorkflow(); }
function template(settings: Settings) {
  const source = settings.workflowTemplate ? resolve(settings.workflowTemplate) : undefined;
  const raw = source ? JSON.parse(readFileSync(source, "utf8")) as unknown : builtInWorkflow();
  const workflow = workflowSchema.parse(raw);
  const found = new Set<string>();
  function replace(value: unknown): unknown {
    if (typeof value === "string" && placeholders.has(value)) { found.add(value); return value; }
    if (Array.isArray(value)) return value.map(replace);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item)]));
    return value;
  }
  replace(workflow);
  for(const required of ["__DVS_CHECKPOINT__","__DVS_POSITIVE_PROMPT__","__DVS_WIDTH__","__DVS_HEIGHT__","__DVS_SEED__"]){
    if(!found.has(required))throw new Error("ComfyUI workflow is missing required parameter binding "+required);
  }
  if (!Object.values(workflow).some(({class_type}) => ["CheckpointLoaderSimple","UNETLoader","DiffusersLoader"].includes(class_type)) ||
      !Object.values(workflow).some(({class_type}) => class_type === "SaveImage")) {
    throw new Error("ComfyUI workflow must bind a supported model loader and contain a SaveImage output node");
  }
  return workflow as Workflow;
}

export async function validateComfyWorkflow(settings: Settings, signal?: AbortSignal): Promise<WorkflowValidation> {
  const cacheKey = JSON.stringify(settings);
  const cached = validatedWorkflows.get(cacheKey);
  if (cached) return cached;
  const pending = validateWorkflow(settings, signal);
  validatedWorkflows.set(cacheKey, pending);
  try { return await pending; } catch (error) { validatedWorkflows.delete(cacheKey); throw error; }
}

async function validateWorkflow(settings: Settings, signal?: AbortSignal): Promise<WorkflowValidation> {
  const endpoint = comfyUrl.parse(settings.endpoint);
  const graph = template(settings);
  const response = await request(endpoint, "/object_info", {signal: signal ?? AbortSignal.timeout(10_000)});
  const available = z.record(z.string(), z.object({input: z.object({required: z.record(z.string(), z.unknown()).default({}),
    optional: z.record(z.string(), z.unknown()).optional()}).optional()})).parse(await response.json());
  const classes = new Set(Object.values(available).map((_entry, index) => Object.keys(available)[index]!));
  const missing = [...new Set(Object.values(graph).map(({class_type}) => class_type))].filter((name) => !classes.has(name));
  if (missing.length) throw new Error("Workflow requires unavailable ComfyUI nodes: " + missing.join(", "));
  const modelInput=Object.entries(graph).flatMap(([id,node])=>["CheckpointLoaderSimple","UNETLoader","DiffusersLoader"].includes(node.class_type)?
    Object.entries(node.inputs).filter(([,value])=>value==="__DVS_CHECKPOINT__").map(([name])=>({id,node,name})):[])[0];
  if(!modelInput)throw new Error("ComfyUI workflow must bind __DVS_CHECKPOINT__ to a supported model loader input");
  const modelChoices=(available[modelInput.node.class_type] as {input?:{required?:Record<string,unknown>}})?.input?.required?.[modelInput.name];
  if(Array.isArray(modelChoices)&&Array.isArray(modelChoices[0])&&!modelChoices[0].includes(settings.checkpoint))throw new Error("ComfyUI model not found for workflow loader: "+settings.checkpoint);
  for (const [id, node] of Object.entries(graph)) {
    const metadata = available[node.class_type];
    if (!metadata) continue;
    const inputs = {...(metadata.input?.required ?? {}), ...(metadata.input?.optional ?? {})};
    for (const [name, value] of Object.entries(node.inputs)) {
      if (typeof value === "string" && placeholders.has(value)) continue;
      if (!Object.hasOwn(inputs, name)) throw new Error(`Workflow node ${id} (${node.class_type}) uses unsupported input ${name}`);
    }
  }
  return {endpoint, checkpoint: settings.checkpoint, nodeCount: Object.keys(graph).length, outputNodes: Object.entries(graph)
    .filter(([, node]) => node.class_type === "SaveImage").map(([id]) => id), graph};
}

export async function checkComfyUI(url = defaultComfyUrl, requested?: string) {
  const endpoint = comfyUrl.parse(url);
  const models: string[] = [];
  let reachable=false;
  const probes=[
    async()=>{const response=await request(endpoint,"/object_info/CheckpointLoaderSimple",{signal:AbortSignal.timeout(5000)});
      const parsed=z.object({CheckpointLoaderSimple:z.object({input:z.object({required:z.object({ckpt_name:z.tuple([z.array(z.string())],z.unknown())})})})}).parse(await response.json());
      return parsed.CheckpointLoaderSimple.input.required.ckpt_name[0];},
    async()=>{const response=await request(endpoint,"/object_info/UNETLoader",{signal:AbortSignal.timeout(5000)});
      const parsed=z.object({UNETLoader:z.object({input:z.object({required:z.object({unet_name:z.tuple([z.array(z.string())],z.unknown())})})})}).parse(await response.json());
      return parsed.UNETLoader.input.required.unet_name[0];},
  ];
  for(const probe of probes){try{models.push(...await probe());reachable=true;}catch{/* other loader may still provide models */}}
  const uniqueModels=[...new Set(models)];
  if(!reachable)return {available:false,reachable,endpoint,models:uniqueModels,requirement:"ComfyUI with a supported checkpoint or diffusion model loader at "+endpoint};
  const model = requested ? uniqueModels.find((entry) => entry === requested) : uniqueModels.length === 1 ? uniqueModels[0] : undefined;
  if (!model) {
    const requirement = requested ? "ComfyUI checkpoint not found: " + requested
      : uniqueModels.length ? "Select a ComfyUI model with --checkpoint" : "Install a compatible ComfyUI checkpoint or diffusion model";
    return { available: false, reachable, endpoint, models:uniqueModels, requirement };
  }
  return { available: true, reachable, endpoint, model, models:uniqueModels, requirement: "Local ComfyUI API and selected checkpoint" };
}

const outputImage = z.object({ filename: z.string().min(1), subfolder: z.string(), type: z.literal("output") });
const history = z.record(z.string(), z.object({
  status: z.object({ status_str: z.enum(["success", "error"]), completed: z.boolean() }),
  outputs: z.record(z.string(), z.object({images: z.array(outputImage).optional()})),
}));

export type ComfyProgress = (event: {state: "queued" | "running" | "completed"; promptId?: string; elapsedMs: number; queueWaitMs?: number; executionMs?: number; queuePosition?: number; progress?: number}) => void;
export class ComfyProviderWaitError extends Error {
  readonly kind = "provider-wait";
  readonly promptId?: string;
  constructor(message: string, promptId?: string) { super(message); this.name = "ComfyProviderWaitError"; this.promptId=promptId; }
}
export type ComfyOwner = {projectId: string; stage: string; requestKey: string};
type OwnedPrompt = ComfyOwner & {promptId: string; endpoint: string; clientId: string; status: string; updatedAt: string};
export class ComfyOwnershipStore {
  private readonly db: DatabaseSync;
  constructor(file = process.env.DVS_COMFYUI_OWNERSHIP_DB?.trim() || join(process.cwd(), ".studio", "comfyui-queue-ownership.sqlite")) {
    mkdirSync(dirname(file), {recursive: true});
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS prompts (request_key TEXT PRIMARY KEY, prompt_id TEXT NOT NULL, endpoint TEXT NOT NULL, client_id TEXT NOT NULL, project_id TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL)");
  }
  close() { this.db.close(); }
  find(requestKey: string) {
    return this.db.prepare("SELECT request_key as requestKey,prompt_id as promptId,endpoint,client_id as clientId,project_id as projectId,stage,status,updated_at as updatedAt FROM prompts WHERE request_key=?").get(requestKey) as OwnedPrompt | undefined;
  }
  save(item: OwnedPrompt) {
    this.db.prepare("INSERT INTO prompts(request_key,prompt_id,endpoint,client_id,project_id,stage,status,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(request_key) DO UPDATE SET prompt_id=excluded.prompt_id,endpoint=excluded.endpoint,client_id=excluded.client_id,project_id=excluded.project_id,stage=excluded.stage,status=excluded.status,updated_at=excluded.updated_at")
      .run(item.requestKey,item.promptId,item.endpoint,item.clientId,item.projectId,item.stage,item.status,item.updatedAt);
  }
  setStatus(requestKey: string, status: string) { this.db.prepare("UPDATE prompts SET status=?,updated_at=? WHERE request_key=?").run(status,new Date().toISOString(),requestKey); }
}
let defaultOwnershipStore: ComfyOwnershipStore | undefined;
function defaultStore() { return defaultOwnershipStore ??= new ComfyOwnershipStore(); }
const inFlight = new Map<string, Promise<Buffer>>();
type Waiter = {resolve: (release: () => void) => void; reject: (error: Error) => void; signal: AbortSignal; abort: () => void};
type Limiter = {active: number; limit: number; waiters: Waiter[]};
const generationLimiters = new Map<string, Limiter>();
function acquireGenerationSlot(endpoint: string, limit: number, signal: AbortSignal) {
  let limiter = generationLimiters.get(endpoint);
  if (!limiter) { limiter = {active: 0, limit, waiters: []}; generationLimiters.set(endpoint, limiter); }
  limiter.limit = limit;
  return new Promise<() => void>((resolve, reject) => {
    const waiter: Waiter = {resolve, reject, signal, abort: () => undefined};
    waiter.abort = () => {
      const index = limiter!.waiters.indexOf(waiter);
      if (index >= 0) limiter!.waiters.splice(index, 1);
      reject(signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError"));
    };
    if (signal.aborted) { waiter.abort(); return; }
    signal.addEventListener("abort", waiter.abort, {once: true});
    limiter!.waiters.push(waiter);
    const drain = () => {
      while (limiter!.active < limiter!.limit && limiter!.waiters.length) {
        const next = limiter!.waiters.shift()!;
        next.signal.removeEventListener("abort", next.abort);
        if (next.signal.aborted) { next.reject(next.signal.reason instanceof Error ? next.signal.reason : new DOMException("Aborted", "AbortError")); continue; }
        limiter!.active++;
        let released = false;
        next.resolve(() => {
          if (released) return;
          released = true;
          limiter!.active--;
          drain();
        });
      }
    };
    drain();
  });
}

export async function generateComfyImage(settings: Settings, prompt: string, seed: number, signal: AbortSignal,
  options: {negativePrompt?: string; width?: number; height?: number; steps?:number;cfg?:number;sampler?:string;scheduler?:string;denoise?:number;onProgress?: ComfyProgress;owner?:ComfyOwner;ownershipStore?:ComfyOwnershipStore} = {}) {
  const identity = options.owner?.requestKey;
  if (identity && inFlight.has(identity)) return inFlight.get(identity)!;
  const endpoint = comfyUrl.parse(settings.endpoint);
  const task = (async () => {
    return runExclusiveGpuInference("comfyui", async () => {
      const release = await acquireGenerationSlot(endpoint, settings.generationConcurrency, signal);
      try { return await generateComfyImageInSlot(settings, prompt, seed, signal, options); }
      finally { release(); }
    }, {signal, onWaiting: () => options.onProgress?.({state:"queued",elapsedMs:0})});
  })();
  if (identity) inFlight.set(identity, task);
  try { return await task; } finally { if (identity && inFlight.get(identity) === task) inFlight.delete(identity); }
}

async function generateComfyImageInSlot(settings: Settings, prompt: string, seed: number, signal: AbortSignal,
  options: {negativePrompt?: string; width?: number; height?: number; steps?:number;cfg?:number;sampler?:string;scheduler?:string;denoise?:number;onProgress?: ComfyProgress;owner?:ComfyOwner;ownershipStore?:ComfyOwnershipStore} = {}) {
  const endpoint = comfyUrl.parse(settings.endpoint);
  const started = Date.now();
  const queueDeadline = started + settings.queueTimeoutMs;
  const owner = options.owner;
  const ownership = options.ownershipStore ?? (owner ? defaultStore() : undefined);
  const prior = owner ? ownership?.find(owner.requestKey) : undefined;
  let validation: WorkflowValidation;
  try { validation = await validateComfyWorkflow(settings, signal); }
  catch(error) {
    if(error instanceof TypeError)throw new ComfyProviderWaitError("ComfyUI is unavailable; the production stage can be resumed when the local provider returns.");
    throw error;
  }
  const adaptive = settings.resolution === "preview" ? (options.height && options.height > options.width! ? comfyPresets.portrait : comfyPresets.preview)
    : settings.resolution === "landscape" && options.height && options.height > options.width! ? comfyPresets.portrait : comfyPresets[settings.resolution];
  const chosen = (options.width && options.height) ? {width: options.width, height: options.height}
    : {width: settings.width ?? adaptive.width, height: settings.height ?? adaptive.height};
  const replacements: Record<string, unknown> = {"__DVS_CHECKPOINT__": settings.checkpoint,
    "__DVS_POSITIVE_PROMPT__": prompt, "__DVS_NEGATIVE_PROMPT__": options.negativePrompt ?? settings.negativePrompt,
    "__DVS_WIDTH__": chosen.width, "__DVS_HEIGHT__": chosen.height,
    "__DVS_SEED__": settings.seed ?? seed, "__DVS_STEPS__": options.steps??settings.steps, "__DVS_CFG__": options.cfg??settings.cfg,
    "__DVS_SAMPLER__": options.sampler??settings.sampler, "__DVS_SCHEDULER__": options.scheduler??settings.scheduler, "__DVS_DENOISE__": options.denoise??settings.denoise};
  const replace = (value: unknown): unknown => typeof value === "string" && Object.hasOwn(replacements, value)
    ? replacements[value] : Array.isArray(value) ? value.map(replace)
      : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item)])) : value;
  const clientId = prior?.clientId ?? randomUUID();
  let id: string | undefined = prior?.endpoint === endpoint && !["Completed","Cancelled","Lost"].includes(prior.status) ? prior.promptId : undefined;
  let queueWaitMs = 0;
  let executionStarted: number | undefined;
  let lastProgressAt = Date.now();
  let lastProgressValue = -1;
  let absentSince: number | undefined;
  try {
    if (!id) {
      const queued = await request(endpoint, "/prompt", {method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({prompt: replace(validation.graph), client_id: clientId}), signal});
      const submitted = z.object({prompt_id:z.string().min(1).max(128),number:z.number().optional()}).parse(await queued.json());
      id = submitted.prompt_id;
      if(owner)ownership!.save({...owner,promptId:id,endpoint,clientId,status:"Queued",updatedAt:new Date().toISOString()});
      options.onProgress?.({state: "queued", promptId: id, elapsedMs: Date.now() - started, queuePosition:submitted.number});
    }
    while (true) {
      signal.throwIfAborted();
      const status = await request(endpoint, "/history/" + encodeURIComponent(id), {signal:AbortSignal.any([signal,AbortSignal.timeout(15_000)])});
      const entries = history.parse(await status.json());
      const entry = Object.hasOwn(entries, id) ? entries[id] : undefined;
      if (entry) {
        if (!entry.status.completed || entry.status.status_str !== "success") throw new Error("ComfyUI generation failed for job " + id + ". Check the ComfyUI server log.");
        const images = Object.values(entry.outputs).flatMap((output) => output.images ?? []);
        const image = images[0];
        if (!image) throw new Error("ComfyUI job returned no image: " + id);
        const file = await request(endpoint, "/view?" + new URLSearchParams(image), {signal});
        const png = Buffer.from(await file.arrayBuffer());
        if (!png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error("ComfyUI job returned an invalid PNG: " + id);
        if(owner)ownership!.setStatus(owner.requestKey,"Completed");
        options.onProgress?.({state: "completed", promptId: id, elapsedMs: Date.now() - started,queueWaitMs,executionMs:executionStarted?Date.now()-executionStarted:0});
        return png;
      }
      const queue = z.object({queue_running:z.array(z.unknown()).default([]),queue_pending:z.array(z.unknown()).default([])}).parse(await (await request(endpoint,"/queue",{signal})).json());
      const hasId=(item:unknown)=>Array.isArray(item)?item[1]===id:!!item&&typeof item==="object"&&((item as Record<string,unknown>).prompt_id===id||(item as Record<string,unknown>).id===id);
      const runningIndex=queue.queue_running.findIndex(hasId),pendingIndex=queue.queue_pending.findIndex(hasId);
      if(runningIndex>=0){
        absentSince=undefined;
        executionStarted??=Date.now();queueWaitMs=executionStarted-started;
        if(owner)ownership!.setStatus(owner.requestKey,"Running");
        let progressValue=-1;let progressPercent:number|undefined;
        try{const raw=await (await request(endpoint,"/progress",{signal:AbortSignal.any([signal,AbortSignal.timeout(3000)])})).json() as {value?:unknown;max?:unknown;prompt_id?:unknown};
          if(raw.prompt_id===id&&typeof raw.value==="number"&&typeof raw.max==="number"&&raw.max>0){progressValue=raw.value;progressPercent=Math.max(0,Math.min(100,raw.value/raw.max*100));}}
        catch{/* Older ComfyUI versions have no prompt-scoped progress. */}
        if(progressValue>=0&&progressValue!==lastProgressValue){lastProgressValue=progressValue;lastProgressAt=Date.now();}
        const executionMs=Date.now()-executionStarted;
        options.onProgress?.({state:"running",promptId:id,elapsedMs:Date.now()-started,queueWaitMs,executionMs,queuePosition:runningIndex,progress:progressPercent});
        if(executionMs>settings.timeoutMs)throw new ComfyProviderWaitError("ComfyUI prompt "+id+" exceeded its execution limit and remains available for recovery.",id);
        if(progressValue>=0&&Date.now()-lastProgressAt>settings.stallTimeoutMs)throw new ComfyProviderWaitError("ComfyUI prompt "+id+" showed no scoped progress and was left intact for recovery.",id);
      }else if(pendingIndex>=0){
        absentSince=undefined;
        queueWaitMs=Date.now()-started;
        options.onProgress?.({state:"queued",promptId:id,elapsedMs:Date.now()-started,queueWaitMs,queuePosition:pendingIndex});
        if(queueWaitMs>settings.queueTimeoutMs)throw new ComfyProviderWaitError("ComfyUI prompt "+id+" remains queued and will be resumed later.",id);
      }else if(Date.now()>queueDeadline){
        throw new ComfyProviderWaitError("ComfyUI prompt "+id+" is absent from queue and history; its ownership record was retained for reconciliation.",id);
      }else if(id){
        absentSince??=Date.now();
        if(Date.now()-absentSince>10_000){
          if(owner)ownership!.setStatus(owner.requestKey,"Lost");
          throw new ComfyProviderWaitError("ComfyUI no longer reports the owned prompt "+id+" in queue or history; resume this stage to submit a replacement safely.",id);
        }
      }
      await wait(settings.pollIntervalMs, undefined, {signal});
    }
  } catch (cause) {
    if (id && signal.aborted) {
      // Target the owned prompt only; never call the global /interrupt route.
      try {
        const queue = z.object({queue_running:z.array(z.unknown()).default([]),queue_pending:z.array(z.unknown()).default([])})
          .parse(await (await request(endpoint,"/queue",{signal:AbortSignal.timeout(2_000)})).json());
        const hasId=(item:unknown)=>Array.isArray(item)?item[1]===id:!!item&&typeof item==="object"&&((item as Record<string,unknown>).prompt_id===id||(item as Record<string,unknown>).id===id);
        const pending=queue.queue_pending.some(hasId),running=queue.queue_running.some(hasId);
        if(pending){
          await fetch(endpoint + "/queue", {method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({delete: [id]}), signal: AbortSignal.timeout(2_000), redirect: "error"});
          if(owner)ownership!.setStatus(owner.requestKey,"Cancelled");
        }else if(running){
          const response=await fetch(endpoint+"/api/jobs/"+encodeURIComponent(id)+"/cancel",{method:"POST",signal:AbortSignal.timeout(2_000),redirect:"error"});
          if(owner)ownership!.setStatus(owner.requestKey,response.ok?"Cancelled":"CancellationRequested");
        }else if(owner)ownership!.setStatus(owner.requestKey,"CancellationRequested");
      } catch { if(owner)ownership!.setStatus(owner.requestKey,"CancellationRequested"); }
    }
    if(cause instanceof ComfyProviderWaitError)throw cause;
    if (cause instanceof Error && cause.name === "TimeoutError") throw new ComfyProviderWaitError("ComfyUI request timed out; the prompt can be resumed.",id);
    if(cause instanceof TypeError)throw new ComfyProviderWaitError("ComfyUI became unavailable; the stage can be resumed after the local provider recovers.",id);
    if(owner&&id&&!(cause instanceof Error&&cause.name==="AbortError"))ownership!.setStatus(owner.requestKey,"Failed");
    throw cause;
  }
}
