import {localizeUserMessage,localizeValidation} from "./i18n.ts";
import type {UserMessage} from "./ui-messages";
export type ServiceResponse<T> = { status?: string; data?: T; userMessage?:UserMessage; warnings?: string[]; blockingIssues?: string[];validationErrors?:{path:string;code:string;message:string}[];estimatedResourceConsumption?:{provider:string;operation:string;requests:number;basis:string}[]; generatedOutputs?: {type:string;path?:string;status:string}[] };
export type Project = { id:string; topic:string; language:string; duration:number; style?:string;status?:"Draft"|"Running"|"Waiting"|"AwaitingApproval"|"Completed"|"Failed"|"Archived";currentStage?:string;createdAt?:string;updatedAt?:string;thumbnail?:string;archived?:boolean;warnings?:string[];mode?:string;resolution?:string;availableFinalVideo?:string;artifactTypes?:string[];storageBytes?:number;renderAuthorization?:string;providers?:{llm:string;tts:string;image:string;transcription:string;comfyui?:{endpoint:string;checkpoint:string}}; videoTemplate?:{templateId:string;version:number}; inputs?:Record<string,string|undefined> };
export type Artifact = { id:string; type:string; path?:string; status?:string; generationStatus?:string; origin?:string; contentHash?:string; version?:number; dependencies?:string[]; validation?:{status:string;details?:string}; createdAt?:string; sizeBytes?:number };
export type RenderProgressTelemetry={projectId:string;productionId:string;renderId:string;stage:"preparing"|"bundling"|"rendering"|"encoding"|"finalizing"|"qualityControl"|"completed"|"failed"|"cancelled";renderedFrames:number;totalFrames:number;remainingFrames:number;progressPercentage:number;outputFrameRate:number;averageRenderFps:number|null;recentRenderFps:number|null;elapsedMs:number;estimatedRemainingMs:number|null;startedAt:string;updatedAt:string;encodedFrames?:number;encodingPercentage?:number;stitchStage?:"encoding"|"muxing";stallWarningMs?:number};
export type Batch = { id:string; state:string; paused?:boolean; autoStart?:boolean; jobs?:{id:string;projectId:string;topic:string;state:string;outputs:string[];stageProgress?:{stage:string;state:string;progress?:number;message?:string;telemetry?:RenderProgressTelemetry};error?:string;startedAt?:string;endedAt?:string;processingMs?:number;priority?:number}[]; createdAt?:string };
export type ProjectMonitor = {runs:{id:string;target:string;format:string;state:string;started:string;ended?:string;paused:boolean;stages:{stage:string;state:string;attempt:number;message?:string;updated?:string}[];events:{time:string;stage?:string;event:string;message?:string;renderTelemetry?:RenderProgressTelemetry}[];renderProgress?:RenderProgressTelemetry[]}[];jobs:{batchId:string;id:string;state:string;stageProgress?:{stage:string;state:string;progress?:number;message?:string;telemetry?:RenderProgressTelemetry};error?:string;startedAt?:string;endedAt?:string;processingMs?:number;outputs:string[]}[]};
export type ProviderConfig = { google:{enabled:boolean;projectId?:string;credentialAvailable:boolean;freeTierOnly:boolean;userConfirmedFreeTier:boolean;approvedModels:string[]}; llm:string[]; search:string[]; narration:string[]; images:string[]; stock:string[]; transcription:string[] };
export type RegistryReference={id:string;version:number}|null;
export type GeneralSettings={mode:string;language:"pt"|"en"|"es";format:"youtube"|"shorts";duration:number;outputs:string[];videoTemplateId:string;scriptTemplateId?:string|null;llmProvider:string;ollamaEndpoint?:string;ollamaModel?:string;ttsVoice?:string;ttsModel?:string;comfyuiEndpoint?:string;comfyuiCheckpoint?:string;comfyuiWorkflowId?:string;comfyuiWorkflowVersion?:number;googleTaskModels:Record<string,string>;transcriptionProvider:string;ttsProvider:string;imageProvider:string;visualPolicy:string;visualOrdering:string;subtitlePresetId:string;audioProcessingPreset:string;voiceProfile:RegistryReference;audioProcessingProfile:RegistryReference;approvalPolicy:string;fps:30|60;resources:{maxConcurrentProjects:number;maxConcurrentTts:number;maxConcurrentFfmpeg:number;maxConcurrentRemotion:number}};
export type ProgressEvent = { type:string; requestId?:string; runId?:string; stage?:string; projectId?:string;telemetry?:RenderProgressTelemetry;progress?:number; message?:string; files?:string[] };
export type FileEntry={name:string;path:string;type:"directory"|"file";sizeBytes:number;modifiedAt:string};
export type FileListing={roots:{path:string;label:string}[];currentDirectory:string|null;parent?:string;entries:FileEntry[]};

export async function apiRaw<T>(path:string, init?:RequestInit):Promise<T>{
  const response=await fetch(`/api/${path.replace(/^\//u,"")}`,{...init,headers:{...(init?.body?{"Content-Type":"application/json"}:{}),...init?.headers}});
  const body=await response.json() as ServiceResponse<T>&{error?:string};
  if(!response.ok){throw new Error(serviceError(body)??`Local API request failed (${response.status})`);}
  return body as T;
}

function serviceError(body:ServiceResponse<unknown>&{error?:string}){
  const validation=body.validationErrors?.map(issue=>`${issue.path||"record"}: ${body.userMessage?localizeValidation(issue.code):issue.message}`).filter(Boolean).join("; ");
  return validation||localizeUserMessage(body.userMessage)||body.blockingIssues?.filter(Boolean).join("; ")||body.error||undefined;
}

export function getLocalApiHealth(){return apiRaw<{status:string;mode:string}>("health");}

export async function api<T>(path:string, init?:RequestInit):Promise<T>{
  const body=await apiRaw<ServiceResponse<T>&{error?:string}>(path,init);
  if(body.status&&body.status!=="completed"&&body.status!=="accepted")throw new Error(serviceError(body)??`Request status: ${body.status}`);
  return (body.data??body) as T;
}

export async function apiArray<T>(path:string, init?:RequestInit):Promise<T[]>{
  const result=await api<unknown>(path,init);
  if(Array.isArray(result))return result as T[];
  if(result&&typeof result==="object"&&Array.isArray((result as {data?:unknown}).data))return (result as {data:T[]}).data;
  throw new Error(`Expected a list response from ${path}`);
}
