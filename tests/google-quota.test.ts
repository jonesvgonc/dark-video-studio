import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GoogleAiService } from "../src/production/google-ai.ts";
import { GoogleQuotaManager, GoogleQuotaWaitError, nextPacificReset } from "../src/production/google-quota.ts";

const freeEnv = { GOOGLE_AI_FREE_TIER_ONLY: "true", GOOGLE_AI_FREE_TIER_CONFIRMED: "true",
  GOOGLE_AI_FREE_TIER_MODELS: "test-model,gemini-3.8-flash,gemini-3.8-flash-tts",
  GOOGLE_AI_QUOTAS_JSON: JSON.stringify({
    "test-model": { rpm: 2, tpm: 10, rpd: 2 },
    "gemini-3.8-flash": { rpm: 5, tpm: 250000, rpd: 20 },
    "gemini-3.8-flash-tts": { rpm: 3, tpm: 10000, rpd: 10 },
  }) };
function fixture(overrides: NodeJS.ProcessEnv = {}) {
  const directory = mkdtempSync(join(tmpdir(), "dvs-google-quota-"));
  let timestamp = new Date("2026-12-08T12:00:00.000Z");
  const environment = { ...freeEnv, ...overrides };
  const manager = new GoogleQuotaManager({ environment, databasePath: join(directory, "quota.sqlite"), now: () => new Date(timestamp) });
  return { directory, manager, environment, get now() { return timestamp; }, set now(value: Date) { timestamp = value; },
    cleanup() { manager.close(); rmSync(directory, { recursive: true, force: true }); } };
}

test("enforces RPM atomically and persists usage across manager restarts", () => {
  const testFixture = fixture({ GOOGLE_AI_QUOTAS_JSON: JSON.stringify({ "test-model": { rpm: 1, tpm: 10, rpd: 2 } }) });
  try {
    const first = testFixture.manager.reserve("test-model", "generateContent", 4, "request-a");
    testFixture.manager.complete(first, { ok: true, actualTokens: 3, inputTokens: 2, outputTokens: 1 });
    assert.throws(() => testFixture.manager.reserve("test-model", "generateContent", 1, "request-b"),
      (error: unknown) => error instanceof GoogleQuotaWaitError && error.kind === "local-quota" && error.message.includes("RPM"));
    assert.equal((testFixture.manager.status() as { model: string; nextAvailableAt: string | null }[])
      .find(({ model }) => model === "test-model")?.nextAvailableAt,
    new Date(testFixture.now.getTime() + 60_000).toISOString());
    testFixture.manager.close();
    const reopened = new GoogleQuotaManager({ environment: testFixture.environment,
      databasePath: join(testFixture.directory, "quota.sqlite"), now: () => new Date(testFixture.now) });
    try {
      assert.equal((reopened.usage() as { model: string; successful: number }[]).find(({ model }) => model === "test-model")?.successful, 1);
      assert.equal((reopened.status() as { model: string; minute: { requests: number } }[]).find(({ model }) => model === "test-model")?.minute.requests, 1);
    } finally { reopened.close(); }
  } finally { rmSync(testFixture.directory, { recursive: true, force: true }); }
});

test("enforces TPM reservations and rejects a request larger than the configured minute limit", () => {
  const testFixture = fixture({ GOOGLE_AI_QUOTAS_JSON: JSON.stringify({ "test-model": { rpm: 10, tpm: 10, rpd: 10 } }) });
  try {
    const first = testFixture.manager.reserve("test-model", "generateContent", 4, "request-a");
    testFixture.manager.complete(first, { ok: true, actualTokens: 8, inputTokens: 5, outputTokens: 3 });
    assert.throws(() => testFixture.manager.reserve("test-model", "generateContent", 3, "request-b"),
      (error: unknown) => error instanceof GoogleQuotaWaitError && error.message.includes("TPM"));
    assert.throws(() => testFixture.manager.reserve("test-model", "generateContent", 11, "request-c"), /exceeds the configured TPM limit/);
  } finally { testFixture.cleanup(); }
});

test("reserves a 20 percent quota safety margin for batch operations only", () => {
  const testFixture = fixture({ GOOGLE_AI_BATCH_SAFETY_MARGIN: "0.2",
    GOOGLE_AI_QUOTAS_JSON: JSON.stringify({ "test-model": { rpm: 5, tpm: 100, rpd: 5 } }) });
  try {
    assert.equal(testFixture.manager.batchSafetyMargin, 0.2);
    const reservation = testFixture.manager.reserve("test-model", "batchGenerateContent", 80, "batch-at-margin");
    testFixture.manager.complete(reservation, { ok: true, actualTokens: 80 });
    assert.throws(() => testFixture.manager.reserve("test-model", "batchGenerateContent", 1, "batch-over-margin"), GoogleQuotaWaitError);
    const normal = testFixture.manager.reserve("test-model", "generateContent", 20, "normal-uses-full-limit");
    testFixture.manager.complete(normal, { ok: true, actualTokens: 20 });
  } finally { testFixture.cleanup(); }
});

