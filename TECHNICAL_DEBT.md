# UI implementation technical debt register

Current reconciliation: [PHASE_3_9_TASK_MATRIX.md](PHASE_3_9_TASK_MATRIX.md), 2026-12-12. The entries below are a historical snapshot from 2026-12-10; some Phase 3.8 entries were subsequently implemented, and current status is determined by the linked Phase 3.9 matrix and dated status reports.

## Phase 3.9 navigation and audit update (2026-12-12)

- Fixed the Visual Prompt Studio route to open its prompts view and added the subtitle route alias.
- Added direct links for template/profile/channel/model/workflow/hardware/quota/diagnostic/backup sections of Configuration Center.
- Unknown routes now show recovery guidance instead of the Dashboard; Dashboard stat cards navigate to their relevant views.
- Browser checked the main local routes in an empty temporary workspace; this remains route-only evidence.
- Cross-studio artifact workflows, all end-to-end production modes, restart/recovery, complete accessibility, security and performance still remain release gate work. See the `R39-*` rows in the matrix.

## Phase 3.8.1 final gate external acceptance (2026-12-12)

- **ComfyUI live startup/runtime:** Recovered local ComfyUI 0.27.0 source and venv, prior generation logs and benchmark receipts, and the existing SD 1.5 checkpoint. A fresh local startup stalled before binding 127.0.0.1:8188 and was stopped. No generation was submitted in this run. Mocked/offline workflow integration passed. Resume a bounded live compatibility check when the local runtime can start; do not download weights.
- **Google invoice reconciliation:** Synthetic CSV/SQLite reconciliation and cost reporting passed. A real invoice/export review and application-level allocation remain deferred until actual billable usage exists and paid billing is explicitly authorized. FREE_ONLY stays on; no synthetic fixture is a real charge.
- **Scenario C preview approval:** Closed. Owner approval is recorded for both corrected preview hashes, and both corresponding final MP4s pass quality validation. No publication is authorized.

