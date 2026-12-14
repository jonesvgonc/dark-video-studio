# Phase 3.6 — Subtitle & Timeline Studio

## Status: initial increment implemented; milestone not accepted

This increment adds an edit contract on top of the current project manifest and connects edits to the existing production graph. It does not create a second renderer.

### Implemented

- Project-local scene edits for start frame, duration, camera, transition and visual asset references.
- Subtitle cue text and millisecond timing edits.
- Validation for project identity, scene/asset references, scene bounds, transition lengths, cue order and narration duration.
- Timeline edits are persisted in `.studio/<projectId>/phase2/timeline-edits.json` and the timeline stage hashes the edit file before applying it to the generated Remotion manifest.
- A `Timeline & Legendas` route exposes scene and subtitle fields and a save/discard workflow.
- Application API routes require the trusted local origin for writes.

### Validation

- `tests/timeline-studio.test.ts`: 2/2 pass for edit persistence/application and invalid timing/reference rejection.
- `npm test`: 158/158 pass (mocked providers/local fixtures only).
- `npm run lint`: pass, including TypeScript.
- `npm run ui:build`: pass.
- Browser validation: app startup and Timeline route pass after fixing the Vite proxy collision (`/api` matched `/api.ts`; proxy now matches `/api/`). Chrome displayed the selected project's 65 scenes, 262 cues and scene edit controls. No edit was saved through the browser and no preview was rendered from an edit.

### Remaining

- Exercise a full browser workflow: edit, save, generate preview and inspect the result.
- Add audio/video playback and waveform synchronized to timeline selection.
- Add audio/music track editing and level controls.
- Add undo/redo, durable revision history/restore, and selective-region preview rendering.
- Expand to track operations, subtitle import/export/batch tools, QC workspace, presets/style controls and accessibility/keyboard support.
- Validate edit → saved revision → preview → human approval with local media.

No live Gemini, TTS, ComfyUI, Pexels or YouTube request was made. The phase is not complete.
