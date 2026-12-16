import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { root } from "../io.ts";

export type RuntimePaths = {
  root: string;
  temp: string;
  cache: string;
  comfyui: string;
  comfyuiPython: string;
  comfyuiModels: string;
  comfyuiInput: string;
  comfyuiOutput: string;
  comfyuiTemp: string;
  piperPython: string;
  piperModels: string;
  chatterbox: string;
  chatterboxTemp: string;
  chatterboxPython: string;
  chatterboxModels: string;
  chatterboxWorker: string;
  whisperPython: string;
  whisperModels: string;
  huggingFace: string;
};

function selectedRoot(workspace: string): string {
  const configured = process.env.DVS_RUNTIME_ROOT?.trim();
  if (configured) return resolve(configured);
  const windowsDefault = "D:\\Codex";
  if (process.platform === "win32" && existsSync(windowsDefault)) return windowsDefault;
  return join(workspace, ".studio");
}

export function resolveRuntimePaths(workspace = root): RuntimePaths {
  const base = selectedRoot(workspace);
  const comfy = join(base, "ComfyUI");
  return {
    root: base,
    temp: join(base, "Temp"),
    cache: join(base, "Cache"),
    comfyui: comfy,
    comfyuiPython: join(comfy, "venv", "Scripts", "python.exe"),
    comfyuiModels: join(comfy, "source", "models"),
    comfyuiInput: join(comfy, "Input"),
    comfyuiOutput: join(comfy, "Output"),
    comfyuiTemp: join(comfy, "Temp"),
    piperPython: join(base, "Piper", "venv", "Scripts", "python.exe"),
    piperModels: join(base, "Piper", "Voices"),
    chatterbox: join(base, "Chatterbox"),
    chatterboxTemp: join(base, "Chatterbox", "Temp"),
    chatterboxPython: join(base, "Chatterbox", "Runtime", "Scripts", "python.exe"),
    chatterboxModels: join(base, "Chatterbox", "Models"),
    chatterboxWorker: join(workspace, "src", "production", "phase2", "chatterbox-worker.py"),
    whisperPython: join(base, "Whisper", "venv", "Scripts", "python.exe"),
    whisperModels: join(base, "Whisper", "models"),
    huggingFace: join(base, "HuggingFace"),
  };
}

/** Process-scoped cache/temp defaults for application-owned children; never mutates Windows user or machine settings. */
export function runtimeChildEnvironment(base: NodeJS.ProcessEnv = process.env, paths = resolveRuntimePaths()): NodeJS.ProcessEnv {
  return {
    ...base,
    TEMP: paths.temp,
    TMP: paths.temp,
    TMPDIR: paths.temp,
    npm_config_cache: join(paths.cache, "npm"),
    PIP_CACHE_DIR: join(paths.cache, "pip"),
    PYTHONPYCACHEPREFIX: join(paths.cache, "Python", "pycache"),
    HF_HOME: paths.huggingFace,
    HF_HUB_CACHE: join(paths.huggingFace, "hub"),
    TORCH_HOME: join(paths.cache, "PyTorch"),
    XDG_CACHE_HOME: paths.cache,
    UV_CACHE_DIR: join(paths.cache, "Python", "uv"),
    PLAYWRIGHT_BROWSERS_PATH: join(paths.cache, "Browser", "playwright"),
    DVS_TTS_PYTHON: base.DVS_TTS_PYTHON?.trim() || paths.piperPython,
    DVS_TTS_MODELS: base.DVS_TTS_MODELS?.trim() || paths.piperModels,
    DVS_CHATTERBOX_PYTHON: base.DVS_CHATTERBOX_PYTHON?.trim() || paths.chatterboxPython,
    DVS_CHATTERBOX_MODELS: base.DVS_CHATTERBOX_MODELS?.trim() || paths.chatterboxModels,
    DVS_WHISPER_PYTHON: base.DVS_WHISPER_PYTHON?.trim() || paths.whisperPython,
    DVS_WHISPER_MODELS: base.DVS_WHISPER_MODELS?.trim() || paths.whisperModels,
    DVS_COMFYUI_PYTHON: base.DVS_COMFYUI_PYTHON?.trim() || paths.comfyuiPython,
    DVS_COMFYUI_SOURCE: base.DVS_COMFYUI_SOURCE?.trim() || join(paths.comfyui, "source"),
    DVS_COMFYUI_MODELS_DIRECTORY: base.DVS_COMFYUI_MODELS_DIRECTORY?.trim() || paths.comfyuiModels,
    DVS_COMFYUI_INPUT_DIRECTORY: base.DVS_COMFYUI_INPUT_DIRECTORY?.trim() || paths.comfyuiInput,
    DVS_COMFYUI_OUTPUT_DIRECTORY: base.DVS_COMFYUI_OUTPUT_DIRECTORY?.trim() || paths.comfyuiOutput,
    DVS_COMFYUI_TEMP_DIRECTORY: base.DVS_COMFYUI_TEMP_DIRECTORY?.trim() || paths.comfyuiTemp,
  };
}

export function prepareRuntimeDirectories(paths = resolveRuntimePaths()): void {
  for (const directory of [paths.temp, paths.cache, join(paths.cache, "npm"), join(paths.cache, "pip"),
    join(paths.cache, "Python"), join(paths.cache, "PyTorch"), join(paths.cache, "Remotion"),
    join(paths.cache, "Browser"), paths.comfyuiInput, paths.comfyuiOutput, paths.comfyuiTemp,
    paths.piperModels, paths.chatterboxModels, paths.chatterboxTemp, paths.whisperModels, paths.huggingFace]) {
    mkdirSync(directory, { recursive: true });
  }
}

export function runtimePathEnvironmentSummary(paths = resolveRuntimePaths()) {
  return Object.fromEntries(Object.entries(paths).map(([key, value]) => [key, resolve(value)]));
}

