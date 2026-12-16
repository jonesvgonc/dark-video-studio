import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { hashFile, readJson, root } from "../io.ts";
import type { Config } from "./config.ts";
import { resolveGeminiTtsSettings } from "./gemini-tts.ts";
import { resolveRuntimePaths, runtimeChildEnvironment } from "./runtime-paths.ts";

const runtime = resolveRuntimePaths(root);
const runner = join(root, "src/production/phase2/onnx-speech.py");

export type NeuralProvider = "piper" | "kokoro";
const imports = { piper: "piper_tts", kokoro: "kokoro_onnx" };
const kokoroVoice = { pt: "pf_dora", en: "af_heart", es: "ef_dora" };
const prefixes = { pt: /^p[fm]_/, en: /^[ab][fm]_/, es: /^e[fm]_/ };
const piperVoice = { pt: "pt_BR-cadu-medium", en: "en_US-lessac-medium", es: "es_ES-sharvard-medium" };
const eSpeak = { pt: "pt-br", en: "en-us", es: "es" };

export function isNeural(provider: string): provider is NeuralProvider {
  return provider === "piper" || provider === "kokoro";
}

export function customVoiceBridge(provider: NeuralProvider) {
  return process.env[provider === "piper" ? "DVS_PIPER_BRIDGE" : "DVS_KOKORO_BRIDGE"]?.trim();
}

export function narrationVoice(config: Config) {
  const { tts, voice } = config.providers;
  if (voice) return voice;
  if (tts === "gemini") return resolveGeminiTtsSettings(config).voice;
  if (tts === "chatterbox") return "default";
  if (tts === "piper" && !customVoiceBridge(tts)) return piperVoice[config.language];
  if (tts === "kokoro" && !customVoiceBridge(tts)) return kokoroVoice[config.language];
  if (tts === "espeak") return eSpeak[config.language];
  throw new Error("Set providers.voice for " + tts);
}

function files(provider: NeuralProvider, voice: string, language: Config["language"]) {
  if (!/^[a-zA-Z0-9_-]+$/.test(voice)) throw new Error("Voice must be a model ID");
  const models = resolve(process.env.DVS_TTS_MODELS ?? runtime.piperModels);
  const python = process.env.DVS_TTS_PYTHON ?? runtime.piperPython;
  const model = join(models, provider === "piper" ? voice + ".onnx" : "kokoro-v1.0.int8.onnx");
  const data = provider === "piper" ? model + ".json" : join(models, "voices-v1.0.bin");
  if (![model, data].every((file) => existsSync(file) && statSync(file).isFile())) {
    throw new Error(provider + " voice files missing in " + models + " for " + voice);
  }
  if (provider === "piper") {
    const { language: details, espeak } = z.object({
      language: z.object({ code: z.string() }).optional(),
      espeak: z.object({ voice: z.string() }).optional(),
    }).parse(readJson(data));
    const actual = details?.code ?? espeak?.voice ?? "";
    if (actual.toLowerCase().split(/[_-]/)[0] !== language) throw new Error("Piper model language does not match " + language);
  } else if (!prefixes[language].test(voice)) throw new Error("Kokoro voice language does not match " + language);
  return { model, data, python };
}

function checkPython(provider: NeuralProvider, python: string, voiceData: string, voice: string) {
  const check = provider === "kokoro"
    ? "import kokoro_onnx, numpy as np, sys; archive = np.load(sys.argv[1]); sys.exit(0 if sys.argv[2] in archive.files else 2)"
    : "import piper_tts";
  const result = spawnSync(python, ["-B", "-c", check, voiceData, voice], {
    encoding: "utf8", windowsHide: true, timeout: 15000, env: runtimeChildEnvironment(),
  });
  if (result.status === 2 && provider === "kokoro") throw new Error("Voice not found in Kokoro voice bundle: " + voice);
  if (result.error || result.status !== 0) throw new Error("Install " + imports[provider] + " in the local TTS runtime or set DVS_TTS_PYTHON");
}

export function neuralStatus(provider: NeuralProvider, config?: Config) {
  const language = config?.language ?? "pt";
  const voice = config?.providers.tts === provider ? narrationVoice(config) :
    provider === "piper" ? piperVoice[language] : kokoroVoice[language];
  try {
    const { python, data } = files(provider, voice, language);
    checkPython(provider, python, data, voice);
    return { available: true, requirement: "Local ONNX runtime and voice files available for " + voice };
  } catch (error) {
    return { available: false, requirement: error instanceof Error ? error.message : String(error) };
  }
}

export function neuralSpeech(provider: NeuralProvider, voice: string, language: Config["language"]) {
  const { model, data, python } = files(provider, voice, language);
  return {
    identity: [hashFile(model), hashFile(data), hashFile(runner)],
    synthesize(text: string, rate: number, output: string) {
      const result = spawnSync(python, ["-X", "utf8", "-B", runner], {
        input: JSON.stringify({ provider, voice, language, model, data, rate, output, text, phonemizer: eSpeak[language] }),
        encoding: "utf8", windowsHide: true, timeout: 90000, maxBuffer: 512 * 1024, env: runtimeChildEnvironment(),
      });
      if (result.error || result.status !== 0) {
        throw new Error(provider + " synthesis failed: " + (result.error?.message ?? result.stderr.trim().slice(-2500)));
      }
    },
  };
}

export function speechModelInputs(config: Config) {
  const { tts } = config.providers;
  if (tts === "gemini") return [resolveGeminiTtsSettings(config)];
  if (!isNeural(tts)) return null;
  const bridge = customVoiceBridge(tts);
  if (bridge) return [bridge];
  return neuralSpeech(tts, narrationVoice(config), config.language).identity;
}
