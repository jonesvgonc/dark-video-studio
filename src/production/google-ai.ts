import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig, type GenerateContentResponse, type Model } from "@google/genai";
import { z } from "zod";
import { GoogleQuotaManager, GoogleQuotaWaitError, nextPacificReset } from "./google-quota.ts";
import { resolveGoogleApiKey } from "./secure-credentials.ts";

export const googleModelRegistry = {
  text: {
    env: "GOOGLE_AI_TEXT_MODEL",
    fallback: "gemini-3.8-flash",
    capability: "generateContent",
    freeTier: true,
  },
  json: {
    env: "GOOGLE_AI_JSON_MODEL",
    fallback: "gemini-3.8-flash",
    capability: "generateContent",
    freeTier: true,
  },
  tts: {
    env: "GOOGLE_AI_TTS_MODEL",
    fallback: "gemini-3.8-flash-tts",
    capability: "generateContent",
    freeTier: true,
  },
} as const;

export type GoogleModelRole = keyof typeof googleModelRegistry;
export type GoogleModelRegistry = Record<GoogleModelRole, string>;
export type GoogleCredentialSource = { resolve: () => string | undefined };
export type GoogleRequestEvent = {
  operation: "models.list" | "models.get" | "generateContent" | "interactions.create" | "voices.list";
  model?: string;
  attempt?: number;
  durationMs: number;
  status: "success" | "retry" | "error";
  code?: string;
  usage?: GoogleUsage;
};
export type GoogleUsage = {
  promptTokens?: number;
  responseTokens?: number;
  thoughtTokens?: number;
  totalTokens?: number;
  inputAudioTokens?: number;
  outputAudioTokens?: number;
};
export type GoogleSpeechResponse = { audio: Buffer; mimeType: string; sampleRate?: number; channels?: number; usage?: GoogleUsage };
export type GoogleSpeechRequest = {
  model: string; text: string; voice: string; language: string; style: string; signal?: AbortSignal; maxRetries?: number; scopeId?: string;
};
export const googleTtsModels = {
  "gemini-3.8-flash-tts": { freeTier: true, inputTokenLimit: 8192, outputTokenLimit: 16384, protocol: "interactions" },
  "gemini-3.8-flash-lite-tts": { freeTier: true, inputTokenLimit: 8192, outputTokenLimit: 16384, protocol: "interactions" },
  "gemini-3.1-flash-tts-preview": { freeTier: true, inputTokenLimit: 8192, outputTokenLimit: 16384, protocol: "generateContent" },
  "gemini-2.5-flash-preview-tts": { freeTier: true, inputTokenLimit: 8192, outputTokenLimit: 16384, protocol: "generateContent" },
} as const;

const thinkingLevelValue = { minimal: ThinkingLevel.MINIMAL, low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH } as const;
const bool = (value: string | undefined, fallback: boolean) => {
  if (value === undefined || !value.trim()) return fallback;
  if (/^(true|1|yes)$/i.test(value.trim())) return true;
  if (/^(false|0|no)$/i.test(value.trim())) return false;
  throw new Error("GOOGLE_AI_ENABLED and GOOGLE_AI_FREE_TIER_ONLY must be true or false");
};
export function googleAiSettings(environment = process.env) {
  const model = (role: GoogleModelRole) => environment[googleModelRegistry[role].env]?.trim() || googleModelRegistry[role].fallback;
  return {
    enabled: bool(environment.GOOGLE_AI_ENABLED, false),
    freeTierOnly: bool(environment.GOOGLE_AI_FREE_TIER_ONLY, true),
    freeTierConfirmed: /^(true|1|yes)$/i.test(environment.GOOGLE_AI_FREE_TIER_CONFIRMED?.trim() ?? ""),
    freeTierModels: (environment.GOOGLE_AI_APPROVED_MODELS?.trim() || environment.GOOGLE_AI_FREE_TIER_MODELS?.trim() || "")
      .split(",").map((value) => value.trim()).filter(Boolean),
    quotaProjectId: environment.GOOGLE_AI_PROJECT_ID?.trim() || environment.GOOGLE_AI_QUOTA_PROJECT_ID?.trim() || "default",
    maxRetries: integerFrom(environment.GOOGLE_AI_MAX_RETRIES, 2, 0, 8),
    timeoutMs: integerFrom(environment.GOOGLE_AI_REQUEST_TIMEOUT_MS, 60000, 1000, 600000),
    maxConcurrency: integerFrom(environment.GOOGLE_AI_MAX_CONCURRENCY, 2, 1, 32),
    models: { text: model("text"), json: model("json"), tts: model("tts") },
  };
}

