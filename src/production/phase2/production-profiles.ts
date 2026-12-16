import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { workspace } from "../io.ts";
import { geminiTextModels, llmTasks } from "./llm-routing.ts";
import { resolveNarrationProcessingPreset } from "./narration-post-processor.ts";

const idSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64);
const outputTargets = ["research", "script", "narration-audio", "transcription", "storyboard", "visual-prompts", "visual-assets", "subtitles", "thumbnail", "youtube-titles", "youtube-metadata", "preview-video", "final-video", "production-package"] as const;
export const productionProfileDefaultFields=["mode","format","language","duration","audience","style","fps","outputs","scriptTemplate","videoTemplate","ttsProvider","voice","imageProvider","visualPolicy","visualOrdering","subtitlePreset","audioProcessingPreset","voiceProfile","audioProcessingProfile","qualityPreset","policy","llmProvider","googleTaskModels","llmRoutingPreset","llmTaskRouting","llmFallbacks"] as const;
const productionProfileDefaultField=z.enum(productionProfileDefaultFields);
const registryReference = z.strictObject({id:idSchema,version:z.number().int().positive()}).nullable().optional();
const taskModel=z.string().refine(model=>Object.hasOwn(geminiTextModels,model),{message:"Choose a registered Gemini text model"});
const defaultsSchema = z.strictObject({
  mode: z.enum(["idea-to-video", "script-to-video", "audio-to-video", "audio-images", "audio-prompts", "script-audio", "standalone","mixed-continuous","mixed-segmented","images-to-video","presenter"]).default("idea-to-video"),
  format: z.enum(["youtube", "shorts"]).default("youtube"),
  language: z.enum(["pt", "en", "es"]).default("pt"),
  duration: z.number().int().min(20).max(900).default(60),
  audience: z.string().trim().min(1).max(120).default("general"),
  style: z.enum(["cinematic", "investigative", "neutral"]).default("cinematic"),
  fps: z.union([z.literal(30),z.literal(60)]).default(30),
  outputs: z.array(z.enum(outputTargets)).min(1).default(["preview-video"]),
  scriptTemplate: z.object({id:idSchema.optional(),version:z.number().int().positive().optional()}).prefault({}),
  videoTemplate: z.object({id:idSchema.default("documentary"),version:z.number().int().positive().default(1)}).default({id:"documentary",version:1}),
  ttsProvider: z.enum(["espeak", "windows-sapi", "piper", "kokoro", "chatterbox", "elevenlabs", "gemini"]).default("espeak"),
  voice: z.string().trim().min(1).max(120).optional(),
  imageProvider: z.enum(["illustration", "comfyui"]).default("illustration"),
  visualPolicy: z.enum(["ImportedAssetsOnly", "HybridAssets", "GeneratedAssetsOnly"]).default("GeneratedAssetsOnly"),
  visualOrdering: z.enum(["Sequential", "Uniform", "Semantic", "Manual", "Storyboard", "Hybrid"]).default("Hybrid"),
  subtitlePreset: z.string().trim().min(1).max(64).default("documentary"),
  audioProcessingPreset: z.enum(["original", "natural", "dynamic", "documentary", "cinematic", "custom"]).default("documentary"),
  voiceProfile: registryReference,
  audioProcessingProfile: registryReference,
  qualityPreset: registryReference,
  policy: z.enum(["preview-approval", "direct-final", "save-draft", "queue"]).default("preview-approval"),
  llmProvider: z.enum(["editorial", "ollama", "openai", "gemini", "groq", "openrouter"]).default("editorial"),
  llmRoutingPreset:z.enum(["free-cloud-quality","free-cloud-balanced","free-cloud-high-volume","groq-only","google-free-only","openrouter-free-only","local-only","custom"]).default("custom"),
  llmTaskRouting:z.partialRecord(z.enum(llmTasks),z.strictObject({provider:z.enum(["gemini","ollama","groq","openrouter"]),model:z.string().trim().min(1).max(180)})).optional(),
  llmFallbacks:z.array(z.strictObject({provider:z.enum(["gemini","ollama","groq","openrouter"]),model:z.string().trim().min(1).max(180)})).max(3).optional(),
  googleTaskModels:z.partialRecord(z.enum(llmTasks),taskModel).optional(),
});
const productionProfileDataSchema = z.strictObject({
  id:idSchema, name:z.string().trim().min(1).max(100), description:z.string().max(1200).default(""),
  category:z.enum(["commentary","documentary","imported-media","automated","script","thumbnail","short-form","custom"]).default("custom"),
  version:z.number().int().positive().default(1), schemaVersion:z.literal(1).default(1),
  active:z.boolean().default(true), defaults:defaultsSchema.prefault({}), specifiedDefaults:z.array(productionProfileDefaultField).default([...productionProfileDefaultFields]),
  createdAt:z.string().datetime().optional(), updatedAt:z.string().datetime().optional(),
});
export const productionProfileSchema = z.preprocess((input)=>{
  if(!input||typeof input!=="object"||Array.isArray(input)||Object.hasOwn(input,"specifiedDefaults"))return input;
  const record=input as Record<string,unknown>;const defaults=record.defaults;
  const fields=defaults&&typeof defaults==="object"&&!Array.isArray(defaults)?Object.keys(defaults).filter((key)=>productionProfileDefaultFields.includes(key as typeof productionProfileDefaultFields[number])):[];
  return {...record,specifiedDefaults:fields};
},productionProfileDataSchema);
export type ProductionProfile = z.output<typeof productionProfileSchema>;
export type ProductionProfileInput = z.input<typeof productionProfileDataSchema>;

