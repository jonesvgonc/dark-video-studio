# Project requirements

## Phase 3.10 free LLM policy

Cloud generation must remain FREE_ONLY with a USD 0 authorized budget. Exact model IDs must be discovered from official endpoints, unknown/paid pricing must block selection, free-account status and commercial-use rights require explicit local owner decisions, and provider credentials remain write-only/protected. Model fallbacks must be explicit and pinned; paid OpenAI production is disabled. Groq/OpenRouter have initial adapters and local SQLite quota tracking; see Phase 3.10 reports for incomplete acceptance and live gates. No paid usage is allowed.

- Run locally with Node.js, TypeScript, React, Remotion, FFmpeg and SQLite.
- Provide independently resumable stages for source management, script, storyboard, segmentation, acquisition, narration, captions, sound, motion, video export, thumbnail and metadata.
- Support 1920 × 1080 YouTube video and 1080 × 1920 Shorts at 30 fps in the sample.
- Persist a versioned JSON manifest with source references, assets and rights, scene durations, narration and transitions.
- Provide interchangeable TTS, image and stock provider contracts, persistent caching and a cost ledger.
- Require separate human decisions for final rendering and publication.
- Retain reviewed historical sources and use original or explicitly licensed assets.
- Provide an optional shared Google Gemini API foundation with local key configuration, model discovery, free-tier controls and sanitized request metadata.
- Provide a task-routed Gemini LLM beside Ollama for localized scripts, storyboard/image prompts, metadata and thumbnail text; validate structured output, cache by content hash and preserve reviewed source references.
- Keep Gemini paid consumption opt-in and allow schema-preserving fallback to explicitly configured Gemini models or Ollama.

## Local voice provider and Voice Studio (Phase 3.10.5)

- Preserve Piper, Kokoro and Gemini TTS while adding an optional isolated Chatterbox Multilingual V3 worker through the shared narration stage.
- Store local reference audio without modifying originals; cloned voice profiles require explicit self/rights/consent records and pin a content hash.
- Serialize Chatterbox and ComfyUI GPU inference with a shared SQLite lease across local processes, support cancellation and timeout recovery, and keep generated samples local.
- Preserve Chatterbox's built-in PerTh watermark. Do not present synthetic audio as an authentic human recording or clone a real speaker without authorization.
- Require owner listening for subjective voice quality and an explicitly authorized personal recording before claiming voice similarity. Objective long-form generation and transcription are validated; do not mark Phase 3.10.5 complete based on model availability alone.

## Google AI quota management

- Persist per-project/per-model RPM, TPM and RPD limits, reservations, estimated/actual token use, outcomes, retries and a resumable request queue in SQLite.
- Use atomic local reservations across concurrent processes, editable model limits, exact API model identifiers and midnight-Pacific daily resets.
- Under FreeTierOnly, require explicit project-tier confirmation and a per-model free-tier allowlist; pause when eligibility is unknown.
- Default the explicit confirmation to false. Report it as user-confirmed, never independently verified; keep the API key out of every configuration report.
- Provide `google config validate` without a network request and report key presence, project, authorization, exact approved model IDs, configured limits, selected models, estimated availability and blockers.
- Support canonical `GOOGLE_AI_PROJECT_ID` and `GOOGLE_AI_APPROVED_MODELS` environment variables, preserving legacy aliases.
- Allow the user to reconcile externally consumed request/token counts into the persistent quota ledger.
- Provide an explicitly invoked smoke test that sends one text and one short TTS request only after local authorization, validates audio and verifies cache replays do not add API requests.
- Do not infer quota isolation from API keys or claim the local ledger can observe other applications or guarantee zero billing.
- Provide `google quota status`, `google models list`, `google usage report`, `google queue status` and `google queue resume` in JSON and human-readable forms.
- Never switch TTS model/voice between blocks. Configured text alternatives remain opt-in.

## ComfyUI and historical visual requirements

