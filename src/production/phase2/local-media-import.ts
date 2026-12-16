import { readFileSync, existsSync, realpathSync, statSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, resolve, relative, isAbsolute, sep, extname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { localProductionSchema, directionSchema, allocateMixed, resolvedPresenterDirection, presenterMediaClips, assertUniqueMediaIds, type LocalProduction } from "./media-direction.ts";
import { workspace, writeJson, probe } from "../io.ts";
import { inspectVisualFile } from "./visual-assets.ts";

export function inspectMediaSequence(directory:string) {
  const root=realpathSync(directory);
  const extensions=new Set([".png",".jpg",".jpeg",".webp",".bmp",".tif",".tiff",".mp4",".mov",".mkv",".webm",".avi",".m4v"]);
  const rows=readdirSync(root,{withFileTypes:true}).filter(e=>e.isFile()&&extensions.has(extname(e.name).toLowerCase())).map(e=>{
    const match=/^(\d+)(?:[^\d].*)?$/u.exec(e.name.slice(0,-extname(e.name).length));
    if(!match)throw new Error("Ambiguous sequence filename: "+e.name);
    return {name:e.name,number:BigInt(match[1]!),path:join(root,e.name)};
  }).sort((a,b)=>a.number<b.number?-1:a.number>b.number?1:0);
  if(!rows.length)throw new Error("No supported media in directory");
  const warnings:string[]=[];
  const media=rows.map((row,index)=>{
    const previous=rows[index-1];
    if(previous?.number===row.number)throw new Error("Duplicate sequence number: "+row.number);
    if(previous&&row.number>previous.number+BigInt(1))warnings.push("Sequence gap before "+row.name);
    const inspection=inspectVisualFile(row.path);if(!inspection.valid)throw new Error(inspection.error);
    return {...inspection.asset,sequence:row.number.toString()};
  });
  return {media,warnings};
}

/** Explicit manifest root is the import boundary. Symlinks must remain inside it. */
export function resolveLocalProductionFile(file:string) {
  const manifest=realpathSync(file),root=dirname(manifest);
  const p=localProductionSchema.parse(JSON.parse(readFileSync(manifest,"utf8")));
  const safe=(path:string)=>{
    const full=realpathSync(resolve(root,path));const rel=relative(root,full);
    if(!rel||rel===".."||rel.startsWith(".."+sep)||isAbsolute(rel)||!statSync(full).isFile())throw new Error("Media path is outside the manifest directory: "+path);
    return full;
  };
  p.clips=p.clips.map(c=>({...c,path:safe(c.path)}));
  if(new Set(p.clips.map(c=>c.id)).size!==p.clips.length)throw new Error("Duplicate media identifiers");
  if(p.mode==="presenter"){
    p.presenter=safe(p.presenter);if(p.presentedContent)p.presentedContent=safe(p.presentedContent);if(p.externalAudio)p.externalAudio=safe(p.externalAudio);if(p.script)p.script=safe(p.script);if(p.subtitles)p.subtitles=safe(p.subtitles);
    p.direction=directionSchema.parse(p.direction);
  }else if(p.mode==="mixed-continuous"){p.narration=safe(p.narration);if(p.subtitles)p.subtitles=safe(p.subtitles);}
  else if(p.mode==="mixed-segmented"){p.narrations=p.narrations.map(safe);if(p.subtitles)p.subtitles=safe(p.subtitles);}
  return p;
}

/** Local inspection only. No provider is initialized or called. */
export function inspectLocalProduction(p:LocalProduction,fps=30) {
  const sourceClips=p.mode==="presenter"?presenterMediaClips(p):p.clips;
  assertUniqueMediaIds(sourceClips);
  const clips=sourceClips.map(c=>{const info=inspectVisualFile(c.path);if(!info.valid)throw new Error(info.error);
    return {...c,kind:info.asset.mediaType==="image"?"image" as const:"video" as const,durationSeconds:info.asset.durationSeconds};});
  const seconds=(path:string)=>{const info=probe(path);const stream=info.streams.find(s=>s.codec_type==="audio");
    const n=Number(stream?.duration??info.format?.duration);if(!stream||!Number.isFinite(n)||n<=0)throw new Error("Invalid audio: "+path);return n;};
  let durationFrames:number|undefined,segments:number|undefined;
  if(p.mode==="mixed-continuous"||p.mode==="mixed-segmented"){
    const frames=(p.mode==="mixed-continuous"?[p.narration]:p.narrations).map(path=>Math.round(seconds(path)*fps));
    const result=allocateMixed(clips,fps,frames,p.mode==="mixed-continuous"?"continuous":"segmented",p.videoGain,p.mode==="mixed-continuous"?p.conflict:"review");
    durationFrames=result.durationFrames;segments=result.slices.length;
  }else if(p.mode==="presenter"){
    const info=inspectVisualFile(p.presenter);if(!info.valid||info.asset.mediaType!=="footage")throw new Error("Invalid presenter video");
    const sourceFrames=Math.round((info.asset.durationSeconds??0)*fps)-Math.round(p.videoOffsetSeconds*fps);
    const audioSeconds=seconds(p.externalAudio??p.presenter);
    if(p.audioOffsetSeconds<0||audioSeconds+0.1<sourceFrames/fps+p.videoOffsetSeconds+(p.externalAudio?p.audioOffsetSeconds:0))throw new Error("Audio does not cover presenter duration");
    const resolved=resolvedPresenterDirection(p,sourceFrames,fps,clips);durationFrames=resolved.at(-1)?.endFrame;segments=resolved.length;
    if(p.script)readOriginalScript(p.script);if(p.subtitles)readTimedSubtitles(p.subtitles);
  }else if(p.mode==="images-to-video"){
    if(clips.some(c=>c.kind!=="image"))throw new Error("Image-driven production requires images");
    if(p.clips.some(c=>!c.description)&&!p.vision?.authorized)throw new Error("Provide image descriptions or authorize local vision analysis");
  }
  if((p.mode==="mixed-continuous"||p.mode==="mixed-segmented")&&p.subtitles)readTimedSubtitles(p.subtitles);
  return {valid:true,mode:p.mode,clips,durationSeconds:durationFrames===undefined?null:durationFrames/fps,segments,
    externalRequests:0,renderApprovalRequired:true};
}

export function saveDirectionRevision(projectId:string,raw:unknown,options:{parent?:string;locked?:boolean;approved?:boolean}={}) {
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(projectId)||projectId.length>64)throw new Error("Invalid project identifier");
  const direction=directionSchema.parse(raw);
  const directory=join(workspace,".studio",projectId,"phase2","direction-revisions");mkdirSync(directory,{recursive:true});
  if(options.parent&&!/^[a-f0-9-]{36}$/u.test(options.parent))throw new Error("Invalid parent revision");
  if(options.parent&&!existsSync(join(directory,options.parent+".json")))throw new Error("Parent revision not found");
  const id=randomUUID(),record={id,parent:options.parent,source:"imported",createdAt:new Date().toISOString(),
    locked:options.locked??false,approved:options.approved??false,direction};
  writeJson(join(directory,id+".json"),record);return record;
}