test("reconciles external usage into persistent RPM, TPM and RPD consumption", () => {
  const testFixture = fixture({ GOOGLE_AI_QUOTAS_JSON: JSON.stringify({ "test-model": { rpm: 2, tpm: 10, rpd: 2 } }) });
  try {
    const result = testFixture.manager.reconcileExternalUsage("test-model", 1, 6);
    assert.equal(result.requests, 1);
    const status = (testFixture.manager.status() as {model: string; minute: {requests: number; tokens: number}; day: {requests: number}}[])
      .find(({model}) => model === "test-model")!;
    assert.equal(status.minute.requests, 1);
    assert.equal(status.minute.tokens, 6);
    assert.equal(status.day.requests, 1);
    const usage = (testFixture.manager.usage() as {operation: string; reconciled: number; successful: number}[])
      .find(({operation}) => operation === "external-reconciliation")!;
    assert.equal(usage.reconciled, 1);
    assert.equal(usage.successful, 0);
    assert.throws(() => testFixture.manager.reserve("test-model", "generateContent", 5, "after-reconcile"),
      (error: unknown) => error instanceof GoogleQuotaWaitError && error.kind === "local-quota");
    testFixture.manager.close();
    const reopened = new GoogleQuotaManager({environment: testFixture.environment,
      databasePath: join(testFixture.directory, "quota.sqlite"), now: () => new Date(testFixture.now)});
    try {
      assert.equal((reopened.status() as {model: string; minute: {requests: number}}[])
        .find(({model}) => model === "test-model")?.minute.requests, 1);
    } finally { reopened.close(); }
  } finally { rmSync(testFixture.directory, {recursive: true, force: true}); }
});

test("only resumes policy-blocked requests after explicit confirmation and queue resume", () => {
  const directory = mkdtempSync(join(tmpdir(), "dvs-google-policy-resume-"));
  const environment = {...freeEnv, GOOGLE_AI_FREE_TIER_CONFIRMED: "false"};
  const databasePath = join(directory, "quota.sqlite");
  let manager = new GoogleQuotaManager({environment, databasePath});
  try {
    assert.throws(() => manager.reserve("test-model", "generateContent", 2, "blocked-request"),
      (error: unknown) => error instanceof GoogleQuotaWaitError && error.kind === "free-tier-unconfirmed");
    assert.equal((manager.queue() as {state: string}[])[0]?.state, "WaitingForQuota");
    assert.equal((manager.usage() as {requests: number}[]).length, 0);
    manager.close();
    environment.GOOGLE_AI_FREE_TIER_CONFIRMED = "true";
    manager = new GoogleQuotaManager({environment, databasePath});
    const resumed = manager.resumeReady();
    assert.equal(resumed.resumed, 1);
    assert.equal((resumed.ready as {state: string}[])[0]?.state, "Ready");
    assert.equal((manager.usage() as {requests: number}[]).length, 0);
  } finally { manager.close(); rmSync(directory, {recursive: true, force: true}); }
});

test("loads editable quota overrides by Google Cloud project and exact API model ID", () => {
  const testFixture = fixture({ GOOGLE_AI_QUOTA_PROJECT_ID: "project-a", GOOGLE_AI_QUOTAS_JSON: JSON.stringify({
    projects: { "project-a": { "test-model": { rpm: 1, tpm: 7, rpd: 4 } },
      "project-b": { "test-model": { rpm: 8, tpm: 900, rpd: 90 } } },
  }) });
  try {
    const entry = (testFixture.manager.status() as { model: string; limits: { rpm: number; tpm: number; rpd: number } }[])
      .find(({ model }) => model === "test-model");
    assert.deepEqual(entry?.limits, { rpm: 1, tpm: 7, rpd: 4 });
  } finally { testFixture.cleanup(); }
});

test("enforces RPD until midnight Pacific time, including a daylight-saving-aware next reset", () => {
  const testFixture = fixture({ GOOGLE_AI_QUOTAS_JSON: JSON.stringify({ "test-model": { rpm: 10, tpm: 100, rpd: 1 } }) });
  try {
    testFixture.now = new Date("2026-12-08T12:00:00.000Z");
    testFixture.manager.reserve("test-model", "generateContent", 1, "request-a");
    assert.throws(() => testFixture.manager.reserve("test-model", "generateContent", 1, "request-b"),
      (error: unknown) => error instanceof GoogleQuotaWaitError && Date.parse(error.nextAvailableAt) === Date.parse("2026-12-09T08:00:00.000Z"));
    assert.equal(nextPacificReset(new Date("2026-07-08T12:00:00.000Z")).toISOString(), "2026-07-09T07:00:00.000Z");
  } finally { testFixture.cleanup(); }
});

