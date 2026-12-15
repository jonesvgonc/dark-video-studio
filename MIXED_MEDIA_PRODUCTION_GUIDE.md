# Mixed media production

Use `mixed-continuous` for one uninterrupted recording over images and videos. The default video audio gain is 0.1. Image weights distribute the remaining frames without cumulative rounding. Use `mixed-segmented` for one recording per consecutive image group. Video sections retain their own audio and contain no narration. Use `images-to-video` to generate narration from supplied descriptions or authorized local vision analysis.

Create a manifest as in [MEDIA_MANIFEST_REFERENCE.md](MEDIA_MANIFEST_REFERENCE.md). From the project directory in PowerShell run `npm run studio -- local-media validate --file C:\media\production.json`, then `npm run studio -- local-media run --file C:\media\production.json --project my-local-video --topic "Meu vídeo"`. The run creates a new project and renders its preview. Existing projects must be resumed through the production commands. Final rendering follows the configured approval workflow.

The numbered directory inspection command is `npm run studio -- local-media sequence --directory C:\media`. Numeric prefixes sort numerically, duplicate numbers fail, and gaps are reported. Explicit manifest order takes precedence. Imported-only modes require no AI providers.

For recovery, retain the project configuration, `.studio` state, cached media and output directory. Resume the existing project after correcting missing inputs. Changing a source changes its content fingerprint. Preserve original files and review the new preview after edits.

Use `npm run studio -- local-media batch-plan --directory C:\media\batch` to inspect project directories. Each directory may contain a `production.json`, or exactly one narration and an `images` directory of numbered media. Use `npm run studio -- batch import-local-media --directory C:\media\batch` to enqueue independent jobs. Invalid directories are reported individually. Run the returned batch with the existing `batch run --batch <id>` command.
