import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test, { mock } from "node:test";

const home=mkdtempSync(join(tmpdir(),"dvs-visual-intelligence-"));process.env.DVS_WORKSPACE=home;
const vi=await import("../src/production/phase2/visual-intelligence.ts");
const {createProject}=await import("../src/production/phase2/config.ts");
const {createApplicationServices}=await import("../src/production/phase2/application.ts");
test.after(()=>rmSync(home,{recursive:true,force:true}));

test("Real-ESRGAN ComfyUI workflow keeps image input, upscaler model and output graph explicit",()=>{
  const api=JSON.parse(readFileSync(new URL("../src/production/phase2/realesrgan-upscale-api.json",import.meta.url),"utf8")) as Record<string,{class_type:string;inputs:Record<string,unknown>}>;
  assert.deepEqual(Object.values(api).map(node=>node.class_type),["LoadImage","UpscaleModelLoader","ImageUpscaleWithModel","SaveImage"]);
  assert.equal(api["1"]?.inputs.image,"__DVS_INPUT_IMAGE__");
  assert.equal(api["2"]?.inputs.model_name,"RealESRGAN_x4plus.safetensors");
  assert.deepEqual(api["3"]?.inputs.upscale_model,["2",0]);
  assert.deepEqual(api["3"]?.inputs.image,["1",0]);
  assert.deepEqual(api["4"]?.inputs.images,["3",0]);
  const editor=JSON.parse(readFileSync(new URL("../src/production/phase2/realesrgan-upscale-editor.json",import.meta.url),"utf8")) as {nodes?:unknown[];definitions?:unknown};
  assert.ok(Array.isArray(editor.nodes)&&editor.nodes.length>0);
});

test("technology art direction tracks the narration and alternates visual framing",()=>{
  const topic="O que não falam sobre desenvolvimento de jogos";
  const invisible=vi.generateArtDirectedConcept({topic,narration:"O melhor trabalho de um desenvolvedor é aquele que o jogador nunca percebe.",index:2});
  assert.equal(invisible.subject,"invisible systems behind a playable game");
  assert.match(invisible.prompt,/collision boxes/u);
  assert.doesNotMatch(invisible.prompt,/phonograph|planet|floating code/iu);
  const world=vi.generateArtDirectedConcept({topic,narration:"Criar mundos, personagens e mecânicas para um jogo.",index:1});
  assert.equal(world.subject,"original game world creation");
  assert.match(world.prompt,/graybox level visible on one monitor/u);
  assert.match(world.negativePrompt,/fantasy monster or creature/u);
  const frames=Array.from({length:5},(_,index)=>vi.generateArtDirectedConcept({topic,narration:"Uma equipe revisa um protótipo jogável.",index}).composition);
  assert.equal(new Set(frames).size,5);
});

test("non-game prompts retain concrete narration anchors without inventing proper names",()=>{
  const concept=vi.generateArtDirectedConcept({topic:"Voyager",narration:"Voyager carried instruments beyond the planets and sent signals back to Earth.",index:0});
  assert.match(concept.prompt,/Voyager, carried, instruments|instruments, beyond|planets/u);
  assert.match(concept.prompt,/only people, places and objects supported by the narration/u);
});

test("manual prompt preservation is exact unless style enhancement is explicitly selected",()=>{
  const prompt="A 35mm documentary photograph of a game developer's graybox prototype; keep this wording exactly.";
  const untouched=vi.resolveModelPrompt({original:prompt,source:"user",architecture:"sd1.5",mode:"disabled"});
  assert.equal(untouched.resolved,prompt);
  assert.equal(untouched.negativePrompt,"");
  assert.throws(()=>vi.resolveModelPrompt({original:prompt,source:"user",architecture:"flux",mode:"model-aware"}),/Manual prompts only/u);
  assert.equal(vi.resolveModelPrompt({original:prompt,source:"generated",architecture:"flux",mode:"model-aware"}).negativePrompt,"");
});

