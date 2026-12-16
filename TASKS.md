# MVP tasks

## Phase 3.10.5 — Voice Studio & Local Voice Cloning (in progress)

- [x] Add Chatterbox Multilingual V3 as an optional local TTS provider through the existing narration graph.
- [x] Add an isolated CUDA runtime, persistent serial worker, timeout/cancel behavior and reference-audio integrity checks.
- [x] Add Voice Studio UI for local voice previews, consent-recorded cloned-profile imports, immutable profile edits and version comparison.
- [x] Validate Windows/V3 runtime compatibility and multilingual generation on the RTX 4060; record objective audio measurements, reference-conditioned synthetic sample and Piper comparison. Owner voice similarity remains unvalidated.
- [x] Add A/B preview controls, CLI previews, cross-process GPU coordination, profile-edit workflow and version-history comparison.
- [x] Validate selective cache reuse/regeneration and generate 3:07 narration from the existing approved script without changing source artifacts or invoking ComfyUI.
- [x] Pass automated tests, lint, UI build, localization check and Remotion bundle; update documentation. Full run: 337 passed, 0 failed, 1 skipped.
- [ ] Complete owner listening/voice-similarity acceptance and manual Voice Studio layout review. See [status](PHASE_3_10_5_STATUS.md) and [task matrix](PHASE_3_10_5_TASK_MATRIX.md).

## Phase 3.10.2 — Internationalization

- [x] Add independent persistent interface locale and four selectable languages.
- [x] Add translation resources, focused tests and a local browser review gallery.
- [ ] Complete dynamic validation and notification localization, review remaining hardcoded text and resolve the full-suite fixture failures.
- [ ] Review linguistic quality and safely deploy the verified application. See [the task matrix](PHASE_3_10_2_TASK_MATRIX.md).

## Render progress telemetry

- [x] Instrument the existing Remotion renderer and persist throttled progress per run.
- [x] Expose live telemetry to the UI, queue and project monitor; add unit tests.
- [x] Validate local 1080p renders at 30 and 24 FPS using deterministic fixtures.
- [ ] Complete full regression acceptance: the current checkout lacks the ignored `projects/research-catalog.json` and `projects/brazil-wwii*.json` fixtures required by existing tests.
- [ ] Validate deployment against a running production when safe to restart the local service.

## Phase 3.10 — Free LLM Providers and Intelligent Routing (in progress)

- [x] Add Groq/OpenRouter official catalog and chat adapters behind the existing LLM interface.
- [x] Enforce FREE_ONLY, exact OpenRouter zero-price `:free` IDs, manual account/model authorization, and commercial-use approval.
- [x] Add protected Windows credential editing, task route/fallback configuration, CLI discovery/usage status, provider metadata, and profile snapshot fields.
- [x] Add mocked tests for discovery, price filtering, schema validation, cache, usage receipts, 429 and transactional quota reservations.
- [x] Verify local credential presence without exposing secrets; authenticate Groq (11 models) and OpenRouter (434 models, 11 live zero-priced `:free` variants) catalog discovery through the CLI and API.
- [x] Fix CLI provider positional validation and accept OpenRouter's official leading-`~` model aliases; add mocked CLI/parser regression coverage.
- [ ] Merge cloud and Google usage/reservations into one unified provider quota manager; add provider reset calendars, monthly/hourly windows and external-usage reconciliation.
- [ ] Add durable, versioned capability registry and explicit provider connection/health diagnostics.
- [ ] Add bounded structured-output repair, provider-specific complete retry accounting and fallback provenance tests.
- [ ] Validate Studio and Batch routes/fallbacks, immutable profile/job snapshots, and standalone Script/Visual Prompt/Thumbnail/YouTube operations.
- [x] Run full regression suite (267 passed, 0 failed, 1 opt-in skipped), lint/TypeScript, and isolated Vite production build.
- [ ] Complete a clean Remotion production bundle; current attempt is blocked by an access-denied deletion of Remotion's existing Webpack cache metadata. Preserve that cache; do not force-delete it.
- [ ] After exact model terms/IDs are approved and Groq quotas are configured, run a bounded live generation benchmark and visual prompt comparison; record provider limits and request/token receipts.
- [ ] Produce a new independent Brazil/FEB documentary with Piper/ComfyUI/local transcription/rendering, verify every artifact and QC; no publication.
- [x] Browser-check the local Configuration Center's provider status, write-only credential fields, and routing editor; confirm the 3.9 gate was not modified.
- [ ] Browser-validate Studio, Batch, queue recovery, provider discovery/health, and full fallback behavior with authorized credentials.

Details: [PHASE_3_10_TASK_MATRIX.md](PHASE_3_10_TASK_MATRIX.md). No Phase 4 work until explicit Phase 3.10 acceptance.



**Phase 3.8.1 final gate (2026-12-12):** Accepted with deferred external validation. All 35 Phase 3.8.1 matrix rows are Implemented/Complete. The owner approved the corrected Scenario C previews; both final MP4s exist, pass quality validation and their reports record Completed. Real Google invoice reconciliation/app allocation and live ComfyUI runtime compatibility remain deferred; FREE_ONLY remains in force. `npm test`: 249 passed, 0 failed, one opt-in Credential Manager test skipped; that integration previously passed 4/4 as the Jones user. `npm run lint`, `npx tsc --noEmit`, isolated UI build, `git diff --check`, and focused billing/ComfyUI tests 14/14 passed. Phase 3.9 is in progress. The current global reconciliation is [PHASE_3_9_TASK_MATRIX.md](PHASE_3_9_TASK_MATRIX.md); 33 older unchecked rows remain unresolved across milestones. No publication or paid API usage occurred.

