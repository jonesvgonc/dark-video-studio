# Phase 3.10 Task Matrix

| Area | Status | Evidence / remaining gate |
|---|---|---|
| Existing WWII project recovery | Preserved; waiting at script | Same project/request `brasil-segunda-guerra-free-llm` / `78bd7624-7cf7-4965-9ed4-8e196fb7f01c`; prior research retained and not rerun. Current state `WaitingForQuota`, next Groq account-window availability 2026-12-14 03:11:47.380Z UTC / 00:11:47 BRT. |
| Quota accounting root cause | Audited; wait confirmed local | 156,953/160,000 local rolling TPD tokens; 133,648 reported + 23,305 no-receipt estimates. Remaining 3,047 < 3,699 next section estimate. 429 was transient provider TPM at 13:28 UTC with 7s retry; not a current RPD exhaustion. |
| Legacy reservation reconciliation | Implemented and applied without deleting usage | 20 legacy reservations linked to matching provider/model attempts; 2 expired queue placeholders; 1 ambiguous estimate retained as Abandoned. Effective attempt usage unchanged. |
| Script request sizing and evidence IDs | Implemented; mock-validated | Section prompts are slimmed and bounded to 6,000 estimated tokens, with 400-token TPM headroom. JSON Schema checks constants, enums and array bounds; each script section is constrained to its preassigned fact IDs. |
| OpenRouter reasoning and structured outputs | Implemented; production Muse attempt rejected | `OPENROUTER_REASONING_EFFORT` is configurable and capability-gated. Muse Ember `:free` still returned malformed/truncated JSON for documentary section prompts; stopped retries and restored Groq routing. Exact ZDR/data-deny/no-fallback controls remained active. |
| Cloud LLM usage in production report | Implemented | `production-report.json` distinguishes request-attributed recovery usage, project-lifetime Google usage, and the rolling-24h workspace/provider account aggregate. This recovery: 13 attempts, 24,623 actual tokens (8 Qwen, 5 Muse). Account aggregate includes benchmarks and other work. |
| Production report resume stage | Implemented; mock-validated | Blocked `script` is prioritized over earlier optional pending stages; historical durations no longer mark a current pending stage as completed. |
| ComfyUI queue recovery | Implemented; local endpoint healthy and idle | Queue/execution limits separated, SQLite ownership and resumption, progress-aware wait state, safe owned-job cancellation; live `/queue` returned 0 running / 0 pending and `/system_stats` returned one device. |
| Groq model-specific reasoning handling | Implemented and mock-tested | GPT-OSS uses `include_reasoning:false`; Qwen JSON uses hidden/no reasoning; current official documentation was checked. |
| Live Groq comparison v2 | Partially passed; factual editing required | Three requests transmitted, two schema-valid outputs (GPT-OSS 20B, Qwen 3.8 27B), one empty GPT-OSS 120B response; 6,393 provider-reported tokens total. Both usable outputs contain unsupported causal framing. |
| New documentary execution | In progress; blocked and resumable | Script stage is stopped by the account-wide 24-hour Groq budget; Muse structured output was malformed and is not selected. Piper is configured; no narration, new images, preview or final MP4 in this continuation. |
| Groq API discovery and chat adapter | Authenticated discovery and live generation passed | 11 catalog models; owner-confirmed Free profile, exact allowlist and account limits. Qwen returned usable section material before a fact-ID assignment mismatch was caught; request now waits for the rolling daily reserve. |
| OpenRouter API discovery and chat adapter | Small live tasks passed; long documentary JSON unsuitable in this run | 434 catalog models. Muse Ember exact `:free` passed small text, pt-BR, JSON and visual prompt acceptance; documentary section prompts returned malformed/truncated JSON. Gemma endpoint was unavailable under required ZDR, so routing remained disabled for it. |
| Existing Gemini and Ollama preservation | Regression passed | full suite: 268 passed, 0 failed, 1 opt-in skipped |
| FREE_ONLY and paid OpenAI rejection | Implemented | test configuration and routing |
| Protected credentials | Implemented | Windows Credential Manager; no live key configured by this task |
| Catalog/capability discovery | Partial | runtime 5-minute cache; no durable registry |
| Commercial-use approval | Owner-approved for stated scope | exact selected model IDs recorded; out-of-scope/private material remains prohibited |
| Provider quotas and automatic resume | Implemented; local wait persisted | Rolling-window account scopes, atomic reservations, receipt reconciliation, expired wait cleanup, restart-persistent batch and direct-journal scheduler. Per-project scheduling considers only the newest run, prevents stale retries, and leaves batch-owned waits to the batch scheduler to avoid duplicate requests. Direct production resumes the same run ID/checkpoints; the UI Queue displays provider/model/scope and next BRT attempt. Reopens at due time only; provider response can impose a new wait. |
| Shared Google quota manager | Preserved, not unified | Google retains existing project-specific ledger |
| Task routing / fallback / presets | Implemented, configurable | full task enum is registered; no benchmark-driven ranking; explicit routes required |
| Script Studio / Visual Prompt Studio | Existing service path preserved | standalone live content tests not run |
| Thumbnail / YouTube Studio | Existing service path preserved | no comparative live quality results |
| Production profile snapshots | Implemented for route/fallback fields | Configuration/profile snapshot regression tests pass; broader job-level route snapshot acceptance remains |
| Cloud provider connection-test and model catalog UI | Partial | Local API health, redacted credential status, and authenticated Groq/OpenRouter catalog route passed; no generation/health benchmark was run |
| Quality benchmark | Partial live comparison | v1 failures retained; v2 report contains three exact-model results, usage and manual editorial notes. No model is certified as a factually reliable final-script generator without validation/revision. |
| Five-scene prompt/image comparison | Not run | requires validated ComfyUI workflow/checkpoint and approved cloud models |
| Fresh WWII documentary | In progress; blocked | Existing `brasil-segunda-guerra-free-llm` project/request; reuse research and assets. Needs ComfyUI queue availability and later quota recovery. |
| Browser/API validation | Partial | API route exercised for both credentialed catalog discoveries; broad Studio/Batch browser validation remains |
| Regression, lint, typecheck, UI build | Passed | Latest full `npm test`: 291 passed / 0 failed / 1 opt-in skipped. `npm run lint` (ESLint + TypeScript) and `git diff --check` passed. Vite UI build passed to a temporary writable directory with the existing large-chunk warning; the default `dist/ui` was left untouched after Windows EPERM denied clearing it. |
| Conservative token/context planning | Mock-validated | Reservations include system, prompt, schema and output allowance; actual token and rate-limit headers reconcile future reservations |
| OpenRouter privacy routing | Mock-validated; live route pending | Requests pin `zdr=true`, `data_collection=deny`, and `allow_fallbacks=false`; exclude NVIDIA |
| Groq organization quota profile | Owner-confirmed and configured | Original limits preserved; operational shared ceiling is 24 RPM / 800 RPD / 6400 TPM / 160000 TPD after one 20% reserve |
| Remotion production bundle and rendering | Local validation passed | Isolated writable Rspack cache; 1,087-file bundle built and existing-artifact short render smoke passed after removing conflicting global still-image format. Existing cache preserved. |

## Previously recorded phase state

Phase 3.9's acceptance report remains `Phase39Blocked`. No previous project or artifact was replaced.
