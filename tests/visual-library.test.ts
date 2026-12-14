import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

const workspace=mkdtempSync(join(tmpdir(),"dvs-visual-library-"));
process.env.DVS_WORKSPACE=workspace;
const library=await import("../src/production/phase2/visual-library.ts");
test.after(()=>rmSync(workspace,{recursive:true,force:true}));

test("visual library persists generated and imported assets without changing source paths",()=>{
  const source=join(workspace,"user-image.png");
  const item=library.registerVisualAsset({title:"Imported frame",path:source,hash:"sha256-test",source:"imported",width:1920,height:1080,format:"png",sizeBytes:123,qualityStatus:"passed",tags:["documentary"],metadata:{origin:"user-provided"}});
  assert.equal(library.getVisualAsset(item.id)?.path,source);
  assert.equal(library.listVisualAssets({projectId:"missing"}).length,0);
  assert.equal(library.listVisualAssets({query:"documentary"})[0]?.id,item.id);
  assert.equal(library.registerVisualAsset({title:"Imported frame",path:source,hash:"sha256-test",source:"imported",width:1920,height:1080,format:"png",sizeBytes:123,qualityStatus:"passed",tags:["documentary"],metadata:{}}).id,item.id);
  assert.equal(library.deleteVisualAssetReference(item.id,true).sourcePreserved,true);
});

test("visual prompt library versions edits in place and blocks locked prompts",()=>{
  const first=library.saveVersionedVisualPrompt({name:"Night exterior",positive:"{environment}, moody light",negative:"text",category:"documentary",tags:["night"],variables:["environment"]});
  const revised=library.saveVersionedVisualPrompt({id:first.id,name:"Night exterior",positive:"{environment}, practical lights",negative:"text",category:"documentary",tags:["night"],variables:["environment"]});
  assert.equal(revised.id,first.id);
  assert.equal(revised.version,2);
  assert.deepEqual(library.listSavedVisualPromptVersions(first.id).map(item=>item.version),[2,1]);
  assert.notEqual(revised.updatedAt,first.updatedAt);
  assert.equal(library.lockVisualPrompt(first.id,true).locked,true);
  assert.throws(()=>library.saveVersionedVisualPrompt({id:first.id,name:"Locked",positive:"Cannot edit"}),/Locked prompt/u);
  assert.throws(()=>library.deleteSavedVisualPrompt(first.id,true),/missing or locked/u);
  assert.equal(library.lockVisualPrompt(first.id,false).locked,false);
  assert.equal(library.deleteSavedVisualPrompt(first.id,true).deleted,true);
});

test("removing an asset from the library requires explicit confirmation",()=>{
  const item=library.registerVisualAsset({title:"Reference",path:join(workspace,"reference.png"),hash:"another-hash",source:"generated",width:512,height:512,format:"png",sizeBytes:55,qualityStatus:"passed",tags:[],metadata:{}});
  assert.throws(()=>library.deleteVisualAssetReference(item.id,false),/Confirm removal/u);
  assert.ok(library.getVisualAsset(item.id));
});