**Phase 3.9 checkpoint (2026-12-12):** `TASKS.md` now has 216 checked and 33 unchecked rows (34 unchecked at phase entry). The new documentary final passed technical QC; local package export awaits the owner's current hash-bound approval. Regression after the code fixes: 257 passed, 0 failed, 1 opt-in skipped; lint/TypeScript and UI production build passed. This does not close the remaining P1 product acceptance rows. See the Phase 3.9 acceptance, studio validation, production and defect reports. No upload or paid API use occurred.
- [x] Define the architecture, scope and repository instructions.
- [x] Verify three NASA references and link all six scenes to reviewed claims.
- [x] Validate the brief, script, storyboard and continuous 1,800-frame timeline.
- [x] Implement asset providers, provenance, caching and the SQLite checkpoint ledger.
- [x] Generate and verify local narration, 18 timed caption cues, music and five sound effects.
- [x] Inspect the 1920 × 1080 and 1080 × 1920 compositions in Remotion Studio.
- [x] Generate and inspect both watermarked MP4 previews, both thumbnails, the SRT and metadata.
- [x] Verify cache hits, recovery from failure and damaged artifacts, and approval checks for each action and format.
- [x] Pass ESLint and TypeScript checks.
- [x] Record the project owner's confirmation that existing MVP preview/final artifact approvals were reviewed during Phase 3.5.2; see [HUMAN_ACCEPTANCE_RECORD.md](HUMAN_ACCEPTANCE_RECORD.md).
- [ ] Verify and export any missing MVP final MP4 for each selected format; do not overwrite existing exports.
- [x] Record owner-confirmed review of previously existing publication packages for manual upload; see [HUMAN_ACCEPTANCE_RECORD.md](HUMAN_ACCEPTANCE_RECORD.md).

## Phase 2

- [x] Audit the five project documents and existing source. Confirm Node 24, lint and TypeScript, and verify the two existing 1,800-frame previews with FFprobe. The baseline has no automated test suite.
- [x] Test the stage runner and SQLite journal for retry, continuation, artifact recovery, cancellation and approval pauses.
- [x] Verify project creation and listing, stage dependency resolution, and project export against the assembled stage registry.
- [x] Test catalog research, three-language scripts, storyboard references, mock search substitution and rejection of invented model evidence.
- [x] Separate optional web research from source-required script validation: opinions, explainers, tutorials, storytelling, Shorts, Top 10 and general templates can proceed with candidate-context warnings; news and historical templates retain factual evidence gates. Added legacy-template policy coverage for CrazyDev Opinion and a historical blocking regression.
- [x] Verify provider discovery from the CLI and document opt-in configuration.
- [x] Test incremental visual assets, measured eSpeak narration, SRT and VTT, the ducked mix and frame allocation.
- [x] Test composition and both approval gates in the package integration fixture. Verify all required package files.
- [x] Validate both review exports with FFprobe and inspect representative frames. The horizontal pilot has 3,600 frames at 60 fps, six scenes and 20 caption cues. The vertical pilot has 5,400 frames at 30 fps, sixteen scenes and 50 caption cues. Both quality reports passed.
- [x] Verify the Windows Microsoft Maria adapter in a separate local narration run and rerun the original MVP prepare command.
- [x] Record owner-confirmed approval of existing Phase 2 final renders and release packages; see [HUMAN_ACCEPTANCE_RECORD.md](HUMAN_ACCEPTANCE_RECORD.md). New or materially changed artifacts still require new approval.

## Neural narration and provider audit

- [x] Run Piper Cadu and Kokoro Dora locally in Brazilian Portuguese with the same audition script.
- [x] Keep complete sentences for neural narration and prefer an installed neural voice for new projects.
- [x] Replace eSpeak in both Phase 2 pilots with Piper Cadu. The new review videos remain 60 and 180 seconds, with 14 and 36 measured subtitle cues. Both quality reports passed.
- [x] Verify one local JSON inference through the Ollama adapter using the installed `llama3.1:8b` model.
- [x] Validate the running Ollama server and installed model in provider checks. Configure both Voyager pilots and verify their six- and sixteen-scene storyboards against the reviewed source IDs.
- [x] Run a loopback SearXNG instance in the isolated Windows workspace, verify live JSON search, and configure both Voyager pilots. Each report contains 10 web candidates and preserves all 16 reviewed facts.
- [x] Connect to the local ComfyUI API, verify the selected checkpoint, and test workflow submission, polling, image download and cancellation.
- [x] Generate six horizontal-pilot images and sixteen vertical-pilot images with Stable Diffusion 1.5 FP16 on the RTX 4060. Verify PNG dimensions, model provenance and cache reuse.
- [x] Install Faster Whisper 1.2.1 with PyAV 18, verify the local `base` model, and complete the Portuguese subtitle stage on a 60-second Piper narration.
- [x] Implement Pexels video discovery/download support with attribution, validation, caching and cancellation; add mocked video discovery and disabled-provider regression tests. Live validation remains a separate credential-dependent item.
- [ ] Validate live Pexels video search/download when `PEXELS_API_KEY` is available; it is absent from the current local environment.

## Google AI foundation

- [x] Audit project documentation, provider contracts, local configuration, SQLite usage tracking, and the existing test suite before integration.
- [x] Install the official `@google/genai` SDK and add a shared client, model registry, credential source, request controls, health check and usage metadata.
- [x] Verify model discovery, text/JSON response validation, invalid-key classification, retry/cancellation, concurrency limits and disabled-feature behavior with automated tests.
- [x] Run the full automated suite (21 passing), ESLint, TypeScript (`npm run lint`) and the provider health check. Existing selected providers remain available.
- [x] Validate the local Gemini API key against the live API and discover the account model inventory. Persistent `GOOGLE_AI_ENABLED=true` remains a local setup step; this check used a process-only override because `.env` is not writable in the current session.
- [x] Preserve the existing Ollama and TTS provider workflows while adding the shared Google AI infrastructure.

## Google Gemini LLM provider

- [x] Add task-based routing for topic analysis, research synthesis, script generation and validation, storyboard generation, image prompts, translation, metadata and thumbnail text.
- [x] Configure discovered API model IDs and model-specific capabilities; block models without confirmed free-tier eligibility when free-tier-only mode is enabled.
- [x] Add native structured output where supported, local schema validation, one controlled JSON repair, request cancellation and context/output limits. Preserve valid output fields named `title` when cleaning Gemini JSON Schemas.
- [x] Add content-addressed prompt/response caching, selective regeneration, configurable storyboard batching, and schema-preserving Gemini/Ollama fallback.
- [x] Preserve research source validation: generated claims are not approved evidence; source references and publication facts come from reviewed project data.
- [x] Pass automated tests (27/27) and `npm run lint` (ESLint and TypeScript); the existing Ollama workflow is covered and passes.
- [x] Validate live free-tier generation for Brazilian Portuguese and English scripts, six-scene storyboards, image prompts, YouTube metadata and Portuguese thumbnail text. Reviewable outputs: `.studio/gemini-validation/pt.json` and `.studio/gemini-validation/en.json`.
- [ ] Enable `GOOGLE_AI_ENABLED=true` in the local `.env` when ready to use Gemini in normal pipeline runs; live validation used a process-only override.
# Gemini TTS validation

