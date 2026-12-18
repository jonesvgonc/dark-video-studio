import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { z } from "zod";
import { fingerprint, hashFile, probe, produceFileAsync, workspace, writeJson } from "../io.ts";

const optionsSchema=z.strictObject({
  file:z.string().min(1),
  mediaType:z.enum(["audio","video"]),
  maxSilenceSeconds:z.number().min(.1).max(30).default(.5),
  noiseThresholdDb:z.number().min(-80).max(-10).default(-40),
  edgePaddingSeconds:z.number().min(0).max(.25).default(.04),
});
const applySchema=z.strictObject({analysisId:z.string().uuid(),intervalIds:z.array(z.string().regex(/^[a-f0-9]{16}$/u)).max(2000).default([]),removeAllAbove:z.boolean().default(false)});
type SilenceInterval={id:string;start:number;end:number;duration:number;removeStart:number;removeEnd:number};
type Analysis={id:string;source:string;sourceName:string;sourceHash:string;mediaType:"audio"|"video";durationSeconds:number;hasVideo:boolean;hasAudio:boolean;sampleRate?:number;channels?:number;codec?:string;maxSilenceSeconds:number;noiseThresholdDb:number;edgePaddingSeconds:number;intervals:SilenceInterval[];candidates:SilenceInterval[];createdAt:string};
const analysisDirectory=join(workspace,".studio","silence-editor","analyses");
const outputDirectory=join(workspace,".studio","silence-editor","exports");
const rounded=(value:number)=>Number(value.toFixed(3));

function runFfmpeg(args:string[]){
  return new Promise<string>((resolve,reject)=>{
    const child=spawn("ffmpeg",["-hide_banner","-nostats","-nostdin","-y",...args],{windowsHide:true,stdio:["ignore","ignore","pipe"]});
    let stderr="",overflow=false;
    child.stderr.on("data",(chunk:Buffer)=>{if(stderr.length<16*1024*1024)stderr+=chunk.toString("utf8");else overflow=true;});
    child.once("error",reject);
    child.once("close",(code,signal)=>{
      if(code!==0){reject(new Error("FFmpeg silence operation failed ("+(code??signal)+")\\n"+stderr.slice(-6000)));return;}
      if(overflow){reject(new Error("FFmpeg produced too much diagnostic output; reduce the media duration or analyze a shorter source."));return;}
      resolve(stderr);
    });
  });
}