| ID | Phase | Requirement / status | Existing services | Gap / dependency | Priority | Resolution and validation | Target |
|---|---|---|---|---|---|---|---|
| UI-001 | 3.5 | Prompt file import implemented, desktop interaction pending | LocalFilePicker, prompt import preview/import services | API flow is tested with local Unicode-capable text path; browser picker interaction not manually exercised | P1 | Preview → inspect → explicit Manual-policy import is wired; UI API integration test verifies preview and import endpoints | 3.5.1 |
| UI-002 | 3.2 | Image directory inspection is partial | visual import preflight, content validation, local files API | Wizard shows path/list metadata but lacks pixel-validation report and responsive thumbnail gallery | P1 | Reuse preflight; include invalid/duplicate counts, natural ordering and thumbnail view; fixture hundreds of files | 3.5.1 |
| UI-003 | 3.2 | Batch item editing is partial; manifest import remains missing | batch parsing, per-job config schema, directory preflight | Folder import now supports selection and topic/language/duration/output overrides; the UI cannot load JSON/CSV manifest files yet | P1 | Selection/edit regression test passes; add manifest picker + preview and JSON/CSV fixtures | 3.5.2 |
| UI-004 | 3.2 | Presentation controls partial | VideoTemplateStore, config schema, existing renderer | Wizard does not expose supported audio/subtitle/template presentation overrides | P1 | Bind only settings accepted by selected template; inspect resolved config before submit | 3.5.1 |
| UI-005 | 3.3 | Approval history missing as first-class UI | approval service and artifact versions | Historical decision list, notes and approved-version identity are not shown | P1 | Persist decisions through application service; test restart and no approval carry-forward | 3.5.1 |
| UI-006 | 3.3 | Configuration impact preview missing | dependency planner, artifact registry | No pre-commit affected/stable artifact summary or usage estimate | P1 | Expose existing planner result before mutation; test selective invalidation | 3.5.1 |
| UI-007 | 3.3 | Stage regeneration controls missing | scheduler, planner and per-stage operations | Workspace lacks validated stage-specific regeneration action | P1 | Discover allowed stages from backend; keep previous artifacts and check dependencies/quotas | 3.5.1 |
| UI-008 | 3.3 | Persistent notification center missing | backend event stream | Events are transient toast/query invalidations, not durable read/unread notifications | P2 | SQLite notification history, dedupe, mark read/all-read, navigation; restart/API tests | 3.5.1 |
| UI-009 | 3.3 | Queue priority editing missing | persistent batch scheduler priority field | UI has no move/reorder controls or waiting-reason details | P2 | Add pending-only priority operations in existing scheduler and persist across restart | 3.5.1 |
| UI-010 | 3.4 | Rich script/audio workflows partial | creative studio services and DB | Section/hook/template editing, creator/voice profiles, teleprompter, batch operations absent | P2 | Integrate existing records, keep editor versions immutable; route/UI and local tests | 3.6 |
| UI-011 | 3.5 | Visual candidate compare/batch editing partial | ComfyUI generation, candidate reports/comparison HTML, prompt versions, read-only prompt version-history view | In-app candidate comparison/selection, bulk operations and persistent standalone visual job queue are still missing; historical prompt snapshots cannot be restored/edited | P2 | Reuse GPU lease and scheduler; expose the existing comparison data in-app and add persistent job state | 3.6 |
| UI-012 | 3.1–3.7 | Manual usability/accessibility/production scenarios open | Existing UI and mock/local tests | Vite proxy key `/api` also matched `/api.ts`, preventing React mount; narrowed to `/api/`, then verified dashboard, Timeline and YouTube routes. Full scenarios A–L remain open | P1 | Execute local scenarios and record exact artifacts/provider calls; validate edit, generation, approval and accessibility flows | 3.5.2 |
| UI-013 | 3.1–3.5 | UI state/recovery scenario not fully revalidated | persisted DB, SSE and React Query | Browser refresh/backend restart and duplicate submission scenarios were not repeated in this audit | P1 | Restart and browser test, verify server state remains authoritative | 3.5.1 |
| CFG-001 | 3.8 | Configuration Center covers only profiles and read-only provider/quota state | Existing registries/services plus new ProductionProfileStore | Full registry editing, inheritance provenance/reset, provider tests, diagnostics, configuration portability, backup/restore and impact analysis are missing | P1 | Add typed service/API operations and editor flows over existing registries; validate scenario matrix A–N | 3.8 |
| CFG-002 | 3.8 | No safe user-entered credential vault | Current environment credential resolver | Writing credentials to SQLite/project files would expose secrets; no OS credential adapter is installed | P1 | Select and validate a platform-protected credential store with write-only API, secret redaction and backup/export exclusion | 3.8 |
| CFG-003 | 3.8 | Production Profiles are not connected to persistent batch creation | New Project wizard pins a project snapshot | Batch defaults and item overrides do not resolve or pin profile revisions | P1 | Add profile ID/version to batch defaults, resolve once at batch creation, persist snapshots and add restart/override tests | 3.8 |
| REL-001 | 3.9 | Beta release readiness is not established | Existing implementation status and prior local validation | 3.8 is incomplete; primary-mode and package/recovery/security scenarios are not all rerun for current source | P1 | Complete 3.8, then execute the exact release gates and record artifact/test paths; keep release Blocked until all P0/P1 evidence is clear | 3.9 |

No external service, paid API or live ComfyUI request is authorized by this audit. Any unresolved issue that requires real provider/hardware/media access will remain explicitly blocked pending that local dependency.

## Phase 3.5.2 reconciliation notes

- Pexels video search/download is implemented in `src/production/phase2/pexels.ts`; four new mock tests cover the disabled path, orientation/metadata validation, approved local fixture download, FFprobe inspection, caching and license attribution. Live API validation remains blocked by the absent key.
- Visual candidate metadata and comparison/benchmark report services exist; candidate artifacts in `audio-to-video-test` were rechecked 7/7. The richer in-app compare/selection and persistent standalone generation queue are still missing.
- Historical owner-confirmed acceptance is recorded in `HUMAN_ACCEPTANCE_RECORD.md`; it does not close technical issues or assert a successful current browser render.
- Phase 3.6 adds validated, project-local timeline edits that the Remotion timeline stage consumes; coverage is 2 focused tests and no browser-rendered preview.
- Phase 3.7 adds an explicit-output UI over existing thumbnail/title/metadata stages; no generation request or publication action was made. Rich channel/profile/strategy/composition/metadata approval functions remain open.