- [x] Type-check and lint Google speech model registry, provider config and pipeline integration.
- [x] Unit-check language/model validation, natural block boundaries, stable cache IDs and selective generation counters.
- [x] Preserve existing Piper/Kokoro synthesis path and local preview workflow.
- [x] Preserve the existing Brazilian Portuguese and English 30-second samples for Kore, Aoede and Charon; owner-confirmed listening review. No new live requests were made in Phase 3.5.2.
- [ ] Run continuous 3-minute and 10-minute scripts across multiple blocks, checking quota pause/resume behavior.
- [ ] Validate Faster Whisper word timestamps and compare regenerated block hash with untouched block hashes.
- [x] Record owner-confirmed listening/review of existing Gemini TTS samples; see [HUMAN_ACCEPTANCE_RECORD.md](HUMAN_ACCEPTANCE_RECORD.md).
- [ ] Record the default Gemini TTS voice choice in local configuration; the current environment does not specify a choice.

# Google AI quota manager validation

- [x] Add exact-ID editable default quotas from the initial dashboard configuration and shared project-scoped SQLite persistence.
- [x] Verify RPM, TPM, RPD, Pacific midnight/DST reset, cross-instance atomic reservation, persistence and due-queue recovery with mocked tests.
- [x] Simulate HTTP 429 and verify Retry-After is persisted without bypassing provider limits.
- [x] Verify FreeTierOnly blocks unconfirmed status and non-allowlisted models before generation requests.
- [x] Persist `WaitingForQuota` stage state and allow unrelated ready stages to complete.
- [x] Add JSON and human CLI output for `google quota status`, `google models list`, `google usage report`, `google queue status` and `google queue resume`.
- [x] Preserve explicit text-model routing and stable project TTS model/voice configuration.
- [x] Record the owner's prior statement that the Google AI Studio project is Free Tier; this is user-confirmed, not an independent billing verification. See [HUMAN_ACCEPTANCE_RECORD.md](HUMAN_ACCEPTANCE_RECORD.md).
- [ ] Restore the actual Google project ID and approved model allowlist in local `.env`; required values are currently absent.

# Google local authorization and smoke checks

- [x] Support canonical `GOOGLE_AI_PROJECT_ID` / `GOOGLE_AI_APPROVED_MODELS` plus legacy aliases; keep confirmation false by default.
- [x] Add offline `google config validate` that never prints credentials and distinguishes user confirmation from independent billing verification.
- [x] Add persisted manual external-usage reconciliation to request/token quota calculations.
- [x] Add an explicitly invoked, authorization-gated smoke command for cached text and short TTS requests, with audio validation and usage reporting.
- [x] Record exact API model IDs from the official Gemini model pages; keep supplied limits editable and clearly described as estimates.
- [x] Keep Gemini 4 Hydrogen blocked by the current application free-tier policy unless that policy is reviewed; report the reason as a validation blocker.
- [ ] Run live text/TTS smoke checks only after the user verifies project billing, sets explicit confirmation and approves exact model IDs.

# ComfyUI production optimization and documentary attempt

- [x] Add configurable workflow templates, sampling, dimensions, timeout, cancellation, output retrieval and image caching; serialize GPU work per endpoint according to configured generation concurrency.
- [x] Add project visual bible, varied compositions and in-video disclosure for AI historical reconstructions.
- [x] Validate the local ComfyUI endpoint, installed `v1-5-pruned-emaonly-fp16.safetensors` checkpoint and seven-node workflow against live `/object_info` without generating images.
- [x] Validate local Faster Whisper `base` availability on CPU and FFmpeg 9.0.2.
- [x] Create the 10-minute, 1920×1080 at 30 FPS Brazilian WWII project with Gemini, Gemini TTS, ComfyUI, Faster Whisper, local-only assets and Pexels disabled.
- [x] Preserve all existing research and assess the 982 versus 976 sources by scope and labels. The available sources do not reconcile the six-record difference; mark the numerical conflict minor, exclude both exact values from narration, retain source references, and use only the supported approximate wording “perto de mil pessoas.”
- [x] Replace duration-based fact quotas with qualitative assessment. The existing project now evaluates as `SufficientWithWarnings`, with 7/7 declared coverage areas, 24 traceable narrative claims (including the sourced approximation), and the conflict warning recorded.
- [x] Resume the existing `brasil-segunda-guerra` project without recreating it. Research validation completes; the script stage waits for Google quota policy confirmation before sending any API request.
- [x] Verify the local `.env` keeps `GOOGLE_AI_FREE_TIER_ONLY=true` but has no confirmed free-tier status or approved model allowlist. No Google requests were sent; the script stage is persisted as `WaitingForQuota`.
- [x] Pass the complete automated suite, ESLint and TypeScript checks.
- [x] Reconcile duplicate Brazil-resume authorization requirements to the canonical Google configuration item below; do not transfer quota counters across projects.
- [x] Reconcile duplicate Brazil-resume authorization requirements to the canonical Google configuration item above.
- [ ] Generate and review narration, visuals, subtitles, preview and quality report; obtain separate human approvals for final rendering and package release.

## Phase 2.5.1 — Flexible production pipeline

- [x] Audit the existing production graph, provider configuration, checkpoint journal and Brazil/FEB production report; preserve existing projects and research artifacts.
- [x] Add flexible CLI inputs for scripts, narration audio, storyboards and hash-verified local visual-asset manifests.
- [x] Add independently selectable and combinable production outputs with dependency-driven stage plans and a quota-free dry run.
- [x] Add content-addressed user-input copies and a project artifact registry with provenance, hashes, versions, dependency IDs, staleness and validation state.
- [x] Implement targeted downstream invalidation and keep script/audio, visual assets, thumbnail and render dependencies independent where possible.
- [x] Keep metadata and thumbnail targets independent of full rendering; retain research provenance warnings for user-provided scripts.
- [x] Add resumable saved production requests through existing SQLite journals/checkpoints; preserve existing human render and package approval gates.
- [x] Add automated planner, multi-output, import-preservation, invalidation and interruption-recovery coverage.
- [x] Update CLI, architecture, requirements, roadmap and usage documentation. `npm run lint` and the complete automated suite pass.
- [ ] The existing Brazil/FEB documentary remains a separate incomplete production and is not marked complete by this milestone.

