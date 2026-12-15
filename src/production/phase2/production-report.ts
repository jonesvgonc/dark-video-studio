import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Format } from "../../model.ts";
import { GoogleQuotaManager } from "../google-quota.ts";
import { LocalLlmQuotaLedger } from "./cloud-llm.ts";
import { readJson, workspace, writeJson } from "../io.ts";
import type { Store } from "../store.ts";
import type { Config } from "./config.ts";
import type { Journal } from "./runner.ts";
import type { RenderProgressTelemetry } from "./render-telemetry.ts";

export function buildProductionReport(options: {config: Config; format: Format; store: Store; journal?: Journal;
  formatOutput: string; runId?: string; state?: string; narrationDurationSeconds?: number;
  googleUsage?: unknown[];
  cloudLlmUsage?: unknown[];
  productionSessionUsage?: {scope:string;rows:{provider:string;model:string;requests:number;completed:number;failed:number;estimatedTokens:number;actualTokens:number}[]};
  assetStats?: {generatedImages: number; reusedAssets: number; totalVisualAssets: number}}) {
  const {config, format, store, journal, runId} = options;
  const snapshot = journal?.snapshot(runId);
  const run = snapshot?.runs.find(({id}) => id === runId) as {id: string; started: string; ended?: string; state: string} | undefined;
  const events = (snapshot?.events ?? []) as {stage: string | null; time: string; event: string; message: string; details?: string}[];
  const stages = (snapshot?.stages ?? []) as {stage: string; state: string; attempt: number; updated: string}[];
  const blockedStage=stages.find(({state})=>["WaitingForConfiguration","WaitingForAuthorization","WaitingForQuota","WaitingForProvider",
    "AwaitingApproval","Failed","Paused"].includes(state))?.stage;
  const resumeStage = blockedStage??stages.find(({state}) => !["Completed", "Skipped"].includes(state))?.stage ?? null;
  const stageTimes = Object.fromEntries(stages.map((entry) => {
    const related = events.filter((event) => event.stage === entry.stage);
    const started = related.find(({event}) => event === "Running");
    const ends = related.filter(({event}) => ["Completed", "Skipped", "Failed", "AwaitingApproval", "WaitingForConfiguration",
      "WaitingForAuthorization", "WaitingForQuota", "WaitingForProvider", "Cancelled"].includes(event)).at(-1);
    const elapsedMs = started && ends ? Math.max(0, Date.parse(ends.time) - Date.parse(started.time)) : 0;
    return [entry.stage, {state: entry.state, attempts: entry.attempt, durationMs: elapsedMs}];
  }));
  const historicalRuns = (journal?.snapshot().runs ?? []) as {id: string; format: string}[];
  for (const [stage, current] of Object.entries(stageTimes) as [string, {state: string; attempts: number; durationMs: number}][]) {
    if (current.durationMs) continue;
    for (const historicalRun of historicalRuns) {
      if (historicalRun.format !== format) continue;
      const history = journal?.snapshot(historicalRun.id);
      const historyEvents = (history?.events ?? []) as typeof events;
      const started = historyEvents.find((event) => event.stage === stage && event.event === "Running");
      const ended = historyEvents.filter((event) => event.stage === stage && event.event === "Completed").at(-1);
      if (started && ended) {
        const elapsedMs = Math.max(0, Date.parse(ended.time) - Date.parse(started.time));
        if (elapsedMs) {
          const execution = (history?.stages ?? []) as {stage: string; attempt: number}[];
          stageTimes[stage] = {state: current.state, attempts: execution.find((entry) => entry.stage === stage)?.attempt ?? 1,
            durationMs: elapsedMs};
          break;
        }
      }
    }
  }
  const costs = store.status().costs;
  let apiUsage: unknown[] = options.googleUsage ?? [];
  let quotaReadError: string | undefined;
  if (!options.googleUsage) {
    let quota: GoogleQuotaManager | undefined;
    try { quota = new GoogleQuotaManager(); apiUsage = quota.usage(config.id) as unknown[]; }
    catch (error) { quotaReadError = error instanceof Error ? error.message : String(error); }
    finally { quota?.close(); }
  }
  let cloudLlmUsage:unknown[]=options.cloudLlmUsage??[];
  let cloudLlmUsageError:string|undefined;
  if(!options.cloudLlmUsage){let ledger:LocalLlmQuotaLedger|undefined;try{ledger=new LocalLlmQuotaLedger();cloudLlmUsage=ledger.report() as unknown[];}
    catch(error){cloudLlmUsageError=error instanceof Error?error.message:String(error);}finally{ledger?.close();}}
  const usageRows = apiUsage as {model: string; operation: string; requests: number; retried: number; estimatedTokens: number;
    actualTokens: number; successful: number; failed: number}[];
  const qualityFile = join(options.formatOutput, "quality-report.json");
  const qualityReport = existsSync(qualityFile)
    ? readJson(qualityFile) as {passed?: boolean; findings?: unknown[]}
    : undefined;
  const awaitingPreviewApproval = existsSync(join(options.formatOutput, "preview.mp4")) &&
    !existsSync(join(options.formatOutput, "final.mp4"));
  const failedStage = events.filter(({event, stage}) => event === "Failed" && stage).at(-1)?.stage ?? null;
  const nextStage = awaitingPreviewApproval ? "approval"
    : options.state === "Completed" || run?.state === "Completed" ? null
      : options.state === "Failed" || run?.state === "Failed" ? failedStage ?? resumeStage : resumeStage;
  const llmRows = usageRows.filter(({operation}) => operation === "generateContent");
  const ttsRows = usageRows.filter(({operation, model}) => operation === "interactions.create" || /tts/i.test(model));
  const sum = (rows: typeof usageRows, key: keyof typeof usageRows[number]) => rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);
  const durations = Object.values(stageTimes).map(({durationMs}) => durationMs);
  const stagesTotal = durations.reduce((total, value) => total + value, 0);
  const parseElapsed = (event: typeof events[number]) => {
    try { const details = JSON.parse(event.details ?? "{}") as {elapsedMs?: number}; return details.elapsedMs ?? 0; }
    catch { return 0; }
  };
  const gpuGenerationMs = events.filter(({message}) => message === "ComfyUI completed").reduce((total, event) => total + parseElapsed(event), 0);
  const runElapsedMs = run?.started ? Math.max(0, Date.parse(run.ended ?? new Date().toISOString()) - Date.parse(run.started)) : 0;
  const renderAttempts=new Map<string,RenderProgressTelemetry>();
  for(const event of events){
    try{const render=(JSON.parse(event.details??"{}") as {renderTelemetry?:RenderProgressTelemetry}).renderTelemetry;
      if(render?.renderId)renderAttempts.set(render.renderId,render);
    }catch{/* older journal entries can contain non-JSON details */}
  }
  const renders=[...renderAttempts.values()];
  const report = {
    version: 1,
    projectId: config.id,
    topic: config.topic,
    language: config.language,
    format,
    targetDurationSeconds: config.duration,
    productionState: nextStage === "approval" ? "AwaitingApproval" : options.state ?? run?.state ?? "unknown",
    resumeStage: nextStage,
    runId: runId ?? null,
    startedAt: run?.started ?? null,
    generatedAt: new Date().toISOString(),
    totalProductionTimeMs: Math.max(stagesTotal, runElapsedMs),
    stageDurations: stageTimes,
    images: options.assetStats ?? {generatedImages: 0, reusedAssets: 0, totalVisualAssets: 0},
    api: {usageScope: "project-lifetime-google-ledger", llmRequests: sum(llmRows, "requests"), ttsRequests: sum(ttsRows, "requests"),
      estimatedTokens: sum(usageRows, "estimatedTokens"), actualTokens: sum(usageRows, "actualTokens"),
      failedRequests: sum(usageRows, "failed"), retriedRequests: sum(usageRows, "retried"), rows: apiUsage,
      ...(quotaReadError ? {quotaReadError} : {})},
    llmProviderUsage:{scope:"rolling-24h workspace provider-account aggregate; requests may include other projects or applications and cannot be attributed to this project",windowHours:24,rows:cloudLlmUsage,
      ...(cloudLlmUsageError?{readError:cloudLlmUsageError}:{})},
    productionSessionUsage:options.productionSessionUsage??{scope:"not-attributed; provider ledger does not persist project/request identifiers",rows:[]},
    narrationDurationSeconds: options.narrationDurationSeconds ?? null,
    gpuGenerationTimeMs: gpuGenerationMs,
    renderingTimeMs: (stageTimes.preview?.durationMs ?? 0) + (stageTimes.final?.durationMs ?? 0),
    renderTelemetry: renders.map(({renderId,stage,renderedFrames,totalFrames,outputFrameRate,averageRenderFps,
      frameRenderingDurationMs,encodingDurationMs,finalizationDurationMs,outputPath,outputSizeBytes,outputDurationSeconds,elapsedMs,encodedFrames,startedAt,updatedAt})=>({renderId,stage,
      renderedFrames,totalFrames,outputFrameRate,averageRenderFps,frameRenderingDurationMs,encodingDurationMs,
      finalizationDurationMs,outputPath,outputSizeBytes,outputDurationSeconds,elapsedMs,encodedFrames,startedAt,updatedAt})),
    renderAttempts:renders.length,
    qualityControlDurationMs:stageTimes.quality?.durationMs??0,
    errors: events.filter(({event}) => ["Failed", "Retry", "WaitingForConfiguration", "WaitingForAuthorization",
      "WaitingForQuota", "WaitingForProvider"].includes(event)).map(({stage, time, event, message}) => ({stage, time, event, message})),
    retries: events.filter(({event}) => event === "Retry").length + sum(usageRows, "retried"),
    manualInterventions: {approvalGatesReached: events.filter(({stage, event}) => event === "AwaitingApproval" &&
      (stage === "approval" || stage === "export")).length,
      evidenceReviewPauses: events.filter(({stage, event}) => event === "AwaitingApproval" && stage === "research-validation").length,
      configuredManualVisualReplacements: Object.values(config.scenes).reduce((count, scene) => count + (scene.media?.length ?? 0), 0)},
    estimatedProductionCost: costs,
    quality: qualityReport ? (qualityReport.passed ? "Passed" : "Failed") :
      (snapshot?.stages as {stage: string; state: string}[] | undefined)?.find(({stage}) => stage === "quality")?.state ?? "not-run",
    ...(qualityReport?.findings ? {qualityFindings: qualityReport.findings} : {}),
  };
  return report;
}

