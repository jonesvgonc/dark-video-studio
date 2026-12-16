import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { workspace } from "../io.ts";

const staleLeaseMs = 12 * 60 * 60 * 1000;

/** Cross-process, persistent exclusive lease for providers that share the local GPU. */
export class GpuInferenceCoordinator {
  private readonly file: string;
  constructor(file = process.env.DVS_GPU_INFERENCE_LOCK?.trim() || join(workspace, ".studio", "gpu-inference.sqlite")) {
    this.file = file;
    mkdirSync(dirname(file), {recursive:true});
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS gpu_inference_lock(id INTEGER PRIMARY KEY CHECK(id=1),token TEXT,owner TEXT,pid INTEGER,acquired_at TEXT); INSERT OR IGNORE INTO gpu_inference_lock(id,token,owner,pid,acquired_at) VALUES(1,NULL,NULL,NULL,NULL)");
    } finally { db.close(); }
  }

  private acquire(token: string, owner: string) {
    const db = new DatabaseSync(this.file);
    try {
      db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
      const current = db.prepare("SELECT token,pid,acquired_at FROM gpu_inference_lock WHERE id=1").get() as {token:string|null;pid:number|null;acquired_at:string|null};
      if (current.token) {
        const tooOld = current.acquired_at ? Date.now() - Date.parse(current.acquired_at) > staleLeaseMs : true;
        let alive = true;
        if (current.pid) { try { process.kill(current.pid, 0); } catch { alive = false; } }
        if (!alive || tooOld) db.prepare("UPDATE gpu_inference_lock SET token=NULL,owner=NULL,pid=NULL,acquired_at=NULL WHERE id=1 AND token=?").run(current.token);
      }
      const result = db.prepare("UPDATE gpu_inference_lock SET token=?,owner=?,pid=?,acquired_at=? WHERE id=1 AND token IS NULL")
        .run(token, owner, process.pid, new Date().toISOString());
      db.exec("COMMIT");
      return result.changes === 1;
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* transaction already ended */ }
      throw error;
    } finally { db.close(); }
  }

  async run<T>(owner: string, action: () => Promise<T>, options: {signal?:AbortSignal; onWaiting?:()=>void} = {}): Promise<T> {
    const token = randomUUID();
    let notified = false;
    while (!this.acquire(token, owner.slice(0, 80))) {
      options.signal?.throwIfAborted();
      if (!notified) { options.onWaiting?.(); notified = true; }
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => options.signal?.removeEventListener("abort", abort);
        const done = () => { cleanup(); resolve(); };
        const abort = () => { clearTimeout(timer); cleanup(); reject(new DOMException("GPU inference wait cancelled", "AbortError")); };
        const timer = setTimeout(done, 200);
        options.signal?.addEventListener("abort", abort, {once:true});
        if (options.signal?.aborted) abort();
      });
    }
    try {
      options.signal?.throwIfAborted();
      return await action();
    } finally {
      const db = new DatabaseSync(this.file);
      try { db.exec("PRAGMA busy_timeout=5000"); db.prepare("UPDATE gpu_inference_lock SET token=NULL,owner=NULL,pid=NULL,acquired_at=NULL WHERE id=1 AND token=?").run(token); }
      finally { db.close(); }
    }
  }
}

let shared: GpuInferenceCoordinator | undefined;
export function runExclusiveGpuInference<T>(owner:string, action:()=>Promise<T>, options:{signal?:AbortSignal;onWaiting?:()=>void}={}) {
  shared ??= new GpuInferenceCoordinator();
  return shared.run(owner,action,options);
}
