import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "dvs-flexible-"));
process.env.DVS_WORKSPACE = home;
const {createProject} = await import("../src/production/phase2/config.ts");
const {planProduction} = await import("../src/production/phase2/planning.ts");
const {affectedArtifactTypes, availableArtifactTypes, importUserArtifact, readArtifactRegistry, syncProjectArtifacts, writeArtifactRegistry} =
  await import("../src/production/phase2/artifacts.ts");
const {context, registry, generatedScriptLengthBlocker, scriptProvenanceNote} = await import("../src/production/phase2/graph.ts");
const {Store} = await import("../src/production/store.ts");
const {Journal, execute} = await import("../src/production/phase2/runner.ts");
const {hashFile, publicDir} = await import("../src/production/io.ts");

const config = createProject({id: "flexible-fixture", topic: "História para testar", duration: 60,
  providers: {tts: "espeak"}}, home).config;
const inputDirectory = join(home, "inputs");
mkdirSync(inputDirectory, {recursive: true});
const scriptFile = join(inputDirectory, "script.md");
const audioFile = join(inputDirectory, "narration.wav");
const storyboardFile = join(inputDirectory, "storyboard.json");
writeFileSync(scriptFile, "# História para testar\n\nTexto fornecido pelo usuário.");
writeFileSync(audioFile, "audio placeholder for planning only");
writeFileSync(storyboardFile, "[]");

test("generated scripts respect target duration while imported narration and correct provenance stay intact",()=>{
  const shortGenerated={origin:"generated" as const,durationAssessment:{targetSeconds:600,estimatedSeconds:219,recommendShorterVideo:true}};
  assert.match(generatedScriptLengthBlocker(shortGenerated)??"",/219s for a 600s target/u);
  assert.equal(generatedScriptLengthBlocker({...shortGenerated,origin:"user-provided"}),undefined);
  assert.equal(generatedScriptLengthBlocker({...shortGenerated,durationAssessment:{...shortGenerated.durationAssessment,
    estimatedSeconds:470,recommendShorterVideo:false}}),undefined);
  assert.equal(scriptProvenanceNote("generated"),undefined);
  assert.match(scriptProvenanceNote("transcribed-audio")??"",/user-provided narration audio/u);
});

test("dry-run maps idea-to-preview to the existing production graph", () => {
  const researchOnly = planProduction(config, ["research"]);
  assert.deepEqual(researchOnly.requiredStages, ["initialize", "research", "research-validation"]);

  const plan = planProduction(config, ["preview-video"]);
  assert.equal(plan.dryRun, true);
  assert(plan.requiredStages.includes("research"));
  assert(plan.requiredStages.includes("script"));
  assert(plan.requiredStages.includes("storyboard"));
  assert(plan.requiredStages.includes("narration"));
  assert(plan.requiredStages.includes("preview"));
  assert(plan.approvalCheckpoints.length === 0);
});

test("direct-final authorization removes preview and approval stages only for that project", () => {
  const direct = createProject({id:"direct-final-fixture",topic:"Imported narration video",duration:60,
    renderAuthorization:"authorized-direct-final",providers:{tts:"piper"}},home).config;
  const standard = createProject({id:"standard-approval-fixture",topic:"Imported narration video",duration:60},home).config;
  const directPlan = planProduction(direct,["final-video"],{audio:audioFile,imageDirectories:[inputDirectory]});
  assert(!directPlan.requiredStages.includes("preview"));
  assert(!directPlan.requiredStages.includes("approval"));
  assert.equal(directPlan.approvalCheckpoints.length,0);
  assert.deepEqual(registry.final.deps instanceof Function ? registry.final.deps({config:direct} as never) : registry.final.deps,
    ["quality","composition"]);
  assert.deepEqual(registry.final.deps instanceof Function ? registry.final.deps({config:standard} as never) : registry.final.deps,
    ["approval","composition"]);
  const standardPlan = planProduction(standard,["final-video"],{audio:audioFile,imageDirectories:[inputDirectory]});
  assert(standardPlan.requiredStages.includes("preview"));
  assert(standardPlan.approvalCheckpoints.includes("Human approval before final rendering"));
  const requestedPreview = planProduction(direct,["preview-video"],{audio:audioFile,imageDirectories:[inputDirectory]});
  assert(requestedPreview.requiredStages.includes("preview"), "preview-video must execute Remotion preview rendering even when direct-final policy is selected");
  assert(!requestedPreview.requiredStages.includes("final"), "preview-video must not render the final MP4");
});