- Use local ComfyUI as the default generated image provider in the current PoC; retain Pexels integration but leave stock acquisition on the reviewed local catalog unless explicitly enabled.
- Configure endpoint, checkpoint, API workflow template, positive/negative prompts, seed, dimensions, sampling, timeout and local generation concurrency per project.
- Check checkpoint/node compatibility before generation. Cache images by workflow and scene inputs. Regenerate a selected scene without redoing narration, subtitles or unrelated assets.
- Carry project art direction, palette, lighting, camera, period, setting, recurring character, consistency and negative-prompt guidance into the scene image prompts. Diversify shot composition.
- Mark historical generated imagery as AI reconstruction, not archival footage, and include disclosure guidance in video metadata.
- Report GPU generation and per-stage timings, created/reused image counts, LLM/TTS calls and usage, rendering, failures, retries, manual action, costs and quality outcomes.
- Require render and publication approvals independently. Publishing means a local package for manual upload; never auto-upload to YouTube.
- Validate the full 10-minute Brazilian Portuguese World War II/FEB documentary at 1920×1080, 30 fps with paid API billing disabled. Wait for free quota when needed; persist the exact resumable stage rather than changing provider or turning billing on.

## MVP acceptance

The pilot runs for 60 seconds from the local project brief and system tools. Its scenes, synthesized narration, synchronized captions, background score, effects and cover are inspectable in Remotion Studio and a review export. FFprobe verifies the exported dimensions, streams and duration. Re-running unchanged stages reuses their results. A final export and publication package require separate approvals.

## Phase 2 acceptance

- Run the 18 production stages individually or through their dependency graph. Persist retries, cancellation, progress, failures and approvals.
- Accept a topic, language and target duration. Support Portuguese, English and Spanish. Keep reviewed claims distinct from candidate sources and unresolved conflicts.
- Cache and selectively regenerate visual assets and measured narration. Derive captions and scene timing from the rendered speech. Export SRT and VTT.
- Support the existing two layouts at 30 and 60 fps in the Phase 2 renderer. Produce a low-resolution review before an approved final export.
- Produce source, rights, quality and provider cost reports. Verify the complete 60-second and three-minute workflows with local dependencies and mocked external providers in automated tests.
- Require a human decision for the actual final render and another for release. Prepare an upload package on disk.

## Phase 2.5.1 flexible pipeline acceptance

- Accept compatible combinations of topic, script, narration audio, storyboard, an existing project and visual assets without replacing the current providers or stage graph.
- Produce research, script, narration, storyboard, visual assets, subtitles, thumbnail, YouTube titles/metadata, preview, final video and complete package as independently selectable outputs; deduplicate shared stages for multiple targets.
- Plan a request offline with required/skipped stages, dependencies, providers, estimated API use, approval gates and local processing needs. Planning must not make provider calls or reserve quota.
- Register imported/generated artifacts with origin, path, SHA-256, version, dependency IDs, status and validation. Preserve user originals and only stale affected descendants when an input changes.
- Support resumable multi-target requests using existing SQLite stage journals and artifact checkpoints. Preserve Google Free Tier policy, provider routing, research validation, Pexels opt-in status and independent human approvals.
- Verify idea-to-preview, script-only, audio-only, storyboard-only, thumbnail-only and multiple output plans; test selective invalidation and interrupted recovery. Do not require a full graphical UI for this milestone.

## Phase 2.5.2 audio-to-video acceptance

- Import WAV, MP3, M4A, AAC, FLAC and OGG locally; inspect with FFprobe, preserve original bytes, and create a separate cached WAV whenever conversion or processing is needed.
- Accept audio alone, audio plus an alignment-only original script, or audio plus an existing storyboard. Faster Whisper supports auto or explicit `auto|pt|en|es`, word/segment timestamps and confidence where available. Retain transcription JSON and export synchronized SRT/VTT.
- Detect omissions, additions/improvisations, substitutions and likely reordered sentences against a supplied script. The recording is the source of truth; script text is never injected into speech, captions or timing.
- Divide scenes by sentence, pause and configurable visual pacing; reference measured audio intervals and include project visual-bible guidance.
- Keep normalization, noise reduction, silence trimming, fades and music opt-in. Never change narration speed by default; processed audio stays separate from the original.
- Skip TTS and research for user-recorded narration. Reuse existing acquisition, FFmpeg, Remotion, quality, preview and human approval gates; support stage recovery and targeted invalidation.
- Automated short fixtures cover segmentation, alignment, import conversion/source preservation and no-TTS planning. Manual Faster Whisper validation using recorded Portuguese and English speech remains an operator acceptance step.

## Phase 2.5.3 script template and retention acceptance

