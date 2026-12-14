import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { sha256, workspace, readJson, writeJson } from "../io.ts";

const backupId=z.string().regex(/^backup-[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}$/u);
const itemSchema=z.strictObject({file:z.string().min(1).max(500),bytes:z.number().int().nonnegative(),sha256:z.string().regex(/^[a-f0-9]{64}$/u),integrity:z.literal("ok")});
const manifestSchema=z.strictObject({kind:z.literal("dark-video-studio-sqlite-backup"),schemaVersion:z.literal(1),id:backupId,createdAt:z.string().datetime(),databaseCount:z.number().int().nonnegative(),items:z.array(itemSchema).max(500)});
export type SqliteBackupManifest=z.output<typeof manifestSchema>;
const retentionSchema=z.strictObject({keepNewest:z.number().int().min(1).max(100).default(10)});
export type SqliteBackupRetention=z.output<typeof retentionSchema>;

function backupRoot(root=workspace){return join(root,".studio","backups");}
function contained(root:string,path:string){const relativePath=relative(resolve(root),resolve(path));return relativePath!==""&&!relativePath.startsWith(`..${sep}`)&&relativePath!==".."&&!isAbsolute(relativePath);}
function assertRealDirectory(path:string){if(!existsSync(path))return;const stat=lstatSync(path);if(stat.isSymbolicLink()||!stat.isDirectory())throw new Error("Backup path must be a real local directory, not a symlink");}
function assertNoSymlinkPath(root:string,path:string){if(!contained(root,path))throw new Error("Backup path escaped its approved directory");let current=resolve(root);for(const part of relative(current,resolve(path)).split(sep)){current=join(current,part);if(!existsSync(current))continue;if(lstatSync(current).isSymbolicLink())throw new Error("Backup manifests cannot follow symbolic links");}}
function sqliteFiles(root:string){const found:string[]=[];const visit=(directory:string)=>{for(const name of readdirSync(directory)){if(directory===root&&["backups","restore-preview"].includes(name))continue;const file=join(directory,name);let info;try{info=lstatSync(file);}catch{continue;}if(info.isSymbolicLink())continue;if(info.isDirectory())visit(file);else if(info.isFile()&&/\.(?:sqlite|sqlite3|db)$/iu.test(name))found.push(file);}};if(existsSync(root))visit(root);return found.sort();}
function integrity(file:string){const db=new DatabaseSync(file,{readOnly:true});try{const row=db.prepare("PRAGMA integrity_check").get() as {integrity_check?:string}|undefined;return row?.integrity_check==="ok";}finally{db.close();}}
function safeRelative(file:string,root:string){const name=relative(root,file).split(sep).join("/");if(!name||name.split("/").some(part=>part==="..")||isAbsolute(name))throw new Error("Backup database path escaped the application store");return name;}

