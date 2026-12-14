# Phase 3.9 — Global Reconciliation Matrix

## Expanded execution state (owner prompt: Environment Recovery and Full Production)

Last checkpoint: 2026-12-12. The expanded Phase 3.9 prompt supersedes the former UI-only framing while preserving its evidence and all earlier task rows. C: originals and prior projects remain untouched. D: copied runtimes passed integrity and executable checks; the new documentary final passed QC and its local package awaits hash-bound approval.

| WP | Stable requirements | Evidence / current result | State |
|---|---|---|---|
| WP1 Environment audit and migration | P39-ENV-01..10: classify storage; create D:\Codex layout; copy owned runtimes; verify counts/bytes/hash and operation; process-scoped cache/temp paths; expose effective paths | All 8 source/destination file-count and byte-size pairs match; SD1.5 checkpoint SHA-256 matches; D Piper, Whisper and ComfyUI runtimes executed. Shared C executables/caches and original runtime trees preserved. No C-only DVS copies were proven safe to remove; reclaimed C storage remains 0. `ENVIRONMENT_MIGRATION_REPORT.md`. | Complete with removal deferred |
| WP2 ComfyUI recovery and validation | P39-COMFY-01..12: endpoint lifecycle, models/workflows, standalone and app generation | Stale Comfy Desktop path diagnosed; D copy serves loopback API. RTX 4060 / 8 GiB, ComfyUI 0.27.0, SD1.5. Direct, standalone app and documentary generations succeeded. Checkpoint provenance and app-owned start/stop handoff remain unverified. `COMFYUI_RECOVERY_REPORT.md`. | Partial: provider generation passed; lifecycle/provenance deferred |
| WP3 Local provider validation | P39-LOCAL-01..06: Piper, Faster Whisper, Remotion, FFmpeg, Ollama/local provider | Piper pt_BR-cadu-medium generated 628.27 s; Faster Whisper base CPU transcribed 95 segments/1,531 words; FFmpeg/FFprobe and Remotion produced the full-length preview. Ollama was unavailable and unused. | Complete for documentary path |
| WP4 Standalone studio validation | P39-STUDIO-01..11: script, audio, visual, prompts, subtitles, timeline, thumbnail, YouTube, configuration | Existing unit/browser evidence retained; fresh artifact-backed standalone studio tests not yet executed for this expanded request. | Open |
| WP5 Config and project workflow | P39-WORKFLOW-01..06: wizard/workspace, snapshots, providers/config safety | Existing UI route evidence retained; expanded guided flow and real artifact checks pending. | Open |
| WP6 Batch, queue and recovery | P39-QUEUE-01..05: multi-job, interruption, restart, selective retry | Existing persistent scheduler regression exists (restart and failure isolation tests); runtime restart/real output evidence pending. | Open |
| WP7 Security and data integrity | P39-SEC-01..08: roots, secrets, FREE_ONLY, process safety, project integrity | Current security regression baseline passed; runtime-root and actual-run audit pending. No keys printed, moved, or edited. | In progress |
| WP8 New documentary production | P39-DOC-01..22: new independent project, research, script, Piper, Whisper, storyboard, Comfy assets, subtitles, mix, timeline, thumbnail, metadata, package, QC and final MP4 | New project `brasil-segunda-guerra-phase39`; 18 traceable claims/5 areas; 1,537-word supplied script; Piper `pt_BR-cadu-medium` audio 628.267 s; Faster Whisper CPU `base`, 95 segments/1,531 words; 70 ComfyUI scene images plus 2 thumbnails; 70 scenes; 156 subtitle cues; v4 preview and 1080p H.264/AAC final exist and pass FFprobe/QC. Package request is `AwaitingApproval`; local export has not run. No upload. | Production artifacts complete; local package pending owner approval |
| WP9 Defect resolution and regressions | P39-DEF-01..05: classify, fix reusable defects, retest | Fixed preview-stage mapping, actual-timeline chapters, and final-render cache invalidation caused by mutable QC output. Regression tests cover chapter timing and package QC/reuse. `npm test`: 257 passed/0 failed/1 opt-in skipped; lint/TypeScript and UI build passed. See `DEFECT_RESOLUTION_REPORT.md`. | Fixes verified; broader acceptance gaps remain |
| WP10 Final acceptance/report | P39-REL-01..06: repo counts, reports, decision enum, owner acceptance split | Acceptance, full validation, production and defect reports now contain actual current evidence. 216 checked and 33 unchecked rows in `TASKS.md`; technical final QC passed, but package approval/export and multiple P1 acceptance gates remain. See `PHASE_3_9_ACCEPTANCE_REPORT.md`. | Blocked pending gates |

