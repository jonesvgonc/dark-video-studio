import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileMatches, fingerprint, hashFile } from "./io.ts";

export type Charge = { currency: string; micros: number; estimatedMicros?: number; actualKnown?: boolean };
export type FileRecord = { file: string; sha256: string };
type BuiltAsset<T> = { value: T; provider: string; charge: Charge };
type StoredStage = { json: string; files: string };

export class Store {
  private readonly db: DatabaseSync;
  private readonly lock: DatabaseSync;
  private readonly revision: string;

  constructor(directory: string, revision: string) {
    this.revision = revision;
    mkdirSync(directory, { recursive: true });
    this.lock = new DatabaseSync(join(directory, "lock.sqlite"));
    try {
      this.lock.exec("PRAGMA busy_timeout=3000; BEGIN IMMEDIATE");
    } catch {
      this.lock.close();
      throw new Error("The project is already in use. Retry after the active command finishes.");
    }
    try {
      this.db = new DatabaseSync(join(directory, "studio.sqlite"));
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS stages (
          name TEXT NOT NULL, key TEXT NOT NULL, state TEXT NOT NULL,
          json TEXT, files TEXT, error TEXT, updated TEXT NOT NULL,
          PRIMARY KEY (name, key)
        );
        CREATE TABLE IF NOT EXISTS assets (
          key TEXT PRIMARY KEY, json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS charges (
          id INTEGER PRIMARY KEY, provider TEXT NOT NULL, key TEXT NOT NULL,
          currency TEXT NOT NULL, micros INTEGER NOT NULL CHECK(micros >= 0),
          created TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS approvals (
          action TEXT NOT NULL, format TEXT NOT NULL, fingerprint TEXT NOT NULL,
          reviewer TEXT NOT NULL, created TEXT NOT NULL,
          PRIMARY KEY (action, format, fingerprint)
        );
      `);
      const chargeColumns = this.db.prepare("PRAGMA table_info(charges)").all().map(({ name }) => name);
      if (!chargeColumns.includes("estimated_micros")) this.db.exec("ALTER TABLE charges ADD COLUMN estimated_micros INTEGER");
      if (!chargeColumns.includes("actual_known")) this.db.exec("ALTER TABLE charges ADD COLUMN actual_known INTEGER NOT NULL DEFAULT 1");
    } catch (error) {
      this.lock.close();
      throw error;
    }
  }

  close() {
    try {
      this.db.close();
    } finally {
      this.lock.close();
    }
  }

  stage<T>(name: string, input: unknown, build: () => T, files: (value: T) => string[] = () => []) {
    const key = fingerprint([this.revision, input]);
    const saved = this.db.prepare(
      "SELECT json, files FROM stages WHERE name=? AND key=? AND state='complete'",
    ).get(name, key) as StoredStage | undefined;
    if (saved && (JSON.parse(saved.files) as FileRecord[]).every((entry) => fileMatches(entry.file, entry.sha256))) {
      console.log("[cached] " + name);
      return JSON.parse(saved.json) as T;
    }
    const update = this.db.prepare(`
      INSERT INTO stages (name,key,state,json,files,error,updated)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT (name,key) DO UPDATE SET
        state=excluded.state, json=excluded.json, files=excluded.files,
        error=excluded.error, updated=excluded.updated
    `);
    update.run(name, key, "running", null, null, null, new Date().toISOString());
    try {
      const value = build();
      const records = files(value).map((file) => ({ file, sha256: hashFile(file) }));
      update.run(name, key, "complete", JSON.stringify(value), JSON.stringify(records), null, new Date().toISOString());
      console.log("[done]   " + name);
      return value;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      update.run(name, key, "failed", null, null, message, new Date().toISOString());
      throw new Error(name + ": " + message, { cause: error });
    }
  }

  private readAsset<T extends FileRecord>(key: string) {
    const row = this.db.prepare("SELECT json FROM assets WHERE key=?").get(key);
    if (row) {
      const value = JSON.parse(String(row.json)) as T;
      if (fileMatches(value.file, value.sha256)) return value;
    }
  }

  cachedAsset<T extends FileRecord>(key: string, build: () => BuiltAsset<T>) {
    return this.readAsset<T>(key) ?? this.saveAsset(key, build());
  }

  async cachedAssetAsync<T extends FileRecord>(key: string, build: () => Promise<BuiltAsset<T>>) {
    return this.readAsset<T>(key) ?? this.saveAsset(key, await build());
  }

  async cachedAssetAsyncDetailed<T extends FileRecord>(key: string, build: () => Promise<BuiltAsset<T>>) {
    const cached = this.readAsset<T>(key);
    if (cached) return {value: cached, reused: true};
    return {value: this.saveAsset(key, await build()), reused: false};
  }

  private saveAsset<T extends FileRecord>(key: string, { value, provider, charge }: BuiltAsset<T>) {
    if (!/^[A-Z]{3}$/.test(charge.currency) || !Number.isSafeInteger(charge.micros) || charge.micros < 0) {
      throw new Error("Invalid provider cost receipt for " + provider);
    }
    this.db.exec("BEGIN");
    try {
      this.recordUsage(provider, key, charge);
      this.db.prepare("INSERT OR REPLACE INTO assets (key,json) VALUES (?,?)").run(key, JSON.stringify(value));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return value;
  }

  recordUsage(provider: string, key: string, charge: Charge) {
    if (!/^[A-Z]{3}$/.test(charge.currency) || !Number.isSafeInteger(charge.micros) || charge.micros < 0 ||
      (charge.estimatedMicros !== undefined && (!Number.isSafeInteger(charge.estimatedMicros) || charge.estimatedMicros < 0))) {
      throw new Error("Invalid provider cost receipt for " + provider);
    }
    this.db.prepare(`INSERT INTO charges (provider,key,currency,micros,created,estimated_micros,actual_known)
      VALUES (?,?,?,?,?,?,?)`).run(
        provider, key, charge.currency, charge.micros, new Date().toISOString(), charge.estimatedMicros ?? null,
        charge.actualKnown === false ? 0 : 1,
      );
  }

  approve(action: "render" | "publish" | "stock", format: string, digest: string, reviewer: string) {
    this.db.prepare(
      "INSERT OR REPLACE INTO approvals (action,format,fingerprint,reviewer,created) VALUES (?,?,?,?,?)",
    ).run(action, format, digest, reviewer, new Date().toISOString());
  }

  requireApproval(action: "render" | "publish" | "stock", format: string, digest: string) {
    const approval = this.db.prepare(
      "SELECT reviewer, created FROM approvals WHERE action=? AND format=? AND fingerprint=?",
    ).get(action, format, digest);
    if (!approval) throw new Error("Human approval required for " + action + " (" + format + "). Review fingerprint: " + digest);
    return approval;
  }

  status() {
    return {
      stages: this.db.prepare("SELECT name, state, error, MAX(updated) AS updated FROM stages GROUP BY name ORDER BY updated").all(),
      costs: this.db.prepare(
        `SELECT provider, currency, COUNT(*) AS operations,
          SUM(CASE WHEN actual_known=1 THEN micros ELSE 0 END) AS totalMicros,
          SUM(estimated_micros) AS estimatedMicros, COUNT(*)-SUM(actual_known) AS unknownCostOperations
          FROM charges GROUP BY provider,currency`,
      ).all(),
      approvals: this.db.prepare("SELECT * FROM approvals ORDER BY created").all(),
    };
  }
}