export function mergeProductionProfileUpdate(current:ProductionProfile,change:unknown){
  if(!change||typeof change!=="object"||Array.isArray(change))throw new Error("Production Profile update must be an object");
  const patch=change as Record<string,unknown>;const defaultsPatch=patch.defaults&&typeof patch.defaults==="object"&&!Array.isArray(patch.defaults)?patch.defaults as Record<string,unknown>:undefined;
  const specifiedDefaults=Object.hasOwn(patch,"specifiedDefaults")?patch.specifiedDefaults:defaultsPatch?[...new Set([...current.specifiedDefaults,...Object.keys(defaultsPatch).filter((key)=>productionProfileDefaultFields.includes(key as typeof productionProfileDefaultFields[number]))])]:current.specifiedDefaults;
  return productionProfileSchema.parse({...current,...patch,id:current.id,defaults:defaultsPatch?{...current.defaults,...defaultsPatch}:current.defaults,specifiedDefaults});
}

const presets:ProductionProfileInput[] = [
  {id:"crazydev-visual-commentary",name:"CrazyDev Visual Commentary",category:"commentary",description:"Comentário com narração importada e imagens em tela cheia.",defaults:{mode:"audio-images",format:"youtube",outputs:["preview-video"],ttsProvider:"piper",imageProvider:"illustration",visualPolicy:"ImportedAssetsOnly",videoTemplate:{id:"crazydev-visual-commentary",version:1},audioProcessingPreset:"original",subtitlePreset:"disabled",policy:"preview-approval"}},
  {id:"historical-documentary",name:"Historical Documentary",category:"documentary",description:"Documentário com pesquisa e revisão de preview.",defaults:{mode:"idea-to-video",format:"youtube",outputs:["preview-video"],ttsProvider:"piper",imageProvider:"comfyui",visualPolicy:"GeneratedAssetsOnly",videoTemplate:{id:"documentary",version:1},audioProcessingPreset:"documentary",subtitlePreset:"documentary",policy:"preview-approval"}},
  {id:"imported-audio-images",name:"Imported Audio and Images",category:"imported-media",description:"Produção local com narração e visuais fornecidos pelo usuário.",defaults:{mode:"audio-images",format:"youtube",outputs:["preview-video"],ttsProvider:"piper",imageProvider:"illustration",visualPolicy:"ImportedAssetsOnly",videoTemplate:{id:"crazydev-visual-commentary",version:1},audioProcessingPreset:"original",subtitlePreset:"external-only",policy:"preview-approval"}},
  {id:"automated-faceless-video",name:"Automated Faceless Video",category:"automated",description:"Pipeline automatizado com assets locais configuráveis e revisão.",defaults:{mode:"idea-to-video",format:"youtube",outputs:["preview-video"],ttsProvider:"piper",imageProvider:"comfyui",visualPolicy:"GeneratedAssetsOnly",videoTemplate:{id:"documentary",version:1},audioProcessingPreset:"documentary",subtitlePreset:"documentary",policy:"preview-approval"}},
  {id:"script-only",name:"Script Only",category:"script",description:"Gera somente roteiro, sem áudio ou vídeo.",defaults:{mode:"standalone",outputs:["script"],policy:"save-draft"}},
  {id:"thumbnail-only",name:"Thumbnail Only",category:"thumbnail",description:"Gera somente thumbnail, sem renderizar vídeo.",defaults:{mode:"standalone",outputs:["thumbnail"],policy:"save-draft"}},
  {id:"short-form",name:"Short Form",category:"short-form",description:"Configuração vertical para conteúdo curto.",defaults:{mode:"idea-to-video",format:"shorts",duration:45,outputs:["preview-video"],videoTemplate:{id:"shorts",version:1},subtitlePreset:"shorts",policy:"preview-approval"}},
];
const defaultDb=join(workspace,".studio","production-profiles.sqlite");
export class ProductionProfileStore {
  private readonly db:DatabaseSync;
  constructor(file=defaultDb){mkdirSync(dirname(file),{recursive:true});this.db=new DatabaseSync(file);this.db.exec("PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS production_profiles(id TEXT PRIMARY KEY,name TEXT NOT NULL,current_version INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS production_profile_versions(id TEXT NOT NULL,version INTEGER NOT NULL,document TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(id,version),FOREIGN KEY(id) REFERENCES production_profiles(id));");this.seed();}
  close(){this.db.close();}
  private seed(){for(const raw of presets){if(this.db.prepare("SELECT id FROM production_profiles WHERE id=?").get(raw.id))continue;const now=new Date().toISOString();const profile=productionProfileSchema.parse({...raw,version:1,createdAt:now,updatedAt:now});this.insert(profile);}}
  private insert(profile:ProductionProfile){const now=profile.createdAt??new Date().toISOString();this.db.exec("BEGIN IMMEDIATE");try{this.db.prepare("INSERT INTO production_profiles(id,name,current_version,active,created_at,updated_at) VALUES(?,?,?,1,?,?)").run(profile.id,profile.name,profile.version,now,profile.updatedAt??now);this.db.prepare("INSERT INTO production_profile_versions(id,version,document,created_at) VALUES(?,?,?,?)").run(profile.id,profile.version,JSON.stringify(profile),now);this.db.exec("COMMIT");}catch(e){this.db.exec("ROLLBACK");throw e;}}
  list(options:{includeArchived?:boolean;query?:string}={}){const rows=this.db.prepare(`SELECT id,name,current_version AS version,active,created_at AS createdAt,updated_at AS updatedAt FROM production_profiles ${options.includeArchived?"":"WHERE active=1"} ORDER BY name COLLATE NOCASE`).all() as {id:string;name:string;version:number;active:number;createdAt:string;updatedAt:string}[];return rows.filter(x=>!options.query||x.name.toLowerCase().includes(options.query.toLowerCase())||x.id.includes(options.query.toLowerCase()));}
  get(id:string,version?:number):ProductionProfile|undefined{const row=version===undefined?this.db.prepare("SELECT v.document FROM production_profiles p JOIN production_profile_versions v ON v.id=p.id AND v.version=p.current_version WHERE p.id=? AND p.active=1").get(id):this.db.prepare("SELECT document FROM production_profile_versions WHERE id=? AND version=?").get(id,version);return row?productionProfileSchema.parse(JSON.parse(String((row as {document:string}).document))):undefined;}
  versions(id:string){return this.db.prepare("SELECT version,created_at AS createdAt FROM production_profile_versions WHERE id=? ORDER BY version DESC").all(id) as {version:number;createdAt:string}[];}
  create(raw:unknown){const profile=productionProfileSchema.parse({...raw as object,version:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});if(this.db.prepare("SELECT id FROM production_profiles WHERE id=?").get(profile.id))throw new Error(`Production Profile ID already exists: ${profile.id}`);this.insert(profile);return profile;}
  update(id:string,change:Partial<ProductionProfileInput>){const current=this.get(id);if(!current)throw new Error(`Production Profile not found: ${id}`);const now=new Date().toISOString();const profile=productionProfileSchema.parse({...mergeProductionProfileUpdate(current,change),version:current.version+1,createdAt:current.createdAt,updatedAt:now});this.db.exec("BEGIN IMMEDIATE");try{this.db.prepare("INSERT INTO production_profile_versions(id,version,document,created_at) VALUES(?,?,?,?)").run(id,profile.version,JSON.stringify(profile),now);this.db.prepare("UPDATE production_profiles SET name=?,current_version=?,updated_at=? WHERE id=?").run(profile.name,profile.version,now,id);this.db.exec("COMMIT");}catch(e){this.db.exec("ROLLBACK");throw e;}return profile;}
  duplicate(id:string,newId:string,name:string){const source=this.get(id);if(!source)throw new Error(`Production Profile not found: ${id}`);return this.create({...source,id:newId,name,version:1,createdAt:undefined,updatedAt:undefined});}
  archive(id:string,active:boolean){const result=this.db.prepare("UPDATE production_profiles SET active=?,updated_at=? WHERE id=?").run(active?1:0,new Date().toISOString(),id);if(!Number(result.changes))throw new Error(`Production Profile not found: ${id}`);return {id,active};}
  export(id:string,version?:number){const profile=this.get(id,version);if(!profile)throw new Error(`Production Profile not found: ${id}`);return {kind:"dark-video-studio-production-profile",schemaVersion:1,profile};}
  import(raw:unknown){const parsed=z.strictObject({kind:z.literal("dark-video-studio-production-profile"),schemaVersion:z.literal(1),profile:productionProfileSchema}).parse(raw);if(this.db.prepare("SELECT id FROM production_profiles WHERE id=?").get(parsed.profile.id))throw new Error(`Production Profile ID already exists: ${parsed.profile.id}`);return this.create({...parsed.profile,version:1,createdAt:undefined,updatedAt:undefined});}
}

