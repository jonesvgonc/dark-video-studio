import test from "node:test";
import assert from "node:assert/strict";
import { allocateMixed, directionSchema, localProductionSchema, resolveDirection, shiftPresenterCues, sourceToOutputFrame } from "../src/production/phase2/media-direction.ts";

const clip=(id:string,kind:"image"|"video",durationSeconds=10)=>({id,path:id,kind,durationSeconds,trimStart:0,weight:1,audioEnabled:true});
test("continuous allocation preserves video length and exact frame total",()=>{
  const result=allocateMixed([clip("1","image"),clip("2","video",3),clip("3","image"),clip("4","image")],30,[300],"continuous",.1);
  assert.equal(result.durationFrames,300);
  assert.deepEqual(result.slices.map(s=>s.endFrame-s.startFrame),[70,90,70,70]);
  assert.equal(result.slices[1]!.gain,.1);
  assert.throws(()=>allocateMixed([clip("v","video",20),clip("i","image")],30,[30],"continuous",.1),/too short/);
  assert.throws(()=>allocateMixed([clip("v","video",2)],30,[300],"continuous",.1,"extend"),/complete narration/);
});
test("segmented narration maps consecutive image groups around video",()=>{
  const result=allocateMixed([clip("v","video",2),clip("1","image"),clip("2","image"),clip("v2","video",3),clip("3","image")],30,[120,90],"segmented",1);
  assert.equal(result.durationFrames,360);
  assert.deepEqual(result.slices.map(s=>s.narrationIndex),[undefined,0,0,undefined,1]);
  assert.throws(()=>allocateMixed([clip("1","image")],30,[30,30],"segmented",1),/count/);
});
test("takeovers insert time without losing presenter frames or subtitles",()=>{
  const direction=directionSchema.parse({version:1,timeDomain:"presenterSourceSeconds",segments:[
    {start:1,end:3,layout:"CircularOverlayRight",mediaId:"image"}],
    takeovers:[{at:1,mediaId:"video",start:1,end:3},{at:3,mediaId:"video",start:0,end:1}]});
  const resolved=resolveDirection(direction,120,30,[{id:"image",kind:"image"},{id:"video",kind:"video",durationSeconds:4}]);
  assert.equal(resolved.at(-1)!.endFrame,210);
  assert.equal(sourceToOutputFrame(30,resolved),90);
  assert.deepEqual(shiftPresenterCues([{startMs:900,endMs:1100}],resolved,30),[
    {startMs:900,endMs:1000},{startMs:3000,endMs:3100}]);
  assert.throws(()=>resolveDirection({...direction,segments:[...direction.segments,...direction.segments]},120,30,[{id:"image",kind:"image"},{id:"video",kind:"video",durationSeconds:4}]),/overlap/);
});
test("invalid direction and unauthorized layout references fail",()=>{
  assert.equal(localProductionSchema.safeParse({mode:"presenter",presenter:"p.mp4",direction:{version:1,timeDomain:"output"}}).success,false);
  const direction=directionSchema.parse({version:1,timeDomain:"presenterSourceSeconds",segments:[{start:0,end:1,layout:"MediaFullscreen",mediaId:"missing"}]});
  assert.throws(()=>resolveDirection(direction,30,30,[]),/Unknown media/);
});

test("left circular layout defaults to the left and picture-in-picture is rounded",()=>{
  const direction=directionSchema.parse({version:1,timeDomain:"presenterSourceSeconds",segments:[
    {start:0,end:1,layout:"CircularOverlayLeft",mediaId:"image"},
    {start:1,end:2,layout:"PictureInPicture",mediaId:"image"}]});
  const segments=resolveDirection(direction,60,30,[{id:"image",kind:"image"}]);
  assert.equal(segments[0]!.overlay.position,"bottom-left");assert.equal(segments[1]!.overlay.shape,"rounded");
});
