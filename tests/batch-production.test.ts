import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const home=mkdtempSync(join(tmpdir(),"dvs-batch-"));process.env.DVS_WORKSPACE=home;
const {BatchStore,batchDefaultsSchema,batchFingerprint,batchItemSchema,parseBatchInput,resolveBatchConfig}=await import("../src/production/phase2/batch.ts");
const {configSchema}=await import("../src/production/phase2/config.ts");
const {planProduction}=await import("../src/production/phase2/planning.ts");

test("parses TXT, CSV and JSON batch inputs and validates per-item output overrides",()=>{
  assert.equal(parseBatchInput("Uma ideia\nOutra ideia\n","ideas.txt").items.length,2);
  const csv=parseBatchInput('topic,language,outputs\n"Uma, história",pt,"script,thumbnail"\n',"items.csv");
  const row=batchItemSchema.parse(csv.items[0]);assert.equal(row.topic,"Uma, história");assert.deepEqual(row.outputs,["script","thumbnail"]);
  assert.equal(parseBatchInput('{"items":[{"topic":"Teste"}],"defaults":{"language":"en"}}',"items.json").items.length,1);
});

test("resolves and freezes defaults, provider overrides and script template versions per job",()=>{
  const base=configSchema.parse({id:"batch-freeze",topic:"A história de teste"});
  const defaults=batchDefaultsSchema.parse({language:"en",duration:180,outputs:["script"],llmProvider:"ollama",ttsProvider:"piper",voice:"pt_BR-cadu-medium",
    ttsModel:"model-test",narrationPreset:"historical-documentary",fps:60});
  const item=batchItemSchema.parse({topic:"Outro tema",language:"pt",duration:90,providers:{llm:"gemini"},instructions:"Keep the focus narrow"});
  const resolved=resolveBatchConfig({...base,topic:item.topic!},item,defaults);
  assert.equal(resolved.language,"pt");assert.equal(resolved.duration,90);assert.equal(resolved.fps,60);
  assert.equal(resolved.providers.llm,"gemini");assert.equal(resolved.providers.tts,"piper");
  assert.equal(resolved.providers.voice,"pt_BR-cadu-medium");assert.equal(resolved.providers.googleTts.model,"model-test");
  assert.equal(resolved.scriptTemplate.instructions,"Keep the focus narrow");
  const historical=resolveBatchConfig({...base,topic:"Historical topic"},batchItemSchema.parse({topic:"Historical topic",template:"historical-documentary",templateVersion:1}),defaults);
  const technology=resolveBatchConfig({...base,topic:"Technology topic"},batchItemSchema.parse({topic:"Technology topic",template:"technology-explained",templateVersion:1}),defaults);
  assert.equal(historical.scriptTemplate.templateId,"historical-documentary");assert.equal(historical.scriptTemplate.version,1);
  assert.equal(technology.scriptTemplate.templateId,"technology-explained");assert.equal(technology.scriptTemplate.version,1);
  const presentationDefaults=batchDefaultsSchema.parse({videoTemplate:"short-form",videoTemplateVersion:1,outputs:["preview-video"]});
  const short=resolveBatchConfig({...base,id:"batch-short",topic:"Short format"},batchItemSchema.parse({topic:"Short format"}),presentationDefaults);
  assert.equal(short.videoTemplate.templateId,"short-form");assert.equal(short.videoTemplate.version,1);
  assert.equal(short.fps,30);assert.equal(short.audioProduction.visualTargetSeconds,4);
  const commentary=resolveBatchConfig({...base,id:"batch-commentary",topic:"Commentary format"},
    batchItemSchema.parse({topic:"Commentary format",videoTemplate:"crazydev-visual-commentary",videoTemplateVersion:1}),presentationDefaults);
  assert.equal(commentary.videoTemplate.templateId,"crazydev-visual-commentary");
  assert.equal(commentary.videoTemplate.version,1);
});

