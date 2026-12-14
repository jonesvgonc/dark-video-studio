import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const home=mkdtempSync(join(tmpdir(),"dvs-channel-profiles-"));process.env.DVS_WORKSPACE=home;mkdirSync(join(home,".studio"),{recursive:true});
const legacy=new DatabaseSync(join(home,".studio","creative-studio.sqlite"));
legacy.exec("CREATE TABLE channel_profiles(id TEXT PRIMARY KEY,name TEXT NOT NULL,current_version INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE TABLE channel_profile_versions(id TEXT NOT NULL,version INTEGER NOT NULL,name TEXT NOT NULL,data TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(id,version));");
legacy.prepare("INSERT INTO channel_profiles VALUES(?,?,?,?,?)").run("legacy-channel","Legacy Channel",2,"2026-01-01T00:00:00.000Z","2026-01-02T00:00:00.000Z");
legacy.prepare("INSERT INTO channel_profile_versions VALUES(?,?,?,?,?)").run("legacy-channel",1,"Legacy Channel",JSON.stringify({channelName:"Original channel"}),"2026-01-01T00:00:00.000Z");
legacy.prepare("INSERT INTO channel_profile_versions VALUES(?,?,?,?,?)").run("legacy-channel",2,"Legacy Channel",JSON.stringify({channelName:"Current channel"}),"2026-01-02T00:00:00.000Z");legacy.close();
const creative=await import("../src/production/phase2/creative-studio.ts");
test.after(()=>rmSync(home,{recursive:true,force:true}));

test("channel profiles persist typed user-supplied fields and immutable versions across restart",()=>{
  const migrated=creative.getChannelProfile("legacy-channel");assert.equal(migrated?.archived,false);assert.equal(migrated?.version,2);assert.equal(migrated?.data.channelName,"Current channel");assert.equal(creative.getChannelProfile("legacy-channel",1)?.data.channelName,"Original channel");
  const created=creative.createChannelProfile({id:"sample-channel",name:"Sample Channel",data:{channelName:"Provided channel",handle:"@provided",about:"User supplied description",defaultDescriptionBlocks:["Follow the channel"],defaultTags:["documentary"],hashtags:["#history"],disclosureText:"User supplied disclosure"}});
  assert.equal(created.version,1);assert.equal(creative.listChannelProfiles()[0]?.data.channelName,"Provided channel");
  const revised=creative.updateChannelProfile(created.id,{name:"Sample Channel Revised",data:{...created.data,defaultTags:["documentary","history"]}});
  assert.equal(revised.version,2);assert.deepEqual(creative.getChannelProfile(created.id,1)?.data.defaultTags,["documentary"]);
  assert.deepEqual(creative.listChannelProfileVersions(created.id).map(item=>item.version),[2,1]);
  const reopened=creative.getChannelProfile(created.id,2)!;assert.equal(reopened.name,"Sample Channel Revised");assert.deepEqual(reopened.data.defaultTags,["documentary","history"]);
  assert.equal(creative.manageChannelProfile(created.id,"archive").archived,true);assert.equal(creative.listChannelProfiles().some(item=>item.id===created.id),false);assert.equal(creative.listChannelProfiles({archived:true}).some(item=>item.id===created.id),true);
  const duplicate=creative.manageChannelProfile(created.id,"duplicate");assert.notEqual(duplicate.id,created.id);assert.equal(duplicate.version,1);assert.deepEqual(duplicate.data.defaultTags,["documentary","history"]);
  assert.equal(creative.manageChannelProfile(created.id,"restore").archived,false);assert.deepEqual(creative.listChannelProfileVersions(created.id).map(item=>item.version),[2,1]);
  assert.throws(()=>creative.updateChannelProfile(created.id,{data:{unapprovedField:"not in the schema"}}),/Unrecognized key/u);
});