- Persist reusable templates and immutable numbered versions in SQLite. Support create, list, inspect, update, duplicate, soft-delete, import, export and validation through the CLI.
- Allow custom ordered sections, constraints, word/repetition bounds, generation and transition instructions, language, audience, style, tone, duration, speaking rate, research policy and output formatting.
- Support opening/intermediate/closing retention hooks and all configured hook types; place intermediate hooks at narrative transitions, validate counts/types, and require tracked narrative questions to resolve later.
- Make CTAs optional. Seed editable documentary, mystery, technology, CrazyDev Opinion, personal experience, tutorial, Top 10, news, storytelling, Shorts and custom templates. Never invent creator biography or anecdotes.
- Generate Brazilian Portuguese and English scripts from topic, supplied research, selected version, user instructions or explicit script revision. Nonfactual templates must not be forced through historical research.
- Export `script.md`, clean spoken `script.txt` and structured `script.json` with the exact template snapshot. Keep annotations out of narration. Script-only generation must not invoke TTS, images or rendering.
- Validate version preservation, three intermediate hooks, opening hooks, disabled CTAs, clean recording text, template round-trip and minimal script-only planning with automated tests; do not spend live API quota for those checks.

## Phase 2.5.4 standalone content generators

- Expose script, narration audio, storyboard, visual assets, thumbnail, YouTube title suggestions and YouTube metadata as independently selectable outputs through the flexible production CLI.

## Phase 2.5.5 — Batch production manager

- Import one-topic-per-line TXT, CSV and JSON item lists, including explicit references to existing project IDs, scripts and narration audio.
- Persist batch jobs, statuses, attempts, priorities, execution snapshots, pinned template versions, approvals and output checkpoints in SQLite. Resume orphaned workers after an application restart without changing a queued job's configuration.
- Resolve batch defaults and per-item overrides for language, duration, output targets, template, provider/model/voice, narration preset, visual style/pacing, format/frame rate, priority and approval stages at job creation.
- Schedule sequential, priority and resource-aware batches with project and daily limits, request and budget ceilings, shared Google quota enforcement, configurable safety reserve, and cross-process ComfyUI/FFmpeg/Remotion resource leases.
- Isolate failures, duplicate content jobs, cancel/retry individual items, and report queue state, elapsed processing time, provider usage, generated media, costs and warnings.
- Preserve FreeTierOnly and mandatory project render/publication approvals. Batch artifact review can gate script, narration, storyboard and preview outputs; never publish automatically.
- Validate five script jobs, three thumbnails, multi-output and multi-project jobs, template/provider overrides, imported narration, quota waits, restart recovery, failure isolation, selective retry and shared resource locking with mocked providers.
- Accept topic or inline/file text. A narration-only request must synthesize from script sections without invoking storyboard/image generation. Provider, approved Gemini model, voice, language, preset and direction remain project-configurable.
- Thumbnail generation uses the selected image provider (ComfyUI), one cached background per requested variation and deterministic Remotion typography; default to 1280×720, allow configurable 16:9/9:16 sizes, one to four variations, composition presets and rights-validated reference photos. Record prompt, seed, model/checkpoint, settings, cached asset and rights details. Keep type out of generated pixels and do not call Atlas.
- Storyboard generation produces only the storyboard; visual acquisition is a separate target. Visual assets can consume an existing storyboard. Metadata can produce title options, description blocks, tags, thumbnail copy and disclosure recommendations independently; include chapters only if actual measured timeline metadata exists.
- Verify minimal dependency plans, inline-text dry-run, cache reuse, output reuse, description blocks, timestamp policy and no unrelated provider stages. Preserve quota/cost/cache accounting and run automated checks without live API calls.

## ComfyUI production and Brazil/FEB validation

- Keep ComfyUI as the default local visual provider for the proof of concept and retain Pexels as an explicit opt-in provider.
- Validate the selected ComfyUI checkpoint, API workflow nodes and inputs before generation. Cache assets by scene prompt and settings; support selective replacement and recoverable stages.
- Use a project visual bible and varied shot compositions. Identify generated historical scenes as AI reconstructions and never as authentic archive photographs.
- The 10-minute Brazilian Portuguese WWII project must use reviewed evidence and pause on conflicting claims, unresolved free-tier eligibility or quota exhaustion. Do not silently select disputed historical totals or use a paid fallback.
- Deliver final and preview MP4s, thumbnail, narration, subtitles, script, storyboard, research references, metadata, licensing, quality, production and cost reports only after their prerequisite stages pass. Keep final-render and publication approvals separate; never upload to YouTube automatically.
- Mark this E2E milestone complete only after those artifacts are produced and validated, then the human approval gates are exercised.