test("batch profile selection pins the requested immutable version into each resolved job",async()=>{
  const {ProductionProfileStore}=await import("../src/production/phase2/production-profiles.ts");
  const store=new ProductionProfileStore();
  try {
    const profile=store.create({id:"batch-profile",name:"Batch profile",category:"documentary",defaults:{language:"en",duration:240,ttsProvider:"piper"}});
    const defaults=batchDefaultsSchema.parse({outputs:["script"],productionProfileId:profile.id,productionProfileVersion:profile.version});
    const base=configSchema.parse({id:"profiled-job",topic:"Profiled story"});
    const resolved=resolveBatchConfig(base,batchItemSchema.parse({topic:base.topic}),defaults);
    assert.equal(resolved.language,"en");assert.equal(resolved.duration,240);assert.equal(resolved.productionProfile?.id,profile.id);
    assert.equal(resolved.productionProfile?.version,1);
    store.update(profile.id,{defaults:{...profile.defaults,language:"pt",duration:90}});
    const historical=resolveBatchConfig(base,batchItemSchema.parse({topic:base.topic}),defaults);
    assert.equal(historical.language,"en");assert.equal(historical.duration,240);
    assert.equal((historical.productionProfile?.snapshot as {version:number}).version,1);
  } finally { store.close(); }
});

test("batch items retain imported visual prompt files and manual policy in frozen job configuration",()=>{
  const base=configSchema.parse({id:"batch-prompts",topic:"Manual visual prompts"});
  const item=batchItemSchema.parse({topic:base.topic,visualPrompts:"./prompts.txt",visualPromptPolicy:"Manual",visualPromptParsing:"paragraphs"});
  const resolved=resolveBatchConfig(base,item,batchDefaultsSchema.parse({outputs:["visual-prompts"]}));
  assert.equal(resolved.inputs.visualPrompts,"./prompts.txt");
  assert.equal(resolved.visualPromptPolicy,"Manual");
  assert.equal(resolved.visualPromptParsing,"paragraphs");
  assert.deepEqual(planProduction(resolved,["visual-prompts"],{visualPrompts:resolved.inputs.visualPrompts,
    visualPromptPolicy:resolved.visualPromptPolicy}).requiredProviders,[]);
});

function makeBatch(file:string,count:number,outputs:import("../src/production/phase2/planning.ts").OutputTarget[]=["script"],concurrent=1,policy?:"sequential"|"resource-aware"|"priority"){
  const store=new BatchStore(file);const defaults=batchDefaultsSchema.parse({outputs,maxConcurrentProjects:concurrent,policy:policy??(concurrent>1?"resource-aware":"sequential")});
  const jobs=Array.from({length:count},(_,index)=>{const projectId=`batch-project-${index}`;const config=configSchema.parse({id:projectId,topic:`Topic ${index}`});
    return {id:`job-${index}`,batchId:"batch-fixture",projectId,topic:config.topic,outputs,format:"youtube" as const,priority:index===count-1?10:0,
      approvalPolicy:"inherited" as const,approvalStages:[],config,input:{},fingerprint:batchFingerprint([projectId,outputs])};});
  store.create("batch-fixture",defaults,jobs);return {store,defaults};
}

test("persistent queue isolates failures, prioritizes work and runs a five-script batch",async()=>{
  const file=join(home,"batch-five.sqlite");const {store}=makeBatch(file,5,["script"],1,"priority");const order:string[]=[];
  const result=await store.run("batch-fixture",async(job)=>{order.push(job.id);if(job.id==="job-2")throw new Error("mocked provider failure");return {state:"Completed"};});
  assert.equal(result.state,"Failed");assert.equal(order[0],"job-4");assert.equal(store.counts("batch-fixture").Completed,4);assert.equal(store.counts("batch-fixture").Failed,1);
  store.retryFailed("batch-fixture","job-2");const retried=await store.run("batch-fixture",async()=>({state:"Completed"}));
  assert.equal(retried.state,"Completed");assert.equal(store.counts("batch-fixture").Completed,5);
  store.close();
  const reopened=new BatchStore(file);assert.equal(reopened.get("batch-fixture").jobs.length,5);assert.equal(reopened.get("batch-fixture").state,"Completed");reopened.close();
});

test("cancelled batch jobs can be prepared for retry without losing their stored config",()=>{
  const file=join(home,"batch-cancel-retry.sqlite");const {store}=makeBatch(file,1,["script"]);
  const config=store.jobs("batch-fixture")[0]!.config;store.cancel("batch-fixture","job-0");
  assert.equal(store.get("batch-fixture").jobs[0]!.state,"Cancelled");
  store.prepareRetry("batch-fixture","job-0");
  const batch=store.get("batch-fixture");
  assert.equal(batch.jobs[0]!.state,"Ready");assert.equal(batch.paused,false);assert.equal(batch.jobs[0]!.attempts,0);
  assert.deepEqual(batch.jobs[0]!.config,config);store.close();
});

