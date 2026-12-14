import { existsSync, readdirSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Caption } from "@remotion/captions";
import { parseSrt } from "@remotion/captions";
import { workspace } from "../io.ts";

export const transcriptionProfiles = ["fast", "balanced", "high-accuracy", "custom"] as const;
export const subtitlePresetModes = ["disabled", "external-only", "classic", "documentary", "accessible", "dynamic", "shorts", "custom"] as const;
export const transcriptionProfileSchema = z.enum(transcriptionProfiles);
export const subtitlePresetSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64), name: z.string().trim().min(1).max(100),
  description: z.string().max(1200).default(""), version: z.number().int().positive().default(1),
  mode: z.enum(subtitlePresetModes).default("documentary"), fontFamily: z.string().trim().min(1).max(100).default("Segoe UI"),
  fontSize: z.number().int().min(18).max(110).default(46), fontWeight: z.number().int().min(300).max(900).default(700),
  color: z.string().regex(/^#[\da-fA-F]{6}$/).default("#FFFFFF"), background: z.string().regex(/^#[\da-fA-F]{6}(?:[\da-fA-F]{2})?$/).default("#080910E0"),
  maxCharsPerLine: z.number().int().min(16).max(60).default(42), maxLines: z.number().int().min(1).max(3).default(2),
  targetCharactersPerSecond: z.number().min(5).max(30).default(18), maxCueSeconds: z.number().min(1).max(10).default(6),
  position: z.enum(["bottom", "center", "top"]).default("bottom"), outline: z.boolean().default(true), wordHighlight: z.boolean().default(false),
  safeMarginPercent: z.number().min(3).max(20).default(7),
});
export type SubtitlePreset = z.output<typeof subtitlePresetSchema>;
export type SubtitlePresetInput = z.input<typeof subtitlePresetSchema>;
export type SubtitleWord = {text: string; startMs: number; endMs: number; confidence?: number};

const presetDefaults: SubtitlePreset[] = [
  subtitlePresetSchema.parse({id:"classic",name:"Classic",mode:"classic",fontFamily:"Arial",fontSize:44,maxCharsPerLine:38,targetCharactersPerSecond:20}),
  subtitlePresetSchema.parse({id:"documentary",name:"Documentary",mode:"documentary",fontFamily:"Segoe UI",fontSize:46,maxCharsPerLine:42,targetCharactersPerSecond:18}),
  subtitlePresetSchema.parse({id:"accessible",name:"Accessible",mode:"accessible",fontFamily:"Arial",fontSize:54,maxCharsPerLine:32,maxLines:2,targetCharactersPerSecond:15,background:"#000000F0",safeMarginPercent:10}),
  subtitlePresetSchema.parse({id:"dynamic",name:"Dynamic",mode:"dynamic",fontFamily:"Segoe UI",fontSize:50,maxCharsPerLine:30,targetCharactersPerSecond:18,wordHighlight:true}),
  subtitlePresetSchema.parse({id:"shorts",name:"Shorts",mode:"shorts",fontFamily:"Arial",fontSize:64,maxCharsPerLine:25,targetCharactersPerSecond:16,position:"center",safeMarginPercent:12,wordHighlight:true}),
  subtitlePresetSchema.parse({id:"external-only",name:"External Only",mode:"external-only",fontSize:46}),
  subtitlePresetSchema.parse({id:"disabled",name:"Disabled",mode:"disabled",fontSize:46}),
  subtitlePresetSchema.parse({id:"custom",name:"Custom",mode:"custom",fontSize:46}),
];

