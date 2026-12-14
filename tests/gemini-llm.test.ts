import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { configSchema } from "../src/production/phase2/config.ts";
import { createGeminiLlm } from "../src/production/phase2/gemini-llm.ts";
import { generateThumbnailText, generateYouTubeMetadataCopy } from "../src/production/phase2/llm-content.ts";
import { draftScript, generateStoryboard, investigate, validateResearch } from "../src/production/phase2/research.ts";
import { geminiTextModels, defaultGeminiRoutes } from "../src/production/phase2/llm-routing.ts";

const key = "unit-test-key-never-print";
const environment = { GOOGLE_AI_ENABLED: "true", GOOGLE_AI_FREE_TIER_ONLY: "true", GOOGLE_AI_MAX_RETRIES: "0",
  GOOGLE_AI_PROJECT_ID: "unit-test-project",
  GOOGLE_AI_FREE_TIER_CONFIRMED: "true", GOOGLE_AI_FREE_TIER_MODELS: "gemini-3.8-flash,gemini-3.6-flash,gemma-4-31b-it",
  GOOGLE_AI_QUOTA_DB: join(tmpdir(), "dvs-google-llm-quota-" + process.pid + ".sqlite"),
  GOOGLE_AI_QUOTAS_JSON: JSON.stringify({
    "gemini-3.8-flash": { rpm: 500, tpm: 1_000_000, rpd: 50_000 },
    "gemini-3.6-flash": { rpm: 500, tpm: 1_000_000, rpd: 50_000 },
    "gemma-4-31b-it": { rpm: 500, tpm: 1_000_000, rpd: 50_000 },
  }), GOOGLE_AI_REQUEST_TIMEOUT_MS: "5000", GOOGLE_AI_MAX_CONCURRENCY: "2" };
const tempFile = (t: { after: (fn: () => void) => void }) => {
  const directory = mkdtempSync(join(tmpdir(), "dvs-gemini-llm-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, "responses.json");
};
const models = Object.keys(geminiTextModels).map((name) => ({ name: "models/" + name,
  supportedGenerationMethods: ["generateContent"], inputTokenLimit: 10000, outputTokenLimit: 4096, maxTemperature: 2 }));

test("routes independent tasks to discovered model IDs and persists a content-addressed response cache", async (t) => {
  const cacheFile = tempFile(t);
  let calls = 0;
  const outputSchema = { type: "object", properties: { ok: { type: "boolean" }, title: { type: "string", minLength: 3 } }, required: ["ok", "title"] };
  const requestBodies: Record<string, unknown>[] = [];
  const requestUrls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/models")) return Response.json({ models });
    if (url.pathname.endsWith(":generateContent")) {
      calls++;
      requestUrls.push(url.pathname);
      requestBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ candidates: [{ content: { parts: [{ text: '{"ok":true,"title":"Valid title"}' }] } }],
        usageMetadata: { promptTokenCount: 17, candidatesTokenCount: 3, totalTokenCount: 20 } });
    }
    throw new Error("Unexpected API route");
  };
  const config = configSchema.parse({ id: "gemini-route-test", topic: "Voyager", providers: { llm: "gemini",
    googleTaskModels: { scriptGeneration: "gemini-3.8-flash", metadataGeneration: "gemma-4-31b-it" } } });
  const llm = createGeminiLlm({ config, environment, credentials: { resolve: () => key }, fetch: fetcher, cacheFile });
  const first = await llm.generate('{"prompt":"same"}', new AbortController().signal, outputSchema, { task: "scriptGeneration" });
  const cached = await llm.generate('{"prompt":"same"}', new AbortController().signal, outputSchema, { task: "scriptGeneration" });
  const secondTask = await llm.generate('{"prompt":"same"}', new AbortController().signal, outputSchema, { task: "metadataGeneration" });
  assert.deepEqual(first.output, { ok: true, title: "Valid title" });
  assert.deepEqual(cached.output, first.output);
  assert.equal((cached.usage as { totalTokens: number }).totalTokens, 20);
  assert.deepEqual(secondTask.output, { ok: true, title: "Valid title" });
  assert.equal(calls, 2);
  assert.deepEqual(defaultGeminiRoutes.scriptGeneration, "gemini-3.8-flash");
  assert.equal(requestBodies[0].generationConfig && (requestBodies[0].generationConfig as Record<string, unknown>).responseJsonSchema !== undefined, true);
  const schema = (requestBodies[0].generationConfig as { responseJsonSchema: { properties: Record<string, unknown>; required: string[] } }).responseJsonSchema;
  assert.equal(Object.hasOwn(schema.properties, "title"), true);
  assert(schema.required.includes("title"));
  assert.equal(((requestBodies[0].generationConfig as Record<string, unknown>).thinkingConfig as Record<string, unknown>).thinkingLevel, "MEDIUM");
  assert(requestUrls[1].includes("gemma-4-31b-it"));
  assert.equal((requestBodies[1].generationConfig as Record<string, unknown>).responseJsonSchema, undefined);
  assert.equal((requestBodies[1].generationConfig as Record<string, unknown>).thinkingConfig, undefined);
  assert.equal(requestBodies[0].systemInstruction !== undefined, true);
});

