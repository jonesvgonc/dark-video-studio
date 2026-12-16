import assert from "node:assert/strict";
import { mkdtempSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "dvs-phase2-"));
process.env.DVS_WORKSPACE = home;
const { createProject, listProjects } = await import("../src/production/phase2/config.ts");
const { context, registry } = await import("../src/production/phase2/graph.ts");
const { scriptNeedsResearch } = await import("../src/production/phase2/graph.ts");
const { Store } = await import("../src/production/store.ts");
const { Journal, execute } = await import("../src/production/phase2/runner.ts");
const { ffmpeg, hashFile } = await import("../src/production/io.ts");
const { copyCached } = await import("../src/production/providers.ts");
const { validateSceneResearchReferences } = await import("../src/production/phase2/finish.ts");
const { effectiveResearchRequirements, presetTemplates } = await import("../src/production/phase2/script-templates.ts");
const { validateResearch } = await import("../src/production/phase2/research.ts");
const { AwaitingApproval } = await import("../src/production/phase2/runner.ts");

test("restores an existing approved script with storyboard fact IDs without invoking an LLM", async () => {
  const {config} = createProject({id: "restore-approved-script", topic: "Approved topic", providers: {llm: "gemini"}}, home);
  const scriptFile = join(home, "approved-script.md"), storyboardFile = join(home, "approved-storyboard.json");
  writeFileSync(scriptFile, "# Approved topic\n\n## Opening section\n\nThe exact approved narration is retained.\n\nSources: archive-one\n");
  writeFileSync(storyboardFile, JSON.stringify([{id: "original-scene-id", heading: "Opening section", narration: ["The exact approved narration is retained."],
    sourceIds: ["archive-one"], claimIds: ["original-fact-id"]}]));
  config.inputs.script = scriptFile;
  config.inputs.scriptOrigin = "existing-project";
  config.inputs.storyboard = storyboardFile;
  const ctx = context(config, new Store(join(home, "restoration-store"), "restoration"), "youtube");
  mkdirSync(ctx.output, {recursive: true});
  writeFileSync(join(ctx.output, "research.json"), JSON.stringify({sources: [{id: "archive-one"}]}));
  const result = await registry.script.run(ctx, (() => { throw new Error("Unexpected production dependency"); }) as never,
    {signal: new AbortController().signal, report() {}} as never);
  assert.equal(result.value.origin, "existing-project");
  assert.equal(result.value.sections[0]?.id, "original-scene-id");
  assert.deepEqual(result.value.sections[0]?.facts, ["original-fact-id"]);
  assert.deepEqual(result.value.sections[0]?.sourceIds, ["archive-one"]);
  assert.equal(readFileSync(join(ctx.output, "script.md"), "utf8"), readFileSync(scriptFile, "utf8"));
});

test("opinion research runs as context but missing verified claims do not block script generation", () => {
  const {config} = createProject({id:"gdd-research-planning",topic:"A practical guide to game design documents",scriptTemplate:{templateId:"crazydev-opinion"}},home);
  assert.equal(scriptNeedsResearch(config,join(home,"gdd-without-research")),true);
  const legacyTemplate={...presetTemplates.find(({id})=>id==="crazydev-opinion")!,researchRequirements:{mode:"optional" as const,factualClaimsRequireSources:true,minimumSources:5,instructions:""}};
  assert.deepEqual(effectiveResearchRequirements(legacyTemplate),{mode:"optional",factualClaimsRequireSources:false,minimumSources:0,instructions:""});
  const emptyResearch={assessment:{status:"Insufficient"},conflicts:[],candidates:[{url:"https://example.com",title:"GDD overview",excerpt:"Candidate excerpt"}]} as never;
  assert.doesNotThrow(()=>validateResearch(config,emptyResearch,effectiveResearchRequirements(legacyTemplate)));
  assert.throws(()=>validateResearch(config,emptyResearch,effectiveResearchRequirements(presetTemplates.find(({id})=>id==="historical-documentary")!)),AwaitingApproval);
});

test("topic-only projects without a selected template use the nonblocking general content policy",()=>{
  const {config}=createProject({id:"general-topic-policy",topic:"How collaborative design documents help game teams"},home);
  const output=join(home,"general-topic-output");
  assert.equal(scriptNeedsResearch(config,output),true,"configured web research should still run for context");
  const dependencies=(registry.script.deps as (context:never)=>string[])({config,output} as never);
  assert(dependencies.includes("research-validation"),"the general script can receive optional research context");
  assert.deepEqual(effectiveResearchRequirements(presetTemplates.find(({id})=>id==="custom")!),
    {mode:"optional",factualClaimsRequireSources:false,minimumSources:0,instructions:""});
});

