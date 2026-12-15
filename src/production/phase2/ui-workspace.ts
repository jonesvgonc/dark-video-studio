import { existsSync, mkdirSync, readdirSync, realpathSync, statSync, writeFileSync, readFileSync, unlinkSync } from "node:fs";
import { extname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { workspace } from "../io.ts";

export const draftSchema=z.strictObject({id:z.string().regex(/^[a-z0-9-]{1,64}$/),step:z.number().int().min(0).max(8),mode:z.string().max(80),updatedAt:z.string().datetime(),form:z.record(z.string(),z.unknown())});
const mediaExtensions={all:new Set([".wav",".mp3",".m4a",".aac",".flac",".ogg",".png",".jpg",".jpeg",".webp",".bmp",".tif",".tiff",".mp4",".mov",".webm",".mkv",".avi",".m4v",".txt",".md",".json",".csv",".docx",".srt"]),audio:new Set([".wav",".mp3",".m4a",".aac",".flac",".ogg"]),images:new Set([".png",".jpg",".jpeg",".webp",".bmp",".tif",".tiff"]),script:new Set([".txt",".md",".json",".docx",".srt"]),prompts:new Set([".txt",".md",".csv",".json"]),video:new Set([".mp4",".mov",".webm",".mkv",".avi",".m4v"])} as const;
function allowedRoots(){const values=[workspace,...(process.env.DVS_UI_ALLOWED_ROOTS??"").split(isWindows()?";":":").map((part)=>part.trim()).filter(Boolean)];return [...new Set(values.map((path)=>{try{return realpathSync(resolve(path));}catch{return resolve(path);}}))];}
function isWindows(){return process.platform==="win32";}
function inside(root:string,target:string){const rel=relative(root,target);return rel===""||(!rel.startsWith(".."+sep)&&rel!==".."&&!isAbsolute(rel));}
export function browseLocalFiles(pathValue?:string,filter:keyof typeof mediaExtensions="all"){
  const roots=allowedRoots();if(!pathValue)return {roots:roots.filter(existsSync).map((path)=>({path,label:path===workspace?"Workspace":"Diretório autorizado"})),currentDirectory:null,entries:[]};
  const requested=resolve(pathValue);let canonical:string;try{canonical=realpathSync(requested);}catch{throw new Error("Diretório inexistente ou sem acesso");}
  const root=roots.find((candidate)=>{try{return inside(realpathSync(candidate),canonical);}catch{return false;}});if(!root)throw new Error("Este caminho está fora dos diretórios autorizados para o navegador local");
  const info=statSync(canonical);if(!info.isDirectory())throw new Error("Selecione um diretório para navegar");
  const extensions=mediaExtensions[filter]??mediaExtensions.all;
  const entries:{name:string;path:string;type:"directory"|"file";sizeBytes:number;modifiedAt:string}[]=readdirSync(canonical,{withFileTypes:true}).filter((entry)=>!entry.name.startsWith(".")&&!entry.name.startsWith("$")).flatMap((entry):{name:string;path:string;type:"directory"|"file";sizeBytes:number;modifiedAt:string}[]=>{
    const full=join(canonical,entry.name);try{const real=realpathSync(full);if(!inside(root,real))return [];const stat=statSync(real);
      if(entry.isDirectory())return [{name:entry.name,path:real,type:"directory" as const,sizeBytes:0,modifiedAt:stat.mtime.toISOString()}];
      if(!entry.isFile()||!extensions.has(extname(entry.name).toLowerCase() as never))return [];
      return [{name:entry.name,path:real,type:"file" as const,sizeBytes:stat.size,modifiedAt:stat.mtime.toISOString()}];}catch{return [];}
  }).sort((a,b)=>a.type===b.type?a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:"base"}):a.type==="directory"?-1:1);
  return {roots:roots.filter(existsSync).map((rootPath)=>({path:rootPath,label:rootPath===workspace?"Workspace":"Diretório autorizado"})),currentDirectory:canonical,parent:canonical!==root?parse(canonical).root===canonical?undefined:resolve(canonical,".."):undefined,entries};
}
export function inspectLocalFile(pathValue:string,filter:keyof typeof mediaExtensions="all"){
  const path=resolve(pathValue),canonical=realpathSync(path),root=allowedRoots().map((item)=>{try{return realpathSync(item);}catch{return "";}}).find((candidate)=>candidate&&inside(candidate,canonical));
  if(!root)throw new Error("Este arquivo está fora dos diretórios autorizados");const stat=statSync(canonical);if(!stat.isFile())throw new Error("O caminho selecionado não é um arquivo");
  const extension=extname(canonical).toLowerCase();if(!mediaExtensions[filter].has(extension as never))throw new Error("Formato de arquivo incompatível com esta entrada");
  return {path:canonical,name:canonical.slice(canonical.lastIndexOf(sep)+1),extension,sizeBytes:stat.size,modifiedAt:stat.mtime.toISOString(),valid:stat.size>0};
}
export function readLocalText(pathValue:string,filter:"script"|"prompts"="script"){
  const file=inspectLocalFile(pathValue,filter);if(file.sizeBytes>1_000_000)throw new Error("Text input exceeds the 1 MB inspection limit");
  const content=readFileSync(file.path,"utf8");if(content.includes("\u0000"))throw new Error("Selected file does not appear to contain plain text");
  return {path:file.path,name:file.name,sizeBytes:file.sizeBytes,content,characters:content.length,words:content.trim()?content.trim().split(/\s+/u).length:0,lines:content.split(/\r?\n/u).filter((line)=>line.trim()).length};
}
function draftPath(id:string){if(!/^[a-z0-9-]{1,64}$/.test(id))throw new Error("Invalid draft identifier");return join(workspace,".studio","ui-drafts",`${id}.json`);}
function assertNoCredentialFields(value:unknown,path="draft"){if(!value||typeof value!=="object")return;if(Array.isArray(value)){for(const item of value)assertNoCredentialFields(item,path);return;}for(const [key,item] of Object.entries(value)){if(/api.?key|secret|password|credential|access.?token/iu.test(key))throw new Error(`Draft field is not allowed: ${path}.${key}`);assertNoCredentialFields(item,`${path}.${key}`);}}
export function saveWizardDraft(input:unknown){const parsed=draftSchema.safeParse(input);if(!parsed.success)throw new Error(parsed.error.issues.map((issue)=>`${issue.path.join(".")}: ${issue.message}`).join("; "));assertNoCredentialFields(parsed.data.form);const raw=JSON.stringify({...parsed.data,updatedAt:new Date().toISOString()});if(Buffer.byteLength(raw,"utf8")>1_000_000)throw new Error("Draft exceeds 1 MB");const path=draftPath(parsed.data.id);mkdirSync(join(workspace,".studio","ui-drafts"),{recursive:true});writeFileSync(path,raw+"\n","utf8");return JSON.parse(raw) as z.output<typeof draftSchema>;}
export function getWizardDraft(id:string){const path=draftPath(id);return existsSync(path)?draftSchema.parse(JSON.parse(readFileSync(path,"utf8"))):undefined;}
export function listWizardDrafts(){const directory=join(workspace,".studio","ui-drafts");if(!existsSync(directory))return [];return readdirSync(directory).filter((file)=>file.endsWith(".json")).flatMap((file)=>{try{return [draftSchema.parse(JSON.parse(readFileSync(join(directory,file),"utf8")))];}catch{return [];}}).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
export function deleteWizardDraft(id:string){const path=draftPath(id);if(existsSync(path))unlinkSync(path);return {id,deleted:true};}
export function createDraftId(){return `draft-${randomUUID().slice(0,8)}`;}
