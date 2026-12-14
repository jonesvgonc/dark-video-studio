import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { readJson, workspace, writeJson } from "../io.ts";
import { Store } from "../store.ts";
import { configPath, getConfig, safeId } from "./config.ts";
import { findPexelsClips, pexelsLicense, pexelsSearch, pexelsSelection, stockFingerprint } from "./pexels.ts";

export async function stockCommand(
  action: "search" | "approve", project: string, rawScene: string, values: {
    format?: string; query?: string; video?: string; fingerprint?: string; reviewer?: string;
  },
) {
  const scene = safeId.parse(rawScene);
  const format = pexelsSelection.shape.format.parse(values.format ?? "youtube");
  const store = new Store(join(workspace, ".studio", project), "phase2");
  try {
    const config = getConfig(project);
    if (config.providers.stock !== "pexels") throw new Error("Select Pexels with providers use-pexels --project " + project);
    const output = join(workspace, "out", project, "phase2");
    const board = join(output, "storyboard.json");
    if (!existsSync(board) || !z.array(z.object({ id: safeId })).parse(readJson(board)).some(({ id }) => id === scene)) {
      throw new Error("Generate the storyboard and select an existing scene ID");
    }
    if (config.scenes[scene]?.media) throw new Error("This scene already has reviewed local media");
    const file = join(output, format, "stock", scene + ".json");
    if (action === "search") {
      if (!values.query?.trim()) throw new Error("Provide keywords with --query");
      const result = await findPexelsClips(values.query, format, scene);
      writeJson(file, result);
      return { ...result, license: pexelsLicense, report: file };
    }
    const reviewer = values.reviewer?.trim();
    const video = Number(values.video);
    const digest = values.fingerprint;
    if (!reviewer || !Number.isSafeInteger(video) || video < 1 || !digest?.match(/^[a-f0-9]{64}$/)) {
      throw new Error("Stock approval requires --video, --reviewer and the candidate's --fingerprint");
    }
    if (!existsSync(file)) throw new Error("Search Pexels for this scene and format before approving a candidate");
    const report = pexelsSearch.parse(readJson(file));
    const selected = report.candidates.find((item) => item.id === video && item.fingerprint === digest);
    if (!selected || report.scene !== scene || report.format !== format) throw new Error("No matching Pexels candidate in the current report");
    const selection = pexelsSelection.parse({ format, candidate: selected });
    if (stockFingerprint(scene, selection) !== digest) throw new Error("Pexels candidate changed. Search again and review the current result.");
    store.approve("stock", format, digest, reviewer);
    const state = config.scenes[scene] ?? { generation: 0 };
    config.scenes[scene] = { ...state, pexels: { ...state.pexels, [format]: selection.candidate } };
    writeJson(configPath(project), config);
    return { project, scene, format, video, reviewer, fingerprint: digest, approved: true };
  } finally { store.close(); }
}
