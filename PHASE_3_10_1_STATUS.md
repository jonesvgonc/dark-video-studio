# Phase 3.10.1 — Advanced Local Image Generation and ComfyUI Workflow Expansion

**Status: Partially validated; owner review and integration gates remain open.**

## Completed and evidenced

- Audited the active ComfyUI 0.27.0 runtime, Python 3.12.10, PyTorch 2.10.0+cu128, CUDA 12.8, RTX 4060 8 GB, 32 GiB RAM, current folders, existing SD 1.5 workflow and representative historical/GameDev images.
- Installed the Comfy-Org Z-Image-Turbo INT8 model with its matching FP8 Qwen encoder and AE VAE; installed FLUX.2 Klein 4B with its FP4 Qwen encoder and VAE. All six files passed local safetensors integrity checks and their SHA-256 values are in the inventory report.
- Added model-specific ComfyUI API workflows and registered immutable v2 versions. Both models completed 12/12 real `visualStudio.standalone.generate` Application Service calls on the same 12 prompts (24 paired images), 768×432, pinned seeds and model-native settings. The already-running UI/API at port 4174 was not restarted, so the UI page itself remains to confirm.
- Generated five selective repair candidates for old Vietnam War, Brazil WWII and GameDev images. All originals, projects, pinned settings and final videos remain untouched.
- Installed Comfy-Org Real-ESRGAN x4plus and executed a local ComfyUI upscale: 768×432 → 3072×1728 in 4.2 seconds. The original remains unchanged.
- Added a regression test for the Real-ESRGAN API/editor workflow contract.
- Automated test suite after adding the new workflow contract test: 300 passed, 0 failed, 1 skipped (301 total).
- UI bundle and Remotion bundle passed to separate validation directories because the active application holds the standard build directories open. ESLint, TypeScript and `git diff --check` passed with the new workflow test; final docs/report changes are plain Markdown/JSON.
- No external inference API calls or paid services; estimated external inference spend is USD 0.00.

## Observed hardware and benchmark

- Sampled peak GPU memory during the paired benchmark: 7,637 MiB across 278 samples; this is a batch peak, not a per-image measurement.
- Z-Image Turbo INT8: mean 29.3 s, median 28.4 s; 12/12 outputs passed technical file/dimension checks.
- FLUX.2 Klein 4B: mean 22.0 s, median 22.1 s; 12/12 outputs passed technical file/dimension checks.
- FLUX.2's model card recommends approximately 13 GB VRAM. It ran with ComfyUI offloading on this 8 GB card, leaving little headroom.
- Human aesthetic, semantic and historical accuracy scores are intentionally not fabricated. The review galleries and worksheet are ready.

## Remaining gates

- Owner must review the 12 paired concepts and five repair candidates before any candidate is selected for project use.
- The official editor JSON files are present, but their embedded subgraph import has not been tested interactively in ComfyUI. Real API workflows are validated.
- Real-ESRGAN output exists; its per-operation VRAM peak and perceptual benefit require review. The Standalone Visual Studio/CLI is not yet wired to this ComfyUI upscaler; current CLI `upscale` remains FFmpeg Lanczos.
- Image refinement/inpainting and fully model-aware Fast/Balanced/High/Ultra profiles remain incomplete.
- SD 1.5 was not used for a new controlled production batch due restricted commercial terms and uncertain acquisition provenance. Juggernaut XL was not downloaded because separate commercial licensing is required. DreamShaper XL remains excluded pending commercial/output license review.
- The Dark Video Studio server at port 4174 is older than this turn's code changes. It was kept running; restart it later to load the updated FLUX.2 classification and resolution validation.

## Evidence directory

`E:\Projects\VideoStudio\dark-video-studio\out\benchmarks\comfyui-advanced-image-generation\`

Contains the required inventory, audit, license, workflow-validation, performance, image-quality, contact-sheet, before/after, capacity, human-review, preset and final reports. Outputs are review candidates, not production-approved assets.
