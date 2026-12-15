import { readdirSync, statSync, existsSync } from "node:fs";
import { join, basename, extname } from "node:path";
import { inspectMediaSequence, resolveLocalProductionFile } from "./local-media-import.ts";
import type { LocalProduction } from "./media-direction.ts";

/** Discover independent jobs without changing files or initializing providers. */
export function discoverLocalMediaBatch(root:string) {
  const items:{id:string;topic:string;config:{localProduction:LocalProduction};outputs:string[]}[]=[];
  const errors:{directory:string;error:string}[]=[];
  for(const entry of readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory())){
    const directory=join(root,entry.name);
    try{
      const files=readdirSync(directory).filter(n=>statSync(join(directory,n)).isFile());
      const manifest=join(directory,"production.json");let localProduction:LocalProduction;
      if(existsSync(manifest))localProduction=resolveLocalProductionFile(manifest);
      else{
        const audio=files.filter(n=>[".wav",".mp3",".m4a",".aac",".flac",".ogg"].includes(extname(n).toLowerCase()));
        if(audio.length!==1)throw new Error("Provide exactly one narration or a production.json manifest");
        const sequence=inspectMediaSequence(join(directory,"images"));
        localProduction={mode:"mixed-continuous",narration:join(directory,audio[0]!),narrationGain:1,videoGain:.1,conflict:"review",
          clips:sequence.media.map((m,i)=>({id:`media-${i+1}`,path:m.path,trimStart:0,weight:1,audioEnabled:true}))};
      }
      const id=entry.name.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/gu,"-").replace(/^-|-$/gu,"").slice(0,64);
      if(id.length<3||items.some(i=>i.id===id))throw new Error("Invalid or duplicate project identifier");
      items.push({id,topic:basename(directory),config:{localProduction},outputs:["preview-video"]});
    }catch(e){errors.push({directory,error:e instanceof Error?e.message:String(e)});}
  }
  return {items,errors};
}
