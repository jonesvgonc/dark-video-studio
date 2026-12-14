import assert from "node:assert/strict";
import test from "node:test";
import { analyzeProjectConfigImpact } from "../src/production/phase2/configuration-impact.ts";
import type { ArtifactRecord } from "../src/production/phase2/artifacts.ts";

const artifact=(type:ArtifactRecord["type"],id=type):ArtifactRecord=>({id,type,origin:"generated",path:`${id}.fixture`,contentHash:"a".repeat(64),version:1,dependencies:["script:source-v1"],generationStatus:"available",validation:{status:"passed"},createdAt:"2026-12-10T00:00:00.000Z"});

test("configuration diffs trace six changed settings into affected output types and artifact dependencies",()=>{
  const cases:[string,Record<string,unknown>,string[]][]=[
    ["language",{language:"pt"},["script","subtitles"]],
    ["videoTemplate",{videoTemplate:{templateId:"documentary",version:2,overrides:{}}},["timeline","preview-video"]],
    ["visualQualityPresetRef",{visualQualityPresetRef:{id:"high",version:2}},["visual-assets","quality-report","preview-video"]],
    ["visualSource",{visualSource:{policy:"ImportedAssetsOnly",ordering:"Hybrid",allowReuse:true,generateGapAssets:false,backgroundMode:"solid",backgroundColor:"#080910"}},["visual-assets","timeline"]],
    ["captions",{captions:{burn:true,highlight:true,fontScale:1,presetId:"accessible",presetVersion:1,corrections:{}}},["subtitles","preview-video"]],
    ["narrationProcessing",{narrationProcessing:{preset:"custom",loudnessNormalization:true}},["narration-audio","subtitles"]],
    ["ollamaEndpoint",{url:"http://127.0.0.1:11435"},["script","storyboard","visual-prompts"]],
    ["ollamaModel",{model:"qwen3:8b"},["script","storyboard","youtube-metadata"]],
    ["comfyuiEndpoint",{url:"http://127.0.0.1:8189"},["visual-assets","thumbnail","final-video"]],
    ["comfyuiCheckpoint",{name:"local.safetensors"},["visual-assets","thumbnail","production-package"]],
    ["fps",{fps:60},["timeline","final-video"]],
  ];
  for(const [field,change,expected] of cases){const rows=expected.map((type)=>artifact(type as ArtifactRecord["type"]));const result=analyzeProjectConfigImpact({[field]:"old"},{[field]:change[field]??change},rows);
    assert.equal(result.changedFields.includes(field),true);assert.deepEqual([...new Set(result.availableArtifacts.map(item=>item.type))].sort(),[...new Set(expected)].sort());
    assert(result.artifactImpact.every(item=>item.changedFields.includes(field)&&item.dependencyArtifactIds.includes("script:source-v1")));}
});

test("impact matrix includes narrative, input, research and render safety settings",()=>{
  const cases:[string,unknown,string[]][]=[
    ["audience","developers",["script","youtube-metadata"]],
    ["style","investigative",["storyboard","visual-assets"]],
    ["callToAction","subscribe",["script","narration-audio"]],
    ["renderAuthorization","authorized-direct-final",["final-video","production-package"]],
    ["inputs",{script:"fixture",narrationAudio:"voice.wav"},["audio-alignment","storyboard"]],
    ["visualPromptParsing","paragraphs",["visual-prompts","visual-assets"]],
    ["researchAssessment",{preferredFactCount:16},["research","script"]],
    ["narration",{rate:1.05},["narration-audio","subtitles"]],
    ["audio",{music:{file:"music.wav"}},["narration-audio","final-video"]],
  ];
  for(const [field,value,expected] of cases){const rows=expected.map((type)=>artifact(type as ArtifactRecord["type"]));const result=analyzeProjectConfigImpact({[field]:null},{[field]:value},rows);
    assert.deepEqual([...new Set(result.availableArtifacts.map(item=>item.type))].sort(),[...new Set(expected)].sort(),field);
    assert(result.artifactImpact.every(item=>item.changedFields.includes(field)&&item.dependencyArtifactIds.includes("script:source-v1")),field);}
});

test("configuration impact ignores unchanged settings and unrelated or stale artifacts",()=>{
  const current={language:"pt",fps:30};const next={language:"pt",fps:30};const rows=[artifact("script"),{...artifact("visual-assets"),generationStatus:"stale" as const}];
  assert.deepEqual(analyzeProjectConfigImpact(current,next,rows),{changedFields:[],affectedOutputs:[],availableArtifacts:[],artifactImpact:[]});
});

test("configuration impact detects added optional fields and ignores object key ordering",()=>{
  const current={providers:{llm:"editorial",tts:"piper"}};const next={providers:{tts:"piper",llm:"editorial"},renderAuthorization:"authorized-direct-final"};
  const result=analyzeProjectConfigImpact(current,next,[artifact("final-video"),artifact("production-package")]);
  assert.deepEqual(result.changedFields,["renderAuthorization"]);assert.deepEqual(result.affectedOutputs,["preview-video","final-video","production-package"]);
  assert.deepEqual(result.availableArtifacts.map(item=>item.type).sort(),["final-video","production-package"]);
});
