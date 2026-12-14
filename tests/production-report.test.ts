import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { configSchema } from "../src/production/phase2/config.ts";
import { buildProductionReport, writeProductionReport } from "../src/production/phase2/production-report.ts";
import { Journal } from "../src/production/phase2/runner.ts";
import { Store } from "../src/production/store.ts";

test("builds stage, API, visual, cost, retry, and approval metrics without network requests", () => {
  const directory = mkdtempSync(join(tmpdir(), "dvs-production-report-"));
  const journal = new Journal(join(directory, "journal.sqlite"));
  const store = new Store(join(directory, "store"), "test");
  try {
    const runId = journal.start("export", "youtube", ["assets", "research-validation", "approval"]);
    journal.update(runId, "assets", "Running", 1, "assets-key", "Executing stage");
    journal.event(runId, "assets", "Progress", "ComfyUI completed", {elapsedMs: 42_000});
    journal.update(runId, "assets", "Completed", 1, "assets-key", "Stage completed");
    journal.update(runId, "research-validation", "AwaitingApproval", 1, "research-key", "Resolve evidence before drafting");
    journal.update(runId, "approval", "AwaitingApproval", 1, "approval-key", "Human approval required");
    journal.event(runId, "preview", "Retry", "transient render failure", {attempt: 1});
    const report = buildProductionReport({config: configSchema.parse({id: "feb-report", topic: "Brazil in World War II"}),
      format: "youtube", formatOutput: directory, store, journal, runId, state: "AwaitingApproval", googleUsage: [
        {operation: "generateContent", requests: 2, retried: 1, estimatedTokens: 800, actualTokens: 640, successful: 1, failed: 1},
        {operation: "interactions.create", requests: 3, retried: 0, estimatedTokens: 5000, actualTokens: 4500, successful: 3, failed: 0},
      ], cloudLlmUsage:[{provider:"groq",model:"qwen/qwen3.8-27b",requests:12,actual_tokens:4200}],
      productionSessionUsage:{scope:"test production session",rows:[{provider:"groq",model:"qwen/qwen3.8-27b",requests:2,completed:1,failed:1,estimatedTokens:600,actualTokens:350}]},
      assetStats: {generatedImages: 4, reusedAssets: 2, totalVisualAssets: 6}, narrationDurationSeconds: 600});
    assert.equal(report.productionState, "AwaitingApproval");
    assert.equal(report.images.generatedImages, 4);
    assert.equal(report.api.llmRequests, 2);
    assert.equal(report.api.ttsRequests, 3);
    assert.equal(report.api.usageScope, "project-lifetime-google-ledger");
    assert.equal(report.api.actualTokens, 5140);
    assert.equal(report.llmProviderUsage.scope,"rolling-24h workspace provider-account aggregate; requests may include other projects or applications and cannot be attributed to this project");
    assert.equal(report.llmProviderUsage.windowHours,24);
    assert.deepEqual(report.llmProviderUsage.rows,[{provider:"groq",model:"qwen/qwen3.8-27b",requests:12,actual_tokens:4200}]);
    assert.equal(report.productionSessionUsage.rows[0]?.actualTokens,350);
    assert.equal(report.gpuGenerationTimeMs, 42_000);
    assert.equal(report.retries, 2);
    assert.equal(report.manualInterventions.approvalGatesReached, 1);
    assert.equal(report.manualInterventions.evidenceReviewPauses, 1);
  } finally { store.close(); journal.close(); rmSync(directory, {recursive: true, force: true}); }
});

test("reports a rendered preview as awaiting human approval until a final file exists", () => {
  const directory = mkdtempSync(join(tmpdir(), "dvs-preview-approval-report-"));
  const journal = new Journal(join(directory, "journal.sqlite"));
  const store = new Store(join(directory, "store"), "test");
  try {
    const formatOutput = join(directory, "youtube");
    mkdirSync(formatOutput, {recursive: true});
    writeFileSync(join(formatOutput, "preview.mp4"), "preview fixture");
    writeFileSync(join(formatOutput, "quality-report.json"), JSON.stringify({passed: false, findings: [{severity: "error", code: "clipping"}]}));
    const runId = journal.start("quality", "youtube", ["research", "preview", "quality"]);
    journal.update(runId, "preview", "Completed", 1, "preview", "Preview completed");
    journal.update(runId, "quality", "Completed", 1, "quality", "QC completed");
    journal.finish(runId, "Completed");
    const report = buildProductionReport({config: configSchema.parse({id: "preview-review", topic: "Preview review"}),
      format: "youtube", formatOutput, store, journal, runId, state: "Completed", googleUsage: [],cloudLlmUsage:[]});
    assert.equal(report.productionState, "AwaitingApproval");
    assert.equal(report.resumeStage, "approval");
    assert.equal(report.quality, "Failed");
  } finally { store.close(); journal.close(); rmSync(directory, {recursive: true, force: true}); }
});

