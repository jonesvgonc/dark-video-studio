# Presenter Studio user guide

## Create a presenter production

1. Open **Create project** and choose **Presenter Video Production**.
2. Select the presenter recording. The second video input is independent and optional.
3. Optionally select a script file and external presenter audio.
4. Choose a direction mode and default layout. For presenter-only output, use Presenter Fullscreen.
5. Set presenter size, mask and audio levels. Run preflight and inspect its local input validation.
6. Request a preview and review it before any final render.

The presenter recording supplies narration audio unless an external audio file is selected. Presenter video and presented-content playback use the existing local media and Remotion production path. Original media is not overwritten.

## Open Presenter Studio

Use the **Presenter Studio** item in the sidebar. Enter the path of a presenter production manifest and a project ID. Manifests written by the local presenter pipeline are saved as `presenter-production.json` in that production output directory.

Presenter Studio supports local source preview, playhead seeking, layout markers, overlay dragging, size and mask changes, keyboard direction recording, undo/redo, script command alignment and immutable direction revision save/list.

Direction revision save does not yet apply changes to an existing project's render configuration. Use the current project wizard and preview gate for rendering until selective re-render integration is completed.

## Local manifest example

```json
{
  "mode": "presenter",
  "presenter": "presenter.mp4",
  "presentedContent": "screen-recording.mp4",
  "script": "script.txt",
  "directionMode": "fixed-layout",
  "fixedLayout": {
    "layout": "BottomRight",
    "overlay": {"shape": "circle", "size": 0.28},
    "presenterGain": 1,
    "mediaGain": 0.1
  },
  "mediaPlayback": "continuous",
  "durationPolicy": "presenter"
}
```

Paths in a local manifest resolve within that manifest's directory. Validate it first:

```powershell
npm run studio -- local-media validate --file 'D:\Videos\presenter-project\presenter.json'
```

Create an isolated preview project with a new ID:

```powershell
npm run studio -- local-media run --file 'D:\Videos\presenter-project\presenter.json' --project presenter-demo --topic 'Presenter demo'
```

The local-media command only creates the preview. The normal approval workflow governs final rendering.
