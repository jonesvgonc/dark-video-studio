# Roadmap

## Phase 3.10.5 — Voice Studio & Local Voice Cloning

**In progress; not accepted.** The current checkpoint adds an isolated Chatterbox runtime, official Multilingual V3 worker integration, consent-aware local reference import, versioned profile editing/comparison, and Voice Studio previews. Automated multilingual generation, short/long narration, transcription, CLI, GPU coordination and full regression validation passed. See [status](PHASE_3_10_5_STATUS.md) and [task matrix](PHASE_3_10_5_TASK_MATRIX.md). The official project is archived, and the published PyPI wheel lacked V3; the runtime therefore pins an official GitHub commit. Owner listening/voice-similarity acceptance and final UI review remain pending. Preserve Piper, Kokoro and Gemini.

## Phase 3.10.2 — Internationalization

Four interface locales and persistent selection are implemented. Acceptance remains open for full dynamic-message coverage, native linguistic review and safe deployment. See [the status](PHASE_3_10_2_STATUS.md) and [task matrix](PHASE_3_10_2_TASK_MATRIX.md).

## Cross-cutting: render progress telemetry

Implementation and two local render checks are documented in [RENDER_PROGRESS_TELEMETRY.md](RENDER_PROGRESS_TELEMETRY.md). Full regression acceptance remains open until the local research fixtures are available and the suite passes.

## Phase 3.10 — Free LLM Providers and Intelligent Routing

**In progress; not accepted.** The initial implementation adds official Groq/OpenRouter discovery and generation adapters, exact zero-price filtering for OpenRouter, strict FREE_ONLY gates, protected credentials, local quota reservations, task-route configuration and mocked tests. Gemini and Ollama remain. No live credentials, quality benchmark, visual prompt comparison, or new documentary were used or produced. Regression, lint/typecheck, isolated Vite build, and a subset of Configuration Center browser checks pass; the Remotion bundle remains blocked by access to its existing cache. Remaining gaps and gates are listed in [PHASE_3_10_STATUS.md](PHASE_3_10_STATUS.md) and [PHASE_3_10_TASK_MATRIX.md](PHASE_3_10_TASK_MATRIX.md). Complete the durable capability registry, unified quota integration, bounded JSON repair, broader Studio/Batch browser checks, and clean Remotion build, then wait for locally configured authorized free credentials before live acceptance. Do not start Phase 4.

## MVP

Produce a 60-second documentary with reviewed references, local media, real narration and a Remotion timeline. Support YouTube and Shorts, repeatable builds, cost reporting and a human-controlled release.

## Phase 2 milestones

1. Add topic project configuration, the stage registry, SQLite run history and the management CLI. Verify resume after failures, cancellation and selective invalidation.
2. Add reviewed offline research, search candidates, script generation, storyboard generation and provider discovery. Verify references, conflicts, three languages and provider substitution with mocked services.
3. Add segment-level speech, visual acquisition, measured timing, SRT and VTT, and FFmpeg mixing. Verify reuse after a single scene changes.
4. Extend Remotion, previews, quality checks, thumbnail variants, metadata and the approval-bound package. Verify both layouts and the render and export gates.
5. Run the 60-second and three-minute acceptance cases. Inspect the previews and record the results before requesting final render approval.