export function listDirectionRevisions(projectId:string) {
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(projectId)||projectId.length>64)throw new Error("Invalid project identifier");
  const directory=join(workspace,".studio",projectId,"phase2","direction-revisions");
  if(!existsSync(directory))return [];
  return readdirSync(directory).filter(name=>/^[a-f0-9-]{36}\.json$/u.test(name)).map(name=>JSON.parse(readFileSync(join(directory,name),"utf8")) as unknown)
    .sort((a,b)=>String((b as {createdAt?:string}).createdAt??"").localeCompare(String((a as {createdAt?:string}).createdAt??"")));
}

export function readOriginalScript(file:string) {
  const extension=extname(file).toLowerCase();
  if(![".txt",".md",".srt",".docx"].includes(extension))throw new Error("Use a TXT, Markdown, DOCX or SRT script");
  const bytes=readFileSync(file);
  if(bytes.length>20_000_000)throw new Error("Script exceeds the import size limit");
  let original=bytes.toString("utf8");
  if(extension===".docx"){
    let end=-1;
    for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){end=i;break;}
    if(end<0)throw new Error("Invalid DOCX archive");
    let cursor=bytes.readUInt32LE(end+16),xml:string|undefined;
    const count=bytes.readUInt16LE(end+10);
    for(let i=0;i<count;i++){
      if(cursor+46>bytes.length||bytes.readUInt32LE(cursor)!==0x02014b50)throw new Error("Invalid DOCX directory");
      const method=bytes.readUInt16LE(cursor+10),size=bytes.readUInt32LE(cursor+20),expanded=bytes.readUInt32LE(cursor+24);
      const nameLength=bytes.readUInt16LE(cursor+28),extra=bytes.readUInt16LE(cursor+30),comment=bytes.readUInt16LE(cursor+32);
      const name=bytes.toString("utf8",cursor+46,cursor+46+nameLength),offset=bytes.readUInt32LE(cursor+42);
      if(name==="word/document.xml"){
        if(expanded>10_000_000||offset+30>bytes.length||bytes.readUInt32LE(offset)!==0x04034b50)throw new Error("Invalid DOCX document");
        const start=offset+30+bytes.readUInt16LE(offset+26)+bytes.readUInt16LE(offset+28);
        const data=bytes.subarray(start,start+size);
        if(method!==0&&method!==8)throw new Error("Unsupported DOCX compression");
        xml=(method===8?inflateRawSync(data,{maxOutputLength:10_000_000}):data).toString("utf8");break;
      }
      cursor+=46+nameLength+extra+comment;
    }
    if(xml===undefined)throw new Error("DOCX document text missing");
    original=xml.replace(/<\/w:p>/gu,"\n").replace(/<w:tab\b[^>]*\/>/gu,"\t").replace(/<[^>]+>/gu,"")
      .replace(/&(amp|lt|gt|quot|apos);/gu,(_,key:string)=>({amp:"&",lt:"<",gt:">",quot:'"',apos:"'"}[key]??""));
  }
  const instructions:string[]=[];
  const spoken=original.replace(/\[(?:PRESENTER_FULLSCREEN|OVERLAY_RIGHT|OVERLAY_LEFT|MEDIA_FULLSCREEN|MEDIA(?:_TAKEOVER)?\s*:[^\]]+|TRANSITION\s*:[^\]]+)\]/giu,m=>{instructions.push(m);return "";});
  const normalized=extension===".srt"?spoken.split(/\r?\n/u).filter(line=>!/^\s*(?:\d+|\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->.*)\s*$/u.test(line)).join("\n"):spoken;
  return {original,normalized:normalized.trim(),instructions,sourceType:extension.slice(1)};
}

export function readTimedSubtitles(file:string) {
  const text=readFileSync(file,"utf8").replace(/^\uFEFF/u,"").replace(/\r\n/gu,"\n");
  const ms=(v:string)=>{const [h,m,s]=v.replace(",",".").split(":").map(Number);return ((h!*60+m!)*60+s!)*1000;};
  const cues=text.split(/\n\s*\n/u).flatMap((block)=>{
    const lines=block.trim().split("\n");const index=lines.findIndex(line=>line.includes("-->"));
    if(index<0)return [];
    const match=/(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})/u.exec(lines[index]!);
    if(!match)throw new Error("Invalid subtitle timestamp");
    const startMs=ms(match[1]!),endMs=ms(match[2]!),value=lines.slice(index+1).join("\n").trim();
    if(endMs<=startMs||!value)throw new Error("Invalid subtitle cue");
    return [{startMs,endMs,timestampMs:startMs,text:value,confidence:null}];
  });
  if(!cues.length)throw new Error("No subtitle cues found");return cues;
}
