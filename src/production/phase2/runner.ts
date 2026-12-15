import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileMatches, fingerprint, hashFile } from "../io.ts";
import { GoogleQuotaWaitError } from "../google-quota.ts";
import { LlmAuthorizationError, LlmConfigurationError, LlmProviderWaitError, LlmQuotaWaitError } from "./cloud-llm.ts";
import { ComfyProviderWaitError } from "./comfyui.ts";

export type State = "Pending" | "Running" | "Completed" | "Failed" | "Skipped" | "AwaitingApproval" |
  "WaitingForConfiguration" | "WaitingForAuthorization" | "WaitingForQuota" | "WaitingForProvider" | "Paused" | "Cancelled";
export type WaitState = Extract<State, "WaitingForConfiguration" | "WaitingForAuthorization" | "WaitingForQuota" | "WaitingForProvider">;
export type ExecutionResult<K extends string, A> =
  | { id: string; state: "Completed"; artifact: A }
  | { id: string; state: WaitState; stage: K; message: string; details?: unknown }
  | { id: string; state: "Failed" | "AwaitingApproval" | "Paused" | "Cancelled"; stage?: K; message: string; details?: unknown };
export type Artifact = { value: unknown; files?: string[] };
export type Controls = { signal: AbortSignal; runId?:string; report: (message: string, details?: unknown) => void };
type Results<M> = <K extends keyof M & string>(name: K) => M[K];
export type Registry<C, M extends Record<keyof M, Artifact>> = {
  [K in keyof M]: {
    deps?: (keyof M & string)[] | ((context: C) => (keyof M & string)[]);
    version: number;
    inputs?: (context: C) => unknown;
    validateCheckpoint?: (context: C, artifact: Artifact) => boolean;
    run: (context: C, result: Results<M>, controls: Controls) => M[K] | Promise<M[K]>;
    attempts?: number;
    volatile?: boolean;
  };
};

export class AwaitingApproval extends Error {
  readonly details: unknown;
  constructor(message: string, details?: unknown) {
    super(message);
    this.details = details;
  }
}

export class Retryable extends Error {}

export function classifyProductionWait(error: unknown): WaitState | undefined {
  if (!error || typeof error !== "object") return undefined;
  if (error instanceof GoogleQuotaWaitError) {
    if (error.kind === "free-tier-unconfirmed" || error.kind === "model-not-approved") return "WaitingForAuthorization";
    if (error.kind === "unknown-quota") return "WaitingForConfiguration";
    return "WaitingForQuota";
  }
  if(error instanceof LlmQuotaWaitError)return "WaitingForQuota";
  if(error instanceof LlmConfigurationError)return "WaitingForConfiguration";
  if(error instanceof LlmAuthorizationError)return "WaitingForAuthorization";
  if(error instanceof LlmProviderWaitError)return "WaitingForProvider";
  if(error instanceof ComfyProviderWaitError)return "WaitingForProvider";
  const candidate = error as { name?: string; kind?: string };
  if (candidate.name === "GoogleAiError") {
    if (candidate.kind === "authentication") return "WaitingForConfiguration";
    if (candidate.kind === "permission") return "WaitingForAuthorization";
    if (candidate.kind === "unavailable") return "WaitingForProvider";
  }
  return undefined;
}

const now = () => new Date().toISOString();

