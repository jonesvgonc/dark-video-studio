import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApplicationServices } from "./src/production/phase2/application.ts";

const repairs = [
  { id: "vietnam-camera-operator", before: "build/public/generated/vietnam-war-qwen35-4b/media/159f7a2938d04a9feb4dc734005f4c0666e4345a72df92c87fd0e00fd0ce7822.png", model: "z", prompt: "Historically grounded documentary reconstruction of ordinary Vietnamese civilians along a rural road in the 1960s, modest period clothing, rice paddies, tropical trees and simple homes, eye-level medium-wide composition focused on the people, natural overcast light, no photographers, no modern equipment, no text." },
  { id: "vietnam-generic-aerial", before: "build/public/generated/vietnam-war-gemma4-e4b/media/1bb83ef436542407f750bb30e8148d74c1559cf837bc7e3bef69af329eef9c10.png", model: "flux", prompt: "Ground-level cinematic documentary reconstruction of a 1960s Southeast Asian rural landscape, a narrow road through tropical vegetation toward a small village, distant hills and humid haze, clear foreground focal point, historically plausible materials, no modern aircraft, no present-day city, no text." },
  { id: "brazil-wwii-pseudo-text", before: "build/public/generated/brasil-segunda-guerra-free-llm/media/0d0b541fa0bc4adfacdc5b327156c5a7d696578c65467488058fd90b44a43dd6.png", model: "flux", prompt: "Historical documentary reconstruction of Brazilian Expeditionary Force soldiers moving along a snow-covered road in northern Italy during World War II, 1944 period winter uniforms and equipment without readable insignia, mountain village in the distance, human-centered wide shot, subdued natural light, no documents, no lettering, no text." },
  { id: "gamedev-collage", before: "build/public/generated/audio-to-video-test/media/03f972f0afe86bb6208864fb26484fb39dcf173aded6dea207850bf2312cdfcc.png", model: "z", prompt: "A single coherent documentary photograph of an independent game developer working at a modest desk, one monitor showing a simple graybox game level, notebook and controller nearby, practical modern studio, over-the-shoulder medium composition with one clear focal subject, natural window light, realistic tools, no split panels, no collage, no neon, no readable text." },
  { id: "vietnam-modern-troops", before: "build/public/generated/vietnam-war-qwen35-4b/media/342913eba33aad1f301689b1ff4d04827a8d8b4211b56c1943b6cccd1dafc2b4.png", model: "flux", prompt: "Historically grounded 1960s Vietnam War documentary reconstruction, a small group of Vietnamese soldiers in period field clothing walking carefully along a tropical forest path, no identifiable unit insignia, no modern tactical gear, natural humid light, respectful non-graphic scene, cinematic medium-wide frame, no text." },
];
const models = {
  z: { key: "z-image-turbo-int8", modelId: "diffusion_models:z_image_turbo_int8_convrot.safetensors", workflowId: "z-image-turbo-int8", workflowVersion: 2, steps: 9 },
  flux: { key: "flux2-klein-4b", modelId: "diffusion_models:flux-2-klein-4b.safetensors", workflowId: "flux2-klein-4b", workflowVersion: 2, steps: 4 },
};
const output = resolve("out/benchmarks/comfyui-advanced-image-generation/repair-performance.jsonl");
mkdirSync(dirname(output), { recursive: true });
const app = createApplicationServices();
for (let index = 0; index < repairs.length; index += 1) {
  const repair = repairs[index];
  const model = models[repair.model];
  const started = Date.now();
  try {
    const result = await app.visualStudio.standalone.generate({ prompt: repair.prompt, modelId: model.modelId, workflowId: model.workflowId, workflowVersion: model.workflowVersion, qualityPresetId: "balanced", width: 768, height: 432, seed: 3101200 + index, steps: model.steps, cfg: 1, sampler: "euler", scheduler: "simple", bypassCache: true });
    const row = { repairId: repair.id, beforePath: resolve(repair.before), beforeModel: repair.id.startsWith("vietnam") ? "Stable Diffusion 1.5 / legacy" : "Stable Diffusion 1.5 / legacy", model: model.key, modelId: model.modelId, workflow: `${model.workflowId}@${model.workflowVersion}`, seed: 3101200 + index, width: 768, height: 432, prompt: repair.prompt, elapsedMs: Date.now() - started, status: result.status, ...(result.data?.path ? { afterPath: result.data.path } : {}), ...(result.data?.metadata ?? {}), warnings: result.warnings, blockingIssues: result.blockingIssues };
    appendFileSync(output, `${JSON.stringify(row)}\n`);
    console.log(JSON.stringify({ repairId: repair.id, status: result.status, elapsedMs: row.elapsedMs, afterPath: row.afterPath, blockingIssues: row.blockingIssues }));
  } catch (error) {
    const row = { repairId: repair.id, beforePath: resolve(repair.before), model: model.key, modelId: model.modelId, workflow: `${model.workflowId}@${model.workflowVersion}`, seed: 3101200 + index, prompt: repair.prompt, elapsedMs: Date.now() - started, status: "failed", error: error instanceof Error ? error.message : String(error) };
    appendFileSync(output, `${JSON.stringify(row)}\n`);
    console.error(JSON.stringify({ repairId: repair.id, status: "failed", elapsedMs: row.elapsedMs, error: row.error }));
  }
}
console.log(`Repair comparison data: ${output}`);