test("script-only, audio-only, storyboard-only and thumbnail-only plans stay minimal", () => {
  const scriptOnly = planProduction(config, ["script"], {script: scriptFile});
  assert.deepEqual(scriptOnly.requiredStages, ["script"]);
  assert(!scriptOnly.requiredProviders.includes("gemini"));

  const audioOnly = planProduction(config, ["narration-audio"], {audio: audioFile});
  assert(audioOnly.requiredStages.includes("audio-import"));
  assert(audioOnly.requiredStages.includes("transcription"));
  assert(audioOnly.requiredStages.includes("alignment"));
  assert(audioOnly.requiredStages.includes("script"));
  assert(!audioOnly.requiredStages.includes("storyboard"));
  assert(audioOnly.requiredStages.includes("narration"));
  assert(!audioOnly.requiredStages.includes("research"));
  assert(audioOnly.requiredProviders.includes("Faster Whisper"));
  assert(audioOnly.requiredProviders.includes("FFmpeg"));
  assert(!audioOnly.requiredProviders.includes("espeak"));
  assert(!audioOnly.estimatedApiUsage.some(({provider}) => provider.startsWith("google-gemini-tts")));

  const authoredAudio = planProduction(config, ["preview-video"], {script: scriptFile, audio: audioFile});
  assert(authoredAudio.requiredStages.includes("script"));
  assert(authoredAudio.requiredStages.includes("narration"));
  assert(!authoredAudio.requiredProviders.includes("gemini"));
  assert(!authoredAudio.estimatedApiUsage.some(({provider}) => provider.startsWith("google-gemini")));

  const userScriptPackage = planProduction(config, ["production-package"], {script: scriptFile});
  assert(!userScriptPackage.requiredStages.includes("research"));
  assert(!userScriptPackage.requiredStages.includes("research-validation"));
  assert(userScriptPackage.approvalCheckpoints.length === 2);

  const storyboardOnly = planProduction(config, ["storyboard"], {storyboard: storyboardFile});
  assert.deepEqual(storyboardOnly.requiredStages, ["storyboard"]);

  const thumbnailOnly = planProduction(config, ["thumbnail"]);
  assert.deepEqual(thumbnailOnly.requiredStages, ["thumbnail"]);
  assert.deepEqual(thumbnailOnly.requiredProviders, ["Remotion", config.providers.image]);

  const voiceoverOnly = planProduction(config, ["narration-audio"], {script: scriptFile});
  assert(voiceoverOnly.requiredStages.includes("narration"));
  assert(!voiceoverOnly.requiredStages.includes("storyboard"));
  assert(!voiceoverOnly.requiredStages.includes("assets"));
  assert(!voiceoverOnly.requiredStages.includes("metadata"));
});

test("script-only, storyboard-only and supplied visual assets execute through existing stages", async () => {
  const scriptProject = createProject({id: "script-only-execution", topic: config.topic, duration: 60,
    inputs: {script: scriptFile}, providers: {llm: "gemini", tts: "espeak"}}, home).config;
  const storyboardSource = join(inputDirectory, "storyboard-valid.json");
  writeFileSync(storyboardSource, JSON.stringify([{id: "opening", heading: "Abertura", narration: ["Cena existente."],
    sourceIds: [], claimIds: []}]));
  const storyboardProject = createProject({id: "storyboard-only-execution", topic: config.topic, duration: 60,
    inputs: {storyboard: storyboardSource}}, home).config;
  const visualPath = join(publicDir, "images", "imported-test.png");
  mkdirSync(join(publicDir, "images"), {recursive: true});
  writeFileSync(visualPath, "verified local image bytes");
  const assetManifest = join(inputDirectory, "assets-valid.json");
  writeFileSync(assetManifest, JSON.stringify({assets: [{id: "local-visual", kind: "image", path: "images/imported-test.png",
    provider: "user", sha256: hashFile(visualPath), rights: {kind: "original", owner: "user", basis: "user-provided local asset"}}],
    byScene: {opening: {ids: ["local-visual"], concepts: false}}, generatedImages: 0, reusedAssets: 1}));
  const assetsProject = createProject({id: "visual-assets-only-execution", topic: config.topic, duration: 60,
    inputs: {visualAssets: assetManifest}}, home).config;
  const thumbnailProject = createProject({id: "thumbnail-only-execution", topic: config.topic, duration: 60}, home).config;
  const run = async (project: typeof config, target: "script" | "storyboard" | "assets" | "thumbnail") => {
    const store = new Store(join(home, ".studio", project.id), "flexible-test");
    const journal = new Journal(join(home, ".studio", project.id, "phase2", "journal.sqlite"));
    try { return await execute(journal, registry, context(project, store, "youtube", journal), target, {format: "youtube"}); }
    finally { journal.close(); store.close(); }
  };
  const scriptRun = await run(scriptProject, "script");
  assert.equal(scriptRun.state, "Completed");
  assert(scriptRun.artifact.files?.some((file) => file.endsWith("script.md")));
  assert.equal((scriptRun.artifact.value as {origin?: string}).origin, "user-provided");
  const storyboardRun = await run(storyboardProject, "storyboard");
  assert.equal(storyboardRun.state, "Completed");
  assert.deepEqual((storyboardRun.artifact.value as {id: string}[]).map(({id}) => id), ["opening"]);
  const assetsRun = await run(assetsProject, "assets");
  assert.equal(assetsRun.state, "Completed");
  assert.equal((assetsRun.artifact.value as {assets: unknown[]}).assets.length, 1);
  const thumbnailRun = await run(thumbnailProject, "thumbnail");
  assert.equal(thumbnailRun.state, "Completed", "message" in thumbnailRun ? thumbnailRun.message : JSON.stringify(thumbnailRun));
  assert.equal(thumbnailRun.artifact.files?.length, 3);
});