test("visual styles, Visual Bibles and quality presets preserve versions",()=>{
  const styles=new vi.VisualStyleStore();assert.equal(styles.get("technology-game-development").version,1);
  const saved=styles.save({id:"game-dev-test",name:"Game Dev Test",artisticMedium:"editorial photo"});
  const revised=styles.save({...saved,lighting:"soft practical light"});assert.equal(revised.version,2);assert.equal(styles.get(saved.id,1).lighting,"");
  const quality=new vi.ImageQualityPresetStore();const first=quality.save({id:"local-test",name:"Local Test",width:640,height:360});
  const next=quality.save({...first,steps:28});assert.equal(next.version,2);assert.equal(quality.get(first.id,1).steps,24);
  const bible=vi.generateVisualBible({projectId:"visual-test",topic:"Game development",style:styles.get("technology-game-development")});
  assert.equal(bible.version,1);assert.equal(vi.loadVisualBible("visual-test",1)?.version,1);
  const second=vi.generateVisualBible({projectId:"visual-test",topic:"Game development",style:styles.get("technology-game-development")});assert.equal(second.version,2);
  const reusable=vi.saveVisualBibleTemplate({...bible,id:"global-game-development",projectId:"global",name:"Game development direction"});
  const reusableV2=vi.saveVisualBibleTemplate({...reusable,lighting:"soft studio practicals"});
  assert.equal(reusableV2.version,2);assert.equal(vi.getVisualBibleTemplate(reusable.id,1).lighting,bible.lighting);
  assert.equal(vi.listVisualBibleTemplates().some((item)=>item.id===reusable.id),true);
  assert.equal(vi.duplicateVisualBibleTemplate(reusable.id,"global-game-development-copy","Game direction copy").version,1);
});

test("project image generation resolves the exact pinned Quality Preset unless explicitly overridden",()=>{
  const calls:Array<[string,number|undefined]>=[];const base=new vi.ImageQualityPresetStore().get("balanced");const store={get:(id:string,version?:number)=>{calls.push([id,version]);return{...base,id,version:version??1};}};
  const pinned=vi.resolveProjectImageQualityPreset(store,{id:"cinematic",version:4});assert.equal(pinned.id,"cinematic");assert.equal(pinned.version,4);
  assert.equal(vi.resolveProjectImageQualityPreset(store,{id:"cinematic",version:4},"fast").id,"fast");
  assert.equal(vi.resolveProjectImageQualityPreset(store).id,"balanced");
  assert.deepEqual(calls,[["cinematic",4],["fast",undefined],["balanced",undefined]]);
});

test("reusable Visual Bible applies an exact immutable version to a project without changing the global template",()=>{
  createProject({id:"bible-apply-project",topic:"Project-specific visual direction"},home);
  const global=vi.saveVisualBibleTemplate({id:"bible-apply-reusable",projectId:"global",name:"Reusable direction",artDirection:"Original art direction",medium:"editorial",colorPalette:["indigo"],lighting:"soft",compositionRules:["one focal subject"],cameraLanguage:["wide establishing shot"],context:"shared context",recurringElements:["maps"],motifs:["light"],prohibitedElements:["logos"],referenceImages:[]});
  vi.saveVisualBibleTemplate({...global,artDirection:"Revised later"});
  const app=createApplicationServices();
  const applied=app.visualIntelligence.bibleTemplates.applyToProject("bible-apply-project",global.id,global.version);
  assert.equal(applied.status,"completed");
  const projectBible=app.visualIntelligence.bible.get("bible-apply-project");
  assert.equal((projectBible.data as {artDirection:string}).artDirection,"Original art direction");
  assert.equal((projectBible.data as {projectId:string}).projectId,"bible-apply-project");
  assert.equal((projectBible.data as {sourceTemplateId:string}).sourceTemplateId,global.id);
  assert.equal((projectBible.data as {sourceTemplateVersion:number}).sourceTemplateVersion,global.version);
  assert.equal(vi.getVisualBibleTemplate(global.id,global.version).artDirection,"Original art direction");
  assert.equal(vi.getVisualBibleTemplate(global.id).artDirection,"Revised later");
  assert.equal(app.visualIntelligence.bibleTemplates.applyToProject("bible-apply-project",global.id,0).status,"blocked");
});