## Research quality and conflict handling

- Do not enforce a minimum fact count derived from duration. A configurable preferred count is advisory only.
- Assess topic coverage, source reliability, relevance, narrative completeness, historical context, supporting evidence and original-script potential.
- Use `Sufficient`, `SufficientWithWarnings`, `AdditionalResearchRecommended`, `Insufficient` and `RequiresHumanReview` as explicit research states. Only genuinely insufficient evidence and policy-required human review block.
- Classify conflicts by severity and nature. Balanced mode is the default and does not pause for unresolved minor/moderate issues; excluded values remain out of the script. Unresolved critical issues require human review.
- Preserve conflict sources and decisions. Never silently choose a side or average historical numbers. Use a supported approximation only when its wording and sources are recorded.
- Give script generation the reviewed evidence, context, source references, approved disputed claims, exclusions, warnings and decisions. Keep every output claim linked to evidence and recommend additional research or a shorter video when the draft cannot naturally sustain its requested duration.

## Phase 2.5.6 application services and UI readiness

- Expose the existing business operations through one typed local application service layer shared by CLI commands and future UI clients; do not add a second production graph or duplicate provider logic.
- Provide typed responses with request ID, status, validation errors, warnings, blocking issues, available actions, required inputs, generated outputs and resource estimates.
- Expose runtime provider/model/voice/template/style/input/output metadata with field requirements, defaults and validation rules. Never return secret values; credential presence may be reported as a boolean.
- Publish structured progress for stage start/progress/completion/failure, configuration/authorization/quota/provider waits, approval, artifact generation, cancellation and job completion.
- Support persistent pause, resume and cancellation on production jobs while retaining stage checkpoints and existing approval requirements.
- Preserve local-first operation, FreeTierOnly safeguards, provider routing, project-specific quota tracking, SQLite stores and user-provided artifact originals.
- Validate idea, script, audio, script+audio, storyboard, thumbnail, independent outputs, template reuse and batch contracts with local fixtures or mocked remote providers. Clearly distinguish local, mocked and live provider results.
- No complete graphical UI, account system, payments, multi-tenancy or automatic YouTube publication is included.

## Phase 2.6.1 narration continuity and audio quality

- Diagnose measured leading, trailing and internal silence in source blocks and the assembled track; record the cause before changing a project.
- Keep original generated blocks and imported recordings immutable. Run provider-independent processing into separate cached artifacts; do not apply generated-TTS boundary trimming to imported continuous audio by default.
- Support configurable boundary threshold, minimum detectable duration, leading/trailing trim and speech-protection margin. Avoid trimming quiet speech and breaths.
- Assemble TTS with format normalization, semantic pauses, existing-silence awareness and no storyboard-target padding. Use actual processed duration for scene frames, subtitle alignment, mix and render duration.
- Provide persistent Original, Natural, Dynamic, Documentary, Cinematic and Custom processing presets through services and CLI; report intentional pauses separately from unexpected silence.
- Fail narration QC when an ordinary automatic boundary exceeds its configured maximum. Keep topic/chapter/dramatic pauses explicit and separately reported.
- Reuse cached narration blocks when repairing the Brazil/FEB project, make no Gemini TTS requests, preserve its prior preview/report and stop after the corrected preview pending human approval.
- Cover leading/trailing silence, quiet boundary speech, natural pauses, intentional chapter pauses, imported audio, silence-free audio, invalid audio, format conversion, timestamp regeneration, dependency invalidation and restart recovery with local fixtures/mocks.

## Phase 2.6.2 batch audio-to-video

- Accept batches from audio paths, directories, CSV/JSON manifests and existing audio projects. Support WAV, MP3, M4A, AAC, FLAC and OGG via FFprobe inspection.
- Allow optional TXT, Markdown or structured JSON companion scripts. Audio is the final timeline source; do not require a script, invoke TTS, or rewrite the recording.
- Deduplicate within the batch and against already-imported source audio by content hash. Preserve user originals, never overwrite projects, and isolate invalid entries.
- Build a dry-run plan with audio facts, selected providers, output stages, resource estimates and blockers; no quota/provider calls during preflight.
- Persist resolved batch defaults and per-item config, job progress and restart recovery through the existing batch scheduler/application services/project stage journal.
- Permit multiple independent projects to make progress under existing quota, approval and ComfyUI/FFmpeg/Remotion resource locks. A blocked or invalid item cannot fail sibling jobs.
- Validate mixed formats, duplicate/corrupt isolation, sidecar matching, original preservation, zero TTS, and resumable batch state using local fixtures or mocks; no real paid or unapproved API calls.