6. [x] **Phase 2.5.1 — Flexible production pipeline:** support user topic/script/audio/storyboard/assets, independent multiple outputs, a quota-free dependency planner, artifact provenance and selective invalidation. Reuse the current stage graph and recover requests from journal checkpoints. Keep final render and package approvals. Verified by ESLint/TypeScript and 63 passing automated tests. The separate Brazil/FEB documentary is not complete.
7. [ ] **Phase 2.5.2 — Audio-to-video production:** preserve source audio, transcribe once with Faster Whisper, align optional script, segment semantic scenes using actual audio times, and reuse visual acquisition, FFmpeg and Remotion without TTS or required research. Short local fixtures pass; manual Portuguese and English narration, preview and final render validation remain.
8. [x] **Phase 2.5.3 — Script template and retention engine:** add a versioned SQLite template registry, editable presets and CLI management; validate configurable sections, retention hooks, resolved narrative questions, opt-in CTAs and source-aware research policy; pin exact template snapshots in script outputs. Script-only generation uses the existing dependency graph without starting audio or video work. CLI, output, persistence and generation checks are automated; full lint/typecheck and test suite pass.
9. [x] **Phase 2.5.4 — Standalone content generators:** run script, narration, storyboard, visual assets, ComfyUI-backed thumbnail and metadata independently through the flexible stage graph. Inline narration skips storyboard/image generation; deterministic thumbnail typography is composited in Remotion; metadata chapters require measured timeline timestamps. Project caches, artifact reuse, Google quota controls and provider accounting remain shared. Validated by ESLint/TypeScript and the automated suite.
10. [x] **Phase 2.5.5 — Batch production manager:** persist immutable job snapshots, import TXT/CSV/JSON lists, schedule resource-aware jobs with shared quota/resource controls, recover after interruption, gate artifact reviews, isolate failures and aggregate production reports. Validated with mocked five-script, three-thumbnail and multi-project video batches, imported narration planning, selective retries, quota recovery, restart recovery, cross-scheduler ComfyUI locking, CLI dry-run, ESLint/TypeScript and all 85 automated tests. No live API quotas consumed.
11. [x] **Phase 2.5.6 — Application services and UI readiness:** expose typed project, production, content, template, audio, batch, provider, quota, render, artifact and approval services over the existing pipeline. Add runtime configuration metadata, structured progress events and persistent pause/cancel/resume controls. CLI planning/execution and project/template/batch operations reuse the service layer. Validated with local script execution, mocked providers, planning coverage for idea/script/audio/storyboard/thumbnail/multi-output, service contracts, credential redaction, pause recovery, ESLint/TypeScript and all 91 automated tests. This milestone does not claim a live provider request or a newly rendered documentary.
12. [x] **Phase 2.6.1 — Narration continuity and audio quality:** provider-independent boundary analysis, conservative trimming, semantic pause assembly, project audio presets, QC and selective downstream regeneration are implemented and validated. The existing Brazil/FEB narration was repaired from Piper with its original research, script, storyboard and 24 visuals preserved; before/after clips and diagnostics are saved, the corrected preview passes QC with review warnings, and production is paused at `AwaitingApproval` before final rendering.
13. [x] **Phase 2.6.2 — Batch audio-to-video production:** add FFprobe-backed audio file/directory ingestion, companion scripts, independent resumable project jobs and persistent progress on the existing batch queue. Validated mixed WAV/MP3/M4A/FLAC/OGG fixtures, corrupt and duplicate isolation, script matching/ambiguity, original preservation, CLI dry-run/import, TTS-free planning, persistent progress, 104 automated tests, ESLint and TypeScript. Validation used local FFmpeg fixtures and mocked application stages; no live API/provider production was run.

14. [x] **Phase 2.6.3 — Video templates and presentation engine:** add persistent immutable-version presentation presets, per-project/batch selection, independently configurable Remotion layers and selective render invalidation. Validated by 108 automated tests, ESLint, TypeScript and a real 12:49.8 CrazyDev preview for the existing `audio-to-video-test` project. Reused its source audio, transcript, storyboard and all 65 images; made no Gemini, TTS or ComfyUI calls. The prior preview is preserved. FFprobe and sampled frames confirm the new 960×540 H.264/AAC output. QC detected existing narration clipping (peak 0 dBFS) and 65 user-script research warnings; final render remains blocked pending audio repair and human review.
15. [x] **Phase 2.6.5 — Visual prompt management and custom image generation:** persist editable/versioned prompt collections; import/export TXT, Markdown, CSV and JSON; expose review/lock/order operations; integrate Automatic, ReviewBeforeGeneration, Manual and Hybrid into the existing stage graph and batch snapshots. Manual prompt-only jobs are provider-free and Review mode pauses before acquisition. Local prompt fixtures, CLI/service integration and batch resolution are tested. No live ComfyUI request was made; a real image review/generation remains an explicit validation item.
16. [x] **Phase 2.6.6 — Subtitle quality, encoding and readability:** fixed Windows Faster Whisper UTF-8 transport, added word-timed readability QC and versioned presets, and repaired `audio-to-video-test` from its preserved 12:49.8 local recording. The new revision has 2,019 valid word timestamps, 204 captions, zero encoding/Unicode or timing issues, no overlong lines, and 10 high-reading-speed cue warnings. A five-second 960×540/30 fps Remotion caption clip was rendered and visually inspected. Prior transcript/SRT/VTT and full video remain unchanged; no Gemini, TTS, ComfyUI or full render was used. Automated suite and lint/typecheck pass (138 tests).
17. [x] **Phase 2.6.7 — Image generation quality and art direction:** audit local ComfyUI, model/workflow/hardware and existing game-development visuals; add model-aware prompts, versioned style/Bible/workflow/quality records, local image checks, deterministic isolated candidates and measured benchmarks. The existing project's originals remain untouched. Seven 768×432 candidates were generated locally at a measured mean of 4.65 seconds each. Visual inspection found weak narrative adherence in several candidates; all remain pending human review. No compatible local vision model is installed, and no candidate was approved or substituted. `npm run lint` and all 145 automated tests pass. No model downloads, Gemini, TTS or paid API requests were used.

