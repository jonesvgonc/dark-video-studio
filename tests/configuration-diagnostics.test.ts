import { strict as assert } from "node:assert";
import { test } from "node:test";
import { buildRedactedDiagnostics, serializeRedactedDiagnostics, runAuthorizedRemoteProviderCheck, summarizeRemoteProviderChecks } from "../src/ui/diagnostics.ts";
import { collectRuntimeDiagnostics } from "../src/ui/runtime-diagnostics.ts";

test("configuration diagnostics export an allowlist and omit credential, project ID, and local content",()=>{
  const providers={llm:["ollama"],narration:["piper"],images:["comfyui"],transcription:["faster-whisper"],
    google:{enabled:true,projectId:"private-project",apiKey:"secret-value",credentialAvailable:true,freeTierOnly:true,userConfirmedFreeTier:true,approvedModels:["model-a"]},
    textModels:[{id:"model-a",prompt:"private prompt"}],ttsModels:[{id:"tts-a"}]} as never;
  const result=buildRedactedDiagnostics({generatedAt:"2026-12-10T00:00:00.000Z",health:{status:"ready",mode:"local"},providers,
    models:{serverAvailable:true,endpoint:"http://localhost:8188/private",models:[{path:"C:/private/model.safetensors"}]},
    workflows:{serverAvailable:true,items:[{prompt:"private script"}]},quotaUsage:[{requests:3,successful:2,failed:1,retried:1,estimatedTokens:120,actualTokens:100,lastRequestAt:"2026-12-09T18:00:00.000Z"}],failedChecks:0});
  const exported=serializeRedactedDiagnostics(result);const imported=JSON.parse(exported) as typeof result;assert.deepEqual(imported,result);
  const serialized=exported;
  for(const secret of ["secret-value","private-project","private prompt","private script","C:/private","localhost:8188"])assert.equal(serialized.includes(secret),false);
  assert.deepEqual(result.privacy,{apiKeyValuesIncluded:false,googleProjectIdIncluded:false,userContentIncluded:false,privatePathsIncluded:false,rawLogsIncluded:false});
  assert.equal((result.providers as {google?:{credentialPresent?:boolean}}).google?.credentialPresent,true);
  assert.equal(result.localVisual.modelCount,1);
  assert.deepEqual(result.quotaHistory,{requests:3,successful:2,failed:1,retried:1,estimatedTokens:120,actualTokens:100,lastRequestAt:"2026-12-09T18:00:00.000Z"});
});

test("local runtime diagnostics include resource and tool status without paths or command output",()=>{
  const probes:string[]=[];const runtime=collectRuntimeDiagnostics((command,args)=>{probes.push(`${command} ${args.join(" ")}`);return command.toLowerCase().startsWith("ff");});
  assert(Number.isInteger(runtime.cpuCores)&&runtime.cpuCores>0);assert(runtime.memoryMiB.total>0);assert.equal(runtime.localTools.ffmpeg,true);assert.equal(runtime.localTools.ffprobe,true);assert.equal(runtime.localTools.python,false);assert.equal(probes.length,3);
  const report=buildRedactedDiagnostics({generatedAt:"2026-12-11T00:00:00.000Z",runtime,failedChecks:0});const serialized=serializeRedactedDiagnostics(report);
  assert.deepEqual((report.runtime as {localTools:unknown}).localTools,{ffmpeg:true,ffprobe:true,python:false});
  assert.equal(/[A-Z]:\\/u.test(serialized),false);assert.equal(serialized.includes("PATH"),false);
});

test("redacted provider health retains booleans and counts but omits endpoints and model identifiers",()=>{
  const health={ollama:{checked:true,reachable:true,modelCount:2,selectedModelAvailable:true,endpoint:"http://127.0.0.1:11434",model:"private-model"},
    comfyui:{checked:true,reachable:false,modelCount:0,selectedModelAvailable:false,endpoint:"http://127.0.0.1:8188",checkpoint:"private-checkpoint"}} as never;
  const report=buildRedactedDiagnostics({generatedAt:"2026-12-11T00:00:00.000Z",localProviders:health,failedChecks:0});const serialized=serializeRedactedDiagnostics(report);
  assert.deepEqual(report.localProviders,{ollama:{checked:true,reachable:true,modelCount:2,selectedModelAvailable:true},comfyui:{checked:true,reachable:false,modelCount:0,selectedModelAvailable:false}});
  for(const value of ["http://127.0.0.1:11434","http://127.0.0.1:8188","private-model","private-checkpoint"])assert.equal(serialized.includes(value),false);
});

test("remote provider diagnostics are manual, provider-specific, and redact provider response details",()=>{
  const summary=summarizeRemoteProviderChecks([
    {id:"google-ai",available:true,selected:true,endpoint:"https://private.example/google?key=credential-secret",model:"private-model",requirement:"credential-secret"},
    {id:"pexels",available:false,selected:false,endpoint:"https://private.example/pexels",requirement:"private-provider-error"},
    {id:"private-project-secret",available:false,selected:true,endpoint:"https://private.example"},
  ],"2026-12-11T00:00:00.000Z");
  const report=buildRedactedDiagnostics({generatedAt:"2026-12-11T00:00:00.000Z",remoteProviders:summary,failedChecks:0});
  const serialized=serializeRedactedDiagnostics(report);
  assert.deepEqual(report.remoteProviders,{status:"checked",checkedAt:"2026-12-11T00:00:00.000Z",providers:[
    {provider:"google-ai",available:true,selected:true},{provider:"pexels",available:false,selected:false},
  ],unclassifiedCount:1});
  for(const secret of ["credential-secret","private-model","private-provider-error","private-project-secret","private.example"])assert.equal(serialized.includes(secret),false);
  assert.deepEqual(buildRedactedDiagnostics({generatedAt:"2026-12-11T00:00:00.000Z",failedChecks:0}).remoteProviders,{status:"not-run"});
});

test("remote provider check refuses to run without consent and does not call the provider service",async()=>{
  let calls=0;
  await assert.rejects(runAuthorizedRemoteProviderCheck(false,async()=>{calls++;return [{id:"google-ai",available:true,selected:true}];}),/Explicit consent/u);
  assert.equal(calls,0);
});

test("authorized remote provider check invokes once and returns only the redacted summary",async()=>{
  let calls=0;
  const result=await runAuthorizedRemoteProviderCheck(true,async()=>{calls++;return [{id:"google-ai",available:true,selected:true,endpoint:"https://private.example?key=secret",model:"private-model",requirement:"private error"}];},()=>"2026-12-11T00:00:00.000Z");
  assert.equal(calls,1);
  assert.deepEqual(result,{checkedAt:"2026-12-11T00:00:00.000Z",providers:[{provider:"google-ai",available:true,selected:true}],unclassifiedCount:0});
  for(const secret of ["private.example","secret","private-model","private error"])assert.equal(JSON.stringify(result).includes(secret),false);
});
