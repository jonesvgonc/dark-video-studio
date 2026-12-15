# Dark Video Studio

- Use semantic English translation keys for every new user-facing string and provide en-US, pt-BR, es-ES and fr-FR values. Run `npm run i18n:check` and review layouts after UI changes. Keep production content and identifiers independent of interface locale. See [the localization guide](INTERNATIONALIZATION_GUIDE.md).

- Use Node.js 24+, TypeScript, React, Remotion, FFmpeg and local SQLite.
- Read the relevant Remotion skills in `.agents/skills` before editing compositions.
- Preserve reviewed source URLs and claim references throughout the workflow.
- Require provenance and a verified usage grant for third-party media.
- Require independent human approvals for final render and publication.
- Run `npm run lint` and inspect both aspect ratios for visual changes.
- Keep generated media, state and exports out of Git.
- Validate each Phase 2 milestone with automated tests and record the result in TASKS.md.
- Route candidate or conflicting evidence to review and bind approvals to artifact fingerprints.
- Put reusable CLI/UI business operations in `src/production/phase2/application.ts`; presentation handlers should validate inputs and format service results, not duplicate planning or provider logic.
- Keep application responses and progress events typed and sanitized. Never include credential values, narration prompts or API keys in UI metadata, logs, events or exported project data.
- Use the existing dependency graph and stores from application services. Add new outputs as graph stages and typed service methods instead of building parallel workflows.
- Preserve SQLite pause/cancel/resume state and checkpoint-based recovery. Waiting for config, authorization, quota and provider availability are distinct outcomes.
- UI configuration choices should come from service metadata and existing registries; do not hardcode model, voice, template or provider lists in a future presentation layer.
- Record whether end-to-end checks use local providers, mocks or live external providers. Do not claim production artifacts exist unless the files were verified on disk.
- Script Studio and Audio Studio are application-service clients; keep SQLite/versioning, provider calls, audio analysis, and generation decisions in `src/production/phase2/creative-services.ts` and the production modules it reuses. Preserve imported sources and use new derivatives for processing.
- The current 3.4 increment and deferred acceptance cases are documented in `PHASE_3_4_STATUS.md`; do not mark the milestone complete until its manual scenarios are exercised.
- Record owner-confirmed historical human acceptance in `HUMAN_ACCEPTANCE_RECORD.md`, separate from tests, artifact existence, current browser behavior and provider verification. Never invent approval timestamps or evidence.
- Reconcile historical unchecked work in `PHASE_3_5_2_TASK_MATRIX.md`; retain concrete technical, credential, quota and hardware blockers in `TASKS.md`.
# Phase 3.2: Dashboard and production UI

The UI is a local client of the typed application services. Keep business rules in `src/production/phase2/application.ts`; add request/response contracts there and expose minimal routes from `src/ui/server.ts`. Protect loopback routes with existing Host/Origin checks and local roots. Do not place credentials in React state, drafts, logs, manifests or exports. Persist production work using the current BatchStore and production graph. Update UI API regression tests and the five project documents before claiming a milestone complete.

## Phase 3.3 monitoring guidance

Read project run state from the existing journal and queue state from `BatchStore`. Do not synthesize stage percentages, timing, hardware readings, or artifact previews. For artifact streaming, match registry IDs and resolve paths beneath the specific project's approved roots. Preserve loopback Host/Origin checks on mutation routes. Current phase scope and remaining validations are in [PHASE_3_3_STATUS.md](PHASE_3_3_STATUS.md).


## Phase 3.8.1 completion gate

Use [PHASE_3_8_1_TASK_MATRIX.md](PHASE_3_8_1_TASK_MATRIX.md) and [PHASE_3_8_1_STATUS.md](PHASE_3_8_1_STATUS.md) as the Phase 3.8.1 acceptance evidence. Phase 3.8.1 is accepted with deferred external validation and Phase 3.9 is authorized/in progress. Use [PHASE_3_9_TASK_MATRIX.md](PHASE_3_9_TASK_MATRIX.md) for current global reconciliation. Never create final renders for jobs in `AwaitingApproval`; keep technical validation, live-provider checks, billing evidence and owner approvals distinct in reports.
# Local media and presentation boundaries

Keep imported media immutable. Use the shared production graph and composition for local media. Treat internal scene metadata as editor-only. Preserve explicit approval gates and free-tier policies. Do not call external providers for imported-only production or run paid validation. Record actual render evidence and leave owner acceptance pending until explicitly given.
