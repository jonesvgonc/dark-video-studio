import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { workspace, writeJson } from "../io.ts";
import { narrationProcessingOptionsSchema, narrationProcessingPresets, resolveNarrationProcessingPreset } from "./narration-post-processor.ts";

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
export const voiceProfileSchema = z.strictObject({
  id: slug, name: z.string().trim().min(1).max(100), version: z.number().int().positive().default(1),
  provider: z.enum(["piper", "kokoro", "windows-sapi", "espeak", "gemini", "any"]).default("any"),
  voice: z.string().trim().min(1).max(120), language: z.enum(["pt", "en", "es", "multi"]).default("multi"),
  accent: z.string().max(120).default(""), tone: z.string().max(240).default(""), pace: z.number().min(.5).max(2).default(1),
  emotionalIntensity: z.number().min(0).max(1).default(.35), instructions: z.string().max(2000).default(""),
  createdAt: z.string().datetime(), updatedAt: z.string().datetime(),
});
export type VoiceProfile = z.infer<typeof voiceProfileSchema>;
export const audioPresetSchema = z.strictObject({id:slug,name:z.string().trim().min(1).max(100),version:z.number().int().positive().default(1),
  options:narrationProcessingOptionsSchema,createdAt:z.string().datetime(),updatedAt:z.string().datetime()});
export type ConfigurableAudioPreset = z.infer<typeof audioPresetSchema>;

/** Persistent versioned configuration shared by the UI and application services. */
export class AudioConfigurationStore {
  private readonly file:string;
  constructor(file = join(workspace,".studio","audio-configuration.json")) { this.file=file; }
  private read<T>(key:"voiceProfiles"|"processingPresets", schema:z.ZodType<T>):T[] {
    if(!existsSync(this.file)) return [];
    const raw=JSON.parse(readFileSync(this.file,"utf8")) as Record<string,unknown>;
    return z.array(schema).parse(raw[key]??[]);
  }
  private write(voiceProfiles:VoiceProfile[],processingPresets:ConfigurableAudioPreset[]) {
    mkdirSync(dirname(this.file),{recursive:true});writeJson(this.file,{version:1,voiceProfiles,processingPresets});
  }
  private voiceVersions(){return this.read("voiceProfiles",voiceProfileSchema);}
  listVoiceVersions(id:string){return this.voiceVersions().filter(item=>item.id===id).sort((a,b)=>b.version-a.version).map(({version,createdAt})=>({version,createdAt}));}
  listVoices(){const latest=new Map<string,VoiceProfile>();for(const item of this.voiceVersions())if(!latest.has(item.id)||latest.get(item.id)!.version<item.version)latest.set(item.id,item);return [...latest.values()];}
  getVoice(id:string,version?:number){const matches=this.voiceVersions().filter(x=>x.id===id);return version?matches.find(x=>x.version===version):matches.sort((a,b)=>a.version-b.version).at(-1);}
  saveVoice(input:unknown){
    const parsed=voiceProfileSchema.parse({...input as object,version:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
    const voices=this.voiceVersions(),previous=this.getVoice(parsed.id);const saved=voiceProfileSchema.parse({...parsed,version:(previous?.version??0)+1,createdAt:previous?.createdAt??parsed.createdAt,updatedAt:new Date().toISOString()});
    voices.push(saved);this.write(voices,this.read("processingPresets",audioPresetSchema));return saved;
  }
  duplicateVoice(id:string,newId:string,name?:string){const source=this.getVoice(id);if(!source)throw new Error(`Voice profile not found: ${id}`);return this.saveVoice({...source,id:newId,name:name??`${source.name} copy`});}
  listProcessingPresets(){
    const versions=this.read("processingPresets",audioPresetSchema),latest=new Map<string,ConfigurableAudioPreset>();for(const item of versions)if(!latest.has(item.id)||latest.get(item.id)!.version<item.version)latest.set(item.id,item);
    const ids=new Set(latest.keys());const builtIns=narrationProcessingPresets().filter(x=>!ids.has(x.id)).map(x=>audioPresetSchema.parse({id:x.id,name:x.id,version:1,options:x.options,createdAt:"2026-01-01T00:00:00.000Z",updatedAt:"2026-01-01T00:00:00.000Z"}));
    return [...builtIns,...latest.values()];
  }
  listProcessingPresetVersions(id:string){return this.read("processingPresets",audioPresetSchema).filter(item=>item.id===id).sort((a,b)=>b.version-a.version).map(({version,createdAt})=>({version,createdAt}));}
  getProcessingPreset(id:string,version?:number){
    const versions=this.read("processingPresets",audioPresetSchema).filter(item=>item.id===id);
    if(version!==undefined){const saved=versions.find(item=>item.version===version);if(saved)return saved;return this.listProcessingPresets().find(item=>item.id===id&&item.version===version);}
    return versions.sort((a,b)=>a.version-b.version).at(-1)??this.listProcessingPresets().find(item=>item.id===id);
  }
  saveProcessingPreset(input:unknown){
    const raw=input as Record<string,unknown>,now=new Date().toISOString();const options=resolveNarrationProcessingPreset("custom",(raw.options&&typeof raw.options==="object"?raw.options:{}) as Partial<import("./narration-post-processor.ts").NarrationProcessingOptions>);const parsed=audioPresetSchema.parse({...raw,options,version:1,createdAt:now,updatedAt:now});
    const stored=this.read("processingPresets",audioPresetSchema),previous=this.listProcessingPresets().filter(x=>x.id===parsed.id).at(-1);
    const saved=audioPresetSchema.parse({...parsed,version:(previous?.version??0)+1,createdAt:previous?.createdAt??parsed.createdAt,updatedAt:new Date().toISOString()});
    stored.push(saved);this.write(this.voiceVersions(),stored);return saved;
  }
  duplicateProcessingPreset(id:string,newId:string,name?:string){const source=this.getProcessingPreset(id);if(!source)throw new Error(`Audio processing preset not found: ${id}`);if(this.listProcessingPresets().some(item=>item.id===newId))throw new Error(`Audio processing preset already exists: ${newId}`);return this.saveProcessingPreset({...source,id:newId,name:name??`${source.name} copy`,version:1,createdAt:undefined,updatedAt:undefined});}
}