test("local image checks detect corrupt, black, white, duplicate and candidate limits without GPU work",()=>{
  const images=join(home,"fixtures",randomUUID());mkdirSync(images,{recursive:true});
  const black=join(images,"black.png"),white=join(images,"white.png"),copy=join(images,"copy.png"),broken=join(images,"broken.png");
  for(const [color,file] of [["black",black],["white",white]] as const){const proc=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","lavfi","-i",`color=c=${color}:s=64x36` ,"-frames:v","1",file],{encoding:"utf8",windowsHide:true});assert.equal(proc.status,0,proc.stderr);}
  writeFileSync(copy,readFileSync(black));writeFileSync(broken,"not an image");
  assert.deepEqual(vi.validateGeneratedImage(black).issues,["nearly-black-image"]);
  assert.deepEqual(vi.validateGeneratedImage(white).issues,["nearly-white-image"]);
  assert.equal(vi.compareVisualQuality(black,copy).exactDuplicate,true);
  assert.equal(vi.inspectImageDirectory(images).duplicates.length,1);
  assert.deepEqual(vi.candidatePolicy("multiple",12,20),{candidateCount:4,maxAttempts:8,requiresManualSelection:false,regenerateOnlyAfterFailure:false});
  assert.equal(vi.candidatePolicy("manual",2,2).requiresManualSelection,true);
  assert.equal(vi.validateGeneratedImage(broken).valid,false);
  assert.equal(vi.inspectImageDirectory(images).invalid.length,4);
});

test("discovery validates installed checkpoint files and imports workflows as immutable versions",async(t)=>{
  const models=join(home,"models");const checkpoint=join(models,"checkpoints","v1-5-pruned-emaonly-fp16.safetensors");mkdirSync(join(models,"checkpoints"),{recursive:true});writeFileSync(checkpoint,"fixture checkpoint bytes");
  const graph={
    "1":{class_type:"CheckpointLoaderSimple",inputs:{ckpt_name:"v1-5-pruned-emaonly-fp16.safetensors"}},
    "2":{class_type:"CLIPTextEncode",inputs:{clip:["1",1],text:"positive"}},
    "3":{class_type:"CLIPTextEncode",inputs:{clip:["1",1],text:"negative"}},
    "4":{class_type:"EmptyLatentImage",inputs:{width:512,height:512,batch_size:1}},
    "5":{class_type:"KSampler",inputs:{model:["1",0],positive:["2",0],negative:["3",0],latent_image:["4",0],seed:1,steps:24,cfg:6.5,sampler_name:"euler",scheduler:"normal",denoise:1}},
    "6":{class_type:"VAEDecode",inputs:{samples:["5",0],vae:["1",2]}},
    "7":{class_type:"SaveImage",inputs:{images:["6",0],filename_prefix:"test"}},
  };
  const objectInfo=Object.fromEntries(["CheckpointLoaderSimple","CLIPTextEncode","EmptyLatentImage","KSampler","VAEDecode","SaveImage"].map((name)=>[name,{input:{required:{ckpt_name:[["v1-5-pruned-emaonly-fp16.safetensors"]],text:["STRING"],width:["INT"],height:["INT"],batch_size:["INT"],seed:["INT"],steps:["INT"],cfg:["FLOAT"],sampler_name:[["euler"]],scheduler:[["normal"]],denoise:["FLOAT"],images:["IMAGE"],filename_prefix:["STRING"],clip:["CLIP"],model:["MODEL"],positive:["CONDITIONING"],negative:["CONDITIONING"],latent_image:["LATENT"],samples:["LATENT"],vae:["VAE"]}}}]));
  const fetch=mock.method(globalThis,"fetch",async(input:string|URL|Request)=>String(input).endsWith("/system_stats")?Response.json({system:{comfyui_version:"test"}}):Response.json(objectInfo));
  t.after(()=>fetch.mock.restore());
  const catalog=await vi.discoverImageModels({endpoint:"http://comfy.test",modelsDirectory:models});const model=catalog.models.find(({architecture})=>architecture==="sd1.5");assert(model);assert.equal(model.validationStatus,"validated");assert.equal(model.commercialUse,"restricted");
  const api=join(home,"workflow.json"),workflowDirectory=join(home,"workflows",randomUUID());writeFileSync(api,JSON.stringify(graph));const first=await vi.importImageWorkflow(api,"unit-test-workflow","Unit Test",{endpoint:"http://comfy.test",workflowDirectory});
  assert.equal(first.validationStatus,"validated");assert.equal(first.graph["2"]!.inputs.text,"__DVS_POSITIVE_PROMPT__");assert.equal(first.graph["3"]!.inputs.text,"__DVS_NEGATIVE_PROMPT__");
  const second=await vi.importImageWorkflow(api,"unit-test-workflow","Unit Test v2",{endpoint:"http://comfy.test",workflowDirectory});assert.equal(second.version,2);
  assert.deepEqual(vi.listImageWorkflowVersions("unit-test-workflow",workflowDirectory).map(({version})=>version),[1,2]);
});

test("model discovery reports architecture dependencies, licensing and unsupported prompt controls",async(t)=>{
  const models=join(home,"architecture-models");for(const directory of ["diffusion_models","text_encoders","vae"])mkdirSync(join(models,directory),{recursive:true});
  const zName="z_image_turbo_int8_convrot.safetensors",zEncoder="qwen_3_4b_fp8_mixed.safetensors";writeFileSync(join(models,"diffusion_models",zName),"local z model");writeFileSync(join(models,"text_encoders",zEncoder),"local text encoder");writeFileSync(join(models,"vae","ae.safetensors"),"local vae");
  const fName="flux-2-klein-4b.safetensors",fEncoder="qwen_3_4b_fp4_flux2.safetensors";writeFileSync(join(models,"diffusion_models",fName),"local flux model");writeFileSync(join(models,"text_encoders",fEncoder),"local text encoder");writeFileSync(join(models,"vae","flux2-vae.safetensors"),"local vae");
  const nodes=["UNETLoader","CLIPLoader","VAELoader","CLIPTextEncode","EmptySD3LatentImage","ModelSamplingAuraFlow","KSampler","VAEDecode","SaveImage","EmptyFlux2LatentImage","Flux2Scheduler","KSamplerSelect"];
  const info=Object.fromEntries(nodes.map((name)=>[name,{input:{required:{}}}])) as Record<string,{input:{required:Record<string,unknown>}}>;
  info.UNETLoader!.input.required={unet_name:[[zName,fName]],weight_dtype:[["default"]]};info.CLIPLoader!.input.required={clip_name:[[zEncoder,fEncoder]],type:[["lumina2","flux2"]]};info.VAELoader!.input.required={vae_name:[["ae.safetensors","flux2-vae.safetensors"]]};
  const fetch=mock.method(globalThis,"fetch",async(input:string|URL|Request)=>String(input).endsWith("/system_stats")?Response.json({system:{comfyui_version:"test"}}):Response.json(info));t.after(()=>fetch.mock.restore());
  const catalog=await vi.discoverImageModels({endpoint:"http://comfy.test",modelsDirectory:models});
  const z=catalog.models.find((model)=>model.displayName===zName);const flux=catalog.models.find((model)=>model.displayName===fName);
  assert(z);assert.equal(z.architecture,"z-image");assert.equal(z.validationStatus,"validated");assert.equal(z.negativePromptBehavior,"unsupported");assert.equal(z.commercialUse,"allowed");assert.deepEqual(z.requiredTextEncoders,[zEncoder]);
  assert(flux);assert.equal(flux.architecture,"flux2");assert.equal(flux.validationStatus,"validated");assert.equal(flux.estimatedVramGb,13);assert.equal(flux.quantization?.includes("FP4"),true);
  writeFileSync(join(models,"diffusion_models",zName),"replacement model fixture with changed length");const refreshed=await vi.discoverImageModels({endpoint:"http://comfy.test",modelsDirectory:models});assert.notEqual(refreshed.models.find((model)=>model.displayName===zName)?.fileHash,z.fileHash,"model digest cache invalidates when the on-disk file size changes");
  await import("node:fs").then(({unlinkSync})=>unlinkSync(join(models,"vae","ae.safetensors")));
  const incomplete=await vi.discoverImageModels({endpoint:"http://comfy.test",modelsDirectory:models});const partial=incomplete.models.find((model)=>model.displayName===zName);assert(partial);assert.equal(partial.installationStatus,"partial");assert.equal(partial.validationStatus,"unvalidated");
});

test("measured benchmark and capacity calculations distinguish observed throughput from projection",()=>{
  const summary=vi.benchmarkSummary([{seconds:10,valid:true,bytes:1_000},{seconds:20,valid:false,bytes:3_000}]);
  assert.equal(summary.averageGenerationSeconds,15);assert.equal(summary.successRate,.5);assert.equal(summary.usablePerHour,120);
  const capacity=vi.estimateProductionCapacity({averageGenerationSeconds:15,usableRate:.5,images:25});assert.equal(capacity.estimatedMinutes,8);assert.equal(capacity.basis,"measured benchmark values");
});
