import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { test } from "node:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { GoogleAiError, GoogleAiService, checkGoogleAi, googleAiSettings } from "../src/production/google-ai.ts";
import { inspectGoogleAiConfiguration } from "../src/production/google-ai-config.ts";
import { GoogleQuotaManager } from "../src/production/google-quota.ts";

const key = "test-secret-key-never-log";
const environment = {
  GOOGLE_AI_ENABLED: "true",
  GOOGLE_AI_FREE_TIER_ONLY: "true",
  GOOGLE_AI_FREE_TIER_CONFIRMED: "true",
  GOOGLE_AI_FREE_TIER_MODELS: "gemini-3.8-flash,gemini-3.8-flash-tts",
  GOOGLE_AI_QUOTA_PROJECT_ID: "unit-test-project",
  GOOGLE_AI_QUOTA_DB: join(tmpdir(), "dvs-google-quota-test-" + process.pid + ".sqlite"),
  GOOGLE_AI_QUOTAS_JSON: JSON.stringify({
    "gemini-3.8-flash": { rpm: 500, tpm: 1_000_000, rpd: 50_000 },
    "gemini-3.8-flash-tts": { rpm: 500, tpm: 1_000_000, rpd: 50_000 },
  }),
  GOOGLE_AI_MAX_RETRIES: "1",
  GOOGLE_AI_REQUEST_TIMEOUT_MS: "5000",
  GOOGLE_AI_MAX_CONCURRENCY: "1",
};

test("validates local configuration and requires credentials when Google AI is enabled", async () => {
  assert.deepEqual(googleAiSettings(environment), {
    enabled: true, freeTierOnly: true, maxRetries: 1, timeoutMs: 5000, maxConcurrency: 1,
    freeTierConfirmed: true, freeTierModels: ["gemini-3.8-flash", "gemini-3.8-flash-tts"], quotaProjectId: "unit-test-project",
    models: { text: "gemini-3.8-flash", json: "gemini-3.8-flash", tts: "gemini-3.8-flash-tts" },
  });
  assert.throws(() => new GoogleAiService({ environment }), {
    message: "Configure a Google API key in the local environment or save one to the Windows protected credential store.",
  });
  assert.throws(() => googleAiSettings({ GOOGLE_AI_MAX_RETRIES: "30" }), {
    message: "Google AI request settings contain an invalid integer",
  });
  await assert.rejects(new GoogleAiService({
    credentials: { resolve: () => key }, environment,
  }).validateModel("tts"), { name: "GoogleAiError" });
});

test("supports the canonical project and model allowlist names and keeps authorization false by default", () => {
  const settings = googleAiSettings({
    GOOGLE_AI_PROJECT_ID: "canonical-project", GOOGLE_AI_QUOTA_PROJECT_ID: "legacy-project",
    GOOGLE_AI_APPROVED_MODELS: "gemini-3.8-flash", GOOGLE_AI_FREE_TIER_MODELS: "old-model",
  });
  assert.equal(settings.quotaProjectId, "canonical-project");
  assert.deepEqual(settings.freeTierModels, ["gemini-3.8-flash"]);
  assert.equal(settings.freeTierConfirmed, false);
  assert.deepEqual(googleAiSettings({GOOGLE_AI_APPROVED_MODELS: "", GOOGLE_AI_FREE_TIER_MODELS: "legacy-model"}).freeTierModels,
    ["legacy-model"]);
  const directory = mkdtempSync(join(tmpdir(), "dvs-google-config-"));
  const environment = { GOOGLE_AI_ENABLED: "true", GOOGLE_AI_API_KEY: key,
    GOOGLE_AI_PROJECT_ID: "canonical-project", GOOGLE_AI_FREE_TIER_ONLY: "true",
    GOOGLE_AI_APPROVED_MODELS: "gemini-3.8-flash,gemini-3.8-flash-tts",
    GOOGLE_AI_QUOTAS_JSON: JSON.stringify({
      "gemini-3.8-flash": {rpm: 5, tpm: 250_000, rpd: 20},
      "gemini-3.8-flash-tts": {rpm: 3, tpm: 10_000, rpd: 10},
    }) };
  const manager = new GoogleQuotaManager({environment, databasePath: join(directory, "quota.sqlite")});
  try {
    const report = inspectGoogleAiConfiguration(environment, manager);
    assert.equal(report.apiKeyPresent, true);
    assert.equal(report.userConfirmedFreeTierEligibility, false);
    assert.equal(report.billingStatusIndependentlyVerified, false);
    assert.equal(report.authorizedForRequests, false);
    assert(report.blockingIssues.some((issue) => issue.includes("GOOGLE_AI_FREE_TIER_CONFIRMED")));
    assert(!JSON.stringify(report).includes(key));
  } finally { manager.close(); rmSync(directory, {recursive: true, force: true}); }
});

