import test from "node:test";
import assert from "node:assert/strict";
import {alignPresenterDirection,parsePresenterDirectionScript} from "../src/production/phase2/presenter-script-direction.ts";

test("presenter script commands are parsed and stripped from the clean reading script",()=>{
  const parsed=parsePresenterDirectionScript("[PRESENTER_FULLSCREEN]\nHello, everyone.\n\n[OVERLAY_BOTTOM_RIGHT]\nHere is the screen recording.\n[OVERLAY_SIZE: 28%]\n[OVERLAY_POSITION: 75%, 20%]");
  assert.equal(parsed.errors.length,0);assert.equal(parsed.sections.length,2);assert.equal(parsed.commands[1]!.layout,"BottomRight");
  assert.equal(parsed.commands[2]!.value,.28);assert.deepEqual(parsed.commands[3]!.point,{x:.75,y:.2});
  assert.equal(parsed.readingScript,"Hello, everyone.\n\nHere is the screen recording.");
});

test("unknown and malformed presenter commands report the source line",()=>{
  const parsed=parsePresenterDirectionScript("[NOT_A_COMMAND]\nHello\n[OVERLAY_SIZE: 250%]");
  assert.match(parsed.errors[0]!,/line 1: unknown direction command/);assert.match(parsed.errors[1]!,/line 3: OVERLAY_SIZE/);
  const malformed=parsePresenterDirectionScript("[BROKEN");assert.match(malformed.errors[0]!,/line 1: malformed/);
});

test("script direction commands align against actual word timestamps and unresolved markers stay unresolved",()=>{
  const parsed=parsePresenterDirectionScript("[PRESENTER_FULLSCREEN]\nWelcome to Dark Video Studio\n[OVERLAY_BOTTOM_RIGHT]\nNow we are viewing the project creation wizard\n[MEDIA_FULLSCREEN]\nThis passage does not appear in the recording");
  const text="Welcome to Dark Video Studio now we are viewing the project creation wizard".split(" ");
  const words=text.map((word,index)=>({text:word,startMs:index*300,endMs:(index+1)*300}));
  const result=alignPresenterDirection(parsed,words,8);
  assert.deepEqual(result.commands.map(item=>item.status),["resolved","resolved","unresolved"]);
  assert.equal(result.direction.segments[0]!.layout,"PresenterFullscreen");
  assert.equal(result.direction.segments[1]!.layout,"BottomRight");
  assert.equal(result.direction.segments[1]!.start,1.5);
});
