import { z } from "zod";

const layerSchema=z.record(z.string().min(1),z.unknown());
export type ConfigurationScope="application-defaults"|"production-profile"|"project-override";
export type ConfigurationLayer={scope:ConfigurationScope;values:Record<string,unknown>};

function merge(target:Record<string,unknown>,source:Record<string,unknown>,scope:ConfigurationScope,path:string[],provenance:Record<string,ConfigurationScope>){
  for(const [key,value] of Object.entries(source)){
    const nextPath=[...path,key];const pathKey=nextPath.join(".");
    if(value&&typeof value==="object"&&!Array.isArray(value)){const prior=target[key];const child=prior&&typeof prior==="object"&&!Array.isArray(prior)?prior as Record<string,unknown>:{};target[key]=merge({...child},value as Record<string,unknown>,scope,nextPath,provenance);}
    else {target[key]=structuredClone(value);provenance[pathKey]=scope;}
  }
  return target;
}

/** Resolves known configuration scopes from lowest to highest priority. Arrays and nulls are explicit values. */
export function resolveConfigurationInheritance(layers:ConfigurationLayer[]){
  const parsed= z.array(z.strictObject({scope:z.enum(["application-defaults","production-profile","project-override"]),values:layerSchema})).parse(layers);
  const precedence:ConfigurationScope[]=["application-defaults","production-profile","project-override"];
  if(new Set(parsed.map(({scope})=>scope)).size!==parsed.length)throw new Error("Each configuration scope may appear only once");
  const ordered=[...parsed].sort((a,b)=>precedence.indexOf(a.scope)-precedence.indexOf(b.scope));const config:Record<string,unknown>={};const provenance:Record<string,ConfigurationScope>={};
  for(const layer of ordered)merge(config,layer.values,layer.scope,[],provenance);
  return {config,provenance,precedence,appliedScopes:ordered.map(({scope})=>scope)};
}

/** Removes one project override path without modifying the input; the next resolution reveals its inherited value. */
export function resetConfigurationOverride(overrides:Record<string,unknown>,path:string){
  if(!/^[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*)*$/u.test(path))throw new Error("Invalid configuration override path");
  const next=structuredClone(layerSchema.parse(overrides)) as Record<string,unknown>;const keys=path.split(".");let current:Record<string,unknown>=next;
  for(const key of keys.slice(0,-1)){const child=current[key];if(!child||typeof child!=="object"||Array.isArray(child))return next;current=child as Record<string,unknown>;}
  delete current[keys.at(-1)!];return next;
}
