import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const workspace=mkdtempSync(join(tmpdir(),"dvs-creator-template-consent-"));process.env.DVS_WORKSPACE=workspace;
const [{createCreatorProfile},{ScriptTemplateStore},{createCreativeStudioServices}]=await Promise.all([
  import("../src/production/phase2/creative-studio.ts"),import("../src/production/phase2/script-templates.ts"),import("../src/production/phase2/creative-services.ts"),
]);
test.after(()=>{rmSync(workspace,{recursive:true,force:true});delete process.env.DVS_WORKSPACE;});

test("a Creator Profile pinned by a script template requires per-generation consent before provider setup",async()=>{
  const creator=createCreatorProfile({id:"linked-creator",name:"Linked creator",data:{approvedInformation:"Approved context",privateNotes:"Must remain local"}});
  const store=new ScriptTemplateStore();
  try{store.create({id:"linked-template",name:"Linked template",description:"",language:"pt",targetAudience:"general",contentCategory:"documentary",narrationStyle:"documentary",tone:"neutral",defaultTargetDurationSeconds:60,speakingRateWpm:145,sections:[{id:"opening",name:"Opening",purpose:"Introduce"}],creatorProfileRef:{id:creator.id,version:creator.version}});}finally{store.close();}
  const services=createCreativeStudioServices({runNarration:async()=>{throw new Error("Unexpected narration provider call")},inspectAudio:()=>{throw new Error("Unexpected audio access")},readScript:()=>{throw new Error("Unexpected file access")},ttsProviders:()=>[],});
  await assert.rejects(services.scripts.generate({topic:"A short topic",templateId:"linked-template",provider:"gemini",shareCreatorProfile:false}),/Explicit per-request authorization is required/u);
  assert.equal(services.scripts.list().length,0,"a blocked request must not create a script artifact");
  const readStore=new ScriptTemplateStore();try{assert.deepEqual(readStore.get("linked-template")?.creatorProfileRef,{id:creator.id,version:creator.version});}finally{readStore.close();}
});