### Current resumable checkpoint

1. Final render and post-render QC are complete. Final: `D:\Codex\Validation\phase39-documentary\out\brasil-segunda-guerra-phase39\phase2\youtube\final-a7b9b04aedc50b4d.mp4`, SHA-256 `83C1237C3202779472D281BDD8538F91EFB35579050CF662B76E7E27906DFAA4`.
2. The existing package approval request is waiting on the owner for fingerprint `fb9bf050c7cc4b2e787f7419e4310027737a43a6ac076521484bb92e3924fafc`. On approval, export locally and verify package hashes/files; never upload.
3. Keep the source project and the new test project, all C/E originals and shared caches untouched. No C-only DVS copy was proven safe to remove; reclaimed C storage remains 0.
4. Update WP8/WP10 and final counts after package export or a declined approval. Release remains blocked while unresolved P1 task rows and required studio/recovery/security acceptance remain.

Updated: 2026-12-12. This matrix reconciles every unchecked `TASKS.md` row at Phase 3.9 start plus the release-readiness work in the Phase 3.9 brief. A row marked **Open** or **Deferred** is not accepted by prior milestone claims. “Automated baseline” means tests/lint/build only; it is not a substitute for a real production or human review.

## Gate summary

- **Release assessment:** `Blocked` for v0.9.0 Beta. No P0 is known from the current automated baseline, but multiple P1 workflow acceptance items remain open; end-to-end modes, recovery, backup/restore, security and artifact lifecycle are not fully evidenced.
- **Phase 3.8.1:** accepted with deferred external validation, per [PHASE_3_8_1_STATUS.md](PHASE_3_8_1_STATUS.md). FREE_ONLY remains in force; deferred billing reconciliation and live ComfyUI compatibility are not silently treated as passed.
- **Current regression:** `npm test` 257 passed / 0 failed / 1 opt-in Windows Credential Manager test skipped; `npm run lint` passed; `npm run ui:build` passed (2,309 modules; 615.11 kB JS, advisory). Selected UI routes were browser-checked in an empty temporary workspace; read-only route evidence is not workflow acceptance. Google made 4 failed LLM requests during the production attempt; actual usage 0, paid usage 0.
- **Working tree:** existing changes and untracked project artifacts are present. They were preserved; no reset or cleanup was run.

## Outstanding `TASKS.md` rows

