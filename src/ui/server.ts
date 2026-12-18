import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createApplicationServices } from "../production/phase2/application.ts";
import { outputTargetSchema } from "../production/phase2/planning.ts";
import { batchFingerprint, newBatchId } from "../production/phase2/batch.ts";
import { createReadStream, statSync } from "node:fs";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { workspace } from "../production/io.ts";
import { realpathSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { cleanSafeCache, inspectSafeCaches, inspectStorage, type SafeCacheCategory } from "../production/phase2/storage-manager.ts";
import { googleCredentialStatus, googleCredentialVault } from "../production/secure-credentials.ts";
import { clearCloudCredential, cloudCredentialStatus, setCloudCredential, type CloudLlmProvider } from "../production/phase2/cloud-llm.ts";
import { collectRuntimeDiagnostics } from "./runtime-diagnostics.ts";
import { resolveRuntimePaths, runtimePathEnvironmentSummary } from "../production/phase2/runtime-paths.ts";
import { ComfyUiLifecycle } from "../production/phase2/comfyui-lifecycle.ts";
import { ZodError, z } from "zod";
import type { RenderProgressTelemetry } from "../production/phase2/render-telemetry.ts";
import {classifyUserError} from "./ui-messages.ts";

const host = "127.0.0.1";
const port = Number(process.env.DVS_UI_API_PORT ?? 4174);
const allowedOrigins = new Set(["http://127.0.0.1:5173", "http://localhost:5173", `http://${host}:${port}`]);
const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const app = createApplicationServices();
const comfyLifecycle = new ComfyUiLifecycle();
const clients = new Set<ServerResponse>();
const activeRenderProgress=new Map<string,Extract<import("../production/phase2/application.ts").ApplicationProgressEvent,{type:"render-progress"}>>();
const activeBatchRunners=new Set<string>();
const batchQuotaTimers=new Map<string,NodeJS.Timeout>();
const activeQuotaRuns=new Set<string>();
const quotaRunTimers=new Map<string,NodeJS.Timeout>();
function scheduleJournalQuotaResumes(){
  const waiting=app.production.waitingQuotaRuns().data as {projectId:string;runId:string;nextAvailableAt:string}[]|undefined;
  const batches=app.batches.list().data as {id:string}[]|undefined;const batchWaitingProjects=new Set<string>();
  for(const batch of batches??[]){const detail=app.batches.get(batch.id).data as {jobs?:{projectId:string;state:string}[]}|undefined;
    for(const job of detail?.jobs??[])if(job.state==="WaitingForQuota")batchWaitingProjects.add(job.projectId);}
  const activeKeys=new Set<string>();
  for(const item of waiting??[]){
    const key=`${item.projectId}:${item.runId}`;if(batchWaitingProjects.has(item.projectId))continue;activeKeys.add(key);
    const prior=quotaRunTimers.get(key);if(prior)clearTimeout(prior);
    const timer=setTimeout(()=>{
      quotaRunTimers.delete(key);if(activeQuotaRuns.has(key))return;
      activeQuotaRuns.add(key);
      void app.production.resumeQuotaRun(item.projectId,item.runId)
        .catch((error)=>console.error("Quota-waiting production recovery failed",error instanceof Error?error.message:"unknown error"))
        .finally(()=>{activeQuotaRuns.delete(key);scheduleJournalQuotaResumes();});
    },Math.max(0,Date.parse(item.nextAvailableAt)-Date.now()));
    timer.unref();quotaRunTimers.set(key,timer);
  }
  for(const [key,timer]of quotaRunTimers)if(!activeKeys.has(key)){clearTimeout(timer);quotaRunTimers.delete(key);}
}
function scheduleQuotaResume(batchId:string){
  const batch=app.batches.get(batchId).data as {jobs?:{state?:string;nextAvailableAt?:string}[]}|undefined;
  const times=(batch?.jobs??[]).filter((job)=>job.state==="WaitingForQuota"&&job.nextAvailableAt&&Number.isFinite(Date.parse(job.nextAvailableAt)))
    .map((job)=>Date.parse(job.nextAvailableAt!));
  if(!times.length){const timer=batchQuotaTimers.get(batchId);if(timer)clearTimeout(timer);batchQuotaTimers.delete(batchId);return;}
  const at=Math.min(...times);const existing=batchQuotaTimers.get(batchId);if(existing)clearTimeout(existing);
  const timer=setTimeout(()=>{batchQuotaTimers.delete(batchId);app.batches.resumeDueQuotaJobs(batchId);startBatchProduction(batchId);},Math.max(0,at-Date.now()));
  timer.unref();batchQuotaTimers.set(batchId,timer);
}
function startBatchProduction(batchId:string){
  if(activeBatchRunners.has(batchId))return;
  app.batches.enableRecovery(batchId);
  activeBatchRunners.add(batchId);
  let quotaWaiting=false;
  void app.batches.runProduction(batchId).then((result)=>{quotaWaiting=(result.data as {state?:string}|undefined)?.state==="WaitingForQuota";})
    .catch((error)=>{const message=error instanceof Error?error.message:"Batch worker failed";console.error("Batch worker failed",message);app.batches.runnerFailure(batchId,message);})
    .finally(()=>{activeBatchRunners.delete(batchId);if(quotaWaiting)scheduleQuotaResume(batchId);});
}
// The persistent wait timestamp survives restarts. Keep the scheduler local and
// only requeue jobs whose recorded provider/quota deadline has elapsed.
setTimeout(()=>{const listed=app.batches.list().data as {id:string;state:string;autoStart:boolean;paused:boolean}[]|undefined;
  for(const batch of listed??[]){
    if(batch.state==="WaitingForQuota")scheduleQuotaResume(batch.id);
    if(batch.autoStart&&!batch.paused&&batch.state==="Ready")startBatchProduction(batch.id);
  }
  scheduleJournalQuotaResumes();},0).unref();
let eventSequence = 0;
const send = (res: ServerResponse, status: number, data: unknown) => {
  if(status>=400&&data&&typeof data==="object"&&"error" in data&&typeof data.error==="string"){
    data={...data,userMessage:classifyUserError(data.error,status)};
  }
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(data));
};
const readBody = async (req: IncomingMessage) => {
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of req) { const buffer = Buffer.from(chunk); size += buffer.length; if (size > 1_000_000) throw new Error("Request body exceeds 1 MB"); chunks.push(buffer); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown : {};
};
const responseStatus = (status: string) => status === "completed" ? 200 : status === "accepted" ? 202 : status === "blocked" ? 409 : 422;
const providerCheckRequest = z.object({projectId:z.string().optional(),providerIds:z.array(z.enum(["google-ai","google-tts"])).min(1).optional()}).strict();
const activeRegistryItems=<T extends {id:string}>(kind:"script"|"video"|"subtitle"|"style"|"quality"|"bible"|"voice"|"audio-processing"|"youtube-description"|"thumbnail-template",items:T[]|undefined)=>app.configurationRegistries.filter(kind,items??[]).data??[];
const activeRegistryResponse=<T extends {id:string}>(kind:"script"|"video"|"subtitle"|"style"|"quality"|"bible"|"voice"|"audio-processing"|"youtube-description"|"thumbnail-template",result:{data?:T[];[key:string]:unknown})=>({...result,data:activeRegistryItems(kind,result.data)});

