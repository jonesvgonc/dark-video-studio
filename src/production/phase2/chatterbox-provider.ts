import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { resolveRuntimePaths, runtimeChildEnvironment } from "./runtime-paths.ts";
import { runExclusiveGpuInference } from "./gpu-inference.ts";

type WorkerResponse = { id: string; ok?: boolean; event?: string; errorType?: string; device?: string; torch?: string; chatterbox?: string;
  sampleRate?: number; peakBefore?: number; peakAfter?: number; peakLimited?: boolean };
type Pending = { resolve: (response: WorkerResponse) => void; reject: (error: Error) => void; signal?: AbortSignal;
  onProgress?: (event: string, device?: string) => void; timeout?: NodeJS.Timeout; abort?: () => void };

const defaultTimeoutMs = 10 * 60 * 1000;
export const CHATTERBOX_SOURCE_REVISION = "ab55923c27757c90cfcc407baa57dc25a7d25217";

/** One serialized, long-lived inference worker per application process. */
export class ChatterboxWorker {
  private child?: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<string, Pending>();
  private tail: Promise<unknown> = Promise.resolve();

  private start() {
    if (this.child && !this.child.killed) return this.child;
    const paths = resolveRuntimePaths();
    mkdirSync(paths.chatterboxTemp, {recursive:true});
    const python = resolve(process.env.DVS_CHATTERBOX_PYTHON?.trim() || paths.chatterboxPython);
    const script = paths.chatterboxWorker;
    if (!existsSync(python)) throw new Error(`Chatterbox runtime not installed: ${python}`);
    if (!existsSync(script)) throw new Error(`Chatterbox worker script is missing: ${script}`);
    const child = spawn(python, ["-X", "utf8", "-B", script], { windowsHide: true, stdio: "pipe",
      env: {...runtimeChildEnvironment(), DVS_CHATTERBOX_MODELS: process.env.DVS_CHATTERBOX_MODELS?.trim() || paths.chatterboxModels,
        HF_HOME: process.env.DVS_CHATTERBOX_MODELS?.trim() || paths.chatterboxModels,
        HF_HUB_CACHE: `${process.env.DVS_CHATTERBOX_MODELS?.trim() || paths.chatterboxModels}\\hub`,
        PKUSEG_HOME: `${process.env.DVS_CHATTERBOX_MODELS?.trim() || paths.chatterboxModels}\\pkuseg`,
        TEMP: paths.chatterboxTemp, TMP: paths.chatterboxTemp, TMPDIR: paths.chatterboxTemp } });
    this.child = child;
    const lines = createInterface({input: child.stdout});
    lines.on("line", line => {
      let response: WorkerResponse;
      try { response = JSON.parse(line) as WorkerResponse; } catch { return; }
      const current = this.pending.get(response.id);
      if (!current) return;
      if (response.event) { current.onProgress?.(response.event, response.device); return; }
      this.finish(response.id);
      if (response.ok) current.resolve(response);
      else current.reject(new Error(`Chatterbox worker failed (${response.errorType ?? "unknown error"}); inspect local runtime diagnostics`));
    });
    // Worker diagnostics are intentionally not forwarded: Python exception output
    // can contain private paths or input text from third-party libraries.
    child.stderr.on("data", () => undefined);
    child.on("error", error => { this.rejectAll(new Error(`Could not start Chatterbox worker: ${error.message}`)); });
    child.on("exit", (code, signal) => {
      if (this.child === child) this.child = undefined;
      this.rejectAll(new Error(`Chatterbox worker exited unexpectedly (${signal ?? code ?? "unknown"})`));
    });
    return child;
  }

  private finish(id: string) {
    const current = this.pending.get(id);
    if (!current) return;
    this.pending.delete(id);
    if (current.timeout) clearTimeout(current.timeout);
    if (current.abort && current.signal) current.signal.removeEventListener("abort", current.abort);
  }

