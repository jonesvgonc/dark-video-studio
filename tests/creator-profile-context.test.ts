import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const home=mkdtempSync(join(tmpdir(),"dvs-creator-context-"));process.env.DVS_WORKSPACE=home;
const [{configSchema},{scriptTemplateSchema,presetTemplates,generateTemplateScript},{createCreatorProfile,updateCreatorProfile},{resolveScriptCreatorProfile}]=await Promise.all([
  import("../src/production/phase2/config.ts"),import("../src/production/phase2/script-templates.ts"),
  import("../src/production/phase2/creative-studio.ts"),import("../src/production/phase2/creator-profile-context.ts"),
]);
test.after(()=>rmSync(home,{recursive:true,force:true}));

test("script generation resolves the exact Creator Profile revision only after explicit authorization and sends approved information only",()=>{
  const first=createCreatorProfile({id:"context-creator",name:"Context Creator",data:{approvedInformation:"Approved first-person details",professionalBackground:"Private background that is not approved"}});
  const template=scriptTemplateSchema.parse({id:"creator-linked-template",name:"Creator linked",creatorProfileRef:{id:first.id,version:first.version},sections:[{id:"opening",name:"Opening",purpose:"Open the script"}]});
  const base=configSchema.parse({id:"creator-context-project",topic:"Local test topic",scriptTemplate:{templateId:template.id,version:template.version,creatorProfileRef:{id:first.id,version:first.version}}});
  assert.throws(()=>resolveScriptCreatorProfile(base,template),/per-production authorization is required/u);
  const authorized=resolveScriptCreatorProfile(configSchema.parse({...base,scriptTemplate:{...base.scriptTemplate,shareCreatorProfileForScript:true}}),template);
  assert.deepEqual(authorized.reference,{id:first.id,version:1});assert.equal(authorized.config.scriptTemplate.creatorInformation,"Approved first-person details");
  assert.equal(JSON.stringify(authorized.config).includes("Private background"),false);assert.equal(base.scriptTemplate.creatorInformation,"");
  updateCreatorProfile(first.id,{data:{approvedInformation:"Approved second revision"}});
  const pinnedOld=resolveScriptCreatorProfile(configSchema.parse({...base,scriptTemplate:{...base.scriptTemplate,shareCreatorProfileForScript:true}}),template);
  assert.equal(pinnedOld.config.scriptTemplate.creatorInformation,"Approved first-person details");
  const noLinkedProjectConfig=configSchema.parse({id:"creator-context-missing-project",topic:"Local test topic"});
  assert.throws(()=>resolveScriptCreatorProfile(configSchema.parse({...noLinkedProjectConfig,scriptTemplate:{...noLinkedProjectConfig.scriptTemplate,shareCreatorProfileForScript:true}}),scriptTemplateSchema.parse({id:"missing-profile-template",name:"Missing",creatorProfileRef:{id:"missing-creator",version:1},sections:[{id:"opening",name:"Opening",purpose:"Open"}]})),/was not found/u);
});

test("mocked script provider receives only the approved content from the exact pinned Creator Profile revision",async()=>{
  const profile=createCreatorProfile({id:"provider-context-creator",name:"Provider context creator",data:{approvedInformation:"Approved: I started developing games in 2012.",professionalBackground:"Private field that must stay local",privateNotes:"Never send this"}});
  const template=scriptTemplateSchema.parse({...presetTemplates.find(({id})=>id==="custom")!,id:"provider-context-template",creatorProfileRef:{id:profile.id,version:profile.version}});
  const config=configSchema.parse({id:"provider-context-project",topic:"Game development",scriptTemplate:{templateId:template.id,version:template.version,creatorProfileRef:{id:profile.id,version:profile.version}}});
  let requests=0;let received:Record<string,unknown>|undefined;
  const llm={provider:"gemini" as const,async generate(prompt:string){requests++;received=JSON.parse(prompt) as Record<string,unknown>;return{output:{sections:[
    {templateSectionId:"opening",heading:"Opening",narration:["Uma abertura original."],factIds:[]},
    {templateSectionId:"main",heading:"Main",narration:["Uma ideia sobre desenvolvimento."],factIds:[]},
    {templateSectionId:"close",heading:"Conclusion",narration:["Uma conclusão."],factIds:[]},
  ],intermediateHooks:[],narrativeQuestions:[]},usage:{promptTokenCount:1}};}};
  await assert.rejects(generateTemplateScript(config,template,undefined,new AbortController().signal,llm),/per-production authorization is required/u);
  assert.equal(requests,0,"no mock provider request is made before consent");
  const authorized=configSchema.parse({...config,scriptTemplate:{...config.scriptTemplate,shareCreatorProfileForScript:true}});
  const generated=await generateTemplateScript(authorized,template,undefined,new AbortController().signal,llm);
  assert.equal(requests,1);
  assert.equal(received?.creatorInformation,"Approved: I started developing games in 2012.");
  assert.equal(JSON.stringify(received).includes("Private field"),false);
  assert.equal(JSON.stringify(received).includes("Never send this"),false);
  assert.deepEqual(generated.creatorProfileReference,{id:profile.id,version:profile.version});
});