| Stable ID | Original milestone / row | Requirement | Current evidence | Remaining action / acceptance evidence | Severity | Status |
|---|---|---|---|---|---|---|
| MVP-016 | MVP, line 16 | Verify/export missing final MP4s without overwriting | Earlier reports list phase outputs; this audit did not inventory every MVP export | Inventory expected formats, verify files and export only missing outputs | P2 | Open |
| P2-PEXELS-044 | Phase 2, line 44 | Validate live Pexels search/download | Pexels key unavailable; mocked acquisition coverage exists | External key/access required; keep Pexels optional and disabled by default | P3 | Deferred (external) |
| P2-GOOGLE-064 | Phase 2, line 64 | Enable Gemini in normal pipeline | Current UI smoke process disables Google; no live content call in this audit | User-controlled environment configuration; preserve FREE_ONLY and authorization | P2 | Deferred (authorization/config) |
| P2-TTS-071 | Phase 2, line 71 | Continuous 3/10 minute TTS through quota windows | Provider and quota tests exist; not exercised live here | Authorized sample-to-multiblock run; verify pause/resume and voice consistency | P2 | Open (live validation) |
| P2-WHISPER-072 | Phase 2, line 72 | Verify Faster Whisper word timing and selective cache regeneration | Local integration and prior project artifacts exist | Run comparative local fixture and verify untouched block hashes | P2 | Open |
| P2-TTS-074 | Phase 2, line 74 | Record selected default Gemini TTS voice | Project voice approval is recorded; global default not verified in this audit | Confirm and persist default without changing pinned project snapshots | P3 | Open |
| P2-GOOGLE-086 | Phase 2, line 86 | Restore current project ID/model allowlist | Historical credentials are not revalidated by this local UI audit | Redacted config validation when Google use is needed; never print values | P2 | Deferred (authorization/config) |
| P2-GOOGLE-096 | Phase 2, line 96 | Authorized minimal live text/TTS smoke test | Historical live model discovery and approved voice sample exist; no new call here | Only repeat with explicit current authorization; no paid usage | P2 | Deferred (live approval) |
| P2-APPROVAL-112 | Phase 2, line 112 | Review complete package and obtain final/package approvals | Existing hash-bound approval workflows and 3.8.1 rendered finals | Review only remaining identified projects/artifacts; record scoped approvals | P1 | Open (human) |
| P2-BRAZIL-125 | Phase 2, line 125 | Preserve and finish Brazil/FEB documentary | Research was validated (24 traceable claims); project still incomplete | Resume from next valid stage; do not recreate or mark complete without files | P2 | Open |
| P2-AUDIO-135 | Phase 2, line 135 | Real PT/EN recordings through transcription/subtitle/render | Audio-to-video implementation and prior completed local media artifact exist | Exercise separate PT and EN projects with outputs, review and timing checks | P2 | Open |
| P2-REGRESSION-188 | Phase 2, line 188 | Complete tests/lint/TS and verify zero TTS on repair | Current full suite/lint passed; TTS count for historical repair not freshly measured | Add/retain provider call assertion for relevant project repair | P2 | Open (scope-specific) |
| P32-BATCH-259 | Phase 3.2, line 259 | GUI batch item editing/selection/import | Persistent batch and import dialogs exist | Exercise batch edits, selected-item operations and manifest validation | P1 | Open |
| P32-PRESENTATION-260 | Phase 3.2, line 260 | Conditional audio/subtitle/presentation presets | Studios and wizard exist | Verify mode-dependent required/optional fields and pinned config | P1 | Open |
| P32-IMAGES-261 | Phase 3.2, line 261 | Wizard image validation/gallery/order/duplicates/manifest | Visual import and directory services exist | Browser acceptance with fixture directory and malformed/duplicate files | P1 | Open |
| P32-SCENARIOS-262 | Phase 3.2, line 262 | Complete scenarios A–E, ImportedAssetsOnly zero ComfyUI/TTS | Planner tests cover provider omission; browser read-only checks only | Run scenarios using local fixtures and assert no provider initialization + artifact paths | P1 | Open |
| P33-APPROVALS-273 | Phase 3.3, line 273 | Approval history, impact, regen, notifications, priority | Approval/event and impact primitives exist | Verify integrated UI and persisted behavior for each operation | P1 | Open |
| P34-STUDIOS-283 | Phase 3.4, line 283 | Section editing, voice UI, teleprompter, batch studio, accessibility | Script/audio studio routes exist | Implement actual missing editor operations and keyboard/accessibility acceptance | P1 | Open |
| P35-VISUAL-294 | Phase 3.5, line 294 | Candidate history/compare, bulk ops, persistent jobs | Prompt history, library, generation and queue views exist | Confirm side-by-side candidate lifecycle and durable bulk job operations | P1 | Open |
| P35-COMFY-295 | Phase 3.5, line 295 | Batch/directory visuals, benchmarks, Comfy/browser/a11y A–J | Offline workflow mocks; live ComfyUI deferred in 3.8.1 | Local fixture/browser scenarios; live checkpoint compatibility only when available | P1 | Open (partially external) |
| P352-DEBT-302 | Phase 3.5.2, line 302 | Close actionable P1 UI debt | Audit/debt docs exist; no complete current debt reconciliation yet | Reclassify every item against current source/tests and close proven fixes | P1 | Open |
| P352-RECONCILE-307 | Phase 3.5.2, line 307 | Separate manual acceptance from technical proof | Human acceptance and status files exist | Reconcile contradictions and retain dated/scoped evidence only | P1 | Open |
| P352-EXPORT-310 | Phase 3.5.2, line 310 | Verify exports and complete local UI scenarios | Historical completed local render exists; partial browser routes | Inventory files and complete applicable scenario outputs | P1 | Open |
| P36-TIMELINE-318 | Phase 3.6, line 318 | Playback/waveform/tracks/undo/restore/region/batch/a11y | Timeline editor exists | Verify each capability; implement missing features if not present | P1 | Open |
| P36-PREVIEW-319 | Phase 3.6, line 319 | Real edit-to-preview workflow | Route and editor render; no saved edit/preview evidenced | Local project edit → save → preview → review test with actual artifact | P1 | Open |
| P37-YOUTUBE-325 | Phase 3.7, line 325 | Channel/reference libraries, editable thumbnail layers/variants, publication tracking | Thumbnail/YouTube studio and channel profiles exist | Verify required editing, versioning, variants and tracking end-to-end | P1 | Open |
| P37-METADATA-326 | Phase 3.7, line 326 | Metadata editing/versioning/approval/accessibility/scenarios | Metadata generation exists; route opened previously | Exercise editing and approval without publishing; accessibility audit | P1 | Open |
| P38-REGISTRIES-338 | Phase 3.8, line 338 | Complete validated registries and dependency references | Shared registry manager, channel/creator/profile additions exist | Finish remaining provider-specific defaults/dependency views and acceptance | P1 | Open |
| P38-BATCH-PROFILE-339 | Phase 3.8, line 339 | Batch-level/per-item immutable profile integration | Resolver/schema accepts pinned profile snapshots | Display and verify at batch preflight and per-item override | P1 | Open |
| P38-INHERITANCE-340 | Phase 3.8, line 340 | Inheritance/reset/compare/impact across batch | Project impact/reset and service regression exist | Complete broader cross-field compare and batch acceptance | P1 | Open |
| P38-CONFIG-344 | Phase 3.8, line 344 | Model/provider/workflow/quality/resource/diagnostic management | Inventory, scheduler caps, scoped checks, backup, bundles exist | Reconcile open registry/provider scenarios; verify restore and impact end-to-end | P1 | Open |
| P39-START-357 | Phase 3.9, line 357 | Start authorized phase | Phase 3.8.1 is accepted; user requested resume | Record phase in progress and maintain explicit release gate | P3 | Complete |
| P39-AUDIT-358 | Phase 3.9, line 358 | Audit whole app, modes, data, security, performance | Full test baseline, source/docs scan, selected empty-workspace browser routes | Build matrix, run targeted regressions; mode and recovery evidence remain | P1 | In progress |
| P39-GATE-359 | Phase 3.9, line 359 | Docs, reconcile tasks, regressions/browser/checklist | Global matrix/status plus user and troubleshooting guides added; baseline automated and core routes verified | Finish product/documentation accuracy review; close P0/P1 and artifact-backed scenarios; final report later | P1 | In progress |