  private rejectAll(error: Error) {
    for (const [id, current] of this.pending) { this.finish(id); current.reject(error); }
  }

  private send(request: Record<string, unknown>, options: {signal?: AbortSignal; timeoutMs?: number; onProgress?: (event: string, device?: string) => void} = {}) {
    const id = randomUUID();
    const run = async () => {
      options.signal?.throwIfAborted();
      const child = this.start();
      return await new Promise<WorkerResponse>((resolvePromise, rejectPromise) => {
        const current: Pending = {resolve: resolvePromise, reject: rejectPromise, signal: options.signal, onProgress: options.onProgress};
        current.timeout = setTimeout(() => {
          this.finish(id); child.kill(); rejectPromise(new Error("Chatterbox inference timed out; the worker will restart on the next request"));
        }, options.timeoutMs ?? (Number(process.env.DVS_CHATTERBOX_REQUEST_TIMEOUT_MS) || defaultTimeoutMs));
        current.abort = () => { this.finish(id); child.kill(); rejectPromise(new DOMException("Chatterbox request cancelled", "AbortError")); };
        if (options.signal?.aborted) { current.abort(); return; }
        options.signal?.addEventListener("abort", current.abort, {once: true});
        this.pending.set(id, current);
        child.stdin.write(JSON.stringify({...request, id}) + "\n", error => {
          if (error) { this.finish(id); rejectPromise(new Error("Could not send request to Chatterbox worker")); }
        });
      });
    };
    const result = this.tail.then(run, run);
    this.tail = result.catch(() => undefined);
    return result;
  }

  health(options: {signal?: AbortSignal} = {}) { return this.send({action: "health"}, {...options, timeoutMs: 30000}); }

  synthesize(request: {text: string; languageId: "pt" | "en" | "es" | "fr"; output: string; audioPromptPath?: string;
    exaggeration: number; cfgWeight: number}, options: {signal?: AbortSignal; onProgress?: (event: string, device?: string) => void} = {}) {
    return runExclusiveGpuInference("chatterbox", () => this.send({action: "synthesize", ...request}, options), {
      signal: options.signal, onWaiting: () => options.onProgress?.("waiting-for-gpu"),
    });
  }

  close() { this.child?.kill(); this.child = undefined; this.rejectAll(new Error("Chatterbox worker stopped")); }
}

export const chatterboxWorker = new ChatterboxWorker();
process.once("exit",()=>chatterboxWorker.close());

export function chatterboxInstallationStatus(): ChatterboxRuntimeStatus {
  const paths=resolveRuntimePaths(),python=resolve(process.env.DVS_CHATTERBOX_PYTHON?.trim()||paths.chatterboxPython);
  const worker=existsSync(paths.chatterboxWorker),installed=existsSync(python);
  return {available:installed&&worker,python:installed,worker,detail:installed&&worker?"Isolated Chatterbox runtime is installed; run Voice Studio health check for a live probe":"Install the isolated Chatterbox runtime and worker"};
}

export type ChatterboxRuntimeStatus = {
  available: boolean;
  python: boolean;
  worker: boolean;
  detail?: string;
  device?: string;
  torch?: string;
  version?: string;
};

export async function chatterboxRuntimeStatus(): Promise<ChatterboxRuntimeStatus> {
  const paths = resolveRuntimePaths();
  const python = resolve(process.env.DVS_CHATTERBOX_PYTHON?.trim() || paths.chatterboxPython);
  if (!existsSync(python) || !existsSync(paths.chatterboxWorker)) return {available: false, python: existsSync(python), worker: existsSync(paths.chatterboxWorker), detail: "Isolated runtime or worker is missing"};
  try {
    const status = await chatterboxWorker.health();
    return {available: true, python: true, worker: true, device: status.device, torch: status.torch, version: status.chatterbox};
  } catch (error) {
    return {available: false, python: true, worker: true, detail: error instanceof Error ? error.message : "Runtime health check failed"};
  }
}