const dbDefault = join(workspace,".studio","subtitle-presets.sqlite");
export class SubtitlePresetStore {
  private readonly db: DatabaseSync;
  constructor(file = dbDefault) {
    mkdirSync(dirname(file),{recursive:true}); this.db=new DatabaseSync(file);
    this.db.exec("PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS subtitle_presets(id TEXT PRIMARY KEY,name TEXT NOT NULL,current_version INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1); CREATE TABLE IF NOT EXISTS subtitle_preset_versions(id TEXT NOT NULL,version INTEGER NOT NULL,document TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(id,version));");
    for(const preset of presetDefaults)if(!this.db.prepare("SELECT id FROM subtitle_presets WHERE id=?").get(preset.id))this.insert(preset);
  }
  close(){this.db.close();}
  private insert(preset:SubtitlePreset){const now=new Date().toISOString();this.db.exec("BEGIN IMMEDIATE");try{
    this.db.prepare("INSERT INTO subtitle_presets(id,name,current_version,active) VALUES(?,?,?,1)").run(preset.id,preset.name,preset.version);
    this.db.prepare("INSERT INTO subtitle_preset_versions(id,version,document,created_at) VALUES(?,?,?,?)").run(preset.id,preset.version,JSON.stringify(preset),now);this.db.exec("COMMIT");
  }catch(error){this.db.exec("ROLLBACK");throw error;}}
  list(){return this.db.prepare("SELECT id,name,current_version AS version FROM subtitle_presets WHERE active=1 ORDER BY name COLLATE NOCASE").all() as {id:string;name:string;version:number}[];}
  versions(id:string){return this.db.prepare("SELECT version,created_at AS createdAt FROM subtitle_preset_versions WHERE id=? ORDER BY version DESC").all(id) as {version:number;createdAt:string}[];}
  get(id:string,version?:number){const row=version===undefined?this.db.prepare("SELECT v.document FROM subtitle_presets p JOIN subtitle_preset_versions v ON v.id=p.id AND v.version=p.current_version WHERE p.id=?").get(id):this.db.prepare("SELECT document FROM subtitle_preset_versions WHERE id=? AND version=?").get(id,version);
    return row?subtitlePresetSchema.parse(JSON.parse(String((row as {document:string}).document))):undefined;}
  create(input:SubtitlePresetInput){const preset=subtitlePresetSchema.parse({...input,version:1});if(this.get(preset.id))throw new Error(`Subtitle preset already exists: ${preset.id}`);this.insert(preset);return preset;}
  duplicate(id:string,newId:string,name?:string){const source=this.get(id);if(!source)throw new Error(`Subtitle preset not found: ${id}`);return this.create({...source,id:newId,name:name??`${source.name} copy`,version:1});}
  update(id:string,input:Partial<SubtitlePresetInput>){const current=this.get(id);if(!current)throw new Error(`Subtitle preset not found: ${id}`);const preset=subtitlePresetSchema.parse({...current,...input,id,version:current.version+1});const now=new Date().toISOString();this.db.exec("BEGIN IMMEDIATE");try{
    this.db.prepare("INSERT INTO subtitle_preset_versions(id,version,document,created_at) VALUES(?,?,?,?)").run(id,preset.version,JSON.stringify(preset),now);this.db.prepare("UPDATE subtitle_presets SET name=?,current_version=? WHERE id=?").run(preset.name,preset.version,id);this.db.exec("COMMIT");
  }catch(error){this.db.exec("ROLLBACK");throw error;}return preset;}
  import(input:unknown){const preset=subtitlePresetSchema.parse(input);if(this.get(preset.id))throw new Error(`Subtitle preset ID already exists: ${preset.id}`);return this.create(preset);}
  export(id:string,version?:number){const preset=this.get(id,version);if(!preset)throw new Error(`Subtitle preset not found: ${id}`);return preset;}
}

export function normalizeSubtitleText(text:string){
  const normalized=text.normalize("NFC").replace(/\r\n?/gu,"\n");
  const issues:string[]=[];
  if(normalized.includes("\uFFFD"))issues.push("replacement-character");
  if([...normalized].some((character)=>{const code=character.codePointAt(0)!;return (code>=0&&code<=8)||(code>=11&&code<=12)||(code>=14&&code<=31)||(code>=127&&code<=159);}))issues.push("control-character");
  if(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/u.test(normalized))issues.push("invisible-or-directional-character");
  if(/(?:Ã[\u0080-\u00BF]|Â[\u0080-\u00BF]|â(?:€|€™|€œ|€“|€”|€¦)|ï¿½)/u.test(normalized))issues.push("suspected-mojibake");
  return {text:normalized,issues:[...new Set(issues)]};
}

