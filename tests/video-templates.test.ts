import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "dvs-video-templates-"));
process.env.DVS_WORKSPACE = home;
const {VideoTemplateStore, videoTemplatePresets, resolveVideoTemplateWithOverrides} =
  await import("../src/production/phase2/video-templates.ts");
const {createProject, configPath} = await import("../src/production/phase2/config.ts");
const {createApplicationServices} = await import("../src/production/phase2/application.ts");

test("video templates persist immutable versions and support import/export/duplicate", () => {
  const db = join(home, "templates.sqlite");
  const store = new VideoTemplateStore(db);
  const base = store.create({...videoTemplatePresets[0]!, id:"test-presentation", name:"Test presentation"});
  const updated = store.update(base.id, {description:"A new presentation revision"});
  assert.equal(updated.version, 2);
  assert.equal(store.get(base.id, 1)?.description, base.description);
  assert.equal(store.get(base.id, 2)?.description, "A new presentation revision");
  assert.equal(store.duplicate(base.id, "test-presentation-copy", "Copy").version, 1);
  assert.equal(store.import({...base, id:"test-presentation-import", name:"Imported"}).version, 1);
  assert.equal(store.export(base.id, 1).version, 1);
  store.close();
});

test("CrazyDev preset is clean full-screen commentary with independent presentation layers disabled", () => {
  const template = videoTemplatePresets.find(({id}) => id === "crazydev-visual-commentary")!;
  assert.equal(template.layout, "full-screen-image");
  assert.equal(template.subtitlePolicy, "external-only");
  for (const layer of ["pictureInPicture", "secondaryImages", "onScreenTitles", "chapterHeadings", "lowerThirds",
    "informationalOverlays", "quotes", "statistics", "sourceReferences", "subtitles", "watermark", "logo",
    "introduction", "outro", "chapterScreens", "progressIndicator", "sceneCounter"] as const) {
    assert.equal(template.layers[layer], false, `${layer} must be disabled in clean commentary`);
  }
  assert.equal(template.layers.fullScreenVisuals, true);
});

test("template overrides are validated while preserving other nested presentation settings", () => {
  const resolved = resolveVideoTemplateWithOverrides("crazydev-visual-commentary", undefined, {
    camera: {intensity: .06}, transition: {type:"hard-cut", durationMs:0},
  });
  assert.equal(resolved.camera.intensity, .06);
  assert.equal(resolved.transition.type, "hard-cut");
  assert.equal(resolved.layers.onScreenTitles, false);
  assert.throws(() => resolveVideoTemplateWithOverrides("crazydev-visual-commentary", undefined,
    {camera:{intensity:1}}), /too big|maximum/i);
});

test("applying a video template pins its version and reports presentation-only invalidation", () => {
  createProject({id:"existing-audio-project", topic:"Existing recorded narration"}, home);
  const app = createApplicationServices();
  const result = app.project.applyVideoTemplate("existing-audio-project", "crazydev-visual-commentary");
  assert.equal(result.data?.pinnedVersion, "crazydev-visual-commentary@1");
  assert(result.data?.preservedInputs.includes("audio"));
  assert(result.data?.preservedInputs.includes("storyboard"));
  assert(result.data?.preservedInputs.includes("visual-assets"));
  assert.deepEqual(result.data?.invalidatedOutputs, ["timeline", "composition", "preview", "quality", "final", "production-package"]);
  const config = JSON.parse(readFileSync(configPath("existing-audio-project"), "utf8"));
  assert.deepEqual(config.videoTemplate, {templateId:"crazydev-visual-commentary", version:1, overrides:{}});
});
