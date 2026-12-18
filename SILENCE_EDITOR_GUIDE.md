# Silence Editor

The Silence Editor is available from the Studio navigation at `/silence-editor`.

## Workflow

1. Choose narration audio or a complete video with an audio track.
2. Select a local file inside an authorized media root.
3. Set the maximum pause to keep. Pauses longer than this limit are listed for review. The default is 0.5 seconds.
4. Adjust the silence level in dB if needed. The default threshold is -40 dB.
5. Analyze the source, then select individual pauses or use **Remove all above limit**.
6. Preview and use the exported derivative under `.studio/silence-editor/exports`.

Silence is analyzed locally by FFmpeg. Video cuts are synchronized across picture and audio. A 40 ms edge margin is preserved around each cut to reduce the risk of clipping a word. The source file is hashed before editing and checked again before export. The original is never overwritten.

Audio exports are WAV. Video exports are MP4 with H.264 video and AAC audio. Source subtitles, chapters, and extra tracks are not carried into the edited copy; burned-in subtitles remain part of the picture. Review the export before using it in another project.

Analysis and export use asynchronous FFmpeg processes, so the local API can continue serving other requests during longer files. The current UI waits for each operation to finish and does not yet show frame-by-frame progress or offer cancellation.

The API routes are `POST /api/silence-editor/analyze` and `POST /api/silence-editor/remove`. The API must be restarted for these routes to load after an application code update.
