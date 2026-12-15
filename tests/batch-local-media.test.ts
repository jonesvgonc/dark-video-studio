import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverLocalMediaBatch } from "../src/production/phase2/batch-local-media.ts";

test("batch discovery isolates ambiguous recordings and preserves manifest ordering",()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-batch-media-"));
  try{
    for(const name of ["good-project","ambiguous-project"]){mkdirSync(join(root,name));writeFileSync(join(root,name,"voice.wav"),"fixture");}
    writeFileSync(join(root,"ambiguous-project","other.mp3"),"fixture");
    writeFileSync(join(root,"good-project","image.png"),"fixture");
    writeFileSync(join(root,"good-project","production.json"),JSON.stringify({mode:"mixed-continuous",narration:"voice.wav",clips:[{id:"one",path:"image.png"}]}));
    const result=discoverLocalMediaBatch(root);assert.equal(result.items.length,1);assert.equal(result.errors.length,1);
    assert.equal(result.items[0]!.config.localProduction.clips[0]!.id,"one");
  }finally{rmSync(root,{recursive:true,force:true});}
});