## Phase 3.9 audit workstreams

| ID | Workstream / scope | Evidence captured in this increment | Remaining coverage | Priority / status |
|---|---|---|---|---|
| R39-ARCH | Unified services, API contracts, DB and provider architecture | Reviewed repository instructions/docs, services, routes, provider modes, test baseline | Full migration/integrity, architecture boundary, scheduler duplication and production artifact audit | P1 / Open |
| R39-NAV | Shell and route integration | Browser confirmed dashboard, wizard, projects, Audio Studio, Visual Studio, Visual Prompt Studio, Timeline, subtitle alias, queue, providers, YouTube, Configuration Center, templates, profile deep link and not-found recovery; wizard mode choices loaded from service; shell shows 3.9 | Remaining deep aliases, responsive/accessibility/manual navigation pass | P2 / Partial |
| R39-DASH | Real dashboard metrics and filtered navigation | UI source maps cards to project/queue/provider views | Validate counts/filter query semantics against actual non-empty isolated fixture | P1 / Open |
| R39-MODES | Production modes A–H and dependency planner | Automated suite baseline passed; prior planner/provider tests exist | Each mode needs plan-vs-execution and expected artifact checks | P1 / Open |
| R39-STUDIOS | Standalone studios and cross-studio handoff | Studio routes/components and services present | Demonstrate transfers, cache reuse, no unexpected costly stages | P1 / Open |
| R39-QUEUE | Queue/batch/resources, pause/restart/failure recovery | Persistent stores/services and baseline tests exist | Force interruption, restart and isolated failure across independent jobs | P1 / Open |
| R39-ARTIFACTS | Registry/provenance/invalidation/export lifecycle | Artifact registry/service paths exist | Cross-studio immutable versions, restore and missing-file recovery | P1 / Open |
| R39-RENDER | Remotion/FFmpeg, approvals, packages and final QC | Phase 3.8.1 hash-bound finals and reports are verified; no new render here | Representative current path, aspect ratios, QC gates, package completeness | P1 / Open |
| R39-SECURITY | Credentials, FREE_ONLY, local API, filesystem roots | Existing security docs/tests; Google disabled in isolated UI; Error Boundary no longer displays raw exception text | Re-run threat tests, traversal/origin checks, secret redaction and consent invariants; force UI error and verify generic recovery | P0/P1 / Open |
| R39-DATA | SQLite migration, backup/restore, portability, user media | Backup services implemented; imports are user-preserved | DB integrity and restore into isolated store; project media portability | P1 / Open |
| R39-UX | Accessibility, localization, error/empty states, responsive | New focus rings, wrapping tabs, not-found page; selected browser route review | Keyboard-only scan, contrast/labels, PT/EN consistency, viewport suite | P2 / Partial |
| R39-PERF | Startup, shutdown, resource limits, frontend/backend performance | Existing service caps and current build output | Measure startup/render/profile limits and cleanup after interrupted jobs | P2 / Open |
| R39-ONBOARD | First-run, configuration-blocked states and recovery guidance | Existing config/diagnostics surfaces | Fresh-install walkthrough without credentials/providers and recovery messaging | P2 / Open |
| R39-DOCS | Release docs, user instructions and troubleshooting | AGENTS, architecture, roadmap, requirements, tasks, matrix/status, README, user guide, troubleshooting guide and debt/status reports updated | Walk every guide command and configuration path against a fresh install before release | P1 / Partial |

