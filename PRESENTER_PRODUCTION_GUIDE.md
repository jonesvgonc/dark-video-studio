# Presenter production guide

Place the manifest and source media in one directory. The manifest resolves relative paths within that directory. For example

```json
{
  "mode": "presenter",
  "presenter": "presenter.mp4",
  "externalAudio": "voice.wav",
  "audioOffsetSeconds": 0,
  "script": "script.txt",
  "subtitles": "captions.srt",
  "clips": [{"id": "slide", "path": "slide.png"}, {"id": "demo", "path": "demo.mp4"}],
  "direction": {
    "version": 1,
    "timeDomain": "presenterSourceSeconds",
    "segments": [{"start": 2, "end": 6, "layout": "CircularOverlayRight", "mediaId": "slide"}],
    "takeovers": [{"at": 6, "mediaId": "demo", "start": 1, "end": 3}]
  }
}
```

Omit `externalAudio` to use the presenter video's audio. The external track must cover the presenter source after the configured offset. Scripts in TXT, Markdown, DOCX and SRT are preserved as imported artifacts. Script annotations are removed from normalized reading text and are not spoken. The script does not replace recorded audio. Optional subtitles use presenter-source timestamps.

From the project directory run `npm run studio -- local-media validate --file C:\media\presenter.json`, followed by `npm run studio -- local-media run --file C:\media\presenter.json --project presenter-test --topic "Presenter test"`. Review the generated preview and use the existing project approval workflow before final rendering. A project identifier must be new for `local-media run`.

Use `npm run studio -- local-media direction-import --project presenter-test --file C:\media\direction.json` to save an immutable direction revision. The returned revision can be exported with `local-media direction-export --file <revision-file> --output <new-file>`. Apply the exported direction in the project manifest explicitly before rerendering.