test("three-thumbnail batch respects configured concurrency and quota wait can resume",async()=>{
  const file=join(home,"batch-thumbs.sqlite");const {store}=makeBatch(file,3,["thumbnail"],2);let active=0,maxActive=0;
  const first=await store.run("batch-fixture",async(job)=>{active++;maxActive=Math.max(active,maxActive);await new Promise((resolve)=>setTimeout(resolve,5));active--;
    return {state:job.id==="job-0"?"WaitingForQuota":"Completed"};},2);
  assert.equal(first.state,"WaitingForQuota");assert.equal(maxActive,2);assert.equal(store.counts("batch-fixture").Completed,2);assert.equal(store.counts("batch-fixture").WaitingForQuota,1);
  store.resume("batch-fixture");const second=await store.run("batch-fixture",async()=>({state:"Completed"}),2);
  assert.equal(second.state,"Completed");assert.equal(store.counts("batch-fixture").Completed,3);store.close();
});

test("a multi-project video batch schedules each complete-video request independently",async()=>{
  const {store}=makeBatch(join(home,"batch-videos.sqlite"),2,["production-package"]);
  const completed:string[]=[];const result=await store.run("batch-fixture",async(job)=>{completed.push(job.projectId);return {state:"Completed"};});
  assert.equal(result.state,"Completed");assert.equal(completed.length,2);assert.equal(store.counts("batch-fixture").Completed,2);store.close();
});

test("an imported-narration batch plans transcription and video while skipping every TTS request",()=>{
  const audio=join(home,"recorded narration.wav");writeFileSync(audio,"fixture audio path for dry-run planning");
  const base=configSchema.parse({id:"batch-recorded-audio",topic:"Recorded documentary"});
  const defaults=batchDefaultsSchema.parse({outputs:["preview-video"]});
  const item=batchItemSchema.parse({topic:base.topic,audioPath:audio});
  const config=resolveBatchConfig(base,item,defaults);
  const plan=planProduction(config,["preview-video"],{audio},[]);
  assert(plan.requiredStages.includes("transcription"));assert(plan.requiredStages.includes("storyboard"));assert(plan.requiredStages.includes("narration"));
  assert(!plan.requiredProviders.some((provider)=>provider.toLocaleLowerCase().includes("tts")));
  assert(!plan.estimatedApiUsage.some(({provider})=>provider.includes("tts")));
});

test("ComfyUI GPU lease prevents overlapping image jobs across independent batch schedulers",async()=>{
  const file=join(home,"batch-gpu.sqlite");const first=new BatchStore(file);const defaults=batchDefaultsSchema.parse({outputs:["thumbnail"],maxConcurrentProjects:2,policy:"resource-aware"});
  const firstConfig=configSchema.parse({id:"gpu-project-first",topic:"One visual",providers:{image:"comfyui",comfyui:{endpoint:"http://127.0.0.1:8188",checkpoint:"mock.safetensors"}}});
  first.create("batch-gpu-first",defaults,[{id:"job-first",batchId:"batch-gpu-first",projectId:firstConfig.id,topic:firstConfig.topic,outputs:["thumbnail"],
    format:"youtube",priority:0,approvalPolicy:"inherited",approvalStages:[],config:firstConfig,input:{},fingerprint:batchFingerprint(firstConfig)}]);
  const second=new BatchStore(file);const config=configSchema.parse({id:"gpu-project",topic:"Another visual",providers:{image:"comfyui",comfyui:{endpoint:"http://127.0.0.1:8188",checkpoint:"mock.safetensors"}}});
  second.create("batch-gpu-second",defaults,[{id:"job-second",batchId:"batch-gpu-second",projectId:config.id,topic:config.topic,outputs:["thumbnail"],
    format:"youtube",priority:0,approvalPolicy:"inherited",approvalStages:[],config,input:{},fingerprint:batchFingerprint(config)}]);
  let active=0;let maxActive=0;let releaseFirst!:()=>void;let startedFirst!:()=>void;
  const firstStarted=new Promise<void>((resolve)=>{startedFirst=resolve;});const blocker=new Promise<void>((resolve)=>{releaseFirst=resolve;});
  const firstRun=first.run("batch-gpu-first",async()=>{active++;maxActive=Math.max(active,maxActive);startedFirst();await blocker;active--;return {state:"Completed"};},2);
  await firstStarted;
  const secondRun=second.run("batch-gpu-second",async()=>{active++;maxActive=Math.max(active,maxActive);await new Promise((resolve)=>setTimeout(resolve,10));active--;return {state:"Completed"};},2);
  await new Promise((resolve)=>setTimeout(resolve,30));assert.equal(maxActive,1);releaseFirst();await Promise.all([firstRun,secondRun]);
  assert.equal(maxActive,1);first.close();second.close();
});

