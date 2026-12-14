import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const home=mkdtempSync(join(tmpdir(),"dvs-visual-assets-"));process.env.DVS_WORKSPACE=home;
const {ffmpeg}=await import("../src/production/io.ts");
const {createProject}=await import("../src/production/phase2/config.ts");
const {planProduction}=await import("../src/production/phase2/planning.ts");
const {createApplicationServices}=await import("../src/production/phase2/application.ts");
const {naturalVisualSort,prepareVisualImport,mapImportedVisuals,readVisualManifest,inspectVisualFile}=await import("../src/production/phase2/visual-assets.ts");
const {Store}=await import("../src/production/store.ts");
const {Journal}=await import("../src/production/phase2/runner.ts");
const {registry}=await import("../src/production/phase2/graph.ts");

function makeImage(path:string,color:string){mkdirSync(join(path,".."),{recursive:true});ffmpeg(["-f","lavfi","-i",`color=c=${color}:s=640x360`,"-frames:v","1","-y",path]);}

test("visual import preflight naturally sorts, hashes, deduplicates and respects manifest metadata",()=>{
  const folder=join(home,"natural");mkdirSync(folder,{recursive:true});
  makeImage(join(folder,"10.png"),"red");makeImage(join(folder,"2.png"),"blue");makeImage(join(folder,"1.png"),"green");
  copyFileSync(join(folder,"1.png"),join(folder,"copy.png"));
  assert.deepEqual(naturalVisualSort([join(folder,"10.png"),join(folder,"2.png"),join(folder,"1.png")]).map((path)=>path.split(/[\\/]/u).at(-1)),["1.png","2.png","10.png"]);
  const manifest=prepareVisualImport({directories:[folder],sourcePolicy:"ImportedAssetsOnly",ordering:"Sequential"});
  assert.deepEqual(manifest.assets.map(({filename})=>filename),["1.png","2.png","10.png"]);
  assert.equal(manifest.duplicates.length,1);assert.equal(manifest.invalidFiles.length,0);
  assert(manifest.assets.every(({origin,validationStatus,sha256})=>origin==="user-provided"&&validationStatus==="valid"&&/^[a-f0-9]{64}$/u.test(sha256)));
  const csv=join(folder,"visual-map.csv");writeFileSync(csv,"path,order,description,startMs,durationMs,required\n1.png,1,opening frame,0,4000,true\n2.png,2,following shot,4000,5000,false\n");
  const mapped=prepareVisualImport({manifest:readVisualManifest(csv),sourcePolicy:"ImportedAssetsOnly",ordering:"Manual"});
  if(!mapped.assets.length)assert.fail(JSON.stringify(mapped));
  assert.deepEqual(mapped.assets.map(({order,startMs,durationMs})=>[order,startMs,durationMs]),[[1,0,4000],[2,4000,5000]]);
});

test("validates a local video clip and records its measured duration without changing the source",async()=>{
  const clip=join(home,"clip.webm");ffmpeg(["-f","lavfi","-i","color=c=teal:s=640x360:r=24","-t","1.25","-an","-c:v","libvpx-vp9","-y",clip]);
  const before=(await import("../src/production/io.ts")).hashFile(clip);
  const inspected=inspectVisualFile(clip);assert.equal(inspected.valid,true);
  if(inspected.valid){assert.equal(inspected.asset.mediaType,"footage");assert(Math.abs((inspected.asset.durationSeconds??0)-1.25)<.2);}
  assert.equal((await import("../src/production/io.ts")).hashFile(clip),before);
});

test("ImportedAssetsOnly plans a local path with no image-generation, TTS or LLM provider",()=>{
  const audio=join(home,"recording.wav");ffmpeg(["-f","lavfi","-i","sine=frequency=440:duration=1","-y",audio]);
  const imageDirectory=join(home,"images");makeImage(join(imageDirectory,"01.png"),"orange");
  const config=createProject({id:"local-audio-images",topic:"Local narration with supplied images",duration:60,
    providers:{llm:"gemini",tts:"gemini",image:"comfyui",transcription:"faster-whisper"}},home).config;
  const plan=planProduction(config,["preview-video"],{audio,imageDirectories:[imageDirectory]});
  assert.equal(plan.localProcessing.visualSourcePolicy,"ImportedAssetsOnly");
  assert.deepEqual(plan.localProcessing.imageGenerationProvidersRequired,[]);
  assert(!plan.requiredProviders.includes("comfyui"));assert(!plan.requiredProviders.includes("pexels"));
  assert(!plan.requiredProviders.includes("gemini"));assert(!plan.requiredProviders.includes("gemini-tts"));
  assert.equal(plan.estimatedApiUsage.length,0);
});

test("ImportedAssetsOnly thumbnail planning reuses imported assets without image providers",async()=>{
  const imageDirectory=join(home,"thumbnail-images");makeImage(join(imageDirectory,"01.png"),"orange");
  const project=createProject({id:"local-only-thumbnail",topic:"Use imported images only",providers:{llm:"editorial"}},home).config;
  const imported=createApplicationServices().visualAssets.import(project.id,{directories:[imageDirectory],sourcePolicy:"ImportedAssetsOnly",
    ordering:"Sequential",allowReuse:false});
  assert.equal(imported.status,"completed");
  const thumbnailConfig=(await import("../src/production/phase2/config.ts")).getConfig(project.id);
  const thumbnailPlan=planProduction(thumbnailConfig,["thumbnail"]);
  assert(thumbnailPlan.requiredStages.includes("assets"));
  assert(!thumbnailPlan.requiredProviders.includes("illustration"));
  assert(!thumbnailPlan.requiredProviders.includes("comfyui"));
  assert.deepEqual(registry.thumbnail.deps instanceof Function?registry.thumbnail.deps({config:thumbnailConfig} as never):registry.thumbnail.deps,["assets"]);
});

