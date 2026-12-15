import type { Manifest } from "../../model.ts";
import { detectAudio } from "./media.ts";
import { ffmpeg, hashFile, probe, publicDir, run } from "../io.ts";
import { join } from "node:path";

export function validateLocalMedia(manifest:Manifest,rendered?:string) {
  const findings:{severity:"error"|"warning";code:string;detail:string}[]=[];
  const error=(code:string,detail:string)=>findings.push({severity:"error",code,detail});
  let cursor=0;
  for(const scene of manifest.scenes){
    if(scene.startFrame!==cursor||scene.durationFrames<1)error("timeline-gap",scene.id);
    cursor=scene.startFrame+scene.durationFrames;
    if(!manifest.assets.some(a=>a.id===scene.visualAssetId&&["image","footage"].includes(a.kind)))error("missing-visual",scene.id);
  }
  if(cursor!==manifest.durationFrames)error("timeline-duration",String(cursor));
  for(const asset of manifest.assets){
    try{if(hashFile(join(publicDir,asset.path))!==asset.sha256)error("asset-integrity",asset.id);}
    catch{error("missing-asset",asset.id);}
  }
  const segments=manifest.production?.presenter?.segments;
  if(segments){
    let source=segments[0]?.sourceStartFrame??0,output=0;
    for(const s of segments){
      if(s.startFrame!==output||s.endFrame<=s.startFrame)error("presentation-coverage",String(s.startFrame));
      if(s.sourceStartFrame!==source)error("presenter-source-continuity",String(s.startFrame));
      if(s.layout!=="MediaTakeover")source+=s.endFrame-s.startFrame;
      output=s.endFrame;
    }
    if(output!==manifest.durationFrames)error("presentation-duration",String(output));
  }
  let peakDb:number|undefined;let blackIntervals:{start:number;end:number}[]=[];
  try{
    const file=rendered??join(publicDir,manifest.assets.find(a=>a.id===manifest.production?.mixAssetId)!.path);
    const streams=probe(file).streams;
    if(!streams.some(s=>s.codec_type==="audio"))error("missing-audio",file);
    const audio=detectAudio(file);peakDb=audio.peakDb;
    if(peakDb===undefined||peakDb>-.2)error("audio-peak",String(peakDb));
    if(audio.silence.some(s=>s.end-s.start>3))findings.push({severity:"warning",code:"long-silence",detail:"Review long silent intervals"});
    if(rendered){
      ffmpeg(["-i",rendered,"-map","0:v:0","-map","0:a:0","-f","null","-"]);
      const log=run("ffmpeg",["-hide_banner","-nostats","-nostdin","-i",rendered,"-vf","blackdetect=d=0.3:pix_th=0.10","-an","-f","null","-"],false,process.env,true);
      blackIntervals=[...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/gu)].map(m=>({start:Number(m[1]),end:Number(m[2])}));
      for(const b of blackIntervals)error("black-frames",`${b.start}-${b.end}`);
    }
  }catch(e){error("decode",e instanceof Error?e.message:String(e));}
  return {passed:!findings.some(f=>f.severity==="error"),findings,peakDb,blackIntervals,sceneCount:manifest.scenes.length,
    actualDuration:manifest.durationFrames/manifest.fps,validation:"Local timeline, asset integrity and audio decode"};
}