test("provider resource slots enforce TTS concurrency for complete videos across independent schedulers",async()=>{
  const file=join(home,"batch-tts-slots.sqlite");const first=new BatchStore(file);const defaults=batchDefaultsSchema.parse({outputs:["preview-video"],maxConcurrentProjects:2,policy:"resource-aware"});
  const configA=configSchema.parse({id:"tts-slot-a",topic:"Audio A"});const configB=configSchema.parse({id:"tts-slot-b",topic:"Audio B"});
  first.create("batch-tts-slots-a",defaults,[{id:"job-tts-a",batchId:"batch-tts-slots-a",projectId:configA.id,topic:configA.topic,outputs:["preview-video"],format:"youtube",priority:0,approvalPolicy:"inherited",approvalStages:[],config:configA,input:{script:"Script needing generated narration."},fingerprint:batchFingerprint(configA)}]);
  const second=new BatchStore(file);second.create("batch-tts-slots-b",defaults,[{id:"job-tts-b",batchId:"batch-tts-slots-b",projectId:configB.id,topic:configB.topic,outputs:["preview-video"],format:"youtube",priority:0,approvalPolicy:"inherited",approvalStages:[],config:configB,input:{script:"Another script needing generated narration."},fingerprint:batchFingerprint(configB)}]);
  let active=0;let maximum=0;let release!:()=>void;let firstStarted!:()=>void;let secondStarted!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});const startedA=new Promise<void>(resolve=>{firstStarted=resolve;});const startedB=new Promise<void>(resolve=>{secondStarted=resolve;});
  const firstRun=first.run("batch-tts-slots-a",async()=>{active++;maximum=Math.max(maximum,active);firstStarted();await gate;active--;return{state:"Completed"};},2,{tts:1,ffmpeg:2,remotion:2});await startedA;assert.equal(first.resourceUsage().active.find(item=>item.provider==="tts")?.activeJobs,1);
  const secondRun=second.run("batch-tts-slots-b",async()=>{active++;maximum=Math.max(maximum,active);secondStarted();active--;return{state:"Completed"};},2,{tts:1,ffmpeg:2,remotion:2});
  const startedBeforeRelease=await Promise.race([startedB.then(()=>true),new Promise<boolean>(resolve=>setTimeout(()=>resolve(false),35))]);assert.equal(startedBeforeRelease,false);release();await Promise.all([firstRun,secondRun]);assert.equal(maximum,1);first.close();second.close();
});

test("new resource slots respect exclusive leases left by an older scheduler",async()=>{
  const file=join(home,"batch-legacy-lease.sqlite");const store=new BatchStore(file);const defaults=batchDefaultsSchema.parse({outputs:["preview-video"],maxConcurrentProjects:1});const config=configSchema.parse({id:"legacy-lease-project",topic:"Legacy lease"});
  store.create("batch-legacy-lease",defaults,[{id:"job-legacy-lease",batchId:"batch-legacy-lease",projectId:config.id,topic:config.topic,outputs:["preview-video"],format:"youtube",priority:0,approvalPolicy:"inherited",approvalStages:[],config,input:{},fingerprint:batchFingerprint(config)}]);
  const legacyDb=new DatabaseSync(file);legacyDb.prepare("INSERT INTO batch_resource_leases(resource,batch_id,job_id,manager_pid,acquired_at) VALUES(?,?,?,?,?)").run("remotion-render","old-batch","old-job",process.pid,new Date().toISOString());
  let started=false;const run=store.run("batch-legacy-lease",async()=>{started=true;return{state:"Completed"};},1,{tts:1,ffmpeg:1,remotion:1});await new Promise(resolve=>setTimeout(resolve,60));assert.equal(started,false);legacyDb.prepare("DELETE FROM batch_resource_leases WHERE resource='remotion-render'").run();legacyDb.close();await run;assert.equal(started,true);store.close();
});

