import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApplicationServices } from "./src/production/phase2/application.ts";

const concepts = [
  ["historical-rural", "A historically grounded rural Vietnamese village in the 1960s after rain, civilians in period clothing beside a dirt road, tropical vegetation and modest wooden homes, documentary reconstruction, eye-level wide composition, natural overcast light, no modern objects, no text."],
  ["historical-urban", "A 1960s Southeast Asian city street with period shopfronts, bicycles, pedestrians in era-appropriate civilian clothing, dense wires and humid afternoon light, historically grounded documentary reconstruction, street-level wide shot, no modern signage, no legible text."],
  ["civilian-portrait", "A thoughtful Vietnamese civilian in the 1960s, historically appropriate simple clothing, standing near a weathered village doorway, intimate medium portrait, soft natural window light, documentary realism, dignified and non-stereotyped, no text."],
  ["period-reconstruction", "A restrained historical documentary reconstruction of a small 1960s field clinic in Southeast Asia, two medical workers tending to a seated civilian, period supplies and clothing, compassionate human-centered composition, soft daylight, no graphic injury, no text."],
  ["jungle-landscape", "A humid Southeast Asian jungle path in the 1960s, dense layered tropical foliage, muddy ground, distant hills in mist, no combat, cinematic documentary establishing shot, natural diffused light, plausible vegetation, no modern objects, no text."],
  ["human-emotion", "A Vietnamese family in the 1960s quietly leaving a rural home with a small bundle, restrained emotion, period clothing and architecture, medium-wide documentary composition, subdued natural light, no violence, no text."],
  ["gamedev-studio", "A realistic independent game development studio in the present day, three developers reviewing a game build on monitors, practical desks and ordinary equipment, candid documentary photography, balanced composition, natural window light, screens show abstract non-legible shapes, no neon, no readable text."],
  ["gamedev-prototype", "A game designer testing a graybox level prototype on a monitor in a modest modern studio, visible paper notes and controller, over-the-shoulder medium shot, believable tools and lighting, screen contains simple gray geometric blocks, no fake code, no text."],
  ["fantasy-village", "A medieval fantasy village at dawn in a mountain valley, stone cottages, timber roofs, a few villagers beginning their day, coherent lived-in environment, cinematic illustrated realism, wide establishing composition, natural mist and warm light, no text."],
  ["fantasy-portrait", "A solitary fantasy traveler wearing practical weathered medieval clothing and a simple cloak, standing at the edge of an old forest, expressive human face, medium portrait, painterly cinematic realism, soft directional light, no armor excess, no text."],
  ["mystery-environment", "A quiet abandoned greenhouse at blue hour, fogged glass, overgrown plants and one open door, atmospheric mystery without horror clichés, deep layered composition, restrained natural light, cinematic realism, no people, no text."],
  ["thumbnail-composition", "A documentary thumbnail composition about how video games are made: one focused game developer in foreground looking toward a monitor with a vivid but believable prototype world, clear silhouette, strong subject separation, intentional empty space on the left for later typography, no letters or text."],
];
const models = [
  { key: "z-image-turbo-int8", modelId: "diffusion_models:z_image_turbo_int8_convrot.safetensors", workflowId: "z-image-turbo-int8", workflowVersion: 2, steps: 9, cfg: 1 },
  { key: "flux2-klein-4b", modelId: "diffusion_models:flux-2-klein-4b.safetensors", workflowId: "flux2-klein-4b", workflowVersion: 2, steps: 4, cfg: 1 },
];
const output = resolve("out/benchmarks/comfyui-advanced-image-generation/generation-performance.jsonl");
mkdirSync(dirname(output), { recursive: true });
const app = createApplicationServices();
for (const model of models) {
  for (let index = 0; index < concepts.length; index += 1) {
    const [concept, prompt] = concepts[index];
    const seed = 3101100 + index;
    const started = Date.now();
    try {
      const result = await app.visualStudio.standalone.generate({
        prompt, modelId: model.modelId, workflowId: model.workflowId,
        workflowVersion: model.workflowVersion, qualityPresetId: "balanced",
        width: 768, height: 432, seed, steps: model.steps, cfg: model.cfg,
        sampler: "euler", scheduler: "simple", bypassCache: true,
      });
      const row = { concept, model: model.key, modelId: model.modelId, workflow: `${model.workflowId}@${model.workflowVersion}`, seed, width: 768, height: 432, requestedSteps: model.steps, prompt, elapsedMs: Date.now() - started, status: result.status, ...(result.data?.path ? { path: result.data.path } : {}), ...(result.data?.metadata ?? {}), warnings: result.warnings, blockingIssues: result.blockingIssues };
      appendFileSync(output, `${JSON.stringify(row)}\n`);
      console.log(JSON.stringify({ concept, model: model.key, status: result.status, elapsedMs: row.elapsedMs, path: row.path, blockingIssues: row.blockingIssues }));
    } catch (error) {
      const row = { concept, model: model.key, modelId: model.modelId, workflow: `${model.workflowId}@${model.workflowVersion}`, seed, width: 768, height: 432, requestedSteps: model.steps, prompt, elapsedMs: Date.now() - started, status: "failed", error: error instanceof Error ? error.message : String(error) };
      appendFileSync(output, `${JSON.stringify(row)}\n`);
      console.error(JSON.stringify({ concept, model: model.key, status: "failed", elapsedMs: row.elapsedMs, error: row.error }));
    }
  }
}
console.log(`Benchmark data: ${output}`);