test("repairs one malformed JSON response and preserves the requested schema", async (t) => {
  const cacheFile = tempFile(t);
  let generation = 0;
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/models")) return Response.json({ models });
    if (url.pathname.endsWith(":generateContent")) {
      generation++;
      const text = generation === 1 ? "not-json" : '{"ok":true}';
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }],
        usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 2, totalTokenCount: 4 } });
    }
    throw new Error("Unexpected API route");
  };
  const config = configSchema.parse({ id: "gemini-repair-test", topic: "Voyager", providers: { llm: "gemini" } });
  const llm = createGeminiLlm({ config, environment, credentials: { resolve: () => key }, fetch: fetcher, cacheFile });
  const result = await llm.generate("write json", new AbortController().signal,
    { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] }, { task: "scriptGeneration" });
  assert.deepEqual(result.output, { ok: true });
  assert.equal(generation, 2);
});

test("falls back from a rejected native schema to locally validated JSON once", async (t) => {
  const cacheFile = tempFile(t);
  const bodies: Record<string, unknown>[] = [];
  let generation = 0;
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/models")) return Response.json({ models });
    if (url.pathname.endsWith(":generateContent")) {
      generation++;
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (generation === 1) return Response.json({ error: { code: 400, message: "schema not accepted" } }, { status: 400 });
      return Response.json({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
        usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 } });
    }
    throw new Error("Unexpected API route");
  };
  const config = configSchema.parse({ id: "gemini-schema-fallback-test", topic: "Voyager", providers: { llm: "gemini" } });
  const llm = createGeminiLlm({ config, environment, credentials: { resolve: () => key }, fetch: fetcher, cacheFile });
  const result = await llm.generate("write JSON", new AbortController().signal,
    { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] }, { task: "scriptGeneration" });
  assert.deepEqual(result.output, { ok: true });
  assert.equal(generation, 2);
  assert((bodies[0].generationConfig as Record<string, unknown>).responseJsonSchema !== undefined);
  assert.equal((bodies[1].generationConfig as Record<string, unknown>).responseJsonSchema, undefined);
  assert(JSON.stringify(bodies[1].contents).includes("matches this schema exactly"));
});

test("blocks Gemini 4 Hydrogen while free-tier-only mode is on", async (t) => {
  const cacheFile = tempFile(t);
  let calls = 0;
  const config = configSchema.parse({ id: "gemini-paid-guard-test", topic: "Voyager", providers: { llm: "gemini",
    googleTaskModels: { scriptGeneration: "gemini-4-hydrogen" } } });
  const llm = createGeminiLlm({ config, environment, credentials: { resolve: () => key }, cacheFile,
    fetch: async () => { calls++; return Response.json({ models }); } });
  await assert.rejects(llm.generate("prompt", new AbortController().signal, { type: "object" }, { task: "scriptGeneration" }),
    /not registered as free-tier/);
  assert.equal(calls, 0);
});

test("falls back to Ollama without changing the expected response shape", async (t) => {
  const cacheFile = tempFile(t);
  let googleCalls = 0;
  let ollamaCalls = 0;
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/models")) return Response.json({ models });
    if (url.pathname.endsWith(":generateContent")) { googleCalls++; return new Response("unavailable", { status: 503 }); }
    if (url.pathname === "/api/chat") { ollamaCalls++; return Response.json({ message: { content: '{"ok":true}' } }); }
    throw new Error("Unexpected API route " + url.pathname);
  };
  const config = configSchema.parse({ id: "gemini-fallback-test", topic: "Voyager", providers: { llm: "gemini",
    llmFallbacks: [{ provider: "ollama", model: "llama3.1:8b" }] } });
  const llm = createGeminiLlm({ config, environment, credentials: { resolve: () => key }, fetch: fetcher, cacheFile });
  const result = await llm.generate("write json", new AbortController().signal,
    { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] }, { task: "scriptGeneration" });
  assert.deepEqual(result.output, { ok: true });
  assert.equal(googleCalls, 1);
  assert.equal(ollamaCalls, 1);
});

