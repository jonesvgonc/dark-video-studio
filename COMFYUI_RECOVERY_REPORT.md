# Phase 3.9 — ComfyUI recovery report

Status: live local generation validated; lifecycle handoff and checkpoint acquisition provenance remain unverified.

## Root cause

Comfy Desktop's stored installation entry pointed to a stale/missing directory `E:\ConfyUI\My COnfy`. The Desktop metadata is not the same installation as Dark Video Studio's private runtime. The project contained a valid ComfyUI 0.27.0 source checkout, venv and SD 1.5 checkpoint at `.studio\comfyui`; no service was running at the beginning of this increment. We preserved Desktop metadata and copied the project runtime to `D:\Codex`.

## Recovered runtime

- Source: `D:\Codex\ComfyUI\source`.
- Python: `D:\Codex\ComfyUI\venv\Scripts\python.exe`, 3.12.10.
- Torch: 2.10.0+cu128; CUDA available.
- Hardware: NVIDIA GeForce RTX 4060, 8,188 MiB reported.
- ComfyUI: 0.27.0.
- Endpoint: `http://127.0.0.1:8188`.
- Model file: `v1-5-pruned-emaonly-fp16.safetensors`, 2,132,696,762 bytes, SHA-256 `E9476A13728CD75D8279F6EC8BAD753A66A1957CA375A1464DC63B37DB6E3916`.
- A previous start attempt completed torch/CUDA initialization then remained unavailable; the D copy now returns `/system_stats`, `object_info`, model inventory and workflow data through Dark Video Studio's loopback API.
- Current startup intentionally disables unneeded custom nodes, binds loopback only, and sends Comfy input/output/temp to D.

## Model licensing and provenance

The existing filename and model metadata indicate Stable Diffusion 1.5. The upstream Stable Diffusion v1.5 model card declares CreativeML OpenRAIL-M and describes restrictions; see the [upstream model card](https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5) and [license text](https://huggingface.co/spaces/CompVis/stable-diffusion-license). The hash match proves the migrated copy is byte-identical to the local source, but no signed manifest or acquisition receipt proves which publisher delivered the local checkpoint. Record this as provenance uncertainty; do not represent generated content as archival imagery. The separate Piper Cadu card records CC0 for the voice model dataset.

## Live validation

The loopback `/system_stats` response reports ComfyUI 0.27.0, Python 3.12.10 and Torch 2.10.0+cu128. The Dark Video Studio UI API reports lifecycle state `ExternalBusy` because the detected process was started outside the app lifecycle manager; the manager correctly refuses to stop a process it does not own. Inventory and workflow endpoints returned successful results. A direct generation smoke request, standalone app image generation, and the documentary's visual generation all succeeded. The documentary contains 70 generated ComfyUI scene assets and 2 ComfyUI thumbnail variations. The full-resolution final MP4 passed post-render quality validation. Generation succeeded against the external loopback process; an app-owned start/stop handoff test is still open, so lifecycle acceptance is partial.

## Follow-up

Validate application-managed start/stop using a newly spawned process whose ownership is recorded. Do not kill a listener based solely on port number or PID without checking ownership. Keep provenance uncertainty visible in the media/license report; do not claim a verified upstream acquisition receipt for the existing checkpoint.