export function writeProductionReport(options: Parameters<typeof buildProductionReport>[0]) {
  const file = join(options.formatOutput, "production-report.json");
  const report = buildProductionReport(options);
  const existing = existsSync(file) ? readJson(file) as Record<string, unknown> : {};
  const narrationPath = join(workspace, "out", options.config.id, "phase2", "narration.json");
  const importedNarration = existsSync(narrationPath) && (readJson(narrationPath) as {providerDetails?: {strategy?: string}}).providerDetails?.strategy === "imported-audio";
  for (const key of ["smokeTest", "voiceApproval", "configurationAudit"] as const) {
    if (key === "voiceApproval" && importedNarration) continue;
    if (Object.hasOwn(existing, key)) Object.assign(report, {[key]: existing[key]});
  }
  const priorVoiceApproval = existing.voiceApproval as {sample?: string; state?: string} | undefined;
  if (!importedNarration && options.config.providers.tts === "piper" && (priorVoiceApproval || options.narrationDurationSeconds !== undefined)) {
    Object.assign(report, {voiceApproval: {state: "AwaitingApproval", provider: "piper",
      voice: options.config.providers.voice, sample: join(options.formatOutput, "preview.mp4"),
      durationSeconds: options.narrationDurationSeconds ?? null,
      requiredAction: "Review the Piper narration in preview.mp4 before final rendering"}});
  }
  writeJson(file, report);
  return file;
}
