import { fingerprint } from "../io.ts";
import type { Config } from "./config.ts";
import type { ShotPlan } from "./research.ts";

export const geminiVoicePresets = {
  "historical-documentary": "Measured, authoritative historical documentary narration with restrained emotion and clear enunciation.",
  "military-documentary": "Disciplined, serious military documentary narration; controlled intensity, never sensational.",
  mystery: "Restrained, curious mystery narration with deliberate pacing and quiet suspense.",
  horror: "Low-key ominous storytelling with patient pauses and subtle tension; avoid theatrical exaggeration.",
  technology: "Precise, contemporary technology narration; confident, clear and accessible.",
  science: "Clear, thoughtful science narration; measured pace, accurate pronunciation and approachable warmth.",
  curiosities: "Engaging, curious narration with light energy and concise emphasis, without sounding salesy.",
  storytelling: "Warm cinematic storytelling with natural phrasing, expressive but controlled.",
  news: "Neutral, concise news narration with steady pace, clean articulation and low emotional intensity.",
} as const;

export type GeminiTtsStrategy = "scene" | "block" | "full-script";
export type GeminiTtsSettings = {
  model: "gemini-3.8-flash-tts" | "gemini-3.8-flash-lite-tts";
  voice: string;
  language: "pt-BR" | "en-US";
  preset: keyof typeof geminiVoicePresets;
  blockDurationSeconds: number;
  strategy: GeminiTtsStrategy;
  direction: string;
  maxRetries: number;
};
export type GeminiTtsBlock = { id: string; scene: string; text: string; generation: number };

function enumValue<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T, name: string): T {
  if (!value) return fallback;
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new Error(name + " has an unsupported value");
}

function intValue(value: string | undefined, fallback: number, min: number, max: number, name: string) {
  if (!value) return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) throw new Error(name + " must be an integer from " + min + " to " + max);
  return number;
}

export function resolveGeminiTtsSettings(config: Config, environment = process.env): GeminiTtsSettings {
  const configured = config.providers.googleTts;
  const model = configured.model ?? environment.GOOGLE_TTS_MODEL?.trim() ?? "gemini-3.8-flash-tts";
  if (model !== "gemini-3.8-flash-tts" && model !== "gemini-3.8-flash-lite-tts") {
    throw new Error("GOOGLE_TTS_MODEL must be gemini-3.8-flash-tts or gemini-3.8-flash-lite-tts");
  }
  const language = configured.language ?? environment.GOOGLE_TTS_LANGUAGE?.trim() ?? config.language;
  const locale = language === "pt" || language === "pt-BR" ? "pt-BR"
    : language === "en" || language === "en-US" ? "en-US" : undefined;
  if (!locale || (config.language !== "pt" && config.language !== "en") ||
    (config.language === "pt") !== (locale === "pt-BR")) {
    throw new Error("Gemini TTS supports matching Brazilian Portuguese and English scripts");
  }
  const voices = ["Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede", "Callirrhoe", "Autonoe",
    "Enceladus", "Iapetus", "Umbriel", "Algieba", "Despina", "Erinome", "Algenib", "Rasalgethi", "Laomedeia",
    "Achernar", "Alnilam", "Schedar", "Gacrux", "Pulcherrima", "Achird", "Zubenelgenubi", "Vindemiatrix",
    "Sadachbia", "Sadaltager", "Sulafat"] as const;
  const voice = configured.voice ?? config.providers.voice ?? environment.GOOGLE_TTS_VOICE?.trim() ?? "Kore";
  if (!voices.includes(voice as (typeof voices)[number]) && !/^voice_[A-Za-z0-9_-]{8,80}$/.test(voice)) {
    throw new Error("GOOGLE_TTS_VOICE must be a documented prebuilt voice or a Google voice ID");
  }
  const preset = enumValue(configured.narrationPreset ?? environment.GOOGLE_TTS_NARRATION_PRESET?.trim(),
    ["historical-documentary", "military-documentary", "mystery", "horror", "technology", "science", "curiosities", "storytelling", "news"],
    "historical-documentary", "GOOGLE_TTS_NARRATION_PRESET");
  const blockDurationSeconds = configured.blockDurationSeconds ?? intValue(environment.GOOGLE_TTS_BLOCK_DURATION_SECONDS, 120, 10, 600,
    "GOOGLE_TTS_BLOCK_DURATION_SECONDS");
  const strategy = enumValue(configured.strategy ?? environment.GOOGLE_TTS_NARRATION_STRATEGY?.trim(),
    ["scene", "block", "full-script"], "block", "GOOGLE_TTS_NARRATION_STRATEGY");
  const rate = config.narration.rate;
  const defaultPace = rate < .92 ? "slow and deliberate" : rate > 1.08 ? "brisk but clear" : "natural documentary pace";
  const defaultAccent = locale === "pt-BR" ? "native Brazilian Portuguese accent" : "native US English accent";
  const direction = [geminiVoicePresets[preset],
    "Speak the supplied transcript verbatim. Never read style directions aloud and do not add words.",
    configured.accent ?? environment.GOOGLE_TTS_ACCENT?.trim() ?? defaultAccent,
    configured.tone ?? environment.GOOGLE_TTS_TONE?.trim() ?? "warm, assured and professional",
    configured.speakingPace ?? environment.GOOGLE_TTS_PACE?.trim() ?? defaultPace,
    configured.emotionalIntensity ?? environment.GOOGLE_TTS_EMOTIONAL_INTENSITY?.trim() ?? "subtle and restrained",
    configured.instructions ?? environment.GOOGLE_TTS_INSTRUCTIONS?.trim(),
  ].filter(Boolean).join("; ");
  return {
    model, voice, language: locale, preset, blockDurationSeconds, strategy, direction,
    maxRetries: intValue(environment.GOOGLE_TTS_MAX_RETRIES, 2, 0, 8, "GOOGLE_TTS_MAX_RETRIES"),
  };
}