## Phase 2.5.2 — Audio-to-video production

- [x] Add FFprobe inspection for WAV, MP3, M4A, AAC, FLAC and OGG; keep the imported original and write a separate cached PCM processing artifact.
- [x] Add resumable audio-import, Faster Whisper transcription and script/audio alignment stages with auto/explicit language, segment/word timestamps, confidence, omissions, additions, substitutions and reorder warnings.
- [x] Use recorded speech as the sole source for transcript, subtitles and scene timing; add configurable semantic visual pacing and enrich an existing storyboard.
- [x] Skip TTS and research on audio-driven paths; preserve existing ComfyUI/visual bible, FFmpeg, Remotion, preview and approval gates. Export the original recording with package artifacts.
- [x] Add fixture coverage for segmentation, script alignment, audio conversion/source hash preservation and dry-run without TTS/Gemini consumption.
- [x] Update architecture, requirements, CLI and README. ESLint, TypeScript and all 66 automated tests pass.
- [ ] Validate with real Portuguese and English recordings through Faster Whisper, subtitle review and preview/final render. The milestone remains open until manual narration and render checks pass.

## Phase 2.5.3 — Script template and retention engine

- [x] Add a SQLite template registry with seeded editable presets, version snapshots, validation, duplication, soft deletion and JSON import/export.
- [x] Define custom sections with ordered constraints, optional/repeatable sections, word counts, duration weights and generation/transition instructions.
- [x] Add hook policy and type validation, progression-based placement, closing hooks, repeat-phrase rejection and later resolution of narrative questions.
- [x] Add opt-in CTA generation and the CrazyDev Opinion structure; require user-supplied creator information before personal anecdotes can be generated.
- [x] Connect version-pinned templates to existing script generation and research dependencies; keep script-only generation independent of narration, visual asset generation and rendering.
- [x] Export annotated `script.md`, narration-only `script.txt` and structured `script.json` containing the template snapshot; add CLI CRUD/import/export/validate operations.
- [x] Cover persistence, historical versions, all presets, three intermediate hooks, CTA-free narration, script-only planning and CLI round-trip with automated tests. ESLint, TypeScript and the complete test suite pass.
- [x] Document template configuration, CLI commands and version behavior. No graphical UI is included in this milestone.

## Phase 2.5.4 — Standalone content generators

- [x] Expose the existing script, narration, storyboard, visual-asset, thumbnail and metadata stages as separate selectable production outputs; support inline text as a content-addressed, resumable script input.
- [x] Remove the storyboard/image dependency from narration and create narration sections deterministically from script text; keep TTS provider, voice, language, model, preset, direction, quota and cost reporting on the existing provider path.
- [x] Upgrade thumbnail target to generate cached ComfyUI backgrounds, overlay readable deterministic Remotion text, support 1–4 variations, presets, 16:9/9:16 sizes and validated user reference images; include prompt, model/checkpoint, asset and rights metadata.
- [x] Add thumbnail text to metadata suggestions, reusable description blocks and disclosure recommendations; omit chapters unless a measured timeline is present.
- [x] Add standalone planning, metadata timestamp, thumbnail resolution, and no-storyboard voiceover coverage. Verify full lint/typecheck and automated suite before closure.
- [x] Document independent target commands, CLI overrides, configuration fields and constraints; no Atlas integration or external upload was added.

## Phase 2.5.5 — Batch production manager

- [x] Import TXT, CSV and JSON batch definitions with per-item topic/project, script/audio paths, output targets, template versions, provider overrides, visual settings, priority and approval stages.
- [x] Persist resolved immutable job configs and progress in SQLite, recover interrupted workers, preserve project pipeline checkpoints and support pause/resume/cancel/retry/approve operations.
- [x] Add sequential, priority and resource-aware scheduling, daily/API/budget limits, shared Google quota policy and cross-process SQLite leases for ComfyUI, FFmpeg and Remotion resources.
- [x] Isolate item failures, detect duplicate content/config jobs, pin script-template versions, enforce selected artifact review pauses and retain mandatory render/publication approval gates.
- [x] Add JSON/human CLI batch operations and aggregate reports for queue status, timing, API usage, media generation, costs and errors.
- [x] Cover TXT/CSV/JSON parsing, five mocked script jobs, three thumbnail jobs, quota wait/recovery, restart, retry isolation, resource concurrency and CLI dry-run. Verify lint/typecheck and complete automated tests.
- [x] Document batch defaults, item schema, commands, scheduling constraints and report fields. No live or paid provider request is required by validation.

## Phase 2.5.6 — Application services and UI readiness

- [x] Add `application.ts` contracts and services over existing production graph, persistence, quota, template, batch and artifact modules.
- [x] Route CLI production planning/execution, project create/list, template persistence, batch lifecycle and planning through the shared application layer.
- [x] Expose provider/model/voice/template/style/input/output metadata, required fields, defaults and validation rules without API secrets.
- [x] Add structured progress subscriptions, persisted pause/cancel/resume controls and CLI `pipeline pause` support.
- [x] Validate project configuration contracts, idea/script/audio/storyboard/thumbnail/multiple-output plans, template reuse, local script execution and API-key redaction.
- [x] Reuse existing mock batch, provider, audio, subtitle, rendering/approval and restart tests; report mock versus local provider use in documentation.
- [x] Run the complete automated suite, lint and TypeScript checks; all 91 tests pass, along with `npm run lint` (ESLint and TypeScript) and `git diff --check`.
- [x] Document service contracts and supported CLI production modes. No GUI was added.
- [x] Keep full live documentary rendering tracked as separate production validation; this milestone does not claim an MP4 was generated.

## Phase 2.6.1 — Narration continuity and audio quality

