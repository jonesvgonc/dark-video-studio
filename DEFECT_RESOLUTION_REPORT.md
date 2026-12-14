# Defect resolution report — Phase 3.9 checkpoint

Updated: 2026-12-12

## Resolved

| ID | Defect / root cause | Fix | Regression evidence |
|---|---|---|---|
| P39-DEF-01 | Preview output mapping targeted a non-Remotion result and could miss the actual preview artifact. | Mapped the preview target to the existing Remotion preview stage. | Current full-length preview exists and passes FFprobe; full tests/lint pass. |
| P39-DEF-02 | Metadata generated for generic audio scenes omitted chapters despite actual subtitle/audio timeline. | Added deterministic chapter generation from actual spoken scene/timeline timestamps; metadata stage version bumped to invalidate stale metadata safely. | `tests/standalone-generators.test.ts` asserts actual timestamp chapter data; 6/6 focused tests pass. Eight chapters exist in current metadata. |
| P39-DEF-03 | Export resume checkpoint included a mutable shared QC report; later QC writes changed its hash and caused valid final video re-rendering. | Reuse content-addressed final MP4 after validation; persist final QC separately as `final-quality-report.json`; map it to package `quality-report.json`. | `tests/phase2.test.ts` verifies packaged QC report and stage reuse; focused tests 2/2 pass. Package resume reached AwaitingApproval while reusing the final. |

## Open findings / acceptance gaps

- ComfyUI app-owned process lifecycle is not yet tested; generation was proven using the working D loopback service. Checkpoint provenance remains uncertain.
- Package export is held at the explicit owner approval gate; no upload occurred.
- Wider P1 workflow, security, persistence/restore, queue recovery and studio acceptance gaps are listed by stable ID in `PHASE_3_9_TASK_MATRIX.md`. These are not claimed resolved by the documentary or unit tests.
- Final QC has 101 warnings; this is disclosed in the documentary report and is not converted into a clean/no-warning claim.

## Regression

- `npm test`: 258 total, 257 passed, 0 failed, 1 opt-in Windows Credential Manager test skipped.
- `npm run lint`: passed (ESLint and TypeScript).
- Focused standalone-generator tests: 6/6 passed.
- Focused phase2 package/cache tests: 2/2 passed.
- `npm run ui:build`: passed earlier in this work increment; backend-only changes followed, with types checked by `npm run lint`.
