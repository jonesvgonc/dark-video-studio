import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { AudioConfigurationStore } from "../src/production/phase2/audio-configuration.ts";

test("voice profiles persist immutable revisions and audio presets retain built-ins",()=>{
  const directory=mkdtempSync(join(tmpdir(),"dvs-audio-config-")),file=join(directory,"audio-config.json");
  const store=new AudioConfigurationStore(file);
  const first=store.saveVoice({id:"pt-narrator",name:"Narrador PT",provider:"piper",voice:"pt_BR-cadu-medium",language:"pt",tone:"documentary"});
  const second=store.saveVoice({id:"pt-narrator",name:"Narrador PT",provider:"piper",voice:"pt_BR-faber-medium",language:"pt",tone:"warm"});
  assert.equal(first.version,1);assert.equal(second.version,2);assert.equal(store.getVoice("pt-narrator",1)?.voice,"pt_BR-cadu-medium");
  assert.deepEqual(store.listVoices().filter(x=>x.id==="pt-narrator").map(x=>x.version),[2]);
  assert.equal(new AudioConfigurationStore(file).getVoice("pt-narrator")?.voice,"pt_BR-faber-medium");
  assert.throws(()=>store.saveVoice({id:"pt-narrator",name:"bad",provider:"unknown",voice:"x"}));
  const defaults=store.listProcessingPresets();assert.ok(defaults.some(x=>x.id==="documentary"));
  assert.equal(store.getProcessingPreset("documentary",1)?.id,"documentary");
  const saved=store.saveProcessingPreset({id:"gentle",name:"Gentle",options:defaults.find(x=>x.id==="natural")?.options});
  assert.equal(saved.version,1);assert.equal(new AudioConfigurationStore(file).listProcessingPresets().find(x=>x.id==="gentle")?.options.loudnessNormalization,false);
  const partial=store.saveProcessingPreset({id:"gentle",name:"Gentle",options:{trimLeadingSilence:false}});assert.equal(partial.version,2);assert.equal(partial.options.minSilenceSeconds,.4);assert.deepEqual(store.listProcessingPresets().filter(x=>x.id==="gentle").map(x=>x.version),[2]);assert.equal(store.getProcessingPreset("gentle",1)?.options.loudnessNormalization,false);assert.equal(store.getProcessingPreset("gentle",2)?.options.trimLeadingSilence,false);assert.equal(store.getProcessingPreset("gentle",3),undefined);
  const persisted=JSON.parse(readFileSync(file,"utf8")) as {voiceProfiles:{version:number}[]};assert.deepEqual(persisted.voiceProfiles.map(x=>x.version),[1,2]);
});
