import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { safeId, configPath, createProject, getConfig, listProjects, type Config } from "./config.ts";
import { availableArtifactTypes } from "./artifacts.ts";
import { workspace } from "../io.ts";

type Metadata = { createdAt: string; updatedAt: string; archivedAt?: string; lastAction?: string };
type IndexFile = { version: 1; projects: Record<string, Metadata> };
const indexPath = join(workspace, ".studio", "project-index.json");
function readIndex(): IndexFile {
  if (!existsSync(indexPath)) return {version:1,projects:{}};
  try { const parsed=JSON.parse(readFileSync(indexPath,"utf8")) as IndexFile; return parsed.version===1&&parsed.projects?parsed:{version:1,projects:{}}; }
  catch { return {version:1,projects:{}}; }
}
function writeIndex(value:IndexFile) { mkdirSync(join(workspace,".studio"),{recursive:true});writeFileSync(indexPath,JSON.stringify(value,null,2)+"\n","utf8"); }
function metadata(id:string) { const index=readIndex();const existing=index.projects[id];if(existing)return existing;const stat=statSync(configPath(id));return {createdAt:stat.birthtime.toISOString(),updatedAt:stat.mtime.toISOString()}; }
function latestRun(id:string):{status:string;stage?:string;updatedAt?:string;message?:string}|undefined {
  const file=join(workspace,".studio",id,"phase2","journal.sqlite");if(!existsSync(file))return;
  try { const db=new DatabaseSync(file,{readOnly:true});try { const run=db.prepare("SELECT id,state,started,ended FROM runs ORDER BY rowid DESC LIMIT 1").get() as {id:string;state:string;started:string;ended:string|null}|undefined;if(!run)return;
    const stage=db.prepare("SELECT stage,state,updated,message FROM executions WHERE run=? ORDER BY rowid DESC LIMIT 1").get(run.id) as {stage:string;state:string;updated:string;message:string|null}|undefined;
    return {status:run.state,stage:stage?.stage,updatedAt:stage?.updated??run.ended??run.started,message:stage?.message??undefined};
  }finally{db.close();} }catch{return;}
}
function directoryBytes(path:string):number {if(!existsSync(path))return 0;try {const stat=statSync(path);if(stat.isFile())return stat.size;if(!stat.isDirectory())return 0;return readdirSync(path,{withFileTypes:true}).reduce((sum,item)=>item.isDirectory()?sum+directoryBytes(join(path,item.name)):item.isFile()?sum+statSync(join(path,item.name)).size:sum,0);}catch{return 0;}}
function thumbnail(id:string):string|undefined {
  const root=join(workspace,"out",id,"phase2");if(!existsSync(root))return;
  for(const file of [join(root,"assets.json"),join(root,"youtube","thumbnail.png"),join(root,"youtube","thumbnail.jpg")])if(existsSync(file)){
    if(file.endsWith("assets.json")){try{const doc=JSON.parse(readFileSync(file,"utf8")) as {assets?:{path:string}[]};const asset=doc.assets?.find((item)=>/\.(png|jpe?g|webp)$/iu.test(item.path));if(asset){const candidate=join(workspace,"public",asset.path);if(existsSync(candidate))return candidate;}}catch{/* Skip malformed legacy metadata. */}}
    else return file;
  }
}
export type ProjectSummary = {id:string;topic:string;language:string;duration:number;status:"Draft"|"Running"|"Waiting"|"AwaitingApproval"|"Completed"|"Failed"|"Archived";currentStage?:string;createdAt:string;updatedAt:string;videoTemplate:{templateId:string;version:number};resolution:string;availableFinalVideo?:string;thumbnail?:string;warnings:string[];archived:boolean;artifactTypes:string[];storageBytes:number;mode:string};
const warningsFor=(id:string)=>{const findings:string[]=[];const report=join(workspace,"out",id,"phase2","youtube","quality-report.json");if(existsSync(report))try{const data=JSON.parse(readFileSync(report,"utf8")) as {findings?:unknown[];warnings?:unknown[]};findings.push(...(data.warnings??data.findings??[]).map(String));}catch{/* Report may be from an older version. */}return findings.slice(0,8);};
function summary(config:Config,includeArchived=false):ProjectSummary|undefined {
  const meta=metadata(config.id), archived=Boolean(meta.archivedAt);if(archived&&!includeArchived)return;
  const run=latestRun(config.id);const final=join(workspace,"out",config.id,"phase2","youtube","final.mp4");
  const status:ProjectSummary["status"]=archived?"Archived":run?.status==="Running"?"Running":run?.status==="AwaitingApproval"?"AwaitingApproval":run?.status?.startsWith("Waiting")?"Waiting":run?.status==="Failed"?"Failed":existsSync(final)?"Completed":"Draft";
  const artifacts=availableArtifactTypes(config.id) as string[];
  const roots=[join(workspace,".studio",config.id),join(workspace,"out",config.id)];
  return {id:config.id,topic:config.topic,language:config.language,duration:config.duration,status,currentStage:run?.stage,createdAt:meta.createdAt,updatedAt:run?.updatedAt??meta.updatedAt,
    videoTemplate:{templateId:config.videoTemplate.templateId,version:config.videoTemplate.version},resolution:`${config.fps} FPS · ${config.videoTemplate.templateId==="shorts"?"9:16":"16:9"}`,
    ...(existsSync(final)?{availableFinalVideo:final}:{}),...(thumbnail(config.id)?{thumbnail:thumbnail(config.id)}:{}),warnings:warningsFor(config.id),archived,
    artifactTypes:artifacts,storageBytes:roots.reduce((sum,path)=>sum+directoryBytes(path),0),mode:config.inputs.narrationAudio?config.inputs.visualManifest?"Audio + Images":"Audio to Video":config.inputs.script?"Script to Video":"Idea to Video"};
}
export function listProjectSummaries(includeArchived=false) {return listProjects().map(({id})=>{try{return summary(getConfig(id),includeArchived);}catch{return undefined;}}).filter((item):item is ProjectSummary=>Boolean(item));}
export function dashboardSummary() {
  const projects=listProjectSummaries(true),visible=projects.filter((item)=>!item.archived);
  const counts={total:visible.length,drafts:0,active:0,pending:0,completed:0,failed:0,blocked:0};
  for(const project of visible){if(project.status==="Draft")counts.drafts++;else if(project.status==="Running")counts.active++;else if(project.status==="Waiting")counts.blocked++;else if(project.status==="AwaitingApproval")counts.pending++;else if(project.status==="Completed")counts.completed++;else if(project.status==="Failed")counts.failed++;}
  const activities=visible.map(({id,topic,status,currentStage,updatedAt})=>({projectId:id,topic,status,stage:currentStage,at:updatedAt})).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,12);
  return {counts,projects:visible.slice().sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,8),activities,
    storage:{bytes:visible.reduce((sum,item)=>sum+item.storageBytes,0),measuredProjects:visible.length},archivedCount:projects.length-visible.length};
}
function ensureIdle(id:string) {const run=latestRun(id);if(run?.status==="Running")throw new Error("Cancel or safely pause the active production before changing project metadata");}
export function renameProject(id:string,topic:string) {safeId.parse(id);ensureIdle(id);const config=getConfig(id);const trimmed=topic.trim();if(trimmed.length<3||trimmed.length>110)throw new Error("Project name must be 3 to 110 characters");config.topic=trimmed;writeFileSync(configPath(id),JSON.stringify(config,null,2)+"\n","utf8");const index=readIndex();index.projects[id]={...metadata(id),updatedAt:new Date().toISOString(),lastAction:"renamed"};writeIndex(index);return summary(config,true)!;}
export function archiveProject(id:string,archive:boolean) {safeId.parse(id);ensureIdle(id);const index=readIndex(),prior=metadata(id);index.projects[id]={...prior,updatedAt:new Date().toISOString(),...(archive?{archivedAt:new Date().toISOString(),lastAction:"archived"}:{archivedAt:undefined,lastAction:"restored"})};writeIndex(index);return summary(getConfig(id),true)!;}
export function duplicateProject(id:string,newId:string,topic?:string):{config:Config;notice:string} {safeId.parse(id);safeId.parse(newId);ensureIdle(id);const source=getConfig(id);const duplicate=structuredClone(source);duplicate.id=newId;duplicate.topic=topic?.trim()||`${source.topic} (cópia)`;duplicate.inputs={};duplicate.scenes={};duplicate.visualSource.policy="GeneratedAssetsOnly";duplicate.audio.music=undefined;duplicate.audio.effect=undefined;duplicate.thumbnail.referenceImages=[];const created=createProject(duplicate,workspace);const index=readIndex();index.projects[newId]={createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),lastAction:`duplicated-from:${id}`};writeIndex(index);return {config:created.config,notice:"Configuração e referências versionadas copiadas; áudios, imagens, saídas e arquivos importados não foram copiados ou vinculados."};}
export function deleteProjectMetadata(id:string) {safeId.parse(id);ensureIdle(id);const file=configPath(id);if(!existsSync(file))throw new Error(`Project not found: ${id}`);unlinkSync(file);const index=readIndex();delete index.projects[id];writeIndex(index);return {id,metadataDeleted:true,generatedArtifactsPreserved:existsSync(join(workspace,"out",id)),importedCopiesPreserved:existsSync(join(workspace,".studio",id,"phase2","inputs")),originalSourcesPreserved:true};}
