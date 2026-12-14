import { createHash } from "node:crypto";
import { lstatSync, readdirSync, realpathSync, unlinkSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

export type StorageGroup={category:"application-data"|"production-artifacts";entry:string;files:number;bytes:number};
export type StorageSummary={groups:StorageGroup[];totals:{files:number;bytes:number};inspectionErrors:number;destructiveOperationsAvailable:false};
export type SafeCacheCategory="audio-waveforms"|"audio-transcriptions";
export type CacheInventoryItem={id:SafeCacheCategory;name:string;files:number;bytes:number;inventoryToken:string;eligibleFiles:number;ignoredFiles:number};

function measure(directory:string){let files=0;let bytes=0;let errors=0;
  const visit=(path:string)=>{let names:string[];try{names=readdirSync(path);}catch{errors++;return;}
    for(const name of names){const child=join(path,name);try{const stat=lstatSync(child);if(stat.isSymbolicLink())continue;if(stat.isDirectory())visit(child);else if(stat.isFile()){files++;bytes+=stat.size;}}catch{errors++;}}
  };visit(directory);return{files,bytes,errors};
}

/** Read-only inventory of application and production output directories. Symlinks are excluded. */
export function inspectStorage(workspace:string):StorageSummary{
  const groups:StorageGroup[]=[];let inspectionErrors=0;
  for(const [folder,category] of [[".studio","application-data"],["out","production-artifacts"]] as const){
    const root=join(workspace,folder);let entries:string[];try{entries=readdirSync(root);}catch{continue;}
    for(const entry of entries){const path=join(root,entry);try{const stat=lstatSync(path);if(stat.isSymbolicLink()||!stat.isDirectory())continue;}catch{inspectionErrors++;continue;}
      const measured=measure(path);inspectionErrors+=measured.errors;groups.push({category,entry:relative(root,path).split(sep).join("/"),files:measured.files,bytes:measured.bytes});
    }
  }
  const totals=groups.reduce((acc,item)=>({files:acc.files+item.files,bytes:acc.bytes+item.bytes}),{files:0,bytes:0});
  return{groups,totals,inspectionErrors,destructiveOperationsAvailable:false};
}

const cacheDefinitions:Record<SafeCacheCategory,{name:string;path:string}>={
  "audio-waveforms":{name:"Formas de onda derivadas",path:join(".studio","creative","waveforms")},
  "audio-transcriptions":{name:"Cache de transcrições Faster Whisper",path:join(".studio","creative","transcriptions")},
};
const cacheName=/^[a-f0-9]{64}\.json$/u;
function safeCacheRows(workspace:string,category:SafeCacheCategory){
  const base=realpathSync(resolve(workspace));const relativeRoot=cacheDefinitions[category].path;const target=resolve(base,relativeRoot);
  const relativeTarget=relative(base,target);if(!relativeTarget||relativeTarget.startsWith(".."+sep)||resolve(base,relativeTarget)!==target)throw new Error("Cache path escaped the application storage root");
  let cursor=base;for(const part of relativeRoot.split(/[\\/]/u)){cursor=join(cursor,part);const stat=lstatSync(cursor,{throwIfNoEntry:false});if(!stat)return{target,rows:[],ignoredFiles:0};if(stat.isSymbolicLink()||!stat.isDirectory())throw new Error("Cache cleanup refuses symbolic links and non-directory paths");}
  const rows:{name:string;size:number;mtime:number}[]=[];let ignoredFiles=0;
  for(const name of readdirSync(target)){const path=join(target,name);const stat=lstatSync(path);if(stat.isSymbolicLink()||!stat.isFile()||!cacheName.test(name)){ignoredFiles++;continue;}rows.push({name,size:stat.size,mtime:stat.mtimeMs});}
  rows.sort((a,b)=>a.name.localeCompare(b.name));return{target,rows,ignoredFiles};
}
function cacheToken(category:SafeCacheCategory,rows:{name:string;size:number;mtime:number}[]){return createHash("sha256").update(JSON.stringify({category,rows})).digest("hex");}
/** Lists only content-addressed JSON caches under two fixed application-owned roots. */
export function inspectSafeCaches(workspace:string):CacheInventoryItem[]{
  return(Object.keys(cacheDefinitions) as SafeCacheCategory[]).map(id=>{try{const {rows,ignoredFiles}=safeCacheRows(workspace,id);return{id,name:cacheDefinitions[id].name,files:rows.length,eligibleFiles:rows.length,ignoredFiles,bytes:rows.reduce((sum,row)=>sum+row.size,0),inventoryToken:cacheToken(id,rows)};}catch{return{id,name:cacheDefinitions[id].name,files:0,eligibleFiles:0,ignoredFiles:0,bytes:0,inventoryToken:"",available:false} as CacheInventoryItem&{available:boolean};}});
}
/** Removes a validated cache category only after an unchanged preview and explicit confirmation. */
export function cleanSafeCache(workspace:string,category:SafeCacheCategory,options:{confirmed:boolean;inventoryToken:string}){
  if(!options.confirmed)throw new Error("Explicit confirmation is required before cache cleanup");
  const {target,rows,ignoredFiles}=safeCacheRows(workspace,category);const currentToken=cacheToken(category,rows);
  if(!options.inventoryToken||options.inventoryToken!==currentToken)throw new Error("Cache inventory changed; refresh the preview before confirming cleanup");
  let deletedFiles=0,deletedBytes=0;
  for(const row of rows){const path=join(target,row.name);const stat=lstatSync(path);if(stat.isSymbolicLink()||!stat.isFile()||!cacheName.test(row.name))throw new Error("Cache entry changed during cleanup; refresh the preview");unlinkSync(path);deletedFiles++;deletedBytes+=stat.size;}
  return{category,deletedFiles,deletedBytes,ignoredFiles,sourceFilesPreserved:true,projectsPreserved:true,artifactsPreserved:true};
}
