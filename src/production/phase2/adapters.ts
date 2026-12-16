import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { root } from "../io.ts";
import { checkComfyUI, defaultComfyUrl } from "./comfyui.ts";
import type { Config } from "./config.ts";
import { isNeural, neuralStatus } from "./neural-speech.ts";
import { chatterboxInstallationStatus, chatterboxRuntimeStatus } from "./chatterbox-provider.ts";
import { checkPexels } from "./pexels.ts";
import { Retryable } from "./runner.ts";
import { checkGoogleAi, checkGoogleTts } from "../google-ai.ts";
import { resolveRuntimePaths, runtimeChildEnvironment } from "./runtime-paths.ts";
import { GeneralSettingsStore } from "./general-settings.ts";
import { LlmConfigurationError } from "./cloud-llm.ts";

const text = z.string().trim().min(1);
const https = z.url({ protocol: /^https$/ });
export const candidateSchema = z.object({
  title: text, url: https, excerpt: z.string().default(""), accessedOn: z.iso.date(),
});
export type Candidate = z.output<typeof candidateSchema>;
export type WebSearch = { search: (topic: string, signal: AbortSignal) => Promise<Candidate[]> };
export type LlmTask = "topicAnalysis" | "researchSynthesis" | "narrativeStructure" | "scriptGeneration" | "scriptValidation" |
  "narrativeHooks" | "storyboardGeneration" | "imagePromptGeneration" | "translation" | "metadataGeneration" |
  "tagGeneration" | "thumbnailTextGeneration" | "historicalClaimExtraction" | "researchConflictAnalysis" | "outlineGeneration" |
  "scriptRevision" | "visualBibleGeneration" | "artDirection" | "negativePromptGeneration" | "promptValidation" |
  "thumbnailConceptGeneration" | "youtubeTitleGeneration" | "descriptionGeneration" | "hashtagGeneration" | "metadataValidation";
export type LlmRequestOptions = {
  task?: LlmTask;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
  jsonRepairAttempt?: boolean;
};
export type Llm = {
  provider?: "ollama" | "openai" | "gemini" | "groq" | "openrouter";
  generate: (prompt: string, signal: AbortSignal, schema?: object, options?: LlmRequestOptions) => Promise<{ output: unknown; usage?: unknown }>;
  close?: () => void;
};
export type SpeechRequest = { text: string; voice: string; language: string; rate: number };
export type ImageRequest = { prompt: string; width: number; height: number };
export type StockRequest = { keywords: string[]; kind: "image" | "footage" };
export type TranscriptionRequest = { file: string; language: string };
export type SpeechProvider = { synthesize: (request: SpeechRequest, output: string) => void };
export type ImageProvider = { generate: (request: ImageRequest, output: string) => void };
export type StockProvider = { discover: (request: StockRequest) => Candidate[] };
export type TranscriptionProvider = { transcribe: (request: TranscriptionRequest) => unknown };

function env(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Configure " + name + " before selecting its provider");
  return value;
}

function url(base: string, path: string) {
  const endpoint = new URL(base.replace(/\/$/, "") + path);
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
    throw new Error("Invalid provider base URL");
  }
  return endpoint;
}

const ollamaHost = () => process.env.DVS_OLLAMA_URL?.trim() || "http://127.0.0.1:11434";
const configuredOllamaModel = () => {try{return process.env.DVS_OLLAMA_MODEL?.trim()||new GeneralSettingsStore().get().ollamaModel;}catch{return process.env.DVS_OLLAMA_MODEL?.trim();}};

export function searxngUrl(base?: string, settings = process.env) {
  const endpoint = new URL(base?.trim() || settings.DVS_SEARXNG_URL?.trim() || "http://127.0.0.1:8888");
  if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
    endpoint.search || endpoint.hash) throw new Error("Use a SearXNG base URL without credentials, query or fragment");
  return endpoint.href.replace(/\/+$/, "");
}

