import type { LlmTask } from "./adapters.ts";

export const llmTasks = ["topicAnalysis", "researchSynthesis", "narrativeStructure", "scriptGeneration", "scriptValidation",
  "narrativeHooks", "storyboardGeneration", "imagePromptGeneration", "translation", "metadataGeneration", "tagGeneration",
  "thumbnailTextGeneration", "historicalClaimExtraction", "researchConflictAnalysis", "outlineGeneration", "scriptRevision",
  "visualBibleGeneration", "artDirection", "negativePromptGeneration", "promptValidation", "thumbnailConceptGeneration",
  "youtubeTitleGeneration", "descriptionGeneration", "hashtagGeneration", "metadataValidation"] as const;
export type { LlmTask };

export type GeminiThinkingLevel = "minimal" | "low" | "medium" | "high";
type ModelCapabilities = { structuredOutput: boolean; temperature: boolean; thinkingLevels: GeminiThinkingLevel[]; freeTier: boolean; tier: string };
const modelDefinitions = {
  "gemini-3.5-flash-lite": { structuredOutput: true, temperature: true, thinkingLevels: ["minimal", "low", "medium"], freeTier: true, tier: "high-volume" },
  "gemini-3.1-flash-lite": { structuredOutput: true, temperature: true, thinkingLevels: ["minimal", "low", "medium"], freeTier: true, tier: "translation" },
  "gemini-2.5-flash-lite": { structuredOutput: true, temperature: true, thinkingLevels: [], freeTier: true, tier: "legacy-fast" },
  "gemini-3.6-flash": { structuredOutput: true, temperature: true, thinkingLevels: ["minimal", "low", "medium", "high"], freeTier: true, tier: "fast" },
  "gemini-3.8-flash": { structuredOutput: true, temperature: true, thinkingLevels: ["low", "medium", "high"], freeTier: true, tier: "creative" },
  "gemini-4-hydrogen": { structuredOutput: true, temperature: true, thinkingLevels: ["low", "medium", "high"], freeTier: false, tier: "reasoning" },
  "gemma-4-26b-a4b-it": { structuredOutput: false, temperature: true, thinkingLevels: [], freeTier: true, tier: "high-quota" },
  "gemma-4-31b-it": { structuredOutput: false, temperature: true, thinkingLevels: [], freeTier: true, tier: "high-quota" },
} satisfies Record<string, ModelCapabilities>;
export const geminiTextModels = modelDefinitions;
export type GeminiTextModel = keyof typeof geminiTextModels;

export const defaultGeminiRoutes: Record<LlmTask, GeminiTextModel> = {
  topicAnalysis: "gemini-3.5-flash-lite",
  researchSynthesis: "gemini-3.5-flash-lite",
  narrativeStructure: "gemini-3.8-flash",
  scriptGeneration: "gemini-3.8-flash",
  scriptValidation: "gemini-3.5-flash-lite",
  narrativeHooks: "gemini-3.8-flash",
  storyboardGeneration: "gemini-3.5-flash-lite",
  imagePromptGeneration: "gemini-3.5-flash-lite",
  translation: "gemini-3.1-flash-lite",
  metadataGeneration: "gemini-3.5-flash-lite",
  tagGeneration: "gemma-4-26b-a4b-it",
  thumbnailTextGeneration: "gemini-3.5-flash-lite",
  historicalClaimExtraction: "gemini-3.5-flash-lite",
  researchConflictAnalysis: "gemini-3.5-flash-lite",
  outlineGeneration: "gemini-3.8-flash",
  scriptRevision: "gemini-3.8-flash",
  visualBibleGeneration: "gemini-3.8-flash",
  artDirection: "gemini-3.8-flash",
  negativePromptGeneration: "gemini-3.5-flash-lite",
  promptValidation: "gemini-3.5-flash-lite",
  thumbnailConceptGeneration: "gemini-3.8-flash",
  youtubeTitleGeneration: "gemini-3.5-flash-lite",
  descriptionGeneration: "gemini-3.5-flash-lite",
  hashtagGeneration: "gemini-3.5-flash-lite",
  metadataValidation: "gemini-3.5-flash-lite",
};

export const defaultGeminiThinking: Record<LlmTask, "minimal" | "low" | "medium" | "high"> = {
  topicAnalysis: "low",
  researchSynthesis: "low",
  narrativeStructure: "medium",
  scriptGeneration: "medium",
  scriptValidation: "low",
  narrativeHooks: "medium",
  storyboardGeneration: "medium",
  imagePromptGeneration: "low",
  translation: "low",
  metadataGeneration: "low",
  tagGeneration: "low",
  thumbnailTextGeneration: "low",
  historicalClaimExtraction: "low",
  researchConflictAnalysis: "low",
  outlineGeneration: "medium",
  scriptRevision: "medium",
  visualBibleGeneration: "medium",
  artDirection: "medium",
  negativePromptGeneration: "low",
  promptValidation: "low",
  thumbnailConceptGeneration: "medium",
  youtubeTitleGeneration: "low",
  descriptionGeneration: "low",
  hashtagGeneration: "minimal",
  metadataValidation: "low",
};

export function modelSupportsNativeJson(model: string) {
  return geminiTextModels[model as GeminiTextModel]?.structuredOutput === true;
}