test("quality source validation follows template policy and reports one clear failure", () => {
  const scene={id:"scene-one",claimIds:[],sourceIds:[]} as never;
  const required={sources:[],claims:[],researchPolicy:{mode:"optional",factualClaimsRequireSources:true}} as never;
  assert.deepEqual(validateSceneResearchReferences(required,scene),[{severity:"error",code:"missing-source",detail:"scene-one"}]);
  const optional={sources:[],claims:[],researchPolicy:{mode:"none",factualClaimsRequireSources:false}} as never;
  assert.deepEqual(validateSceneResearchReferences(optional,scene),[{severity:"warning",code:"user-script-not-research-validated",detail:"scene-one"}]);
});

test("export cannot proceed without separate render and publication decisions", async () => {
  const { config } = createProject({
    id: "fixture", topic: "Voyager", language: "en", duration: 35,
    providers: { tts: "espeak" }, quality: { previewScale: .25 },
  }, home);
  assert.equal(listProjects()[0].id, config.id);
  const store = new Store(join(home, "store"), "integration-test");
  const journal = new Journal(join(home, "jobs.sqlite"));
  const project = context(config, store, "youtube");
  let finalCalls = 0;
  const graph: typeof registry = {
    ...registry,
    preview: { ...registry.preview, run: (ctx, get) => {
      const manifest = get("composition").value;
      const seconds = manifest.durationFrames / manifest.fps;
      const file = join(ctx.output, "mock-preview.mp4");
      const media = manifest.assets.find(({ id }) => id === manifest.production?.mixAssetId)!;
      ffmpeg(["-f", "lavfi", "-i", "color=size=480x270:rate=30", "-i", join(home, "public", media.path),
        "-t", String(seconds), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file]);
      return { value: { file, hash: hashFile(file) }, files: [file] };
    } },
    final: { ...registry.final, run: (ctx) => {
      finalCalls++;
      const file = join(ctx.output, "mock-final.mp4");
      copyCached(join(ctx.output, "mock-preview.mp4"), file);
      const finalQualityReport=join(ctx.formatOutput,"final-quality-report.json");
      writeFileSync(finalQualityReport,JSON.stringify({passed:true,final:true}));
      return { value: { file, hash: hashFile(file) }, files: [file,finalQualityReport] };
    } },
    thumbnail: { ...registry.thumbnail, run: (ctx) => {
      mkdirSync(ctx.formatOutput, {recursive: true});
      const file = join(ctx.output, "mock-thumbnail.png");
      ffmpeg(["-f", "lavfi", "-i", "color=size=1280x720", "-frames:v", "1", "-update", "1", file]);
      return { value: [file, file], files: [file] };
    } },
  };
  const untilPackage = () => execute(journal, graph, project, "export", { format: "youtube" });
  try {
    const render = await untilPackage();
    assert.equal(render.state, "AwaitingApproval", JSON.stringify(render));
    assert.equal(finalCalls, 0);
    const renderDetails = "details" in render ? render.details as { fingerprint: string; action: string } : null;
    assert.equal(renderDetails?.action, "render");
    store.approve("render", "youtube", renderDetails!.fingerprint, "Isolated test fixture");
    const publish = await untilPackage();
    assert.equal(publish.state, "AwaitingApproval", JSON.stringify(publish));
    assert.equal(finalCalls, 1);
    const publishDetails = "details" in publish ? publish.details as { fingerprint: string; action: string } : null;
    assert.equal(publishDetails?.action, "publish");
    assert.notEqual(publishDetails?.fingerprint, renderDetails?.fingerprint);
    store.approve("publish", "youtube", publishDetails!.fingerprint, "Isolated test fixture");
    const done = await untilPackage();
    if (done.state !== "Completed") assert.fail(JSON.stringify(done));
    const folder = done.artifact.value.directory;
    for (const name of ["final.mp4", "preview.mp4", "thumbnail.png", "narration.wav", "subtitles.srt", "subtitles.vtt",
      "script.md", "research.json", "storyboard.json", "manifest.json", "metadata.json", "description.txt", "sources.md",
      "quality-report.json", "cost-report.json", "production-report.json"]) assert(existsSync(join(folder, name)), name);
    assert.equal(JSON.parse(readFileSync(join(folder,"quality-report.json"),"utf8")).final,true);
    assert.match(readFileSync(join(folder, "sources.md"), "utf8"), /science\.nasa\.gov/);
    assert.equal(finalCalls, 1);
  } finally { journal.close(); store.close(); }
});
