import { basename, join } from "node:path";
import { mkdirSync } from "node:fs";
import type { Asset, Manifest } from "../../model.ts";
import { formats } from "../../model.ts";
import { ffmpeg, hashFile, probe, writeJson, fingerprint } from "../io.ts";
import { cachedAsset, original, zeroCost } from "../providers.ts";
import type { Store } from "../store.ts";
import type { Config } from "./config.ts";
import { allocateMixed, resolvedPresenterDirection, presenterMediaClips, shiftPresenterCues, type ResolvedSegment } from "./media-direction.ts";
import { inspectVisualFile } from "./visual-assets.ts";
import { resolveVideoTemplateWithOverrides } from "./video-templates.ts";
import { readOriginalScript, readTimedSubtitles } from "./local-media-import.ts";
import { createConfiguredLlm } from "./gemini-llm.ts";
import { draftFromUserText, makeStoryboard } from "./research.ts";
import { generateGeminiSpeech, generateSpeech } from "./media.ts";
import type { Controls } from "./runner.ts";
import { z } from "zod";
import { analyzeLocalImage } from "./local-vision.ts";
import { importUserArtifact } from "./artifacts.ts";
import type { Llm } from "./adapters.ts";
import { LlmConfigurationError } from "./cloud-llm.ts";

export function localProductionFingerprint(config:Config) {
  const p=config.localProduction;if(!p)return null;
  const paths=[...p.clips.map(c=>c.path),...(p.mode==="presenter"?[p.presenter,p.presentedContent,p.externalAudio,p.script,p.subtitles]:
    p.mode==="mixed-continuous"?[p.narration,p.subtitles]:p.mode==="mixed-segmented"?[...p.narrations,p.subtitles]:[])].filter((x):x is string=>Boolean(x));
  return [p,paths.map(path=>[path,hashFile(path)]),p.mode==="images-to-video"?config.providers:null];
}
export function buildLocalManifest(store:Store,config:Config,output:string):Manifest {
  const p=config.localProduction;if(!p)throw new Error("Local production configuration required");
  if(p.mode==="images-to-video")throw new Error("Image-driven narration must be prepared by the asynchronous production stage");
  const fps=config.fps;const assets:Asset[]=[];
  function importFile(path:string,kind:Asset["kind"],includeAudio=false) {
    const hash=hashFile(path);const ext=kind==="image"?"png":kind==="footage"?"mp4":"wav";
    const result=cachedAsset(store,config.id,kind,"local-media-v1",[hash,kind,includeAudio],ext,file=>{
      const options=kind==="image"?["-frames:v","1","-update","1"]:kind==="footage"?
        ["-map","0:v:0","-an","-vf","scale=trunc(iw/2)*2:trunc(ih/2)*2","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart"]:
        ["-map","0:a:0","-vn","-c:a","pcm_s16le"];
      ffmpeg(["-i",path,...options,file]);return {rights:original("User-supplied media: "+basename(path)),charge:zeroCost};
    });
    if(!assets.some(a=>a.id===result.asset.id))assets.push(result.asset);
    return result.asset;
  }
  const seconds=(path:string,kind:"audio"|"video"="audio")=>{const info=probe(path);
    const stream=info.streams.find(s=>s.codec_type===kind);const n=Number(stream?.duration??info.format?.duration);
    if(!stream||!Number.isFinite(n)||n<=0)throw new Error("Invalid "+kind+" duration: "+path);return n;};
  const sourceClips=p.mode==="presenter"?presenterMediaClips(p):p.clips;
  const clips=sourceClips.map(c=>{
    const info=inspectVisualFile(c.path);if(!info.valid)throw new Error(info.error);
    const asset=importFile(c.path,info.asset.mediaType,info.asset.mediaType==="footage");
    const stream=probe(c.path).streams.some(s=>s.codec_type==="audio");
    return {clip:{...c,kind:info.asset.mediaType==="footage"?"video" as const:"image" as const,
      durationSeconds:info.asset.durationSeconds},asset,hasAudio:stream};
  });
  const scenes:Manifest["scenes"]=[];let segments:ResolvedSegment[]|undefined;let presenterAssetId:string|undefined;
  const audioParts:{path:string;start:number;length:number;offset:number;gain:number}[]=[];
  let total=0;let narrationAsset:Asset|undefined;
  const addAudio=(path:string,start:number,length:number,offset:number,gain:number)=>{
    if(gain>0&&length>0)audioParts.push({path,start,length,offset,gain});
  };
  const addScene=(id:string,asset:Asset,start:number,end:number,offset=0,transition?:{type:"crossfade";frames:number})=>{
    scenes.push({id,heading:id,label:id,visual:"earth",direction:"Imported media",narration:[],claimIds:[],sourceIds:[],
      startFrame:start,durationFrames:end-start,transition:transition??{type:"crossfade",frames:0},visualAssetId:asset.id,visualAssetIds:[asset.id],
      ...(asset.kind==="footage"?{mediaClip:{sourceStartFrame:offset}}:{})});
  };
  if(p.mode==="presenter"){
    const info=inspectVisualFile(p.presenter);if(!info.valid||info.asset.mediaType!=="footage")throw new Error("Presenter must be a valid video");
    const presenter=importFile(p.presenter,"footage");presenterAssetId=presenter.id;
    const start=Math.round(p.videoOffsetSeconds*fps),sourceFrames=Math.round(seconds(p.presenter,"video")*fps)-start;
    const audioPath=p.externalAudio??p.presenter;
    if(!probe(audioPath).streams.some(s=>s.codec_type==="audio"))throw new Error("Presenter narration audio stream missing");
    const offset=p.externalAudio?p.audioOffsetSeconds:0;
    if(offset<0||offset+p.videoOffsetSeconds+sourceFrames/fps>seconds(audioPath)+.1)throw new Error("Audio and presenter duration differ; configure synchronization explicitly");
    narrationAsset=importFile(audioPath,"narration");
    segments=resolvedPresenterDirection(p,sourceFrames,fps,clips.map(({clip,hasAudio})=>({id:clip.id,kind:clip.kind,durationSeconds:clip.durationSeconds,hasAudio})) );
    segments=segments.map(s=>({...s,sourceStartFrame:s.sourceStartFrame+start}));
    total=segments.at(-1)?.endFrame??sourceFrames;
    for(const s of segments){
      const c=clips.find(c=>c.clip.id===s.mediaId);
      if(s.layout!=="MediaTakeover")addAudio(audioPath,s.startFrame,s.endFrame-s.startFrame,s.sourceStartFrame+Math.round(offset*fps),p.narrationGain*s.narrationGain);
      const mediaGain=c?.clip.audioEnabled===false?0:c?.clip.gain??s.mediaGain;
      if(c?.hasAudio&&mediaGain>0)addAudio(c.clip.path,s.startFrame,s.endFrame-s.startFrame,s.mediaStartFrame,mediaGain);
      addScene("presentation-"+scenes.length,s.layout==="PresenterFullscreen"?presenter:c?.asset??presenter,s.startFrame,s.endFrame,
        s.layout==="PresenterFullscreen"?s.sourceStartFrame:s.mediaStartFrame,{type:"crossfade",frames:s.transition==="fade"?s.fadeFrames:0});
    }
    segments=segments.map(s=>({...s,mediaId:clips.find(c=>c.clip.id===s.mediaId)?.asset.id}));
  }else{
    const paths=p.mode==="mixed-continuous"?[p.narration]:p.narrations;
    const narrationFrames=paths.map(path=>Math.round(seconds(path)*fps));
    const allocation=allocateMixed(clips.map(c=>c.clip),fps,narrationFrames,p.mode==="mixed-continuous"?"continuous":"segmented",
      p.videoGain,p.mode==="mixed-continuous"?p.conflict:"review");
    total=allocation.durationFrames;
    for(const slice of allocation.slices){
      const c=clips.find(c=>c.clip.id===slice.clipId)!;
      addScene("clip-"+scenes.length,c.asset,slice.startFrame,slice.endFrame,slice.sourceStartFrame);
      if(c.hasAudio)addAudio(c.clip.path,slice.startFrame,slice.endFrame-slice.startFrame,slice.sourceStartFrame,slice.gain);
    }
    paths.forEach(path=>{const a=importFile(path,"narration");narrationAsset??=a;});
    if(p.mode==="mixed-continuous")addAudio(paths[0]!,0,narrationFrames[0]!,0,p.narrationGain);
    else {
      let group=-1;let wasImage=false;
      for(const slice of allocation.slices){
        const image=slice.narrationIndex!==undefined;
        if(image&&!wasImage){group++;addAudio(paths[group]!,slice.startFrame,narrationFrames[group]!,0,p.narrationGain);}
        wasImage=image;
      }
    }
  }
  if(!narrationAsset||!total)throw new Error("No narration or output timeline");
  const mix=cachedAsset(store,config.id,"music","local-mix-v1",[fps,total,audioParts.map(a=>[hashFile(a.path),a.start,a.length,a.offset,a.gain])],"wav",file=>{
    if(!audioParts.length)throw new Error("No audible timeline sources");
    const inputs=audioParts.flatMap(a=>["-i",a.path]);
    const filters=audioParts.map((a,i)=>`[${i}:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=start_sample=${Math.round(a.offset*48000/fps)}:end_sample=${Math.round((a.offset+a.length)*48000/fps)},asetpts=PTS-STARTPTS,volume=${a.gain},adelay=${Math.round(a.start*48000/fps)}S:all=1[a${i}]`);
    filters.push(audioParts.map((_,i)=>`[a${i}]`).join("")+`amix=inputs=${audioParts.length}:duration=longest:normalize=0,alimiter=limit=0.95:level=false:latency=1,apad,atrim=duration=${total/fps}[out]`);
    ffmpeg([...inputs,"-filter_complex",filters.join(";"),"-map","[out]","-c:a","pcm_s16le",file]);
    return {rights:original("Local mix of user-provided audio"),charge:zeroCost};
  }).asset;
  assets.push(mix);
  const scriptRecord=p.mode==="presenter"&&p.script?importUserArtifact(config.id,"script",p.script):undefined;
  const script=p.mode==="presenter"&&p.script?readOriginalScript(scriptRecord!.path):undefined;
  const cues=p.mode==="presenter"&&p.subtitles&&segments?shiftPresenterCues(readTimedSubtitles(p.subtitles),segments,fps):
    (p.mode==="mixed-continuous"||p.mode==="mixed-segmented")&&p.subtitles?readTimedSubtitles(p.subtitles):[];
  if(cues.some(c=>c.startMs<0||c.endMs>total*1000/fps+1))throw new Error("Subtitle cues exceed the output timeline");
  const words=cues.map(c=>({text:c.text,startMs:c.startMs,endMs:c.endMs}));
  const manifest:Manifest={version:1,projectId:config.id,title:config.topic,language:config.language,fps,durationFrames:total,formats,
    sources:[],claims:[],script:script?.normalized??"",scriptOrigin:"user-provided",scenes,assets,
    narration:{assetId:narrationAsset.id,provider:"user-audio",voice:"original",strategy:"imported-audio",cues},
    sound:{musicAssetId:mix.id,effects:[]},thumbnail:{title:config.topic.slice(0,46),subtitle:""},
    production:{mixAssetId:mix.id,theme:config.theme,captions:{...config.captions},words,timelineActual:true,
      videoTemplate:resolveVideoTemplateWithOverrides(config.videoTemplate.templateId,config.videoTemplate.version,
        {...config.videoTemplate.overrides,layout:"full-screen-image"}),
      visualAssetPolicy:"ImportedAssetsOnly",...(segments&&presenterAssetId?{presenter:{segments,presenterAssetId}}:{})}};
  mkdirSync(output,{recursive:true});
  if(scriptRecord&&script)writeJson(join(output,"presenter-script.json"),{artifact:scriptRecord,sourcePath:p.mode==="presenter"?p.script:undefined,...script});
  writeJson(join(output,"local-media-timeline.json"),{id:fingerprint([scenes,segments,total]),durationFrames:total,scenes,segments,
    sourceHashes:sourceClips.map(c=>[c.path,hashFile(c.path)])});
  if(p.mode==="presenter")writeJson(join(output,"presenter-production.json"),p);
  return manifest;
}