export async function checkOllama(model = configuredOllamaModel(), fetcher: typeof fetch = fetch, endpointOverride?:string) {
  const models: string[] = [];
  try {
    const endpoint = url(endpointOverride?.trim()||ollamaHost(), "/api/tags");
    const response = await json(fetcher, endpoint, {}, new AbortController().signal, 3500);
    const installed = z.object({ models: z.array(z.object({ name: text })) }).parse(response);
    models.push(...new Set(installed.models.map(({ name }) => name)));
  } catch (error) {
    return { available: false, models, model, requirement: "Ollama model inventory unavailable. " +
      (error instanceof Error ? error.message : String(error)) };
  }
  const selected = model ?? (models.length === 1 ? models[0] : undefined);
  const available = selected ? models.includes(selected) : models.length > 0;
  return {
    available, models, model: selected,
    requirement: selected
      ? available ? "Installed model " + selected : "Model is absent from the Ollama server: " + selected
      : models.length ? "Select one installed Ollama model" : "The Ollama server has no installed models",
  };
}

async function json(fetcher: typeof fetch, endpoint: URL, init: RequestInit, signal: AbortSignal, timeoutMs = 45000) {
  let response: Response;
  try {
    response = await fetcher(endpoint, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Retryable("Provider timed out at " + endpoint.origin);
    }
    throw new Retryable("Provider unavailable at " + endpoint.origin);
  }
  if (response.status === 429 || response.status >= 500) throw new Retryable("Provider returned HTTP " + response.status);
  if (!response.ok) throw new ProviderHttpError(response.status);
  return await response.json() as unknown;
}

class ProviderHttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("Provider returned HTTP " + status);
    this.status = status;
  }
}

const searchLanguage = { pt: "pt-BR", en: "en-US", es: "es" };
type SearchOptions = { baseUrl?: string; language?: Config["language"]; timeoutMs?: number };

export function createSearch(
  name: "searxng" | "brave", fetcher: typeof fetch = fetch, settings = process.env, options: SearchOptions = {},
): WebSearch {
  const base = name === "searxng" ? searxngUrl(options.baseUrl, settings) : "https://api.search.brave.com";
  const token = settings.BRAVE_SEARCH_API_KEY;
  if (name === "brave" && !token) throw new Error("Configure BRAVE_SEARCH_API_KEY");
  const entry = z.object({ title: text, url: https, content: z.string().optional(), description: z.string().optional() });
  return { search: async (topic, signal) => {
    const endpoint = url(base, name === "searxng" ? "/search" : "/res/v1/web/search");
    endpoint.searchParams.set("q", topic);
    endpoint.searchParams.set(name === "searxng" ? "format" : "count", name === "searxng" ? "json" : "10");
    const headers: Record<string, string> = { Accept: "application/json" };
    if (name === "searxng") {
      if (options.language) endpoint.searchParams.set("language", searchLanguage[options.language]);
      endpoint.searchParams.set("categories", "general");
    } else if (token) headers["X-Subscription-Token"] = token;
    const response = await json(fetcher, endpoint, { headers }, signal, options.timeoutMs).catch((error: unknown) => {
      if (name === "searxng" && error instanceof ProviderHttpError && error.status === 403) {
        throw new Error("SearXNG refused JSON search (403). Enable json in search.formats and check instance access.");
      }
      throw error;
    });
    const list = name === "searxng"
      ? z.object({ results: z.array(z.unknown()) }).parse(response).results
      : z.object({ web: z.object({ results: z.array(z.unknown()) }).optional() }).parse(response).web?.results ?? [];
    return list.flatMap((result) => {
      const parsed = entry.safeParse(result);
      if (!parsed.success) return [];
      const { title, url: reference, content, description } = parsed.data;
      const cleanTitle = title.replace(/<[^>]*>/g, "").trim();
      if (!cleanTitle) return [];
      return [{ title: cleanTitle, url: reference, excerpt: (content ?? description ?? "").replace(/<[^>]*>/g, "").slice(0, 800),
        accessedOn: new Date().toISOString().slice(0, 10) }];
    }).slice(0, 15);
  } };
}

export async function checkSearxng(baseUrl?: string, fetcher: typeof fetch = fetch) {
  let endpoint: string | undefined;
  try {
    endpoint = searxngUrl(baseUrl);
    const candidates = await createSearch("searxng", fetcher, process.env, {
      baseUrl: endpoint, language: "en", timeoutMs: 12000,
    }).search("SearXNG", new AbortController().signal);
    return {
      available: candidates.length > 0, endpoint, results: candidates.length,
      requirement: candidates.length ? "Live JSON search returned results" : "JSON enabled. No usable results from the search engines",
    };
  } catch (error) {
    return { available: false, endpoint, results: 0,
      requirement: error instanceof Error ? error.message : String(error) };
  }
}