## Phase 2.6.3 — Video Templates and Presentation Engine

- Maintain reusable, versioned video presentation templates independently from script templates, audio/voice presets, visual styles and production modes.
- Persist editable templates in SQLite; support create/list/show/update/duplicate/import/export/validate and pin immutable revisions to projects and resolved batch jobs.
- Configure aspect ratio, resolution, frame rate, visual layout/fit, semantic pacing, transitions, camera movement, presentation layers, subtitles, chapters, branding and audio mixing.
- Provide Documentary, Clean Visual Commentary, CrazyDev Visual Commentary, Storytelling, Educational Explainer, News Analysis and Short Form presets.
- Keep composition layers independently configurable; clean commentary can use full-frame visuals and external subtitles without titles, chapter labels, overlays, watermark, progress or scene count.
- Apply template changes through application services and the existing stage graph. Reuse original audio, transcript, script, storyboard and images; refresh derived timeline, composition, preview, quality, final and package outputs only.
- Generate a review preview with a unique template/version filename and stop at the existing approval checkpoint. Do not render final output without human approval.
# Gemini TTS milestone

- Keep Piper/Kokoro available and add Gemini TTS behind the existing provider selection.
- Share Google API credential, cancellation, timeout, retries and safe request logging.
- Configure exact registered Flash / Flash-Lite speech model ID, voice, language, preset, strategy and block duration; support Brazilian Portuguese and English.
- Default to sentence-aware 120-second narration blocks, with per-scene and bounded full-script modes.
- Cache blocks independently and permit single-block regeneration; never silently change model/voice on quota or availability errors.
- Validate returned audio, normalize/concatenate with FFmpeg, and align captions through Faster Whisper timestamps.
- Provide local preview WAVs and reusable documentary narration presets.
- Keep keys out of manifests, logs and exports; retain human render/publication approvals.
- Official references: https://ai.google.dev/gemini-api/docs/speech-generation, https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash-tts and https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash-lite-tts.

## Phase 2.6.4 — Custom visual assets and media import

- Accept one or more local image/video paths, directories, existing project/storyboard assets, and JSON/CSV visual manifests, in combination with idea, script and/or recorded audio inputs.
- Support PNG/JPEG/JPG/WebP/BMP/TIFF images and MP4/MOV/WebM clips with FFprobe validation, content hashing, dimensions, aspect ratio, clip duration, duplicate detection and source metadata.
- Preserve original inputs and create separate optimized cached derivatives only when required by rendering.
- Enforce `ImportedAssetsOnly`, `HybridAssets` and `GeneratedAssetsOnly` as independent policy choices. Imported-only must never initialize or call ComfyUI/stock/image generation. Hybrid must not generate missing assets without explicit authorization.
- Provide natural, uniform, semantic metadata, manual, storyboard and order-preserving hybrid mapping; support per-asset time/scene assignments, focal point, crop, fit, camera and transition settings.
- Build the full visual timeline from measured narration duration; do not alter or stretch narration to fit available visuals. Report coverage gaps and unused optional assets; never silently omit required inputs.
- Keep image analysis optional and local-only unless an external upload is explicitly authorized. Metadata-only analysis must label its evidence basis and must not claim to infer image contents.
- Keep visual source policy independent from the selected Video Template; honor clean commentary presets without extra titles, chapter headings, subtitles, PiP or overlays.
- Support batch directory import with one unambiguous recording per project, companion script, image directory, visual manifest, immutable resolved settings and independent restartable jobs.
- Expose preflight, import, replace, validation, analysis and timeline export through shared application services and Windows CLI commands; preflight must not consume external quota.
- Invalidate visual mappings/timeline/render outputs when visuals change while preserving narration, transcription, script, research and imported originals.
- Validate assets, mapping strategies, policy guards, local-only execution, templates, batch ambiguity/recovery and selective invalidation with local fixtures/mocked providers. Do not use live provider quotas in tests.

## Phase 2.6.5 — Visual prompt management and custom image generation