test("serializes concurrent reservations and recovers due queued work after its window opens", () => {
  const testFixture = fixture({ GOOGLE_AI_QUOTAS_JSON: JSON.stringify({ "test-model": { rpm: 1, tpm: 100, rpd: 10 } }) });
  try {
    const managers = [testFixture.manager, new GoogleQuotaManager({ environment: testFixture.environment,
      databasePath: join(testFixture.directory, "quota.sqlite"), now: () => new Date(testFixture.now) })];
    const outcomes = managers.map((manager, i) => {
      try { return manager.reserve("test-model", "generateContent", 3, "parallel-" + i); }
      catch (error) { return error; }
    });
    assert.equal(outcomes.filter((entry) => !(entry instanceof Error)).length, 1);
    assert.equal(testFixture.manager.queue().filter((entry) => entry.state === "WaitingForQuota").length, 1);
    assert.equal(testFixture.manager.resumeReady().resumed, 0);
    testFixture.now = new Date(testFixture.now.getTime() + 61_000);
    assert.equal(testFixture.manager.resumeReady().resumed, 1);
    const recovered = testFixture.manager.resumeReady();
    assert.equal(recovered.resumed, 0);
    assert.equal((recovered.ready as {state: string}[]).length, 1,
      "already-Ready queue items remain available after a caller interruption");
    managers[1].close();
  } finally { testFixture.cleanup(); }
});

test("counts resumed work as a retry in the persistent usage report", () => {
  const testFixture = fixture();
  try {
    const first = testFixture.manager.reserve("test-model", "generateContent", 3, "retry-me");
    testFixture.manager.complete(first, { ok: false, code: "rate-limit", nextAvailableAt: "2026-12-08T12:02:00.000Z" });
    testFixture.manager.defer("test-model", "generateContent", "retry-me", 3, "2026-12-08T12:02:00.000Z");
    testFixture.now = new Date("2026-12-08T12:02:01.000Z");
    assert.equal(testFixture.manager.resumeReady().resumed, 1);
    const second = testFixture.manager.reserve("test-model", "generateContent", 3, "retry-me");
    testFixture.manager.complete(second, { ok: true, actualTokens: 2 });
    const usage = testFixture.manager.usage() as { model: string; requests: number; retried: number }[];
    const row = usage.find(({ model }) => model === "test-model");
    assert.equal(row?.requests, 2);
    assert.equal(row?.retried, 1);
  } finally { testFixture.cleanup(); }
});

test("FreeTierOnly blocks unconfirmed projects and unapproved models without sending API requests", async () => {
  const testFixture = fixture({ GOOGLE_AI_ENABLED: "true", GOOGLE_AI_FREE_TIER_CONFIRMED: "false", GOOGLE_AI_API_KEY: "test-only" });
  try {
    let calls = 0;
    const service = new GoogleAiService({ credentials: { resolve: () => "test-only" }, environment: testFixture.environment, quotaManager: testFixture.manager,
      fetch: async () => { calls++; return Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }); } });
    await assert.rejects(service.generate("text", "hello", (await import("zod")).z.string()), GoogleQuotaWaitError);
    assert.equal(calls, 0);
    assert.equal(testFixture.manager.queue()[0].state, "WaitingForQuota");
    const modelBlocked = fixture({ ...freeEnv, GOOGLE_AI_FREE_TIER_MODELS: "other-model" });
    try { assert.throws(() => modelBlocked.manager.reserve("test-model", "generateContent", 2, "blocked"),
      (error: unknown) => error instanceof GoogleQuotaWaitError && error.kind === "model-not-approved"); }
    finally { modelBlocked.cleanup(); }
  } finally { testFixture.cleanup(); }
});

test("uses Retry-After from simulated HTTP 429 and records the request in the persistent queue", async () => {
  const testFixture = fixture({ GOOGLE_AI_ENABLED: "true", GOOGLE_AI_API_KEY: "test-only", GOOGLE_AI_MAX_RETRIES: "0" });
  try {
    const service = new GoogleAiService({ credentials: { resolve: () => "test-only" }, environment: testFixture.environment, quotaManager: testFixture.manager,
      fetch: async () => new Response(JSON.stringify({ error: { code: 429, message: "rate limit" } }), {
        status: 429, headers: { "content-type": "application/json", "retry-after": "120" },
      }) });
    const before = Date.now();
    await assert.rejects(service.generate("text", "a small request", (await import("zod")).z.string()),
      (error: unknown) => error instanceof GoogleQuotaWaitError && error.kind === "provider-rate-limit");
    const queued = testFixture.manager.queue()[0] as { state: string; nextAvailableAt: string | null };
    assert.equal(queued.state, "WaitingForQuota");
    assert(Date.parse(queued.nextAvailableAt!) >= before + 119_000);
  } finally { testFixture.cleanup(); }
});

