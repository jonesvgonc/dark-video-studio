# ComfyUI Models and Workflows — Phase 3.10.1

## Runtime and hardware

- ComfyUI source: `D:\Codex\ComfyUI\source`, version 0.27.0.
- Python: `D:\Codex\ComfyUI\venv\Scripts\python.exe`, Python 3.12.10; PyTorch 2.10.0+cu128; CUDA 12.8.
- GPU: RTX 4060, 8,188 MiB VRAM; sampled paired-run peak 7,637 MiB. Keep image generation sequential and avoid concurrent Ollama/Whisper GPU jobs.
- System RAM: 31.9 GiB total, 16.7 GiB available at baseline observation. Custom nodes disabled; startup flags include `--disable-all-custom-nodes --force-fp16`.
- Model root: `D:\Codex\ComfyUI\source\models`. The proposed `D:\Codex\ComfyUI\Models` did not exist, so the active runtime path was retained.

## Installed image models

### Z-Image-Turbo INT8 ConvRot

- Diffusion file: `diffusion_models\z_image_turbo_int8_convrot.safetensors` — 6,201,001,296 bytes, SHA-256 `be517ebd47c912a5626a588e1aeea43e6be4a43c0cdcd2b48a2a780d9f358635`.
- Text encoder: `text_encoders\qwen_3_4b_fp8_mixed.safetensors` — 5,631,994,051 bytes, SHA-256 `72450b19758172c5a7273cf7de729d1c17e7f434a104a00167624cba94f68f15`.
- VAE: `vae\ae.safetensors` — 335,304,388 bytes, SHA-256 `afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38`.
- License: Apache-2.0 for the [Comfy-Org repack](https://huggingface.co/Comfy-Org/Z-Image-Turbo).
- Validated workflow: `z-image-turbo-int8@2`; 768×432, 9 steps, CFG 1, Euler/simple, no negative-prompt input.
- Measured 12-image shared-prompt mean 29.3 s, median 28.4 s.

### FLUX.2 Klein 4B

- Diffusion file: `diffusion_models\flux-2-klein-4b.safetensors` — 7,751,105,712 bytes, SHA-256 `ec3d4e733a771f61c052fb4856c48b336c55eaf2c65487c2a1faeb9bbda7a343`.
- Text encoder: `text_encoders\qwen_3_4b_fp4_flux2.safetensors` — 3,848,213,998 bytes, SHA-256 `3eab03a77adb0ee5304a4e677d5c10ac22f9049c1d7c894adca4f8bb39206ca8`.
- VAE: `vae\flux2-vae.safetensors` — 336,211,292 bytes, SHA-256 `868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3`.
- License: Apache-2.0 for [Comfy-Org FLUX.2 Klein 4B](https://huggingface.co/Comfy-Org/Flux-2-Klein-4B). Model card recommends approximately 13 GB VRAM; this 8 GB machine completed with offload but little headroom.
- Validated workflow: `flux2-klein-4b@2`; 768×432, 4 steps, CFG 1, Euler/simple; negative conditioning is zeroed rather than exposed as a model control.
- Measured 12-image shared-prompt mean 22.0 s, median 22.1 s.
- Version 1 using `SamplerCustomAdvanced` failed on ComfyUI 0.27.0 (`sampler` was a string rather than the node object). Version 2 uses the tested core `KSampler` path; do not silently revert.

### Real-ESRGAN x4plus

- File: `upscale_models\RealESRGAN_x4plus.safetensors` — 66,857,836 bytes, SHA-256 `37f9a931c215f040aa6d50f711f2cb115f713c46df1d0d6469a8bd7bfe9a60bb`.
- Source: [Comfy-Org repack](https://huggingface.co/Comfy-Org/Real-ESRGAN), BSD-3-Clause; official card says to place the file in `models/upscale_models`.
- API and editor workflow files: `src/production/phase2/realesrgan-upscale-api.json` and `realesrgan-upscale-editor.json`.
- One real local test produced 3072×1728 from 768×432 in 4.2 seconds. The original was preserved. Per-operation VRAM and perceptual improvements remain to be reviewed.
- Current Visual Studio/CLI has not been connected to this ComfyUI upscaler. Existing `visual-lab upscale` uses FFmpeg Lanczos and is not Real-ESRGAN.

## Excluded candidates and license boundaries

- Existing SD 1.5 remains for compatibility only. CreativeML OpenRAIL-M restrictions and uncertain acquisition provenance make it unsuitable as a new commercial production default.
- Juggernaut XL was not downloaded because publisher terms require commercial licensing.
- DreamShaper XL was not downloaded; commercial/output conditions remain unreviewed.
- Commercial use of generated images is distinct from commercial redistribution of model weights. Check model and output terms before a release.

## Workflow registry and UI

- Registered immutable API workflow versions: `.studio\visual-registry\workflows\z-image-turbo-int8.v2.json` and `flux2-klein-4b.v2.json`.
- Official editor JSON templates are preserved in `src\production\phase2`. Their embedded subgraph structure was not loaded interactively in ComfyUI, so editor import is unverified; API execution is validated.
- Existing project workflow pins and the global default remain unchanged.
- The server currently running at `http://127.0.0.1:4174` predates the latest architecture changes. Restart Dark Video Studio when convenient to expose FLUX.2 in that UI; do not change a pinned project workflow without a project-level preview.

## Commands verified against this CLI

From `E:\Projects\VideoStudio\dark-video-studio`:

```powershell
npm run studio -- visual-lab hardware
npm run studio -- visual-lab models --url http://127.0.0.1:8188
npm run studio -- visual-lab workflows
npm run studio -- visual-lab validate-model --model diffusion_models:z_image_turbo_int8_convrot.safetensors --url http://127.0.0.1:8188
npm run studio -- visual-lab validate-model --model diffusion_models:flux-2-klein-4b.safetensors --url http://127.0.0.1:8188
npm run studio -- visual-lab upscale --file .\out\benchmarks\comfyui-advanced-image-generation\upscale-before.png --output .\out\benchmarks\comfyui-advanced-image-generation\upscale-lanczos-review.png --scale 2
```

The last command is Lanczos only. There is no supported CLI command for Real-ESRGAN until the application service is added.

The reproducible, already-run local comparison is `node --env-file-if-exists=.env phase3101-benchmark.mjs` (24 local generations; do not rerun just to inspect results). `node --env-file-if-exists=.env phase3101-repairs.mjs` generates five additional candidates. Both require a healthy local ComfyUI and write new files to the local library.

## Reports and review

All benchmark output is under `out\benchmarks\comfyui-advanced-image-generation\`: paired contact sheet, before/after gallery, generation CSV, JSON technical QC, model inventory, license/workflow report, capacity projection, preset candidates and a human-review worksheet. Outputs are technical and review candidates; they are not marked historically accurate or human-approved.

## Rollback

Deselect new workflow/model for the project or restore its prior pinned workflow version. Do not remove files, delete cached outputs or overwrite previous assets as a rollback step. No model download or workflow registration changes the existing project pins automatically.
