import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ProductionProfileStore, applyProductionProfile, productionProfileSchema } from "../src/production/phase2/production-profiles.ts";

test("Production Profile schema roundtrips the complete structured defaults and immutable registry references",()=>{
  const parsed=productionProfileSchema.parse({id:"complete-profile",name:"Complete profile",category:"documentary",defaults:{mode:"script-audio",format:"shorts",language:"en",duration:75,audience:"developers",style:"investigative",fps:60,outputs:["script","narration-audio","preview-video"],scriptTemplate:{id:"history-template",version:4},videoTemplate:{id:"shorts",version:3},ttsProvider:"piper",voice:"en_US-lessac-medium",imageProvider:"comfyui",visualPolicy:"HybridAssets",visualOrdering:"Semantic",subtitlePreset:"shorts",audioProcessingPreset:"natural",voiceProfile:{id:"narrator-en",version:2},audioProcessingProfile:{id:"audio-clean",version:5},qualityPreset:{id:"film-grain",version:7},googleTaskModels:{scriptGeneration:"gemini-3.8-flash",metadataGeneration:"gemini-3.5-flash-lite"},policy:"preview-approval",llmProvider:"ollama"}});
  const roundtrip=productionProfileSchema.parse(JSON.parse(JSON.stringify(parsed)));
  assert.deepEqual(roundtrip.defaults,parsed.defaults);
  assert.deepEqual(roundtrip.defaults.scriptTemplate,{id:"history-template",version:4});
  assert.deepEqual(roundtrip.defaults.qualityPreset,{id:"film-grain",version:7});
  assert.deepEqual(roundtrip.defaults.googleTaskModels,{scriptGeneration:"gemini-3.8-flash",metadataGeneration:"gemini-3.5-flash-lite"});
  assert.throws(()=>productionProfileSchema.parse({id:"bad-route-profile",name:"Bad routes",defaults:{googleTaskModels:{scriptGeneration:"unknown-model"}}}),/registered Gemini text model/u);
});