- [x] Identify and report the existing Brazil/FEB gap cause from cached Piper blocks and the assembled track.
- [x] Add provider-independent silence analysis, conservative leading/trailing processing, PCM conversion and separate hash-cached post-processing artifacts.
- [x] Add persistent Original, Natural, Dynamic, Documentary, Cinematic and Custom profiles, semantic pause rules and application-service/CLI access.
- [x] Assemble generated TTS using measured block lengths and existing boundary silence; remove storyboard-duration padding and keep imported audio on its protected path.
- [x] Extend audio QC to reject over-limit ordinary block boundaries and report measured narration processing data.
- [x] Add local regression fixtures for 4-second leading and 3-second trailing silence, quiet speech, silence-free clips, semantic pauses, invalid audio, imported audio conversion and artifact invalidation.
- [x] Repair `brasil-segunda-guerra` from existing Piper blocks, preserve the old preview and outputs, update subtitles/timeline/mix, create before/after boundary clips and a diagnostic report, render corrected preview only, and pause for human approval. Corrected track: 283.67 seconds; ordinary narration boundaries: at most 500 ms; 24 existing images reused; Google LLM/TTS requests for this repair: 0. Quality checks passed with 26 review warnings (25 Faster Whisper/script differences and one target-duration adjustment). Full final render remains gated on user approval.
- [ ] Run all automated tests, ESLint and TypeScript checks; record local/mocked provider use and verify zero Gemini TTS requests for the repair.

## Phase 2.6.2 — Batch audio-to-video production

- [x] Add audio-file and directory discovery for WAV, MP3, M4A, AAC, FLAC and OGG with FFprobe properties, duration and content hashing.
- [x] Match optional TXT/Markdown/structured JSON companion scripts; report ambiguous, invalid and duplicate inputs independently.
- [x] Plan and import multiple audio items through existing application services and BatchStore, preserving originals and existing project artifacts.
- [x] Snapshot per-item configuration, default to Faster Whisper/ComfyUI with original-audio processing, create collision-safe project IDs, and preserve resume progress.
- [x] Validate mixed audio formats, duplicate and corrupt isolation, companion matching, no-TTS plan, project recovery, CLI dry-run/import, persistent stage progress, full test suite, ESLint and TypeScript. All 104 automated tests pass; validation used local FFmpeg fixtures and mocked providers, with no live/paid provider requests.
## Phase 2.6.3 — Video Templates and Presentation Engine

- [x] Persist versioned video templates, presets, CRUD/import/export/validation services and CLI operations.
- [x] Connect independent composition, camera, transition and subtitle settings to Remotion; verify project and batch version pinning and selective downstream invalidation.
- [x] Render and inspect the CrazyDev preview for `audio-to-video-test`, preserving original audio, transcript, storyboard, 65 images and prior preview. Final render remains blocked by existing audio clipping QC and awaits human review.
- [x] Validate with 108 automated tests, ESLint, TypeScript, FFprobe and sampled frames.

## Phase 2.6.4 — Custom Visual Assets and Media Import

- [x] Inspect production graph and integrate imported visual media into the shared asset and timeline stages.
- [x] Add immutable-source image/video inspection, content hashing, duplicate detection, natural sorting, JSON/CSV manifests and visual timeline exports.
- [x] Add strict imported-only and explicitly authorized hybrid generation policy behavior.
- [x] Add local image/video caching, focal-aware image fitting and per-asset presentation overrides compatible with video templates.
- [x] Expose typed visual asset preflight/import/replace/metadata-analysis/export services and CLI operations.
- [x] Add production flags for MP3/script plus local visual directories and manifests.
- [x] Add batch project-directory pairing, optional companion scripts/manifests and multiple-audio ambiguity isolation.
- [x] Test natural ordering, duplicates, local-only plans, visual import/mapping, local asset-stage execution and batch directory preflight with local fixtures.
- [x] Run final complete regression suite and lint/TypeScript after documentation and CLI integration; 114 tests pass and `npm run lint` passes.
- [x] Validate JSON/CSV manifests and user-media production: manifest fixtures cover natural ordering/metadata and the existing final render `out/imported-assets-validation/phase2/youtube/final-f1a9cabce41c15aa.mp4` passes FFprobe (H.264/AAC, 1920×1080, 769.813 s); report records 65 supplied visuals, 0 generated images, and 0 LLM/TTS requests.

## Phase 2.6.5 — Visual Prompt Management and Custom Image Generation

- [x] Add project-scoped prompt collections with per-scene/slot identity, ordering, source, prompt version history, approval and lock states, generation settings, timing and selected asset references.
- [x] Import and preview TXT, Markdown, CSV and JSON prompt collections; reject ambiguous numbered text instead of guessing; export editable or clean provider-ready formats.
- [x] Add Automatic, ReviewBeforeGeneration, Manual and Hybrid policies, global prompt composition, storyboard integration and approval gating before visual generation.
- [x] Expose prompt operations through shared application services and CLI; add independent prompt output and include prompt files/policy in immutable batch jobs.
- [x] Validate versioning, review state, hybrid merge, zero-provider Manual plans, prompt-only persistence and batch prompt snapshot tests with local fixtures.
- [x] Reconcile the prior bounded ComfyUI sample: seven existing candidate PNGs under `.studio/audio-to-video-test/phase2/visual-candidates/` were revalidated locally (7/7 image QC); each has model/workflow/seed provenance. Existing visual review is owner-confirmed; no new generation was performed.

## Phase 2.6.6 — Subtitle Quality, Encoding and Readability

- [x] Fix Faster Whisper Python/Node JSON transport to explicitly use UTF-8 on Windows and add configurable local decoding profiles.
- [x] Audit existing transcripts/SRT/VTT for replacement characters, control/invisible Unicode, timing, long cues and local font availability; never silently invent repairs for lost characters.
- [x] Add word-timestamp-driven sentence segmentation, Unicode NFC normalization, readability/timing QC and SRT/VTT validation.
- [x] Add versioned persistent subtitle presets and project pinning; expose analysis, repair, profile and preset operations through services and CLI.
- [x] Add mocked/local fixture tests for damaged encodings, valid Portuguese accents, timing, line lengths, preset versioning, installed fonts and project selection.
- [x] Retranscribe `audio-to-video-test` from its preserved local audio (12:49.8; 2,019 word timestamps), write versioned SRT/VTT/report revision, validate output and visually inspect a 5-second/150-frame Remotion clip; old transcript/SRT/VTT remain untouched.

## Phase 2.6.7 — Image Generation Quality and Art Direction

