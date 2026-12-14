import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { authorizeChannelProfileForMetadata, YoutubeConfigurationStore } from "../src/production/phase2/youtube-configuration.ts";
import { configSchema } from "../src/production/phase2/config.ts";
import { draftFromUserText } from "../src/production/phase2/research.ts";
import type { Llm } from "../src/production/phase2/adapters.ts";
import { generateYouTubeMetadataCopy } from "../src/production/phase2/llm-content.ts";

test("YouTube description and thumbnail registries preserve validated immutable versions",()=>{
  const file=join(mkdtempSync(join(tmpdir(),"dvs-youtube-config-")),"youtube.json"),store=new YoutubeConfigurationStore(file);
  const first=store.saveDescription({id:"desc",name:"Base",blocks:[{id:"summary",body:"Reusable summary"}]});
  const second=store.saveDescription({id:"desc",name:"Base",description:"Updated",blocks:[{id:"summary",body:"Updated summary"}]});
  assert.equal(first.version,1);assert.equal(store.description("desc",1)?.blocks[0]?.body,"Reusable summary");assert.equal(second.version,2);assert.deepEqual(store.descriptions().filter(x=>x.id==="desc").map(x=>x.version),[2]);
  const thumb=store.saveThumbnail({id:"doc-thumb",name:"Documentary",style:"archival editorial",width:1280,height:720});
  assert.equal(thumb.version,1);assert.equal(store.thumbnail("doc-thumb")?.height,720);
  assert.throws(()=>store.saveThumbnail({id:"bad",name:"Bad",width:1280,height:0}));
});

test("YouTube Studio selections pin and apply exact description and thumbnail template revisions",()=>{
  const store=new YoutubeConfigurationStore(join(mkdtempSync(join(tmpdir(),"dvs-youtube-apply-")),"youtube.json"));
  store.saveDescription({id:"desc",name:"Description",blocks:[{id:"intro",title:"Sobre",body:"Informação revisada",enabled:true},{id:"promo",title:"Promo",body:"Desativada",enabled:false}]});
  store.saveThumbnail({id:"thumb",name:"Thumb",style:"editorial",composition:"centered focal image",palette:["navy","gold"],typography:"bold sans",textMaxCharacters:24,width:1280,height:720});
  const original=configSchema.parse({id:"template-use",topic:"A topic",youtubeMetadata:{descriptionBlocks:["Old"]}});
  const applied=store.applyToConfig(original,{descriptionTemplateId:"desc",descriptionTemplateVersion:1,thumbnailTemplateId:"thumb",thumbnailTemplateVersion:1});
  assert.deepEqual(applied.youtubeMetadata.descriptionBlocks,["Sobre\nInformação revisada"]);
  assert.equal(applied.youtubeMetadata.descriptionTemplateVersion,1);
  assert.equal(applied.thumbnail.compositionPreset,"centered-title");
  assert.equal(applied.thumbnail.compositionTemplateVersion,1);
  assert.equal(applied.thumbnail.width,1280);
  assert.match(applied.thumbnail.visualStyle,/navy, gold/u);
  assert.equal(original.youtubeMetadata.descriptionBlocks[0],"Old");
  assert.throws(()=>store.applyToConfig(original,{descriptionTemplateId:"missing"}),/not found/u);
});

test("Channel Profile metadata context requires explicit authorization and uses the exact selected snapshot",async()=>{
  const original=configSchema.parse({id:"channel-metadata",topic:"A documented subject"});
  const profile={id:"crazydev",name:"CrazyDev",version:2,data:{channelName:"CrazyDev",about:"User-provided channel tone",defaultDescriptionBlocks:["Inscreva-se no canal"],defaultTags:["CrazyDev"],hashtags:["#Games"],disclosureText:"Conteúdo opinativo"},archived:false,createdAt:new Date(0).toISOString(),updatedAt:new Date(0).toISOString()};
  assert.throws(()=>authorizeChannelProfileForMetadata(original,profile,false),/Explicit authorization/u);
  const authorized=authorizeChannelProfileForMetadata(original,profile,true);
  assert.equal(authorized.youtubeMetadata.channelProfile?.id,"crazydev");assert.equal(authorized.youtubeMetadata.channelProfile?.version,2);
  assert.equal(original.youtubeMetadata.channelProfile,undefined);
  let request="";
  const llm:Llm={provider:"ollama",generate:async(prompt)=>{request=prompt;return{output:{titles:["Documented title"],intro:"A concise description of the supplied documentary topic.",tags:["Documentary","History","Research"],thumbnailText:{title:"A clear question",subtitle:"What the record says"}}};}};
  await generateYouTubeMetadataCopy(authorized,draftFromUserText(original,"A narration paragraph.","user-provided"),llm,new AbortController().signal);
  const payload=JSON.parse(request) as {channelProfile?:{name:string;data:{channelName:string;about:string}}};
  assert.equal(payload.channelProfile?.name,"CrazyDev");assert.equal(payload.channelProfile?.data.about,"User-provided channel tone");
});