- Persist project visual prompts as editable, versioned artifacts with scene/slot mapping, ordering, source, prompt history, approval/lock state, generation settings, timing and generated asset references.
- Support Automatic, ReviewBeforeGeneration, Manual and Hybrid policies. Manual prompt-only jobs must not initialize or call LLM, TTS or image generation providers. Review mode must await approval before image acquisition; Hybrid must preserve supplied prompt text and fill only uncovered storyboard entries.
- Import/export TXT, Markdown, CSV and JSON with preview and explicit parsing when plain-text boundaries are ambiguous. Keep exact user prompts, provide a configured global composition policy, and export clean prompt lists without internal metadata.
- Expose prompt CRUD, ordering, approval, locking, policy, import/export and generation through shared services and CLI; include prompt-file inputs in frozen batch jobs.
- Cache generated output using prompt and generation settings; changing prompts invalidates only visual assets/mappings/timeline/render downstream. Keep the existing ComfyUI provider and approval/quota controls.
- Validate import formats, edit/version/approval, hybrid merge, manual provider avoidance, batch resolution and selective invalidation with local fixtures/mocks. Do not consume live image-generation quotas in automated validation.

## Phase 2.6.6 — Subtitle quality, encoding and readability

- Guarantee UTF-8 JSON transport at the local Faster Whisper process boundary on Windows; check NFC, replacement/control/invisible characters, suspected mojibake, timestamps and low confidence before generating captions. Do not guess how to restore text after U+FFFD; retranscribe from the original recording.
- Support fast, balanced, high-accuracy and configurable Faster Whisper decoding profiles with word-level timestamps. Recorded speech remains the source of truth; optional correction may only be based on supplied script or explicit user-approved evidence.
- Segment actual word timings at sentence/natural pauses and enforce configurable maximum line length/line count, cue duration and reading-speed targets. Validate gaps, coverage and timing. Export UTF-8 SRT/VTT without dropping spoken words.
- Persist editable, versioned subtitle presentation presets in SQLite for Disabled, External Only, Classic, Documentary, Accessible, Dynamic, Shorts and Custom. Pin preset versions to projects; keep subtitle presentation independent from video templates.
- Check local font availability before render and provide installed-font fallback stacks. Never silently fetch fonts or rely on a remote font service.
- Add subtitle QC, preset CRUD/import/export/apply and non-destructive retranscription repair services and CLI. Preserve historical transcripts and subtitle outputs as separate revisions.
- Validate with Unicode/encoding fixtures, mocked extensive tests, one short local Faster Whisper sample and a short Remotion validation clip. Do not invoke ComfyUI, TTS, LLM or a full video render for subtitle-only repairs.

## Phase 2.6.7 — Image generation quality and art direction

- Audit local ComfyUI, workflow compatibility, enabled custom nodes, installed checkpoint/model metadata and CPU/RAM/disk/GPU/VRAM. Do not download models or call cloud image providers.
- Persist versioned models, workflows, visual styles, project Visual Bibles and quality profiles. Resolve prompts for the selected architecture, retain exact user prompts by default, and ground generated prompts in scene narration and project direction.
- Vary visual objective, composition and camera framing; record seed and settings; reuse matching cached candidates; regenerate only selected assets.
- Check image validity, dimensions, blank output, contrast/detail, transparency and near duplicates locally. Allow optional local vision analysis without uploading assets. When unavailable, mark semantic adherence unverified.
- Create separate candidate images and a side-by-side report; preserve originals and require human approval before replacement. Record benchmark speed and capacity from measured outputs with QC limitations.
- Keep GPU generation sequential by default, use configurable resolution/concurrency, and recover through the existing production stages.
- Validate with local ComfyUI candidates and mocked/local tests. No paid API, cloud media provider or model download is used.

## Phase 3.1 — UI foundation and application shell

- Provide a responsive React/Vite application shell with dashboard, project list/detail, production queue, and provider/configuration status views.
- Consume the shared typed application-service boundary for project listing/creation, artifacts, queue state, provider metadata, and persistent pause/resume/cancel controls; do not duplicate pipeline logic in the UI.
- Deliver progress as structured server-sent events and refresh relevant service data without polling provider APIs from the browser.
- Bind the local API to loopback, restrict local hosts/origins, bound mutation payloads, avoid arbitrary filesystem access, and never return API keys or credential values to browser code.
- Preserve the existing CLI, provider routing, FreeTierOnly/quota safeguards, approval requirements, SQLite persistence, and local-first operation.
- Validate lint/TypeScript, a production Vite build, API security/service tests, and the existing regression suite. This shell does not include a full production editor, accounts, publication, or YouTube uploads.
# Phase 3.2 UI capabilities currently implemented

