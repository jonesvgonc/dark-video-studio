import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root=mkdtempSync(join(tmpdir(),"dvs-timeline-studio-"));process.env.DVS_WORKSPACE=root;
after(()=>{rmSync(root,{recursive:true,force:true});delete process.env.DVS_WORKSPACE;});
const {applyTimelineEdits,validateTimelineEdits,persistTimelineEdits,readTimelineEdits}=await import("../src/production/phase2/timeline-edits.ts");
const manifest={version:1,projectId:"timeline-test",title:"Sample",language:"pt-BR",fps:30,durationFrames:300,
  formats:{youtube:{width:1920,height:1080,composition:"Documentary-YouTube"},shorts:{width:1080,height:1920,composition:"Documentary-Shorts"}},
  sources:[],claims:[],script:"spoken words",scenes:[{id:"scene-1",startFrame:0,durationFrames:150,heading:"Opening",label:"01",visual:"record",direction:"test",narration:["hello"],claimIds:[],sourceIds:[],transition:{type:"crossfade",frames:12},visualAssetId:"asset-1"}],
  assets:[{id:"asset-1",kind:"image",path:"image.png",provider:"local",sha256:"a".repeat(64),rights:{kind:"original",owner:"me",basis:"created"}}],
  narration:{assetId:"audio-1",provider:"user-audio",voice:"recorded",cues:[{startMs:0,endMs:1000,text:"hello"}]},sound:{musicAssetId:"audio-1",effects:[]},thumbnail:{title:"test",subtitle:""},
  production:{mixAssetId:"audio-1",theme:"midnight",captions:{burn:false,highlight:false,fontScale:1},words:[{text:"hello",startMs:0,endMs:1000}]}} as const;

test("timeline studio validates and persists subtitle, visual timing and presentation edits",()=>{
  const input={version:1,projectId:"timeline-test",updatedAt:new Date().toISOString(),scenes:[{id:"scene-1",startFrame:10,durationFrames:140,camera:"pan",transition:{type:"slide",frames:10},visualAssetIds:["asset-1"]}],
    cues:[{id:"cue-1",startMs:100,endMs:900,text:"Olá, mundo"}]};
  const checked=validateTimelineEdits(manifest as never,input);persistTimelineEdits(manifest as never,checked);
  assert.deepEqual(readTimelineEdits("timeline-test"),checked);
  const rendered=applyTimelineEdits(manifest as never,checked);
  assert.equal(rendered.scenes[0]!.startFrame,10);assert.equal(rendered.scenes[0]!.transition.type,"slide");assert.equal(rendered.narration.cues[0]!.text,"Olá, mundo");
});

test("timeline studio rejects out-of-range scenes, unknown assets and subtitle overlaps beyond narration",()=>{
  const base={version:1,projectId:"timeline-test",updatedAt:new Date().toISOString(),scenes:[]};
  assert.throws(()=>validateTimelineEdits(manifest as never,{...base,scenes:[{id:"scene-1",startFrame:290,durationFrames:20}]}),/beyond the narration/u);
  assert.throws(()=>validateTimelineEdits(manifest as never,{...base,scenes:[{id:"scene-1",visualAssetIds:["missing"]}]}),/Unknown visual asset/u);
  assert.throws(()=>validateTimelineEdits(manifest as never,{...base,cues:[{id:"cue-1",startMs:0,endMs:12000,text:"late"}]}),/exceeds the narration/u);
});
