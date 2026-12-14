import assert from "node:assert/strict";
import { test } from "node:test";

const {captionCuesMatchSpeech}=await import("../src/production/phase2/finish.ts");

test("subtitle sync quality accepts readable multi-cue captions across one spoken part",()=>{
  const speech={seconds:2,parts:[{text:"A scripted voice reads clearly.",startMs:0,endMs:1400}]} as unknown as Parameters<typeof captionCuesMatchSpeech>[1];
  const cues=[
    {text:"A scripted voice",startMs:0,endMs:700,timestampMs:0,confidence:1},
    {text:"reads clearly.",startMs:700,endMs:1400,timestampMs:700,confidence:1},
  ];
  assert.equal(captionCuesMatchSpeech(cues,speech),true);
  assert.equal(captionCuesMatchSpeech([...cues.slice(0,1),{...cues[1]!,startMs:600}],speech),false);
  assert.equal(captionCuesMatchSpeech([{...cues[0]!,text:"A scripted voice"},{...cues[1]!,text:"reads incorrectly."}],speech),false);
  assert.equal(captionCuesMatchSpeech([{...cues[0]!,text:"A transcript differs"},{...cues[1]!,text:"from the script."}],speech,
    [{text:"A"},{text:"transcript"},{text:"differs"},{text:"from"},{text:"the"},{text:"script."}]),true);
});