## Phase 3.1 — UI foundation and application shell

**Completed and validated:** React/Vite shell with responsive dashboard, project list/detail, queue and provider status pages. The local Node API uses the shared application services, returns configuration metadata without secrets, and streams typed progress through SSE. Project create and pause/resume/cancel actions use existing services; host/origin checks guard the local API. `npm run lint`, TypeScript, all 146 automated tests, the UI production build, and live local health/provider/project endpoint checks passed. Full production workflows continue through the existing CLI and pipeline; this phase does not add a complete production editor or publishing UI.

## Phase 3.2 — Dashboard, project management and production creation

**Implemented; automated local validation passes.** The UI now reads project counts, storage, recent activity and project summaries from application services; project catalog supports search/filter/sort/list-or-grid and archive/restore/rename/duplicate/metadata-only delete. A multi-step production wizard discovers available modes, output targets, script/video templates and providers from the backend, stores resumable local drafts, performs quota-free preflight and submits work to the persistent existing batch runner. The local file browser is restricted to workspace plus explicitly configured roots, canonicalizes symlinks, filters supported inputs and sorts filenames naturally. Queue UI supports persistent batch import from per-project audio directories plus run/pause/resume.

The wizard includes FFprobe-backed audio properties, an authorized-root HTML5 audio preview, script word/character/duration estimates, image directory count/natural-order preview and a bounded text prompt preview. Batch import is currently folder-based with shared preview-video defaults and existing project-directory discovery.

This milestone does not claim a real documentary render or live external provider request. Full desktop interaction, a real imported-media batch, screenshot review, image pixel/duplicate validation in the wizard, editing per-item batch settings, subtitle/audio-preset selection, generated prompt parsing review, and manual approval/final-render scenarios remain manual or deferred validation. Do not mark those acceptance scenarios complete until exercised with actual media.

## Google Gemini LLM extension

Add Gemini beside Ollama without replacing existing scripts or research controls. Route editorial tasks across account-discovered model IDs, cache structured results locally, batch scene generation, validate factual linkage and make fallbacks explicit. Paid model requests remain disabled until the operator opts in.

An administrative interface and YouTube upload integration are outside Phase 2.

## Google AI quota manager

- [x] Add per-project/per-model RPM, TPM, RPD controls and user-editable quota examples for the dashboard IDs.
- [x] Persist atomic reservations, request outcomes, estimates, actual usage and resumable request metadata in shared SQLite.
- [x] Pause quota-exhausted pipeline stages, continue independent work, and resume due work without bypassing provider limits.
- [x] Enforce explicit FreeTierOnly confirmation/model allowlist and stable single-model TTS narration.
- [ ] Verify live AI Studio project tier and configure the local project ID / approved model allowlist before normal Gemini requests.

## ComfyUI production optimization

- [x] Add editable ComfyUI API workflow template, endpoint, sampling, dimensions, timeout and generation concurrency settings.
- [x] Validate selected checkpoint, installed workflow node classes and node input compatibility before local asset acquisition.
- [x] Add negative prompt rules, project visual bible, varied shot prompts, per-scene ComfyUI progress events, cache-based regeneration and queued cancellation.
- [x] Label AI historical reconstructions in-scene and recommend corresponding metadata disclosure.
- [x] Validate the configured local ComfyUI service, Stable Diffusion 1.5 checkpoint and all seven installed workflow nodes/inputs on this machine.
- [x] Replace the duration-derived evidence quota with qualitative research assessment and configurable review policies; classify conflicts and record resolution decisions.
- [x] Reevaluate the existing Brazil/FEB research. Retain source values and references, exclude the exact 982/976 claims from narration, and use a sourced approximate description without averaging.
- [ ] Complete the 10-minute Brazil/FEB documentary through narration, transcription, preview and quality validation.
- [ ] Obtain human approval for final render; then run the separate publication gate and validate the local package without uploading to YouTube.

