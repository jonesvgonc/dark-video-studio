import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

const workspace=mkdtempSync(join(tmpdir(),"dvs-thumbnail-rights-"));
process.env.DVS_WORKSPACE=workspace;
delete process.env.DVS_UI_ALLOWED_ROOTS;
const {createApplicationServices}=await import("../src/production/phase2/application.ts");
const {registerVisualAsset}=await import("../src/production/phase2/visual-library.ts");
const app=createApplicationServices();
test.after(()=>rmSync(workspace,{recursive:true,force:true}));

function createReference(id:string,overrides:Record<string,unknown>={}){
  const path=join(workspace,`${id}.png`);
  const content=Buffer.from("local thumbnail reference fixture");
  writeFileSync(path,content);
  return registerVisualAsset({id,title:id,path,hash:createHash("sha256").update(content).digest("hex"),source:"imported",width:640,height:360,format:"png",sizeBytes:content.length,projectId:"thumbnail-project",qualityStatus:"passed",approval:"approved",tags:[],metadata:{origin:"user-provided",...overrides}});
}

const validRights={owner:"Studio",attribution:"Local reference supplied by the owner",licenseUrl:"https://example.org/license",commercialUse:true,derivativeUse:true,archival:false};

test("thumbnail reference rights are explicitly declared, persisted and removable",()=>{
  const asset=createReference("rights-roundtrip");
  const saved=app.visualLibrary.setThumbnailRights(asset.id,validRights);
  assert.equal(saved.status,"completed");
  assert.deepEqual(saved.data?.metadata.thumbnailReferenceRights,validRights);
  assert.equal(app.visualLibrary.setThumbnailRights(asset.id,{...validRights,licenseUrl:"http://example.org/license"}).status,"blocked");
  assert.equal(app.visualLibrary.setThumbnailRights(asset.id,{...validRights,commercialUse:false}).status,"blocked");
  assert.equal(app.visualLibrary.setThumbnailRights(asset.id,null).data?.metadata.thumbnailReferenceRights,undefined);
});

test("only approved, intact, rights-reviewed local references resolve for their project",()=>{
  const asset=createReference("valid-reference");
  assert.equal(app.visualLibrary.setThumbnailRights(asset.id,validRights).status,"completed");
  const result=app.visualLibrary.resolveThumbnailReferences("thumbnail-project",[asset.id]);
  assert.equal(result.status,"completed");
  assert.equal(result.data?.[0]?.file,asset.path);
  assert.equal(result.data?.[0]?.sha256,asset.hash);
  assert.equal(result.data?.[0]?.licenseUrl,validRights.licenseUrl);
  assert.equal(result.data?.[0]?.commercialUse,true);

  assert.equal(app.visualLibrary.resolveThumbnailReferences("other-project",[asset.id]).status,"blocked");
  assert.equal(app.visualLibrary.resolveThumbnailReferences("thumbnail-project",[asset.id,asset.id]).status,"blocked");
  assert.equal(app.visualLibrary.resolveThumbnailReferences("thumbnail-project",[asset.id,asset.id,asset.id,asset.id,asset.id]).status,"blocked");
});

test("unapproved, undeclared or modified reference assets are rejected",()=>{
  const pending=createReference("pending-reference",{thumbnailReferenceRights:validRights});
  assert.equal(app.visualLibrary.update(pending.id,{approval:"pending"}).status,"completed");
  assert.equal(app.visualLibrary.resolveThumbnailReferences("thumbnail-project",[pending.id]).status,"blocked");

  const undeclared=createReference("undeclared-reference");
  assert.equal(app.visualLibrary.resolveThumbnailReferences("thumbnail-project",[undeclared.id]).status,"blocked");

  const changed=createReference("changed-reference",{thumbnailReferenceRights:validRights});
  writeFileSync(changed.path,"replacement content");
  assert.equal(app.visualLibrary.resolveThumbnailReferences("thumbnail-project",[changed.id]).status,"blocked");
});