export function assessTranscription(text:string,words:SubtitleWord[],durationMs:number){
  const normalized=normalizeSubtitleText(text);const issues=[...normalized.issues];
  if(!text.trim())issues.push("empty-transcript");if(!words.length)issues.push("word-timestamps-missing");
  let previous=0;let invalidTiming=0;let weakConfidence=0;
  for(const word of words){if(!Number.isFinite(word.startMs)||!Number.isFinite(word.endMs)||word.startMs<previous||word.endMs<=word.startMs||word.endMs>durationMs+50)invalidTiming++;previous=word.endMs;
    if(word.confidence!==undefined&&word.confidence<.35)weakConfidence++;}
  if(invalidTiming)issues.push("invalid-word-timing");
  const chars=[...text].length;const durationSeconds=Math.max(0,durationMs/1000);
  return {status:issues.some((issue)=>["replacement-character","control-character","invisible-or-directional-character","suspected-mojibake","empty-transcript","word-timestamps-missing","invalid-word-timing"].includes(issue))?"invalid" as const:issues.length?"warning" as const:"valid" as const,
    issueCodes:[...new Set(issues)],durationMs,wordCount:words.length,charactersPerSecond:durationSeconds?Number((chars/durationSeconds).toFixed(2)):0,
    weakConfidenceWords:weakConfidence,invalidWordTimings:invalidTiming};
}

function textOf(words:SubtitleWord[]){return words.map(({text})=>text.trim()).filter(Boolean).join(" ");}
function wrapWords(words:SubtitleWord[],maxChars:number){const lines:string[]=[];let line="";
  for(const word of words){const token=word.text.trim();if(!token)continue;const next=line?`${line} ${token}`:token;if([...next].length>maxChars&&line){lines.push(line);line=token;}else line=next;}
  if(line)lines.push(line);return {text:lines.join("\n"),lines};}

