# Phase 3.8 — Centralized Configuration Management

## Status: Phase 3.8.1 accepted with deferred external validation; Phase 3.9 authorized, not started

The owner approved both corrected Scenario C previews; their final outputs exist and pass quality validation. All 35 Phase 3.8.1 matrix criteria are complete. Real invoice reconciliation/app allocation and live ComfyUI startup/workflow compatibility remain deferred external checks under the documented safeguards. Phase 3.9 is authorized to begin but has not started. See [Phase 3.8.1 final status](PHASE_3_8_1_STATUS.md) and [acceptance report](PHASE_3_8_ACCEPTANCE_REPORT.md).

### Repository audit

- Read the repository instructions and the current architecture, roadmap, requirements, task matrix, technical debt, UI validation and phase status records. The workspace had substantial pre-existing local changes and untracked production data; none were reset or removed.
- Reused the existing SQLite-backed Script Template, Video Template, Subtitle Preset, Visual Style, Quality Preset, Model/Workflow, provider metadata and Google quota services. No new provider or scheduling implementation was introduced.
- The application did not have Production Profiles or a Configuration Center route. `TASKS.md` already had 27 open tasks before this increment; historical checks are not treated as proof for new work.

### Implemented in this increment

- Added a SQLite-backed, versioned `ProductionProfileStore` with seven built-in editable presets, validation, search/list, version reads, duplicate, archive/restore, import/export and immutable revision history.
- Added a deterministic profile application operation and project profile snapshot pinning. The wizard can select a profile, apply its production defaults, and continue editing fields. Selecting the CrazyDev preset does not silently authorize direct final rendering.
- Added `/configuration` with sections for overview, Production Profiles, provider/model visibility, Google quota usage and links to the existing supported registries. The UI uses existing API services; credentials are never returned.
- Added trusted-origin local API operations for profile CRUD, archive/restore, version listing, export, profile resolution and project snapshot pinning during preflight/start.
- Added a registry workbench over the existing script-template, video-template and subtitle-preset services: select/list, validated JSON create/update and script/video duplicate. Each update creates a version through the existing SQLite store; the UI does not delete records or claim features unsupported by those stores.
- Continued in Phase 3.8.1: added structured registry forms for script/video/subtitle/style/quality, a global reusable Visual Bible template store, and batch profile ID/version resolution with immutable snapshots. See [phase status](PHASE_3_8_1_STATUS.md) and [task matrix](PHASE_3_8_1_TASK_MATRIX.md).
- Added profile service and API security/versioning tests.
- Browser validation opened the Configuration Center and structured Production Profile editor, saw all seven seeded profiles, selected Imported Audio and Images in the wizard, and opened a full script-template document in the registry editor. No project was saved and no provider was invoked.

### Validation

- `npm test`: 165 passed, 0 failed (includes profile versioning/history, batch snapshot pinning, trusted-origin registry checks, provider-independent ComfyUI workflow-template validation, diagnostic export redaction and storage inventory).
- `npm run lint`: passed after fixes, including TypeScript.
- `npm run ui:build`: passed in the current 3.8.1 increment; 2,301 modules transformed.
- `git diff --check`: passed (Git reports existing LF-to-CRLF working-copy notices).
- Browser route and registry listing were observed. The first browser launch exposed the sandbox SQLite write limitation; after restarting only the local API server with workspace-write approval, the UI populated its templates. No project creation, batch production or provider test was executed.

### Blockers and remaining work

- Phase 3.8.1 has since expanded the Configuration Center with versioned Voice/Audio/YouTube registries, provider checks and credential controls, quota editing/reconciliation, diagnostics, safe storage cleanup, SQLite backup/isolated restore and comparison, inheritance/provenance tools, project impact analysis, batch profile snapshots and configuration bundles. The current implementation and remaining gates are tracked by [PHASE_3_8_1_STATUS.md](PHASE_3_8_1_STATUS.md) and the itemized [task matrix](PHASE_3_8_1_TASK_MATRIX.md); do not use this initial 3.8 snapshot as a current feature inventory.
- The matrix still has partial P1 items for provider/model/workflow configuration, complete batch and project integration, resource telemetry, broader security and local browser scenarios. Channel Profile data remains local-only unless external Gemini use is explicitly authorized.
- Credential editing now includes a write-only Windows Credential Manager adapter; the environment variable remains supported and takes precedence. Platform and restart acceptance is tracked in C381-17.
- The local sandbox denied Node writes to the project `.studio` directory (`EPERM`/SQLite error 14). The app was started with workspace write approval for browser validation; this is an execution-sandbox limitation, not a profile schema workaround.
- Phase 3.8 is not complete. C381-27 configuration bundles now embed six supported exact dependency snapshots, restore missing versions across workspaces and remap registry ID conflicts; C381-34 scenario A–M coverage and other partial P1 gates remain. Phase 3.9's release stabilization has not started because Phase 3.8 acceptance is still open.

No live Google/Pexels/ComfyUI requests, paid usage, production jobs or renders were executed. Existing project databases and media were preserved.
