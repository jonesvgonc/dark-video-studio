import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const home=mkdtempSync(join(tmpdir(),"dvs-subtitle-quality-"));process.env.DVS_WORKSPACE=home;
const {SubtitlePresetStore,analyzeSubtitleFile,assessTranscription,normalizeSubtitleText,resolveLocalFont,segmentSubtitleWords,validateSubtitleCues}=await import("../src/production/phase2/subtitle-quality.ts");
const {createProject,getConfig}=await import("../src/production/phase2/config.ts");
const {createApplicationServices}=await import("../src/production/phase2/application.ts");

test("normalizes equivalent Unicode to NFC and detects replacement, control and mojibake artifacts",()=>{
  assert.equal(normalizeSubtitleText("cafe\u0301").text,"café");
  assert.deepEqual(normalizeSubtitleText("você").issues,[]);
  assert(normalizeSubtitleText("voc�").issues.includes("replacement-character"));
  assert(normalizeSubtitleText("invisible\u200bword").issues.includes("invisible-or-directional-character"));
  assert(normalizeSubtitleText("cafÃ©").issues.includes("suspected-mojibake"));
});

test("transcription assessment reports invalid unicode and out-of-range word alignment",()=>{
  const words=[{text:"olá",startMs:0,endMs:500,confidence:.9},{text:"mundo",startMs:450,endMs:1000,confidence:.2}];
  const report=assessTranscription("olá mundo�",words,900);
  assert.equal(report.status,"invalid");assert(report.issueCodes.includes("replacement-character"));assert(report.issueCodes.includes("invalid-word-timing"));
  assert.equal(report.weakConfidenceWords,1);
});

test("segments word timestamps by readable line and sentence boundaries without dropping narration",()=>{
  const store=new SubtitlePresetStore(join(home,"presets.sqlite"));const preset=store.get("accessible")!;
  const text="A história do Brasil começou com muitos caminhos. A participação do país foi importante.";
  const words=text.split(/\s+/u).map((word,index)=>({text:word,startMs:index*420,endMs:index*420+360,confidence:.95}));
  const cues=segmentSubtitleWords(words,preset,words.at(-1)!.endMs);
  assert(cues.length>=2);assert.equal(cues.map(({text:cue})=>cue.replace(/\n/gu," ")).join(" "),text);
  for(const cue of cues){assert(cue.text.split("\n").length<=preset.maxLines);assert(cue.text.split("\n").every((line)=>[...line].length<=preset.maxCharsPerLine));}
  assert.equal(validateSubtitleCues(cues,words.at(-1)!.endMs,preset).passed,true);store.close();
});

test("rejects non-monotonic and non-positive word timestamps",()=>{
  const store=new SubtitlePresetStore(join(home,"invalid.sqlite"));const preset=store.get("documentary")!;
  assert.throws(()=>segmentSubtitleWords([{text:"A",startMs:10,endMs:20},{text:"B",startMs:19,endMs:25}],preset,50),/timestamps/u);
  assert.throws(()=>segmentSubtitleWords([{text:"A",startMs:10,endMs:10}],preset,50),/timestamps/u);store.close();
});

test("subtitle presets persist immutable versions and project selection can pin a historical version",()=>{
  const file=join(home,"versioned.sqlite");const store=new SubtitlePresetStore(file);const original=store.get("documentary")!;
  const next=store.update("documentary",{fontSize:50});assert.equal(next.version,2);assert.equal(store.get("documentary",1)?.fontSize,original.fontSize);
  assert.deepEqual(store.versions("documentary").map(item=>item.version),[2,1]);
  assert.equal(store.get("documentary")?.fontSize,50);store.close();
  const reopened=new SubtitlePresetStore(file);assert.equal(reopened.get("documentary",1)?.version,1);assert.equal(reopened.get("documentary",2)?.fontSize,50);reopened.close();
});

test("local font inspection finds installed Windows fallback fonts without downloading",()=>{
  const font=resolveLocalFont("Segoe UI");assert.equal(font.available,true);assert(font.path?.toLocaleLowerCase().endsWith("segoeui.ttf"));
  assert.equal(resolveLocalFont("Unknown Font",join(home,"no-fonts")).available,false);
});

test("SRT analysis identifies irrecoverable transcript encoding damage and line/readability issues",()=>{
  const store=new SubtitlePresetStore(join(home,"analysis.sqlite"));const preset=store.get("documentary")!;const file=join(home,"broken.srt");
  writeFileSync(file,"1\n00:00:00,000 --> 00:00:01,000\nVoc� imagina um caminho longo e muito importante para entender a hist�ria.\n","utf8");
  const result=analyzeSubtitleFile(file,preset);assert.equal(result.encoding,"UTF-8");assert.equal(result.passed,false);assert(result.unicodeIssues.includes("replacement-character"));
  assert(existsSync(file));assert.equal(readFileSync(file,"utf8").includes("Voc�"),true);store.close();
});

test("application preset services save, version, validate and pin selected project settings",()=>{
  createProject({id:"subtitle-preset-project",topic:"Subtitle preset integration"},home);const app=createApplicationServices();
  const created=app.subtitles.createPreset({id:"mobile-safe",name:"Mobile Safe",mode:"accessible",fontFamily:"Arial",fontSize:58,maxCharsPerLine:28,maxLines:2,
    targetCharactersPerSecond:15,maxCueSeconds:5,position:"bottom",outline:true,wordHighlight:false,safeMarginPercent:12,color:"#FFFFFF",background:"#000000F0",fontWeight:700});
  assert.equal(created.status,"completed");assert.equal(app.subtitles.updatePreset("mobile-safe",{fontSize:60}).data?.version,2);
  const applied=app.subtitles.applyPreset("subtitle-preset-project","mobile-safe");assert.equal(applied.status,"completed");
  assert.equal(getConfig("subtitle-preset-project").captions.presetId,"mobile-safe");assert.equal(getConfig("subtitle-preset-project").captions.presetVersion,2);
});
