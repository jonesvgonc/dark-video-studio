import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";

const workspace=resolve(process.env.DVS_VALIDATION_ROOT??"out",`local-media-validation-${randomUUID().slice(0,8)}`);
process.env.DVS_WORKSPACE=workspace;
mkdirSync(workspace,{recursive:true});
const {configSchema}=await import("../src/production/phase2/config.ts");
const {buildLocalManifest,buildImageDrivenManifest}=await import("../src/production/phase2/local-media-production.ts");
const {movie,inspectMp4}=await import("../src/production/phase2/finish.ts");
const {Store}=await import("../src/production/store.ts");
const {hashFile}=await import("../src/production/io.ts");
const {inspectMediaSequence}=await import("../src/production/phase2/local-media-import.ts");
const {validateLocalMedia}=await import("../src/production/phase2/local-media-quality.ts");
function ff(args){const r=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-y",...args],{encoding:"utf8",windowsHide:true});
  if(r.status!==0)throw new Error(r.stderr||"FFmpeg failed");}
const file=name=>join(workspace,name);
for(const [name,color] of [["1.png","red"],["2.png","green"],["10.png","blue"]])
  ff(["-f","lavfi","-i",`color=c=${color}:s=640x360`,"-frames:v","1","-threads","1",file(name)]);
ff(["-f","lavfi","-i","testsrc2=s=640x360:r=30:d=3","-f","lavfi","-i","sine=frequency=440:sample_rate=48000:duration=3",
  "-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac","-shortest",file("3.mp4")]);
ff(["-f","lavfi","-i","sine=frequency=220:sample_rate=48000:duration=5","-c:a","pcm_s16le",file("voice.wav")]);
const sequence=inspectMediaSequence(workspace);
if(sequence.media.map(m=>m.filename).join(",")!=="1.png,2.png,3.mp4,10.png")throw new Error("Natural ordering failed");
const clips=[{id:"image",path:file("1.png")},{id:"video",path:file("3.mp4"),trimStart:.5,trimEnd:1.5},
  {id:"image2",path:file("2.png")}];
const cases=[
  {mode:"mixed-continuous",narration:file("voice.wav"),clips},
  {mode:"mixed-segmented",narrations:[file("voice.wav"),file("voice.wav")],clips},
  {mode:"presenter",presenter:file("3.mp4"),clips,direction:{version:1,timeDomain:"presenterSourceSeconds",
    segments:["CircularOverlayRight","MediaFullscreen","CircularOverlayLeft","SplitScreen","PictureInPicture"].map((layout,i)=>
      ({start:i*.4,end:(i+1)*.4,layout,mediaId:"image"})),takeovers:[{at:.8,mediaId:"video",start:.5,end:1},{at:2,mediaId:"video",start:1,end:1.5}]}},
  {mode:"images-to-video",clips:[{id:"red",path:file("1.png"),description:"A red field"},{id:"green",path:file("2.png"),description:"A green field"}]}
];
const results=[];
for(const [i,p] of cases.entries()){
  if(process.env.DVS_VALIDATION_MODE&&p.mode!==process.env.DVS_VALIDATION_MODE)continue;
  const id="local-validation-"+i,dir=file(id);mkdirSync(dir,{recursive:true});
  const config=configSchema.parse({id,topic:"Local validation",fps:30,localProduction:p,providers:{tts:"espeak"},
    quality:{previewScale:.25},visualSource:{policy:"ImportedAssetsOnly"}});
  const store=new Store(join(workspace,".studio",id),"validation");
  const before=hashFile(file("3.mp4")),start=performance.now();
  try{
    const manifest=p.mode==="images-to-video"?await buildImageDrivenManifest(store,config,dir,{signal:new AbortController().signal,report:()=>{}},
      {provider:"ollama",generate:async()=>({output:{sections:[{id:"red",narration:"The first image is red."},{id:"green",narration:"The second image is green."}]}})}):buildLocalManifest(store,config,dir);
    const result=await movie(config,manifest,"youtube",dir,true,{signal:new AbortController().signal,report:()=>{}});
    const check=inspectMp4(result.file,manifest,"youtube",.25);
    if(!check.valid||hashFile(file("3.mp4"))!==before)throw new Error("Rendered validation failed");
    const quality=validateLocalMedia(manifest,result.file);
    if(!quality.passed)throw new Error(JSON.stringify(quality));
    const final=await movie(config,manifest,"youtube",dir,false,{signal:new AbortController().signal,report:()=>{}},"abcdef0123456789");
    const finalCheck=inspectMp4(final.file,manifest,"youtube",1);
    const finalQuality=validateLocalMedia(manifest,final.file);
    if(!finalCheck.valid||!finalQuality.passed)throw new Error("Final quality validation failed");
    const frames=[];
    for(const scene of manifest.scenes){
      const frame=scene.startFrame+Math.min(3,scene.durationFrames-1);
      const target=join(dir,`frame-${frame}.png`);
      ff(["-i",result.file,"-vf",`select=eq(n\\,${frame})`,"-frames:v","1","-threads","1",target]);frames.push(target);
      const pixel=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-i",result.file,"-vf",`select=eq(n\\,${frame}),scale=1:1`,
        "-frames:v","1","-f","rawvideo","-pix_fmt","rgb24","pipe:1"],{windowsHide:true});
      if(pixel.status!==0||Math.max(...pixel.stdout)<80)throw new Error(`Unexpected dark fallback at frame ${frame}`);
      if(p.mode==="presenter"){
        const segment=manifest.production.presenter.segments.find(s=>s.startFrame===scene.startFrame);
        const sample=(x,y)=>spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-i",result.file,"-vf",
          `select=eq(n\\,${frame}),crop=32:32:iw*${x}:ih*${y},scale=1:1`,"-frames:v","1","-f","rawvideo","-pix_fmt","rgb24","pipe:1"],{windowsHide:true}).stdout;
        if(segment?.layout==="CircularOverlayLeft"||segment?.layout==="CircularOverlayRight"){
          const left=sample(.2,.75),right=sample(.78,.75);
          const notRed=rgb=>Math.max(rgb[1]??0,rgb[2]??0)>70;
          if(segment.layout==="CircularOverlayLeft"?!notRed(left)||notRed(right):!notRed(right)||notRed(left))
            throw new Error("Circular overlay placed on the wrong side");
        }
      }
    }
    const contactSheet=join(dir,"layout-contact-sheet.png");
    ff([...frames.flatMap(f=>["-i",f]),"-filter_complex",frames.map((_,i)=>`[${i}:v]scale=320:180,setsar=1[v${i}]`).join(";")+";"+
      frames.map((_,i)=>`[v${i}]`).join("")+`concat=n=${frames.length}:v=1:a=0,tile=4x${Math.ceil(frames.length/4)}[sheet]`,
      "-map","[sheet]","-frames:v","1","-threads","1",contactSheet]);
    results.push({mode:p.mode,file:result.file,final:final.file,contactSheet,frames,seconds:check.actualDuration,
      elapsedMs:Math.round(performance.now()-start),quality,finalQuality,valid:true});
  }finally{store.close();}
}
writeFileSync(file("validation-report.json"),JSON.stringify({workspace,externalRequests:0,results},null,2));
console.log(JSON.stringify({workspace,externalRequests:0,results},null,2));
