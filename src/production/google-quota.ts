import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { workspace } from "./io.ts";

export type QuotaLimits = { rpm: number; tpm: number; rpd: number };
export type GoogleQueueState = "WaitingForQuota" | "Ready" | "Running" | "Completed" | "Failed" | "Cancelled";
export const defaultGoogleQuotas: Record<string, QuotaLimits> = {
  "gemini-3.5-flash-lite": { rpm: 15, tpm: 250_000, rpd: 500 },
  "gemini-3.1-flash-lite": { rpm: 15, tpm: 250_000, rpd: 500 },
  "gemini-3.6-flash": { rpm: 5, tpm: 250_000, rpd: 20 },
  "gemini-3.8-flash": { rpm: 5, tpm: 250_000, rpd: 20 },
  "gemini-4-hydrogen": { rpm: 5, tpm: 250_000, rpd: 20 },
  "gemini-3-flash-preview": { rpm: 5, tpm: 250_000, rpd: 20 },
  "gemini-2.5-flash-lite": { rpm: 10, tpm: 250_000, rpd: 20 },
  "gemma-4-26b-a4b-it": { rpm: 30, tpm: 16_000, rpd: 14_400 },
  "gemma-4-31b-it": { rpm: 30, tpm: 16_000, rpd: 14_400 },
  "gemini-3.8-flash-tts": { rpm: 3, tpm: 10_000, rpd: 10 },
  "gemini-3.8-flash-lite-tts": { rpm: 3, tpm: 10_000, rpd: 10 },
  "gemini-3.1-flash-tts-preview": { rpm: 3, tpm: 10_000, rpd: 10 },
  "gemini-2.5-flash-preview-tts": { rpm: 3, tpm: 10_000, rpd: 10 },
};

const pacific = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric",
  month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
function pacificParts(date: Date) {
  return Object.fromEntries(pacific.formatToParts(date).map(({ type, value }) => [type, Number(value)])) as
    { year: number; month: number; day: number; hour: number; minute: number; second: number };
}
export function pacificDayStart(value: Date) {
  const { year, month, day } = pacificParts(value);
  const localMidnight = Date.UTC(year, month - 1, day);
  let candidate = localMidnight + 8 * 60 * 60 * 1000;
  for (let i = 0; i < 3; i++) {
    const local = pacificParts(new Date(candidate));
    candidate += localMidnight - Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  }
  return new Date(candidate);
}
export function nextPacificReset(value: Date) {
  const { year, month, day } = pacificParts(value);
  const tomorrow = new Date(Date.UTC(year, month - 1, day + 1, 12));
  return pacificDayStart(tomorrow);
}
function utcIso(ms: number) { return new Date(ms).toISOString(); }
function number(value: unknown, fallback: number) {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new Error("Google quota values must be positive integers");
  return Number(value);
}
function configuredQuotas(environment: NodeJS.ProcessEnv, projectId: string): Record<string, QuotaLimits> {
  const result = structuredClone(defaultGoogleQuotas);
  const quotaFile = environment.GOOGLE_AI_QUOTAS_FILE?.trim();
  if (quotaFile && !existsSync(quotaFile)) throw new Error("GOOGLE_AI_QUOTAS_FILE does not exist");
  const raw = quotaFile && existsSync(quotaFile) ? readFileSync(quotaFile, "utf8") : environment.GOOGLE_AI_QUOTAS_JSON?.trim();
  if (raw) {
    let overrides: Record<string, unknown>;
    try { overrides = JSON.parse(raw) as Record<string, unknown>; }
    catch { throw new Error("GOOGLE_AI_QUOTAS_JSON must contain a JSON object keyed by exact API model ID"); }
    const apply = (entries: Record<string, unknown>) => {
      for (const [model, value] of Object.entries(entries)) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(model) || !value || typeof value !== "object") {
        throw new Error("GOOGLE_AI_QUOTAS_JSON contains an invalid model entry");
      }
      const entry = value as Record<string, unknown>;
      result[model] = { rpm: number(entry.rpm, result[model]?.rpm ?? 0),
        tpm: number(entry.tpm, result[model]?.tpm ?? 0), rpd: number(entry.rpd, result[model]?.rpd ?? 0) };
      }
    };
    const projectOverrides = overrides.projects && typeof overrides.projects === "object"
      ? (overrides.projects as Record<string, Record<string, unknown>>)[projectId] : undefined;
    const globalOverrides = { ...overrides };
    delete globalOverrides.projects;
    apply(globalOverrides);
    if (projectOverrides) apply(projectOverrides);
  }
  return result;
}

