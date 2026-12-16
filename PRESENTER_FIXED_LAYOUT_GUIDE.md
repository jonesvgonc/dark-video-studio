# Presenter fixed-layout guide

Fixed Layout is intended for productions that use one composition throughout the recording. It does not require a script, AI direction or manual timeline authoring.

In the creation wizard, select a presenter video, optionally select a separate presented-content video, then choose the default layout and size. When no content video is supplied, the presenter layout resolves to Presenter Fullscreen.

Supported layouts include Presenter Fullscreen, Media Fullscreen, Bottom Right/Left, Top Right/Left, Center Right/Left, Top Center, Bottom Center, Split Screen, Picture-in-Picture and Custom Position. Legacy circular-left/right direction identifiers remain supported for old projects.

The overlay uses normalized coordinates, so position and size are based on the output canvas. The Remotion composition keeps the source video aspect ratio and clips the overlay to the canvas. The current wizard exposes size and mask; border, focal point, crop, shadow and detailed margins are available in the direction model but need additional UI controls.

Audio defaults are presenter narration at 100% and presented-content audio at 10%. Change media audio to 0 to mute it. If external presenter audio is supplied, the original presenter video's audio is not mixed as a second narration track.

For a local preview, use the standard `local-media validate` and `local-media run` commands documented in [PRESENTER_STUDIO_USER_GUIDE.md](PRESENTER_STUDIO_USER_GUIDE.md). Do not proceed to final rendering until the generated preview is explicitly approved.