test("interrupted running jobs recover as Ready after queue restart",()=>{
  const file=join(home,"batch-restart.sqlite");const {store}=makeBatch(file,1);store.close();
  const db=new DatabaseSync(file);db.prepare("UPDATE batch_jobs SET state='Running' WHERE id='job-0'").run();db.close();
  const resumed=new BatchStore(file);assert.equal(resumed.jobs("batch-fixture")[0]?.state,"Ready");resumed.close();
});

test("queue persists auto-start intent and actionable worker failures",()=>{
  const file=join(home,"batch-auto-start.sqlite");const {store}=makeBatch(file,1);
  try{
    assert.equal(store.get("batch-fixture").autoStart,false);
    store.enableRecovery("batch-fixture");
    store.recordRunnerFailure("batch-fixture","Provider configuration is missing");
  }finally{store.close();}
  const reopened=new BatchStore(file);
  try{
    assert.equal(reopened.get("batch-fixture").autoStart,true);
    assert.equal(reopened.jobs("batch-fixture")[0]?.state,"Failed");
    assert.equal(reopened.jobs("batch-fixture")[0]?.error,"Provider configuration is missing");
  }finally{reopened.close();}
});

test("quota resume deadline survives restart and only readies the job after it expires",()=>{
  const file=join(home,"batch-quota-resume.sqlite");const {store}=makeBatch(file,1);const dueAt=new Date(Date.now()+60_000).toISOString();
  store.setJob("batch-fixture","job-0","WaitingForQuota",{message:`Local rolling quota waiting until ${dueAt}.`,nextAvailableAt:dueAt});
  assert.equal(store.jobs("batch-fixture")[0]?.nextAvailableAt,dueAt);store.close();
  const legacyDb=new DatabaseSync(file);legacyDb.prepare("UPDATE batch_jobs SET next_available_at=NULL WHERE id='job-0'").run();legacyDb.close();
  const resumed=new BatchStore(file);const job=resumed.jobs("batch-fixture")[0]!;assert.equal(job.state,"WaitingForQuota");assert.equal(job.nextAvailableAt,dueAt);
  assert.equal(resumed.resumeDueQuotaJobs("batch-fixture",new Date(Date.now()+30_000)),0);
  assert.equal(resumed.resumeDueQuotaJobs("batch-fixture",new Date(Date.now()+90_000)),1);
  assert.equal(resumed.jobs("batch-fixture")[0]?.state,"Ready");assert.equal(resumed.jobs("batch-fixture")[0]?.nextAvailableAt,undefined);resumed.close();
});

test("batch CLI creates immutable jobs and plans them without invoking providers",async()=>{
  const {phaseMain}=await import("../src/production/phase2/cli.ts");const defaultsFile=join(home,"batch-defaults.json");
  writeFileSync(defaultsFile,JSON.stringify({outputs:["script"],language:"en",duration:120,policy:"sequential"}));
  const original=console.log;const messages:string[]=[];console.log=(...values:unknown[])=>messages.push(values.join(" "));
  try{await phaseMain(["batch","create","--text","A documentary idea\nAnother documentary idea\nA documentary idea","--defaults",defaultsFile,"--json"]);
    const created=JSON.parse(messages.at(-1)!) as {id:string;jobs:{projectId:string;outputs:string[]}[];duplicates:{index:number}[]};
    assert.equal(created.jobs.length,2);assert.equal(created.duplicates.length,1);assert.deepEqual(created.jobs[0]?.outputs,["script"]);
    messages.length=0;await phaseMain(["batch","plan","--batch",created.id,"--json"]);
    const plan=JSON.parse(messages.at(-1)!) as {jobs:{plan:{requiredStages:string[]}}[]};
    assert.equal(plan.jobs.length,2);assert(plan.jobs.every(({plan:entry})=>!entry.requiredStages.includes("narration")));
  }finally{console.log=original;}
});

