import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const workspace=mkdtempSync(join(tmpdir(),"dvs-creative-studio-"));
process.env.DVS_WORKSPACE=workspace;
const {ffmpeg}=await import("../src/production/io.ts");
const {createCreativeStudioServices}=await import("../src/production/phase2/creative-services.ts");
const {inspectAudioFile}=await import("../src/production/phase2/audio-batch.ts");
const {readLocalText}=await import("../src/production/phase2/ui-workspace.ts");
const importedText=join(workspace,"source.md");writeFileSync(importedText,"# Imported script\n\nThe editor keeps source text versioned.\n");
const audioPath=join(workspace,"recording.wav");mkdirSync(workspace,{recursive:true});ffmpeg(["-f","lavfi","-i","sine=frequency=440:duration=0.6","-ac","1","-ar","24000","-y",audioPath]);
const services=createCreativeStudioServices({runNarration:async()=>{throw new Error("Network narration is not part of this test")},inspectAudio:inspectAudioFile,
  readScript:(path)=>readLocalText(path,"script"),ttsProviders:()=>["piper","gemini"]});
after(()=>{rmSync(workspace,{recursive:true,force:true});delete process.env.DVS_WORKSPACE;});

test("Script Studio imports, saves, checkpoints, restores, exports and calculates narration statistics",()=>{
  const script=services.scripts.import({path:importedText,language:"pt-BR"});
  assert.equal(script.payload.source,"manual");assert.match(script.payload.content,/versioned/u);
  const saved=services.scripts.save(script.id,{content:"# Imported script\n\nSaved content.",expectedUpdatedAt:script.updatedAt});
  assert.match(saved.payload.content,/Saved content/u);
  const checkpoint=services.scripts.checkpoint(script.id,"Save v2");assert.equal(checkpoint.version,2);
  assert.equal(services.scripts.versions(script.id).length,2);
  assert.equal(services.scripts.statistics(script.id).words,2);
  assert.match(services.scripts.export(script.id,"text").content,/Saved content/u);
  const restored=services.scripts.restore(script.id,1);assert.equal(restored.version,3);assert.match(restored.payload.content,/versioned/u);
  assert.match(readFileSync(importedText,"utf8"),/versioned/u,"the imported source must remain unchanged");
});

test("Audio Studio registers the imported recording and creates a real cached waveform without modifying it",()=>{
  const audio=services.audio.import({path:audioPath,language:"pt-BR"});
  assert.equal(audio.source,"original");assert.ok(audio.durationSeconds>0.5);
  const initial=readFileSync(audioPath);const waveform=services.audio.waveform(audio.id,240);assert.equal(waveform.peaks.length,240);assert.ok(waveform.peaks.some((peak:number)=>peak>0));
  const cached=services.audio.waveform(audio.id,240);assert.equal(cached.cached,true);
  const processed=services.audio.process(audio.id,"natural");assert.ok(existsSync(processed.processed.path));assert.ok(existsSync(audioPath));
  assert.equal(services.audio.versions(audio.id).length,2);
  assert.equal(inspectAudioFile(audioPath).valid,true);assert.deepEqual(readFileSync(audioPath),initial);
});