export function createLlm(name: "ollama" | "openai", model?: string, fetcher: typeof fetch = fetch, ollamaEndpoint?:string): Llm {
  const base = name === "ollama" ? ollamaEndpoint?.trim()||ollamaHost() : "https://api.openai.com";
  const selected = model ?? (name === "ollama" ? configuredOllamaModel() : process.env.DVS_OPENAI_MODEL?.trim());
  if(!selected)throw new LlmConfigurationError(name==="ollama"?"Choose an installed Ollama model in Settings → General → Provider defaults, or set DVS_OLLAMA_MODEL.":"Configure DVS_OPENAI_MODEL before selecting its provider");
  const token = name === "openai" ? env("OPENAI_API_KEY") : undefined;
  return { provider: name, generate: async (prompt, signal, schema, request = {}) => {
    const endpoint = url(base, name === "ollama" ? "/api/chat" : "/v1/chat/completions");
    const messages = [
      ...(request.systemInstruction ? [{ role: "system", content: request.systemInstruction }] : []),
      { role: "user", content: prompt },
    ];
    const common = { model: selected, messages };
    const body = name === "ollama"
      ? { ...common, ...(schema ? { format: schema } : {}), stream: true,
        ...(selected.startsWith("qwen3.5:") || selected.startsWith("gemma4:")
          ? { think: request.reasoningEffort ? request.reasoningEffort !== "none" : false } : {}),
        options: { num_predict: request.maxOutputTokens ?? 2048, num_ctx: ollamaContextSize(),
          temperature: request.temperature ?? (schema ? 0.2 : 0.7) } }
      : { ...common, response_format: { type: "json_object" } };
    if (name === "ollama") {
      const streamed = await ollamaChat(fetcher, endpoint, body, signal);
      const parsed = z.object({ message: z.object({ content: text }), prompt_eval_count: z.number().optional(),
        eval_count: z.number().optional(), prompt_eval_duration: z.number().optional(), eval_duration: z.number().optional(),
        total_duration: z.number().optional(), load_duration: z.number().optional(), done_reason:z.string().optional() }).parse(streamed.result);
      let output:unknown=parsed.message.content;
      if(schema){try{output=JSON.parse(parsed.message.content) as unknown;}catch(error){
        const reason=error instanceof Error?error.message:"invalid JSON";
        throw new Error(`Ollama ${request.task??"structured generation"} returned invalid JSON (${parsed.message.content.length} chars; done_reason=${parsed.done_reason??"unknown"}): ${reason}`);
      }}
      return { output,
        usage: { input: parsed.prompt_eval_count, output: parsed.eval_count,
          ...(parsed.prompt_eval_duration !== undefined ? { promptEvalDurationNs: parsed.prompt_eval_duration } : {}),
          ...(parsed.eval_duration !== undefined ? { evalDurationNs: parsed.eval_duration } : {}),
          ...(parsed.total_duration !== undefined ? { totalDurationNs: parsed.total_duration } : {}),
          ...(parsed.load_duration !== undefined ? { loadDurationNs: parsed.load_duration } : {}),
          timeToFirstTokenMs: streamed.timeToFirstTokenMs, requestDurationMs: streamed.requestDurationMs } };
    }
    const response = await json(fetcher, endpoint, {
      method: "POST", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    }, signal);
    const parsed = z.object({ choices: z.array(z.object({ message: z.object({ content: text }) })).min(1),
      usage: z.unknown().optional() }).parse(response);
    return { output: JSON.parse(parsed.choices[0].message.content) as unknown, usage: parsed.usage };
  } };
}

