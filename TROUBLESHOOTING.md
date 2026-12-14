# Dark Video Studio — Troubleshooting

Use these checks without weakening local filesystem, credential, quota or approval protections. If a problem remains, retain the production report and request ID for diagnosis. Redact user media paths before sharing logs.

## Application startup

**API does not start:** verify Node.js 24+, run `npm ci`, confirm the terminal is in the repository directory and start `npm run ui:api`. Read the first server error. If the local port is already occupied, identify the existing process before changing ports; do not kill unrelated applications.

**Frontend cannot connect:** start `npm run ui:dev` in a second terminal. Use the URL printed by Vite and check that the API process is still running. Restart both local processes after changing Vite proxy or API environment settings.

**Workspace unavailable or database locked:** confirm the selected `DVS_WORKSPACE` directory exists and the current user can write to it. Close duplicate app/server instances using the same workspace, then retry. Do not delete SQLite files to clear a lock; use the application backup/restore flow and keep a copy first.

## Imports and local tools

**Import directory rejected:** use a directory allowed by the local file access service. The UI/API validates paths beneath approved local roots. Do not disable path validation; copy media to an approved working directory if needed, preserving the original.

**Audio is invalid:** verify the container with FFprobe and try one of WAV, MP3, M4A, AAC, FLAC or OGG. Keep the source unchanged. If a derivative is necessary, import it as a separate file and compare duration with the original.

**FFmpeg or FFprobe missing:** install them from a trusted source and add their `bin` directory to PATH, then open a new terminal and confirm `ffmpeg -version` and `ffprobe -version` work. Do not substitute an unverified executable.

**Faster Whisper unavailable/model missing:** verify the configured local runtime and that the required model is installed. Transcription may wait or fail if the model cannot load. Install/select a model explicitly; do not silently switch to a paid transcription service.

**Invalid image or manifest:** check that image paths resolve from the manifest directory, formats are supported, and manual timestamp ranges are valid and non-overlapping. Remove only the invalid entry or fix the manifest; imported originals are preserved.

**Subtitle characters look corrupted:** inspect the subtitle file encoding and language metadata. Export a new UTF-8 SRT/VTT artifact and verify accented Portuguese text in the preview. Do not overwrite the source subtitle or approve a render before review.

## Providers and quotas

**ComfyUI unavailable:** confirm the local service endpoint is reachable and the selected workflow is locally registered. Verify that the exact checkpoint, custom nodes and workflow inputs are installed. A structurally valid workflow may still fail against the runtime. Under ImportedAssetsOnly, use the imported media path instead of configuring ComfyUI.

**Missing ComfyUI checkpoint/custom nodes or invalid bindings:** inspect Configuration Center → Resources/Workflows and run the explicit local compatibility validation. Select an installed checkpoint and a compatible workflow revision. Do not download a large model automatically or retry a known-incompatible workflow indefinitely.

**Google API key/project missing:** configure `GOOGLE_AI_API_KEY` and project settings locally. The application reports presence without printing values. Never place a key in a project manifest or browser form.

**Free-tier confirmation or approved model missing:** check `GOOGLE_AI_FREE_TIER_ONLY=true`, the explicit user confirmation and exact approved model IDs. Confirmation must be based on the user's own billing review. Do not change confirmation automatically, enable billing or allow an unapproved/paid model to bypass the block.

**Google quota exhausted / HTTP 429:** keep the job in its quota waiting state and use queue resume after the provider window allows it. The app persists local usage, but cannot account for calls from outside applications; reconcile known external usage manually. Do not rotate keys or switch to paid providers as a workaround.

**Provider model invalid or unsupported:** check exact model ID and its supported capability in the local registry. Select an already approved compatible model explicitly; preserve the configured schema and TTS voice/model consistency.

## Media, rendering and recovery

**GPU memory exhausted:** reduce the local image-generation resolution or batch concurrency and retry only the affected asset. Keep other completed artifacts and never regenerate the whole project when a single image can be retried.

**Insufficient disk space:** inspect workspace storage and cache reports, back up important projects, then remove only cache entries exposed by the application's safe cleanup controls. Do not purge project exports or imported media as a first response.

**Render failure:** inspect the job stage, FFmpeg/Remotion diagnostics and production report. Confirm source media are readable and output paths are writable. Retry the failed stage after correcting its cause; retain previous previews/finals and do not bypass render approval.

**Interrupted production:** reopen the same workspace and use the persisted queue/project resume action or `npm run studio -- production resume --project <id> --request <request-id>`. Check the recorded stage and artifact hashes first. Completed, verified stages should be reused.

**Expected artifact missing:** inspect the project artifact catalog, generation report and stage status. A job marked complete is not sufficient proof of a file; verify the actual path and validation report before export or approval.

**Configuration bundle import failed:** review the preview's hash, destination ID, dependency plan and missing references. Resolve identifier conflicts explicitly and retry the validated import; do not edit the bundle hash or force an unreviewed overwrite.

## Escalation

Export redacted diagnostics from Configuration Center → Diagnostics and attach the project/request ID, stage name and non-sensitive error summary. Do not send API keys, private project IDs, raw narration or full local paths. The troubleshooting steps do not authorize remote provider checks; those require the explicit consent control.