function integerFrom(raw: string | undefined, fallback: number, min: number, max: number) {
  if (raw === undefined || !raw.trim()) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error("Google AI request settings contain an invalid integer");
  return value;
}

export type GoogleAiErrorKind = "authentication" | "permission" | "rate-limit" | "unavailable" | "request" | "cancelled";
export class GoogleAiError extends Error {
  readonly kind: GoogleAiErrorKind;
  readonly status?: number;
  constructor(kind: GoogleAiErrorKind, message: string, status?: number) {
    super(message);
    this.name = "GoogleAiError";
    this.kind = kind;
    this.status = status;
  }
}

function codeOf(error: unknown) {
  if (error && typeof error === "object" && "status" in error && typeof error.status === "number") return error.status;
  if (error && typeof error === "object" && "code" in error && typeof error.code === "number") return error.code;
  return undefined;
}
function classify(error: unknown, signal?: AbortSignal): GoogleAiError {
  if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
    return new GoogleAiError("cancelled", "Google AI request was cancelled");
  }
  if (error instanceof GoogleAiError) return error;
  if (error instanceof SyntaxError || error instanceof z.ZodError) {
    return new GoogleAiError("request", "Google AI response did not match the expected format.");
  }
  const status = codeOf(error);
  const message = status === 400 ? "Google AI rejected the request. Check the model and request settings."
    : status === 401 || status === 403 ? "Google AI authentication failed. Check GOOGLE_AI_API_KEY and API access."
      : status === 404 ? "Google AI could not find the requested model. Check the model registry."
        : status === 429 ? "Google AI rate limit reached. Retry later or check the API quota."
          : status !== undefined && status >= 500 ? "Google AI service is temporarily unavailable."
            : "Google AI request failed. Check the local network and provider configuration.";
  const kind = status === 401 ? "authentication" : status === 403 ? "permission" : status === 429 ? "rate-limit"
    : status !== undefined && status >= 500 ? "unavailable" : status === 400 || status === 404 ? "request" : "unavailable";
  return new GoogleAiError(kind, message, status);
}
function retryAfterMs(error: unknown) {
  if (!error || typeof error !== "object") return undefined;
  const source = error as { headers?: Headers | Record<string, string>; response?: { headers?: Headers | Record<string, string> }; details?: unknown[] };
  const headers = source.response?.headers ?? source.headers;
  const raw = headers instanceof Headers ? headers.get("retry-after")
    : headers && "retry-after" in headers ? headers["retry-after"] : undefined;
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(raw);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  const info = source.details?.find((detail) => detail && typeof detail === "object" && JSON.stringify(detail).includes("RetryInfo")) as
    { retryDelay?: string } | undefined;
  const delay = info?.retryDelay?.match(/^(\d+(?:\.\d+)?)(s|ms)$/);
  return delay ? Math.ceil(Number(delay[1]) * (delay[2] === "s" ? 1000 : 1)) : undefined;
}