export class Journal {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA busy_timeout=4000;
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY, target TEXT NOT NULL, format TEXT NOT NULL, state TEXT NOT NULL,
        started TEXT NOT NULL, ended TEXT, cancelled INTEGER NOT NULL DEFAULT 0, paused INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS executions (
        run TEXT, stage TEXT, state TEXT, attempt INTEGER DEFAULT 0, fingerprint TEXT,
        message TEXT, updated TEXT, PRIMARY KEY(run,stage)
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, run TEXT, stage TEXT, time TEXT, event TEXT, message TEXT, details TEXT
      );
      CREATE TABLE IF NOT EXISTS checkpoints (
        stage TEXT, fingerprint TEXT, result TEXT, files TEXT, PRIMARY KEY(stage,fingerprint)
      );
      CREATE TABLE IF NOT EXISTS render_progress (
        run TEXT NOT NULL, stage TEXT NOT NULL, updated TEXT NOT NULL, details TEXT NOT NULL, PRIMARY KEY(run,stage)
      );
    `);
    const runColumns = this.db.prepare("PRAGMA table_info(runs)").all().map((row) => String((row as {name: string}).name));
    if (!runColumns.includes("paused")) this.db.exec("ALTER TABLE runs ADD COLUMN paused INTEGER NOT NULL DEFAULT 0");
  }

  close() { this.db.close(); }

  start(target: string, format: string, stages: string[]) {
    const id = randomUUID();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      // The project lock proves that earlier Running rows were interrupted.
      this.db.exec(`
        UPDATE executions SET state=CASE WHEN (SELECT cancelled FROM runs WHERE id=executions.run)
          THEN 'Cancelled' ELSE 'Failed' END, message='Interrupted execution' WHERE state='Running';
        UPDATE runs SET state=CASE WHEN cancelled THEN 'Cancelled' ELSE 'Failed' END,
          ended=datetime('now') WHERE state='Running';
      `);
      this.db.prepare("INSERT INTO runs (id,target,format,state,started,paused) VALUES (?,?,?,?,?,0)")
        .run(id, target, format, "Running", now());
      const add = this.db.prepare("INSERT INTO executions (run,stage,state,updated) VALUES (?,?,?,?)");
      for (const stage of stages) add.run(id, stage, "Pending", now());
      this.db.exec("COMMIT");
      return id;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  finish(id: string, state: State) {
    this.db.prepare("UPDATE runs SET state=?,ended=? WHERE id=?").run(state, now(), id);
  }

  update(id: string, stage: string, state: State, attempt: number, key: string, message: string, details?: unknown) {
    this.db.prepare(`UPDATE executions SET state=?,attempt=?,fingerprint=?,message=?,updated=?
      WHERE run=? AND stage=?`).run(state, attempt, key, message, now(), id, stage);
    this.event(id, stage, state, message, details);
  }

  event(id: string, stage: string | null, event: string, message: string, details?: unknown) {
    this.db.prepare("INSERT INTO events (run,stage,time,event,message,details) VALUES (?,?,?,?,?,?)")
      .run(id, stage, now(), event, message, details === undefined ? null : JSON.stringify(details));
  }

  cancel(id?: string) {
    const run = id ?? this.db.prepare("SELECT id FROM runs WHERE state='Running' ORDER BY rowid DESC LIMIT 1").get()?.id;
    if (typeof run !== "string") return false;
    const changed = this.db.prepare("UPDATE runs SET cancelled=1 WHERE id=? AND state='Running'").run(run);
    if (changed.changes) this.event(run, null, "CancellationRequested", "Cancellation requested");
    return Boolean(changed.changes);
  }

  pause(id?: string) {
    const run = id ?? this.db.prepare("SELECT id FROM runs WHERE state='Running' ORDER BY rowid DESC LIMIT 1").get()?.id;
    if (typeof run !== "string") return false;
    const changed = this.db.prepare("UPDATE runs SET paused=1 WHERE id=? AND state='Running'").run(run);
    if (changed.changes) this.event(run, null, "PauseRequested", "Pause requested");
    return Boolean(changed.changes);
  }

  resume(id: string) {
    return Boolean(this.db.prepare("UPDATE runs SET paused=0 WHERE id=? AND paused=1 AND state='Paused'").run(id).changes);
  }

  resumeWaitingQuota(id: string, target: string, format: string) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const run = this.db.prepare("SELECT target,format,state FROM runs WHERE id=?").get(id) as
        {target:string;format:string;state:string}|undefined;
      if (!run || run.state !== "WaitingForQuota" || run.target !== target || run.format !== format) {
        this.db.exec("ROLLBACK");
        return false;
      }
      this.db.prepare("UPDATE runs SET state='Running',ended=NULL,paused=0,cancelled=0 WHERE id=?").run(id);
      this.db.prepare("UPDATE executions SET state='Pending',message='Resuming after quota became available',updated=? WHERE run=? AND state='WaitingForQuota'")
        .run(now(), id);
      this.event(id, null, "Resumed", "Resuming the existing run after its quota wait", {target,format});
      this.db.exec("COMMIT");
      return true;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  cancelled(id: string) {
    return Boolean(this.db.prepare("SELECT cancelled FROM runs WHERE id=?").get(id)?.cancelled);
  }

  paused(id: string) {
    return Boolean(this.db.prepare("SELECT paused FROM runs WHERE id=?").get(id)?.paused);
  }

  snapshot(id?: string) {
    const runs = id
      ? this.db.prepare("SELECT * FROM runs WHERE id=?").all(id)
      : this.db.prepare("SELECT * FROM runs ORDER BY rowid DESC LIMIT 30").all();
    const run = id ?? runs[0]?.id;
    return {
      runs,
      stages: run ? this.db.prepare("SELECT * FROM executions WHERE run=? ORDER BY rowid").all(run) : [],
      events: run ? this.db.prepare("SELECT * FROM events WHERE run=? ORDER BY id").all(run) : [],
      renderProgress:run?this.db.prepare("SELECT stage,updated,details FROM render_progress WHERE run=? ORDER BY updated DESC").all(run):[],
    };
  }

  saveRenderProgress(id:string,stage:string,details:unknown,persistEvent:boolean,message="Rendering frames"){
    const updated=now();const serialized=JSON.stringify(details);
    this.db.prepare("INSERT INTO render_progress(run,stage,updated,details) VALUES(?,?,?,?) ON CONFLICT(run,stage) DO UPDATE SET updated=excluded.updated,details=excluded.details")
      .run(id,stage,updated,serialized);
    if(persistEvent)this.event(id,stage,"RenderProgress",message,{renderTelemetry:details});
  }

  waitingQuotaRuns() {
    // Older manual retries may have left historical wait rows behind. Only the
    // newest run owns the project's current production cursor.
    return this.db.prepare(`SELECT * FROM runs WHERE state='WaitingForQuota'
      AND rowid=(SELECT rowid FROM runs ORDER BY rowid DESC LIMIT 1)`).all();
  }

  checkpoint(stage: string, key: string) {
    const row = this.db.prepare("SELECT result,files FROM checkpoints WHERE stage=? AND fingerprint=?").get(stage, key);
    if (!row) return;
    const files = JSON.parse(String(row.files)) as { path: string; hash: string }[];
    if (files.every(({ path, hash }) => fileMatches(path, hash))) {
      return JSON.parse(String(row.result)) as Artifact & { resultKey: string };
    }
  }

  save(stage: string, key: string, artifact: Artifact & { resultKey: string }) {
    const files = (artifact.files ?? []).map((path) => ({ path, hash: hashFile(path) }));
    this.db.prepare("INSERT OR REPLACE INTO checkpoints VALUES (?,?,?,?)")
      .run(stage, key, JSON.stringify(artifact), JSON.stringify(files));
  }
}

function dependencies<C, M extends Record<keyof M, Artifact>, K extends keyof M & string>(
  registry: Registry<C, M>, context: C, stage: K,
) {
  const deps = registry[stage].deps;
  return typeof deps === "function" ? deps(context) : deps ?? [];
}

function dependencyOrder<C, M extends Record<keyof M, Artifact>, K extends keyof M & string>(
  registry: Registry<C, M>, context: C, target: K,
) {
  const complete = new Set<K>();
  const visiting = new Set<K>();
  const order: K[] = [];
  function visit(stage: K) {
    if (!Object.hasOwn(registry, stage)) throw new Error("Unknown stage " + stage);
    if (visiting.has(stage)) throw new Error("Circular stage dependency at " + stage);
    if (complete.has(stage)) return;
    visiting.add(stage);
    dependencies(registry, context, stage).forEach((dependency) => visit(dependency as K));
    visiting.delete(stage);
    complete.add(stage);
    order.push(stage);
  }
  visit(target);
  return order;
}

export async function execute<C, M extends Record<keyof M, Artifact>, K extends keyof M & string>(
  journal: Journal, registry: Registry<C, M>, context: C, target: K,
  options: { format: string; retry?: boolean; signal?: AbortSignal; progress?: (event: unknown) => void; resumeRunId?: string },
): Promise<ExecutionResult<K, M[K]>> {
  type Name = keyof M & string;
  const order = dependencyOrder(registry, context, target);
  const id = options.resumeRunId
    ? (journal.resumeWaitingQuota(options.resumeRunId, target, options.format) ? options.resumeRunId
      : (() => { throw new Error(`Run ${options.resumeRunId} is not eligible for quota resumption`); })())
    : journal.start(target, options.format, Object.keys(registry));
  const processed = new Map<Name, { artifact: Artifact; key: string }>();
  const quotaWaiting: { stage: Name; error: GoogleQuotaWaitError | LlmQuotaWaitError }[] = [];
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  const refresh = () => {
    if (!controller.signal.aborted && (journal.cancelled(id) || journal.paused(id)))
      controller.abort(new Error(journal.paused(id) ? "Pipeline paused" : "Pipeline cancelled"));
  };
  const timer = setInterval(refresh, 200);
  const get: Results<M> = (name) => {
    const found = processed.get(name);
    if (!found) throw new Error("Dependency is unavailable: " + name);
    return found.artifact as M[typeof name];
  };
  let current: Name | undefined;
  let key = "";
  let attempt = 0;
  function update(state: State, message: string, details?: unknown) {
    if (!current) return;
    journal.update(id, current, state, attempt, key, message, details);
    options.progress?.({ runId: id, stage: current, state, attempt, message, details });
  }
  try {
    for (const stage of order) {
      current = stage;
      key = "";
      attempt = 0;
      refresh();
      signal.throwIfAborted();
      const definition = registry[stage];
      const deps = dependencies(registry, context, stage);
      const waitingDependency = deps.find((dep) => !processed.has(dep));
      if (waitingDependency) {
        update("Pending", "Waiting for dependency " + waitingDependency + " to resume");
        continue;
      }
      const dependencyKeys = deps.map((dep) => processed.get(dep)!.key);
      key = fingerprint([definition.version, dependencyKeys, definition.inputs?.(context)]);
      const saved = definition.volatile || (options.retry && stage === target) ? undefined : journal.checkpoint(stage, key);
      if (saved && (!definition.validateCheckpoint || definition.validateCheckpoint(context,saved))) {
        processed.set(stage, { artifact: saved, key: saved.resultKey });
        update("Skipped", "Verified checkpoint reused");
        continue;
      }
      if(saved)journal.event(id,stage,"Invalidated","Saved checkpoint failed current stage validation.");
      const attempts = definition.attempts ?? 1;
      let waitingForQuota = false;
      for (attempt = 1; attempt <= attempts; attempt++) {
        update("Running", "Executing stage");
        let lastRenderTelemetry:Record<string,unknown>|undefined;
        try {
          let lastRenderPersistAt:number|undefined;
          let lastRenderStage:string|undefined;
          let encodingActive=false;
          const report = (message: string, details?: unknown) => {
            const renderDetails=details&&typeof details==="object"?(details as {renderTelemetry?:{updatedAt?:string;stage?:string;encodedFrames?:number;totalFrames?:number}}).renderTelemetry:undefined;
            if(renderDetails){
              lastRenderTelemetry=renderDetails as Record<string,unknown>;
              const updatedAt=Date.parse(renderDetails.updatedAt??"");const nowMs=Number.isFinite(updatedAt)?updatedAt:Date.now();
              const interval=Math.max(250,Number(process.env.DVS_RENDER_LOG_INTERVAL_MS??5000));
              const encodingStarted=!encodingActive&&(renderDetails.encodedFrames??0)>0;
              if(encodingStarted){encodingActive=true;journal.event(id,stage,"EncodingStarted","Video encoding started",{renderTelemetry:renderDetails});}
              const persist=lastRenderPersistAt===undefined||nowMs-lastRenderPersistAt>=interval||renderDetails.stage!==lastRenderStage||encodingStarted;
              if(persist){lastRenderPersistAt=nowMs;lastRenderStage=renderDetails.stage;journal.saveRenderProgress(id,stage,renderDetails,true,message);}
            }else journal.event(id, stage, "Progress", message, details);
            options.progress?.({ runId: id, stage, state: "Running", message, details });
            refresh();
            signal.throwIfAborted();
          };
          const artifact = await definition.run(context, get, { signal, runId:id, report });
          refresh();
          signal.throwIfAborted();
          const resultKey = fingerprint([key, artifact.value, artifact.files?.map(hashFile)]);
          if (!definition.volatile) journal.save(stage, key, { ...artifact, resultKey });
          processed.set(stage, { artifact, key: resultKey });
          update("Completed", "Stage completed");
          break;
        } catch (error) {
          if(lastRenderTelemetry&&lastRenderTelemetry.stage!=="completed"){
            const terminal={...lastRenderTelemetry,stage:signal.aborted?"cancelled":"failed",updatedAt:now()};
            const message=signal.aborted?"Rendering cancelled":"Rendering failed";
            journal.saveRenderProgress(id,stage,terminal,true,message);
            options.progress?.({runId:id,stage,state:"Running",message,details:{renderTelemetry:terminal}});
          }
          if (error instanceof GoogleQuotaWaitError || error instanceof LlmQuotaWaitError) {
            const state = classifyProductionWait(error) ?? "WaitingForQuota";
            const details=error instanceof LlmQuotaWaitError
              ?{provider:error.provider,model:error.model,scope:error.scope,kind:error.kind,nextAvailableAt:error.nextAvailableAt}
              :{model:error.model,kind:error.kind,nextAvailableAt:error.nextAvailableAt};
            update(state, error.message, details);
            quotaWaiting.push({ stage, error });
            waitingForQuota = true;
            break;
          }
          if (!(error instanceof Retryable) || attempt >= attempts) throw error;
          journal.event(id, stage, "Retry", error.message, { attempt });
          await new Promise<void>((resolve) => setTimeout(resolve, 200 * attempt));
          refresh();
          signal.throwIfAborted();
        }
      }
      if (waitingForQuota) continue;
    }
    if (quotaWaiting.length) {
      const first = quotaWaiting[0];
      const state = classifyProductionWait(first.error) ?? "WaitingForQuota";
      journal.finish(id, state);
      const details=first.error instanceof LlmQuotaWaitError
        ?{provider:first.error.provider,model:first.error.model,scope:first.error.scope,kind:first.error.kind,nextAvailableAt:first.error.nextAvailableAt}
        :{model:first.error.model,kind:first.error.kind,nextAvailableAt:first.error.nextAvailableAt};
      return { id, state: state as WaitState, stage: first.stage as K, message: first.error.message, details };
    }
    journal.finish(id, "Completed");
    return { id, state: "Completed", artifact: get(target) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const state = signal.aborted ? (journal.paused(id) ? "Paused" : "Cancelled") : error instanceof AwaitingApproval ? "AwaitingApproval"
      : classifyProductionWait(error) ?? "Failed";
    const details = error instanceof AwaitingApproval ? error.details : error instanceof GoogleQuotaWaitError
      ? {model:error.model,kind:error.kind,nextAvailableAt:error.nextAvailableAt}
      : error instanceof LlmQuotaWaitError ? {provider:error.provider,model:error.model,scope:error.scope,kind:error.kind,nextAvailableAt:error.nextAvailableAt} : undefined;
    update(state, message, details);
    journal.finish(id, state);
    if (state === "WaitingForConfiguration" || state === "WaitingForAuthorization" || state === "WaitingForQuota" || state === "WaitingForProvider") {
      return { id, state, stage: current as K, message, details };
    }
    return { id, state, stage: current as K | undefined, message, details };
  } finally {
    clearInterval(timer);
  }
}
