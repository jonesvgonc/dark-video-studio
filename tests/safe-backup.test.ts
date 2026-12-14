import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createSqliteBackup, listSqliteBackups, readSqliteBackup, restoreSqliteBackupIsolated, previewSqliteBackupPrune, pruneSqliteBackups, readSqliteBackupRetention, compareSqliteBackups } from "../src/production/phase2/safe-backup.ts";

test("SQLite backup uses a consistent snapshot and restore stays isolated from the source database",()=>{
  const root=join(tmpdir(),`dvs-backup-${process.pid}-${Date.now()}`);const app=join(root,".studio");mkdirSync(app,{recursive:true});const source=join(app,"production-profiles.sqlite");
  const db=new DatabaseSync(source);db.exec("CREATE TABLE records (value TEXT NOT NULL); INSERT INTO records VALUES ('preserved');");db.close();const originalHash=createHash("sha256").update(readFileSync(source)).digest("hex");
  try{
    const created=createSqliteBackup(root);assert.equal(created.manifest.databaseCount,1);assert.equal(created.manifest.items[0]?.integrity,"ok");assert.equal(listSqliteBackups(root).length,1);
    const later=join(app,"later-added.sqlite");const laterDb=new DatabaseSync(later);laterDb.exec("CREATE TABLE extra (value TEXT NOT NULL)");laterDb.close();
    const inspected=readSqliteBackup(created.manifest.id,root);assert.equal(inspected.valid,true);assert.equal(inspected.restorePlan.activeDatabasesModified,false);
    assert.deepEqual(inspected.restorePlan.conflicts.map(item=>item.file),["production-profiles.sqlite"]);assert.deepEqual(inspected.restorePlan.missingFromBackup,["later-added.sqlite"]);
    assert.equal(inspected.restorePlan.items[0]?.outcome,"copy-to-isolated; active-path-conflict-preserved");assert.match(inspected.restorePlan.destination,/^\.studio\/restore-preview\/backup-/u);
    const restored=restoreSqliteBackupIsolated(created.manifest.id,root);assert.equal(restored.isolated,true);assert.equal(restored.activeDatabasesModified,false);
    const restoredDb=new DatabaseSync(join(restored.directory,"production-profiles.sqlite"),{readOnly:true});try{assert.equal((restoredDb.prepare("SELECT value FROM records").get() as {value:string}).value,"preserved");}finally{restoredDb.close();}
    assert.equal(createHash("sha256").update(readFileSync(source)).digest("hex"),originalHash);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test("backup retention previews candidates and deletes only after explicit confirmation",()=>{
  const root=join(tmpdir(),`dvs-backup-retention-${process.pid}-${Date.now()}`);const app=join(root,".studio");mkdirSync(app,{recursive:true});const source=join(app,"settings.sqlite");const db=new DatabaseSync(source);db.exec("CREATE TABLE records (value TEXT NOT NULL); INSERT INTO records VALUES ('keep');");db.close();
  try{
    const created=[createSqliteBackup(root),createSqliteBackup(root),createSqliteBackup(root)];assert.equal(listSqliteBackups(root).length,3);
    const preview=previewSqliteBackupPrune(1,root);assert.equal(preview.candidates.length,2);assert.equal(preview.retained.length,1);assert.equal(listSqliteBackups(root).length,3,"preview is read-only");
    assert.throws(()=>pruneSqliteBackups(1,false,root),/Explicit confirmation/u);const result=pruneSqliteBackups(1,true,root);assert.equal(result.removed.length,2);assert.equal(listSqliteBackups(root).length,1);assert.deepEqual(readSqliteBackupRetention(root),{keepNewest:1});assert.ok(created.some(item=>listSqliteBackups(root).some(row=>row.id===item.manifest.id)));
  }finally{rmSync(root,{recursive:true,force:true});}
});

test("backup comparison validates both snapshots and reports changed files without touching active databases",()=>{
  const root=join(tmpdir(),`dvs-backup-compare-${process.pid}-${Date.now()}`);const app=join(root,".studio");mkdirSync(app,{recursive:true});const source=join(app,"settings.sqlite");const db=new DatabaseSync(source);db.exec("CREATE TABLE records (value TEXT NOT NULL); INSERT INTO records VALUES ('first');");db.close();
  try{const left=createSqliteBackup(root);const update=new DatabaseSync(source);update.exec("INSERT INTO records VALUES ('second')");update.close();const right=createSqliteBackup(root);const before=createHash("sha256").update(readFileSync(source)).digest("hex");const comparison=compareSqliteBackups(left.manifest.id,right.manifest.id,root);
    assert.equal(comparison.valid,true);assert.equal(comparison.summary.changed,1);assert.equal(comparison.files[0]?.status,"changed");assert.equal(comparison.restorePolicy,"isolated-only; active databases are never replaced");assert.equal(createHash("sha256").update(readFileSync(source)).digest("hex"),before);assert.throws(()=>compareSqliteBackups(left.manifest.id,left.manifest.id,root),/different backups/u);
  }finally{rmSync(root,{recursive:true,force:true});}
});