async function ollamaChat(fetcher: typeof fetch, endpoint: URL, body: unknown, signal: AbortSignal) {
  const started = performance.now();
  let response: Response;
  const configuredTimeout=Number(process.env.DVS_OLLAMA_REQUEST_TIMEOUT_MS??300000);
  const timeoutMs=Number.isFinite(configuredTimeout)?Math.min(900000,Math.max(1000,configuredTimeout)):300000;
  try {
    response = await fetcher(endpoint, { method: "POST", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error && error.name === "TimeoutError") throw new Retryable("Ollama request timed out");
    throw new Retryable("Ollama provider is unavailable");
  }
  if (response.status === 429 || response.status >= 500) throw new Retryable("Ollama returned HTTP " + response.status);
  if (!response.ok) {
    if(response.status===404){
      const selected=z.object({model:z.string()}).safeParse(body);
      throw new Error(`Ollama returned HTTP 404 at ${endpoint.origin}${endpoint.pathname}${selected.success?` for model '${selected.data.model}'`:""}. Select an installed model in Settings or the project configuration.`);
    }
    throw new ProviderHttpError(response.status);
  }
  if (response.headers.get("content-type")?.includes("application/json")) {
    const result = z.record(z.string(), z.unknown()).parse(await response.json());
    const message = z.object({ content: z.string().optional() }).passthrough().optional().parse(result.message);
    if (!message?.content?.trim()) throw new Error("Ollama returned an empty completion");
    const completed = { ...result, message };
    return { result: completed, timeToFirstTokenMs: undefined, requestDurationMs: performance.now() - started };
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Ollama returned an empty streaming response");
  const decoder = new TextDecoder();
  let pending = "";
  let content = "";
  let timeToFirstTokenMs: number | undefined;
  let result: Record<string, unknown> | undefined;
  const accept = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const chunk = z.record(z.string(), z.unknown()).parse(JSON.parse(trimmed));
    const message = z.object({ content: z.string().optional() }).passthrough().optional().parse(chunk.message);
    if (message?.content) {
      if (timeToFirstTokenMs === undefined) timeToFirstTokenMs = performance.now() - started;
      content += message.content;
    }
    if (chunk.done === true) result = chunk;
  };
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split(/\r?\n/u);
      pending = lines.pop() ?? "";
      for (const line of lines) accept(line);
      if (done) break;
    }
    if (pending.trim()) accept(pending);
  } finally { reader.releaseLock(); }
  if (!result) throw new Error("Ollama stream ended without completion metadata");
  const finalMessage = z.object({ content: z.string().optional() }).passthrough().optional().parse(result.message);
  return { result: { ...result, message: { ...finalMessage, content } }, timeToFirstTokenMs,
    requestDurationMs: performance.now() - started };
}

function ollamaContextSize(): number {
  const configured = process.env.DVS_OLLAMA_CONTEXT_SIZE?.trim();
  if (!configured) return 4096;
  const parsed = Number(configured);
  if (!Number.isSafeInteger(parsed) || parsed < 1024 || parsed > 32768) {
    throw new Error("DVS_OLLAMA_CONTEXT_SIZE must be an integer between 1024 and 32768");
  }
  return parsed;
}

/** Release only an explicitly project-scoped Ollama model before another local GPU provider starts. */
export async function unloadOllamaModel(model: string, endpoint: string, fetcher: typeof fetch, signal: AbortSignal) {
  const psEndpoint = url(endpoint, "/api/ps");
  const inventory = z.object({models:z.array(z.object({name:z.string()}))}).parse(
    await json(fetcher, psEndpoint, {}, signal, 5000));
  if (!inventory.models.some((entry)=>entry.name===model)) return {model,unloaded:false,alreadyReleased:true};
  await json(fetcher, url(endpoint,"/api/generate"), {method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({model,prompt:"",stream:false,keep_alive:0})}, signal, 30000);
  const verify=z.object({models:z.array(z.object({name:z.string()}))}).parse(await json(fetcher,psEndpoint,{},signal,5000));
  if(verify.models.some((entry)=>entry.name===model)) throw new Retryable("Ollama did not release the project model from GPU memory");
  return {model,unloaded:true,alreadyReleased:false};
}

const bridges = {
  piper: "DVS_PIPER_BRIDGE", kokoro: "DVS_KOKORO_BRIDGE", elevenlabs: "DVS_ELEVENLABS_BRIDGE",
  comfyui: "DVS_COMFYUI_BRIDGE", pexels: "DVS_PEXELS_BRIDGE", pixabay: "DVS_PIXABAY_BRIDGE",
  "faster-whisper": "DVS_FASTER_WHISPER_BRIDGE",
} as const;
type Bridge = keyof typeof bridges;

const credentialRequired: Partial<Record<Bridge, string>> = {
  elevenlabs: "ELEVENLABS_API_KEY", pexels: "PEXELS_API_KEY", pixabay: "PIXABAY_API_KEY",
};

function commandWorks(program: string, args: string[]) {
  return spawnSync(program, args, { windowsHide: true, timeout: 4000, stdio: "ignore" }).status === 0;
}

