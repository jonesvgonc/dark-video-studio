# Presenter direction schema

Direction documents contain `version: 1`, `timeDomain: "presenterSourceSeconds"`, `segments` and `takeovers`. Segment `start` and `end` are source seconds, with exclusive ends. Segments must not overlap. Each segment selects a layout and, except for PresenterFullscreen, a `mediaId` from the clips list.

`playback` accepts `continuous`, `pause-when-hidden` and `explicit`. Continuous follows source time, pause-when-hidden advances only while the asset is visible, and explicit uses `mediaStart` relative to the segment start. Video ranges must fit the source. `transition` accepts `cut` or `fade`, with `fadeSeconds` controlling overlay fade duration. `narrationGain` and `mediaGain` range from 0 to 2.

A takeover specifies `at`, `mediaId`, `start`, `end` and optional `gain`. It inserts the selected video range without advancing presenter source time. The optional `overlay` object controls shape, position, size, margins, border, shadow, opacity, fit, focal point and zoom. See [layout reference](PRESENTER_LAYOUT_REFERENCE.md).
