import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AudioConfigurationStore, buildClonedVoiceProfile, voiceProfileSchema } from "../src/production/phase2/audio-configuration.ts";
import { configSchema } from "../src/production/phase2/config.ts";
import { GpuInferenceCoordinator } from "../src/production/phase2/gpu-inference.ts";

test("Chatterbox is a configurable local TTS provider with V3 multilingual controls",()=>{
  const config=configSchema.parse({id:"chatterbox-config",topic:"Local voice test",language:"pt",providers:{tts:"chatterbox",chatterbox:{languageId:"pt",exaggeration:.6,cfgWeight:.3}}});
  assert.equal(config.providers.tts,"chatterbox");
  assert.deepEqual(config.providers.chatterbox,{model:"multilingual-v3",languageId:"pt",exaggeration:.6,cfgWeight:.3});
  assert.equal(config.providers.llm,"editorial");
});

test("Chatterbox cloned voice profiles require explicit speaker authorization",()=>{
  const base={id:"authorized-voice",name:"Authorized voice",provider:"chatterbox",voice:"authorized-voice",language:"pt",source:"user-cloned",
    referenceAudioPath:"D:/voice-library/reference.wav",referenceAudioSha256:"a".repeat(64),createdAt:"2026-01-01T00:00:00.000Z",updatedAt:"2026-01-01T00:00:00.000Z"};
  assert.equal(voiceProfileSchema.safeParse(base).success,false);
  assert.equal(voiceProfileSchema.parse({...base,speakerAuthorization:"self",speakerConsentConfirmed:true}).speakerConsentConfirmed,true);
});

test("Chatterbox reference import consumes the selected file path without persisting it as a profile field",()=>{
  const profile=buildClonedVoiceProfile({id:"jones-reference-test",name:"Jones reference",language:"multi",accent:"",tone:"",pace:1,
    emotionalIntensity:.35,instructions:"",speakerAuthorization:"self",speakerConsentConfirmed:true,speakerAttribution:"",
    file:"E:/AudioAndImage/Voices/JonesVoicePortuguês.mp3"},{path:"E:/voice-library/reference.mp3",sha256:"a".repeat(64)},
    {durationSeconds:8.2,sampleRate:48_000,channels:2,peakDb:-3,silenceSeconds:.5});
  assert.equal(Object.hasOwn(profile,"file"),false);
  assert.equal(profile.referenceAudioPath,"E:/voice-library/reference.mp3");
  assert.equal(profile.referenceAudioSha256,"a".repeat(64));
  assert.equal(voiceProfileSchema.parse({...profile,createdAt:"2026-01-01T00:00:00.000Z",updatedAt:"2026-01-01T00:00:00.000Z"}).source,"user-cloned");
});

test("voice library import copies reference audio by content hash and keeps the original",()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-chatterbox-profile-"));
  try{
    const source=join(root,"speaker.wav"),profileFile=join(root,".studio","audio-configuration.json");
    writeFileSync(source,Buffer.from("local reference sample"));
    const original=readFileSync(source);
    const store=new AudioConfigurationStore(profileFile);
    const imported=store.importVoiceReferenceAudio("voice-profile",source);
    assert.equal(imported.bytes,original.length);
    assert.equal(readFileSync(imported.path).equals(original),true);
    assert.equal(readFileSync(source).equals(original),true);
    assert.match(imported.sha256,/^[a-f0-9]{64}$/u);
    assert.throws(()=>store.importVoiceReferenceAudio("voice-profile","missing.wav"),/not found/u);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test("voice profiles save immutable revisions and compare changed settings without mutating pinned versions",()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-chatterbox-versions-"));
  try{
    const store=new AudioConfigurationStore(join(root,"audio-configuration.json"));
    const first=store.saveVoice({id:"documentary-pt",name:"Documentary PT",provider:"chatterbox",voice:"documentary-pt",language:"pt",pace:1,emotionalIntensity:.35});
    const second=store.saveVoice({...first,tone:"Warm documentary",pace:1.1});
    assert.equal(first.version,1);assert.equal(second.version,2);
    assert.equal(store.getVoice("documentary-pt",1)?.pace,1);
    assert.deepEqual(store.compareVoiceVersions("documentary-pt",1,2).changes.map(change=>change.field),["tone","pace"]);
    assert.deepEqual(store.listVoiceVersions("documentary-pt").map(version=>version.version),[2,1]);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test("Chatterbox and ComfyUI serialize GPU inference across coordinator instances",async()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-gpu-lease-"));
  try{
    const file=join(root,"gpu.sqlite"),first=new GpuInferenceCoordinator(file),second=new GpuInferenceCoordinator(file);
    let active=0,maximum=0;
    const task=(coordinator:GpuInferenceCoordinator,owner:string)=>coordinator.run(owner,async()=>{
      active++;maximum=Math.max(maximum,active);await new Promise(resolve=>setTimeout(resolve,30));active--;
    });
    await Promise.all([task(first,"chatterbox"),task(second,"comfyui")]);
    assert.equal(maximum,1);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test("cancelled GPU waiters leave the shared lease available",async()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-gpu-cancel-"));
  try{
    const file=join(root,"gpu.sqlite"),first=new GpuInferenceCoordinator(file),second=new GpuInferenceCoordinator(file);
    let unlock!:()=>void;const held=first.run("chatterbox",()=>new Promise<void>(resolve=>{unlock=resolve;}));
    await new Promise(resolve=>setTimeout(resolve,10));
    const controller=new AbortController();let waiting!:()=>void;const isWaiting=new Promise<void>(resolve=>{waiting=resolve;});
    const cancelled=second.run("comfyui",async()=>undefined,{signal:controller.signal,onWaiting:waiting});await isWaiting;controller.abort();
    await assert.rejects(cancelled,{name:"AbortError"});unlock();await held;
    await second.run("comfyui",async()=>undefined);
  }finally{rmSync(root,{recursive:true,force:true});}
});
