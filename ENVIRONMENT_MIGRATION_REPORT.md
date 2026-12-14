# Phase 3.9 — Environment migration inventory

Status: in progress · checkpoint: 2026-12-12

This inventory distinguishes project-owned runtimes from global and shared state. The repository remains at `E:\Projects\VideoStudio\dark-video-studio`. No original media, project database, credentials, old project, or source runtime was deleted.

## C: findings and decisions

| Path | Purpose / owner | Size / active use | Shared? | DVS destination and configuration | Removal |
|---|---|---:|---|---|---|
| `C:\Users\Jones\AppData\Local\Programs\Python\Python312\python.exe` | Global Python installation | Present; no Piper/Faster Whisper package in this interpreter | Yes / machine user tools | Retained. DVS uses dedicated virtual environments under `D:\Codex`. | Never remove in this migration |
| `C:\Users\Jones\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg...` | FFmpeg/FFprobe | Present on PATH | Yes | Retained; application invokes shared executable, while DVS intermediates/temp are redirected to D. | Never remove |
| `C:\Users\Jones\AppData\Local\Programs\Ollama\ollama.exe` | Global Ollama executable | Present; no active server/model was validated in this run | Yes | Retained. `OLLAMA_MODELS` is not set globally; service ownership remains with Ollama. | Never remove |
| `C:\nvm4w\nodejs\node.exe` | Global Node.js used by repository | Present | Yes | Retained; npm cache for DVS is process-scoped at `D:\Codex\Cache\npm`. | Never remove |
| `C:\Users\Jones\.cache\huggingface` | Hugging Face hub cache, approx. 1.06 GB at inventory | Historical model blobs; individual ownership/use not fully attributable | Shared/unknown | DVS Faster Whisper model copy came from its project-owned `.studio\whisper-runtime`; new cache environment points to `D:\Codex\HuggingFace`. | Preserve; no broad cache deletion |
| `C:\Users\Jones\AppData\Local\Temp` | Windows user temp | Used by default outside runtime launcher | Shared | `start-dark-video-studio.ps1` scopes `TEMP/TMP/TMPDIR` to `D:\Codex\Temp` for the launched app and children. Existing Codex/test outputs not attributed confidently. | Preserve |
| `C:\Users\Jones\AppData\Roaming\Comfy Desktop` and `C:\Users\Jones\AppData\Local\Comfy-Desktop` | Comfy Desktop app metadata/cache | Desktop metadata pointed at stale `E:\ConfyUI\My COnfy`; no active process | App metadata is separate; Desktop state may include device identifiers | Left unchanged pending validation of app-managed ComfyUI. DVS runs its own project-owned ComfyUI runtime. | Preserve; no wholesale migration/deletion |
| `C:\Users\Jones\AppData\Local\Programs\Ollama` | Global Ollama install | Present | Yes | Retained | Never remove |

No project-exclusive executable/runtime installation on C: was identified for Piper, Faster Whisper, or ComfyUI. The app-owned copies were in `E:\Projects\VideoStudio\dark-video-studio\.studio`; they were copied, not moved, to D for validation. This prevents breaking the existing app before proving D is an end-to-end replacement.

## D: created structure and copied runtime state

Required directories created/verified under `D:\Codex`: `Temp`, `Cache\{npm,pip,Python,PyTorch,Remotion,Browser}`, `ComfyUI\{Input,Output,Temp}`, `Models\{Checkpoints,LoRA,VAE,ControlNet,Upscale}`, `Piper\Voices`, `Whisper`, `HuggingFace`, `Ollama`, `Tools`, `Logs`, `Validation`, `Backups`. `D:\Codex\Work` pre-existed and was not touched.

| Source (preserved) | Destination | Files / bytes | Verification |
|---|---|---:|---|
| `.studio\comfyui\source` | `D:\Codex\ComfyUI\source` | 1,443 / 2,292,806,683 | count+bytes match; SD1.5 checkpoint SHA-256 `E9476A13728CD75D8279F6EC8BAD753A66A1957CA375A1464DC63B37DB6E3916` matches source and D copy |
| `.studio\comfyui\venv` | `D:\Codex\ComfyUI\venv` | 42,096 / 5,631,486,882 | count+bytes match; Python 3.12.10, Torch 2.10.0+cu128, `torch.cuda.is_available() == true` |
| `.studio\comfyui\uv-cache` | `D:\Codex\Cache\Python\comfy-uv` | 39,278 / 5,585,630,227 | count+bytes match |
| `.studio\tts-runtime\venv` | `D:\Codex\Piper\venv` | 2,531 / 165,970,379 | count+bytes match; `piper_tts` and `onnxruntime` import succeed |
| `.studio\tts-runtime\models` | `D:\Codex\Piper\Voices` | 5 / 205,562,385 | count+bytes match; includes pt-BR Cadu model and CC0 model card |
| `.studio\whisper-runtime\venv` | `D:\Codex\Whisper\venv` | 2,718 / 279,724,994 | count+bytes match; `faster_whisper` import succeeds |
| `.studio\whisper-runtime\models` | `D:\Codex\Whisper\models` | 7 / 147,884,043 | count+bytes match |
| `.studio\whisper-runtime\huggingface` | `D:\Codex\HuggingFace\whisper` | 2 / 9,285 | count+bytes match |

The four original runtime/model roots in the repository remain as rollback copies and project state. D free space was approx. 369.9 GB before copying; exact post-copy free space will be reported after production. No C: storage was reclaimed in this increment.

## Runtime variables and process behavior

The launcher sets process-only values: `DVS_RUNTIME_ROOT`, `TEMP`, `TMP`, `TMPDIR`, `npm_config_cache`, `PIP_CACHE_DIR`, `PYTHONPYCACHEPREFIX`, `HF_HOME`, `HF_HUB_CACHE`, `TORCH_HOME`, `XDG_CACHE_HOME`, `UV_CACHE_DIR`, and `PLAYWRIGHT_BROWSERS_PATH`. It maps Piper, Whisper and ComfyUI executable/model/input/output/temp directories to D. `runtimeChildEnvironment()` applies the same environment to Python bridges. It does not modify user- or machine-wide Windows environment settings.

The configuration panel reads effective local runtime paths from `/api/diagnostics/runtime-paths`; exported diagnostics remain redacted. Startup script: `./start-dark-video-studio.ps1 -Task api|ui|studio|test|lint|build`.

## Remaining C: limitations

- Global Node, Python, FFmpeg and Ollama executables stay on C because they are shared tools.
- The mixed-ownership Hugging Face cache stays because deleting or moving it could affect other tools; DVS is explicitly directed to the isolated D cache.
- Windows and Codex may write operational data to C outside this application process. The requirement is to redirect avoidable DVS child-process temp/cache output, not claim that Windows performs no C writes.
- C: reclaim and removal totals are `0` until specific DVS-exclusive C copies are demonstrated and their D counterparts pass actual operations. No such removable copy has been identified yet.