- [x] Audit active ComfyUI version/runtime, enabled custom nodes, model files, workflow compatibility and CPU/RAM/disk/GPU/VRAM; do not download models.
- [x] Add versioned model/workflow/style/Visual Bible/quality records, model-aware prompt formatting, scene-grounded direction, deterministic seeds and bounded local candidate generation.
- [x] Add image validity, blank-frame, contrast/detail and perceptual-duplicate checks, local non-destructive Lanczos derivatives and measured capacity reporting.
- [x] Preserve manual prompt text by default, keep candidate files separate from project originals and require human review for semantic adherence when local vision is unavailable.
- [x] Generate seven local candidates for six scenes in `audio-to-video-test`, an HTML side-by-side report and a benchmark report (SD 1.5, built-in workflow, 768×432, 24 steps; mean 4.65 s/image). No original assets were replaced.
- [x] Validate with local ComfyUI plus mocked/local fixtures; `npm run lint`, TypeScript and all 145 automated tests pass. Several candidates fail visual relevance review and remain pending; no compatible local vision model is installed.

## Phase 3.1 — UI Foundation and Application Shell

- [x] Implement React/Vite navigation and shell using the shared application services and typed contracts.
- [x] Implement dashboard, project list/detail, queue and provider status screens with progress and cancel/pause controls.
- [x] Keep credentials server-side and the local-first API boundary; preserve CLI workflows and provider safeguards.
- [x] Validate lint/TypeScript, responsive styles, security behavior, service integration and automated regressions: 146 tests, Vite production build, API security test, and live local health/provider/project endpoints.
# Phase 3.2 UI implementation status

- [x] Dashboard consumes project summary/counts, recent activity, queue and provider metadata through application services.
- [x] Project list supports filter/search/sort, list/grid, archive/restore, rename, duplicate configuration and explicitly confirmed metadata deletion; files remain preserved.
- [x] Production wizard discovers modes, outputs, script/video templates and providers from runtime capabilities; it supports local text/file input, output selection, policies, persisted drafts, dependency preflight and existing persistent queue submission.
- [x] Local file navigation and media inspection remain inside the workspace and configured `DVS_UI_ALLOWED_ROOTS`; mutation routes require a trusted local origin.
- [x] Queue supports batch audio-directory preflight/import and persistent run/pause/resume operations through existing application services.
- [x] Automated API regression checks cover host/origin rejection, secret redaction, drafts, project lifecycle, natural file sorting and authorized-root enforcement.
- [x] Wizard displays FFprobe audio metadata and local playback, script estimates, natural-order image directory listing and bounded prompt text previews.
- [ ] Add per-item batch editing/selection and manifest upload/import controls in the graphical batch flow.
- [ ] Expose audio/subtitle presets and full presentation settings conditionally by production mode/template.
- [ ] Add in-wizard pixel validation, image gallery/reordering, duplicate reporting and visual manifest preview.
- [ ] Complete technical UI scenarios A–E with local sample media, capture actual artifact paths, and verify ImportedAssetsOnly avoids ComfyUI/TTS initialization; dashboard and studio route rendering are verified, but production scenarios remain open.
- [x] Record owner-confirmed manual review of the existing project-media UI, preview and final-render approval flow; see [HUMAN_ACCEPTANCE_RECORD.md](HUMAN_ACCEPTANCE_RECORD.md). Current implementation and browser rendering remain separate technical checks.

## Phase 3.3 workspace increment

- [x] Read-only monitor API over persisted journals and batch jobs.
- [x] Project workspace tabs for overview, pipeline, artifacts, review, configuration, logs and reports.
- [x] Safe local artifact streaming with byte ranges and project-root containment.
- [x] Queue search/status filters, batch retry-failed and existing pause/resume/approval controls.
- [x] Add isolated API tests; no external provider calls.
- [x] Record owner-confirmed manual review for existing Phase 3.3 UI scenarios; see [HUMAN_ACCEPTANCE_RECORD.md](HUMAN_ACCEPTANCE_RECORD.md).
- [ ] Implement and validate missing approval history, configuration impact review, stage-level regeneration, durable notifications and priority editing. Keep Phase 3.3 open until technical acceptance passes.
- See [PHASE_3_3_STATUS.md](PHASE_3_3_STATUS.md) for current behavior and boundaries.

## Phase 3.4 — Script Studio & Audio Studio

- [x] Add persisted script/audio library services, script checkpoints and restore, creator profiles, file import, export and audio metadata.
- [x] Add Script Studio and Audio Studio routes using existing application services and provider/pipeline implementations.
- [x] Add local audio playback, measured cached waveform, FFmpeg diagnostics, Faster Whisper/alignment operations and non-destructive processing derivatives.
- [x] Add focused local-fixture tests for script lifecycle, statistics, source preservation, audio validation and waveform caching.
- [x] Record owner-confirmed desktop/manual acceptance of existing Phase 3.4 functionality; see [HUMAN_ACCEPTANCE_RECORD.md](HUMAN_ACCEPTANCE_RECORD.md).
- [ ] Implement the remaining section/template/hook editing, voice-profile UI, teleprompter and batch studio operations; run accessibility and technical UI checks before closing Phase 3.4.
- See [PHASE_3_4_STATUS.md](PHASE_3_4_STATUS.md) for implementation boundaries and validation evidence.

## Phase 3.5 — Visual Studio & Visual Prompt Studio

- [x] Add a SQLite-backed standalone visual asset library that preserves source files, tracks provenance and supports references, archive and human review.
- [x] Add local ComfyUI standalone generation using validated installed models/workflows, existing shared GPU lease, cache and quality validation.
- [x] Expose project Visual Bible/style, quality, model/workflow, local hardware, capacity estimates and existing project prompt operations in the Visual Studio.
- [x] Add local persistence tests for visual asset and prompt library behavior.
- [x] Wire prompt-file selection → preview → explicit Manual-policy import; test local API preview/import and source persistence.
- [x] Add a read-only standalone prompt version-history UI backed by persisted snapshots and the version-history API.
- [ ] Add candidate history/side-by-side comparison, bulk operations and persistent standalone visual generation jobs.
- [ ] Complete batch/directory visual production, measured benchmark runs and technical ComfyUI/browser/accessibility scenarios A–J; owner-confirmed review of existing outputs is recorded separately.
- [x] Keep Phase 3.5 marked partial until all acceptance checks pass; see [PHASE_3_5_STATUS.md](PHASE_3_5_STATUS.md).

## Phase 3.5.1 — UI Consolidation and Technical Debt

