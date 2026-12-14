import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { workspace } from "../io.ts";

export const configurationRegistryKinds = ["script","video","subtitle","style","quality","bible","voice","audio-processing","youtube-description","thumbnail-template"] as const;
export const configurationRegistryKindSchema = z.enum(configurationRegistryKinds);
export type ConfigurationRegistryKind = typeof configurationRegistryKinds[number];
const registryIdSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64);

/** Stores reversible visibility state separately from immutable registry versions. */
export class ConfigurationRegistryStateStore {
  private readonly file:string;
  constructor(file=join(workspace,".studio","configuration-registry-state.sqlite")){
    this.file=file;
    this.withDatabase(()=>undefined);
  }
  private withDatabase<T>(action:(db:DatabaseSync)=>T):T{
    mkdirSync(dirname(this.file),{recursive:true});
    const db=new DatabaseSync(this.file);
    try{db.exec("PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS configuration_registry_state(kind TEXT NOT NULL,id TEXT NOT NULL,archived INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL,PRIMARY KEY(kind,id))");return action(db);}
    finally{db.close();}
  }
  isArchived(kind:ConfigurationRegistryKind,id:string){
    registryIdSchema.parse(id);
    return this.withDatabase(db=>{const row=db.prepare("SELECT archived FROM configuration_registry_state WHERE kind=? AND id=?").get(kind,id) as {archived:number}|undefined;return Boolean(row?.archived);});
  }
  filter<T extends {id:string}>(kind:ConfigurationRegistryKind,records:T[],archivedOnly=false){
    return this.withDatabase(db=>{const state=db.prepare("SELECT id,archived FROM configuration_registry_state WHERE kind=?").all(kind) as {id:string;archived:number}[];const archived=new Set(state.filter(row=>row.archived===1).map(row=>row.id));return records.filter(row=>archived.has(row.id)===archivedOnly);});
  }
  setArchived(kind:ConfigurationRegistryKind,id:string,archived:boolean){
    registryIdSchema.parse(id);
    return this.withDatabase(db=>{db.prepare("INSERT INTO configuration_registry_state(kind,id,archived,updated_at) VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET archived=excluded.archived,updated_at=excluded.updated_at").run(kind,id,archived?1:0,new Date().toISOString());return {kind,id,archived};});
  }
}
