// Local integration check using an isolated fixture workspace and no cloud providers.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { performance } from "node:perf_hooks";

const workspace=resolve(process.env.DVS_RENDER_VALIDATION_DIR??tmpdir(),`dvs-render-telemetry-validation-${randomUUID()}`);
process.env.DVS_WORKSPACE=workspace;
const {movie,inspectMp4}=await import("../src/production/phase2/finish.ts");
const {configSchema}=await import("../src/production/phase2/config.ts");
const {formats}=await import("../src/model.ts");
const {hashFile}=await import("../src/production/io.ts");
const publicDir=join(workspace,"public");
mkdirSync(publicDir,{recursive:true});
function ffmpeg(args){const result=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-y",...args],{encoding:"utf8",windowsHide:true});if(result.status!==0)throw new Error(result.stderr||"FFmpeg fixture creation failed");}
ffmpeg(["-f","lavfi","-i","color=c=0x183c55:s=1280x720","-frames:v","1","-threads","1",join(publicDir,"scene.png")]);
const assets=[{id:"image",kind:"image",path:"scene.png",provider:"local-fixture",sha256:hashFile(join(publicDir,"scene.png")),rights:{kind:"original",owner:"test",basis:"Generated locally for validation"}}];
const results=[];
for(const [seconds,fps] of [[30,30],[5,24]]){
  const name=`${seconds}s-${fps}fps`;const audio=`${name}.wav`;
  ffmpeg(["-f","lavfi","-i",`sine=frequency=440:sample_rate=48000:duration=${seconds}`,"-c:a","pcm_s16le",join(publicDir,audio)]);
  const audioAsset={id:"audio",kind:"narration",path:audio,provider:"local-fixture",sha256:hashFile(join(publicDir,audio)),rights:{kind:"original",owner:"test",basis:"Generated locally for validation"}};
  const manifest={version:1,projectId:"render-telemetry-validation",title:"Render telemetry validation",language:"pt-BR",fps,durationFrames:seconds*fps,formats,
    sources:[],claims:[],script:"",scenes:[{id:"scene-1",heading:"Local render validation",label:"Test",visual:"earth",direction:"Fixture",
      narration:[],claimIds:[],sourceIds:[],durationFrames:seconds*fps,startFrame:0,transition:{type:"crossfade",frames:0},visualAssetId:"image",camera:"zoom"}],
    assets:[...assets,audioAsset],narration:{assetId:"audio",provider:"fixture",voice:"none",cues:[]},sound:{musicAssetId:"audio",effects:[]},thumbnail:{title:"Test",subtitle:""},
    production:{mixAssetId:"audio",theme:"midnight",captions:{burn:false,highlight:false,fontScale:1},words:[]}};
  const config=configSchema.parse({id:"render-telemetry-validation",topic:"Local render validation"});
  const output=join(workspace,name);mkdirSync(output,{recursive:true});const events=[];const start=performance.now();
  const rendered=await movie(config,manifest,"youtube",output,false,{signal:new AbortController().signal,runId:name,report:(_message,details)=>{
    const telemetry=details?.renderTelemetry;if(telemetry){events.push(telemetry);console.log(JSON.stringify({name,stage:telemetry.stage,frames:telemetry.renderedFrames,total:telemetry.totalFrames,encoded:telemetry.encodedFrames}));}
  }},randomUUID());
  const inspection=inspectMp4(rendered.file,manifest,"youtube",1);
  if(!inspection.valid||!events.some(e=>e.totalFrames===seconds*fps&&e.renderedFrames===seconds*fps&&e.stage==="completed"))throw new Error(`Render validation failed: ${name}`);
  results.push({name,file:rendered.file,hash:rendered.hash,elapsedMs:Math.round(performance.now()-start),valid:inspection.valid,finalTelemetry:events.at(-1)});
}
writeFileSync(join(workspace,"validation-report.json"),JSON.stringify({workspace,results},null,2));
console.log(JSON.stringify({workspace,results},null,2));
