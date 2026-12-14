# Phase 3.10.1 Task Matrix

| Work item | State | Evidence / remaining action |
|---|---|---|
| Preserve existing projects, models, quotas and assets | Complete | No project/pinned workflow/final video overwritten; original images remain intact. |
| Audit ComfyUI runtime and baseline visuals | Complete | Hardware profile and existing-model audit in benchmark directory; four poor legacy samples inspected. |
| Install Z-Image-Turbo plus dependencies | Complete | Safetensors integrity verified; 12/12 paired runs through registered workflow v2. |
| Install FLUX.2 Klein 4B plus dependencies | Complete | Safetensors integrity verified; 12/12 paired runs through registered workflow v2 on RTX 4060 8 GB with offload. |
| Candidate commercial-license research | Partial | Juggernaut and DreamShaper excluded from production routing; no weights downloaded because licensing was not clear. |
| Model-specific API workflow registry | Complete | `z-image-turbo-int8@2`, `flux2-klein-4b@2`; both generated real images. |
| Editor workflows | Partial | Official editor JSONs preserved for Z, FLUX.2 and Real-ESRGAN; editor import remains unverified in a live UI. |
| Model-aware prompt handling | Complete | Architecture routing, unsupported-negative-prompt handling and profile metadata covered by tests. |
| Controlled benchmark | Complete | 12 shared prompts × 2 new models; 24/24 application-service technical successes; performance CSV and HTML contact sheet generated. UI page-level interaction remains pending. |
| Selective repair candidates | Complete | Five legacy images, five new candidates; before/after gallery; no changes applied to prior projects. |
| Real local upscaler installation | Complete | RealESRGAN_x4plus safetensors installed on D:, SHA-256 recorded. |
| Real local upscale execution | Complete | One sample ran in 4.2 s, output 3072×1728; original preserved. |
| Upscaler integration into Standalone Visual Studio/CLI | Not started | Current CLI supports Lanczos only; add a reusable app service, input upload, cancellation and UI action. |
| Upscale perceptual evaluation | Pending | Owner review of before/after gallery. VRAM was not sampled for this single upscale. |
| Model-specific production quality profiles | Partial | Recommendations are measured/provisional; automated model-aware profile resolution remains to implement. |
| Image refinement/inpainting | Not started | No compatible local workflow executed. |
| Quality review | Pending | Human worksheet provided; automated QC is technical only, not historical/aesthetic truth. |
| Automated regression tests | Complete | 300 passed, 0 failed, 1 skipped (301 total), including Real-ESRGAN workflow contract test. |
| ESLint / TypeScript | Complete | Passed with the workflow contract test included. |
| UI build / Remotion bundle | Complete | Both passed using alternate output directories to avoid the active server's file locks. |
| Docs, rollback and no-cost record | Partial | Reports/docs updated. Owner review and remaining integration gates keep milestone open. |
