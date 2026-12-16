# Presenter media synchronization guide

The presenter video and presented-content video are separate source tracks. Source paths remain immutable; the production pipeline derives normalized assets for rendering.

The presenter input supports `videoOffsetSeconds`. The audio track supports `audioOffsetSeconds` when external audio is selected. Direction segments use `presenterSourceSeconds`; segment start/end values refer to the presenter source timeline, not the shortened or extended output timeline.

Media playback policies remain:

- `continuous`: media source time follows the presenter source timeline even while hidden.
- `pause-when-hidden`: media time advances only while that asset is shown.
- `explicit`: use an explicit media start offset per direction segment.

The current default for fixed screen-recording layout is continuous playback. Presenter narration continues while the presenter is visually hidden. Presented-content audio is independently mixed and defaults to 10%; set its gain to zero to mute.

When media duration is shorter than the selected presentation interval, current validation may block the render. End-with-presenter/content, longest-source, hold-last-frame and hide-after-end need additional explicit timeline behavior. Do not stretch, accelerate, loop or truncate source media to work around a mismatch.

Run `local-media validate` before production. Inspect source durations and offsets, then use the preview approval gate. Full offset and unequal-duration acceptance checks remain open in [PRESENTER_STUDIO_TASK_MATRIX.md](PRESENTER_STUDIO_TASK_MATRIX.md).