function usageOf(response: GenerateContentResponse): GoogleUsage | undefined {
  const usage = response.usageMetadata;
  if (!usage) return undefined;
  return {
    promptTokens: usage.promptTokenCount,
    responseTokens: usage.candidatesTokenCount,
    thoughtTokens: usage.thoughtsTokenCount,
    totalTokens: usage.totalTokenCount,
  };
}
function modelId(model: Model) {
  return model.name?.replace(/^models\//, "");
}
const discovery = z.array(z.object({
  name: z.string().min(1),
  displayName: z.string().optional(),
  description: z.string().optional(),
  supportedActions: z.array(z.string()).default([]),
  inputTokenLimit: z.number().optional(),
  outputTokenLimit: z.number().optional(),
  maxTemperature: z.number().optional(),
}));

export class GoogleAiService {
  private readonly client: GoogleGenAI;
  private readonly speechClient: GoogleGenAI;
  private readonly speechModels = new Map<string, Promise<{ name: string; inputTokenLimit?: number; outputTokenLimit?: number }>>();
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  private readonly settings: ReturnType<typeof googleAiSettings>;
  private readonly quota: GoogleQuotaManager;
  private readonly ownsQuota: boolean;
  private readonly quotaScopeId?: string;
  private readonly googleProjectConfigured: boolean;

  constructor(options: {
    credentials?: GoogleCredentialSource;
    models?: GoogleModelRegistry;
    fetch?: typeof fetch;
    log?: (event: GoogleRequestEvent) => void;
    now?: () => number;
    environment?: NodeJS.ProcessEnv;
    enabled?: boolean;
    quotaManager?: GoogleQuotaManager;
    quotaDbPath?: string;
    quotaScopeId?: string;
  } = {}) {
    const environment = options.environment ?? process.env;
    this.settings = googleAiSettings(environment);
    this.googleProjectConfigured = Boolean(environment.GOOGLE_AI_PROJECT_ID?.trim() || environment.GOOGLE_AI_QUOTA_PROJECT_ID?.trim());
    this.ownsQuota = !options.quotaManager;
    this.quota = options.quotaManager ?? new GoogleQuotaManager({ environment,
      ...(options.quotaDbPath ? { databasePath: options.quotaDbPath } : {}) });
    this.quotaScopeId = options.quotaScopeId;
    const credentials=options.credentials??{resolve:()=>resolveGoogleApiKey(environment)};
    const key=credentials.resolve();
    if (options.enabled ?? this.settings.enabled) {
      if (!key) throw new GoogleAiError("authentication", "Configure a Google API key in the local environment or save one to the Windows protected credential store.");
    }
    if (!key) throw new GoogleAiError("authentication", "Configure a Google API key in the local environment or save one to the Windows protected credential store.");
    const httpOptions = {
      timeout: this.settings.timeoutMs,
      // Keep HTTP status retries in the shared GoogleAiService loop, where each
      // retry gets its own quota reservation and Retry-After is respected.
      retryOptions: { attempts: 1, initialDelay: 100, maxDelay: 1000, jitter: 0, httpStatusCodes: [] },
      ...(options.fetch ? { fetch: options.fetch as never } : {}),
    };
    this.client = new GoogleGenAI({
      apiKey: key,
      httpOptions,
    });
    this.speechClient = new GoogleGenAI({ apiKey: key, apiVersion: "v1beta", httpOptions });
    this.models = { ...this.settings.models, ...options.models };
    this.log = options.log ?? (() => {});
    this.now = options.now ?? Date.now;
  }

  readonly models: GoogleModelRegistry;
  private readonly log: (event: GoogleRequestEvent) => void;
  private readonly now: () => number;

  close() { if (this.ownsQuota) this.quota.close(); }

  private async limit<T>(signal: AbortSignal | undefined, operation: () => Promise<T>): Promise<T> {
    if (signal?.aborted) throw classify(signal.reason, signal);
    let acquired = false;
    if (this.active >= this.settings.maxConcurrency) {
      await new Promise<void>((resolve, reject) => {
        const release = () => {
          acquired = true;
          signal?.removeEventListener("abort", abort);
          resolve();
        };
        const abort = () => {
          const index = this.waiting.indexOf(release);
          if (index >= 0) this.waiting.splice(index, 1);
          reject(classify(signal?.reason, signal));
        };
        this.waiting.push(release);
        signal?.addEventListener("abort", abort, { once: true });
      });
    }
    if (!acquired) this.active++;
    try { return await operation(); }
    finally {
      if (this.waiting.length) this.waiting.shift()?.();
      else this.active--;
    }
  }

  private async run<T>(
    operation: GoogleRequestEvent["operation"], model: string | undefined, signal: AbortSignal | undefined,
    execute: (attempt: number) => Promise<T>,
    usageOfResult?: (value: T) => GoogleUsage | undefined, maxRetries = this.settings.maxRetries,
    quota?: { estimatedTokens: number; requestHash: string; scopeId?: string },
  ) {
    return this.limit(signal, async () => {
      for (let attempt = 0; ; attempt++) {
        const started = this.now();
        const reservation = quota && model ? this.quota.reserve(model, operation, quota.estimatedTokens,
          quota.requestHash, quota.scopeId ?? this.quotaScopeId) : undefined;
        try {
          const value = await execute(attempt);
          const usage = usageOfResult?.(value);
          if (reservation) this.quota.complete(reservation, { ok: true, actualTokens: usage?.totalTokens,
            inputTokens: usage?.promptTokens,
            // Gemini text output pricing includes thinking tokens; keep the quota
            // cost ledger's output modality count aligned with that billable total.
            outputTokens: usage?.responseTokens === undefined ? undefined : usage.responseTokens + (usage.thoughtTokens ?? 0) });
          this.log({ operation, model, attempt: attempt + 1, durationMs: Math.max(0, this.now() - started),
            status: "success", usage });
          return value;
        } catch (cause) {
          const error = classify(cause, signal);
          const retryable = error.kind === "rate-limit" || error.kind === "unavailable";
          const retryDelay = error.kind === "rate-limit" ? retryAfterMs(cause) : undefined;
          const retry = retryable && attempt < maxRetries && !signal?.aborted &&
            (error.kind !== "rate-limit" || retryDelay !== undefined && retryDelay <= 30_000);
          const nextAvailableAt = error.kind === "rate-limit" && !retry && model
            ? new Date(this.now() + (retryDelay ?? Math.max(60_000,
              nextPacificReset(new Date(this.now())).getTime() - this.now()))).toISOString() : undefined;
          if (reservation) this.quota.complete(reservation, { ok: false, cancelled: error.kind === "cancelled", code: error.kind, retry,
            ...(nextAvailableAt ? { nextAvailableAt } : {}) });
          this.log({ operation, model, attempt: attempt + 1, durationMs: Math.max(0, this.now() - started),
            status: retry ? "retry" : "error", code: error.kind });
          if (!retry) {
            if (nextAvailableAt && model && quota) {
              this.quota.defer(model, operation, quota.requestHash, quota.estimatedTokens, nextAvailableAt, quota.scopeId ?? this.quotaScopeId);
              throw new GoogleQuotaWaitError("provider-rate-limit", model, nextAvailableAt,
                `Google returned HTTP 429. The request is queued until ${nextAvailableAt}.`);
            }
            throw error;
          }
          await new Promise<void>((resolve, reject) => {
            const finish = () => {
              signal?.removeEventListener("abort", abort);
              resolve();
            };
            const timer = setTimeout(finish, error.kind === "rate-limit" ? retryDelay! : Math.min(8000, 250 * 2 ** attempt));
            const abort = () => {
              clearTimeout(timer);
              signal?.removeEventListener("abort", abort);
              reject(classify(signal?.reason, signal));
            };
            signal?.addEventListener("abort", abort, { once: true });
          });
        }
      }
    });
  }

  async listModels(signal?: AbortSignal) {
    this.ensureEnabled();
    if (this.settings.freeTierOnly) {
      if (!this.settings.freeTierConfirmed) throw new GoogleAiError("permission",
        "Model inspection is blocked until you verify the Google project's billing status and explicitly set GOOGLE_AI_FREE_TIER_CONFIRMED=true.");
      if (!this.googleProjectConfigured) throw new GoogleAiError("permission",
        "Set GOOGLE_AI_PROJECT_ID to the Google Cloud project used by this API key before inspecting models.");
      if (!this.quota.approvedModels.size) throw new GoogleAiError("permission",
        "Add at least one exact model ID to GOOGLE_AI_APPROVED_MODELS before making Google API requests.");
    }
    const collected = await this.run("models.list", undefined, signal, async () => {
      const models: Model[] = [];
      const pager = await this.client.models.list({ config: { pageSize: 100, queryBase: true, abortSignal: signal } });
      for await (const model of pager) {
        models.push(model);
      }
      return models;
    });
    return discovery.parse(collected.flatMap((model) => {
      const name = modelId(model);
      return name ? [{ name, displayName: model.displayName, description: model.description,
        supportedActions: model.supportedActions, inputTokenLimit: model.inputTokenLimit, outputTokenLimit: model.outputTokenLimit,
        maxTemperature: model.maxTemperature }] : [];
    }));
  }

  async validateModel(role: GoogleModelRole, signal?: AbortSignal) {
    this.ensureEnabled();
    const model = this.models[role];
    if (this.settings.freeTierOnly && !googleModelRegistry[role].freeTier) {
      throw new GoogleAiError("permission", "Model " + model + " is not marked as available on the Gemini free tier.");
    }
    const available = await this.listModels(signal);
    const entry = available.find((candidate) => candidate.name === model);
    if (!entry) throw new GoogleAiError("request", "Configured Google AI model is unavailable: " + model, 404);
    if (!entry.supportedActions.includes(googleModelRegistry[role].capability)) {
      throw new GoogleAiError("request", "Model " + model + " does not support " + role + ".", 400);
    }
    return entry;
  }

  async validateSpeechModel(model: string, signal?: AbortSignal) {
    this.ensureEnabled();
    const registered = googleTtsModels[model as keyof typeof googleTtsModels];
    if (!registered) throw new GoogleAiError("request", "Unsupported Gemini TTS model: " + model);
    if (this.settings.freeTierOnly && !registered.freeTier) {
      throw new GoogleAiError("permission", "Gemini TTS model is not marked as available on the free tier.");
    }
    const cached = this.speechModels.get(model);
    if (cached) return cached;
    const pending = this.run("models.get", model, signal, async () => {
      const found = await this.speechClient.models.get({ model, config: { httpOptions: { timeout: this.settings.timeoutMs }, abortSignal: signal } });
      if (!found) throw new GoogleAiError("request", "Gemini TTS model is unavailable in this API project: " + model, 404);
      if (!found.supportedActions?.includes("generateContent")) {
        throw new GoogleAiError("request", "Gemini TTS model does not expose text/audio generation: " + model, 400);
      }
      return { name: model, inputTokenLimit: found.inputTokenLimit, outputTokenLimit: found.outputTokenLimit };
    });
    this.speechModels.set(model, pending);
    try { return await pending; }
    catch (error) { this.speechModels.delete(model); throw error; }
  }

  async listSpeechVoices(language: string, signal?: AbortSignal) {
    this.ensureEnabled();
    return this.run("voices.list", undefined, signal, async () => {
      const response = await this.speechClient.voices.list({ language_code: [language], page_size: 1000 },
        { timeout_ms: this.settings.timeoutMs, fetch_options: signal ? { signal } : undefined });
      return response.voices ?? [];
    });
  }

  async generateSpeech(request: GoogleSpeechRequest): Promise<GoogleSpeechResponse> {
    this.ensureEnabled();
    const model = request.model;
    await this.validateSpeechModel(model, request.signal);
    const protocol = googleTtsModels[model as keyof typeof googleTtsModels].protocol;
    const operation = protocol === "interactions" ? "interactions.create" : "generateContent";
    return this.run(operation, model, request.signal, async () => {
      if (protocol === "generateContent") {
        const response = await this.speechClient.models.generateContent({ model,
          contents: [{ role: "user", parts: [{ text: request.text }] }],
          config: { responseModalities: ["AUDIO"],
            systemInstruction: { parts: [{ text: request.style }] },
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: request.voice } } },
            httpOptions: { timeout: this.settings.timeoutMs }, abortSignal: request.signal },
        });
        const audioPart = response.candidates?.flatMap((candidate) => candidate.content?.parts ?? [])
          .find((part) => part.inlineData?.data);
        if (!audioPart?.inlineData?.data) throw new GoogleAiError("request", "Gemini TTS returned no audio data.");
        const usage = response.usageMetadata;
        const metadata: GoogleUsage | undefined = usage ? {
          promptTokens: usage.promptTokenCount, responseTokens: usage.candidatesTokenCount,
          thoughtTokens: usage.thoughtsTokenCount, totalTokens: usage.totalTokenCount,
          outputAudioTokens: usage.candidatesTokenCount,
        } : undefined;
        return { audio: Buffer.from(audioPart.inlineData.data, "base64"),
          mimeType: audioPart.inlineData.mimeType ?? "audio/L16;rate=24000", sampleRate: 24000, channels: 1, usage: metadata };
      }
      const interaction = await this.speechClient.interactions.create({
        model,
        input: [{ type: "user_input", content: [{ type: "text", text: request.text,
          annotations: [{ type: "speech_metadata", style: request.style }] }] }],
        response_format: { type: "audio" },
        generation_config: { speech_config: [{ voice: request.voice, language: request.language }] },
        store: false,
        automatic_continuation: false,
      }, { timeout_ms: this.settings.timeoutMs,
        fetch_options: request.signal ? { signal: request.signal } : undefined,
        // Interactions has its own retry layer, separate from httpOptions.retryOptions.
        // Disable it so 429s return to our quota-aware scheduler without hidden retries.
        retries: { strategy: "none" }, retry_codes: [] });
      const output = interaction.output_audio;
      if (interaction.status && interaction.status !== "completed") {
        throw new GoogleAiError("request", "Gemini TTS returned incomplete audio (" + interaction.status + "). Retry this narration block.");
      }
      if (!output?.data) throw new GoogleAiError("request", "Gemini TTS returned no audio data.");
      const usage = interaction.usage;
      const inputAudioTokens = usage?.input_tokens_by_modality?.find(({ modality }) => String(modality).toUpperCase() === "AUDIO")?.tokens;
      const outputAudioTokens = usage?.output_tokens_by_modality?.find(({ modality }) => String(modality).toUpperCase() === "AUDIO")?.tokens;
      const metadata: GoogleUsage | undefined = usage ? {
        promptTokens: usage.total_input_tokens, responseTokens: usage.total_output_tokens, totalTokens: usage.total_tokens,
        inputAudioTokens, outputAudioTokens,
      } : undefined;
      return { audio: Buffer.from(output.data, "base64"), mimeType: output.mime_type ?? "audio/wav",
        sampleRate: output.sample_rate, channels: output.channels, usage: metadata };
    }, (response) => response.usage, request.maxRetries ?? this.settings.maxRetries,
    { estimatedTokens: Math.ceil(request.text.length / 3) + Math.ceil(request.text.trim().split(/\s+/u).length / 150 * 60 * 25),
      requestHash: GoogleQuotaManager.requestHash({ model, text: request.text, voice: request.voice, language: request.language,
        style: request.style }), scopeId: request.scopeId });
  }

  async generate<T>(
    role: "text" | "json", contents: string,
    validate: z.ZodType<T>, options: { signal?: AbortSignal; model?: string; config?: GenerateContentConfig;
      jsonSchema?: unknown; temperature?: number; maxOutputTokens?: number; systemInstruction?: string;
      thinkingLevel?: "minimal" | "low" | "medium" | "high"; scopeId?: string } = {},
  ) {
    this.ensureEnabled();
    const model = options.model ?? this.models[role];
    if (this.settings.freeTierOnly && !googleModelRegistry[role].freeTier) {
      throw new GoogleAiError("permission", "Model " + model + " is not marked as available on the Gemini free tier.");
    }
    return this.run("generateContent", model, options.signal, async () => {
      const response = await this.client.models.generateContent({
        model,
        contents,
        config: {
          ...options.config,
          ...(role === "json" || options.jsonSchema !== undefined ? { responseMimeType: "application/json" } : {}),
          ...(options.jsonSchema === undefined ? {} : { responseJsonSchema: options.jsonSchema }),
          ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
          ...(options.maxOutputTokens === undefined ? {} : { maxOutputTokens: options.maxOutputTokens }),
          ...(options.systemInstruction === undefined ? {} : { systemInstruction: options.systemInstruction }),
          ...(options.thinkingLevel === undefined ? {} : { thinkingConfig: { thinkingLevel: thinkingLevelValue[options.thinkingLevel] } }),
          abortSignal: options.signal,
        },
      });
      if (response.candidates?.[0]?.finishReason === "MAX_TOKENS") {
        throw new GoogleAiError("request", "Google AI stopped at maxOutputTokens. Raise the token limit or lower the task thinking level.");
      }
      const data = response.text;
      if (!data) throw new GoogleAiError("request", "Google AI returned no text content.");
      const parsed = role === "json" ? JSON.parse(data) as unknown : data;
      const output = validate.parse(parsed);
      const usage = usageOf(response);
      return { output, usage };
    }, (result) => result.usage, this.settings.maxRetries, {
      estimatedTokens: Math.ceil(contents.length / 3) + (options.maxOutputTokens ?? 2048),
      requestHash: GoogleQuotaManager.requestHash({ model, contents, jsonSchema: options.jsonSchema,
        systemInstruction: options.systemInstruction, temperature: options.temperature,
        maxOutputTokens: options.maxOutputTokens }), scopeId: options.scopeId,
    });
  }

  private ensureEnabled() {
    if (!this.settings.enabled) {
      throw new GoogleAiError("permission", "Set GOOGLE_AI_ENABLED=true in the local .env file to enable Google AI.");
    }
  }
}

