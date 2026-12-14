import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { formats, type Format } from "../model.ts";
import { makePackage, publicationCandidate, release, renderVideo, reviewFingerprint } from "./deliver.ts";
import { parseBrief } from "./editorial.ts";
import { readJson, root, treeFingerprint, workspace } from "./io.ts";
import { preparation, prepare, type Preparation } from "./pipeline.ts";
import { Store } from "./store.ts";
import { isPhase2, phaseMain } from "./phase2/cli.ts";

const help = `Dark Video Studio
  npm run studio -- prepare [--through <stage>]
  npm run studio -- preview [--format youtube|shorts]
  npm run studio -- release-assets [--format youtube|shorts]
  npm run studio -- review [render|publish] [--format youtube|shorts]
  npm run studio -- approve <render|publish> --reviewer <name> --fingerprint <digest>
  npm run studio -- render [--format youtube|shorts]
  npm run studio -- publish [--format youtube|shorts]
  npm run studio -- status

  Optional flags for all commands: --project <brief.json>, --tts <adapter>, --voice <voice>
  Preparation stages: ${preparation.join(", ")}
  The publish command creates an approved local package for manual upload.
  Phase 2 commands: project, pipeline, stage, scene, providers, render preview, render final.
  Run npm run studio -- project --help for the Phase 2 stage list.
`;

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean" },
      project: { type: "string", default: join(root, "projects/voyager.json") },
      format: { type: "string", default: "youtube" },
      through: { type: "string" },
      reviewer: { type: "string" },
      fingerprint: { type: "string" },
      tts: { type: "string" },
      voice: { type: "string" },
    },
  });
  const [command, action] = positionals;
  if (!command || command === "help" || values.help) {
    console.log(help);
    return;
  }
  if (!["prepare", "preview", "release-assets", "review", "approve", "render", "publish", "status"].includes(command)) {
    throw new Error("Unknown command " + command);
  }
  if (positionals.length > 2 || (action && command !== "review" && command !== "approve")) {
    throw new Error("Unexpected argument " + positionals.slice(1).join(" "));
  }
  if (values.through && (command !== "prepare" || !preparation.includes(values.through as Preparation))) {
    throw new Error("Use --through with prepare and one of " + preparation.join(", "));
  }
  if (!Object.hasOwn(formats, values.format)) throw new Error("Unknown format " + values.format);
  if (values.tts && !values.voice) throw new Error("Supply --voice when overriding the TTS provider");
  const format = values.format as Format;
  const file = resolve(values.project);
  const brief = parseBrief(readJson(file));
  if (values.tts) brief.providers.tts = values.tts;
  if (values.voice) brief.providers.voice = values.voice;

  const revision = treeFingerprint(join(root, "src"));
  const store = new Store(join(workspace, ".studio", brief.id), revision);
  try {
    if (command === "status") {
      console.log(JSON.stringify(store.status(), null, 2));
      return;
    }
    if (command === "prepare") {
      const result = prepare(store, brief, dirname(file), values.through as Preparation | undefined, true);
      if (result) console.log(result.file);
      return;
    }
    const project = prepare(store, brief, dirname(file));
    if (!project) throw new Error("Preparation ended before a complete manifest");
    switch (command) {
      case "preview":
        console.log(renderVideo(store, project, format, revision, true).file);
        console.log("Review fingerprint: " + reviewFingerprint(project, format, revision));
        return;
      case "release-assets":
        console.log(JSON.stringify(makePackage(store, brief, project, format, revision), null, 2));
        return;
      case "review":
      case "approve": {
        if (action !== "render" && action !== "publish") throw new Error("Specify render or publish");
        const candidate = action === "publish" ? publicationCandidate(store, brief, project, format, revision) : null;
        const digest = candidate?.digest ?? reviewFingerprint(project, format, revision);
        if (command === "review") {
          console.log(JSON.stringify({ action, format, fingerprint: digest, files: candidate?.files ??
            { preview: join(dirname(project.file), format, "preview.mp4"), manifest: project.file } }, null, 2));
          return;
        }
        if (!values.reviewer?.trim() || values.fingerprint !== digest) {
          throw new Error("Approval requires --reviewer and the exact fingerprint from review " + action);
        }
        store.approve(action, format, digest, values.reviewer.trim());
        console.log("Recorded " + action + " approval for " + format + ": " + digest);
        return;
      }
      case "render":
        console.log(renderVideo(store, project, format, revision, false).file);
        return;
      case "publish":
        console.log(release(store, project, format, publicationCandidate(store, brief, project, format, revision)).directory);
    }
  } finally {
    store.close();
  }
}

try {
  if (isPhase2(process.argv.slice(2))) await phaseMain(process.argv.slice(2));
  else main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
