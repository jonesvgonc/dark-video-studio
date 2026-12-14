import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const home=join(tmpdir(),`dvs-creator-profiles-${process.pid}`);process.env.DVS_WORKSPACE=home;
mkdirSync(join(home,".studio"),{recursive:true});
const legacy=new DatabaseSync(join(home,".studio","creative-studio.sqlite"));
legacy.exec("CREATE TABLE creator_profiles(id TEXT PRIMARY KEY,name TEXT NOT NULL,data TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);");
legacy.prepare("INSERT INTO creator_profiles VALUES(?,?,?,?,?)").run("legacy-creator","Legacy Creator",JSON.stringify({approvedInformation:"User supplied facts"}),"2026-01-01T00:00:00.000Z","2026-01-01T00:00:00.000Z");legacy.close();
const creative=await import("../src/production/phase2/creative-studio.ts");
test.after(()=>rmSync(home,{recursive:true,force:true}));

test("creator profile migration preserves existing data and creates immutable versions",()=>{
  const migrated=creative.getCreatorProfile("legacy-creator");assert.equal(migrated?.version,1);assert.equal(migrated?.data.approvedInformation,"User supplied facts");
  const created=creative.createCreatorProfile({id:"creator-one",name:"Creator One",data:{approvedInformation:"Approved bio",professionalBackground:"User-provided work"}});
  assert.equal(created.version,1);const revised=creative.updateCreatorProfile(created.id,{name:"Creator One Updated",data:{approvedInformation:"Revised bio"}});
  assert.equal(revised.version,2);assert.equal(creative.getCreatorProfile(created.id,1)?.data.approvedInformation,"Approved bio");
  const historical=creative.getCreatorProfile(created.id,1)!;assert.throws(()=>creative.authorizeCreatorProfileForScript(historical,false),/Explicit per-request authorization/u);
  assert.deepEqual(creative.authorizeCreatorProfileForScript(historical,true),{id:created.id,version:1,information:"Approved bio"});
  assert.deepEqual(creative.listCreatorProfileVersions(created.id).map(item=>item.version),[2,1]);
  const duplicate=creative.manageCreatorProfile(created.id,"duplicate");assert.equal(duplicate.version,1);assert.equal(duplicate.data.approvedInformation,"Revised bio");
  creative.manageCreatorProfile(created.id,"archive");assert.equal(creative.getCreatorProfile(created.id)?.archived,true);assert.equal(creative.listCreatorProfiles().some(item=>item.id===created.id),false);
  creative.manageCreatorProfile(created.id,"restore");assert.equal(creative.getCreatorProfile(created.id)?.archived,false);
  assert.throws(()=>creative.updateCreatorProfile(created.id,{name:"   "}),/cannot be empty/u);
});
