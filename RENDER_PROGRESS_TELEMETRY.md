# Render progress and telemetry

The existing preview/final graph calls `movie()` in `src/production/phase2/finish.ts`. It bundles the existing composition and uses the installed Remotion renderer's `selectComposition()` and `renderMedia()` APIs. No separate production pipeline is introduced. The composition's resolved `durationInFrames` and `fps` determine the expected count and output rate. Remotion's `renderedFrames` and `encodedFrames` are reported independently; encoding can overlap rendering. A completed frame count does not approve or complete a production.

## Measurements and events

`render-telemetry.ts` measures elapsed time from frame rendering start, average FPS from completed frames / elapsed seconds and recent FPS from a rolling window with exponential smoothing. ETA is remaining frames / recent FPS and is unknown until a measurement exists or while frame progress is stalled. It covers frames only. A one-second heartbeat can update elapsed time and stall warnings without advancing counters. `DVS_RENDER_SPEED_WINDOW_MS` defaults to 10000; `DVS_RENDER_STALL_WARNING_MS` defaults to 60000. A stall warning does not cancel a job.

The runner publishes typed `render-progress` events via the existing application subscription and SSE. UI updates are limited to roughly one per second; SQLite snapshots and log entries are written every `DVS_RENDER_LOG_INTERVAL_MS` (default 5000), and immediately on lifecycle transitions. The server sends active snapshots on SSE connection. The monitor reads persisted snapshots and event history. Batch jobs store their own progress and use distinct render IDs. Production reports include measured frame and encoding timings, output details and stage durations.

## Recovery and limitations

An interrupted Remotion render starts a new attempt from frame zero; it does not resume partial frames. Prior journal events remain available. The existing graph reuses valid completed artifacts and keeps approval gates. Encoding timings are observed callback spans and may overlap rendering; they are not additive. Remotion does not expose detailed progress for every final muxing or FFprobe operation. Technical output validation precedes promotion of the temporary file. The UI uses the browser locale for English, Brazilian Portuguese, Spanish and French render labels.

## Local validation

Run `node tests/validate-render-telemetry.mjs` from the project root. It creates deterministic local FFmpeg fixtures and isolated MP4s under the OS temporary directory; it does not call external providers. Set `DVS_RENDER_VALIDATION_DIR` to choose another writable parent. The script verifies codec, dimensions, duration, output rate and actual frame counts, and writes `validation-report.json` beside the outputs. Unit coverage is in `tests/render-telemetry.test.ts`.

On 2026-12-14 the local render check passed for 30 s at 1920×1080/30 (900 frames) and 5 s at 1920×1080/24 (120 frames). The first run exposed an existing zero-length transition interpolation error, which was corrected. Full-suite results and environment limitations are recorded in `TASKS.md`.

The first render took 138.866 s including bundling and validation; frame rendering took 106.607 s. The second took 24.996 s, with 14.630 s of frame rendering. The run's callback-derived encoding spans were 82.064 s and 1.095 s respectively; these may overlap rendering. The saved report and MP4s are under `C:\Users\Jones\AppData\Local\Temp\dvs-render-telemetry-validation-6eb2b232-fccc-4988-b426-21ebae0abf62` on the validation machine.

The focused tests, ESLint, TypeScript, isolated Vite build, Remotion bundles used by both renders, and `git diff --check` passed. The full suite reported 293 passed, 10 failed, 1 skipped: the failures require missing local research catalog files under `projects/`. The live browser and SSE reconnect behavior were not manually exercised. No external provider requests were made for these renders.