export function createGoogleAi(options?: ConstructorParameters<typeof GoogleAiService>[0]) {
  return new GoogleAiService(options);
}

export async function checkGoogleAi(options?: ConstructorParameters<typeof GoogleAiService>[0]) {
  try {
    const settings = googleAiSettings(options?.environment);
    if (!(options?.enabled ?? settings.enabled)) {
      return { available: false, requirement: "Set GOOGLE_AI_ENABLED=true in the local .env file to enable Google AI." };
    }
    const service = createGoogleAi(options);
    const models = await service.listModels();
    const configured = service.models;
    return {
      available: true,
      models: models.map(({ name }) => name),
      modelDetails: models.map(({ name, displayName, supportedActions }) => ({ name, displayName, supportedActions })),
      configuredModels: configured,
      freeTierOnly: settings.freeTierOnly,
      freeTierConfirmed: settings.freeTierConfirmed,
      approvedFreeTierModels: settings.freeTierModels,
      quotaProjectId: settings.quotaProjectId,
      requirement: "Gemini API key accepted and models discovered",
    };
  } catch (error) {
    return {
      available: false,
      requirement: error instanceof GoogleAiError ? error.message : "Google AI request failed. Verify GOOGLE_AI_API_KEY and network access.",
    };
  }
}

export async function checkGoogleTts(model = process.env.GOOGLE_TTS_MODEL?.trim() || "gemini-3.8-flash-tts",
  options?: ConstructorParameters<typeof GoogleAiService>[0]) {
  try {
    const settings = googleAiSettings(options?.environment);
    if (!(options?.enabled ?? settings.enabled)) {
      return { available: false, model, requirement: "Set GOOGLE_AI_ENABLED=true in the local .env file to enable Gemini TTS." };
    }
    const service = createGoogleAi(options);
    const info = await service.validateSpeechModel(model);
    return { available: true, model, inputTokenLimit: info.inputTokenLimit, outputTokenLimit: info.outputTokenLimit,
      requirement: "Gemini TTS model is available through the v1beta Interactions API" };
  } catch (error) {
    return { available: false, model,
      requirement: error instanceof GoogleAiError ? error.message : "Gemini TTS model check failed. Verify API access and network." };
  }
}
