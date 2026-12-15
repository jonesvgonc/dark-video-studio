# Dark Video Studio — User Guide

This guide describes current local workflows. Phase 3.9 is in progress; it does not imply that every scenario has passed release acceptance. See [PHASE_3_9_STATUS.md](PHASE_3_9_STATUS.md) and [PHASE_3_9_TASK_MATRIX.md](PHASE_3_9_TASK_MATRIX.md) for verified scope and remaining gaps.

## Setup and launch

Use Node.js 24 or newer. Install project dependencies with `npm ci`. Install FFmpeg and FFprobe locally and make `ffmpeg` and `ffprobe` available on PATH. Install the local transcription runtime/model or TTS provider only if the chosen workflow needs it.

Copy `.env.example` to `.env` and configure only local settings needed for your work. Keep API keys in `.env` or an OS credential store; never paste them into project prompts, manifests, screenshots, logs or exported packages.

Start the local API and browser UI in separate PowerShell terminals from the repository directory:

```powershell
npm run ui:api
npm run ui:dev
```

Open the local URL printed by Vite. The production build can be checked with `npm run ui:build`. The CLI entry point is `npm run studio -- <command>`; see the command examples in [README.md](README.md).

## Configuration and providers

Open **Configurações** for local defaults, profiles, credentials, providers, registered models, local resources, storage, quotas and diagnostics. Provider/status screens report availability; they do not generate content unless you explicitly start a relevant operation. Model/workflow compatibility depends on the local provider and installed resources.

Google AI stays subject to `GOOGLE_AI_FREE_TIER_ONLY`, explicit free-tier confirmation, the approved exact model allowlist and persistent local quotas. A local estimate cannot see usage from other applications. A quota/configuration error is a pause/block condition; do not enable billing or bypass model/rate restrictions to resume.

Ollama, Piper, ComfyUI and Faster Whisper are local options when installed. ImportedAssetsOnly skips image-generation provider initialization; imported narration skips TTS. Pexels remains optional and disabled unless separately configured.

## Projects and production

Use **Nova produção** or `/create`. The wizard loads modes, output choices and immutable Production Profile versions from the application services. A selected profile snapshot is pinned when the project is created; later profile edits do not silently change it.

The CLI supports dry-run planning and resumable requests. For example, to inspect a local narration workflow without running providers:

```powershell
npm run studio -- production plan --project audio-demo --audio .\media\narration.mp3 --outputs preview-video
```

For a local preview using imported narration and images, use an authorized image directory and an ImportedAssetsOnly profile/policy:

```powershell
npm run studio -- production plan --project audio-demo --audio .\media\narration.mp3 --assets .\media\visual-manifest.json --outputs preview-video
npm run studio -- production run --project audio-demo --audio .\media\narration.mp3 --assets .\media\visual-manifest.json --outputs preview-video --progress
```

The imported audio and image sources are preserved. Inspect the preflight and output report before rendering. Use `production resume --project <id> --request <request-id>` after an interrupted request. The planner may need Faster Whisper, FFmpeg/FFprobe and Remotion for audio-driven video; it should not need TTS or image generation for ImportedAssetsOnly.

## Studios and artifacts

- **Script Studio:** import/edit scripts, use templates and export script formats; generation uses the selected provider only after an explicit operation.
- **Audio Studio:** import and inspect recorded audio, transcribe or create narration using the selected provider; source audio remains preserved.
- **Visual Studio:** import/manage assets, edit prompts and use the local visual provider when explicitly requested.
- **Visual Prompt Studio:** manage reusable prompts and project collections. Manual prompts are preserved as supplied unless enhancement is selected.
- **Timeline & Legendas:** edit project timing/subtitle data where a project is selected. Changes do not themselves publish or upload video.
- **Thumbnail & YouTube Studio:** prepare local thumbnail and metadata artifacts. Publication is not automatic.
- **Fila de produção:** review persistent jobs, waiting reasons, approvals, progress and recovery actions.

Artifacts carry origin and validation metadata. Reuse or export them through the project workspace and artifact catalog. Do not move or overwrite original user files to resolve a processing issue; create a separate derivative or use a new artifact version.

## Preview, final render and publication package

Review the preview and quality report before approving a final render. Render approvals are bound to the reviewed output fingerprint; changes to inputs require a new review. Final render and package/publication decisions are separate. `publish` in the CLI creates a local package for manual upload; it does not upload to YouTube. No automated channel publishing is supported in this milestone.

## Batch production, backup and diagnostics

Create a batch from the queue/import flow or documented CLI input. Defaults and job overrides are resolved and persisted when queued. A failed item should be retried or cancelled independently; a quota-paused job remains subject to the same project/model limits after restart.

Use Configuration Center → Storage for local backup and isolated restore operations. Review the selected backup and destination carefully; backups do not carry provider secrets. Configuration Center → Diagnostics provides redacted local diagnostics. Remote connectivity checks require explicit consent and may contact the selected provider; a diagnostics export does not contain API keys.

## Current limitations

The Phase 3.9 matrix lists workflows that remain under validation, including several cross-studio handoffs, batch UI scenarios, accessibility/localization, restore/recovery, and production modes A–H. Do not infer completion from a visible route or from unit tests alone. Keep FREE_ONLY enabled, require human approval for final render, and upload/publish manually.
# Local provider defaults and project creation

New projects use the defaults in Settings → General unless a production profile or project selection overrides them. The local defaults configured for this workspace are Ollama `gemma4:e4b`, ComfyUI FLUX.2 Klein 4B with `flux2-klein-4b@2`, and Piper `pt_BR-cadu-medium`.

In the project wizard, open the Presentation step to select the LLM and its model, the TTS provider and voice, or the ComfyUI model and workflow. Ollama models are discovered from the configured local endpoint. Groq and OpenRouter discovery requires an explicit click and configured credentials. Existing projects retain their saved settings.

Preflight and queued jobs use the same resolved provider configuration. The queue displays the stage error when a job fails. Jobs explicitly added without starting remain queued until started manually. After restarting the API, interrupted auto-start jobs can resume while paused jobs remain paused.
