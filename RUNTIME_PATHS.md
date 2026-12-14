# Local runtime paths (Phase 3.9)

Dark Video Studio's source repository and production workspace remain at their current locations. The runtime/cache root is separately configurable with `DVS_RUNTIME_ROOT`; on this Windows workstation it is `D:\Codex`.

| Component | Effective root under DVS_RUNTIME_ROOT |
|---|---|
| Temp | `Temp` |
| npm, pip, Python/UV, PyTorch, Remotion, browser caches | `Cache\...` |
| ComfyUI source / Python / model directory | `ComfyUI\source`, `ComfyUI\venv\Scripts\python.exe`, `ComfyUI\source\models` |
| ComfyUI I/O and temp | `ComfyUI\Input`, `ComfyUI\Output`, `ComfyUI\Temp` |
| Piper and voice models | `Piper\venv\Scripts\python.exe`, `Piper\Voices` |
| Faster Whisper Python/model cache | `Whisper\venv\Scripts\python.exe`, `Whisper\models` |
| Hugging Face cache | `HuggingFace` |
| Application-owned logs/validation/backups | `Logs`, `Validation`, `Backups` |

`src/production/phase2/runtime-paths.ts` resolves these roots, preserves explicit per-provider overrides, and prepares process-only child environment variables. It does not modify system/user environment settings and does not permit arbitrary filesystem access. The local Configuration Center exposes the effective paths; diagnostic exports intentionally omit paths and local content.

Run the API/UI in separate PowerShell terminals from the repository root:

```powershell
./start-dark-video-studio.ps1 -Task api
./start-dark-video-studio.ps1 -Task ui
```

For the complete local stack, use `start-dark-video-studio-all.bat`. It checks loopback health endpoints and starts Ollama (11434), ComfyUI (8188), SearXNG (8888), the app API (4174) and UI (5173) only when needed, then opens the UI in the browser. Use `stop-dark-video-studio-all.bat` to stop only process trees recorded as started by that launcher. Services that were already running are left alone. The launcher state and stdout/stderr logs are stored in `.studio/local-servers`; project data, model caches and generated files are preserved.

The launcher redirects only the launched process tree's temp/cache/provider runtime paths. The project workspace, imported assets and output directories remain governed by the existing application/project configuration.