test("multiple targets deduplicate stages and a changed script invalidates prior descendants", () => {
  const plan = planProduction(config, ["thumbnail", "preview-video", "narration-audio", "thumbnail"], {script: scriptFile},
    ["script", "storyboard", "visual-assets", "narration-audio", "subtitles"]);
  assert.equal(plan.requestedOutputs.length, 3);
  assert(plan.requiredStages.includes("script"));
  assert(plan.requiredStages.includes("storyboard"));
  assert(plan.requiredStages.includes("narration"));
  assert(plan.skippedStages.every(({stage}) => !["script", "storyboard", "assets", "narration"].includes(stage)));
  assert.deepEqual(affectedArtifactTypes("visual-assets"), ["timeline", "preview-video", "final-video", "production-package", "quality-report"]);
  assert.deepEqual(affectedArtifactTypes("script"), ["storyboard", "visual-prompts", "visual-assets", "timeline", "preview-video",
    "final-video", "production-package", "quality-report", "narration-audio", "subtitles", "youtube-titles", "youtube-metadata"]);
  assert.deepEqual(affectedArtifactTypes("thumbnail"), ["production-package"]);
  assert.deepEqual(affectedArtifactTypes("narration-audio"), ["subtitles", "timeline", "preview-video", "final-video", "production-package", "quality-report"]);
  assert(affectedArtifactTypes("source-audio").includes("transcription"));
});

test("planning can discover valid legacy outputs before a registry exists", () => {
  const output = join(home, "out", config.id, "phase2");
  mkdirSync(output, {recursive: true});
  writeFileSync(join(output, "script.md"), "Existing reviewed project script.");
  writeFileSync(join(output, "manifest.json"), "{}\n");
  const available = availableArtifactTypes(config.id);
  assert(available.includes("script"));
  assert(available.includes("timeline"));
});

test("artifact registry discovers versioned final MP4 outputs for direct-final projects", () => {
  const {config: direct} = createProject({id:"dynamic-final-artifact",topic:"Local final video",
    renderAuthorization:"authorized-direct-final"},home);
  const output = join(home,"out",direct.id,"phase2");
  const formatOutput = join(output,"youtube");
  mkdirSync(formatOutput,{recursive:true});
  const finalFile = join(formatOutput,"final-a1b2c3d4.mp4");
  writeFileSync(finalFile,"fixture video bytes");
  const registry = syncProjectArtifacts(direct.id,"youtube");
  const finalArtifact = registry.artifacts.find(({type})=>type==="final-video");
  assert.equal(finalArtifact?.path,finalFile);
  assert.equal(availableArtifactTypes(direct.id).includes("final-video"),true);
});

test("artifact import preserves the source file and stales only generated downstream records", () => {
  const generatedAudio = join(home, "generated-audio.wav");
  writeFileSync(generatedAudio, "generated previous narration");
  const previousHash = hashFile(generatedAudio);
  const imported = importUserArtifact(config.id, "script", scriptFile);
  assert(existsSync(imported.path));
  assert.equal(readFileSync(scriptFile, "utf8"), "# História para testar\n\nTexto fornecido pelo usuário.");
  const registry = readArtifactRegistry(config.id);
  registry.artifacts.push({id: `narration-audio:${previousHash}`, type: "narration-audio", origin: "generated",
    path: generatedAudio, contentHash: previousHash, version: 1, dependencies: [], generationStatus: "available",
    validation: {status: "not-run"}, createdAt: new Date().toISOString()});
  writeArtifactRegistry(registry);
  const changedScript = join(inputDirectory, "replacement.md");
  writeFileSync(changedScript, "replacement script");
  importUserArtifact(config.id, "script", changedScript);
  const updated = readArtifactRegistry(config.id);
  assert.equal(updated.artifacts.find(({id}) => id === imported.id)?.generationStatus, "available");
  assert.equal(updated.artifacts.find(({id}) => id === `narration-audio:${previousHash}`)?.generationStatus, "stale");
});
