# Phase 3.4 — Script Studio & Audio Studio

## Implemented in this increment

- Added a persistent SQLite creative library for scripts, immutable script checkpoints, creator profiles and audio records. User-imported media is referenced in place and is not overwritten.
- Added application services that reuse the existing script-template/LLM/TTS, Faster Whisper, script alignment and FFmpeg processing implementations.
- Added local HTTP endpoints protected by the existing trusted-origin and authorized-root checks.
- Added Script Studio UI routes for library browsing, import, editing, draft save, version checkpoint and clean narration export. Script generation is an explicit action and stores the selected template snapshot/version.
- Added Audio Studio UI routes for local import, browser playback, locally decoded and cached peak waveform, FFmpeg analysis, transcription, and non-destructive processing derivatives.
- Added optional script-to-narration action. It runs only the existing narration stage, uses the explicitly selected TTS provider and remains subject to Google Free Tier configuration and quota checks.
- Added creator profile create/list application operations and metadata describing the studio capabilities.
- Automated test fixture verifies imported script preservation, save/checkpoint/restore/export, word statistics, audio validation, waveform cache and original audio preservation. The test uses local FFmpeg only.

## Validation

- Baseline before this milestone: 146 automated tests passed.
- New focused Script Studio / Audio Studio tests: 2 passed using local fixtures; no external provider calls.
- `npm run lint` and TypeScript pass.
- `npm run ui:build` passes (Vite 7.3.8, production bundle generated).
- Full `npm test` passes: 148 tests, including creative persistence/waveform and existing local UI API security tests. The UI API test also now covers creative script/audio endpoints with local files. No external APIs were called.

## Remaining scope / not yet validated

- No complete per-section editor with insertion/reordering/annotation controls, hook-retention analytics UI, full template editor, or dedicated teleprompter view.
- Creator profile edit UI, reusable TTS voice-profile persistence/audition UI and batch script/audio workflows are not complete.
- Audio transcription, alignment and processing controls are service-backed, but real Faster Whisper execution and full alignment inspection have not been manually exercised in this UI milestone.
- Audio streaming currently serves an authorized local file, but byte-range seeking behavior is not yet covered by the new creative-audio route.
- Accessibility and long-document performance have not been manually audited.
- Full Phase 3.4 acceptance scenarios need manual desktop review with representative project data before the roadmap item can be marked complete.

## Runtime

- Run the API with `npm run ui:api` and the Vite client with `npm run ui:dev`.
- Open `/scripts` for Script Studio and `/audio` for Audio Studio.
- Script output is generated only when the user presses **Gerar roteiro**. Audio generation is generated only when the user presses **Gerar áudio**. Imported audio is never sent to TTS.
- Creative records are stored in `.studio/creative-studio.sqlite`; waveform caches and generated derivatives stay under `.studio/creative/`.