export function bridge(name: Bridge, action: string, request: unknown): unknown {
  const credential = credentialRequired[name];
  if (credential) env(credential);
  const localPython = name === "faster-whisper" && !process.env[bridges[name]]?.trim()
    ? process.env.DVS_WHISPER_PYTHON?.trim() || resolveRuntimePaths(root).whisperPython
    : undefined;
  const localScript = join(root, "src", "production", "phase2", "faster-whisper-bridge.py");
  const program = localPython && existsSync(localPython) && existsSync(localScript) ? localPython : env(bridges[name]);
  const args = localPython && program === localPython ? [localScript, action] : [action];
  const result = spawnSync(program, args, {
    input: JSON.stringify(request), encoding: "utf8", timeout: name === "faster-whisper" && action === "transcribe" ? 1_800_000 : 180_000,
    windowsHide: true, maxBuffer: 32_000_000, env: runtimeChildEnvironment(),
  });
  if (result.error || result.status !== 0) throw new Error(name + " bridge failed on " + action);
  return JSON.parse(result.stdout) as unknown;
}

export async function providerChecks(config?: Config, options: { providerIds?: readonly string[] } = {}) {
  const requested = options.providerIds ? new Set(options.providerIds) : undefined;
  const shouldCheck = (provider: string) => !requested || requested.has(provider);
  const localComfyUI = config?.providers.comfyui;
  const [ollama, searxng, comfyui, pexels, googleAi, googleTts, chatterbox] = await Promise.all([
    shouldCheck("ollama") ? checkOllama(config?.providers.llm === "ollama" ? config.providers.model : undefined, fetch, config?.providers.ollamaEndpoint) : undefined,
    shouldCheck("searxng") ? checkSearxng(config?.providers.searchUrl) : undefined,
    shouldCheck("comfyui") && !process.env.DVS_COMFYUI_BRIDGE?.trim() ? checkComfyUI(localComfyUI?.endpoint??config?.providers.comfyuiEndpoint, localComfyUI?.checkpoint??config?.providers.comfyuiCheckpoint) : undefined,
    shouldCheck("pexels") ? checkPexels(true) : undefined,
    shouldCheck("google-ai") ? checkGoogleAi() : undefined,
    shouldCheck("google-tts") ? checkGoogleTts(config?.providers.googleTts.model) : undefined,
    shouldCheck("chatterbox") ? (options.providerIds?.includes("chatterbox") || config?.providers.tts === "chatterbox"
      ? chatterboxRuntimeStatus() : Promise.resolve(chatterboxInstallationStatus())) : undefined,
  ]);
  type CheckResult = { available: boolean; requirement: string; model?: string; models?: string[]; modelDetails?: unknown[]; endpoint?: string; results?: number };
  const entries: Record<string, CheckResult> = {};
  const add = (provider: string, result: CheckResult | undefined) => { if (shouldCheck(provider) && result) entries[provider] = result; };
  add("editorial", { available: true, requirement: "Reviewed evidence catalog" });
  add("catalog", { available: true, requirement: "Reviewed evidence catalog" });
  add("illustration", { available: true, requirement: "Built-in illustrations" });
  add("aligned", { available: true, requirement: "Measured speech segments" });
  add("local-catalog", { available: true, requirement: "Verified local media rights" });
  if (shouldCheck("ffmpeg")) add("ffmpeg", { available: commandWorks("ffmpeg", ["-version"]) && commandWorks("ffprobe", ["-version"]), requirement: "FFmpeg and FFprobe on PATH" });
  if (shouldCheck("espeak")) add("espeak", { available: commandWorks("espeak-ng", ["--version"]), requirement: "eSpeak NG on PATH" });
  if (shouldCheck("windows-sapi")) add("windows-sapi", { available: process.platform === "win32" && commandWorks("powershell.exe", ["-NoProfile", "-Command", "exit 0"]), requirement: "Windows Desktop voice selected in configuration" });
  add("ollama", ollama);
  add("openai", { available: Boolean(process.env.OPENAI_API_KEY && (config?.providers.model || process.env.DVS_OPENAI_MODEL)), requirement: "OPENAI_API_KEY and model" });
  add("searxng", searxng);
  add("brave", { available: Boolean(process.env.BRAVE_SEARCH_API_KEY), requirement: "BRAVE_SEARCH_API_KEY" });
  add("google-ai", googleAi);
  add("google-tts", googleTts);
  add("chatterbox", chatterbox ? {available: chatterbox.available, requirement: chatterbox.available
    ? `Local Chatterbox ${chatterbox.version} on ${chatterbox.device}` : chatterbox.detail ?? "Chatterbox runtime is unavailable"} : undefined);
  for (const [provider, variable] of Object.entries(bridges)) {
    if (!shouldCheck(provider)) continue;
    const secret = credentialRequired[provider as Bridge];
    const program = process.env[variable];
    if (provider === "pexels") {
      if (pexels) entries[provider] = pexels;
      continue;
    }
    if (provider === "comfyui" && comfyui) {
      entries[provider] = config?.providers.image === "comfyui" && !localComfyUI && comfyui.available
        ? { ...comfyui, available: false, requirement: "Run providers use-comfyui to select a checkpoint for the project" }
        : comfyui;
      continue;
    }
    if (provider === "faster-whisper" && !program?.trim()) {
      try {
        const local = process.env.DVS_WHISPER_PYTHON?.trim() || resolveRuntimePaths(root).whisperPython;
        const checked = existsSync(local) ? bridge("faster-whisper", "check", {}) as { available?: boolean; model?: string; device?: string } : {};
        entries[provider] = checked.available
          ? { available: true, model: checked.model, requirement: "Local Faster Whisper " + checked.model + " on " + checked.device }
          : { available: false, requirement: "Install the local Faster Whisper package and model" };
      } catch (error) {
        entries[provider] = { available: false, requirement: error instanceof Error ? error.message : "Faster Whisper is unavailable" };
      }
      continue;
    }
    if (isNeural(provider) && !program?.trim()) {
      entries[provider] = neuralStatus(provider, config);
      continue;
    }
    entries[provider] = {
      available: Boolean(program && (!secret || process.env[secret]) && commandWorks(program, ["check"])),
      requirement: variable + (secret ? " and " + secret : ""),
    };
  }
  const selection: string[] = config ? Object.values({
    llm: config.providers.llm, search: config.providers.search, tts: config.providers.tts,
    transcription: config.providers.transcription, image: config.providers.image, stock: config.providers.stock,
  }).map((provider) => provider === "gemini" ? "google-ai" : provider) : [];
  if (config?.providers.tts === "gemini") selection.push("google-tts");
  return Object.entries(entries).filter(([id]) => shouldCheck(id))
    .map(([id, details]) => ({ id, ...details, selected: selection.includes(id) || id === "ffmpeg" }));
}

