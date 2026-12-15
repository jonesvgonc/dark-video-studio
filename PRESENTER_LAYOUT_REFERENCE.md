# Presenter layout reference

| Layout | Presentation |
| --- | --- |
| PresenterFullscreen | Presenter fills the canvas |
| MediaFullscreen | Complementary media fills the canvas while narration continues |
| CircularOverlayRight | Media fills the canvas and a circular presenter appears on the right |
| CircularOverlayLeft | Media fills the canvas and a circular presenter appears on the left |
| SplitScreen | Presenter and media occupy opposite halves |
| PictureInPicture | Presenter appears in a configurable inset |

Overlay positions include the four corners and custom normalized `x` and `y`. Shape accepts `circle`, `rectangle` and `rounded`. Set `size`, `marginX`, `marginY`, `border`, `borderColor`, `borderWidth`, `radius`, `shadow`, `opacity`, `fit`, `focalX`, `focalY` and `zoom` as needed. Circular layouts enforce a circular mask.
