import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { effectiveBatchConcurrency, GeneralSettingsStore } from "../src/production/phase2/general-settings.ts";

test("general settings validate, persist across store instances and reject unknown or invalid values",()=>{
  const directory=mkdtempSync(join(tmpdir(),"dvs-general-settings-"));const file=join(directory,"settings.json");
  try{
    const first=new GeneralSettingsStore(file);const defaults=first.get();assert.equal(defaults.language,"pt");assert.equal(defaults.duration,60);assert.equal(defaults.videoTemplateId,"documentary");assert.equal(defaults.llmProvider,"editorial");
    const updated=first.update({language:"en",duration:120,format:"shorts",fps:60,outputs:["script"],llmProvider:"ollama",llmRoutingPreset:"free-cloud-balanced",llmTaskRouting:{scriptGeneration:{provider:"openrouter",model:"org/model:free"}},llmFallbacks:[{provider:"gemini",model:"gemini-3.8-flash"}],ollamaEndpoint:"http://127.0.0.1:11434",ollamaModel:"qwen3:8b",imageProvider:"comfyui",comfyuiEndpoint:"http://127.0.0.1:8188",comfyuiCheckpoint:"checkpoint.safetensors",transcriptionProvider:"faster-whisper",googleTaskModels:{scriptGeneration:"gemini-3.8-flash",topicAnalysis:"gemini-3.5-flash-lite"},voiceProfile:{id:"narrator-pt",version:2},audioProcessingProfile:{id:"gentle",version:3},resources:{maxConcurrentProjects:3,maxConcurrentTts:2,maxConcurrentFfmpeg:3,maxConcurrentRemotion:2}});assert.equal(updated.language,"en");assert.equal(updated.llmProvider,"ollama");assert.equal(updated.llmRoutingPreset,"free-cloud-balanced");assert.deepEqual(updated.llmTaskRouting.scriptGeneration,{provider:"openrouter",model:"org/model:free"});assert.deepEqual(updated.llmFallbacks,[{provider:"gemini",model:"gemini-3.8-flash"}]);assert.equal(updated.transcriptionProvider,"faster-whisper");assert.equal(updated.googleTaskModels.scriptGeneration,"gemini-3.8-flash");assert.equal(updated.ollamaModel,"qwen3:8b");assert.equal(updated.comfyuiCheckpoint,"checkpoint.safetensors");assert.deepEqual(updated.voiceProfile,{id:"narrator-pt",version:2});assert.deepEqual(updated.audioProcessingProfile,{id:"gentle",version:3});assert.equal(updated.resources.maxConcurrentProjects,3);assert.equal(updated.resources.maxConcurrentTts,2);assert.equal(updated.resources.maxConcurrentFfmpeg,3);assert.equal(updated.resources.maxConcurrentRemotion,2);
    const reopened=new GeneralSettingsStore(file);assert.deepEqual(reopened.get(),updated);
    assert.throws(()=>reopened.update({duration:0}),/too_small/u);assert.throws(()=>reopened.update({workspace:"C:\\outside"}),/unrecognized_keys/u);assert.throws(()=>reopened.update({googleTaskModels:{scriptGeneration:"unregistered-model"}}),/registered Gemini text model/u);assert.throws(()=>reopened.update({ollamaEndpoint:"http://user:pass@127.0.0.1:11434"}),/credentials|origin/u);assert.throws(()=>reopened.update({comfyuiEndpoint:"http://127.0.0.1:8188/api"}),/origin|path/u);
    assert.equal(reopened.get().duration,120);
    assert.throws(()=>reopened.update({resources:{maxConcurrentTts:9}}),/too_big/u);
    const reset=reopened.reset();assert.equal(reset.duration,60);assert.equal(reset.language,"pt");assert.equal(reset.scriptTemplateId,undefined);assert.equal(reset.resources.maxConcurrentProjects,1);assert.equal(reset.resources.maxConcurrentTts,1);assert.equal(new GeneralSettingsStore(file).get().duration,60);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test("global project concurrency cap can only lower a batch scheduler's requested limit",()=>{
  assert.equal(effectiveBatchConcurrency(2,5,4),2);assert.equal(effectiveBatchConcurrency(4,3,2),2);assert.equal(effectiveBatchConcurrency(4,2),2);
  assert.throws(()=>effectiveBatchConcurrency(0,2),/between 1 and 8/u);
});