function tokens(text: string) { return Math.ceil(text.length / 3); }
function words(text: string) { return text.trim().split(/\s+/u).filter(Boolean).length; }

function splitOverlongSentence(sentence: string, tokenLimit: number): string[] {
  if (tokens(sentence) <= tokenLimit) return [sentence];
  const clauses = sentence.split(/(?<=[,;:])\s+/u);
  if (clauses.length > 1) return clauses.flatMap((clause) => splitOverlongSentence(clause, tokenLimit));
  const result: string[] = [];
  let current = "";
  for (const word of sentence.split(/\s+/u)) {
    if (current && tokens(current + " " + word) > tokenLimit) { result.push(current); current = ""; }
    current = current ? current + " " + word : word;
  }
  if (current) result.push(current);
  return result;
}

function sentences(paragraphs: string[]) {
  const segmenter = new Intl.Segmenter("und", { granularity: "sentence" });
  return paragraphs.flatMap((paragraph) => [...segmenter.segment(paragraph)].map(({ segment }) => segment.trim()).filter(Boolean));
}

export function planGeminiTtsBlocks(board: Pick<ShotPlan, "id" | "narration">[], config: Config, settings: GeminiTtsSettings): GeminiTtsBlock[] {
  const modelLimit = 7000;
  const maxWords = Math.max(30, Math.floor(settings.blockDurationSeconds * 2.25));
  let planned: { scene: string; text: string }[] = [];
  if (settings.strategy === "full-script") {
    const text = board.flatMap(({ narration }) => narration).join("\n\n");
    // Gemini audio output is limited by the model's output audio token budget, not
    // by the configurable target block duration.
    const estimatedSeconds = words(text) / 150 * 60;
    if (tokens(text) > 7800 || Math.ceil(estimatedSeconds * 25) > 16_384) {
      throw new Error("Full-script Gemini TTS would exceed a documented request limit; select block or scene strategy.");
    }
    planned = [{ scene: board[0]?.id ?? "narration", text }];
  } else {
    for (const shot of board) {
      const pieces = sentences(shot.narration).flatMap((sentence) => splitOverlongSentence(sentence, modelLimit));
      if (!pieces.length) throw new Error("Missing narration for scene " + shot.id);
      if (settings.strategy === "scene") {
        let current = "";
        for (const piece of pieces) {
          if (current && tokens(current + " " + piece) > modelLimit) { planned.push({ scene: shot.id, text: current }); current = ""; }
          current = current ? current + " " + piece : piece;
        }
        if (current) planned.push({ scene: shot.id, text: current });
        continue;
      }
      let current = "";
      for (const piece of pieces) {
        if (current && (words(current + " " + piece) > maxWords || tokens(current + " " + piece) > modelLimit)) {
          planned.push({ scene: shot.id, text: current }); current = "";
        }
        current = current ? current + " " + piece : piece;
      }
      if (current) planned.push({ scene: shot.id, text: current });
    }
  }
  const idCounts = new Map<string, number>();
  return planned.map(({ scene, text }) => {
    const base = "block-" + fingerprint([scene, text]).slice(0, 12);
    const ordinal = (idCounts.get(base) ?? 0) + 1;
    idCounts.set(base, ordinal);
    const id = ordinal > 1 ? base + "-" + ordinal : base;
    return { id, scene, text, generation: config.providers.googleTts.blockGenerations[id] ?? 0 };
  });
}