test("blocks live model discovery until local free-tier authorization and model approval exist", async () => {
  const directory = mkdtempSync(join(tmpdir(), "dvs-google-inspection-"));
  let requests = 0;
  const service = new GoogleAiService({environment: {
    GOOGLE_AI_ENABLED: "true", GOOGLE_AI_API_KEY: key, GOOGLE_AI_PROJECT_ID: "test-project",
    GOOGLE_AI_FREE_TIER_ONLY: "true", GOOGLE_AI_QUOTA_DB: join(directory, "quota.sqlite"),
  }, credentials: {resolve: () => key}, fetch: async () => { requests++; return Response.json({models: []}); }});
  try {
    await assert.rejects(service.listModels(), /explicitly set GOOGLE_AI_FREE_TIER_CONFIRMED/);
    assert.equal(requests, 0);
  } finally { service.close(); rmSync(directory, {recursive: true, force: true}); }
});

test("configuration report blocks models without an application free-tier classification", () => {
  const directory = mkdtempSync(join(tmpdir(), "dvs-google-model-policy-"));
  const environment = {GOOGLE_AI_ENABLED: "true", GOOGLE_AI_API_KEY: key, GOOGLE_AI_PROJECT_ID: "test-project",
    GOOGLE_AI_FREE_TIER_ONLY: "true", GOOGLE_AI_FREE_TIER_CONFIRMED: "true",
    GOOGLE_AI_APPROVED_MODELS: "gemini-4-hydrogen,gemini-3.8-flash", GOOGLE_AI_TEXT_MODEL: "gemini-4-hydrogen",
    GOOGLE_AI_QUOTAS_JSON: JSON.stringify({"gemini-4-hydrogen": {rpm: 5, tpm: 250_000, rpd: 20},
      "gemini-3.8-flash": {rpm: 5, tpm: 250_000, rpd: 20}})};
  const manager = new GoogleQuotaManager({environment, databasePath: join(directory, "quota.sqlite")});
  try {
    const report = inspectGoogleAiConfiguration(environment, manager);
    assert.equal(report.userConfirmedFreeTierEligibility, true);
    assert.equal(report.billingStatusIndependentlyVerified, false);
    assert(report.blockingIssues.some((issue) => issue.includes("no registered free-tier approval")));
    assert.equal(report.authorizedForRequests, false);
  } finally { manager.close(); rmSync(directory, {recursive: true, force: true}); }
});

test("does not make requests while the Google AI feature flag is disabled", async () => {
  let calls = 0;
  const disabled = { ...environment, GOOGLE_AI_ENABLED: "false" };
  const service = new GoogleAiService({ credentials: { resolve: () => key }, environment: disabled,
    fetch: async () => { calls++; return Response.json({ models: [] }); },
  });
  await assert.rejects(service.listModels(), /GOOGLE_AI_ENABLED=true/);
  const health = await checkGoogleAi({ credentials: { resolve: () => key }, environment: disabled });
  assert.equal(health.available, false);
  assert.match(health.requirement, /GOOGLE_AI_ENABLED=true/);
  assert.equal(calls, 0);
});