export class GoogleQuotaWaitError extends Error {
  readonly nextAvailableAt: string;
  readonly model: string;
  readonly kind: "local-quota" | "provider-rate-limit" | "free-tier-unconfirmed" | "model-not-approved" | "unknown-quota";
  constructor(kind: GoogleQuotaWaitError["kind"], model: string, nextAvailableAt: string, message: string) {
    super(message); this.name = "GoogleQuotaWaitError"; this.kind = kind; this.model = model; this.nextAvailableAt = nextAvailableAt;
  }
}
export class GoogleQuotaManager {
  private readonly db: DatabaseSync;
  readonly limits: Record<string, QuotaLimits>;
  readonly quotaProjectId: string;
  readonly freeTierOnly: boolean;
  readonly freeTierConfirmed: boolean;
  readonly approvedModels: Set<string>;
  batchSafetyMargin: number;
  private readonly now: () => Date;

  constructor(options: { environment?: NodeJS.ProcessEnv; databasePath?: string; now?: () => Date } = {}) {
    const environment = options.environment ?? process.env;
    this.quotaProjectId = environment.GOOGLE_AI_PROJECT_ID?.trim() || environment.GOOGLE_AI_QUOTA_PROJECT_ID?.trim() || "default";
    this.limits = configuredQuotas(environment, this.quotaProjectId);
    this.freeTierOnly = !/^(false|0|no)$/i.test(environment.GOOGLE_AI_FREE_TIER_ONLY?.trim() ?? "true");
    this.freeTierConfirmed = /^(true|1|yes)$/i.test(environment.GOOGLE_AI_FREE_TIER_CONFIRMED?.trim() ?? "");
    this.approvedModels = new Set((environment.GOOGLE_AI_APPROVED_MODELS?.trim() || environment.GOOGLE_AI_FREE_TIER_MODELS?.trim() || "")
      .split(",").map((value) => value.trim()).filter(Boolean));
    const margin = Number(environment.GOOGLE_AI_BATCH_SAFETY_MARGIN ?? "0.2");
    if (!Number.isFinite(margin) || margin < 0 || margin > 0.9) throw new Error("GOOGLE_AI_BATCH_SAFETY_MARGIN must be between 0 and 0.9");
    this.batchSafetyMargin = margin;
    this.now = options.now ?? (() => new Date());
    const file = options.databasePath ?? environment.GOOGLE_AI_QUOTA_DB?.trim() ?? join(workspace, ".studio", "google-quota.sqlite");
    mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS google_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, quota_project TEXT NOT NULL, model TEXT NOT NULL,
        operation TEXT NOT NULL, scope_id TEXT, queue_id TEXT, estimated_tokens INTEGER NOT NULL, actual_tokens INTEGER,
        input_tokens INTEGER, output_tokens INTEGER, state TEXT NOT NULL, retry INTEGER NOT NULL DEFAULT 0,
        code TEXT, requested_at TEXT NOT NULL, finished_at TEXT, day_key TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS google_attempt_window ON google_attempts(quota_project,model,requested_at);
      CREATE TABLE IF NOT EXISTS google_queue (
        id TEXT PRIMARY KEY, quota_project TEXT NOT NULL, scope_id TEXT, model TEXT NOT NULL,
        operation TEXT NOT NULL, request_hash TEXT NOT NULL, estimated_tokens INTEGER NOT NULL,
        state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, successful INTEGER NOT NULL DEFAULT 0,
        failed INTEGER NOT NULL DEFAULT 0, retried INTEGER NOT NULL DEFAULT 0,
        last_request_at TEXT, next_available_at TEXT, updated_at TEXT NOT NULL, last_error TEXT
      );
      CREATE INDEX IF NOT EXISTS google_queue_state ON google_queue(state,next_available_at);`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS google_quota_overrides(quota_project TEXT NOT NULL,model TEXT NOT NULL,rpm INTEGER NOT NULL,tpm INTEGER NOT NULL,rpd INTEGER NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(quota_project,model));
      CREATE TABLE IF NOT EXISTS google_quota_settings(quota_project TEXT PRIMARY KEY,batch_safety_margin REAL NOT NULL,updated_at TEXT NOT NULL);`);
    const quotaOverrides=this.db.prepare("SELECT model,rpm,tpm,rpd FROM google_quota_overrides WHERE quota_project=?").all(this.quotaProjectId) as {model:string;rpm:number;tpm:number;rpd:number}[];
    for(const item of quotaOverrides)if(this.limits[item.model])this.limits[item.model]={rpm:item.rpm,tpm:item.tpm,rpd:item.rpd};
    const savedSafety=this.db.prepare("SELECT batch_safety_margin AS value FROM google_quota_settings WHERE quota_project=?").get(this.quotaProjectId) as {value:number}|undefined;
    if(savedSafety)this.batchSafetyMargin=savedSafety.value;
    const attemptColumns = this.db.prepare("PRAGMA table_info(google_attempts)").all().map(({name}) => name);
    if (!attemptColumns.includes("scope_id")) this.db.exec("ALTER TABLE google_attempts ADD COLUMN scope_id TEXT");
    if (!attemptColumns.includes("queue_id")) this.db.exec("ALTER TABLE google_attempts ADD COLUMN queue_id TEXT");
    this.db.exec("CREATE INDEX IF NOT EXISTS google_attempt_scope ON google_attempts(scope_id,model,operation)");
    const staleBefore = new Date(this.now().getTime() - 15 * 60_000).toISOString();
    const recoveryTime = this.now().toISOString();
    this.db.prepare(`UPDATE google_queue SET state='WaitingForQuota',next_available_at=?,updated_at=?,
      last_error='local-quota: recovered stale request after process restart' WHERE state='Running' AND updated_at<?`)
      .run(recoveryTime, recoveryTime, staleBefore);
  }

  close() { this.db.close(); }
  private refreshPersistedConfiguration(){
    const quotaOverrides=this.db.prepare("SELECT model,rpm,tpm,rpd FROM google_quota_overrides WHERE quota_project=?").all(this.quotaProjectId) as {model:string;rpm:number;tpm:number;rpd:number}[];
    for(const item of quotaOverrides)if(this.limits[item.model])this.limits[item.model]={rpm:item.rpm,tpm:item.tpm,rpd:item.rpd};
    const safety=this.db.prepare("SELECT batch_safety_margin AS value FROM google_quota_settings WHERE quota_project=?").get(this.quotaProjectId) as {value:number}|undefined;
    if(safety)this.batchSafetyMargin=safety.value;
  }
  configuration(){this.refreshPersistedConfiguration();return{project:this.quotaProjectId,batchSafetyMargin:this.batchSafetyMargin,limits:structuredClone(this.limits)};}
  setLimits(model:string,limits:QuotaLimits){
    if(!this.limits[model])throw new Error("Quota can be configured only for a model with an existing validated quota entry: "+model);
    for(const [key,value] of Object.entries(limits))if(!Number.isSafeInteger(value)||value<0||value>10_000_000)throw new Error("Quota "+key+" must be an integer between 0 and 10000000");
    const timestamp=this.now().toISOString();this.db.prepare(`INSERT INTO google_quota_overrides(quota_project,model,rpm,tpm,rpd,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(quota_project,model) DO UPDATE SET rpm=excluded.rpm,tpm=excluded.tpm,rpd=excluded.rpd,updated_at=excluded.updated_at`)
      .run(this.quotaProjectId,model,limits.rpm,limits.tpm,limits.rpd,timestamp);
    this.limits[model]={...limits};return{project:this.quotaProjectId,model,limits:{...limits},persisted:true};
  }
  setBatchSafetyMargin(value:number){if(!Number.isFinite(value)||value<0||value>0.9)throw new Error("Batch safety margin must be between 0 and 0.9");const timestamp=this.now().toISOString();this.db.prepare(`INSERT INTO google_quota_settings(quota_project,batch_safety_margin,updated_at) VALUES(?,?,?)
    ON CONFLICT(quota_project) DO UPDATE SET batch_safety_margin=excluded.batch_safety_margin,updated_at=excluded.updated_at`).run(this.quotaProjectId,value,timestamp);this.batchSafetyMargin=value;return this.configuration();}
  private dayKey(date: Date) { const p = pacificParts(date); return `${p.year}-${String(p.month).padStart(2,"0")}-${String(p.day).padStart(2,"0")}`; }
  private stableId(model: string, operation: string, requestHash: string) {
    return createHash("sha256").update([this.quotaProjectId, model, operation, requestHash].join("\0")).digest("hex");
  }
  assertPolicy(model: string) {
    if (!this.limits[model]) throw new GoogleQuotaWaitError("unknown-quota", model, utcIso(this.now().getTime()),
      `No local Google quota is configured for ${model}. Add exact model limits to GOOGLE_AI_QUOTAS_JSON first.`);
    if (this.freeTierOnly && !this.freeTierConfirmed) {
      throw new GoogleQuotaWaitError("free-tier-unconfirmed", model, utcIso(this.now().getTime()),
        "FreeTierOnly is enabled, but free-tier status has not been confirmed. Check the Google project billing status and set GOOGLE_AI_FREE_TIER_CONFIRMED=true before requests.");
    }
    if (this.freeTierOnly && !this.approvedModels.has(model)) {
      throw new GoogleQuotaWaitError("model-not-approved", model, utcIso(this.now().getTime()),
        `Model ${model} is not explicitly listed in GOOGLE_AI_FREE_TIER_MODELS while FreeTierOnly is enabled.`);
    }
  }

  reserve(model: string, operation: string, estimatedTokens: number, requestHash: string, scopeId?: string) {
    this.refreshPersistedConfiguration();
    const now = this.now(); const timestamp = now.toISOString(); const day = this.dayKey(now);
    const limits = this.limits[model]; const id = this.stableId(model, operation, requestHash);
    try { this.assertPolicy(model); }
    catch (error) {
      if (!(error instanceof GoogleQuotaWaitError)) throw error;
      this.db.prepare(`INSERT INTO google_queue(id,quota_project,scope_id,model,operation,request_hash,estimated_tokens,state,
        next_available_at,updated_at,last_error) VALUES(?,?,?,?,?,?,?,'WaitingForQuota',?,?,?)
        ON CONFLICT(id) DO UPDATE SET state='WaitingForQuota',next_available_at=excluded.next_available_at,
        updated_at=excluded.updated_at,last_error=excluded.last_error`)
        .run(id, this.quotaProjectId, scopeId ?? null, model, operation, requestHash, estimatedTokens,
          error.nextAvailableAt, timestamp, error.kind + ": " + error.message);
      throw error;
    }
    if (!limits) throw new Error("Missing Google quota limits for " + model);
    const effectiveLimits = operation.toLowerCase().includes("batch")
      ? { rpm: Math.max(1, Math.floor(limits.rpm * (1 - this.batchSafetyMargin))),
        tpm: Math.max(1, Math.floor(limits.tpm * (1 - this.batchSafetyMargin))),
        rpd: Math.max(1, Math.floor(limits.rpd * (1 - this.batchSafetyMargin))) }
      : limits;
    if (estimatedTokens > effectiveLimits.tpm) {
      throw new Error(`Estimated request size (${estimatedTokens} tokens) exceeds the configured TPM limit (${effectiveLimits.tpm}) for ${model}. Reduce the prompt or output limit.`);
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const recent = this.db.prepare(`SELECT COUNT(*) AS requests, COALESCE(SUM(estimated_tokens),0) AS tokens,
        MIN(requested_at) AS oldest FROM google_attempts WHERE quota_project=? AND model=? AND requested_at>=?`)
        .get(this.quotaProjectId, model, utcIso(now.getTime() - 60_000)) as { requests: number; tokens: number; oldest: string | null };
      const daily = this.db.prepare("SELECT COUNT(*) AS requests FROM google_attempts WHERE quota_project=? AND model=? AND day_key=?")
        .get(this.quotaProjectId, model, day) as { requests: number };
      let next = now.getTime(); const reasons: string[] = [];
      if (recent.requests >= effectiveLimits.rpm) {
        reasons.push("RPM"); next = Math.max(next, Date.parse(recent.oldest ?? timestamp) + 60_000);
      }
      if (Number(recent.tokens) + estimatedTokens > effectiveLimits.tpm) {
        reasons.push("TPM");
        const rows = this.db.prepare(`SELECT requested_at, estimated_tokens FROM google_attempts
          WHERE quota_project=? AND model=? AND requested_at>=? ORDER BY requested_at`)
          .all(this.quotaProjectId, model, utcIso(now.getTime() - 60_000)) as { requested_at: string; estimated_tokens: number }[];
        let remaining = Number(recent.tokens);
        for (const row of rows) { remaining -= row.estimated_tokens; if (remaining + estimatedTokens <= effectiveLimits.tpm) { next = Math.max(next, Date.parse(row.requested_at) + 60_000); break; } }
      }
      if (daily.requests >= effectiveLimits.rpd) { reasons.push("RPD"); next = Math.max(next, nextPacificReset(now).getTime()); }
      if (reasons.length) {
        this.db.prepare(`INSERT INTO google_queue(id,quota_project,scope_id,model,operation,request_hash,estimated_tokens,state,
          last_request_at,next_available_at,updated_at,last_error) VALUES(?,?,?,?,?,?,?,'WaitingForQuota',?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET state='WaitingForQuota',next_available_at=excluded.next_available_at,updated_at=excluded.updated_at,last_error=excluded.last_error`)
          .run(id, this.quotaProjectId, scopeId ?? null, model, operation, requestHash, estimatedTokens, timestamp,
            utcIso(next), timestamp, "local-quota: " + reasons.join("+") + " locally configured quota exceeded");
        this.db.exec("COMMIT");
        throw new GoogleQuotaWaitError("local-quota", model, utcIso(next), `Waiting for configured ${reasons.join("/")} quota on ${model} until ${utcIso(next)}.`);
      }
      const previous = this.db.prepare("SELECT attempts,state FROM google_queue WHERE id=?").get(id) as
        { attempts: number; state: string } | undefined;
      const isRetry = Boolean(previous && previous.attempts > 0 &&
        ["Ready", "Failed", "WaitingForQuota"].includes(previous.state));
      const scoped = scopeId ?? null;
      const result = this.db.prepare(`INSERT INTO google_attempts(quota_project,model,operation,scope_id,queue_id,estimated_tokens,state,retry,requested_at,day_key)
        VALUES(?,?,?,?,?,?, 'Running',?,?,?)`).run(this.quotaProjectId, model, operation, scoped, id, estimatedTokens,
          isRetry ? 1 : 0, timestamp, day);
      this.db.prepare(`INSERT INTO google_queue(id,quota_project,scope_id,model,operation,request_hash,estimated_tokens,state,attempts,
        last_request_at,updated_at,last_error) VALUES(?,?,?,?,?,?,?,'Running',1,?,?,NULL)
        ON CONFLICT(id) DO UPDATE SET state='Running',retried=google_queue.retried+CASE WHEN google_queue.attempts>0 AND google_queue.state IN ('Ready','Failed','WaitingForQuota') THEN 1 ELSE 0 END,
        attempts=google_queue.attempts+1,last_request_at=excluded.last_request_at,
        next_available_at=NULL,updated_at=excluded.updated_at,last_error=NULL`)
        .run(id, this.quotaProjectId, scopeId ?? null, model, operation, requestHash, estimatedTokens, timestamp, timestamp);
      this.db.exec("COMMIT");
      return { attemptId: Number(result.lastInsertRowid), queueId: id, retry: Number((this.db.prepare("SELECT retried FROM google_queue WHERE id=?").get(id) as { retried: number }).retried) };
    } catch (error) { if (this.db.isTransaction) this.db.exec("ROLLBACK"); throw error; }
  }

  complete(reservation: { attemptId: number; queueId: string }, result: { ok: boolean; actualTokens?: number; inputTokens?: number;
    outputTokens?: number; code?: string; retry?: boolean; cancelled?: boolean; nextAvailableAt?: string }) {
    const state = result.cancelled ? "Cancelled" : result.ok ? "Completed" : result.nextAvailableAt ? "WaitingForQuota" : "Failed";
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare(`UPDATE google_attempts SET state=?,estimated_tokens=MAX(estimated_tokens,COALESCE(?,0)),
        actual_tokens=?,input_tokens=?,output_tokens=?,code=?,finished_at=? WHERE id=?`)
        .run(result.cancelled ? "Cancelled" : result.ok ? "Completed" : "Failed", result.actualTokens ?? null,
          result.actualTokens ?? null, result.inputTokens ?? null, result.outputTokens ?? null,
          result.code ?? null, this.now().toISOString(), reservation.attemptId);
      this.db.prepare(`UPDATE google_queue SET state=?,successful=successful+?,failed=failed+?,
        next_available_at=?,updated_at=?,last_error=? WHERE id=?`)
        .run(state, result.ok ? 1 : 0, result.ok || result.cancelled ? 0 : 1, result.nextAvailableAt ?? null,
          this.now().toISOString(), result.code ?? null, reservation.queueId);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  defer(model: string, operation: string, requestHash: string, estimatedTokens: number, nextAvailableAt: string, scopeId?: string) {
    const id = this.stableId(model, operation, requestHash); const timestamp = this.now().toISOString();
    this.db.prepare(`INSERT INTO google_queue(id,quota_project,scope_id,model,operation,request_hash,estimated_tokens,state,
      next_available_at,updated_at,last_error) VALUES(?,?,?,?,?,?,?,'WaitingForQuota',?,?, 'provider-rate-limit: Google quota/rate limit')
      ON CONFLICT(id) DO UPDATE SET state='WaitingForQuota',next_available_at=excluded.next_available_at,updated_at=excluded.updated_at,
      last_error=excluded.last_error`).run(id, this.quotaProjectId, scopeId ?? null, model, operation, requestHash, estimatedTokens,
        nextAvailableAt, timestamp);
  }

  status() {
    this.refreshPersistedConfiguration();
    const now = this.now(); const minuteStart = utcIso(now.getTime() - 60_000); const day = this.dayKey(now);
    return Object.entries(this.limits).map(([model, limits]) => {
      const row = this.db.prepare(`SELECT COUNT(*) AS requests, COALESCE(SUM(estimated_tokens),0) AS tokens,
        COALESCE(SUM(actual_tokens),0) AS actualTokens, MAX(requested_at) AS lastRequestAt
        FROM google_attempts WHERE quota_project=? AND model=? AND requested_at>=?`).get(this.quotaProjectId,model,minuteStart) as
        { requests: number; tokens: number; actualTokens: number; lastRequestAt: string | null };
      const daily = this.db.prepare("SELECT COUNT(*) AS requests FROM google_attempts WHERE quota_project=? AND model=? AND day_key=?")
        .get(this.quotaProjectId,model,day) as { requests: number };
      const pending = this.db.prepare("SELECT COUNT(*) AS requests,COALESCE(SUM(estimated_tokens),0) AS tokens FROM google_queue WHERE quota_project=? AND model=? AND state IN ('Ready','Running','WaitingForQuota')")
        .get(this.quotaProjectId,model) as { requests: number; tokens: number };
      const windowRows = this.db.prepare("SELECT requested_at,estimated_tokens FROM google_attempts WHERE quota_project=? AND model=? AND requested_at>=? ORDER BY requested_at")
        .all(this.quotaProjectId, model, minuteStart) as { requested_at: string; estimated_tokens: number }[];
      let availability = now.getTime();
      if (row.requests >= limits.rpm && windowRows.length) {
        availability = Math.max(availability, Date.parse(windowRows[0]!.requested_at) + 60_000);
      }
      if (Number(row.tokens) >= limits.tpm && windowRows.length) {
        let tokens = Number(row.tokens);
        for (const entry of windowRows) {
          tokens -= entry.estimated_tokens;
          if (tokens < limits.tpm) { availability = Math.max(availability, Date.parse(entry.requested_at) + 60_000); break; }
        }
      }
      if (daily.requests >= limits.rpd) availability = Math.max(availability, nextPacificReset(now).getTime());
      return { project: this.quotaProjectId, model, limits, minute: { requests: row.requests, tokens: row.tokens,
        remainingRequests: Math.max(0, limits.rpm - row.requests), remainingTokens: Math.max(0, limits.tpm - row.tokens) },
        day: { requests: daily.requests, remainingRequests: Math.max(0, limits.rpd - daily.requests), resetsAt: nextPacificReset(now).toISOString() },
        reserved: pending, lastRequestAt: row.lastRequestAt,
        nextAvailableAt: availability > now.getTime() ? utcIso(availability) : null };
    });
  }

  usage(scopeId?: string) {
    const clause = scopeId === undefined ? "" : " WHERE scope_id=?";
    const parameters = scopeId === undefined ? [] : [scopeId];
    return this.db.prepare(`SELECT quota_project AS project,scope_id AS scopeId,model,operation,COUNT(*) AS requests,
      SUM(state='Completed') AS successful,SUM(state='Failed') AS failed,SUM(retry) AS retried,
      SUM(estimated_tokens) AS estimatedTokens,SUM(COALESCE(actual_tokens,0)) AS actualTokens,
      SUM(COALESCE(input_tokens,0)) AS inputTokens,SUM(COALESCE(output_tokens,0)) AS outputTokens,
      SUM(state='Reconciled') AS reconciled,
      MAX(requested_at) AS lastRequestAt FROM google_attempts${clause} GROUP BY quota_project,scope_id,model,operation ORDER BY model,operation`).all(...parameters);
  }

  tariffUsage() {
    return this.db.prepare(`SELECT model,operation,state,requested_at AS occurredAt,input_tokens AS inputTokens,
      output_tokens AS outputTokens FROM google_attempts WHERE quota_project=? AND state='Completed'
      ORDER BY requested_at,id`).all(this.quotaProjectId) as {model:string;operation:string;state:string;occurredAt:string;
        inputTokens:number|null;outputTokens:number|null}[];
  }

  reconcileExternalUsage(model: string, requests: number, tokens: number, reportedAt = this.now()) {
    if (!this.limits[model]) throw new Error(`No local quota is configured for ${model}; reconcile an exact configured API model ID.`);
    if (!Number.isSafeInteger(requests) || requests < 1 || requests > 10_000 ||
      !Number.isSafeInteger(tokens) || tokens < 0) {
      throw new Error("External usage requires 1–10000 requests and a non-negative integer token total");
    }
    if (!(reportedAt instanceof Date) || !Number.isFinite(reportedAt.getTime()) || reportedAt.getTime() > this.now().getTime()) {
      throw new Error("External usage timestamp must be a valid time no later than now");
    }
    const timestamp = reportedAt.toISOString();
    const day = this.dayKey(reportedAt);
    const share = Math.floor(tokens / requests);
    const remainder = tokens % requests;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const insert = this.db.prepare(`INSERT INTO google_attempts(quota_project,model,operation,estimated_tokens,actual_tokens,
        input_tokens,output_tokens,state,retry,code,requested_at,finished_at,day_key)
        VALUES(?,?, 'external-reconciliation',?,?,?,?, 'Reconciled',0,'manual-reconciliation',?,?,?)`);
      for (let index = 0; index < requests; index++) {
        const consumed = share + (index < remainder ? 1 : 0);
        insert.run(this.quotaProjectId, model, consumed, consumed, consumed, 0, timestamp, timestamp, day);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
    return { project: this.quotaProjectId, model, requests, tokens, reportedAt: timestamp,
      operation: "external-reconciliation" as const };
  }

  queue() {
    return this.db.prepare(`SELECT id,quota_project AS project,scope_id AS scopeId,model,operation,state,estimated_tokens AS estimatedTokens,
      attempts,successful,failed,retried,last_request_at AS lastRequestAt,next_available_at AS nextAvailableAt,
      updated_at AS updatedAt,last_error AS lastError FROM google_queue ORDER BY updated_at DESC LIMIT 500`).all();
  }

  resumeReady() {
    const nowDate = this.now(); const now = nowDate.toISOString();
    const candidates = this.queue() as {id: string; model: string; state: string; nextAvailableAt: string | null;
      lastError: string | null}[];
    const readyIds: string[] = [];
    const update = this.db.prepare(`UPDATE google_queue SET state='Ready',next_available_at=NULL,updated_at=?,last_error=NULL
      WHERE id=? AND state='WaitingForQuota' AND next_available_at<=?`);
    for (const item of candidates) {
      if (item.state !== "WaitingForQuota" || !item.nextAvailableAt || Date.parse(item.nextAvailableAt) > nowDate.getTime() ||
        !/^(local-quota|provider-rate-limit|free-tier-unconfirmed|model-not-approved|unknown-quota):/.test(item.lastError ?? "")) continue;
      try { this.assertPolicy(item.model); }
      catch { continue; }
      if (update.run(now, item.id, now).changes) readyIds.push(item.id);
    }
    const queue = this.queue() as {id: string; scopeId: string | null; model: string; operation: string; state: string;
      nextAvailableAt: string | null}[];
    return { resumed: readyIds.length, ready: queue.filter(({state}) => state === "Ready"),
      waiting: queue.filter((row) => row.state === "WaitingForQuota") };
  }

  static requestHash(value: unknown) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
}
