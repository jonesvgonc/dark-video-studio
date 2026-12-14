import type { Config } from "./config.ts";
import type { ScriptTemplate } from "./script-templates.ts";
import { authorizeCreatorProfileForScript, getCreatorProfile } from "./creative-studio.ts";

export type CreatorProfileReference={id:string;version:number};
export function resolveScriptCreatorProfile(config:Config,template:ScriptTemplate):{config:Config;reference?:CreatorProfileReference}{
  const reference=config.scriptTemplate.creatorProfileRef??template.creatorProfileRef;
  if(!reference)return {config};
  if(config.scriptTemplate.shareCreatorProfileForScript!==true){
    throw new Error(`Creator Profile ${reference.id} v${reference.version} is linked to this script, but per-production authorization is required before its approved information can be sent to the LLM`);
  }
  const profile=getCreatorProfile(reference.id,reference.version);
  if(!profile)throw new Error(`Creator Profile ${reference.id} v${reference.version} was not found`);
  const authorized=authorizeCreatorProfileForScript(profile,true);
  const resolved=structuredClone(config);
  // Only the explicitly approved field from this exact revision reaches script generation.
  resolved.scriptTemplate.creatorInformation=authorized.information;
  resolved.scriptTemplate.creatorProfileRef=reference;
  return {config:resolved,reference:{id:authorized.id,version:authorized.version}};
}