- Dashboard cards and activity come from project/service state rather than display-only constants.
- Project management includes archive/restore, rename, duplicate, search/filter/sort, grid/list and metadata-only deletion with source preservation.
- The creation wizard obtains available modes, output targets, templates, providers and visual policies at runtime; it supports resumable drafts, preflight and existing pipeline submission.
- Local paths remain restricted to workspace and configured roots; preflight is quota-free and credentials are never serialized.
- Existing project, batch, FreeTierOnly, asset-source and approval safeguards remain authoritative.
- Manual desktop interaction and real media rendering are tracked separately from automated API/service checks.
- Audio file properties/player, script estimates, natural-order image filenames and bounded prompt text previews are available in the wizard.
- This list does not mean every Phase 3.2 acceptance criterion is complete. The batch editor, media gallery/reordering, detailed presets/presentation options and real UI scenarios remain tracked in `TASKS.md`.

## Phase 3.3 workspace capabilities

The current increment exposes persisted run/job monitoring, project workspace tabs, artifact previews, secure project-local Range streaming, human approval actions and queue search/status filters. Progress and processing time are displayed only when persisted by the stage or scheduler. Hardware utilization, ETA, notification delivery, full edit-impact analysis and end-to-end manual media scenarios remain unavailable or pending; see [PHASE_3_3_STATUS.md](PHASE_3_3_STATUS.md).

## Phase 3.5 visual studio

The /visuals workspace surfaces the local visual library, project gallery, prompt library and project prompt collection, Visual Bible and styles, technical image checks, local model/workflow inventory and explicit standalone ComfyUI generation. Imported/generated assets are tracked in SQLite with provenance and human-review state; source images are never deleted by removing a library reference. No paid visual API is used. Phase 3.5 is not accepted yet: see [PHASE_3_5_STATUS.md](PHASE_3_5_STATUS.md).

## Phase 3.5.1 consolidation

Cross-phase implementation evidence and outstanding requirements are tracked in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) and [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md). Open tasks in TASKS.md remain incomplete until their validation evidence is recorded.

## Phase 3.4 studios

Dedicated Script Studio and Audio Studio interfaces use the local creative library and existing application services. Imported media remains unchanged; edits and audio processing create separate saved versions or derivative files. Script/TTS provider calls require an explicit user action and follow existing provider safeguards. Current delivered scope and pending acceptance items are listed in [PHASE_3_4_STATUS.md](PHASE_3_4_STATUS.md).
# Historical acceptance and local-first provider verification

Owner-confirmed manual acceptance for existing artifacts is recorded separately from technical implementation and current automated validation. Preserve future per-artifact approval gates. Pexels video acquisition is optional and disabled without a key; mocked provider tests do not constitute live API validation. See `HUMAN_ACCEPTANCE_RECORD.md` and `UI_VALIDATION_REPORT.md`.

## Phase 3.9 release readiness

Phase 3.9 is in progress. The app is not declared ready for v0.9.0 Beta until the full production-mode, cross-studio, queue recovery, rendering approval, security, data restore, accessibility, localization and performance evidence is recorded. The current requirements reconciliation is [PHASE_3_9_TASK_MATRIX.md](PHASE_3_9_TASK_MATRIX.md); current status is [PHASE_3_9_STATUS.md](PHASE_3_9_STATUS.md). No paid usage, automatic publication, release tag, version bump or Phase 4 work is authorized by this milestone.


# Phase 3.8.1 acceptance and release gate

- Keep configuration management, providers, quotas, local-first storage, diagnostics and human approval integrated through the existing application services. The current implementation evidence and requirement-by-requirement state live in [PHASE_3_8_1_TASK_MATRIX.md](PHASE_3_8_1_TASK_MATRIX.md) and [PHASE_3_8_1_STATUS.md](PHASE_3_8_1_STATUS.md).
- A completed implementation milestone is not equivalent to Phase acceptance. Record **not accepted** while any matrix criterion remains unresolved. Current open evidence requires Google Cloud billing reconciliation input and Scenario H ComfyUI/checkpoint plus Scenario C owner approval; final render and publication approvals remain explicit.
- Keep Phase 3.9 deferred until the Phase 3.8.1 matrix has no unresolved rows and the final acceptance decision is supported by actual evidence. `TASKS.md` is repository-wide; the Phase matrix is authoritative for 3.8.1.
