import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cleanSafeCache, inspectSafeCaches, inspectStorage } from "../src/production/phase2/storage-manager.ts";

test("storage inventory counts only application and production output files and never deletes",()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-storage-inventory-"));
  try{
    mkdirSync(join(root,".studio","cache"),{recursive:true});mkdirSync(join(root,"out","project-1"),{recursive:true});mkdirSync(join(root,"private"),{recursive:true});
    writeFileSync(join(root,".studio","cache","entry.json"),"cache");writeFileSync(join(root,"out","project-1","final.mp4"),"video");writeFileSync(join(root,"private","outside.txt"),"not inventoried");
    const report=inspectStorage(root);assert.deepEqual(report.totals,{files:2,bytes:10});assert.equal(report.groups.length,2);assert.equal(report.destructiveOperationsAvailable,false);
    assert.equal(JSON.stringify(report).includes("outside.txt"),false);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test("storage inventory treats missing directories as empty",()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-storage-empty-"));
  try{assert.deepEqual(inspectStorage(root),{groups:[],totals:{files:0,bytes:0},inspectionErrors:0,destructiveOperationsAvailable:false});}
  finally{rmSync(root,{recursive:true,force:true});}
});

test("safe cache cleanup requires confirmed unchanged inventory and removes only hash-named derived caches",()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-cache-cleanup-"));
  try{
    const cache=join(root,".studio","creative","waveforms");const transcription=join(root,".studio","creative","transcriptions");mkdirSync(cache,{recursive:true});mkdirSync(transcription,{recursive:true});mkdirSync(join(root,".studio","projects","keep"),{recursive:true});mkdirSync(join(root,"out","keep"),{recursive:true});
    const eligible=join(cache,"a".repeat(64)+".json"),unrecognized=join(cache,"notes.json"),otherCache=join(transcription,"b".repeat(64)+".json"),project=join(root,".studio","projects","keep","project.json"),artifact=join(root,"out","keep","preview.mp4");
    writeFileSync(eligible,"waveform-cache");writeFileSync(unrecognized,"keep this");writeFileSync(otherCache,"transcript-cache");writeFileSync(project,"project");writeFileSync(artifact,"video");
    const preview=inspectSafeCaches(root);const waveforms=preview.find(item=>item.id==="audio-waveforms")!;assert.equal(waveforms.files,1);assert.equal(waveforms.ignoredFiles,1);
    assert.throws(()=>cleanSafeCache(root,"audio-waveforms",{confirmed:false,inventoryToken:waveforms.inventoryToken}),/confirmation/u);
    writeFileSync(join(cache,"c".repeat(64)+".json"),"new concurrent entry");assert.throws(()=>cleanSafeCache(root,"audio-waveforms",{confirmed:true,inventoryToken:waveforms.inventoryToken}),/changed/u);
    const refreshed=inspectSafeCaches(root).find(item=>item.id==="audio-waveforms")!;const result=cleanSafeCache(root,"audio-waveforms",{confirmed:true,inventoryToken:refreshed.inventoryToken});
    assert.equal(result.deletedFiles,2);assert.equal(result.sourceFilesPreserved,true);assert.equal(result.projectsPreserved,true);assert.equal(result.artifactsPreserved,true);
    assert.equal(existsSync(eligible),false);assert.equal(existsSync(unrecognized),true);assert.equal(existsSync(otherCache),true);assert.equal(existsSync(project),true);assert.equal(existsSync(artifact),true);
  }finally{rmSync(root,{recursive:true,force:true});}
});