- [x] Audit milestones 3.1–3.5 against source, tests, status documents and current lint/test evidence; create [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).
- [x] Create prioritized technical debt register with service reuse and validation expectations in [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md).
- [ ] Close actionable P1 UI implementation and browser technical issues; use [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md) for exact remaining work.
- [x] Reconcile the initial 31 unchecked historical rows against current source/tests/artifacts in [PHASE_3_5_2_TASK_MATRIX.md](PHASE_3_5_2_TASK_MATRIX.md); continue updating dispositions as work proceeds.

## Phase 3.5.2 — Technical debt resolution and acceptance closure

- [ ] Reconcile historic tasks and separate owner-confirmed manual acceptance from technical proof; close remaining actionable P1 debt and validate browser workflows beyond the now-fixed startup/routes.
- [x] Add mocked Pexels acquisition, cache and license regression coverage without external requests.
- [x] Add batch import selection and per-item edits with a regression test; manifest import and remaining wizard controls remain open.
- [ ] Verify missing production exports and complete the local UI scenarios before marking this milestone complete.

## Phase 3.6 — Subtitle & Timeline Studio

- [x] Add validated project-local scene, timing, camera, transition, asset and subtitle edit contracts.
- [x] Persist edits and apply them to the canonical Remotion manifest through the existing timeline stage.
- [x] Add a Timeline & Legendas screen for scene timing/presentation and subtitle text/timing edits.
- [x] Add focused timeline validation tests; full local suite passes 158 tests.
- [ ] Add playback/waveform, audio/music tracks, undo/redo, edit-version restore, selected-region rendering, batch editing and accessibility checks.
- [ ] Validate edit-to-preview using a real local project; browser startup and route rendering are fixed, but no edit/preview workflow has been exercised.

## Phase 3.7 — Thumbnail & YouTube Studio

- [x] Add a project-aware screen that explicitly invokes the existing thumbnail, title and metadata output stages.
- [x] Show generated thumbnail previews/artifact contents with download links; leave publishing manual.
- [ ] Add channel profiles, creator references, strategy/reference libraries, editable thumbnail compositions/layers/typography, variant comparisons and publication tracking.
- [ ] Add metadata editing/versioning/approval, accessibility checks and manual UI scenarios; generation itself was not exercised in this increment.

## Phase 3.8 — Centralized Template, Provider & Configuration Management

**C381-23 update (2026-12-11):** Dated Google Standard public list-price references now exist for exact catalogued models and token usage, separately from actual provider receipts and project Cloud Billing totals. Invoice-level verification and app-level allocation remain open; see [PHASE_3_8_1_TASK_MATRIX.md](PHASE_3_8_1_TASK_MATRIX.md) and [PHASE_3_8_1_STATUS.md](PHASE_3_8_1_STATUS.md).

- [x] Audit the current configuration/provider/template architecture and reuse the existing registries; audit evidence and scope limits are in [PHASE_3_8_STATUS.md](PHASE_3_8_STATUS.md).
- [x] Add a validated, versioned SQLite Production Profile registry with non-destructive seed presets, edit history, duplicate/archive/import/export and focused persistence tests.
- [x] Add project wizard profile selection and pin an immutable profile version/snapshot into project configuration at preflight/start.
- [x] Add the `/configuration` shell with Production Profiles, existing provider/model visibility, Google quota usage and links to supported studio registries; validate the profile editor and wizard profile flow in a local browser.
- [x] Add validated registry editing for script/video/subtitle/style/quality plus reusable global Visual Bible templates through existing versioned services; retain JSON as advanced mode and verify trusted local API integration.
- [x] Verify trusted-origin enforcement and secret redaction on profile management API routes; 3 focused profile/API tests pass.
- [ ] Complete graphical management for remaining workflow/model/quality, voice, channel, thumbnail and description registries with structured validation, version comparison and dependency references. **Open; P1; blocks Beta.** All registry types in the shared Configuration Registry Manager now support trusted-origin duplication into a new v1 record, including subtitle/quality/audio-processing/YouTube description/thumbnail records; focused API/store regressions verify copy fields, independent versions and Origin protection. Channel Profiles have create/edit/history/archive/restore/duplicate UI and API acceptance. Creator Profile references are pinned to Script Templates/projects with per-generation consent and provenance; mocked payload and isolated Production Wizard link/consent browser acceptance pass. Gemini task routing is configurable globally and can be pinned per immutable Production Profile; provider-specific local model defaults and wider registry dependency views remain open. See `PHASE_3_8_1_TASK_MATRIX.md`.
- [ ] Connect batch-level and per-item Production Profile selection to the graphical batch flows and audio-directory preflight; display the pinned profile version and resolved overrides. **Open; P1; blocks configuration acceptance.** API/CLI schemas and shared resolver now accept immutable profile ID/version snapshots; see `PRODUCTION_PROFILES.md`.
- [ ] Add deterministic inheritance inspection, override reset, complete effective configuration previews, profile comparison and profile integration with all batch inputs/overrides. **Open; P1; blocks Beta.** Existing-project impact preview and confirmed application now exist; project editor now exposes provider/model routing, templates, subtitle/audio presets, exact voice/audio references and visual/language/timing overrides, with provenance and reset behavior covered by a service regression. Batch profile versions are pinned in the shared resolver. Expanded editor browser acceptance, full cross-field comparison and workspace project/job impact listing are validated; batch preflight display and broader batch-profile integration remain open.
- [x] Complete secure write-only credential management backed by an OS-protected secret store. **Implemented and validated.** The opt-in Windows test passed 4/4 as `DESKTOP-79HRQP7\Jones`: it writes a random-target synthetic value, verifies read through a second vault instance, then deletes it in `finally`. API/UI redaction and unavailable-vault coverage remain green; no real credential was read or printed.
- [x] Surface existing ComfyUI model/workflow inventory and hardware inspection on demand in Configuration Center without generation, downloads, or API quota use.
- [x] Add on-demand storage inventory for `.studio` and `out`, excluding symlinks, plus explicitly confirmed cleanup restricted to hash-named waveform and Faster Whisper cache JSON; isolated tests verify stale-preview rejection, root containment and preservation of project/import/output files.
- [ ] Add model discovery/config editing, provider connection tests, workflow/quality preset management, resource scheduling settings, expanded diagnostics and configuration impact analysis. **Open; P1/P2; relevant P1 gates block Beta.** Local model/workflow/hardware inventory, TTS/FFmpeg/Remotion concurrency caps with persistent scheduler slots and observed active-lease counts, bounded local runtime diagnostics, loopback-only Ollama/ComfyUI provider diagnostics, safe scoped cache cleanup, redacted diagnostic export, SQLite backup/isolated restore and a self-contained Production Profile bundle for six dependency registries exist. A separate remote connectivity action now requires explicit unchecked-by-default consent and exports only a redacted summary; no remote check was invoked during local acceptance. Broader registry/provider management and acceptance scenarios remain. Unblock by integrating current services and implementing missing operations with isolated fixtures.
- [x] Complete Phase 3.8.1 automated tests and scenarios A–M; run the full suite, lint/TypeScript, UI build, browser workflows and restart/recovery checks. **Completed; P1.** Full suite: 250 total, 249 passed, 0 failed, one opt-in Windows Credential Manager test skipped (that integration separately passed 4/4 as Jones). Lint, TypeScript, isolated production UI build and focused billing/ComfyUI offline/workflow tests (14/14) passed. Local scenario evidence A–G and I–M is recorded in [PHASE_3_8_1_TASK_MATRIX.md](PHASE_3_8_1_TASK_MATRIX.md). Scenario H live ComfyUI startup remains deferred after the existing local runtime stalled before port 8188; no model was downloaded. Corrected Scenario C previews were owner-approved, both final videos passed quality validation, and production reports record Completed. Real invoice reconciliation/app allocation is deferred under FREE_ONLY. No paid API, publication, TTS or current ComfyUI generation occurred.

