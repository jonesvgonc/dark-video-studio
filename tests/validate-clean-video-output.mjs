import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
const root=mkdtempSync(join(tmpdir(),"dvs-clean-output-"));process.env.DVS_WORKSPACE=root;
const {configSchema}=await import("../src/production/phase2/config.ts");
const {buildLocalManifest}=await import("../src/production/phase2/local-media-production.ts");
const {movie,inspectMp4}=await import("../src/production/phase2/finish.ts");
const {Store}=await import("../src/production/store.ts");
const {audienceText}=await import("../src/video-text-presentation.ts");
function ff(args){const p=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-y",...args],{encoding:"utf8",windowsHide:true});if(p.status!==0)throw new Error(p.stderr);}
const image=join(root,"image.png"),audio=join(root,"voice.wav");
ff(["-f","lavfi","-i","color=c=blue:s=640x360","-frames:v","1","-threads","1",image]);
ff(["-f","lavfi","-i","sine=frequency=220:duration=4","-c:a","pcm_s16le",audio]);
const config=configSchema.parse({id:"clean-validation",topic:"Clean validation",quality:{previewScale:.25},
  localProduction:{mode:"mixed-continuous",narration:audio,clips:[{id:"one",path:image}]}});
const dir=join(root,"output");mkdirSync(dir);const store=new Store(join(root,"state"),"test");
try{
  const manifest=buildLocalManifest(store,config,dir),scene=manifest.scenes[0];
  scene.heading="INTERNAL SCENE HEADING";scene.label="SCENE 01";scene.onScreen="INTERNAL GENERATED TEXT";
  manifest.production.videoTemplate.layers.onScreenTitles=true;
  if(Object.values(audienceText(scene,manifest.production.videoTemplate)).some(Boolean))throw new Error("Internal text leaked");
  const half=Math.floor(scene.durationFrames/2);
  manifest.scenes=[{...scene,durationFrames:half},{...scene,id:"two",startFrame:half,durationFrames:scene.durationFrames-half,presentation:{title:"Explicit audience title"}}];
  if(audienceText(manifest.scenes[1],manifest.production.videoTemplate).title!=="Explicit audience title")throw new Error("Explicit title missing");
  const result=await movie(config,manifest,"youtube",dir,true,{signal:new AbortController().signal,report:()=>{}});
  const check=inspectMp4(result.file,manifest,"youtube",.25);if(!check.valid)throw new Error("Invalid preview");
  const report={preview:result.file,valid:check.valid,externalRequests:0,internalTextVisible:false,explicitTitle:true};
  writeFileSync(join(root,"report.json"),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{store.close();}