test("application imports original media and maps a full-screen storyboard without generation providers",async()=>{
  const directory=join(home,"project-images");makeImage(join(directory,"001.png"),"purple");makeImage(join(directory,"002.png"),"yellow");
  const story=join(home,"storyboard.json");writeFileSync(story,JSON.stringify([
    {id:"scene-one",heading:"First scene",narration:["The first moment."],sourceIds:[],claimIds:[]},
    {id:"scene-two",heading:"Second scene",narration:["The next moment."],sourceIds:[],claimIds:[]},
  ]));
  const project=createProject({id:"imported-assets-project",topic:"Imported images",duration:60,inputs:{storyboard:story},providers:{llm:"gemini",tts:"gemini",image:"comfyui"}},home).config;
  const app=createApplicationServices();
  const imported=app.visualAssets.import(project.id,{directories:[directory]});
  assert.equal(imported.status,"completed");
  const runConfig=(await import("../src/production/phase2/config.ts")).getConfig(project.id);
  assert.equal(runConfig.visualSource.policy,"ImportedAssetsOnly");assert(runConfig.inputs.visualManifest);
  const manifest=app.visualAssets.get(project.id).data as {assets:{path:string}[];sourcePolicy:string};
  assert.equal(manifest.sourcePolicy,"ImportedAssetsOnly");assert(manifest.assets.every(({path})=>existsSync(path)));
  const mapped=mapImportedVisuals(manifest as never,[
    {id:"scene-one",heading:"First scene",narration:["The first moment."],audioStartMs:0,audioEndMs:8000},
    {id:"scene-two",heading:"Second scene",narration:["The next moment."],audioStartMs:8000,audioEndMs:16000},
  ]);
  assert.equal(Object.values(mapped.byScene).flatMap(({ids})=>ids).length,2);
  const preview=planProduction(runConfig,["visual-assets"],{});
  assert(!preview.requiredProviders.includes("comfyui"));
  const store=new Store(join(home,".studio",project.id),"phase2");
  const journal=new Journal(join(home,".studio",project.id,"phase2","journal.sqlite"));
  try{
    const result=await app.production.runStage(runConfig,"youtube","assets",{store,journal});
    assert.equal((result.data?.result as {state:string}).state,"Completed");
    const artifact=(result.data?.result as {artifact:{value:{generatedImages:number;assets:unknown[]};files:string[]}}).artifact;
    assert.equal(artifact.value.generatedImages,0);assert.equal(artifact.value.assets.length,2);
    assert(artifact.files.some((path)=>path.endsWith("visual-timeline.json")));
  }finally{journal.close();store.close();}
});

test("project-directory batch preflight pairs one recording with its images and isolates ambiguous folders",()=>{
  const root=join(home,"media-batch");
  for(const [name,frequency] of [["Project01",440],["Project02",660]] as const){
    const folder=join(root,name);mkdirSync(join(folder,"images"),{recursive:true});
    ffmpeg(["-f","lavfi","-i",`sine=frequency=${frequency}:duration=2`,"-y",join(folder,"narration.wav")]);
    makeImage(join(folder,"images","001.png"),frequency===440?"red":"blue");
    if(name==="Project01")writeFileSync(join(folder,"narration.txt"),"A companion narration script.");
  }
  const app=createApplicationServices();
  const result=app.batches.preflightAudio({directories:[root],recursive:true,projectDirectories:true,baseDirectory:root,
    defaults:{outputs:["preview-video"],duration:30}});
  assert.equal(result.status,"completed");
  const report=result.data as {uniqueProductionJobs:number;detectedImageFiles:number;matchingScripts:number;jobs:{visualSourcePolicy:string;requiredProviders:string[]}[]};
  assert.equal(report.uniqueProductionJobs,2);assert.equal(report.detectedImageFiles,2);assert.equal(report.matchingScripts,1);
  assert(report.jobs.every(({visualSourcePolicy})=>visualSourcePolicy==="ImportedAssetsOnly"));
  assert(report.jobs.every(({requiredProviders})=>!requiredProviders.includes("comfyui")));
  ffmpeg(["-f","lavfi","-i","sine=frequency=880:duration=2","-y",join(root,"Project02","voice-take.wav")]);
  const ambiguous=app.batches.preflightAudio({directories:[root],recursive:true,projectDirectories:true,baseDirectory:root,
    defaults:{outputs:["preview-video"],duration:30}});
  const ambiguousReport=ambiguous.data as {uniqueProductionJobs:number;invalidFiles:{error:string}[]};
  assert.equal(ambiguousReport.uniqueProductionJobs,1);
  assert(ambiguousReport.invalidFiles.some(({error})=>error.includes("Ambiguous project folder")));
});

test("visual asset CLI validation and production dry-run use the application preflight",async()=>{
  const {phaseMain}=await import("../src/production/phase2/cli.ts");
  const directory=join(home,"cli-images");makeImage(join(directory,"1.png"),"white");
  const audio=join(home,"cli-narration.wav");ffmpeg(["-f","lavfi","-i","sine=frequency=330:duration=1","-y",audio]);
  await phaseMain(["visual-assets","validate","--image-dir",directory]);
  await phaseMain(["production","plan","--project","local-audio-images","--audio",audio,"--image-dir",directory,
    "--asset-policy","ImportedAssetsOnly","--outputs","preview-video"]);
});
