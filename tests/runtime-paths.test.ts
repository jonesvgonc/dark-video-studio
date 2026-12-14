import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { prepareRuntimeDirectories, resolveRuntimePaths, runtimeChildEnvironment } from "../src/production/phase2/runtime-paths.ts";

test("runtime paths resolve all local providers and caches beneath the selected root", () => {
  const before = process.env.DVS_RUNTIME_ROOT;
  const base = mkdtempSync(join(tmpdir(), "dvs-runtime-default-"));
  try {
    const paths = resolveRuntimePaths(join(base, "repo"));
    assert.ok(paths.root.length > 0);
    assert.equal(paths.piperModels, join(paths.root, "Piper", "Voices"));
    assert.equal(paths.whisperModels, join(paths.root, "Whisper", "models"));
  } finally {
    if (before === undefined) delete process.env.DVS_RUNTIME_ROOT;
    else process.env.DVS_RUNTIME_ROOT = before;
    rmSync(base, { recursive: true, force: true });
  }
});

test("runtime environment pins provider executables, models, temp and caches to DVS_RUNTIME_ROOT", () => {
  const before = process.env.DVS_RUNTIME_ROOT;
  const base = mkdtempSync(join(tmpdir(), "dvs-runtime-paths-"));
  try {
    process.env.DVS_RUNTIME_ROOT = join(base, "runtime");
    const paths = resolveRuntimePaths("E:/repo");
    const env = runtimeChildEnvironment({ DVS_RUNTIME_ROOT: paths.root, GOOGLE_AI_API_KEY: "test-only" }, paths);
    assert.equal(env.TEMP, paths.temp);
    assert.equal(env.TMP, paths.temp);
    assert.equal(env.DVS_TTS_PYTHON, paths.piperPython);
    assert.equal(env.DVS_TTS_MODELS, paths.piperModels);
    assert.equal(env.DVS_WHISPER_PYTHON, paths.whisperPython);
    assert.equal(env.DVS_WHISPER_MODELS, paths.whisperModels);
    assert.equal(env.DVS_COMFYUI_MODELS_DIRECTORY, paths.comfyuiModels);
    assert.equal(env.HF_HOME, paths.huggingFace);
    assert.equal(env.PIP_CACHE_DIR, join(paths.cache, "pip"));
    assert.equal(env.GOOGLE_AI_API_KEY, "test-only");
  } finally {
    if (before === undefined) delete process.env.DVS_RUNTIME_ROOT;
    else process.env.DVS_RUNTIME_ROOT = before;
    rmSync(base, { recursive: true, force: true });
  }
});

test("runtime preparation creates only the requested runtime folders", () => {
  const base = mkdtempSync(join(tmpdir(), "dvs-runtime-create-"));
  const paths = resolveRuntimePaths("E:/repo");
  const scoped = { ...paths, root: base, temp: join(base,"Temp"), cache: join(base,"Cache"), comfyuiInput:join(base,"ComfyUI","Input"), comfyuiOutput:join(base,"ComfyUI","Output"), comfyuiTemp:join(base,"ComfyUI","Temp"), piperModels:join(base,"Piper","Voices"), whisperModels:join(base,"Whisper","models"), huggingFace:join(base,"HuggingFace") };
  try {
    prepareRuntimeDirectories(scoped);
    for (const dir of [scoped.temp, scoped.cache, scoped.comfyuiInput, scoped.comfyuiOutput, scoped.comfyuiTemp, scoped.piperModels, scoped.whisperModels, scoped.huggingFace]) assert.ok(existsSync(dir), dir);
  } finally { rmSync(base,{recursive:true,force:true}); }
});
