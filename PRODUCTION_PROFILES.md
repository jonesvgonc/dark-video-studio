# Production Profiles

Production Profiles are reusable versioned defaults for a type of production. Seven factory presets seed into `.studio/production-profiles.sqlite` when missing; users can edit, duplicate, archive, restore, export and import profiles through the Configuration Center at `/configuration?tab=profiles`.

## Current presets

- CrazyDev Visual Commentary
- Historical Documentary
- Imported Audio and Images
- Automated Faceless Video
- Script Only
- Thumbnail Only
- Short Form

Profile defaults are copied into the New Production wizard when selected. The user can adjust the project fields afterward. At preflight/project creation the backend verifies the profile and pins its exact version and JSON snapshot in the project configuration. Later profile edits do not modify that project.

In the Configuration Center, select a project and use **Salvar configuração do projeto como perfil** to create an independent reusable profile. It snapshots the supported production settings and pins referenced Video/Script/Subtitle templates, Voice Profile, Audio Processing Preset and Quality Preset versions. Missing registry dependencies block the operation. Saving a profile never changes the source project or copies its media/content. Projects without an explicit image quality choice resolve to `balanced@1`, matching the visual candidate generator's default.

Batch defaults and batch items can select `productionProfileId` and `productionProfileVersion`. The shared batch resolver applies that exact immutable profile before applying batch/item overrides, then pins the profile snapshot into each resolved project configuration. This supports JSON/CLI batch definitions and the application resolver; the graphical batch selector and profile display in audio-directory preflight are still pending.

Profiles may pin partial per-task Gemini text-model overrides in the immutable defaults snapshot. The editor lists only models classified free tier and explicitly present in the local approved-model allowlist; omitting a task uses the provider's configured default route. FREE_ONLY authorization, model allowlists and persistent quota checks still run at execution, so a profile never authorizes paid usage by itself. Profiles do not contain API keys. Provider choices remain subject to existing provider configuration. Direct final rendering still requires an explicit policy selection; presets default to preview approval or draft.

The Configuration Center includes historical profile comparison and a project-scoped before/after impact preview with affected artifacts and dependency IDs. Its project editor supports overrides for language, duration, FPS, visual source policy/order, Video and Script Template IDs, subtitle/audio presets, LLM/TTS/image/transcription provider choices, exact Voice Profile and Audio Processing Preset references, and per-task Gemini routes. Each supported field shows its inherited source and can be reset independently. Provider/model allowlists and references are validated by the existing services. Expanded editor browser acceptance, cross-field comparison, workspace/batch dependency views, explicit partial-default semantics and standalone Production Profile CLI CRUD operations remain open in [PHASE_3_8_1_TASK_MATRIX.md](PHASE_3_8_1_TASK_MATRIX.md).
