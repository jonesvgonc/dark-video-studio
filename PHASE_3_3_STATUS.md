# Phase 3.3 — Project Workspace, Queue and Monitoring

## Implemented in this increment

- Project detail now has Overview, Pipeline, Artifacts, Review, Configuration, Logs and Reports tabs.
- The overview and pipeline read persisted run stages from the project SQLite journal and job progress from the existing persistent batch store. Missing values remain absent; no ETA, hardware capacity or synthetic percentage is presented.
- Project state refreshes from the local API every five seconds. SSE events carry increasing IDs; opening or reconnecting the EventSource invalidates the UI cache so the client reconciles against persisted state.
- Pause, resume and cancel controls call the existing project or batch controls. Failed jobs can be retried individually through the queue's per-job retry action and in bulk for a batch. Approval actions reuse the existing batch approval operation.
- The queue shows real batch/job states, persisted stage progress, error messages and processing time only when the scheduler recorded it. Search and state filters narrow the visible jobs.
- The artifact explorer lists registry metadata, opens image/audio/video/text artifacts, and displays hashes, versions, dependencies and validation state. Text is rendered as escaped text, not HTML.
- Project artifact content is served only when the resolved file remains inside that project's `.studio/<id>` or `out/<id>` storage. Binary media supports HTTP byte ranges; responses use `nosniff` and private no-store caching.
- Report view reuses registered quality, metadata and package artifacts. Configuration is read-only in this workspace.

## Validation

- UI API integration coverage verifies empty persisted monitoring state and byte-range streaming from a registered, project-local artifact. Tests use isolated temporary workspaces and fixtures; they do not call Gemini, TTS, ComfyUI, Pexels or YouTube.
- Full regression suite, ESLint/TypeScript and Vite build results are recorded in the completion report for this change.

## Remaining Phase 3.3 work

This increment does not claim the entire phase is accepted. Still pending: richer artifact search/grouping and subtitle-specific visualization, per-stage retry/regeneration UI beyond existing failed-job retry, editable configuration impact analysis, explicit approval history, operational notification center, batch priority editing, and measured resource/hardware telemetry where supported. Hardware, ETA and resource utilization are not fabricated. Real media preview/review and complete UI scenarios still require manual validation with actual project artifacts.

## Local API additions

- `GET /api/projects/:id/monitor` returns the latest persisted runs/stages/events and matching batch jobs.
- `GET /api/projects/:id/artifacts/:artifactId/content` streams a registered artifact with Range support.
- `POST /api/batches/:id/retry-failed` retries the whole batch or the requested `{ "jobId": "..." }` job, then schedules the existing production worker.

All mutation routes retain Host and trusted Origin checks. API keys are not returned in these responses.