function readSilenceIntervals(log:string,durationSeconds:number,threshold:number,padding:number):SilenceInterval[]{
  const starts=[...log.matchAll(/silence_start:\s*(-?[\d.]+)/gu)].map(match=>Number(match[1]));
  const ends=[...log.matchAll(/silence_end:\s*(-?[\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/gu)];
  const ranges=ends.map((match,index)=>({start:starts[index]??Number(match[1])-Number(match[2]),end:Number(match[1])}));
  if(starts.length>ends.length){ranges.push({start:starts.at(-1)!,end:durationSeconds});}
  return ranges.map((range,index)=>{
    const start=Math.max(0,Math.min(durationSeconds,range.start));const end=Math.max(start,Math.min(durationSeconds,range.end));
    const removeStart=Math.min(end,start+padding),removeEnd=Math.max(start,end-padding);
    return {id:createHash("sha256").update(`${index}:${start.toFixed(6)}:${end.toFixed(6)}`).digest("hex").slice(0,16),
      start:rounded(start),end:rounded(end),duration:rounded(end-start),removeStart:rounded(removeStart),removeEnd:rounded(removeEnd)};
  }).filter(interval=>interval.duration>0&&interval.duration>threshold);
}

function inspectMedia(file:string,mediaType:"audio"|"video"){
  const info=probe(file),streams=info.streams;const audio=streams.find(stream=>stream.codec_type==="audio");
  const video=streams.find(stream=>stream.codec_type==="video");const duration=Number(info.format?.duration??video?.duration??audio?.duration);
  const audioDurationSeconds=Number(audio?.duration??info.format?.duration);
  if(!Number.isFinite(duration)||duration<=0)throw new Error("FFprobe could not determine a valid media duration");
  if(!audio)throw new Error(mediaType==="video"?"This video has no audio track, so silence cannot be detected":"No decodable audio stream was found");
  if(mediaType==="video"&&!video)throw new Error("The selected file has no video stream");
  return {durationSeconds:duration,audioDurationSeconds:Number.isFinite(audioDurationSeconds)&&audioDurationSeconds>0?audioDurationSeconds:duration,audio,video};
}

export async function analyzeSilence(input:unknown,authorize:(file:string,mediaType:"audio"|"video")=>string){
  const parsed=optionsSchema.parse(input);const source=authorize(parsed.file,parsed.mediaType);const media=inspectMedia(source,parsed.mediaType);
  const d="0.03";const log=await runFfmpeg(["-loglevel","info","-i",source,"-map","0:a:0","-af",`silencedetect=noise=${parsed.noiseThresholdDb}dB:d=${d}`,"-f","null","-"]);
  const intervals=readSilenceIntervals(log,media.audioDurationSeconds,0,parsed.edgePaddingSeconds);
  const candidates=intervals.filter(interval=>interval.duration>parsed.maxSilenceSeconds);
  const analysis:Analysis={id:randomUUID(),source,sourceName:basename(source),sourceHash:hashFile(source),mediaType:parsed.mediaType,
    durationSeconds:rounded(media.durationSeconds),hasVideo:Boolean(media.video),hasAudio:true,
    ...(media.audio.sample_rate?{sampleRate:Number(media.audio.sample_rate)}:{}),...(media.audio.channels?{channels:media.audio.channels}:{}),
    ...(media.audio.codec_name?{codec:media.audio.codec_name}:{}),maxSilenceSeconds:parsed.maxSilenceSeconds,noiseThresholdDb:parsed.noiseThresholdDb,
    edgePaddingSeconds:parsed.edgePaddingSeconds,intervals,candidates,createdAt:new Date().toISOString()};
  mkdirSync(analysisDirectory,{recursive:true});writeJson(join(analysisDirectory,`${analysis.id}.json`),analysis);
  return analysis;
}

function loadAnalysis(id:string):Analysis{
  if(!z.string().uuid().safeParse(id).success)throw new Error("Invalid silence analysis identifier");
  const path=join(analysisDirectory,`${id}.json`);if(!existsSync(path))throw new Error("Silence analysis expired or was not found; analyze the source again");
  return JSON.parse(readFileSync(path,"utf8")) as Analysis;
}

export async function removeSilence(input:unknown){
  const request=applySchema.parse(input);const analysis=loadAnalysis(request.analysisId);
  if(!existsSync(analysis.source)||hashFile(analysis.source)!==analysis.sourceHash)throw new Error("The original media changed after analysis; analyze it again before exporting");
  const selected=request.removeAllAbove?analysis.candidates:analysis.candidates.filter(interval=>request.intervalIds.includes(interval.id));
  if(!selected.length)throw new Error("Select at least one silent interval or choose remove all above the limit");
  const cuts=selected.map(interval=>({start:interval.removeStart,end:interval.removeEnd})).filter(interval=>interval.end>interval.start).sort((a,b)=>a.start-b.start);
  const merged:{start:number;end:number}[]=[];
  for(const cut of cuts){const last=merged.at(-1);if(last&&cut.start<=last.end)last.end=Math.max(last.end,cut.end);else merged.push({...cut});}
  const keep:{start:number;end:number}[]=[];let cursor=0;
  for(const cut of merged){if(cut.start>cursor)keep.push({start:cursor,end:cut.start});cursor=Math.max(cursor,cut.end);}
  if(cursor<analysis.durationSeconds)keep.push({start:cursor,end:analysis.durationSeconds});
  const usable=keep.filter(range=>range.end-range.start>.02);
  if(!usable.length)throw new Error("The selected cuts would remove the entire recording");
  const removedSeconds=rounded(merged.reduce((sum,range)=>sum+range.end-range.start,0));
  const signature=fingerprint({source:analysis.sourceHash,intervals:selected.map(item=>item.id).sort(),padding:analysis.edgePaddingSeconds});
  const ext=analysis.mediaType==="video"?"mp4":"wav";const output=join(outputDirectory,`${basename(analysis.source,extname(analysis.source))}-silence-cut-${signature.slice(0,12)}.${ext}`);
  mkdirSync(outputDirectory,{recursive:true});const cached=existsSync(output);
  if(!cached){
    const filters:string[]=[];const concatInputs:string[]=[];
    usable.forEach((range,index)=>{
      const start=range.start.toFixed(6),end=range.end.toFixed(6);
      if(analysis.hasVideo)filters.push(`[0:v:0]trim=start=${start}:end=${end},setpts=PTS-STARTPTS[v${index}]`);
      filters.push(`[0:a:0]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[a${index}]`);
      concatInputs.push(...(analysis.hasVideo?[`[v${index}]`,`[a${index}]`]:[`[a${index}]`]));
    });
    filters.push(`${concatInputs.join("")}concat=n=${usable.length}:v=${analysis.hasVideo?1:0}:a=1${analysis.hasVideo?"[vout]":"[aout]"}${analysis.hasVideo?"[aout]":""}`);
    const outputArgs=["-filter_complex",filters.join(";"),...(analysis.hasVideo?["-map","[vout]","-map","[aout]","-map_metadata","0","-c:v","libx264","-preset","medium","-crf","18","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-movflags","+faststart"]:["-map","[aout]","-c:a","pcm_s16le"]);
    await produceFileAsync(output,temp=>runFfmpeg(["-loglevel","error","-i",analysis.source,...outputArgs,temp]));
  }
  const outputInfo=inspectMedia(output,analysis.mediaType);
  if(Math.abs((analysis.durationSeconds-outputInfo.durationSeconds)-removedSeconds)>.5)throw new Error("The exported duration does not match the selected silence cuts");
  const report={source:analysis.source,sourceHash:analysis.sourceHash,output,outputHash:hashFile(output),mediaType:analysis.mediaType,
    originalDurationSeconds:analysis.durationSeconds,outputDurationSeconds:rounded(outputInfo.durationSeconds),removedSeconds,
    removedIntervals:selected.map(({id,start,end,duration})=>({id,start,end,duration})),edgePaddingSeconds:analysis.edgePaddingSeconds,
    originalPreserved:existsSync(analysis.source)&&hashFile(analysis.source)===analysis.sourceHash,cached,createdAt:new Date().toISOString()};
  writeJson(output.replace(/\.(mp4|wav)$/u,".json"),report);
  return report;
}
