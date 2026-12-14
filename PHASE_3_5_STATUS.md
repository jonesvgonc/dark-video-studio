# Phase 3.5 — Visual Studio & Visual Prompt Studio

## Implemented in this increment

- Added a standalone local visual library backed by SQLite. It tracks source hash, dimensions, project/scene association, prompt/model/workflow/seed, QC, approval, tags and archival/reference operations. Removing an entry from the library does not delete its file.
- Added a reusable prompt library with save, version history, lock/unlock and confirmed delete operations. Existing per-project prompt import, versioning, approval and lock services remain the source for project prompt collections.
- Connected local prompt-file selection to an import preview followed by explicit user confirmation and Manual-policy import. The source path is checked by the authorized local-file service.
- Added application service operations for image import, library management, prompt records and a standalone ComfyUI generation operation.
- Added local API routes for model/workflow/hardware/style/quality discovery; asset import/content/QC/approval/reference actions; prompt library and project prompt operations; project Visual Bible editing and standalone generation.
- Added a Visual Studio route and navigation with library, local generator, prompt collections/library, project gallery, style/Bible, QC, queue status, capacity estimate and model/workflow registry views.
- Standalone generation validates an installed model, validated compatible workflow, style and quality preset; uses the existing ComfyUI client/shared GPU lease; writes cache metadata; records a pending-human-review asset; and includes checkpoint-license warnings. The endpoint is not accepted from the browser route.
- Project Visual Bible save creates a new version and warns that prompts and images are not silently regenerated.

## Validation

- Added isolated SQLite and UI API tests for library references, source preservation, duplicate registration, confirmed removal, prompt history/locked edits, prompt import preview and project import.
- npm run lint: passed.
- npm run ui:build: passed after adding the prompt version-history browser (2,292 modules transformed).
- npm test: 151 passed, 0 failed. Tests use local fixtures and mocked providers. No live ComfyUI image generation or external API request was made.
- Vite bundle passed after the Visual Studio route was added. Interactive desktop review remains outstanding.

## Remaining scope

This does not close Phase 3.5 acceptance. A read-only version-history browser now displays persisted prompt snapshots through the version-history API; restoring or editing historical versions is not supported. Candidate comparison/history, bulk prompt/asset operations, directory/batch visual generation, measured benchmark capture, manual ComfyUI generation, accessibility and UI scenarios A–J have not been validated. Standalone visual jobs use the existing GPU concurrency lease but are not yet persisted as first-class scheduler jobs. Manual local browser review was inconclusive: the UI tab rendered blank, so no successful interaction is claimed.

The audit findings and prioritized follow-up work are in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) and [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md).

## Runtime

- Start the API with npm run ui:api and the UI with npm run ui:dev.
- Open /visuals.
- Browsing local registries and library items does not submit generation. Generating an image is an explicit ComfyUI action. Imported images remain in place; generated outputs remain pending until reviewed.
