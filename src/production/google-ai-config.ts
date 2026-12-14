import { googleAiSettings, googleTtsModels } from "./google-ai.ts";
import { GoogleQuotaManager } from "./google-quota.ts";
import type { Config } from "./phase2/config.ts";
import { defaultGeminiRoutes, geminiTextModels } from "./phase2/llm-routing.ts";
import { googleCredentialStatus } from "./secure-credentials.ts";

export type GoogleConfigurationReport = {
  apiKeyPresent: boolean;
  apiEnabled: boolean;
  googleProjectId: string | null;
  quotaProjectId: string;
  freeTierOnly: boolean;
  userConfirmedFreeTierEligibility: boolean;
  billingStatusIndependentlyVerified: false;
  billingVerificationNote: string;
  approvedModels: string[];
  quotas: Record<string, { rpm: number; tpm: number; rpd: number }>;
  selectedModels: { llm: string; structuredJson: string; tts: string; ttsProvider: string };
  taskRouting: Record<string, string>;
  fallbackModels: string[];
  estimatedAvailableRequests: Record<string, {
    estimatedTokensPerRequest: number;
    requestsByRpm: number;
    requestsByTpm: number;
    requestsByRpd: number;
    reservedRequests: number;
    availableNow: number;
  }>;
  blockingIssues: string[];
  warnings: string[];
  authorizedForRequests: boolean;
};

export function inspectGoogleAiConfiguration(environment: NodeJS.ProcessEnv, manager: GoogleQuotaManager, project?: Config): GoogleConfigurationReport {
  const settings = googleAiSettings(environment);
  const credential=googleCredentialStatus(environment);
  const projectId = environment.GOOGLE_AI_PROJECT_ID?.trim() || environment.GOOGLE_AI_QUOTA_PROJECT_ID?.trim() || "";
  const approvedModels = settings.freeTierModels;
  const ttsProvider = project?.providers.tts ?? environment.TTS_PROVIDER?.trim() ?? "espeak";
  const selectedModels = {
    llm: project?.providers.googleTaskModels.topicAnalysis ?? project?.providers.googleTaskModels.scriptGeneration ?? settings.models.text,
    structuredJson: settings.models.json,
    tts: project?.providers.googleTts.model ?? environment.GOOGLE_TTS_MODEL?.trim() ?? settings.models.tts,
    ttsProvider,
  };
  const taskRouting = { ...defaultGeminiRoutes, ...(project?.providers.googleTaskModels ?? {}) };
  const fallbackModels = (project?.providers.llmFallbacks ?? []).filter(({provider}) => provider === "gemini").map(({model}) => model);
  const requiredModels = new Set([...Object.values(taskRouting), ...fallbackModels, selectedModels.llm, selectedModels.structuredJson,
    ...(ttsProvider === "gemini" ? [selectedModels.tts] : [])]);
  const blockingIssues: string[] = [];
  const warnings = ["Billing status is not independently verified by this application.",
    "Quota tracking covers only this application's ledger; reconcile usage from other applications manually."];
  if (!settings.enabled) blockingIssues.push("Google AI is disabled; set GOOGLE_AI_ENABLED=true to enable requests.");
  if (!credential.configured) blockingIssues.push("Google API key is missing from the local environment and Windows protected credential store.");
  if (!projectId) blockingIssues.push("GOOGLE_AI_PROJECT_ID is missing; set the Google Cloud project ID that owns the API key.");
  if (settings.freeTierOnly && !settings.freeTierConfirmed) {
    blockingIssues.push("Free-tier eligibility is not user-confirmed. Verify the project's billing status, then explicitly set GOOGLE_AI_FREE_TIER_CONFIRMED=true.");
  }
  for (const model of requiredModels) {
    if (!manager.limits[model]) blockingIssues.push(`No local quota is configured for selected model ${model}.`);
    if (settings.freeTierOnly && !manager.approvedModels.has(model)) {
      blockingIssues.push(`Selected model ${model} is not in GOOGLE_AI_APPROVED_MODELS.`);
    }
    const freeTierRegistered = geminiTextModels[model as keyof typeof geminiTextModels]?.freeTier ??
      googleTtsModels[model as keyof typeof googleTtsModels]?.freeTier ?? false;
    if (settings.freeTierOnly && !freeTierRegistered) {
      blockingIssues.push(`Selected model ${model} has no registered free-tier approval in this application.`);
    }
  }
  if (settings.freeTierOnly && approvedModels.includes("gemini-4-hydrogen")) {
    warnings.push("gemini-4-hydrogen is API-discoverable and listed at Free Tier pricing, but remains blocked by the application's retained FreeTierOnly registry safeguard pending a reviewed registry update.");
  }
  if (settings.freeTierOnly && approvedModels.includes("gemini-3-flash-preview")) {
    blockingIssues.push("gemini-3-flash-preview is not returned by authenticated models.list for this project and is not approved for use.");
  }
  if (!settings.freeTierOnly) warnings.push("FreeTierOnly is disabled. This application cannot guarantee that Google will not charge this project.");
  const status = new Map((manager.status() as {
    model: string; limits: { rpm: number; tpm: number; rpd: number };
    minute: { remainingRequests: number; remainingTokens: number };
    day: { remainingRequests: number }; reserved: { requests: number; tokens: number };
  }[]).map((row) => [row.model, row]));
  const estimatedAvailableRequests: GoogleConfigurationReport["estimatedAvailableRequests"] = {};
  for (const model of requiredModels) {
    const row = status.get(model);
    if (!row) continue;
    const estimatedTokensPerRequest = /tts/i.test(model) ? 4_000 : 1_024;
    const requestsByRpm = row.minute.remainingRequests;
    const requestsByTpm = Math.floor(Math.max(0, row.minute.remainingTokens - row.reserved.tokens) / estimatedTokensPerRequest);
    const requestsByRpd = row.day.remainingRequests;
    estimatedAvailableRequests[model] = {
      estimatedTokensPerRequest, requestsByRpm, requestsByTpm, requestsByRpd,
      reservedRequests: row.reserved.requests,
      availableNow: Math.max(0, Math.min(requestsByRpm, requestsByTpm, requestsByRpd) - row.reserved.requests),
    };
  }
  return {
    apiKeyPresent: credential.configured, apiEnabled: settings.enabled,
    googleProjectId: projectId || null, quotaProjectId: settings.quotaProjectId,
    freeTierOnly: settings.freeTierOnly, userConfirmedFreeTierEligibility: settings.freeTierConfirmed,
    billingStatusIndependentlyVerified: false,
    billingVerificationNote: "The confirmation is a local user assertion only. Verify billing/tier in Google AI Studio and Google Cloud Console; this application does not independently inspect billing.",
    approvedModels, quotas: manager.limits, selectedModels, taskRouting, fallbackModels, estimatedAvailableRequests,
    blockingIssues, warnings, authorizedForRequests: blockingIssues.length === 0,
  };
}