export function segmentSubtitleWords(words:SubtitleWord[],preset:SubtitlePreset,durationMs:number){
  const ordered=words.filter((word)=>word.text.trim()).map((word)=>({...word,text:normalizeSubtitleText(word.text).text.trim()}));
  let previousEnd=0;for(const word of ordered){if(!Number.isFinite(word.startMs)||!Number.isFinite(word.endMs)||word.startMs<previousEnd||word.endMs<=word.startMs||word.endMs>durationMs+50)throw new Error("Subtitle word timestamps must be finite, ordered and within the audio duration");previousEnd=word.endMs;}
  const groups:SubtitleWord[][]=[];let current:SubtitleWord[]=[];
  const limit=preset.maxCharsPerLine*preset.maxLines;
  const shouldClose=(group:SubtitleWord[],next:SubtitleWord)=>{const candidate=[...group,next];const shape=wrapWords(candidate,preset.maxCharsPerLine);
    const duration=candidate.at(-1)!.endMs-candidate[0]!.startMs;const cps=[...textOf(candidate)].length/Math.max(.25,duration/1000);
    const last=group.at(-1)!;const sentence=/[.!?…]["'”’)]?$/u.test(last.text.trim());
    return (shape.lines.length>preset.maxLines||[...textOf(candidate)].length>limit||duration>preset.maxCueSeconds*1000||
      (group.length>=3&&cps>preset.targetCharactersPerSecond*1.35)|| (sentence&&last.endMs-group[0]!.startMs>=850));};
  for(const word of ordered){if(current.length&&shouldClose(current,word)){groups.push(current);current=[];}current.push(word);}if(current.length)groups.push(current);
  const cues:Caption[]=groups.map((group)=>{const wrapped=wrapWords(group,preset.maxCharsPerLine);return {text:wrapped.text,
    startMs:group[0]!.startMs,endMs:group.at(-1)!.endMs,timestampMs:group[0]!.startMs,confidence:null};});
  return cues;
}

export function validateSubtitleCues(cues:Caption[],durationMs:number,preset:SubtitlePreset){
  const problems:string[]=[];let previous=0;const overlong:number[]=[];const fast:number[]=[];
  cues.forEach((cue,index)=>{if(!Number.isFinite(cue.startMs)||!Number.isFinite(cue.endMs)||cue.startMs<previous||cue.endMs<=cue.startMs||cue.endMs>durationMs+30)problems.push(`invalid-timing:${index+1}`);previous=cue.endMs;
    const lines=cue.text.split("\n");if(lines.length>preset.maxLines||lines.some((line)=>[...line].length>preset.maxCharsPerLine))overlong.push(index+1);
    const cps=[...cue.text.replace(/\n/gu," ")].length/Math.max(.25,(cue.endMs-cue.startMs)/1000);if(cps>preset.targetCharactersPerSecond*1.35)fast.push(index+1);});
  if(cues.length===0)problems.push("captions-missing");
  const noCoverage=cues.length>0&&cues[0]!.startMs>1500?cues[0]!.startMs:0;
  return {passed:problems.length===0,problems,overlongCues:overlong,fastReadingCues:fast,
    gaps:cues.slice(1).flatMap((cue,index)=>cue.startMs-cues[index]!.endMs>1500?[{afterCue:index+1,milliseconds:cue.startMs-cues[index]!.endMs}]:[]),
    leadingUncaptionedMs:noCoverage,trailingUncaptionedMs:cues.length?Math.max(0,durationMs-cues.at(-1)!.endMs):durationMs,
    suggestions:[...(overlong.length?["Reduce font scale or choose a line-aware preset; do not remove spoken words."]:[]),
      ...(fast.length?["Review high reading-speed cues and adjust segmentation or duration using actual word timestamps."]:[])]};
}

export function resolveLocalFont(fontFamily:string,fontsDirectory=process.env.WINDIR?join(process.env.WINDIR,"Fonts"):"/usr/share/fonts"){
  const known:Record<string,string[]>={"Segoe UI":["segoeui.ttf","segoeui.otf"],Arial:["arial.ttf","arial.otf"],"Arial Unicode MS":["arialuni.ttf"],"DejaVu Sans":["DejaVuSans.ttf"],"Noto Sans":["NotoSans-Regular.ttf","NotoSans.ttf"]};
  const candidates=known[fontFamily]??[];const root=fontsDirectory.toLocaleLowerCase().endsWith("fonts")?fontsDirectory:join(fontsDirectory,"truetype");
  for(const candidate of candidates){const paths=[join(root,candidate),join(root,"arial",candidate),join(root,"segoeui",candidate)];const path=paths.find(existsSync);if(path)return {family:fontFamily,path,available:true};}
  if(existsSync(fontsDirectory)){const files=readdirSync(fontsDirectory);const match=files.find((file)=>file.toLocaleLowerCase()===fontFamily.toLocaleLowerCase().replaceAll(" ","")+".ttf");if(match)return {family:fontFamily,path:join(fontsDirectory,match),available:true};}
  return {family:fontFamily,path:null,available:false};
}

export function analyzeSubtitleFile(file:string,preset:SubtitlePreset){
  const input=readFileSync(file,"utf8");const normalized=normalizeSubtitleText(input);
  const parsed=parseSrt({input:normalized.text});const durationMs=Math.max(0,...parsed.captions.map(({endMs})=>endMs));
  const timing=validateSubtitleCues(parsed.captions,durationMs,preset);const font=resolveLocalFont(preset.fontFamily);
  const errors=normalized.issues.filter((issue)=>["replacement-character","control-character","invisible-or-directional-character","suspected-mojibake"].includes(issue));
  return {file,encoding:"UTF-8",unicodeNormalization:"NFC",cueCount:parsed.captions.length,unicodeIssues:normalized.issues,
    timing,font,passed:errors.length===0&&timing.passed&&font.available};
}

export function writeUtf8Text(file:string,text:string){writeFileSync(file,text,{encoding:"utf8"});return file;}