export function createSqliteBackup(root=workspace){
  const appRoot=join(resolve(root),".studio");assertRealDirectory(resolve(root));mkdirSync(appRoot,{recursive:true});assertRealDirectory(appRoot);const sources=sqliteFiles(appRoot);if(!sources.length)throw new Error("No SQLite databases were found in the application store");
  const createdAt=new Date();const stamp=createdAt.toISOString().replace(/[-:]/gu,"").replace(/\.\d{3}Z$/u,"Z");const id=`backup-${stamp}-${randomUUID().slice(0,8)}`;backupId.parse(id);
  const backups=backupRoot(root);assertRealDirectory(backups);mkdirSync(backups,{recursive:true});const destination=join(backups,id);if(!contained(backups,destination))throw new Error("Backup destination escaped its dedicated directory");mkdirSync(destination,{recursive:true});assertNoSymlinkPath(backups,destination);const items:SqliteBackupManifest["items"]=[];
  try{
    for(const source of sources){const file=safeRelative(source,appRoot);const target=join(destination,...file.split("/"));if(!contained(destination,target))throw new Error("Backup output escaped its dedicated directory");mkdirSync(dirname(target),{recursive:true});
      const db=new DatabaseSync(source,{readOnly:true});try{const quoted=target.replace(/'/gu,"''");db.exec(`VACUUM INTO '${quoted}'`);}finally{db.close();}
      const bytes=statSync(target).size;if(!bytes||!integrity(target))throw new Error(`SQLite backup integrity check failed: ${file}`);items.push({file,bytes,sha256:sha256(readFileSync(target)),integrity:"ok"});
    }
    const manifest=manifestSchema.parse({kind:"dark-video-studio-sqlite-backup",schemaVersion:1,id,createdAt:createdAt.toISOString(),databaseCount:items.length,items});writeFileSync(join(destination,"manifest.json"),JSON.stringify(manifest,null,2)+"\n");return{manifest,directory:destination};
  }catch(error){rmSync(destination,{recursive:true,force:true});throw error;}
}

export function listSqliteBackups(root=workspace){const directory=backupRoot(root);if(!existsSync(directory))return[];return readdirSync(directory,{withFileTypes:true}).filter(entry=>entry.isDirectory()&&backupId.safeParse(entry.name).success).flatMap(entry=>{try{return[readSqliteBackup(entry.name,root).manifest];}catch{return[];}}).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}

export function readSqliteBackupRetention(root=workspace):SqliteBackupRetention{const file=join(resolve(root),".studio","backup-retention.json");return retentionSchema.parse(existsSync(file)?readJson(file):{});}
export function previewSqliteBackupPrune(keepNewest:number,root=workspace){const limit=retentionSchema.shape.keepNewest.parse(keepNewest);const backups=listSqliteBackups(root);const remove=backups.slice(limit);return{keepNewest:limit,totalValidBackups:backups.length,retained:backups.slice(0,limit).map(({id,createdAt,databaseCount})=>({id,createdAt,databaseCount})),candidates:remove.map(({id,createdAt,databaseCount,items})=>({id,createdAt,databaseCount,bytes:items.reduce((total,item)=>total+item.bytes,0)}))};}
export function pruneSqliteBackups(keepNewest:number,confirmed:boolean,root=workspace){if(!confirmed)throw new Error("Explicit confirmation is required before deleting old backups");const preview=previewSqliteBackupPrune(keepNewest,root);const backups=backupRoot(root);for(const item of preview.candidates){const directory=join(backups,item.id);assertNoSymlinkPath(backups,directory);if(!contained(backups,directory))throw new Error("Backup candidate escaped its approved directory");const verified=readSqliteBackup(item.id,root);if(!verified.valid)throw new Error(`Backup ${item.id} failed validation and was kept for manual inspection`);rmSync(directory,{recursive:true,force:false});}const policy=retentionSchema.parse({keepNewest:preview.keepNewest});const appRoot=join(resolve(root),".studio");assertRealDirectory(appRoot);mkdirSync(appRoot,{recursive:true});writeJson(join(appRoot,"backup-retention.json"),policy);return{...preview,removed:preview.candidates.map(({id})=>id),retainedAfter:listSqliteBackups(root).map(({id})=>id),policy};}

export function readSqliteBackup(id:string,root=workspace){backupId.parse(id);const appRoot=join(resolve(root),".studio"),backups=backupRoot(root),directory=join(backups,id);assertRealDirectory(resolve(root));assertRealDirectory(appRoot);assertRealDirectory(backups);assertNoSymlinkPath(backups,directory);if(!contained(backups,directory))throw new Error("Invalid backup path");const manifest=manifestSchema.parse(JSON.parse(readFileSync(join(directory,"manifest.json"),"utf8")) as unknown);if(manifest.id!==id)throw new Error("Backup manifest ID does not match its directory");
  const checks=manifest.items.map(item=>{const parts=item.file.split(/[\\/]/u);if(parts.some(part=>!part||part==="."||part==="..")||isAbsolute(item.file))throw new Error("Backup manifest contains an unsafe path");const file=join(directory,...parts);assertNoSymlinkPath(directory,file);if(!contained(directory,file)||!existsSync(file))return{file:item.file,valid:false,reason:"missing"};const valid=statSync(file).isFile()&&statSync(file).size===item.bytes&&sha256(readFileSync(file))===item.sha256&&integrity(file);return{file:item.file,valid,reason:valid?"ok":"hash-or-integrity-mismatch"};});
  const active=new Map(sqliteFiles(appRoot).map(file=>[safeRelative(file,appRoot),statSync(file).size]));
  const restorePlan={policy:"isolated-only; active databases are never replaced" as const,destination:`.studio/restore-preview/${id}-<unique-id>`,activeDatabasesModified:false,
    items:manifest.items.map(item=>({file:item.file,bytes:item.bytes,activeFileExists:active.has(item.file),activeFileBytes:active.get(item.file)??null,
      outcome:active.has(item.file)?"copy-to-isolated; active-path-conflict-preserved":"copy-to-isolated; no-active-path-conflict" as const})),
    conflicts:manifest.items.filter(item=>active.has(item.file)).map(item=>({file:item.file,activeBytes:active.get(item.file)!})),
    missingFromBackup:[...active.keys()].filter(file=>!manifest.items.some(item=>item.file===file))};
  return{manifest,directory,checks,valid:checks.length===manifest.databaseCount&&checks.every(item=>item.valid),restorePlan};
}

export function compareSqliteBackups(leftId:string,rightId:string,root=workspace){
  if(leftId===rightId)throw new Error("Choose two different backups to compare");
  const left=readSqliteBackup(leftId,root),right=readSqliteBackup(rightId,root);
  if(!left.valid||!right.valid)throw new Error("Both backups must pass hash and SQLite integrity validation before comparison");
  const leftItems=new Map(left.manifest.items.map(item=>[item.file,item]));const rightItems=new Map(right.manifest.items.map(item=>[item.file,item]));
  const files=[...new Set([...leftItems.keys(),...rightItems.keys()])].sort().map(file=>{const a=leftItems.get(file),b=rightItems.get(file);const status=!a?"added-in-right":!b?"removed-from-right":a.sha256===b.sha256?"unchanged":"changed";return{file,status,leftBytes:a?.bytes??null,rightBytes:b?.bytes??null,leftSha256:a?.sha256??null,rightSha256:b?.sha256??null};});
  return{left:{id:leftId,createdAt:left.manifest.createdAt},right:{id:rightId,createdAt:right.manifest.createdAt},valid:true,files,summary:{unchanged:files.filter(item=>item.status==="unchanged").length,changed:files.filter(item=>item.status==="changed").length,added:files.filter(item=>item.status==="added-in-right").length,removed:files.filter(item=>item.status==="removed-from-right").length},restorePolicy:"isolated-only; active databases are never replaced" as const};
}

export function restoreSqliteBackupIsolated(id:string,root=workspace){const backup=readSqliteBackup(id,root);if(!backup.valid)throw new Error("Backup failed hash or SQLite integrity validation");const appRoot=join(resolve(root),".studio"),restoreRoot=join(appRoot,"restore-preview");assertRealDirectory(appRoot);assertRealDirectory(restoreRoot);const targetRoot=join(restoreRoot,`${id}-${randomUUID().slice(0,8)}`);if(!contained(restoreRoot,targetRoot)||existsSync(targetRoot))throw new Error("Isolated restore destination is invalid or already exists");mkdirSync(targetRoot,{recursive:true});
  try{for(const item of backup.manifest.items){const source=join(backup.directory,...item.file.split("/"));const target=join(targetRoot,...item.file.split("/"));if(!contained(targetRoot,target))throw new Error("Restore path escaped the isolated destination");mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);if(sha256(readFileSync(target))!==item.sha256||!integrity(target))throw new Error(`Restored SQLite database failed validation: ${item.file}`);}return{backupId:id,directory:targetRoot,databases:backup.manifest.items.map(item=>item.file),isolated:true,activeDatabasesModified:false};}
  catch(error){rmSync(targetRoot,{recursive:true,force:true});throw error;}
}