test("discovers model capabilities and executes validated text and JSON requests", async () => {
  const logs: unknown[] = [];
  const requests: { url: string; body?: string; apiKey?: string }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const body = init?.body ? String(init.body) : undefined;
    requests.push({ url: url.href, body, apiKey: new Headers(init?.headers).get("x-goog-api-key") ?? undefined });
    if (url.pathname.endsWith("/models")) {
      return Response.json({ models: [
        { name: "models/gemini-3.8-flash", displayName: "Gemini Flash", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-3.8-flash-tts", displayName: "Gemini TTS", supportedGenerationMethods: ["generateContent"] },
      ] });
    }
    if (url.pathname.endsWith(":generateContent")) {
      return Response.json({ candidates: [{ content: { parts: [{ text: '{"answer":"ok"}' }] } }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3, totalTokenCount: 15 } });
    }
    throw new Error("Unexpected request " + url.pathname);
  };
  const service = new GoogleAiService({ credentials: { resolve: () => key }, environment,
    fetch: fetcher, log: (entry) => logs.push(entry) });
  const available = await service.listModels();
  assert.equal(available.length, 2);
  assert.equal((await service.validateModel("json")).name, "gemini-3.8-flash");
  const generated = await service.generate("json", "private prompt", z.object({ answer: z.string() }));
  assert.deepEqual(generated, { output: { answer: "ok" },
    usage: { promptTokens: 12, responseTokens: 3, thoughtTokens: undefined, totalTokens: 15 } });
  assert(requests.every(({ apiKey }) => apiKey === key));
  assert(!JSON.stringify(logs).includes(key));
  assert(!JSON.stringify(logs).includes("private prompt"));
});

test("maps invalid credentials to actionable health output without exposing the key", async () => {
  const result = await checkGoogleAi({
    credentials: { resolve: () => key }, environment,
    fetch: async () => new Response(JSON.stringify({ error: { message: "bad key " + key } }), { status: 401 }),
  });
  assert.equal(result.available, false);
  assert.match(result.requirement, /GOOGLE_AI_API_KEY/);
  assert(!JSON.stringify(result).includes(key));
});

test("retries transient model discovery failures and honors cancellation", async () => {
  let calls = 0;
  const logs: { status: string; operation: string }[] = [];
  const service = new GoogleAiService({ credentials: { resolve: () => key }, environment,
    fetch: async () => {
      calls++;
      if (calls === 1) return new Response("unavailable", { status: 503 });
      return Response.json({ models: [{ name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] }] });
    },
    log: (entry) => logs.push({ status: entry.status, operation: entry.operation }),
  });
  assert.equal((await service.listModels()).length, 1);
  assert.equal(calls, 2);
  assert.deepEqual(logs, [{ operation: "models.list", status: "retry" }, { operation: "models.list", status: "success" }]);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(service.listModels(controller.signal), (error: GoogleAiError) => error.kind === "cancelled");
});

test("limits concurrent API requests to the configured maximum", async () => {
  let inFlight = 0;
  let peak = 0;
  const service = new GoogleAiService({ credentials: { resolve: () => key }, environment,
    fetch: async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 20));
      inFlight--;
      return Response.json({ models: [{ name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] }] });
    },
  });
  await Promise.all([service.listModels(), service.listModels(), service.listModels()]);
  assert.equal(peak, 1);
});