test("keeps the selected TTS model and voice fixed when the provider returns HTTP 429", async () => {
  const testFixture = fixture({ GOOGLE_AI_ENABLED: "true", GOOGLE_AI_API_KEY: "test-only", GOOGLE_AI_MAX_RETRIES: "0" });
  const requested: { path: string; model?: string; voice?: string }[] = [];
  try {
    const service = new GoogleAiService({ credentials: { resolve: () => "test-only" }, environment: testFixture.environment,
      quotaManager: testFixture.manager, fetch: async (input, init) => {
        const request = input instanceof Request ? input : undefined;
        const url = request ? new URL(request.url) : new URL(String(input));
        const body = request ? await request.clone().text() : init?.body;
        const payload = body ? JSON.parse(String(body)) as { model?: string; generation_config?: { speech_config?: { voice?: string }[] } } : {};
        requested.push({ path: url.pathname, model: payload.model,
          voice: payload.generation_config?.speech_config?.[0]?.voice });
        if (url.pathname.endsWith("/models/gemini-3.8-flash-tts")) return Response.json({
          name: "models/gemini-3.8-flash-tts", supportedGenerationMethods: ["generateContent"],
        });
        return new Response(JSON.stringify({ error: { code: 429, message: "quota exceeded" } }), {
          status: 429, headers: { "content-type": "application/json", "retry-after": "3600" },
        });
      } });
    await assert.rejects(service.generateSpeech({ model: "gemini-3.8-flash-tts", text: "Narration block.",
      voice: "Kore", language: "pt-BR", style: "documentary" }), GoogleQuotaWaitError);
    const interaction = requested.find(({ path }) => path.endsWith("/interactions"));
    assert.equal(interaction?.model, "gemini-3.8-flash-tts");
    assert.equal(interaction?.voice, "Kore");
    assert.equal(requested.filter(({ path }) => path.endsWith("/interactions")).length, 1);
  } finally { testFixture.cleanup(); }
});

test("persists project-scoped quota edits and batch safety reserve across manager restarts",()=>{
  const testFixture=fixture({GOOGLE_AI_PROJECT_ID:"quota-project-a"});const databasePath=join(testFixture.directory,"quota.sqlite");
  try{
    assert.deepEqual(testFixture.manager.setLimits("test-model",{rpm:4,tpm:80,rpd:40}).limits,{rpm:4,tpm:80,rpd:40});
    assert.equal(testFixture.manager.setBatchSafetyMargin(.35).batchSafetyMargin,.35);
    const concurrent=new GoogleQuotaManager({environment:testFixture.environment,databasePath,now:()=>new Date(testFixture.now)});
    try{concurrent.setLimits("test-model",{rpm:6,tpm:90,rpd:60});concurrent.setBatchSafetyMargin(.45);const live=testFixture.manager.configuration();assert.deepEqual(live.limits["test-model"],{rpm:6,tpm:90,rpd:60});assert.equal(live.batchSafetyMargin,.45);}finally{concurrent.close();}
    testFixture.manager.close();const reopened=new GoogleQuotaManager({environment:testFixture.environment,databasePath,now:()=>new Date(testFixture.now)});
    try{const config=reopened.configuration();assert.equal(config.project,"quota-project-a");assert.deepEqual(config.limits["test-model"],{rpm:6,tpm:90,rpd:60});assert.equal(config.batchSafetyMargin,.45);}finally{reopened.close();}
    const otherProject=new GoogleQuotaManager({environment:{...testFixture.environment,GOOGLE_AI_PROJECT_ID:"quota-project-b"},databasePath,now:()=>new Date(testFixture.now)});
    try{const config=otherProject.configuration();assert.deepEqual(config.limits["test-model"],{rpm:2,tpm:10,rpd:2});assert.equal(config.batchSafetyMargin,.2);}finally{otherProject.close();}
    const final=new GoogleQuotaManager({environment:testFixture.environment,databasePath,now:()=>new Date(testFixture.now)});
    try{assert.throws(()=>final.setLimits("test-model",{rpm:1.5,tpm:10,rpd:2}),/integer/u);assert.throws(()=>final.setBatchSafetyMargin(.95),/between 0 and 0.9/u);}finally{final.close();}
  }finally{try{testFixture.manager.close();}catch{/* manager was closed for simulated restart */}rmSync(testFixture.directory,{recursive:true,force:true});}
});