## Change/evidence log

- 2026-12-12: fixed route targeting for Visual Prompt Studio and subtitle alias; added centralized configuration deep-link aliases (templates, profiles, channels, models, workflows, hardware, quotas, diagnostics, backups); unknown routes now show recovery instead of silently rendering Dashboard; project status deep link and dashboard summary navigation are wired; footer identifies 3.9.
- 2026-12-12: created a new separate Brazil/FEB project; produced narration, transcription, 70 ComfyUI images, 156 subtitle cues, metadata, preview and QC-passing final MP4. Local package export is held at the exact approval fingerprint recorded above.
- 2026-12-12: deterministic metadata chapters now use actual timeline timestamps; package resume reuses verified final video and keeps mutable QC separate, avoiding redundant full re-renders.
- 2026-12-12: browser route pass opened the dashboard, wizard, core studios, queue, providers, YouTube and configuration in the isolated workspace. Provider UI reported Google disabled; no provider connectivity action was invoked.
- 2026-12-12: improved keyboard focus visibility and made configuration tabs wrap instead of requiring horizontal scroll; React Error Boundary now hides raw exception text and offers a reload action.
- Browser used the empty `%TEMP%\dvs-phase39-ui-validation` workspace. It contained 0 projects; no user production data was accessed or modified.
- No live provider request, paid usage, publication, project deletion, output replacement, release version bump or release tag occurred.

## Release gate

Keep status **Blocked** until every P0/P1 has a verified resolution or an explicit out-of-scope/deferred decision that does not compromise Beta, all required scenarios have artifact-backed evidence, and human-only review items are accurately labeled. Phase 4 remains out of scope. Proposed `v0.9.0 Beta` is a target only; package version remains unchanged.