The local project remains `brasil-segunda-guerra`; it was updated in place and was not recreated. The research assessment now passes in balanced mode with warnings, includes the supported approximation and preserves the two exact source values outside the narration. Full production remains incomplete until Gemini can run under confirmed free-tier policy and the remaining production artifacts are validated.

## Phase 2.6.4 — Custom Visual Assets and Media Import

- [x] Add FFprobe validation, hashes, duplicate detection, natural ordering, JSON/CSV manifests and local derivative caching for still/video assets.
- [x] Add ImportedAssetsOnly, HybridAssets and GeneratedAssetsOnly policy gates; imported-only bypasses generation and TTS and remains usable without remote credentials.
- [x] Map supplied assets to storyboard/narration scenes using sequential, uniform, semantic metadata, manual, storyboard and hybrid strategies; export the resolved visual timeline.
- [x] Integrate focal point, contain/cover, backgrounds, per-asset camera and transition overrides with existing Video Templates and Remotion composition.
- [x] Add application service and CLI operations for visual preflight/import/replace/analyze/timeline export and production from local media.
- [x] Add project-directory batch audio/image pairing and report multiple-audio ambiguity without combining files.
- [x] Add local fixture tests for natural sort, duplicate/hash validation, imported-only provider avoidance, image/video validation, mapping, local derivatives and batch directory pairing; validate with 114 passing tests, ESLint and TypeScript.
- [x] Real-production validation for `imported-assets-validation`: user-authorized direct final render (preview/approval stage explicitly waived for this run), 12:49.8 narration, all 65 user images in sequential order, ImportedAssetsOnly, CrazyDev Visual Commentary, H.264/AAC 1920×1080 at 30 FPS. Post-render FFprobe/QC passed with a fixed -2 dB peak reduction; Faster Whisper ran locally; TTS, Gemini, ComfyUI and image generation requests were zero. Generated two thumbnails and YouTube metadata from local artifacts. QC retains 65 research-validation warnings because the supplied recording was not fact-checked. This does not mark the separate preview-validation item below as complete.
- [ ] Validate a user-authored JSON and CSV manifest against the target project’s real media and production preferences.
- [ ] Run a real preview from user-provided audio and images and verify visual timing, video clip handling, template layers and quality control before marking production output acceptance complete.
# Gemini TTS delivery

- [x] Register official Flash / Flash-Lite TTS model IDs and shared Google API execution.
- [x] Add Portuguese/English voices, nine narration presets, block/scene/full-script strategies and configurable 120-second default blocks.
- [x] Add WAV/PCM validation, normalization, caching and selective block generation.
- [x] Connect narration stage, manifest details and transcription-based word subtitle alignment.
- [x] Add local voice preview CLI and environment configuration.
- [ ] Complete live 30-second PT/EN samples, three-voice comparison, 3-minute and 10-minute quota-window runs, Faster Whisper alignment and selective regeneration validation after local quota/API access is confirmed.

## Phase 3.3 — Project workspace and production monitoring

- [x] Add persisted project monitoring, workspace tabs, artifact previews, queue filters and supported controls; see [PHASE_3_3_STATUS.md](PHASE_3_3_STATUS.md).
- [ ] Complete the remaining manual media review, per-stage controls, approval history and resource telemetry checks listed in the status report.

## Phase 3.4 — Script Studio & Audio Studio

The initial Script Studio / Audio Studio increment is implemented and has focused local-fixture coverage. Remaining section/template editing, creator and voice-profile UI, teleprompter, batch studio operations, accessibility and desktop acceptance scenarios remain open. Do not mark Phase 3.4 fully accepted until these checks pass; see [PHASE_3_4_STATUS.md](PHASE_3_4_STATUS.md).

## Phase 3.5 — Visual Studio & Visual Prompt Studio

The first integrated Visual Studio increment is available at /visuals. It adds the local visual asset library, prompt library and project collections, local ComfyUI generator, project gallery, Visual Bible/style controls, quality checks, and model/workflow views. It is **partially implemented and not yet accepted**: prompt-file import UI, persisted standalone generation jobs, batch operations, candidate history/compare, measured benchmark data, accessibility and manual ComfyUI/browser scenarios remain open. See [PHASE_3_5_STATUS.md](PHASE_3_5_STATUS.md).

## Phase 3.5.1 — UI Consolidation and Technical Debt

