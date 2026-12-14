import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { runtimeChildEnvironment, resolveRuntimePaths } from "./runtime-paths.ts";

export type ComfyLifecycleState = "Stopped" | "Starting" | "Ready" | "ExternalBusy" | "Failed";
type ComfyLifecycleStatus = { state: ComfyLifecycleState; endpoint: string; ownedByApplication: boolean; pid?: number; message?: string };

function endpointConfig() {
  const raw = process.env.DVS_COMFYUI_URL?.trim() || "http://127.0.0.1:8188";
  const url = new URL(raw);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("ComfyUI lifecycle accepts only a local loopback HTTP endpoint");
  }
  return { url: raw.replace(/\/$/u, ""), port: String(Number(url.port || 80)) };
}

function checkedRuntime() {
  const paths = resolveRuntimePaths();
  const source = realpathSync(process.env.DVS_COMFYUI_SOURCE?.trim() || join(paths.comfyui, "source"));
  const python = realpathSync(process.env.DVS_COMFYUI_PYTHON?.trim() || paths.comfyuiPython);
  const isInside = (path: string) => { const rel = relative(realpathSync(paths.root), path); return rel === "" || (!rel.startsWith(".." + sep) && rel !== ".."); };
  if (!isInside(source) || !isInside(python)) throw new Error("ComfyUI runtime paths must stay under DVS_RUNTIME_ROOT");
  const main = join(source, "main.py");
  if (!existsSync(main)) throw new Error("ComfyUI main.py is missing from the configured D runtime");
  return { paths, source, python, main };
}

export class ComfyUiLifecycle {
  #child: ChildProcess | undefined;
  #state: ComfyLifecycleState = "Stopped";
  #message: string | undefined;
  #endpoint = "http://127.0.0.1:8188";

  async status(): Promise<ComfyLifecycleStatus> {
    const config = endpointConfig(); this.#endpoint = config.url;
    if (this.#child && this.#child.exitCode === null) {
      if (await this.#healthy()) { this.#state = "Ready"; this.#message = undefined; }
      return { state: this.#state, endpoint: this.#endpoint, ownedByApplication: true, pid: this.#child.pid, ...(this.#message ? { message: this.#message } : {}) };
    }
    this.#child = undefined;
    if (await this.#healthy()) return { state: "ExternalBusy", endpoint: this.#endpoint, ownedByApplication: false, message: "A loopback ComfyUI service is already active; the application will not stop or replace it." };
    return { state: this.#state === "Failed" ? "Failed" : "Stopped", endpoint: this.#endpoint, ownedByApplication: false, ...(this.#message ? { message: this.#message } : {}) };
  }

  async start(): Promise<ComfyLifecycleStatus> {
    const current = await this.status();
    if (current.state === "Ready" || current.state === "Starting" || current.state === "ExternalBusy") return current;
    const { paths, source, python } = checkedRuntime();
    const { url, port } = endpointConfig(); this.#endpoint = url;
    for (const directory of [paths.temp, paths.comfyuiInput, paths.comfyuiOutput, paths.comfyuiTemp, join(paths.root, "Logs")]) mkdirSync(directory, { recursive: true });
    const output = process.env.DVS_COMFYUI_OUTPUT_DIRECTORY?.trim() || paths.comfyuiOutput;
    const input = process.env.DVS_COMFYUI_INPUT_DIRECTORY?.trim() || paths.comfyuiInput;
    const temp = process.env.DVS_COMFYUI_TEMP_DIRECTORY?.trim() || paths.comfyuiTemp;
    const stdout = openSync(join(paths.root, "Logs", "comfyui.log"), "a");
    const stderr = openSync(join(paths.root, "Logs", "comfyui-error.log"), "a");
    const env = runtimeChildEnvironment({ ...process.env,
      DVS_COMFYUI_SOURCE: source, DVS_COMFYUI_PYTHON: python,
      DVS_COMFYUI_MODELS_DIRECTORY: process.env.DVS_COMFYUI_MODELS_DIRECTORY?.trim() || paths.comfyuiModels,
      DVS_COMFYUI_OUTPUT_DIRECTORY: output, DVS_COMFYUI_INPUT_DIRECTORY: input, DVS_COMFYUI_TEMP_DIRECTORY: temp,
    }, paths);
    try { this.#child = spawn(python, ["main.py", "--listen", "127.0.0.1", "--port", port,
      "--output-directory", output, "--input-directory", input, "--temp-directory", temp,
      "--disable-auto-launch", "--disable-all-custom-nodes", "--force-fp16"], {
      cwd: source, env, windowsHide: true, stdio: ["ignore", stdout, stderr],
    }); } finally { closeSync(stdout); closeSync(stderr); }
    this.#state = "Starting"; this.#message = undefined;
    this.#child.once("error", (error) => { this.#state = "Failed"; this.#message = "ComfyUI could not be started: " + error.message.slice(0, 240); });
    this.#child.once("exit", (code, signal) => {
      if (this.#state !== "Stopped") { this.#state = "Failed"; this.#message = `ComfyUI exited (code ${String(code)}, signal ${String(signal)})`; }
      this.#child = undefined;
    });
    return { state: this.#state, endpoint: this.#endpoint, ownedByApplication: true, pid: this.#child.pid };
  }

  async stop(): Promise<ComfyLifecycleStatus> {
    const current = await this.status();
    if (!this.#child || this.#child.exitCode !== null) {
      if (current.state === "ExternalBusy") throw new Error("Refusing to stop a ComfyUI process not started by this application");
      this.#state = "Stopped"; this.#message = undefined;
      return { state: this.#state, endpoint: this.#endpoint, ownedByApplication: false };
    }
    this.#state = "Stopped";
    this.#child.kill("SIGTERM");
    const child = this.#child;
    await Promise.race([new Promise<void>((resolve) => child.once("exit", () => resolve())), new Promise<void>((resolve) => setTimeout(resolve, 8000))]);
    if (child.exitCode === null && child.pid) {
      const { spawnSync } = await import("node:child_process");
      spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", timeout: 5000 });
    }
    this.#child = undefined;
    return { state: "Stopped", endpoint: this.#endpoint, ownedByApplication: false };
  }

  async #healthy() {
    try { const response = await fetch(this.#endpoint + "/system_stats", { signal: AbortSignal.timeout(1200) }); return response.ok; }
    catch { return false; }
  }
}