const server = createServer(async (req, res) => {
  const requestHost = req.headers.host?.toLowerCase() ?? "";
  if (![`${host}:${port}`, "localhost:" + port, "127.0.0.1:5173", "localhost:5173"].includes(requestHost)) return send(res, 403, { error: "Local host only" });
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.has(origin)) return send(res, 403, { error: "Origin is not allowed" });
  res.setHeader("Referrer-Policy", "no-referrer");
  const url = new URL(req.url ?? "/", `http://${host}:${port}`);
  const method = req.method ?? "GET";
  if (!safeMethods.has(method.toUpperCase()) && (!origin || !allowedOrigins.has(origin))) {
    return send(res, 403, { error: "A trusted local origin is required for state-changing requests" });
  }
  try {
    if (method === "GET" && url.pathname === "/api/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
      res.write(`id: ${eventSequence}\nevent: connected\ndata: ${JSON.stringify({ type: "connected", mode: "local" })}\n\n`);
      for(const event of activeRenderProgress.values())res.write(`id: ${eventSequence}\nevent: render-progress\ndata: ${JSON.stringify(event)}\n\n`);
      clients.add(res);
      const heartbeat = setInterval(() => res.write(": keep-alive\n\n"), 20_000);
      req.on("close", () => { clearInterval(heartbeat); clients.delete(res); });
      return;
    }
    if (method === "GET" && url.pathname === "/api/health") return send(res, 200, { status: "ready", mode: "local", host });
    if (method === "GET" && url.pathname === "/api/diagnostics/runtime") return send(res,200,collectRuntimeDiagnostics());
    if (method === "GET" && url.pathname === "/api/diagnostics/runtime-paths") return send(res,200,{root:resolveRuntimePaths(workspace).root,paths:runtimePathEnvironmentSummary(resolveRuntimePaths(workspace))});
    if (url.pathname === "/api/providers/comfyui/lifecycle" && method === "GET") return send(res,200,await comfyLifecycle.status());
    if (url.pathname === "/api/providers/comfyui/lifecycle/start" && method === "POST") return send(res,202,await comfyLifecycle.start());
    if (url.pathname === "/api/providers/comfyui/lifecycle/stop" && method === "POST") return send(res,200,await comfyLifecycle.stop());
    if (method === "GET" && url.pathname === "/api/diagnostics/providers/local") {const projectId=url.searchParams.get("projectId")??undefined;const result=await app.providers.localDiagnostics(projectId);return send(res,responseStatus(result.status),result);}
    if (method === "GET" && url.pathname === "/api/storage") return send(res,200,inspectStorage(workspace));
    if(method==="GET"&&url.pathname==="/api/storage/cache")return send(res,200,{categories:inspectSafeCaches(workspace)});
    const cacheCleanup=/^\/api\/storage\/cache\/(audio-waveforms|audio-transcriptions)$/u.exec(url.pathname);
    if(cacheCleanup&&method==="POST"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for cache cleanup"});
      const body=await readBody(req) as {confirmed?:unknown;inventoryToken?:unknown};
      if(body.confirmed!==true)return send(res,409,{error:"Explicit confirmation is required for cache cleanup"});
      if(typeof body.inventoryToken!=="string")return send(res,400,{error:"Refresh cache preview before cleanup"});
      try{return send(res,200,{data:cleanSafeCache(workspace,cacheCleanup[1] as SafeCacheCategory,{confirmed:true,inventoryToken:body.inventoryToken})});}
      catch(error){return send(res,409,{error:error instanceof Error?error.message:"Cache cleanup failed"});}
    }
    if(method==="GET"&&url.pathname==="/api/credentials/google-ai/status")return send(res,200,{...googleCredentialStatus(),environmentTakesPrecedence:true});
    const cloudCredentialRoute=/^\/api\/credentials\/(groq|openrouter)(?:\/(status))?$/u.exec(url.pathname);
    if(cloudCredentialRoute){const provider=cloudCredentialRoute[1] as CloudLlmProvider;const statusPath=cloudCredentialRoute[2]==="status";
      if(method==="GET"&&statusPath)return send(res,200,cloudCredentialStatus(provider));
      if(!statusPath&&method==="POST"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for credential changes"});if(process.platform!=="win32")return send(res,501,{error:"Windows Credential Manager is unavailable on this platform"});const body=await readBody(req) as {apiKey?:unknown};if(typeof body.apiKey!=="string")return send(res,400,{error:"A credential value is required"});try{setCloudCredential(provider,body.apiKey);return send(res,200,{saved:true,...cloudCredentialStatus(provider)});}catch(error){return send(res,422,{error:error instanceof Error?error.message:"Credential could not be saved"});}}
      if(!statusPath&&method==="DELETE"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for credential changes"});if(process.platform!=="win32")return send(res,501,{error:"Windows Credential Manager is unavailable on this platform"});try{clearCloudCredential(provider);return send(res,200,{cleared:true,...cloudCredentialStatus(provider)});}catch{return send(res,422,{error:"Windows Credential Manager entry could not be cleared"});}}
      return send(res,405,{error:"Method not allowed"});}
    if(method==="POST"&&url.pathname==="/api/credentials/google-ai"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for credential changes"});if(process.platform!=="win32")return send(res,501,{error:"Windows Credential Manager is unavailable on this platform"});const body=await readBody(req) as {apiKey?:unknown};if(typeof body.apiKey!=="string")return send(res,400,{error:"A credential value is required"});try{googleCredentialVault.set(body.apiKey);return send(res,200,{saved:true,...googleCredentialStatus(),environmentTakesPrecedence:true});}catch(error){return send(res,422,{error:error instanceof Error?error.message:"Credential could not be saved"});}}
    if(method==="DELETE"&&url.pathname==="/api/credentials/google-ai"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for credential changes"});if(process.platform!=="win32")return send(res,501,{error:"Windows Credential Manager is unavailable on this platform"});try{googleCredentialVault.clear();return send(res,200,{cleared:true,...googleCredentialStatus(),environmentTakesPrecedence:true});}catch{return send(res,422,{error:"Windows Credential Manager entry could not be cleared"});}}
    if (method === "GET" && url.pathname === "/api/creative") return send(res,200,{metadata:app.creativeStudio.metadata(),scripts:app.creativeStudio.scripts.list(),audio:app.creativeStudio.audio.list(),creators:app.creativeStudio.creators.list()});
    if (method === "GET" && url.pathname === "/api/creative/scripts") return send(res,200,{data:app.creativeStudio.scripts.list({query:url.searchParams.get("query")??undefined,archived:url.searchParams.get("archived")==="true"})});
    if (method === "GET" && url.pathname === "/api/creative/creators") return send(res,200,{data:app.creativeStudio.creators.list({archived:url.searchParams.get("archived")==="true"})});
    if (method === "POST" && url.pathname === "/api/creative/creators") {if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {name?:string;data?:Record<string,unknown>};if(!body.name?.trim())return send(res,400,{error:"Creator name is required"});return send(res,200,{data:app.creativeStudio.creators.create({name:body.name,data:body.data??{}})});}
    if (method === "GET" && url.pathname === "/api/creative/channels") return send(res,200,{data:app.creativeStudio.channels.list({archived:url.searchParams.get("archived")==="true"})});
    if (method === "POST" && url.pathname === "/api/creative/channels") {if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {name?:string;data?:Record<string,unknown>};if(!body.name?.trim())return send(res,400,{error:"Channel profile name is required"});try{return send(res,200,{data:app.creativeStudio.channels.create({name:body.name,data:body.data??{}})});}catch(error){return send(res,409,{error:error instanceof Error?error.message:"Channel profile could not be created"});}}
    const channelRoute=/^\/api\/creative\/channels\/([a-z0-9-]+)(?:\/(versions|archive|restore|duplicate))?$/u.exec(url.pathname);
    if(channelRoute){const [,id,action]=channelRoute;if(method==="GET"){if(action==="versions")return send(res,200,{data:app.creativeStudio.channels.versions(id!)});const version=url.searchParams.has("version")?Number(url.searchParams.get("version")):undefined;const item=app.creativeStudio.channels.get(id!,version);return item?send(res,200,{data:item}):send(res,404,{error:"Channel profile or version not found"});}
      if(method==="PUT"&&!action){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {name?:string;data?:Record<string,unknown>};if(body.name!==undefined&&!body.name.trim())return send(res,400,{error:"Channel profile name cannot be empty"});try{return send(res,200,{data:app.creativeStudio.channels.update(id!,body)});}catch(error){return send(res,404,{error:error instanceof Error?error.message:"Channel profile not found"});}}
      if(method==="POST"&&action&&["archive","restore","duplicate"].includes(action)){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {name?:string};try{return send(res,200,{data:app.creativeStudio.channels.manage(id!,action as "archive"|"restore"|"duplicate",body.name)});}catch(error){return send(res,404,{error:error instanceof Error?error.message:"Channel profile not found"});}}
      return send(res,405,{error:"Method not allowed"});}
    const creatorRoute=/^\/api\/creative\/creators\/([a-z0-9-]+)(?:\/(versions|archive|restore|duplicate))?$/u.exec(url.pathname);
    if(creatorRoute){const [,id,action]=creatorRoute;if(method==="GET"){if(action==="versions")return send(res,200,{data:app.creativeStudio.creators.versions(id!)});const version=url.searchParams.has("version")?Number(url.searchParams.get("version")):undefined;const record=app.creativeStudio.creators.get(id!,version);return record?send(res,200,{data:record}):send(res,404,{error:"Creator profile or version not found"});}
      if(method==="PUT"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {name?:string;data?:Record<string,unknown>};if(body.name!==undefined&&!body.name.trim())return send(res,400,{error:"Creator name cannot be empty"});try{return send(res,200,{data:app.creativeStudio.creators.update(id!,body)});}catch(error){return send(res,404,{error:error instanceof Error?error.message:"Creator profile not found"});}}
      if(method==="POST"&&action&&["archive","restore","duplicate"].includes(action)){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {name?:string};try{return send(res,200,{data:app.creativeStudio.creators.manage(id!,action as "archive"|"restore"|"duplicate",body.name)});}catch(error){return send(res,404,{error:error instanceof Error?error.message:"Creator profile operation failed"});}}
      return send(res,405,{error:"Method not allowed"});}
    if (method === "POST" && url.pathname === "/api/creative/scripts") {
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});
      const body=await readBody(req) as Record<string,unknown>;const action=body.action;
      if(action==="generate"&&typeof body.creatorId==="string"&&body.creatorId&&body.shareCreatorProfile!==true)return send(res,403,{error:"Explicit per-request authorization is required before sharing Creator Profile information with the selected LLM"});
      if(action==="generate"&&typeof body.creatorVersion==="number"&&!body.creatorId)return send(res,400,{error:"Creator Profile version requires a selected Creator Profile"});
      const result=action==="generate"?await app.creativeStudio.scripts.generate(body as never):action==="import"?app.creativeStudio.scripts.import(body as never):app.creativeStudio.scripts.create(body as never);
      return send(res,200,{data:result});
    }
    const creativeScript=/^\/api\/creative\/scripts\/([a-z0-9-]+)(?:\/(versions|statistics|export|checkpoint|proposal|accept|approve|reject|lock|unlock|archive|restore|duplicate))?$/u.exec(url.pathname);
    if(creativeScript){const [,id,action]=creativeScript;if(method==="GET"){const value=action==="versions"?app.creativeStudio.scripts.versions(id!):action==="statistics"?app.creativeStudio.scripts.statistics(id!):action==="export"?app.creativeStudio.scripts.export(id!, (url.searchParams.get("format")??"markdown") as "text"|"markdown"|"json",Number(url.searchParams.get("version")??0)||undefined):app.creativeStudio.scripts.get(id!,Number(url.searchParams.get("version")??0)||undefined);return send(res,200,{data:value});}
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as Record<string,unknown>;
      if(action==="checkpoint")return send(res,200,{data:app.creativeStudio.scripts.checkpoint(id!,String(body.description??"Manual checkpoint"))});
      if(action==="proposal")return send(res,200,{data:await app.creativeStudio.scripts.regenerateSection({scriptId:id!,sectionId:String(body.sectionId??""),selectedText:typeof body.selectedText==="string"?body.selectedText:undefined,operation:String(body.operation??"revise"),instructions:typeof body.instructions==="string"?body.instructions:undefined,provider:typeof body.provider==="string"?body.provider:undefined,model:typeof body.model==="string"?body.model:undefined})});
      if(action==="accept")return send(res,200,{data:app.creativeStudio.scripts.applySection({scriptId:id!,sectionId:String(body.sectionId??""),original:String(body.original??""),replacement:String(body.replacement??""),description:typeof body.description==="string"?body.description:undefined})});
      if(action==="approve"||action==="reject"||action==="lock"||action==="unlock")return send(res,200,{data:app.creativeStudio.scripts.state(id!,action)});
      if(action==="archive"||action==="restore"||action==="duplicate")return send(res,200,{data:app.creativeStudio.scripts.manage(id!,action,typeof body.value==="string"?body.value:undefined,body.confirm===true)});
      if(method==="PATCH")return send(res,200,{data:app.creativeStudio.scripts.save(id!,{content:String(body.content??""),expectedUpdatedAt:typeof body.expectedUpdatedAt==="string"?body.expectedUpdatedAt:undefined})});
      return send(res,405,{error:"Method not allowed"});}
    if (method === "GET" && url.pathname === "/api/creative/audio") return send(res,200,{data:app.creativeStudio.audio.list({query:url.searchParams.get("query")??undefined})});
    if (method === "GET" && url.pathname === "/api/voice-studio") return send(res,200,{runtime:await app.voiceStudio.runtime(),profiles:app.voiceStudio.profiles()});
    if (method === "GET" && url.pathname === "/api/voice-studio/compare") {const id=url.searchParams.get("id")??"",from=Number(url.searchParams.get("from")),to=Number(url.searchParams.get("to"));const result=app.voiceStudio.compareVersions(id,from,to);return send(res,responseStatus(result.status),result);}
    if (method === "GET" && url.pathname === "/api/voice-studio/audio") {
      const path=url.searchParams.get("file")??"",checked=app.localFiles.inspect(path,"audio");
      if(checked.status!=="completed"||!checked.data)return send(res,403,{error:"Voice preview is outside authorized local audio storage"});
      const file=checked.data.path,stat=statSync(file),range=req.headers.range;
      if(range){const match=/^bytes=(\d*)-(\d*)$/u.exec(range);if(!match)return send(res,416,{error:"Invalid byte range"});const start=match[1]?Number(match[1]):0,end=match[2]?Math.min(Number(match[2]),stat.size-1):stat.size-1;if(start>=stat.size||end<start){res.writeHead(416,{"Content-Range":`bytes */${stat.size}`});return res.end();}res.writeHead(206,{"Content-Type":"audio/wav","Accept-Ranges":"bytes","Content-Range":`bytes ${start}-${end}/${stat.size}`,"Content-Length":end-start+1,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});createReadStream(file,{start,end}).pipe(res);return;}
      res.writeHead(200,{"Content-Type":"audio/wav","Content-Length":stat.size,"Accept-Ranges":"bytes","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});createReadStream(file).pipe(res);return;
    }
    if ((method === "POST" && ["/api/voice-studio/reference","/api/voice-studio/preview","/api/voice-studio/profile"].includes(url.pathname))) {
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for Voice Studio operations"});
      const body=await readBody(req);
      const result=url.pathname.endsWith("/reference")?app.voiceStudio.importReference(body):url.pathname.endsWith("/profile")?app.voiceStudio.updateProfile(body):await app.voiceStudio.preview(body);
      return send(res,responseStatus(result.status),result);
    }
    if (method === "POST" && url.pathname === "/api/creative/audio/generate") {
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as Record<string,unknown>;
      const result=await app.creativeStudio.audio.generate({scriptId:String(body.scriptId??""),provider:String(body.provider??""),voice:typeof body.voice==="string"?body.voice:undefined,language:typeof body.language==="string"?body.language:undefined,model:typeof body.model==="string"?body.model:undefined,voicePreset:typeof body.voicePreset==="string"?body.voicePreset:undefined,instructions:typeof body.instructions==="string"?body.instructions:undefined});return send(res,200,{data:result});}
    if (method === "POST" && url.pathname === "/api/creative/audio") {
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as Record<string,unknown>;const path=String(body.path??"");const inspection=app.localFiles.inspect(path,"audio");if(inspection.status!=="completed")return send(res,422,inspection);
      return send(res,200,{data:app.creativeStudio.audio.import({path:inspection.data!.path,title:typeof body.title==="string"?body.title:undefined,language:typeof body.language==="string"?body.language:undefined,scriptId:typeof body.scriptId==="string"?body.scriptId:undefined})});}
    const creativeAudio=/^\/api\/creative\/audio\/([a-z0-9-]+)(?:\/(waveform|analysis|transcribe|align|process|versions|export|approve|lock))?$/u.exec(url.pathname);
    if(creativeAudio){const [,id,action]=creativeAudio;if(method==="GET"){if(action==="waveform")return send(res,200,{data:app.creativeStudio.audio.waveform(id!)});if(action==="analysis")return send(res,200,{data:app.creativeStudio.audio.analyze(id!)});if(action==="versions")return send(res,200,{data:app.creativeStudio.audio.versions(id!)});if(action==="export")return send(res,200,{data:app.creativeStudio.audio.export(id!, (url.searchParams.get("format")??"wav") as "wav"|"mp3"|"flac")});return send(res,200,{data:app.creativeStudio.audio.get(id!)});}
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as Record<string,unknown>;
      if(action==="analysis")return send(res,200,{data:app.creativeStudio.audio.analyze(id!)});if(action==="transcribe")return send(res,200,{data:app.creativeStudio.audio.transcribe(id!,body as never)});if(action==="align")return send(res,200,{data:app.creativeStudio.audio.align(id!,typeof body.scriptId==="string"?body.scriptId:undefined)});
      if(action==="process")return send(res,200,{data:app.creativeStudio.audio.process(id!,String(body.preset??"original") as never,body.overrides as Record<string,unknown>|undefined)});
      if(action==="approve")return send(res,200,{data:app.creativeStudio.audio.approve(id!)});if(action==="lock")return send(res,200,{data:app.creativeStudio.audio.lock(id!,body.locked===true)});
      return send(res,405,{error:"Method not allowed"});}
    const creativeAudioContent=/^\/api\/creative\/audio\/([a-z0-9-]+)\/content$/u.exec(url.pathname);
    if(method==="GET"&&creativeAudioContent){
      const record=app.creativeStudio.audio.get(creativeAudioContent[1]!);if(!record)return send(res,404,{error:"Audio artifact not found"});
      const checked=app.localFiles.inspect(record.path,"audio");if(checked.status!=="completed"||!checked.data)return send(res,403,{error:"Audio path is not within authorized local roots"});
      const path=checked.data.path;const extension=extname(path).toLowerCase();const mime:Record<string,string>={".wav":"audio/wav",".mp3":"audio/mpeg",".m4a":"audio/mp4",".aac":"audio/aac",".flac":"audio/flac",".ogg":"audio/ogg"};const size=statSync(path).size;const range=req.headers.range;
      if(range){const match=/^bytes=(\d*)-(\d*)$/u.exec(range);if(!match)return send(res,416,{error:"Invalid byte range"});const start=match[1]?Number(match[1]):0;const end=match[2]?Math.min(Number(match[2]),size-1):size-1;if(start>=size||end<start){res.writeHead(416,{"Content-Range":`bytes */${size}`});return res.end();}res.writeHead(206,{"Content-Type":mime[extension]??"application/octet-stream","Accept-Ranges":"bytes","Content-Range":`bytes ${start}-${end}/${size}`,"Content-Length":end-start+1,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});createReadStream(path,{start,end}).pipe(res);return;}
      res.writeHead(200,{"Content-Type":mime[extension]??"application/octet-stream","Content-Length":size,"Accept-Ranges":"bytes","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});createReadStream(path).pipe(res);return;}
    if (method === "GET" && url.pathname === "/api/dashboard") return send(res, 200, {dashboard:app.project.dashboard(),batches:app.batches.list(),providers:app.providers.configuration()});
    if(method==="GET"&&url.pathname==="/api/production/quota-waits")return send(res,200,app.production.waitingQuotaRuns());
    if(method==="GET"&&url.pathname==="/api/general-settings")return send(res,200,app.generalSettings.get());
    const projectConfigurationRoute=/^\/api\/projects\/([a-z0-9-]+)\/configuration(?:\/reset)?$/u.exec(url.pathname);if(projectConfigurationRoute){const [,projectId]=projectConfigurationRoute;if(method==="GET"&&!url.pathname.endsWith("/reset")){const result=app.projectConfiguration.get(projectId!);return send(res,responseStatus(result.status),result);}if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for project configuration changes"});const body=await readBody(req) as Record<string,unknown>;const result=url.pathname.endsWith("/reset")&&method==="POST"?app.projectConfiguration.reset(projectId!,String(body.path??"")):method==="PUT"&&!url.pathname.endsWith("/reset")?app.projectConfiguration.update(projectId!,body):undefined;return result?send(res,responseStatus(result.status),result):send(res,405,{error:"Method not allowed"});}
    if(method==="POST"&&url.pathname==="/api/general-settings/resolve"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to resolve configuration scopes"});const body=await readBody(req) as {profileId?:string;profileVersion?:number;projectOverrides?:unknown};const result=app.generalSettings.resolveScopes(body);return send(res,responseStatus(result.status),result);}
    if(method==="PUT"&&url.pathname==="/api/general-settings"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for settings changes"});const result=app.generalSettings.update(await readBody(req));return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/general-settings/reset"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to reset settings"});return send(res,200,app.generalSettings.reset());}
    if(method==="GET"&&url.pathname==="/api/backups")return send(res,200,app.backups.list());
    if(method==="POST"&&url.pathname==="/api/backups"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to create a backup"});const result=app.backups.create();return send(res,responseStatus(result.status),result);}
    if(method==="GET"&&url.pathname==="/api/backups/retention")return send(res,200,app.backups.retention());
    if(method==="GET"&&url.pathname==="/api/backups/compare"){const left=url.searchParams.get("left")??"",right=url.searchParams.get("right")??"";const result=app.backups.compare(left,right);return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/backups/prune/preview"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to preview backup retention"});const body=await readBody(req) as {keepNewest?:number};return send(res,200,app.backups.previewPrune(Number(body.keepNewest)));}
    if(method==="POST"&&url.pathname==="/api/backups/prune"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to prune old backups"});const body=await readBody(req) as {keepNewest?:number;confirmed?:boolean};if(body.confirmed!==true)return send(res,409,{error:"Explicit confirmation is required before deleting old backups"});const result=app.backups.prune(Number(body.keepNewest),true);return send(res,responseStatus(result.status),result);}
    const backupRoute=/^\/api\/backups\/(backup-[A-Za-z0-9-]+)(?:\/(restore))?$/u.exec(url.pathname);if(backupRoute){const [,id,action]=backupRoute;if(method==="GET"&&!action){const result=app.backups.inspect(id!);return send(res,responseStatus(result.status),result);}if(method==="POST"&&action==="restore"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to restore a backup"});const body=await readBody(req) as {confirmed?:boolean};if(body.confirmed!==true)return send(res,409,{error:"Explicit confirmation is required for isolated restore"});const result=app.backups.restoreIsolated(id!);return send(res,responseStatus(result.status),result);}return send(res,405,{error:"Method not allowed"});}
    if (method === "GET" && url.pathname === "/api/capabilities") {const providers=app.providers.configuration();const providerData=providers.data;return send(res, 200, {production:app.production.capabilities(),providers:providerData?{...providers,data:{...providerData,
        voiceProfiles:activeRegistryItems("voice",providerData.voiceProfiles),configurableAudioProcessingPresets:activeRegistryItems("audio-processing",providerData.configurableAudioProcessingPresets)}}:providers,
      templates:app.templates.list(),videoTemplates:activeRegistryResponse("video",app.videoTemplates.list()),settings:app.generalSettings.get(),visualStyles:activeRegistryResponse("style",app.visualIntelligence.styles.list()),
      audioPresets:activeRegistryResponse("audio-processing",app.audio.processingPresets()),subtitlePresets:activeRegistryResponse("subtitle",app.subtitles.listPresets()),visualAssets:app.visualAssets.metadata()});}
    if(method==="GET"&&url.pathname==="/api/visual/models"){const endpoint=url.searchParams.get("endpoint")??undefined;const allowed=app.generalSettings.get().data?.comfyuiEndpoint;if(endpoint&&endpoint!==allowed)return send(res,403,{error:"Model discovery is limited to the configured ComfyUI endpoint"});return send(res,200,await app.visualIntelligence.models(endpoint));}
    if(method==="GET"&&url.pathname==="/api/visual/workflows"){const endpoint=url.searchParams.get("endpoint")??undefined;const allowed=app.generalSettings.get().data?.comfyuiEndpoint;if(endpoint&&endpoint!==allowed)return send(res,403,{error:"Workflow discovery is limited to the configured ComfyUI endpoint"});return send(res,200,await app.visualIntelligence.workflows(endpoint));}
    if(method==="GET"&&url.pathname==="/api/visual/workflows/preferences")return send(res,200,app.visualIntelligence.workflowRegistry.preferences());
    if(method==="PUT"&&url.pathname==="/api/visual/workflows/preferences"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to change workflow defaults"});const result=app.visualIntelligence.workflowRegistry.savePreferences(await readBody(req));return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/visual/workflows/import"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to import workflows"});const body=await readBody(req) as {path?:string;id?:string;name?:string};if(!body.path||!body.id||!body.name)return send(res,400,{error:"Workflow path, ID and name are required"});const checked=app.localFiles.inspect(body.path,"prompts");if(checked.status!=="completed"||!checked.data)return send(res,422,checked);const result=app.visualIntelligence.workflowRegistry.importOffline(checked.data.path,body.id,body.name);return send(res,responseStatus(result.status),result);}
    const workflowRegistryRoute=/^\/api\/visual\/workflows\/([a-z0-9-]+)\/(versions|export|validate|bindings)$/u.exec(url.pathname);if(workflowRegistryRoute){const [,id,action]=workflowRegistryRoute;if(method==="GET"&&action==="versions")return send(res,200,app.visualIntelligence.workflowRegistry.versions(id!));if(method==="GET"&&action==="export"){const result=app.visualIntelligence.workflowRegistry.export(id!,url.searchParams.has("version")?Number(url.searchParams.get("version")):undefined);return send(res,responseStatus(result.status),result);}if(method==="GET"&&action==="validate"){const result=app.visualIntelligence.workflowRegistry.validate(id!,url.searchParams.has("version")?Number(url.searchParams.get("version")):undefined);return send(res,responseStatus(result.status),result);}if(method==="POST"&&action==="bindings"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to edit workflow bindings"});const body=await readBody(req) as {version?:number;bindings?:unknown};if(!Number.isSafeInteger(body.version)||!body.bindings)return send(res,400,{error:"Workflow version and structured bindings are required"});const result=app.visualIntelligence.workflowRegistry.updateBindings(id!,body.version!,body.bindings);return send(res,responseStatus(result.status),result);}return send(res,405,{error:"Method not allowed"});}
    if(method==="GET"&&url.pathname==="/api/visual/hardware")return send(res,200,await app.visualIntelligence.hardware());
    if(method==="GET"&&url.pathname==="/api/visual/registry")return send(res,200,app.visualIntelligence.registry());
    if(method==="GET"&&url.pathname==="/api/visual/styles")return send(res,200,activeRegistryResponse("style",app.visualIntelligence.styles.list()));
    if(method==="GET"&&url.pathname==="/api/visual/quality-presets")return send(res,200,activeRegistryResponse("quality",app.visualIntelligence.qualityPresets.list()));
    if(method==="GET"&&url.pathname==="/api/visual/prompt-library")return send(res,200,app.visualLibrary.prompts.list(url.searchParams.get("query")??undefined));
    const promptVersions=/^\/api\/visual\/prompt-library\/([a-z0-9-]+)\/versions$/u.exec(url.pathname);if(method==="GET"&&promptVersions)return send(res,200,app.visualLibrary.prompts.versions(promptVersions[1]!));
    if(method==="POST"&&url.pathname==="/api/visual/prompt-library"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as never;const result=app.visualLibrary.prompts.save(body);return send(res,responseStatus(result.status),result);}
    const savedPromptAction=/^\/api\/visual\/prompt-library\/([a-z0-9-]+)\/(lock|unlock|delete)$/u.exec(url.pathname);if(savedPromptAction){if(method!=="POST")return send(res,405,{error:"Method not allowed"});if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const [,id,action]=savedPromptAction;const body=await readBody(req) as {confirm?:boolean};const result=action==="lock"?app.visualLibrary.prompts.lock(id!,true):action==="unlock"?app.visualLibrary.prompts.lock(id!,false):app.visualLibrary.prompts.remove(id!,body.confirm===true);return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/visual/art-direction"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as never;return send(res,200,app.visualIntelligence.artDirection(body));}
    if(method==="POST"&&url.pathname==="/api/visual/capacity"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as never;return send(res,200,app.visualIntelligence.benchmark.capacity(body));}
    if(method==="GET"&&url.pathname==="/api/visual/assets")return send(res,200,app.visualLibrary.list({query:url.searchParams.get("query")??undefined,source:(url.searchParams.get("source")??undefined) as "imported"|"generated"|"upscaled"|"derived"|undefined,projectId:url.searchParams.get("projectId")??undefined,approval:(url.searchParams.get("approval")??undefined) as "pending"|"approved"|"rejected"|"locked"|undefined,archived:url.searchParams.get("archived")==="true",limit:Number(url.searchParams.get("limit")??100),offset:Number(url.searchParams.get("offset")??0)}));
    if(method==="POST"&&url.pathname==="/api/visual/assets/import"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {path?:string;title?:string;tags?:string[];projectId?:string;sceneId?:string};if(!body.path)return send(res,400,{error:"Image path is required"});const checked=app.localFiles.inspect(body.path,"images");if(checked.status!=="completed"||!checked.data)return send(res,422,checked);const result=app.visualLibrary.import({...body,path:checked.data.path});return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/visual/standalone/generate"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for generation"});const body=await readBody(req) as Record<string,unknown>;delete body.endpoint;const controller=new AbortController();res.on("close",()=>{if(!res.writableEnded)controller.abort(new Error("Client disconnected"));});const result=await app.visualStudio.standalone.generate({...body,signal:controller.signal} as never);return send(res,responseStatus(result.status),result);}
    const visualAssetMatch=/^\/api\/visual\/assets\/([a-z0-9-]+)(?:\/(content|quality|approve|reject|lock|unlock|archive|restore|duplicate|thumbnail-rights))?$/u.exec(url.pathname);
    if(visualAssetMatch){const [,id,action]=visualAssetMatch;if(method==="GET"&&!action)return send(res,200,app.visualLibrary.get(id!));if(method==="GET"&&action==="quality"){const found=app.visualLibrary.get(id!);const item=found.data as {path:string}|undefined;if(!item)return send(res,404,{error:"Image not found"});const checked=app.localFiles.inspect(item.path,"images");if(checked.status!=="completed"||!checked.data)return send(res,403,{error:"Image path is outside authorized local roots"});return send(res,200,app.visualIntelligence.quality.validate(checked.data.path));}if(method==="GET"&&action==="content"){const found=app.visualLibrary.get(id!);const item=found.data as {path:string}|undefined;if(!found.data||!item)return send(res,404,{error:"Image not found"});const checked=app.localFiles.inspect(item.path,"images");if(checked.status!=="completed"||!checked.data)return send(res,403,{error:"Image path is outside authorized local roots"});const path=checked.data.path;const ext=extname(path).toLowerCase();const types:Record<string,string>={".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".bmp":"image/bmp",".tif":"image/tiff",".tiff":"image/tiff"};res.writeHead(200,{"Content-Type":types[ext]??"application/octet-stream","Content-Length":statSync(path).size,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});createReadStream(path).pipe(res);return;}
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as Record<string,unknown>;const result=action==="approve"?app.visualLibrary.update(id!,{approval:"approved"}):action==="reject"?app.visualLibrary.update(id!,{approval:"rejected"}):action==="lock"?app.visualLibrary.update(id!,{approval:"locked"}):action==="unlock"?app.visualLibrary.update(id!,{approval:"pending"}):action==="archive"?app.visualLibrary.archive(id!,true):action==="restore"?app.visualLibrary.archive(id!,false):action==="duplicate"?app.visualLibrary.duplicate(id!):action==="thumbnail-rights"&&method==="PUT"?app.visualLibrary.setThumbnailRights(id!,body.rights===null?null:body.rights):action?app.visualLibrary.remove(id!,body.confirm===true):method==="PATCH"?app.visualLibrary.update(id!,body as never):undefined;return result?send(res,responseStatus(result.status),result):send(res,405,{error:"Method not allowed"});}
    const visualProject=/^\/api\/visual\/projects\/([a-z0-9-]+)\/(prompts|prompt-import-preview|prompt-import|bible|bible-generate|bible-apply-template|candidates|candidate-generate)$/u.exec(url.pathname);
    if(visualProject){const [,projectId,action]=visualProject;if(method==="GET"){const result=action==="prompts"?app.visualPrompts.list(projectId!):action==="bible"?app.visualIntelligence.bible.get(projectId!):action==="candidates"?app.visualIntelligence.benchmark.report(projectId!):undefined;return result?send(res,200,result):send(res,405,{error:"Method not allowed"});}
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as Record<string,unknown>;
      if(action==="prompt-import-preview"||action==="prompt-import"){const file=String(body.file??"");const checked=app.localFiles.inspect(file,"prompts");if(checked.status!=="completed")return send(res,422,checked);const result=action==="prompt-import-preview"?app.visualPrompts.previewImport(projectId!,checked.data!.path,body.parsing as never):app.visualPrompts.import(projectId!,checked.data!.path,{parsing:body.parsing as never,policy:body.policy as never,replace:body.replace===true});return send(res,responseStatus(result.status),result);}
      if(action==="bible-generate")return send(res,200,app.visualIntelligence.bible.generate(projectId!,typeof body.styleId==="string"?body.styleId:undefined));
      if(action==="bible-apply-template"){if(method!=="POST")return send(res,405,{error:"Method not allowed"});const result=app.visualIntelligence.bibleTemplates.applyToProject(projectId!,String(body.templateId??""),Number(body.version));return send(res,responseStatus(result.status),result);}
      if(action==="bible")return method==="PUT"?send(res,200,app.visualIntelligence.bible.save(projectId!,body)):send(res,405,{error:"Method not allowed"});
      if(action==="candidate-generate")return send(res,200,await app.visualIntelligence.candidates.generate({...body,projectId:projectId!} as never));return send(res,405,{error:"Method not allowed"});}
    const projectPromptAction=/^\/api\/visual\/projects\/([a-z0-9-]+)\/prompts\/(edit|approve|reject|lock|unlock|reorder)$/u.exec(url.pathname);
    if(projectPromptAction){if(method!=="POST")return send(res,405,{error:"Method not allowed"});if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const [,projectId,action]=projectPromptAction;const body=await readBody(req) as Record<string,unknown>;const ids=Array.isArray(body.ids)?body.ids.map(String):[];const result=action==="edit"?app.visualPrompts.edit(projectId!,String(body.id??""),{positive:typeof body.positive==="string"?body.positive:undefined,negative:typeof body.negative==="string"?body.negative:undefined,generationSettings:body.generationSettings as Record<string,unknown>|undefined}):action==="approve"?app.visualPrompts.approve(projectId!,ids):action==="reject"?app.visualPrompts.reject(projectId!,ids):action==="lock"?app.visualPrompts.lock(projectId!,ids):action==="unlock"?app.visualPrompts.unlock(projectId!,ids):action==="reorder"?app.visualPrompts.reorder(projectId!,ids):undefined;return result?send(res,responseStatus(result.status),result):send(res,405,{error:"Unsupported prompt operation"});}
    if (method === "GET" && url.pathname === "/api/projects") return send(res, 200, app.project.catalog(url.searchParams.get("archived")==="true"));
    if(method==="GET"&&url.pathname==="/api/batches/errors"){const raw=Number(url.searchParams.get("limit")??50);const result=app.batches.errorHistory(Number.isSafeInteger(raw)?raw:50);return send(res,responseStatus(result.status),result);}
    if(method==="GET"&&url.pathname==="/api/batches/resources")return send(res,200,app.batches.resourceUsage());
    if (method === "GET" && url.pathname === "/api/batches") {
      const list = app.batches.list();
      const rows = (list.data as {id:string}[] | undefined)?.map(({id}) => app.batches.get(id).data) ?? [];
      return send(res, 200, { ...list, data: rows });
    }
    if(method==="POST"&&url.pathname==="/api/batches/audio/preflight"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});
      const body=await readBody(req) as {baseDirectory?:string;outputs?:string[];productionProfileId?:string;productionProfileVersion?:number};if(!body.baseDirectory)return send(res,400,{error:"Project directory is required"});
      const access=app.localFiles.browse(body.baseDirectory,"all");if(access.status!=="completed")return send(res,422,access);
      return send(res,200,app.batches.preflightAudio({baseDirectory:body.baseDirectory,directories:[body.baseDirectory],recursive:true,projectDirectories:true,
        defaults:{...(body.productionProfileId?{productionProfileId:body.productionProfileId,productionProfileVersion:body.productionProfileVersion}:{language:"pt"}),outputs:body.outputs?.length?body.outputs:["preview-video"],visualProvider:"comfyui",format:"youtube",approvalPolicy:"inherited",policy:"sequential"}}));
    }
    if(method==="POST"&&url.pathname==="/api/batches/audio/import"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});
      const body=await readBody(req) as {baseDirectory?:string;outputs?:string[];items?:{audio?:string}[];selectedProjectIds?:string[];productionProfileId?:string;productionProfileVersion?:number};if(!body.baseDirectory)return send(res,400,{error:"Project directory is required"});
      const access=app.localFiles.browse(body.baseDirectory,"all");if(access.status!=="completed")return send(res,422,access);
      for(const item of body.items??[]){if(!item.audio)return send(res,400,{error:"Every selected batch item must have an audio path"});const inspected=app.localFiles.inspect(item.audio,"audio");if(inspected.status!=="completed")return send(res,422,inspected);}
      const result=app.batches.importAudio({baseDirectory:body.baseDirectory,directories:[body.baseDirectory],recursive:true,projectDirectories:true,
        ...(body.items?{items:body.items}:{}),...(body.selectedProjectIds?{selectedProjectIds:body.selectedProjectIds}:{}),
        defaults:{...(body.productionProfileId?{productionProfileId:body.productionProfileId,productionProfileVersion:body.productionProfileVersion}:{language:"pt"}),outputs:body.outputs?.length?body.outputs:["preview-video"],visualProvider:"comfyui",format:"youtube",approvalPolicy:"inherited",policy:"sequential"}});
      return send(res,responseStatus(result.status),result);
    }
    if (method === "GET" && url.pathname === "/api/providers") {const result=app.providers.configuration();return send(res,200,result.data?{...result,data:{...result.data,voiceProfiles:activeRegistryItems("voice",result.data.voiceProfiles),configurableAudioProcessingPresets:activeRegistryItems("audio-processing",result.data.configurableAudioProcessingPresets)}}:result);}
    if(method==="GET"&&url.pathname==="/api/providers/ollama/models"){const endpoint=url.searchParams.get("endpoint")??undefined;const allowed=app.generalSettings.get().data?.ollamaEndpoint;if(endpoint&&endpoint!==allowed)return send(res,403,{error:"Ollama discovery is limited to the configured endpoint"});return send(res,200,await app.providers.ollamaModels(endpoint));}
    if(method==="GET"&&url.pathname==="/api/providers/llm/usage")return send(res,200,app.providers.llmUsage());
    if(method==="POST"&&url.pathname==="/api/providers/llm/models/discover"){const body=await readBody(req) as {provider?:unknown};if(body.provider!=="groq"&&body.provider!=="openrouter")return send(res,400,{error:"Choose groq or openrouter"});const result=await app.providers.discoverLlmModels(body.provider);return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/providers/check"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for provider checks"});const parsed=providerCheckRequest.safeParse(await readBody(req));if(!parsed.success)return send(res,400,{error:"Invalid provider-check scope",validationErrors:parsed.error.issues.map(({path,code,message})=>({path:path.join("."),code,message}))});const result=await app.providers.checkConnections(parsed.data.projectId,parsed.data.providerIds);return send(res,responseStatus(result.status),result);}
    if (method === "GET" && url.pathname === "/api/quota") return send(res, 200, app.quota.status());
    if(method==="GET"&&url.pathname==="/api/quota/configuration")return send(res,200,app.quota.configuration());
    if(method==="PUT"&&url.pathname==="/api/quota/configuration"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to change quota configuration"});
      const body=await readBody(req) as {model?:unknown;rpm?:unknown;tpm?:unknown;rpd?:unknown;batchSafetyMargin?:unknown};
      if(typeof body.model==="string"){
        if(typeof body.rpm!=="number"||typeof body.tpm!=="number"||typeof body.rpd!=="number")return send(res,400,{error:"Provide integer RPM, TPM and RPD limits for the exact model ID"});
        const result=app.quota.configureModel(body.model,{rpm:body.rpm,tpm:body.tpm,rpd:body.rpd});return send(res,responseStatus(result.status),result);
      }
      if(typeof body.batchSafetyMargin==="number"){const result=app.quota.configureSafetyMargin(body.batchSafetyMargin);return send(res,responseStatus(result.status),result);}
      return send(res,400,{error:"Provide model limits or a batch safety margin"});
    }
    if (method === "GET" && url.pathname === "/api/quota/usage") return send(res, 200, app.quota.usage(url.searchParams.get("scope")??undefined));
    if(method==="GET"&&url.pathname==="/api/quota/costs")return send(res,200,app.quota.costReport());
    if(method==="POST"&&url.pathname==="/api/quota/billing/import"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required to import billing data"});
      const body=await readBody(req) as {csv?:unknown;projectId?:unknown;confirmed?:unknown};
      if(body.confirmed!==true||typeof body.csv!=="string"||typeof body.projectId!=="string")return send(res,400,{error:"Select a billing CSV, provide the configured Google project ID and explicitly confirm the import"});
      const result=app.quota.importGoogleBillingCsv(body.csv,body.projectId);
      return send(res,responseStatus(result.status),result);
    }
    if(method==="POST"&&url.pathname==="/api/quota/reconcile"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for quota reconciliation"});const body=await readBody(req) as {model?:unknown;requests?:unknown;tokens?:unknown;reportedAt?:unknown};if(typeof body.model!=="string"||typeof body.requests!=="number"||typeof body.tokens!=="number"||(body.reportedAt!==undefined&&typeof body.reportedAt!=="string"))return send(res,400,{error:"Provide an exact model ID, request count, token count and optional ISO timestamp"});const result=app.quota.reconcileExternalUsage({model:body.model,requests:body.requests,tokens:body.tokens,...(typeof body.reportedAt==="string"?{reportedAt:body.reportedAt}:{})});return send(res,responseStatus(result.status),result);}
    if(method==="GET"&&url.pathname==="/api/subtitles/font")return send(res,200,app.subtitles.validateFont(url.searchParams.get("family")??""));
    const configRegistryMatch=/^\/api\/config-registries(?:\/(script|video|subtitle|style|quality|bible)(?:\/([a-z0-9-]+)(?:\/(duplicate|versions|archive|restore|revise-from-version))?)?)?$/u.exec(url.pathname);
    if(configRegistryMatch){
      const [,type,id,action]=configRegistryMatch;
      const list=()=>type==="subtitle"?app.subtitles.listPresets():type==="video"?app.videoTemplates.list():type==="style"?app.visualIntelligence.styles.list():type==="quality"?app.visualIntelligence.qualityPresets.list():type==="bible"?app.visualIntelligence.bibleTemplates.list():app.templates.list();
      const get=(key:string,version?:number)=>type==="subtitle"?app.subtitles.showPreset(key,version):type==="video"?app.videoTemplates.get(key,version):type==="style"?app.visualIntelligence.styles.get(key,version):type==="quality"?app.visualIntelligence.qualityPresets.get(key,version):type==="bible"?app.visualIntelligence.bibleTemplates.get(key,version):app.templates.get(key,version);
      if(method==="GET"&&!type)return send(res,200,{data:{script:app.templates.list(),video:app.videoTemplates.list(),subtitle:app.subtitles.listPresets(),style:app.visualIntelligence.styles.list().data,
        quality:app.visualIntelligence.qualityPresets.list().data,bible:app.visualIntelligence.bibleTemplates.list().data}});
      if(method==="GET"&&type&&!id){const archivedOnly=url.searchParams.get("archived")==="true";if(type==="script"){const records=app.templates.list({includeArchived:true});return send(res,responseStatus(records.status),{...records,data:records.data?.filter((item:{active?:boolean|number})=>Boolean(item.active)!==archivedOnly)});}const records=list();const filtered=app.configurationRegistries.filter(type,records.data??[],archivedOnly);return send(res,responseStatus(filtered.status),filtered);}
      if(method==="GET"&&id&&action==="versions"){
        const versions=type==="script"?app.templates.versions(id):type==="video"?app.videoTemplates.versions(id):type==="subtitle"?app.subtitles.versions(id):
          type==="style"?app.visualIntelligence.styles.versions(id):type==="quality"?app.visualIntelligence.qualityPresets.versions(id):
          {data:(app.visualIntelligence.bibleTemplates.list().data??[]).filter((item:{id:string})=>item.id===id).map((item:{version:number;createdAt:string})=>({version:item.version,createdAt:item.createdAt})).sort((a,b)=>b.version-a.version)};
        return send(res,200,versions);
      }
      if(method==="GET"&&id&&!action)return send(res,200,type==="script"?app.templates.get(id,url.searchParams.has("version")?Number(url.searchParams.get("version")):undefined,url.searchParams.get("archived")==="true"):get(id,url.searchParams.has("version")?Number(url.searchParams.get("version")):undefined));
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for configuration changes"});
      if(method==="POST"&&type&&!id){const body=await readBody(req);const result=type==="script"?app.templates.create(body):type==="video"?app.videoTemplates.create(body):type==="subtitle"?app.subtitles.createPreset(body as never):type==="style"?app.visualIntelligence.styles.save(body):type==="bible"?app.visualIntelligence.bibleTemplates.save(body):app.visualIntelligence.qualityPresets.save(body);return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&type&&id&&action==="duplicate"){const body=await readBody(req) as {id?:string;name?:string};if(!body.id)return send(res,400,{error:"A new registry ID is required"});const name=body.name??`${id} copy`;const result=type==="script"?app.templates.duplicate(id,body.id,name):type==="video"?app.videoTemplates.duplicate(id,body.id,name):type==="subtitle"?app.subtitles.duplicatePreset(id,body.id,name):type==="quality"?app.visualIntelligence.qualityPresets.duplicate(id,body.id,name):type==="bible"?app.visualIntelligence.bibleTemplates.duplicate(id,body.id,name):app.visualIntelligence.styles.duplicate(id,body.id,name);return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&type&&type!=="script"&&id&&action==="archive"){const result=app.configurationRegistries.setArchived(type,id,true);return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&type&&type!=="script"&&id&&action==="restore"){const result=app.configurationRegistries.setArchived(type,id,false);return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&type==="script"&&id&&action==="archive"){const result=app.templates.delete(id);return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&type==="script"&&id&&action==="restore"){const result=app.templates.restore(id);return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&type==="script"&&id&&action==="revise-from-version"){const body=await readBody(req) as {version?:number};if(!Number.isInteger(body.version)||Number(body.version)<1)return send(res,400,{error:"A positive historical template version is required"});const result=app.templates.reviseFromVersion(id,Number(body.version));return send(res,responseStatus(result.status),result);}
      if(method==="PUT"&&type&&id){const body=await readBody(req);const result=type==="script"?app.templates.update(id,body):type==="video"?app.videoTemplates.update(id,body):type==="subtitle"?app.subtitles.updatePreset(id,body as never):type==="style"?app.visualIntelligence.styles.save({...app.visualIntelligence.styles.get(id).data as object,...body as object,id}):type==="bible"?app.visualIntelligence.bibleTemplates.save({...app.visualIntelligence.bibleTemplates.get(id).data as object,...body as object,id}):app.visualIntelligence.qualityPresets.save({...app.visualIntelligence.qualityPresets.get(id).data as object,...body as object,id});return send(res,responseStatus(result.status),result);}
      return send(res,405,{error:"Unsupported configuration registry operation"});
    }
    const audioRegistryMatch=/^\/api\/config-registries\/(voice|audio-processing)(?:\/([a-z0-9-]+)(?:\/(duplicate|versions|archive|restore))?)?$/u.exec(url.pathname);
    if(audioRegistryMatch){const [,kind,id,action]=audioRegistryMatch;const list=()=>kind==="voice"?app.audioConfiguration.voices():app.audioConfiguration.processingPresets();
      if(method==="GET"&&!id){const records=list();const filtered=app.configurationRegistries.filter(kind,records.data??[],url.searchParams.get("archived")==="true");return send(res,responseStatus(filtered.status),filtered);}
      if(method==="GET"&&id&&action==="versions")return send(res,200,kind==="voice"?app.audioConfiguration.voiceVersions(id):app.audioConfiguration.processingPresetVersions(id));
      if(method==="GET"&&id&&!action)return send(res,200,kind==="voice"?app.audioConfiguration.voice(id,url.searchParams.has("version")?Number(url.searchParams.get("version")):undefined):app.audioConfiguration.processingPresets().data?.find((item:{id:string})=>item.id===id)??null);
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for configuration changes"});
      if(method==="POST"&&id&&(action==="archive"||action==="restore")){const result=app.configurationRegistries.setArchived(kind,id,action==="archive");return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&!id){const body=await readBody(req);const result=kind==="voice"?app.audioConfiguration.saveVoice(body):app.audioConfiguration.saveProcessingPreset(body);return send(res,responseStatus(result.status),result);}
      if(method==="PUT"&&id){const body=await readBody(req) as Record<string,unknown>;const current=kind==="voice"?app.audioConfiguration.voice(id).data:app.audioConfiguration.processingPresets().data?.find((item:{id:string})=>item.id===id);if(!current)return send(res,404,{error:"Configuration registry item not found"});const result=kind==="voice"?app.audioConfiguration.saveVoice({...current,...body,id}):app.audioConfiguration.saveProcessingPreset({...current,...body,id});return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&id&&action==="duplicate"){const body=await readBody(req) as {id?:string;name?:string};if(!body.id)return send(res,400,{error:"A new registry ID is required"});const result=kind==="voice"?app.audioConfiguration.duplicateVoice(id,body.id,body.name):app.audioConfiguration.duplicateProcessingPreset(id,body.id,body.name);return send(res,responseStatus(result.status),result);}
      return send(res,405,{error:"Unsupported audio registry operation"});}
    const youtubeRegistry=/^\/api\/config-registries\/(youtube-description|thumbnail-template)(?:\/([a-z0-9-]+)(?:\/(versions|duplicate|archive|restore))?)?$/u.exec(url.pathname);
    if(youtubeRegistry){const [,kind,id,action]=youtubeRegistry;const descriptions=kind==="youtube-description";const list=()=>descriptions?app.youtubeConfiguration.descriptions():app.youtubeConfiguration.thumbnails();
      if(method==="GET"&&!id){const records=list();const filtered=app.configurationRegistries.filter(kind,records.data??[],url.searchParams.get("archived")==="true");return send(res,responseStatus(filtered.status),filtered);}
      if(method==="GET"&&id&&action==="versions")return send(res,200,descriptions?app.youtubeConfiguration.descriptionVersions(id):app.youtubeConfiguration.thumbnailVersions(id));
      if(method==="GET"&&id){const version=url.searchParams.has("version")?Number(url.searchParams.get("version")):undefined;return send(res,200,descriptions?app.youtubeConfiguration.description(id,version):app.youtubeConfiguration.thumbnail(id,version));}
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for configuration changes"});
      if(method==="POST"&&id&&(action==="archive"||action==="restore")){const result=app.configurationRegistries.setArchived(kind,id,action==="archive");return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&!id){const body=await readBody(req);const result=descriptions?app.youtubeConfiguration.saveDescription(body):app.youtubeConfiguration.saveThumbnail(body);return send(res,responseStatus(result.status),result);}
      if(method==="POST"&&id&&action==="duplicate"){const body=await readBody(req) as {id?:string;name?:string};if(!body.id)return send(res,400,{error:"A new registry ID is required"});const result=descriptions?app.youtubeConfiguration.duplicateDescription(id,body.id,body.name):app.youtubeConfiguration.duplicateThumbnail(id,body.id,body.name);return send(res,responseStatus(result.status),result);}
      if(method==="PUT"&&id){const body=await readBody(req) as Record<string,unknown>;const current=descriptions?app.youtubeConfiguration.description(id).data:app.youtubeConfiguration.thumbnail(id).data;if(!current)return send(res,404,{error:"Configuration registry item not found"});const result=descriptions?app.youtubeConfiguration.saveDescription({...current,...body,id}):app.youtubeConfiguration.saveThumbnail({...current,...body,id});return send(res,responseStatus(result.status),result);}
      return send(res,405,{error:"Unsupported YouTube registry operation"});}
    if(method==="GET"&&url.pathname==="/api/production-profiles")return send(res,200,app.productionProfiles.list({includeArchived:url.searchParams.get("archived")==="true",query:url.searchParams.get("query")??undefined}));
    if(method==="POST"&&url.pathname==="/api/production-profiles/preview-workspace"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for workspace impact preview"});const body=await readBody(req) as {profileId?:string;version?:number};if(!body.profileId)return send(res,400,{error:"Production Profile ID is required"});const result=app.configurationImpact.previewProfileAcrossProjects(body.profileId,body.version);return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/production-profiles/resolve"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as {config?:unknown;profileId?:string};if(!body.profileId)return send(res,400,{error:"Profile ID is required"});const result=app.productionProfiles.resolve(body.config,body.profileId);return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/production-profiles/preview-project"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as {projectId?:string;profileId?:string;version?:number};if(!body.projectId||!body.profileId)return send(res,400,{error:"Project and profile IDs are required"});const result=app.productionProfiles.previewProject(body.projectId,body.profileId,body.version);return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/production-profiles/apply-project"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as {projectId?:string;profileId?:string;version?:number;confirmed?:boolean};if(!body.projectId||!body.profileId)return send(res,400,{error:"Project and profile IDs are required"});const result=app.productionProfiles.applyProject(body.projectId,body.profileId,body.version,body.confirmed===true);return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/production-profiles/from-project"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as {projectId?:string;id?:string;name?:string;category?:"commentary"|"documentary"|"imported-media"|"automated"|"script"|"thumbnail"|"short-form"|"custom"};if(!body.projectId||!body.id||!body.name)return send(res,400,{error:"Project ID, profile ID and profile name are required"});const result=app.productionProfiles.saveFromProject(body.projectId,{id:body.id,name:body.name,category:body.category});return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/production-profiles/bundle/preview"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const result=app.productionProfiles.previewBundle(await readBody(req));return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/production-profiles/bundle/import"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as {bundle?:unknown;newId?:string;confirmed?:boolean};const result=app.productionProfiles.importBundle(body.bundle,body.newId,body.confirmed===true);return send(res,responseStatus(result.status),result);}
    if(method==="POST"&&url.pathname==="/api/production-profiles"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const result=app.productionProfiles.create(await readBody(req));return send(res,responseStatus(result.status),result);}
    const profileRoute=/^\/api\/production-profiles\/([a-z0-9-]+)(?:\/(versions|export|bundle|duplicate|archive|restore))?$/u.exec(url.pathname);
    if(profileRoute){const [,id,action]=profileRoute;if(method==="GET"&&!action)return send(res,200,app.productionProfiles.get(id!,url.searchParams.has("version")?Number(url.searchParams.get("version")):undefined));if(method==="GET"&&action==="versions")return send(res,200,app.productionProfiles.versions(id!));if(method==="GET"&&action==="export")return send(res,200,app.productionProfiles.export(id!));if(method==="GET"&&action==="bundle"){const result=app.productionProfiles.bundle(id!);return result.status==="completed"?send(res,200,result.data):send(res,responseStatus(result.status),result);}if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as Record<string,unknown>;const result=action==="duplicate"?app.productionProfiles.duplicate(id!,String(body.id??""),String(body.name??"Copy")):action==="archive"?app.productionProfiles.archive(id!,false):action==="restore"?app.productionProfiles.archive(id!,true):method==="PUT"?app.productionProfiles.update(id!,body):undefined;return result?send(res,responseStatus(result.status),result):send(res,405,{error:"Method not allowed"});}
    if (method === "GET" && url.pathname === "/api/files") return send(res, 200, app.localFiles.browse(url.searchParams.get("path")??undefined,(url.searchParams.get("filter")??"all") as "all"|"audio"|"images"|"script"|"prompts"|"video"));
    if(method==="GET"&&url.pathname==="/api/files/read-text"){const path=url.searchParams.get("path");if(!path)return send(res,400,{error:"File path is required"});const filter=url.searchParams.get("filter")==="prompts"?"prompts":"script";const result=app.localFiles.readText(path,filter);return send(res,responseStatus(result.status),result);}
    if(method==="GET"&&url.pathname==="/api/files/audio"){const path=url.searchParams.get("path");if(!path)return send(res,400,{error:"File path is required"});const inspection=app.localFiles.inspect(path,"audio");if(inspection.status!=="completed"||!inspection.data)return send(res,422,inspection);const file=inspection.data.path;const size=statSync(file).size;const range=req.headers.range;const mime:Record<string,string>={".wav":"audio/wav",".mp3":"audio/mpeg",".m4a":"audio/mp4",".aac":"audio/aac",".flac":"audio/flac",".ogg":"audio/ogg"};const type=mime[extname(file).toLowerCase()]??"application/octet-stream";
      if(range){const match=/^bytes=(\d*)-(\d*)$/u.exec(range);if(!match)return send(res,416,{error:"Invalid byte range"});const start=match[1]?Number(match[1]):0;const end=match[2]?Math.min(Number(match[2]),size-1):size-1;if(start>=size||end<start){res.writeHead(416,{"Content-Range":`bytes */${size}`});return res.end();}res.writeHead(206,{"Content-Type":type,"Accept-Ranges":"bytes","Content-Range":`bytes ${start}-${end}/${size}`,"Content-Length":end-start+1,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});createReadStream(file,{start,end}).pipe(res);return;}
      res.writeHead(200,{"Content-Type":type,"Accept-Ranges":"bytes","Content-Length":size,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});createReadStream(file).pipe(res);return;}
    if(method==="GET"&&url.pathname==="/api/files/video"){const path=url.searchParams.get("path");if(!path)return send(res,400,{error:"File path is required"});const inspection=app.localFiles.inspect(path,"video");if(inspection.status!=="completed"||!inspection.data)return send(res,422,inspection);const file=inspection.data.path;const size=statSync(file).size;const range=req.headers.range;const mime:Record<string,string>={".mp4":"video/mp4",".mov":"video/quicktime",".webm":"video/webm",".mkv":"video/x-matroska",".avi":"video/x-msvideo",".m4v":"video/x-m4v"};const type=mime[extname(file).toLowerCase()]??"application/octet-stream";
      if(range){const match=/^bytes=(\d*)-(\d*)$/u.exec(range);if(!match)return send(res,416,{error:"Invalid byte range"});const start=match[1]?Number(match[1]):0;const end=match[2]?Math.min(Number(match[2]),size-1):size-1;if(start>=size||end<start){res.writeHead(416,{"Content-Range":`bytes */${size}`});return res.end();}res.writeHead(206,{"Content-Type":type,"Accept-Ranges":"bytes","Content-Range":`bytes ${start}-${end}/${size}`,"Content-Length":end-start+1,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});createReadStream(file,{start,end}).pipe(res);return;}
      res.writeHead(200,{"Content-Type":type,"Accept-Ranges":"bytes","Content-Length":size,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});createReadStream(file).pipe(res);return;}
    if (method === "POST" && url.pathname === "/api/files/inspect") {if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as {path?:string;filter?:"all"|"audio"|"images"|"script"|"prompts"|"video"};if(!body.path)return send(res,400,{error:"File path is required"});return send(res,200,app.localFiles.inspect(body.path,body.filter));}
    if(method==="POST"&&url.pathname==="/api/silence-editor/analyze"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});
      const result=await app.silenceEditor.analyze(await readBody(req));return send(res,responseStatus(result.status),result);
    }
    if(method==="POST"&&url.pathname==="/api/silence-editor/remove"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});
      const result=await app.silenceEditor.remove(await readBody(req));return send(res,responseStatus(result.status),result);
    }
    if (method === "GET" && url.pathname === "/api/drafts") return send(res,200,app.project.drafts.list());
    if (method === "GET" && url.pathname.startsWith("/api/drafts/")) return send(res,200,app.project.drafts.get(url.pathname.slice("/api/drafts/".length)));
    if (method === "POST" && url.pathname === "/api/drafts") {if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const result=app.project.drafts.save(await readBody(req));return send(res,responseStatus(result.status),result);}
    if (method === "DELETE" && url.pathname.startsWith("/api/drafts/")) {if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});return send(res,200,app.project.drafts.remove(url.pathname.slice("/api/drafts/".length)));}
    if(method==="POST"&&url.pathname==="/api/local-media/validate"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});
      const body=await readBody(req) as {file?:string};
      if(!body.file)return send(res,400,{error:"Manifest required"});
      const inspected=app.localFiles.inspect(body.file,"all");
      if(inspected.status!=="completed")return send(res,422,inspected);
      const result=app.production.localMedia.validate(body.file);return send(res,responseStatus(result.status),result);
    }
    if(method==="POST"&&url.pathname==="/api/local-media/inspect-config"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});
      const body=await readBody(req) as {config?:unknown};if(!body.config)return send(res,400,{error:"Local production configuration is required"});
      const parsed=app.production.localMedia.schema.safeParse(body.config);if(!parsed.success)return send(res,422,{status:"blocked",validationErrors:parsed.error.issues.map(issue=>({path:issue.path.join("."),code:issue.code,message:issue.message}))});
      const result=app.production.localMedia.inspectConfig(parsed.data);return send(res,responseStatus(result.status),result);
    }
    if(method==="POST"&&url.pathname==="/api/local-media/align-script"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as {presenterVideo?:string;scriptFile?:string;scriptText?:string;language?:"auto"|"pt"|"en"|"es"};if(!body.presenterVideo)return send(res,400,{error:"Presenter video is required"});if(body.scriptFile){const checked=app.localFiles.inspect(body.scriptFile,"script");if(checked.status!=="completed")return send(res,422,checked);}const result=app.production.localMedia.alignScript({presenterVideo:body.presenterVideo,...(body.scriptFile?{scriptFile:body.scriptFile}:{}),...(body.scriptText?{scriptText:body.scriptText}:{}),language:body.language??"auto"});return send(res,responseStatus(result.status),result);}
    const presenterDirectionRoute=/^\/api\/local-media\/direction-revisions\/([a-z0-9-]+)$/u.exec(url.pathname);
    if(presenterDirectionRoute){const projectId=presenterDirectionRoute[1]!;if(method==="GET")return send(res,200,{data:app.production.localMedia.listDirection(projectId)});if(method==="POST"){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {direction?:unknown;parent?:string};try{return send(res,200,{data:app.production.localMedia.saveDirection(projectId,body.direction,{...(body.parent?{parent:body.parent}:{})})});}catch(error){return send(res,422,{error:error instanceof Error?error.message:"Could not save direction"});}}return send(res,405,{error:"Method not allowed"});}
    if(method==="POST"&&url.pathname==="/api/production/preflight"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required"});const body=await readBody(req) as {config?:unknown;profileId?:string;outputs?:unknown;inputs?:unknown;format?:"youtube"|"shorts"};
      const pinned=app.productionProfiles.pin(body.config,body.profileId);if(!pinned.data||pinned.status!=="completed")return send(res,422,pinned);const audioResolved=app.audioConfiguration.resolveForProduction(pinned.data);if(!audioResolved.data||audioResolved.status!=="completed")return send(res,422,audioResolved);const checked=app.project.prepare(audioResolved.data);if(!checked.data||checked.status!=="completed")return send(res,422,checked);
      if(!Array.isArray(body.outputs)||body.outputs.length===0||body.outputs.some((value)=>!outputTargetSchema.safeParse(value).success))return send(res,400,{error:"Choose at least one supported output target"});
      if(body.format!==undefined&&body.format!=="youtube"&&body.format!=="shorts")return send(res,400,{error:"Unsupported output format"});
      if(checked.data.localProduction){const inspected=app.production.localMedia.inspectConfig(checked.data.localProduction);if(inspected.status!=="completed")return send(res,422,inspected);}
      const inputs={...((body.inputs??{}) as Record<string,unknown>)};const manualPrompts=typeof inputs.manualVisualPrompts==="string"&&Boolean(inputs.manualVisualPrompts.trim());delete inputs.manualVisualPrompts;
      const pathInputs=["script","audio","storyboard","assets","visualPrompts","visualManifestPath"];
      for(const key of pathInputs)if(typeof inputs[key]==="string"){const kind=key==="audio"?"audio":key==="script"||key==="storyboard"?"script":key==="visualPrompts"?"prompts":"all";const inspected=app.localFiles.inspect(inputs[key] as string,kind);if(inspected.status!=="completed")return send(res,422,inspected);}
      for(const file of Array.isArray(inputs.imageFiles)?inputs.imageFiles:[]){const inspected=app.localFiles.inspect(String(file),"images");if(inspected.status!=="completed")return send(res,422,inspected);}
      for(const directory of Array.isArray(inputs.imageDirectories)?inputs.imageDirectories:[]){const inspected=app.localFiles.browse(String(directory),"images");if(inspected.status!=="completed")return send(res,422,inspected);}
      if(manualPrompts)inputs.visualPrompts="inline:visual-prompts";
      return send(res,200,app.production.plan(checked.data,body.outputs as import("../production/phase2/planning.ts").OutputTarget[],inputs as import("../production/phase2/planning.ts").ProductionInputs));
    }
    if(method==="POST"&&url.pathname==="/api/production/start"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});
      const body=await readBody(req) as {config?:unknown;profileId?:string;outputs?:unknown;inputs?:Record<string,unknown>;policy?:"save-draft"|"direct-final"|"preview-approval"|"queue";format?:"youtube"|"shorts"};
      const pinned=app.productionProfiles.pin(body.config,body.profileId);if(!pinned.data||pinned.status!=="completed")return send(res,422,pinned);const audioResolved=app.audioConfiguration.resolveForProduction(pinned.data);if(!audioResolved.data||audioResolved.status!=="completed")return send(res,422,audioResolved);const checked=app.project.prepare(audioResolved.data);if(!checked.data||checked.status!=="completed")return send(res,422,checked);
      if(checked.data.localProduction){const inspected=app.production.localMedia.inspectConfig(checked.data.localProduction);if(inspected.status!=="completed")return send(res,422,inspected);}
      if(!Array.isArray(body.outputs)||body.outputs.length===0||body.outputs.some((value)=>!outputTargetSchema.safeParse(value).success))return send(res,400,{error:"Choose at least one supported output target"});
      if(body.format!==undefined&&body.format!=="youtube"&&body.format!=="shorts")return send(res,400,{error:"Unsupported output format"});
      const policy=body.policy??"preview-approval";if(!["save-draft","direct-final","preview-approval","queue"].includes(policy))return send(res,400,{error:"Unsupported production policy"});
      const inputs=body.inputs??{};const manualPrompts=typeof inputs.manualVisualPrompts==="string"?String(inputs.manualVisualPrompts):"";delete inputs.manualVisualPrompts;
      const pathInputs=["script","audio","storyboard","assets","visualPrompts","visualManifestPath"];
      for(const key of pathInputs)if(typeof inputs[key]==="string"){const kind=key==="audio"?"audio":key==="script"||key==="storyboard"?"script":key==="visualPrompts"?"prompts":"all";const validation=app.localFiles.inspect(inputs[key] as string,kind);if(validation.status!=="completed")return send(res,422,validation);}
      for(const key of ["imageFiles"])if(Array.isArray(inputs[key]))for(const file of inputs[key] as string[]){const validation=app.localFiles.inspect(file,"images");if(validation.status!=="completed")return send(res,422,validation);}
      for(const key of ["imageDirectories"])if(Array.isArray(inputs[key]))for(const directory of inputs[key] as string[]){const validation=app.localFiles.browse(directory,"images");if(validation.status!=="completed")return send(res,422,validation);}
      const config=structuredClone(checked.data);if(policy==="direct-final")config.renderAuthorization="authorized-direct-final";
      if(app.project.list().data?.some((project)=>project.id===config.id))return send(res,409,{error:`Project already exists: ${config.id}`,action:"open-existing-project"});
      const planInputs={...inputs,...(manualPrompts.trim()?{visualPrompts:"inline:visual-prompts"}:{})};
      const validation=app.production.plan(config,body.outputs as import("../production/phase2/planning.ts").OutputTarget[],planInputs as import("../production/phase2/planning.ts").ProductionInputs);
      if(policy!=="save-draft"&&(validation.status!=="completed"||validation.blockingIssues.length))return send(res,422,validation);
      const created=app.project.create(config);if(!created.data)return send(res,422,created);
      const input={...inputs} as {script?:string;audio?:string;visualPrompts?:string;storyboard?:string;assets?:string;imageFiles?:string[];imageDirectories?:string[];visualManifestPath?:string;text?:string;visualAssetPolicy?:string;visualOrdering?:string;visualPromptPolicy?:string};
      if(typeof input.text==="string"){const saved=app.project.saveInlineInput(config.id,"script",input.text);if(!saved.data)return send(res,422,saved);input.script=saved.data.path;delete input.text;}
      if(manualPrompts.trim()){const saved=app.project.saveInlineInput(config.id,"visualPrompts",manualPrompts);if(!saved.data)return send(res,422,saved);input.visualPrompts=saved.data.path;input.visualPromptPolicy="Manual";}
      if(policy==="save-draft")return send(res,200,{status:"completed",data:{projectId:config.id,policy,plan:validation.data},warnings:["Projeto salvo sem iniciar etapas de produção."],blockingIssues:[],availableActions:["open-project","edit-project"],generatedOutputs:[],estimatedResourceConsumption:[]});
      const outputList=body.outputs as import("../production/phase2/planning.ts").OutputTarget[];const batchId=newBatchId();const jobId=`${batchId}-job-1`;const format=body.format??(config.videoTemplate.templateId==="shorts"?"shorts" as const:"youtube" as const);
      const job={id:jobId,batchId,projectId:config.id,topic:config.topic,outputs:outputList,format,priority:0,
        approvalPolicy:"inherited" as const,approvalStages:[] as ("script"|"voice"|"storyboard"|"preview")[],completedOutputs:[] as import("../production/phase2/planning.ts").OutputTarget[],config:created.data.config,input,
        fingerprint:batchFingerprint({config:created.data.config,outputs:outputList,inputs})};
      const queued=app.batches.create({outputs:outputList,format:job.format,approvalPolicy:"inherited",policy:"sequential"},[job],batchId,policy!=="queue");
      if(queued.status!=="completed")return send(res,422,queued);
      if(policy!=="queue")startBatchProduction(batchId);
      return send(res,202,{status:"accepted",data:{projectId:config.id,batchId,jobId,policy,plan:validation.data},warnings:validation.warnings,blockingIssues:[],availableActions:["open-project","open-queue"],generatedOutputs:[],estimatedResourceConsumption:validation.estimatedResourceConsumption});
    }
    if (method === "POST" && url.pathname === "/api/projects") {
      if (!origin || !allowedOrigins.has(origin)) return send(res, 403, { error: "A trusted local origin is required for changes" });
      const result = app.project.create(await readBody(req));
      const data = result.data as {config?:unknown}|undefined;
      return send(res, responseStatus(result.status), { ...result, data: data?.config ?? result.data });
    }
    const projectAction=/^\/api\/projects\/([a-z0-9-]+)\/(rename|duplicate|archive|restore|summary)$/u.exec(url.pathname);
    if(projectAction){const [,id,action]=projectAction;if(method==="GET"&&action==="summary"){const result=app.project.catalog(true);return send(res,200,{...result,data:(result.data??[]).find((item)=>item.id===id)});}
      if(method!=="POST"||action==="summary")return send(res,405,{error:"Method not allowed"});if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {topic?:string;newId?:string;archived?:boolean};
      const result=action==="rename"?app.project.rename(id,body.topic??""):action==="duplicate"?app.project.duplicate(id,body.newId??"",body.topic):app.project.archive(id,action==="restore"?false:true);return send(res,responseStatus(result.status),result);}
    const projectDelete=/^\/api\/projects\/([a-z0-9-]+)$/u.exec(url.pathname);
    if(method==="DELETE"&&projectDelete){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {confirm?:boolean};const result=app.project.deleteMetadata(projectDelete[1]!,body.confirm===true);return send(res,responseStatus(result.status),result);}
    const batchRun=/^\/api\/batches\/([a-z0-9-]+)\/run$/u.exec(url.pathname);
    if(method==="POST"&&batchRun){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});
      try{const batch=app.batches.get(batchRun[1]!).data;if(batch?.paused)return send(res,409,{error:"Resume the paused batch before starting it."});
        startBatchProduction(batchRun[1]!);return send(res,202,{status:"accepted",data:{batchId:batchRun[1],state:"Running"}});
      }catch(error){return send(res,404,{error:error instanceof Error?error.message:"Batch not found"});}}
    const repairModel=/^\/api\/batches\/([a-z0-9-]+)\/jobs\/([a-z0-9-]+)\/repair-ollama-model$/u.exec(url.pathname);
    if(method==="POST"&&repairModel){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});
      const body=await readBody(req) as {model?:string};if(typeof body.model!=="string"||body.model.length>180)return send(res,400,{error:"An installed model is required"});
      const result=await app.batches.repairOllamaModel(repairModel[1]!,repairModel[2]!,body.model);return send(res,responseStatus(result.status),result);}
    const repairScript=/^\/api\/batches\/([a-z0-9-]+)\/jobs\/([a-z0-9-]+)\/repair-script$/u.exec(url.pathname);
    if(method==="POST"&&repairScript){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});
      const result=app.batches.repairScript(repairScript[1]!,repairScript[2]!,await readBody(req));return send(res,responseStatus(result.status),result);}
    const shorterScriptApproval=/^\/api\/batches\/([a-z0-9-]+)\/jobs\/([a-z0-9-]+)\/accept-shorter-script$/u.exec(url.pathname);
    if(method==="POST"&&shorterScriptApproval){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});
      const result=app.batches.acceptShorterScript(shorterScriptApproval[1]!,shorterScriptApproval[2]!);return send(res,responseStatus(result.status),result);}
    const prepareJobRetry=/^\/api\/batches\/([a-z0-9-]+)\/jobs\/([a-z0-9-]+)\/prepare-retry$/u.exec(url.pathname);
    if(method==="POST"&&prepareJobRetry){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});
      const result=app.batches.prepareRetry(prepareJobRetry[1]!,prepareJobRetry[2]!);return send(res,responseStatus(result.status),result);}
    const batchRetryCancelled=/^\/api\/batches\/([a-z0-9-]+)\/retry-cancelled$/u.exec(url.pathname);
    if(method==="POST"&&batchRetryCancelled){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});
      const body=await readBody(req) as {jobId?:string};if(!body.jobId)return send(res,400,{error:"A cancelled jobId is required"});
      const result=app.batches.retryCancelled(batchRetryCancelled[1]!,body.jobId);if(result.status==="completed")startBatchProduction(batchRetryCancelled[1]!);return send(res,responseStatus(result.status),result);}
    const batchRetry=/^\/api\/batches\/([a-z0-9-]+)\/retry-failed$/u.exec(url.pathname);
    if(method==="POST"&&batchRetry){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const body=await readBody(req) as {jobId?:string};const result=app.batches.retryFailed(batchRetry[1]!,body.jobId);if(result.status==="completed")startBatchProduction(batchRetry[1]!);return send(res,responseStatus(result.status),result);}
    const batchControl=/^\/api\/batches\/([a-z0-9-]+)\/(pause|resume|cancel|approve)$/u.exec(url.pathname);
    if(method==="POST"&&batchControl){if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});const [,id,action]=batchControl;const body=await readBody(req) as {jobId?:string;reviewer?:string};
      const result=action==="pause"?app.batches.pause(id!):action==="resume"?app.batches.resume(id!):action==="cancel"?app.batches.cancel(id!,body.jobId):app.batches.approve(id!,body.jobId??"",body.reviewer);
      if(action==="resume"&&result.status==="completed")startBatchProduction(id!);
      if(action==="approve"&&result.status==="completed"){
        const batch=app.batches.get(id!).data as {state?:string;autoStart?:boolean;paused?:boolean}|undefined;
        if(batch?.state==="Ready"&&batch.autoStart&&!batch.paused)startBatchProduction(id!);
      }
      return send(res,responseStatus(result.status),result);}
    const projectMatch = /^\/api\/projects\/([a-z0-9-]+)$/u.exec(url.pathname);
    if (method === "GET" && projectMatch) return send(res, 200, app.project.get(projectMatch[1]!));
    const timelineStudioMatch=/^\/api\/projects\/([a-z0-9-]+)\/timeline-studio$/u.exec(url.pathname);
    if(timelineStudioMatch&&method==="GET")return send(res,200,app.timelineStudio.get(timelineStudioMatch[1]!));
    if(timelineStudioMatch&&method==="PUT"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for changes"});
      const saved=app.timelineStudio.save(timelineStudioMatch[1]!,await readBody(req));return send(res,responseStatus(saved.status),saved);
    }
    const studioGenerate=/^\/api\/projects\/([a-z0-9-]+)\/studio-generate$/u.exec(url.pathname);
    if(studioGenerate&&method==="POST"){
      if(!origin||!allowedOrigins.has(origin))return send(res,403,{error:"A trusted local origin is required for generation"});
      const body=await readBody(req) as {outputs?:string[];descriptionTemplateId?:string;descriptionTemplateVersion?:number;thumbnailTemplateId?:string;thumbnailTemplateVersion?:number;thumbnailReferenceAssetIds?:string[];channelProfileId?:string;channelProfileVersion?:number;shareChannelProfile?:boolean};const allowed=new Set(["thumbnail","youtube-titles","youtube-metadata"]);
      const outputs=[...new Set(body.outputs??[])];if(!outputs.length||outputs.some(output=>!allowed.has(output)))return send(res,400,{error:"Choose thumbnail, YouTube titles or YouTube metadata outputs"});
      const project=app.project.get(studioGenerate[1]!);if(!project.data)return send(res,404,project);
      const selected=app.youtubeConfiguration.applyToConfig(project.data as import("../production/phase2/config.ts").Config,{
        ...(body.descriptionTemplateId?{descriptionTemplateId:body.descriptionTemplateId}:{}),...(body.descriptionTemplateVersion?{descriptionTemplateVersion:body.descriptionTemplateVersion}:{}),
        ...(body.thumbnailTemplateId?{thumbnailTemplateId:body.thumbnailTemplateId}:{}),...(body.thumbnailTemplateVersion?{thumbnailTemplateVersion:body.thumbnailTemplateVersion}:{})});
      if(!selected.data)return send(res,responseStatus(selected.status),selected);
      let generationConfig=selected.data;
      if(Object.hasOwn(body,"thumbnailReferenceAssetIds")){if(!outputs.includes("thumbnail"))return send(res,400,{error:"Thumbnail reference assets can only be used for thumbnail output"});if(!Array.isArray(body.thumbnailReferenceAssetIds)||body.thumbnailReferenceAssetIds.some(id=>typeof id!=="string"))return send(res,400,{error:"Thumbnail reference asset IDs must be an array of strings"});const resolved=app.visualLibrary.resolveThumbnailReferences(studioGenerate[1]!,body.thumbnailReferenceAssetIds);if(resolved.status!=="completed"||!resolved.data)return send(res,responseStatus(resolved.status),resolved);generationConfig={...generationConfig,thumbnail:{...generationConfig.thumbnail,referenceImages:resolved.data}};}
      if(body.channelProfileId){
        if(!outputs.some(output=>output==="youtube-titles"||output==="youtube-metadata"))return send(res,400,{error:"Channel Profiles can only be used for YouTube title or metadata generation"});
        if(body.shareChannelProfile!==true)return send(res,403,{error:"Explicit authorization is required before sending Channel Profile content to the selected LLM"});
        const profile=app.creativeStudio.channels.get(body.channelProfileId,body.channelProfileVersion);
        if(!profile)return send(res,404,{error:"Channel Profile or requested version was not found"});
        const authorized=app.youtubeConfiguration.applyChannelProfile(generationConfig,profile,true);
        if(authorized.status!=="completed"||!authorized.data)return send(res,responseStatus(authorized.status),authorized);
        generationConfig=authorized.data as typeof generationConfig;
      }else if(body.shareChannelProfile===true)return send(res,400,{error:"Select a Channel Profile before authorizing its use"});
      const result=await app.production.runTargets(generationConfig,"youtube",outputs as import("../production/phase2/planning.ts").OutputTarget[]);
      return send(res,responseStatus(result.status),result);
    }
    const monitorMatch = /^\/api\/projects\/([a-z0-9-]+)\/monitor$/u.exec(url.pathname);
    if (method === "GET" && monitorMatch) {
      const id=monitorMatch[1]!;const batches=app.batches.list().data as {id:string}[]|undefined;
      const jobs=(batches??[]).flatMap(({id:batchId})=>{const batch=app.batches.get(batchId).data as {jobs?:{id:string;projectId:string;state:string;stageProgress?:unknown;error?:string;startedAt?:string;endedAt?:string;processingMs?:number;outputs:string[]}[]}|undefined;return (batch?.jobs??[]).filter(job=>job.projectId===id).map(job=>({batchId,...job}));});
      const file=resolve(workspace,".studio",id,"phase2","journal.sqlite");let runs:unknown[]=[];
      if(statSync(resolve(workspace,".studio",id),{throwIfNoEntry:false})?.isDirectory()&&statSync(file,{throwIfNoEntry:false})?.isFile()){
        const db=new DatabaseSync(file,{readOnly:true});try{
          const tableNames=new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {name:string}[]).map(({name})=>name));
          const runRows=db.prepare("SELECT id,target,format,state,started,ended,paused FROM runs ORDER BY rowid DESC LIMIT 30").all() as {id:string;target:string;format:string;state:string;started:string;ended?:string;paused:number}[];
          runs=runRows.map(run=>{
            const renderRows=tableNames.has("render_progress")?db.prepare("SELECT stage,updated,details FROM render_progress WHERE run=? ORDER BY updated DESC").all(run.id) as {stage:string;updated:string;details:string}[]:[];
            const renderProgress=renderRows.flatMap(({details})=>{try{const value=JSON.parse(details) as RenderProgressTelemetry;return value&&typeof value==="object"?[value]:[];}catch{return[];}});
            const eventRows=db.prepare("SELECT time,stage,event,message,details FROM events WHERE run=? ORDER BY id DESC LIMIT 100").all(run.id) as {time:string;stage?:string;event:string;message?:string;details?:string}[];
            const events=eventRows.map(event=>{let renderTelemetry:RenderProgressTelemetry|undefined;try{const details=event.details?JSON.parse(event.details) as {renderTelemetry?:RenderProgressTelemetry}:undefined;renderTelemetry=details?.renderTelemetry;}catch{/* legacy event details may not be JSON */}
              return {time:event.time,stage:event.stage,event:event.event,message:event.message?.replace(/(api[_ -]?key|authorization|bearer)\s*[:=]?\s*[^\s,;]+/giu,"$1 [redacted]"),...(renderTelemetry?{renderTelemetry}:{})};});
            return {id:run.id,target:run.target,format:run.format,state:run.state,started:run.started,ended:run.ended,paused:Boolean(run.paused),
              stages:(db.prepare("SELECT stage,state,attempt,message,updated FROM executions WHERE run=? ORDER BY rowid").all(run.id) as {stage:string;state:string;attempt:number;message?:string;updated?:string}[]).map(stage=>({...stage,message:stage.message?.replace(/(api[_ -]?key|authorization|bearer)\s*[:=]?\s*[^\s,;]+/giu,"$1 [redacted]")})),events,renderProgress};
          });
        }finally{db.close();}
      }
      return send(res,200,{data:{runs,jobs}});
    }
    const thumbnailMatch=/^\/api\/projects\/([a-z0-9-]+)\/thumbnail$/u.exec(url.pathname);
    if(method==="GET"&&thumbnailMatch){const project=app.project.catalog(true).data?.find(item=>item.id===thumbnailMatch[1]);if(!project?.thumbnail)return send(res,404,{error:"No representative image is available"});
      const path=realpathSync(project.thumbnail);const allowed=[resolve(workspace,"public"),resolve(workspace,"out",thumbnailMatch[1]!)].some(root=>{const rel=relative(root,path);return rel===""||(!rel.startsWith(`..${sep}`)&&rel!==".."&&!isAbsolute(rel));});
      if(!allowed||!/[.](png|jpe?g|webp)$/iu.test(path))return send(res,403,{error:"Thumbnail path is not an approved image"});const type=extname(path).toLowerCase();res.writeHead(200,{"Content-Type":type===".png"?"image/png":type===".webp"?"image/webp":"image/jpeg","Cache-Control":"private, max-age=60","X-Content-Type-Options":"nosniff"});createReadStream(path).pipe(res);return;}
    const artifactMatch = /^\/api\/projects\/([a-z0-9-]+)\/artifacts$/u.exec(url.pathname);
    if (method === "GET" && artifactMatch) return send(res, 200, app.artifacts.list(artifactMatch[1]!));
    const artifactContent=/^\/api\/projects\/([a-z0-9-]+)\/artifacts\/([^/]+)\/content$/u.exec(url.pathname);
    if(method==="GET"&&artifactContent){
      const projectId=artifactContent[1]!;const artifactId=decodeURIComponent(artifactContent[2]!);const items=app.artifacts.list(projectId).data as {id:string;path:string;type:string;generationStatus:string}[]|undefined;
      const artifact=items?.find(item=>item.id===artifactId);if(!artifact||artifact.generationStatus!=="available")return send(res,404,{error:"Available artifact not found"});
      const path=realpathSync(artifact.path);const roots=[resolve(workspace,".studio",projectId),resolve(workspace,"out",projectId)];const allowed=roots.some(root=>{const rel=relative(root,path);return rel===""||(!rel.startsWith(`..${sep}`)&&rel!==".."&&!isAbsolute(rel));});
      if(!allowed||!statSync(path).isFile())return send(res,403,{error:"Artifact path is outside the project's approved storage"});
      const ext=extname(path).toLowerCase();const types:Record<string,string>={".mp4":"video/mp4",".mp3":"audio/mpeg",".wav":"audio/wav",".m4a":"audio/mp4",".ogg":"audio/ogg",".flac":"audio/flac",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",".json":"application/json; charset=utf-8",".txt":"text/plain; charset=utf-8",".md":"text/markdown; charset=utf-8",".srt":"text/plain; charset=utf-8",".vtt":"text/vtt; charset=utf-8"};
      const stat=statSync(path);const range=req.headers.range;const rangeMatch=range?/^bytes=(\d*)-(\d*)$/u.exec(range):null;let start=0,end=stat.size-1;
      if(stat.size===0){res.writeHead(200,{"Content-Type":types[ext]??"application/octet-stream","Content-Length":"0","Accept-Ranges":"bytes","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});res.end();return;}
      if(rangeMatch){start=rangeMatch[1]?Number(rangeMatch[1]):Math.max(0,stat.size-Number(rangeMatch[2]||0));end=rangeMatch[2]&&rangeMatch[1]?Math.min(Number(rangeMatch[2]),end):end;if(start>end||start>=stat.size){res.writeHead(416,{"Content-Range":`bytes */${stat.size}`});res.end();return;}}
      const headers={"Content-Type":types[ext]??"application/octet-stream","Content-Length":String(Math.max(0,end-start+1)),"Accept-Ranges":"bytes","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};res.writeHead(rangeMatch?206:200,rangeMatch?{...headers,"Content-Range":`bytes ${start}-${end}/${stat.size}`}:headers);createReadStream(path,{start,end}).pipe(res);return;
    }
    const controlMatch = /^\/api\/projects\/([a-z0-9-]+)\/control$/u.exec(url.pathname);
    if (method === "POST" && controlMatch) {
      if (!origin || !allowedOrigins.has(origin)) return send(res, 403, { error: "A trusted local origin is required for changes" });
      const body = await readBody(req) as { operation?: string; runId?: string };
      if (!["pause", "resume", "cancel"].includes(body.operation ?? "")) return send(res, 400, { error: "Operation must be pause, resume or cancel" });
      const result = app.production.control(controlMatch[1]!, body.operation as "pause" | "resume" | "cancel", body.runId);
      return send(res, responseStatus(result.status), result);
    }
    return send(res, 404, { error: "Route not found" });
  } catch (error) {
    if(error instanceof ZodError)return send(res,422,{status:"blocked",error:"Validation failed",blockingIssues:error.issues.map((issue)=>`${issue.path.join(".")||"record"}: ${issue.message}`),validationErrors:error.issues.map((issue)=>({path:issue.path.join("."),code:issue.code,message:issue.message}))});
    return send(res, 500, { error: error instanceof Error ? error.message : "Application service failed" });
  }
});

app.subscribe((event) => {
  if(event.type==="render-progress"){
    if(["completed","failed","cancelled"].includes(event.telemetry.stage))activeRenderProgress.delete(event.telemetry.renderId);
    else activeRenderProgress.set(event.telemetry.renderId,event);
  }
  const id=++eventSequence;
  for (const client of clients) client.write(`id: ${id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
});

server.listen(port, host, () => console.log(`Dark Video Studio API listening at http://${host}:${port}`));