test("falls back to another discovered free Google model", async (t) => {
  const cacheFile = tempFile(t);
  const requested: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/models")) return Response.json({ models });
    if (url.pathname.endsWith(":generateContent")) {
      requested.push(url.pathname);
      if (url.pathname.includes("gemini-3.8-flash")) return new Response("missing", { status: 404 });
      return Response.json({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] });
    }
    throw new Error("Unexpected API route");
  };
  const config = configSchema.parse({ id: "gemini-model-fallback-test", topic: "Voyager", providers: { llm: "gemini",
    llmFallbacks: [{ provider: "gemini", model: "gemini-3.6-flash" }] } });
  const llm = createGeminiLlm({ config, environment, credentials: { resolve: () => key }, fetch: fetcher, cacheFile });
  const result = await llm.generate("write json", new AbortController().signal,
    { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] }, { task: "scriptGeneration" });
  assert.deepEqual(result.output, { ok: true });
  assert.equal(requested.length, 2);
  assert(requested[0].includes("gemini-3.8-flash"));
  assert(requested[1].includes("gemini-3.6-flash"));
});

test("writes localized, evidence-linked scripts and batches storyboard and image prompts", async () => {
  const signal = new AbortController().signal;
  const sceneCallCounts = { storyboard: 0, imagePrompts: 0 };
  for (const language of ["pt", "en"] as const) {
    const config = configSchema.parse({ id: "gemini-script-" + language, topic: "Voyager", language, duration: 60,
      providers: { llm: "gemini", googleTaskModels: { imagePromptGeneration: "gemini-3.6-flash" } } });
    const evidence = validateResearch(config, await investigate(config, signal));
    const llm = { provider: "gemini" as const, generate: async (prompt: string, _signal: AbortSignal, _schema?: object,
      options?: { task?: string }) => {
      const input = JSON.parse(prompt) as { verifiedFacts?: { id: string; heading: string }[]; facts?: { id: string; heading: string }[]; scenes?: { id: string }[] };
      if (options?.task === "scriptGeneration") {
        const rows = (input.verifiedFacts ?? input.facts ?? []).map(({ id, heading }) => ({ factId: id,
          heading: language === "pt" ? "A jornada: " + heading : "The journey: " + heading,
          paragraphs: [language === "pt" ? "A narrativa retoma o fato documentado." : "The narrative retells the documented fact."] }));
        return { output: { sections: rows }, usage: { totalTokens: 100 } };
      }
      if (options?.task === "scriptValidation") return { output: { unsupportedFactIds: [] } };
      if (options?.task === "storyboardGeneration") {
        sceneCallCounts.storyboard++;
        return { output: { scenes: (input.scenes ?? []).map(({ id }) => ({ id, visualDescription: "Conceptual scene " + id,
          imagePrompt: "Wide cinematic conceptual image " + id, keywords: ["Voyager", id] })) } };
      }
      if (options?.task === "imagePromptGeneration") {
        sceneCallCounts.imagePrompts++;
        return { output: { prompts: (input.scenes ?? []).map(({ id }) => ({ id, imagePrompt: "Generated prompt " + id })) } };
      }
      if (options?.task === "metadataGeneration") return { output: { titles: ["Voyager: " + (language === "pt" ? "Uma jornada" : "A journey")],
        intro: language === "pt" ? "Um documentário sobre a missão Voyager." : "A documentary about the Voyager mission.",
        tags: ["Voyager", "NASA", language], thumbnailText: {title: language === "pt" ? "Além do Sistema Solar" : "Beyond the Solar System",
          subtitle: language === "pt" ? "A missão Voyager" : "The Voyager mission"} }, usage: { totalTokens: 30 } };
      if (options?.task === "thumbnailTextGeneration") return { output: { title: language === "pt" ? "Além do Sistema Solar" : "Beyond the Solar System",
        subtitle: language === "pt" ? "A missão Voyager" : "The Voyager mission" } };
      throw new Error("Unexpected task " + options?.task);
    } };
    const draft = await draftScript(config, evidence, signal, llm);
    assert.equal(draft.language, language);
    assert(draft.sections.every(({ sourceIds, paragraphs }) => sourceIds.length > 0 && paragraphs.some(Boolean)));
    const board = await generateStoryboard(config, draft, signal, llm);
    assert.equal(board.length, draft.sections.length);
    assert(board.every(({ sourceIds, claimIds, imagePrompt }) => sourceIds.length > 0 && claimIds.length > 0 &&
      !imagePrompt.startsWith("Generated prompt") && imagePrompt.toLocaleLowerCase().includes("voyager")));
    const metadata = await generateYouTubeMetadataCopy(config, draft, llm, signal);
    assert(metadata.titles.length > 0 && metadata.tags.includes("NASA") && metadata.intro.length > 20);
    const thumbnail = await generateThumbnailText(config, draft, llm, signal);
    assert(thumbnail.title.length > 8 && thumbnail.subtitle.length > 4);
  }
  assert.deepEqual(sceneCallCounts, { storyboard: 2, imagePrompts: 2 });
});
