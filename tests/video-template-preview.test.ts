import assert from "node:assert/strict";
import { test } from "node:test";
import { videoTemplatePresets } from "../src/production/phase2/video-templates.ts";
import { buildVideoTemplatePreview } from "../src/ui/video-template-preview.ts";

test("video template preview reflects the real preset dimensions and presentation settings", () => {
  const preview = buildVideoTemplatePreview(videoTemplatePresets.find(({id}) => id === "short-form")!);
  assert.equal(preview.width, 1080);
  assert.equal(preview.height, 1920);
  assert.equal(preview.aspectRatio, "9:16");
  assert.equal(preview.frameRate, 30);
  assert.equal(preview.pacingSeconds, 4);
  assert.equal(preview.fit, "cover");
  assert.equal(preview.safeAreaPercent, 9);
  assert.equal(preview.cameraEnabled, true);
  assert(!preview.visibleElements.includes("Título"));
  assert(preview.visibleElements.includes("Legenda"));
});

test("clean commentary preview reflects disabled overlays and configured camera and transition", () => {
  const template = videoTemplatePresets.find(({id}) => id === "crazydev-visual-commentary")!;
  const preview = buildVideoTemplatePreview({...template, camera: {...template.camera, enabled: false},
    transition: {...template.transition, type: "hard-cut", durationMs: 0}});
  assert.equal(preview.layout, "full-screen-image");
  assert.equal(preview.cameraEnabled, false);
  assert.equal(preview.transitionType, "hard-cut");
  assert.equal(preview.transitionDurationMs, 0);
  assert.deepEqual(preview.visibleElements, []);
});

test("preview derives split layout, contain fitting and enabled presentation layers from saved data", () => {
  const preview = buildVideoTemplatePreview({defaultResolution: {width: 1920, height: 1080}, defaultAspectRatio: "16:9",
    layout: "split-screen", image: {fit: "contain", safeAreaPercent: 7, backgroundColor: "#102030"}, frameRate: 60,
    camera: {enabled: true, movement: "rotate"}, transition: {type: "dissolve", durationMs: 700},
    visualPacing: {averageSeconds: 11}, subtitlePolicy: "burned-in",
    layers: {onScreenTitles: true, chapterHeadings: true, subtitles: true, pictureInPicture: true, secondaryImages: true, watermark: true}});
  assert.equal(preview.layout, "split-screen");
  assert.equal(preview.fit, "contain");
  assert.equal(preview.backgroundColor, "#102030");
  assert.equal(preview.safeAreaPercent, 7);
  assert.equal(preview.frameRate, 60);
  assert.equal(preview.cameraMovement, "rotate");
  assert.equal(preview.transitionType, "dissolve");
  assert.equal(preview.pacingSeconds, 11);
  assert.deepEqual(preview.visibleElements, ["Título", "Capítulo", "Legenda", "Picture-in-picture", "Imagem secundária", "Marca d’água"]);
});