export async function buildImageDrivenManifest(store:Store,config:Config,output:string,controls:Controls,override?:Llm) {
  const p=config.localProduction;if(p?.mode!=="images-to-video")throw new Error("Image-driven production required");
  const descriptions:string[]=[];
  for(const [index,c] of p.clips.entries()){
    const check=inspectVisualFile(c.path);if(!check.valid||check.asset.mediaType!=="image")throw new Error("Image-driven production requires valid images");
    if(c.description)descriptions.push(c.description);
    else if(p.vision){const result=await analyzeLocalImage(c.path,index+1,p.vision,controls.signal);descriptions.push(String(result.analysis.description));
      mkdirSync(output,{recursive:true});writeJson(join(output,`image-analysis-${index+1}-${result.sourceHash}.json`),result);}
    else throw new LlmConfigurationError("Provide image descriptions or authorize a local vision model");
  }
  const llm=override??createConfiguredLlm(config);if(!llm)throw new Error("Select an authorized LLM for image-driven script generation");
  const schema=z.strictObject({sections:z.array(z.strictObject({id:z.string(),narration:z.string().min(1).max(2000)})).length(p.clips.length)});
  const result=await llm.generate(JSON.stringify({task:"Write one narration section per supplied image in the given order. Use only supplied descriptions. Return their exact IDs.",
    language:config.language,topic:config.topic,context:p.context,images:p.clips.map((c,i)=>({id:c.id,description:descriptions[i]}))}),
    controls.signal,z.toJSONSchema(schema),{task:"scriptGeneration"});
  const sections=schema.parse(result.output).sections;
  if(sections.some((s,i)=>s.id!==p.clips[i]!.id))throw new Error("Generated script changed image order");
  const draft=draftFromUserText(config,sections.map(s=>`## ${s.id}\n\n${s.narration}`).join("\n\n"),"user-provided");
  if(draft.sections.length!==p.clips.length)throw new Error("Generated sections could not be mapped to the supplied images");
  const board=makeStoryboard(config,draft);
  const speech=config.providers.tts==="gemini"?await generateGeminiSpeech(store,config,board,controls):generateSpeech(store,config,board,controls);
  const timedClips=p.clips.map((c,i)=>({...c,weight:speech.scenes[i]?.durationFrames??c.weight}));
  const manifest=buildLocalManifest(store,{...config,localProduction:{mode:"mixed-continuous",narration:speech.file,clips:timedClips,
    narrationGain:p.narrationGain,videoGain:.1,conflict:"review"}},output);
  manifest.script=draft.sections.flatMap(s=>s.paragraphs).join("\n\n");manifest.scriptOrigin="generated";
  manifest.narration.cues=speech.parts.map(part=>({text:part.text,startMs:part.startMs,endMs:part.endMs,
    timestampMs:part.startMs,confidence:null}));
  return manifest;
}