test("Production Profile pins task-based Gemini model overrides without erasing other project routes",()=>{
  const dir=mkdtempSync(join(tmpdir(),"dvs-profile-model-routes-"));const store=new ProductionProfileStore(join(dir,"profiles.sqlite"));
  try{
    const profile=store.create({id:"task-routes",name:"Task routes",defaults:{googleTaskModels:{scriptGeneration:"gemini-3.8-flash"}}});
    const resolved=applyProductionProfile({id:"routed-project",providers:{llm:"gemini",googleTaskModels:{metadataGeneration:"gemini-3.5-flash-lite"}}},profile) as Record<string,unknown>;
    assert.deepEqual((resolved.providers as Record<string,unknown>).googleTaskModels,{scriptGeneration:"gemini-3.8-flash",metadataGeneration:"gemini-3.5-flash-lite"});
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

test("Production Profile pins cloud LLM task route, fallback order and preset",()=>{
  const dir=mkdtempSync(join(tmpdir(),"dvs-profile-cloud-routes-"));const store=new ProductionProfileStore(join(dir,"profiles.sqlite"));
  try{
    const profile=store.create({id:"cloud-route-snapshot",name:"Cloud route snapshot",defaults:{llmProvider:"openrouter",llmRoutingPreset:"openrouter-free-only",
      llmTaskRouting:{scriptGeneration:{provider:"openrouter",model:"org/model:free"}},llmFallbacks:[{provider:"gemini",model:"gemini-3.8-flash"}]}});
    const resolved=applyProductionProfile({id:"project",providers:{llm:"ollama",llmTaskRouting:{}}},profile) as Record<string,unknown>;
    assert.deepEqual(resolved.providers,{llm:"openrouter",llmRoutingPreset:"openrouter-free-only",llmTaskRouting:{scriptGeneration:{provider:"openrouter",model:"org/model:free"}},llmFallbacks:[{provider:"gemini",model:"gemini-3.8-flash"}]});
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

test("Production Profiles persist immutable versions and seed only missing supported presets",()=>{
  const dir=mkdtempSync(join(tmpdir(),"dvs-profiles-"));const store=new ProductionProfileStore(join(dir,"profiles.sqlite"));
  try{
    const seeded=store.get("imported-audio-images");assert.ok(seeded);assert.equal(seeded.defaults.visualPolicy,"ImportedAssetsOnly");
    const profile=store.create({id:"custom-local",name:"Local Commentary",category:"custom",defaults:{mode:"audio-images",outputs:["preview-video"],visualPolicy:"ImportedAssetsOnly",ttsProvider:"piper",voiceProfile:{id:"pt-narrator",version:2},audioProcessingProfile:{id:"gentle",version:1}}});
    const next=store.update(profile.id,{description:"Updated description",defaults:{...profile.defaults,duration:120}});
    assert.equal(next.version,2);assert.equal(store.get(profile.id,1)?.defaults.duration,60);assert.equal(store.get(profile.id)?.defaults.duration,120);
    const copy=store.duplicate(profile.id,"custom-local-copy","Local Commentary copy");assert.equal(copy.version,1);assert.equal(copy.defaults.duration,120);
    assert.equal(store.archive(profile.id,false).active,false);assert.equal(store.get(profile.id),undefined);assert.equal(store.get(profile.id,1)?.id,profile.id);
    assert.equal(store.list({includeArchived:true}).some(item=>item.id===profile.id&&!item.active),true);
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

test("Production Profile application keeps project identity and user content while applying profile defaults",()=>{
  const dir=mkdtempSync(join(tmpdir(),"dvs-profile-resolution-"));const store=new ProductionProfileStore(join(dir,"profiles.sqlite"));
  try{
    const profile=store.create({id:"audio-profile-bound",name:"Audio profile bound",category:"custom",defaults:{mode:"audio-images",outputs:["preview-video"],visualPolicy:"ImportedAssetsOnly",ttsProvider:"piper",voiceProfile:{id:"pt-narrator",version:2},audioProcessingProfile:{id:"gentle",version:1}}});
    const original={id:"existing-project",topic:"My recorded narration",duration:90,language:"en"};
    const resolved=applyProductionProfile(original,profile);
    assert.equal(resolved.id,original.id);assert.equal(resolved.topic,original.topic);assert.equal(resolved.language,"en");assert.equal(resolved.duration,90);
    assert.deepEqual(((resolved as Record<string,unknown>).visualSource as {policy:string}).policy,"ImportedAssetsOnly");
    assert.deepEqual((resolved as Record<string,unknown>).voiceProfileRef,{id:"pt-narrator",version:2});assert.deepEqual((resolved as Record<string,unknown>).audioProcessingProfileRef,{id:"gentle",version:1});
    assert.equal(((resolved as Record<string,unknown>).productionProfile as {version:number}).version,profile.version);
    assert.equal(JSON.stringify(resolved).includes("API_KEY"),false);
    const clearedProfile=store.create({id:"clear-audio-profile",name:"Clear audio profile",category:"custom",defaults:{voiceProfile:null,audioProcessingProfile:null,audioProcessingPreset:"natural"}});
    const cleared=applyProductionProfile({...original,voiceProfileRef:{id:"pt-narrator",version:2},voiceProfile:{id:"pt-narrator",version:2,snapshot:{voice:"pt_BR-cadu-medium"}},audioProcessingProfileRef:{id:"gentle",version:1},audioProcessingProfile:{id:"gentle",version:1,snapshot:{}},providers:{tts:"piper",voice:"pt_BR-cadu-medium"},narrationProcessing:{preset:"custom",trimLeadingSilence:true}},clearedProfile) as Record<string,unknown>;
    assert.equal(Object.hasOwn(cleared,"voiceProfileRef"),false);assert.equal(Object.hasOwn(cleared,"audioProcessingProfileRef"),false);assert.equal((cleared.providers as Record<string,unknown>).voice,undefined);assert.equal((cleared.narrationProcessing as {preset:string;trimLeadingSilence:boolean}).preset,"natural");assert.equal(typeof (cleared.narrationProcessing as {trimLeadingSilence:boolean}).trimLeadingSilence,"boolean");
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

test("sparse Production Profiles apply only selected defaults while retaining other values for reference",()=>{
  const dir=mkdtempSync(join(tmpdir(),"dvs-profile-partial-defaults-"));const store=new ProductionProfileStore(join(dir,"profiles.sqlite"));
  try{
    const profile=store.create({id:"partial-defaults",name:"Partial defaults",category:"custom",defaults:{language:"pt",duration:120,visualPolicy:"ImportedAssetsOnly"},specifiedDefaults:["visualPolicy"]});
    const original={id:"partial-project",topic:"Existing narration",language:"en",duration:90,visualSource:{policy:"GeneratedAssetsOnly"}};
    const resolved=applyProductionProfile(original,profile) as Record<string,unknown>;
    assert.equal(resolved.language,"en");assert.equal(resolved.duration,90);
    assert.deepEqual((resolved.visualSource as {policy:string}).policy,"ImportedAssetsOnly");
    const next=store.update(profile.id,{defaults:{...profile.defaults,duration:150},specifiedDefaults:["visualPolicy","duration"]});
    assert.deepEqual(next.specifiedDefaults,["visualPolicy","duration"]);
    const applied=applyProductionProfile(original,next) as Record<string,unknown>;
    assert.equal(applied.duration,150);assert.equal(applied.language,"en");
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

test("Production Profile preserves the explicit render approval policy in resolved project configuration",()=>{
  const dir=mkdtempSync(join(tmpdir(),"dvs-profile-render-policy-"));const store=new ProductionProfileStore(join(dir,"profiles.sqlite"));
  try{
    const direct=store.create({id:"direct-final-profile",name:"Direct Final",category:"custom",defaults:{policy:"direct-final"}});
    const review=store.create({id:"review-profile",name:"Review First",category:"custom",defaults:{policy:"preview-approval"}});
    assert.equal((applyProductionProfile({id:"direct-project",renderAuthorization:"approval-required"},direct) as Record<string,unknown>).renderAuthorization,"authorized-direct-final");
    assert.equal((applyProductionProfile({id:"review-project",renderAuthorization:"authorized-direct-final"},review) as Record<string,unknown>).renderAuthorization,"approval-required");
    assert.equal((applyProductionProfile({id:"draft-project"},store.create({id:"draft-profile",name:"Draft",category:"custom",defaults:{policy:"save-draft"}})) as Record<string,unknown>).renderAuthorization,"approval-required");
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

test("Production Profile pins exact image quality preset version into project configuration",()=>{
  const dir=mkdtempSync(join(tmpdir(),"dvs-profile-quality-"));const store=new ProductionProfileStore(join(dir,"profiles.sqlite"));
  try{
    const profile=store.create({id:"quality-bound",name:"Quality Bound",category:"custom",defaults:{qualityPreset:{id:"cinematic",version:3}}});
    const resolved=applyProductionProfile({id:"quality-project",topic:"Visual quality project"},profile) as Record<string,unknown>;
    assert.deepEqual(resolved.visualQualityPresetRef,{id:"cinematic",version:3});
    const cleared=store.create({id:"quality-clear",name:"Quality clear",category:"custom",defaults:{qualityPreset:null}});
    const without=applyProductionProfile({...resolved,visualQualityPresetRef:{id:"cinematic",version:2}},cleared) as Record<string,unknown>;
    assert.equal(Object.hasOwn(without,"visualQualityPresetRef"),false);
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