**Phase 3.8.1 validation addendum (2026-12-11):** After adding defense-in-depth consent enforcement and mocked coverage for C381-29, `npm test` completed with 250 total, 249 passed, 0 failed and 1 opt-in Windows Credential Manager test skipped. The skipped integration then passed separately: 4/4 Credential Manager tests as the Jones Windows user. `npm run lint` passed; an isolated production UI build passed with 2,308 modules and a 611.24 kB JS bundle (Vite chunk-size advisory). The earlier metrics in the open checklist item above are superseded by this addendum. C381-29 is Implemented after scoped live Google health acceptance; C381-17 is complete. Phase 3.8.1 remains unaccepted and Phase 3.9 deferred.

**C381-33/C381-34 validation update (2026-12-11):** Re-ran the entire suite with `DVS_TEST_WINDOWS_CREDENTIAL_MANAGER=1` as `DESKTOP-79HRQP7\Jones`: 250 passed, 0 failed, 0 skipped. The real OS-vault integration uses a synthetic dummy and cleanup; all provider and production API tests use mocks/local fixtures. No Google quota was consumed. C381-34 Scenario F is complete; the overall scenario matrix remains Partial pending Ollama/ComfyUI availability and human approval of both preview jobs.

**C381-19/C381-34 Ollama follow-up (2026-12-11):** This supersedes the earlier note that Ollama model selection remained unaccepted. In a temporary workspace with an empty project list, Configuration Center saved the discovered local `llama3.1:8b` model and loopback endpoint. Immediately afterward, the application's `createConfiguredLlm` provider returned valid structured output from that model (38 input / 18 output tokens). C381-19 is Implemented; Scenario E now has successful model discovery/inference. A separate queue attempt stopped at factual research validation before any model call. Scenario H still needs an installed ComfyUI checkpoint; Scenario C still awaits human approval for both previews. No Google request or quota was used. Latest lint and isolated UI build after the dev-proxy target option passed; the full 250-test suite passed earlier in the Jones session.

**Post-proxy regression rerun (2026-12-11):** After adding `VITE_UI_API_TARGET` for isolated UI acceptance, `npm test` passed 249 of 250 tests; the single skipped item is the opt-in Windows Credential Manager integration, which previously passed in the Jones session. Lint and the isolated production UI build also passed after this change.

## Phase 3.9 — Full Application Integration, Stabilization & Release Readiness

- [x] Start Phase 3.9 after accepted Phase 3.8.1. The global matrix and baseline audit are now in progress; Beta readiness is not established. No version bump, release tag or publication was made.
- [ ] Audit and reconcile each primary production mode, studio integration, queue/batch/resource recovery, rendering, approvals, packages, backup/restore, security, accessibility, localization, startup/shutdown, performance, and existing production data. **In progress; not validated as a complete matrix.** The unresolved P0/P1 work and evidence needs are listed in [PHASE_3_9_TASK_MATRIX.md](PHASE_3_9_TASK_MATRIX.md); open P0/P1 blocks Beta.
- [ ] Reconcile all historical open tasks, execute the remaining regression/build/browser and artifact-backed scenarios, verify the new [USER_GUIDE.md](USER_GUIDE.md) and [TROUBLESHOOTING.md](TROUBLESHOOTING.md) against a fresh setup, and write the final acceptance checklist/report. **In progress; not accepted.** Do not mark v0.9.0 Beta ready until mandatory evidence exists.


## Phase 3.10.1 — Advanced Local Image Generation

- [x] Install and validate Z-Image Turbo and FLUX.2 Klein API workflows with paired local benchmark outputs.
- [x] Generate five selective repair candidates and preserve originals.
- [x] Install Real-ESRGAN x4plus and validate one local 4× ComfyUI run.
- [ ] Owner review of paired benchmark and before/after galleries.
- [ ] Verify official editor workflow import interactively.
- [ ] Integrate Real-ESRGAN through application service/CLI/Visual Studio and evaluate upscale quality/VRAM.
- [ ] Implement and validate compatible image refinement and finalized model-specific quality presets.

Details: [PHASE_3_10_1_TASK_MATRIX.md](PHASE_3_10_1_TASK_MATRIX.md). Do not mark this milestone complete before its pending gates pass.
# Local media validation and acceptance

- [x] Implement clean output with explicit audience text and independent subtitles.
- [x] Render local mixed continuous, segmented, image-driven and presenter validation videos.
- [ ] Complete outstanding coverage and owner acceptance listed in [3.10.3](PHASE_3_10_3_TASK_MATRIX.md) and the [Presenter Studio matrix](PRESENTER_STUDIO_TASK_MATRIX.md).
- [ ] Restore private research catalogs in the test environment to rerun the full regression suite.
