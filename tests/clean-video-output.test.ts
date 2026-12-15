import test from "node:test";
import assert from "node:assert/strict";
import { audienceText } from "../src/video-text-presentation.ts";
import { videoTemplatePresets, videoTemplateSchema } from "../src/production/phase2/video-templates.ts";
import { applyTimelineEdits, validateTimelineEdits } from "../src/production/phase2/timeline-edits.ts";
import type { Manifest, Scene } from "../src/model.ts";

const scene:Scene={id:"scene-1",heading:"Audio Scene 1",label:"CHAPTER 01",onScreen:"Internal heading",concepts:true,
  visual:"earth",direction:"filename.png",narration:[],claimIds:[],sourceIds:[],startFrame:0,durationFrames:60,
  transition:{type:"crossfade",frames:0}};
test("every preset isolates production metadata",()=>{
  for(const template of videoTemplatePresets)assert.ok(Object.values(audienceText(scene,template)).every(v=>v===undefined));
  assert.ok(Object.values(audienceText(scene)).every(v=>v===undefined));
});
test("explicit text requires its own enabled layer and never falls back",()=>{
  const template=videoTemplateSchema.parse({id:"test",name:"Test",layers:{onScreenTitles:true,chapterHeadings:true},
    chapterPresentation:{visibleHeadings:true}});
  assert.equal(audienceText(scene,template).title,undefined);
  assert.equal(audienceText({...scene,presentation:{title:"Scene study",chapterTitle:"  "}},template).title,"Scene study");
  assert.equal(audienceText({...scene,presentation:{chapterTitle:"  "}},template).chapter,undefined);
  assert.equal(audienceText({...scene,presentation:{lowerThird:"Name"}},template).lowerThird,undefined);
});
test("presentation edits preserve existing media and timing",()=>{
  const manifest={projectId:"test",durationFrames:60,fps:30,scenes:[scene],assets:[]} as unknown as Manifest;
  const edit=validateTimelineEdits(manifest,{version:1,projectId:"test",updatedAt:new Date().toISOString(),
    scenes:[{id:scene.id,presentation:{title:"Explicit"}}]});
  const updated=applyTimelineEdits(manifest,edit);
  assert.equal(updated.scenes[0]!.presentation?.title,"Explicit");
  assert.equal(updated.scenes[0]!.heading,scene.heading);
  assert.equal(updated.scenes[0]!.durationFrames,60);
  assert.equal(scene.presentation,undefined);
});
