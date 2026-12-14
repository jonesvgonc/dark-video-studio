# Full studio validation report — Phase 3.9 checkpoint

Updated: 2026-12-12. This is a checkpoint report; it is not a claim that every Phase 3.9 acceptance scenario is complete.

## Executed evidence

- Automated regression after code fixes: `npm test` — 258 total, 257 passed, 0 failed, 1 opt-in Windows Credential Manager integration test skipped.
- `npm run lint` — ESLint and TypeScript passed.
- `npm run ui:build` — Vite production bundle passed (2,309 modules, 615.11 kB JavaScript; size advisory).
- Focused `tests/standalone-generators.test.ts`: 6/6 passed.
- Focused `tests/phase2.test.ts`: 2/2 passed.
- Browser route validation was performed earlier against an isolated empty workspace. It covered dashboard, wizard, projects, Audio/Visual/Prompt/Timeline/Subtitle/Queue/Provider/YouTube/Configuration/template/profile and unknown-route recovery. It did not exercise edit-save-generation workflows or production project data.
- Local documentary path executed Piper, Faster Whisper, ComfyUI, FFmpeg and Remotion. Google Gemini calls, remote TTS calls and paid services were not used during this production run.

## Production evidence

See [DOCUMENTARY_PRODUCTION_REPORT.md](DOCUMENTARY_PRODUCTION_REPORT.md). The final MP4 exists and its final QC report passes. The local package is still waiting at the approval gate.

## Unvalidated or partially validated

- All production modes A–H with plan-versus-execution artifact checks.
- Full studio transfers, editing, approval, generation and persistence flows for Script, Audio, Visual, Visual Prompt, Subtitle/Timeline, Thumbnail/YouTube, Configuration, Wizard, Workspace and Queue.
- Multi-job batch execution, restart recovery, provider-loss recovery, and real interruption/cancellation checks.
- Isolated SQLite integrity and backup/restore portability.
- Full security review including traversal/origin, secret redaction and consent invariants under adversarial inputs.
- App-owned ComfyUI start/stop handoff; model acquisition provenance.
- Keyboard-only, accessibility, localization and viewport acceptance.
- Startup/shutdown, peak memory/GPU, cleanup, responsiveness and performance profile.
- Full local publication package export and package manifest/hash inspection (blocked on explicit hash-bound approval).
- Fresh-install walkthrough and end-to-end CLI compatibility for all advertised operations.

The detailed evidence and stable requirement IDs are tracked in [PHASE_3_9_TASK_MATRIX.md](PHASE_3_9_TASK_MATRIX.md). Mocked tests and route opening are not counted as real workflow acceptance.
