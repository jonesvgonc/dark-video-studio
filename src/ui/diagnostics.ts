export type DiagnosticInputs={
  generatedAt:string;
  health?:{status:string;mode:string};
  providers?:{llm:string[];narration:string[];images:string[];transcription:string[];google:{enabled:boolean;credentialAvailable:boolean;freeTierOnly:boolean;userConfirmedFreeTier:boolean;approvedModels:string[]};textModels:unknown[];ttsModels:unknown[]};
  models?:{serverAvailable:boolean;models:unknown[];endpoint?:string};
  workflows?:{serverAvailable:boolean;items:unknown[]};
  quotaUsage?:{requests:number;successful:number;failed:number;retried:number;estimatedTokens:number;actualTokens:number;lastRequestAt:string|null}[];
  runtime?:{platform:string;architecture:string;osRelease:string;nodeMajor:number;cpuCores:number;memoryMiB:{total:number;available:number};localTools:{ffmpeg:boolean;ffprobe:boolean;python:boolean}};
  localProviders?:{ollama:{checked:boolean;reachable:boolean;modelCount:number|null;selectedModelAvailable:boolean|null};comfyui:{checked:boolean;reachable:boolean;modelCount:number|null;selectedModelAvailable:boolean|null}};
  remoteProviders?:RedactedRemoteProviderChecks;
  failedChecks:number;
};

export type ProviderCheckInput={id:string;available:boolean;selected:boolean;endpoint?:string;model?:string;models?:unknown[];requirement?:string};
export type RedactedRemoteProviderChecks={checkedAt:string;providers:{provider:string;available:boolean;selected:boolean}[];unclassifiedCount:number};
const diagnosticProviderIds=new Set(["editorial","catalog","illustration","aligned","local-catalog","ffmpeg","espeak","windows-sapi","ollama","openai","searxng","brave","google-ai","google-tts","piper","kokoro","elevenlabs","comfyui","pexels","pixabay","faster-whisper"]);

/** Execute a remote availability check only after the user has authorized this action. */
export async function runAuthorizedRemoteProviderCheck(consent:boolean,check:()=>Promise<ProviderCheckInput[]>,now:()=>string=()=>new Date().toISOString()):Promise<RedactedRemoteProviderChecks>{
  if(!consent)throw new Error("Explicit consent is required before checking remote providers");
  const results=await check();
  return summarizeRemoteProviderChecks(results,now());
}

/** Reduce an explicitly requested provider check to stable, allowlisted fields. */
export function summarizeRemoteProviderChecks(results:ProviderCheckInput[],checkedAt:string):RedactedRemoteProviderChecks{
  const providers=results.flatMap((item)=>diagnosticProviderIds.has(item.id)?[{provider:item.id,available:Boolean(item.available),selected:Boolean(item.selected)}]:[]);
  return {checkedAt,providers,unclassifiedCount:results.length-providers.length};
}

/** Construct an allowlisted support report. Never spread service objects into the exported document. */
export function buildRedactedDiagnostics(input:DiagnosticInputs){
  return {
    format:"dark-video-studio-diagnostics-v1",
    generatedAt:input.generatedAt,
    privacy:{apiKeyValuesIncluded:false,googleProjectIdIncluded:false,userContentIncluded:false,privatePathsIncluded:false,rawLogsIncluded:false},
    application:input.health?{status:input.health.status,mode:input.health.mode}:{status:"unavailable"},
    runtime:input.runtime?{platform:input.runtime.platform,architecture:input.runtime.architecture,osRelease:input.runtime.osRelease,nodeMajor:input.runtime.nodeMajor,
      cpuCores:input.runtime.cpuCores,memoryMiB:{total:input.runtime.memoryMiB.total,available:input.runtime.memoryMiB.available},localTools:{...input.runtime.localTools}}:{status:"unavailable"},
    localProviders:input.localProviders?{ollama:{checked:input.localProviders.ollama.checked,reachable:input.localProviders.ollama.reachable,
      modelCount:input.localProviders.ollama.modelCount,selectedModelAvailable:input.localProviders.ollama.selectedModelAvailable},
      comfyui:{checked:input.localProviders.comfyui.checked,reachable:input.localProviders.comfyui.reachable,
        modelCount:input.localProviders.comfyui.modelCount,selectedModelAvailable:input.localProviders.comfyui.selectedModelAvailable}}:{status:"unavailable"},
    remoteProviders:input.remoteProviders?{status:"checked",checkedAt:input.remoteProviders.checkedAt,
      providers:input.remoteProviders.providers.map((item)=>({provider:item.provider,available:item.available,selected:item.selected})),
      unclassifiedCount:input.remoteProviders.unclassifiedCount}:{status:"not-run"},
    providers:input.providers?{
      llm:input.providers.llm,narration:input.providers.narration,images:input.providers.images,transcription:input.providers.transcription,
      google:{enabled:input.providers.google.enabled,credentialPresent:input.providers.google.credentialAvailable,freeTierOnly:input.providers.google.freeTierOnly,
        userConfirmedFreeTier:input.providers.google.userConfirmedFreeTier,approvedModelCount:input.providers.google.approvedModels.length,
        textModelCount:input.providers.textModels.length,ttsModelCount:input.providers.ttsModels.length},
    }:{status:"unavailable"},
    localVisual:{serverAvailable:input.models?.serverAvailable??false,modelCount:input.models?.models.length??null,
      workflowServerAvailable:input.workflows?.serverAvailable??false,workflowCount:input.workflows?.items.length??null},
    quotaHistory:input.quotaUsage?{requests:input.quotaUsage.reduce((sum,row)=>sum+row.requests,0),successful:input.quotaUsage.reduce((sum,row)=>sum+row.successful,0),failed:input.quotaUsage.reduce((sum,row)=>sum+row.failed,0),retried:input.quotaUsage.reduce((sum,row)=>sum+row.retried,0),estimatedTokens:input.quotaUsage.reduce((sum,row)=>sum+row.estimatedTokens,0),actualTokens:input.quotaUsage.reduce((sum,row)=>sum+row.actualTokens,0),lastRequestAt:input.quotaUsage.map(row=>row.lastRequestAt).filter((value):value is string=>Boolean(value)).sort().at(-1)??null}:{available:false},
    collection:{failedChecks:input.failedChecks},
  };
}

export type RedactedDiagnostics=ReturnType<typeof buildRedactedDiagnostics>;
/** Serialize precisely the allowlisted report that the Configuration Center downloads. */
export function serializeRedactedDiagnostics(report:RedactedDiagnostics){return JSON.stringify(report,null,2);}