export function applyProductionProfile<T extends Record<string,unknown>>(config:T,profile:ProductionProfile){
  const d=profile.defaults;const next=structuredClone(config) as Record<string,unknown>;const specified=new Set(profile.specifiedDefaults);const applies=(field:typeof productionProfileDefaultFields[number])=>specified.has(field);
  for(const field of ["language","duration","audience","style","fps"] as const)if(applies(field))next[field]=d[field];
  // A direct-final profile records an explicit user policy choice. Keep the
  // render authorization in the resolved project snapshot so batch imports and
  // other profile consumers honor the same approval gate as the project wizard.
  if(applies("policy"))next.renderAuthorization=d.policy==="direct-final"?"authorized-direct-final":"approval-required";
  const providers:Record<string,unknown>={...((next.providers??{}) as Record<string,unknown>)};let providersChanged=false;
  if(applies("ttsProvider")){providers.tts=d.ttsProvider;providersChanged=true;}if(applies("imageProvider")){providers.image=d.imageProvider;providersChanged=true;}if(applies("llmProvider")){providers.llm=d.llmProvider;providersChanged=true;}
  if(applies("llmRoutingPreset")){providers.llmRoutingPreset=d.llmRoutingPreset;providersChanged=true;}
  if(applies("googleTaskModels")&&d.googleTaskModels){providers.googleTaskModels={...((providers.googleTaskModels??{}) as Record<string,string>),...d.googleTaskModels};providersChanged=true;}
  if(applies("llmTaskRouting")&&d.llmTaskRouting){providers.llmTaskRouting=d.llmTaskRouting;providersChanged=true;}
  if(applies("llmFallbacks")&&d.llmFallbacks){providers.llmFallbacks=d.llmFallbacks;providersChanged=true;}
  if(providersChanged)next.providers=providers;
  if(applies("voice")&&d.voice)next.voice=d.voice;
  if(applies("voiceProfile")){if(d.voiceProfile)next.voiceProfileRef=d.voiceProfile;else {delete next.voiceProfileRef;delete next.voiceProfile;const clearedProviders={...((next.providers??{}) as Record<string,unknown>)};delete clearedProviders.voice;if(clearedProviders.googleTts&&typeof clearedProviders.googleTts==="object"){const googleTts={...(clearedProviders.googleTts as Record<string,unknown>)};for(const key of ["voice","accent","tone","instructions"])delete googleTts[key];clearedProviders.googleTts=googleTts;}next.providers=clearedProviders;}}
  if(applies("audioProcessingProfile")){if(d.audioProcessingProfile)next.audioProcessingProfileRef=d.audioProcessingProfile;else {delete next.audioProcessingProfileRef;delete next.audioProcessingProfile;}}
  if(applies("qualityPreset")){if(d.qualityPreset)next.visualQualityPresetRef=d.qualityPreset;else delete next.visualQualityPresetRef;}
  if(applies("scriptTemplate")&&d.scriptTemplate.id)next.scriptTemplate={...((next.scriptTemplate??{}) as Record<string,unknown>),templateId:d.scriptTemplate.id,version:d.scriptTemplate.version};
  if(applies("visualPolicy")||applies("visualOrdering"))next.visualSource={...((next.visualSource??{}) as Record<string,unknown>),...(applies("visualPolicy")?{policy:d.visualPolicy}:{}),...(applies("visualOrdering")?{ordering:d.visualOrdering}:{})};
  if(applies("videoTemplate"))next.videoTemplate={templateId:d.videoTemplate.id,version:d.videoTemplate.version,overrides:{}};
  if(applies("audioProcessingPreset"))next.narrationProcessing={preset:d.audioProcessingPreset,...resolveNarrationProcessingPreset(d.audioProcessingPreset)};
  if(applies("subtitlePreset"))next.captions={...((next.captions??{}) as Record<string,unknown>),presetId:d.subtitlePreset};
  next.productionProfile={id:profile.id,version:profile.version,snapshot:profile};
  return next as T;
}
