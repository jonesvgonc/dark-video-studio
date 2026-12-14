import assert from "node:assert/strict";
import test from "node:test";
import { resetConfigurationOverride, resolveConfigurationInheritance } from "../src/production/phase2/configuration-inheritance.ts";

test("configuration scopes resolve deterministically with per-field provenance",()=>{
  const result=resolveConfigurationInheritance([
    {scope:"project-override",values:{duration:90,providers:{tts:"piper"},outputs:["script"]}},
    {scope:"application-defaults",values:{language:"pt",duration:60,providers:{llm:"ollama",tts:"gemini"},outputs:["preview-video"]}},
    {scope:"production-profile",values:{duration:120,providers:{image:"comfyui"}}},
  ]);
  assert.deepEqual(result.config,{language:"pt",duration:90,providers:{llm:"ollama",tts:"piper",image:"comfyui"},outputs:["script"]});
  assert.deepEqual(result.provenance,{language:"application-defaults",duration:"project-override","providers.llm":"application-defaults","providers.tts":"project-override","providers.image":"production-profile",outputs:"project-override"});
  assert.deepEqual(result.appliedScopes,["application-defaults","production-profile","project-override"]);
});

test("reset removes only the requested override and exposes the profile value on the next resolution",()=>{
  const current={duration:90,providers:{tts:"piper",llm:"ollama"}};const next=resetConfigurationOverride(current,"providers.tts");
  assert.deepEqual(current,{duration:90,providers:{tts:"piper",llm:"ollama"}});assert.deepEqual(next,{duration:90,providers:{llm:"ollama"}});
  const resolved=resolveConfigurationInheritance([{scope:"application-defaults",values:{duration:60,providers:{tts:"gemini"}}},{scope:"production-profile",values:{duration:120,providers:{tts:"piper"}}},{scope:"project-override",values:next}]);
  assert.equal(resolved.config.duration,90);assert.equal((resolved.config.providers as Record<string,unknown>).tts,"piper");assert.equal(resolved.provenance["providers.tts"],"production-profile");assert.equal(resolved.provenance.duration,"project-override");
});

test("scope resolver rejects duplicate scopes and reset rejects unsafe property paths",()=>{
  assert.throws(()=>resolveConfigurationInheritance([{scope:"application-defaults",values:{}},{scope:"application-defaults",values:{}}]),/once/u);
  assert.throws(()=>resetConfigurationOverride({providers:{tts:"piper"}},"providers.__proto__.polluted"),/Invalid/u);
});
