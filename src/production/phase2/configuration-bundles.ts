import { createHash } from "node:crypto";
import { z } from "zod";
import { productionProfileSchema, type ProductionProfile } from "./production-profiles.ts";

const dependencySchema=z.strictObject({kind:z.enum(["script-template","video-template","subtitle-preset","voice-profile","audio-processing-preset","image-quality-preset"]),id:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64),version:z.number().int().positive(),snapshot:z.unknown()});
const payloadSchema=z.strictObject({kind:z.literal("dark-video-studio-configuration-bundle"),schemaVersion:z.literal(1),profile:productionProfileSchema,dependencies:z.array(dependencySchema).max(20)});
const bundleSchema=payloadSchema.extend({sha256:z.string().regex(/^[a-f0-9]{64}$/u)});
export type ConfigurationBundle=z.output<typeof bundleSchema>;

export function configurationBundleReferences(profile:ProductionProfile){const d=profile.defaults;const specified=new Set(profile.specifiedDefaults);const rows=[] as Omit<z.output<typeof dependencySchema>,"snapshot">[];
  if(specified.has("scriptTemplate")&&d.scriptTemplate.id)rows.push({kind:"script-template",id:d.scriptTemplate.id,version:d.scriptTemplate.version??1});
  if(specified.has("videoTemplate"))rows.push({kind:"video-template",id:d.videoTemplate.id,version:d.videoTemplate.version});
  if(specified.has("subtitlePreset"))rows.push({kind:"subtitle-preset",id:d.subtitlePreset,version:1});
  if(specified.has("voiceProfile")&&d.voiceProfile)rows.push({kind:"voice-profile",...d.voiceProfile});
  if(specified.has("audioProcessingProfile")&&d.audioProcessingProfile)rows.push({kind:"audio-processing-preset",...d.audioProcessingProfile});
  if(specified.has("qualityPreset")&&d.qualityPreset)rows.push({kind:"image-quality-preset",...d.qualityPreset});
  return rows.sort((a,b)=>a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id)||a.version-b.version);
}
function canonical(value:unknown){return JSON.stringify(value);}
function assertPortable(value:unknown,path="bundle"):void{
  if(typeof value==="string"){
    if(/(?:^|\s)(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\|\/Users\/|\/home\/|\/mnt\/)[^\s]*/u.test(value))throw new Error(`Configuration bundle contains a local absolute path at ${path}`);
    return;
  }
  if(Array.isArray(value)){value.forEach((item,index)=>assertPortable(item,`${path}[${index}]`));return;}
  if(value&&typeof value==="object")for(const [key,item] of Object.entries(value)){if(/(?:api.?key|secret|password|credential|access.?token|refresh.?token)/iu.test(key))throw new Error(`Configuration bundle contains a sensitive field at ${path}.${key}`);assertPortable(item,`${path}.${key}`);}
}
export function dependencyKey(dependency:{kind:string;id:string;version:number}){return `${dependency.kind}:${dependency.id}@${dependency.version}`;}
export function createConfigurationBundle(profile:ProductionProfile,snapshots:Map<string,unknown>):ConfigurationBundle{
  const parsed=productionProfileSchema.parse(profile);assertPortable(parsed);const dependencies=configurationBundleReferences(parsed).map((dependency)=>{const key=dependencyKey(dependency);if(!snapshots.has(key))throw new Error(`Missing dependency snapshot: ${key}`);return{...dependency,snapshot:snapshots.get(key)};});
  const payload=payloadSchema.parse({kind:"dark-video-studio-configuration-bundle",schemaVersion:1,profile:parsed,dependencies});assertPortable(payload);
  return bundleSchema.parse({...payload,sha256:createHash("sha256").update(canonical(payload)).digest("hex")});
}
export function parseConfigurationBundle(raw:unknown):ConfigurationBundle{
  const bundle=bundleSchema.parse(raw);assertPortable({kind:bundle.kind,schemaVersion:bundle.schemaVersion,profile:bundle.profile,dependencies:bundle.dependencies});
  const expected=configurationBundleReferences(bundle.profile);const refs=bundle.dependencies.map((dependency)=>({kind:dependency.kind,id:dependency.id,version:dependency.version}));if(canonical(expected)!==canonical(refs))throw new Error("Configuration bundle dependencies do not match the profile snapshot");
  const {sha256,...payload}=bundle;if(createHash("sha256").update(canonical(payload)).digest("hex")!==sha256)throw new Error("Configuration bundle hash validation failed");return bundle;
}
export function previewConfigurationBundle(bundle:ConfigurationBundle,existingProfileIds:string[],dependencyPlan:{kind:string;sourceId:string;sourceVersion:number;action:"reuse"|"import";targetId:string;targetVersion:number}[]){
  const profileIdConflict=existingProfileIds.includes(bundle.profile.id);return{profileId:bundle.profile.id,profileIdConflict,suggestedProfileId:profileIdConflict?`${bundle.profile.id}-imported`:bundle.profile.id,
    dependencies:bundle.dependencies.map((dependency)=>({kind:dependency.kind,id:dependency.id,version:dependency.version})),dependencyPlan,missingDependencies:[],canImport:true,hashValid:true,requiresExplicitIdResolution:profileIdConflict};
}