test("uses the v1beta Interactions speech schema and returns audio usage without logging narration", async () => {
  const requests: { path: string; method: string; body: string }[] = [];
  const logs: unknown[] = [];
  let unexpectedPath = "";
  const service = new GoogleAiService({ credentials: { resolve: () => key }, environment,
    fetch: async (input, init) => {
      const request = input instanceof Request ? input : undefined;
      const url = request ? new URL(request.url) : new URL(String(input));
      const body = String(init?.body ?? (request ? await request.clone().text() : ""));
      requests.push({ path: url.pathname, method: init?.method ?? request?.method ?? "GET", body });
      if (url.pathname.endsWith("/models/gemini-3.8-flash-tts")) return Response.json({
        name: "models/gemini-3.8-flash-tts", supportedGenerationMethods: ["generateContent"],
      });
      if (url.pathname.endsWith("/interactions")) return Response.json({ status: "completed",
        output_audio: { data: Buffer.from("RIFFsampleWAVE").toString("base64"), mime_type: "audio/wav", sample_rate: 24000, channels: 1 },
        usage: { total_input_tokens: 9, total_output_tokens: 700, total_tokens: 709,
          output_tokens_by_modality: [{ modality: "AUDIO", tokens: 680 }] } });
      unexpectedPath = url.pathname;
      return new Response("unexpected", { status: 404 });
    }, log: (event) => logs.push(event),
  });
  let response;
  try {
    response = await service.generateSpeech({ model: "gemini-3.8-flash-tts", text: "private narration",
      voice: "Kore", language: "pt-BR", style: "measured documentary" });
  } catch (error) { assert.fail("Unexpected API endpoint " + unexpectedPath + " requests=" + JSON.stringify(requests) + ": " + String(error)); }
  assert.equal(response.mimeType, "audio/wav");
  assert.equal(response.audio.toString(), "RIFFsampleWAVE");
  assert.equal(response.usage?.outputAudioTokens, 680);
  assert(requests.some(({ path }) => path.includes("/v1beta/models")));
  const request = requests.find(({ path }) => path.endsWith("/interactions"));
  assert(request);
  assert.equal(request.method, "POST");
  const body = JSON.parse(request.body) as { model: string; input: { content: { text: string; annotations: { style: string }[] }[] }[]; response_format: { type: string }; generation_config: { speech_config: { voice: string; language: string }[] }; store: boolean };
  assert.equal(body.model, "gemini-3.8-flash-tts");
  assert.equal(body.input[0].content[0].annotations[0].style, "measured documentary");
  assert.equal(body.input[0].content[0].text, "private narration");
  assert.deepEqual(body.generation_config.speech_config, [{ voice: "Kore", language: "pt-BR" }]);
  assert.deepEqual(body.response_format, { type: "audio" });
  assert.equal(body.store, false);
  assert(!JSON.stringify(logs).includes("private narration"));
  assert(!JSON.stringify(logs).includes(key));
});

test("supports the legacy generateContent audio response for the validated 2.5 TTS model", async () => {
  const requests: { path: string; body: string }[] = [];
  const service = new GoogleAiService({ credentials: { resolve: () => key }, environment: {
    ...environment, GOOGLE_AI_FREE_TIER_MODELS: `${environment.GOOGLE_AI_FREE_TIER_MODELS},gemini-2.5-flash-preview-tts`,
  }, fetch: async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = request ? new URL(request.url) : new URL(String(input));
    const body = String(init?.body ?? (request ? await request.clone().text() : ""));
    requests.push({ path: url.pathname, body });
    if (url.pathname.endsWith("/models/gemini-2.5-flash-preview-tts")) return Response.json({
      name: "models/gemini-2.5-flash-preview-tts", supportedGenerationMethods: ["generateContent"],
    });
    if (url.pathname.includes(":generateContent")) return Response.json({
      candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from("pcm").toString("base64"), mimeType: "audio/L16;rate=24000" } }] } }],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 450, totalTokenCount: 462 },
    });
    return new Response("unexpected", { status: 404 });
  } });
  try {
    const response = await service.generateSpeech({ model: "gemini-2.5-flash-preview-tts", text: "Narração de teste.",
      voice: "Kore", language: "pt-BR", style: "documentary" });
    assert.equal(response.mimeType, "audio/L16;rate=24000");
    assert.equal(response.sampleRate, 24000);
    assert.equal(response.usage?.outputAudioTokens, 450);
    const generation = requests.find(({path}) => path.includes(":generateContent"));
    assert(generation);
    assert.match(generation.body, /AUDIO/);
    assert.match(generation.body, /Kore/);
  } finally { service.close(); }
});