The consolidated audit is recorded in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md), with prioritized work in [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md). This milestone is in progress; Phase 3.2–3.5 items remain open until their listed integration and validation work is complete.
# Phase 3.5.2 — Technical debt resolution and acceptance closure

In progress. Historic task reconciliation, owner-confirmed manual acceptance record, mocked Pexels tests, batch item selection/editing and current test/lint/build baselines are documented. The Vite proxy collision that caused a blank browser page is fixed, and the dashboard plus Timeline/YouTube routes load. This phase remains open because actionable P1 work and manual scenarios remain. See [PHASE_3_5_2_STATUS.md](PHASE_3_5_2_STATUS.md).

## Phase 3.6 — Subtitle & Timeline Studio

An initial editing increment is implemented in [PHASE_3_6_STATUS.md](PHASE_3_6_STATUS.md): project-local scene and subtitle edits are validated, persisted and applied by the existing Remotion timeline stage. The route loads and the production bundle compiles; local tests pass. It is not accepted: playback/waveform, track operations, undo/redo, history restore, region rendering and manual edit-to-preview approval validation remain open.

## Phase 3.7 — Thumbnail & YouTube Studio

An initial project-aware generation/artifact review screen is implemented in [PHASE_3_7_STATUS.md](PHASE_3_7_STATUS.md). It invokes existing stages on explicit action and leaves publication manual. It is not accepted: channel/reference/strategy systems, editable thumbnail composition and variants, metadata management/versioning/approval, publishing package workflow and browser/manual validation remain open.

## Phase 3.8 — Centralized Configuration Management

Phase 3.8.1 is accepted with deferred external validation. All 35 matrix criteria are complete, including owner approval and successful final rendering of both corrected Scenario C previews. C381-23 real invoice verification/app allocation and Scenario H live ComfyUI compatibility remain deferred; FREE_ONLY stays enabled and no publication occurred. Repository-wide `TASKS.md` has 34 unchecked items across all phases, distinct from the closed Phase 3.8.1 matrix. See [PHASE_3_8_STATUS.md](PHASE_3_8_STATUS.md), [PHASE_3_8_1_STATUS.md](PHASE_3_8_1_STATUS.md), [PHASE_3_8_ACCEPTANCE_REPORT.md](PHASE_3_8_ACCEPTANCE_REPORT.md) and the task matrix.

## Phase 3.9 — Application integration and release readiness

In progress and currently blocked at the acceptance gate. The new `brasil-segunda-guerra-phase39` documentary final and technical QC pass; the local package awaits hash-bound owner approval. ComfyUI produced the assets, though app-owned lifecycle and checkpoint provenance remain open. `TASKS.md` has 216 checked and 33 unchecked rows. Multiple P1 studio, production-mode, recovery, security, backup/restore, accessibility and performance scenarios remain without artifact-backed acceptance. See [PHASE_3_9_STATUS.md](PHASE_3_9_STATUS.md), [PHASE_3_9_TASK_MATRIX.md](PHASE_3_9_TASK_MATRIX.md) and [PHASE_3_9_ACCEPTANCE_REPORT.md](PHASE_3_9_ACCEPTANCE_REPORT.md). Keep FREE_ONLY; do not publish, create a release tag, bump version or begin Phase 4.


## Phase 3.10.1 — Advanced Local Image Generation (in progress)

Z-Image Turbo INT8 and FLUX.2 Klein 4B are installed and validated through versioned ComfyUI API workflows; the paired 12-concept benchmark, five repair candidates and Real-ESRGAN sample upscale are available for owner review. Keep this milestone open until human review, editor import verification and reusable upscale/refinement integration are complete. See [status](PHASE_3_10_1_STATUS.md), [task matrix](PHASE_3_10_1_TASK_MATRIX.md), [model guide](COMFYUI_MODEL_AND_WORKFLOW_GUIDE.md) and reports under `out/benchmarks/comfyui-advanced-image-generation`.
# Local media milestones

Phase 3.10.3 retains pending coverage. Presenter Phase 3.10.4 has an implementation checkpoint but is not accepted. See [Presenter completion status](PRESENTER_STUDIO_COMPLETION_STATUS.md), [Presenter task matrix](PRESENTER_STUDIO_TASK_MATRIX.md) and the [mixed media task matrix](PHASE_3_10_3_TASK_MATRIX.md). Fixed layout, initial interactive direction and script alignment are implemented in part; the real local renders, full UI acceptance, project re-render binding and complete test/build evidence remain pending. AI direction remains deferred.
