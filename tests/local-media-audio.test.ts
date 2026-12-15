import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("continuous mix preserves narration and attenuates original clip audio",async()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-audio-mix-"));process.env.DVS_WORKSPACE=root;
  try{
    const {ffmpeg,decodePcm,publicDir}=await import("../src/production/io.ts");
    const {configSchema}=await import("../src/production/phase2/config.ts");
    const {buildLocalManifest}=await import("../src/production/phase2/local-media-production.ts");
    const {Store}=await import("../src/production/store.ts");
    const voice=join(root,"voice.wav"),video=join(root,"clip.mp4");
    ffmpeg(["-f","lavfi","-i","sine=frequency=220:sample_rate=48000:duration=3","-c:a","pcm_s16le",voice]);
    ffmpeg(["-f","lavfi","-i","color=c=blue:s=640x360:r=30:d=1","-f","lavfi","-i","sine=frequency=440:sample_rate=48000:duration=1","-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac","-shortest",video]);
    const image=join(root,"image.png");ffmpeg(["-f","lavfi","-i","color=c=red:s=640x360","-frames:v","1","-threads","1",image]);
    const config=configSchema.parse({id:"mix-test",topic:"Mix test",localProduction:{mode:"mixed-continuous",narration:voice,
      clips:[{id:"a",path:image},{id:"b",path:video},{id:"c",path:image}]}});
    const store=new Store(join(root,"state"),"test");mkdirSync(join(root,"out"));
    try{
      const manifest=buildLocalManifest(store,config,join(root,"out"));
      const mix=join(publicDir,manifest.assets.find(a=>a.id===manifest.production!.mixAssetId)!.path);
      const pcm=decodePcm(mix,"atrim=start=1.1:duration=0.7",16000);
      const amplitude=(frequency:number)=>{let re=0,im=0;const n=pcm.length/2;
        for(let i=0;i<n;i++){const v=pcm.readInt16LE(i*2),phase=2*Math.PI*frequency*i/16000;re+=v*Math.cos(phase);im+=v*Math.sin(phase);}
        return Math.hypot(re,im)/n;};
      const ratio=amplitude(440)/amplitude(220);assert(ratio>.07&&ratio<.14,`Expected 10% clip gain, got ${ratio}`);
    }finally{store.close();}
  }finally{rmSync(root,{recursive:true,force:true});}
});