function loopbackOrigin(value:string){
  try{const url=new URL(value);const host=url.hostname.toLowerCase();return (url.protocol==="http:"||url.protocol==="https:")&&
    (host==="localhost"||host==="::1"||host==="[::1]"||host==="127.0.0.1"||/^127(?:\.\d{1,3}){3}$/u.test(host));}catch{return false;}
}

/** Diagnostics probes only loopback services; remote endpoints and paid APIs are never contacted. */
export async function localProviderDiagnostics(config?:Config, fetcher:typeof fetch=fetch){
  const ollamaEndpoint=config?.providers.ollamaEndpoint??process.env.DVS_OLLAMA_URL?.trim()??"http://127.0.0.1:11434";
  const comfyEndpoint=config?.providers.comfyui?.endpoint??config?.providers.comfyuiEndpoint??process.env.DVS_COMFYUI_URL?.trim()??defaultComfyUrl;
  const ollamaChecked=loopbackOrigin(ollamaEndpoint);
  const comfyChecked=loopbackOrigin(comfyEndpoint)&&!process.env.DVS_COMFYUI_BRIDGE?.trim();
  const [ollama,comfy]=await Promise.all([
    ollamaChecked?checkOllama(config?.providers.llm==="ollama"?config.providers.model:undefined,fetcher,ollamaEndpoint):Promise.resolve(undefined),
    comfyChecked?checkComfyUI(comfyEndpoint,config?.providers.comfyui?.checkpoint??config?.providers.comfyuiCheckpoint):Promise.resolve(undefined),
  ]);
  return {
    ollama:{checked:ollamaChecked,reachable:ollama?(!ollama.requirement.startsWith("Ollama model inventory unavailable.")):false,
      modelCount:ollama?.models.length??null,selectedModelAvailable:ollama?.model?ollama.models.includes(ollama.model):null},
    comfyui:{checked:comfyChecked,reachable:comfy?.reachable??false,modelCount:comfy?.models.length??null,
      selectedModelAvailable:comfy?.available??null},
  };
}