test("completed reports have no resume stage even when unrelated pipeline stages are pending", () => {
  const directory = mkdtempSync(join(tmpdir(), "dvs-completed-report-"));
  const journal = new Journal(join(directory, "journal.sqlite"));
  const store = new Store(join(directory, "store"), "test");
  try {
    const runId = journal.start("final", "youtube", ["quality", "final"]);
    journal.update(runId, "quality", "Completed", 1, "quality", "QC completed");
    journal.update(runId, "final", "Completed", 1, "final", "Render completed");
    journal.finish(runId, "Completed");
    const report = buildProductionReport({config: configSchema.parse({id:"completed-report",topic:"Completed run"}),
      format:"youtube",formatOutput:directory,store,journal,runId,state:"Completed",googleUsage:[],cloudLlmUsage:[]});
    const completedRun = journal.snapshot(runId).runs.find(({id}) => id === runId)!;
    assert.equal(report.productionState,"Completed");
    assert.equal(report.resumeStage,null);
    assert.equal(report.totalProductionTimeMs,Date.parse(String(completedRun.ended))-Date.parse(String(completedRun.started)));
  } finally { store.close(); journal.close(); rmSync(directory,{recursive:true,force:true}); }
});

test("reports the quota-blocked stage ahead of earlier optional pending stages",()=>{
  const directory=mkdtempSync(join(tmpdir(),"dvs-waiting-production-report-"));
  const journal=new Journal(join(directory,"journal.sqlite"));const store=new Store(join(directory,"store"),"test");
  try{
    const previous=journal.start("audio-import","youtube",["audio-import"]);
    journal.update(previous,"audio-import","Running",1,"audio-import","Imported audio");
    journal.update(previous,"audio-import","Completed",1,"audio-import","Stage completed");journal.finish(previous,"Completed");
    const runId=journal.start("export","youtube",["audio-import","research-validation","script","narration"]);
    journal.update(runId,"script","WaitingForQuota",1,"script", "Quota window pending");
    const report=buildProductionReport({config:configSchema.parse({id:"quota-report",topic:"Quota report"}),format:"youtube",
      formatOutput:directory,store,journal,runId,state:"WaitingForQuota",googleUsage:[],cloudLlmUsage:[]});
    assert.equal(report.productionState,"WaitingForQuota");assert.equal(report.resumeStage,"script");
    assert.equal(report.stageDurations["audio-import"]?.state,"Pending");
    assert((report.stageDurations["audio-import"]?.durationMs??0)>0);
  }finally{store.close();journal.close();rmSync(directory,{recursive:true,force:true});}
});

test("refreshes the approved Piper voice and measured duration after narration is reassembled", () => {
  const directory = mkdtempSync(join(tmpdir(), "dvs-piper-approval-report-"));
  const formatOutput = join(directory, "youtube");
  mkdirSync(formatOutput, {recursive: true});
  writeFileSync(join(formatOutput, "production-report.json"), JSON.stringify({voiceApproval: {
    state: "AwaitingApproval", provider: "piper", voice: "old-voice", sample: join(formatOutput, "preview.mp4"), durationSeconds: 600,
  }}));
  const journal = new Journal(join(directory, "journal.sqlite"));
  const store = new Store(join(directory, "store"), "test");
  try {
    writeProductionReport({config: configSchema.parse({id: "piper-reassembly", topic: "Piper reassembly",
      providers: {tts: "piper", voice: "pt_BR-cadu-medium"}}), format: "youtube", formatOutput, store, journal,
      narrationDurationSeconds: 283.667,cloudLlmUsage:[]});
    const report = JSON.parse(readFileSync(join(formatOutput, "production-report.json"), "utf8")) as {
      voiceApproval: {provider: string; voice: string; durationSeconds: number; state: string};
    };
    assert.deepEqual(report.voiceApproval, {state: "AwaitingApproval", provider: "piper", voice: "pt_BR-cadu-medium",
      sample: join(formatOutput, "preview.mp4"), durationSeconds: 283.667,
      requiredAction: "Review the Piper narration in preview.mp4 before final rendering"});
  } finally { store.close(); journal.close(); rmSync(directory, {recursive: true, force: true}); }
});
