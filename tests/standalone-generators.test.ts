import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "dvs-standalone-"));
process.env.DVS_WORKSPACE = home;
const {configSchema} = await import("../src/production/phase2/config.ts");
const {assetLicensingReport} = await import("../src/production/phase2/finish.ts");
const {metadata} = await import("../src/production/phase2/metadata.ts");
const {planProduction} = await import("../src/production/phase2/planning.ts");

test("standalone generator defaults use 1280x720 thumbnails and support configurable aspect-correct sizes", () => {
  const standard = configSchema.parse({id: "thumb-default", topic: "Thumbnail defaults"});
  assert.equal(standard.thumbnail.width, 1280);
  assert.equal(standard.thumbnail.height, 720);
  assert.equal(standard.thumbnail.variations, 2);
  assert.equal(configSchema.parse({id: "thumb-portrait", topic: "Thumbnail portrait", thumbnail: {width: 1080, height: 1920}})
    .thumbnail.height, 1920);
  assert.throws(() => configSchema.parse({id: "thumb-invalid-ratio", topic: "Thumbnail bad", thumbnail: {width: 1000, height: 1000}}));
});

test("metadata adds reusable description blocks and never invents chapters without a measured timeline", () => {
  const config = configSchema.parse({id: "metadata-standalone", topic: "A measured documentary",
    youtubeMetadata: {descriptionBlocks: ["Inscreva-se para acompanhar novos episódios."],includeDisclosure:true,
      channelProfile:{id:"test-channel",version:3,snapshot:{name:"Test Channel",data:{defaultDescriptionBlocks:["Bloco editorial do canal."],defaultTags:["CanalTeste"],hashtags:["#Pesquisa"],disclosureText:"Conteúdo opinativo."}}}}});
  const manifest = {version: 1, projectId: config.id, title: config.topic, language: "pt-BR", fps: 30, durationFrames: 300,
    formats: {youtube: {composition: "Documentary-YouTube", width: 1920, height: 1080},
      shorts: {composition: "Documentary-Shorts", width: 1080, height: 1920}}, sources: [], claims: [], script: "", scenes: [
      {id: "opening", heading: "Abertura", label: "Abertura", visual: "record", direction: "", narration: ["Texto"],
        claimIds: [], sourceIds: [], startFrame: 120, durationFrames: 180, transition: {type: "crossfade", frames: 12}, historicalReconstruction: false},
    ], assets: [], narration: {assetId: "", provider: "piper", voice: "cadu", cues: []}, sound: {musicAssetId: "", effects: []},
    thumbnail: {title: "Um fato", subtitle: "DOCUMENTÁRIO"}, production: {mixAssetId: "", theme: "archive", captions: {burn: true, highlight: true, fontScale: 1}, words: []}};
  const evidence = {sources: [], warnings: [], decisions: [], excludedClaims: [], assessment: {status: "RequiresHumanReview"}};
  const reportDirectory = join(home, "metadata-output");
  const result = metadata(config, manifest as never, evidence as never, "youtube", reportDirectory,
    {titles: ["Uma história documentada"], intro: "Uma descrição revisada do roteiro fornecido.", tags: ["história", "documentário", "pesquisa"],
      thumbnailText: {title: "O detalhe esquecido", subtitle: "Por trás da história"}});
  const json = JSON.parse(readFileSync(result.json, "utf8")) as {chapters: unknown[]; thumbnailText: {title: string} | null; description: string;tags:string[];templates:{channelProfile:{id:string;version:number}}};
  assert.deepEqual(json.chapters, []);
  assert.equal(json.thumbnailText?.title, "O detalhe esquecido");
  assert(json.description.includes("Inscreva-se para acompanhar novos episódios."));
  assert(json.description.includes("Bloco editorial do canal."));assert(json.description.includes("Conteúdo opinativo."));
  assert(json.tags.includes("CanalTeste")&&json.tags.includes("#Pesquisa"));assert.deepEqual(json.templates.channelProfile,{id:"test-channel",version:3});
  assert(!json.description.includes("00:04 Abertura"));
  const timed = {...manifest, production: {...manifest.production!, timelineActual: true}};
  metadata(config, timed as never, evidence as never, "youtube", reportDirectory);
  const timedJson = JSON.parse(readFileSync(result.json, "utf8")) as {chapters: {timestamp: string}[]};
  assert.equal(timedJson.chapters[0]?.timestamp, "00:04");
  const audioTimed = {...manifest, scenes: [
    {...manifest.scenes[0]!, id: "audio-scene-001", heading: "Audio scene 001", startFrame: 0,
      narration: ["O Brasil declarou guerra após ataques a navios mercantes."]},
    {...manifest.scenes[0]!, id: "audio-scene-010", heading: "Audio scene 010", startFrame: 2400,
      narration: ["A Força Expedicionária Brasileira chegou à Itália em 1944."]},
    {...manifest.scenes[0]!, id: "audio-scene-020", heading: "Audio scene 020", startFrame: 4800,
      narration: ["No pós-guerra, a experiência da FEB marcou a memória nacional."]},
  ], production: {...manifest.production!, timelineActual: true}};
  const audioOutput = metadata(config, audioTimed as never, evidence as never, "youtube", reportDirectory);
  const audioJson = JSON.parse(readFileSync(audioOutput.json, "utf8")) as {chapters: {timestamp: string; title: string}[]};
  assert.deepEqual(audioJson.chapters.map(({timestamp}) => timestamp), ["00:00", "01:20", "02:40"]);
  assert.equal(audioJson.chapters[0]?.title, "O Brasil declarou guerra após ataques a navios mercantes.");
  assert(!audioJson.chapters.some(({title}) => /audio scene/iu.test(title)));
});

test("metadata preserves reviewed research sources when audio storyboard scenes have no source IDs and filters generic labels", () => {
  const config = configSchema.parse({id: "metadata-audio-research", topic: "A participação do Brasil na Segunda Guerra Mundial",
    youtubeMetadata: {includeDisclosure: true}});
  const manifest = {version: 1, projectId: config.id, title: config.topic, language: "pt-BR", fps: 30, durationFrames: 300,
    formats: {youtube: {composition: "Documentary-YouTube", width: 1920, height: 1080}, shorts: {composition: "Documentary-Shorts", width: 1080, height: 1920}},
    sources: [], claims: [], script: "", scenes: [{id: "audio-scene-001", heading: "Audio scene 001", label: "Audio scene 001",
      visual: "archive", direction: "", narration: ["A fala factual"], claimIds: [], sourceIds: [], startFrame: 0, durationFrames: 300,
      transition: {type: "crossfade", frames: 12}, historicalReconstruction: false}], assets: [],
    narration: {assetId: "", provider: "piper", voice: "cadu", cues: []}, sound: {musicAssetId: "", effects: []},
    thumbnail: {title: config.topic, subtitle: "DOCUMENTÁRIO"}, production: {mixAssetId: "", theme: "archive",
      captions: {burn: true, highlight: true, fontScale: 1}, words: [], timelineActual: true}};
  const source = {id: "library-source", title: "Brazil in World War II", publisher: "Library of Congress",
    url: "https://guides.loc.gov/brazil-us-relations/brazil-world-war-ii", accessedOn: "2026-12-12"};
  const evidence = {sources: [source], warnings: ["Supplied script not independently checked"], decisions: [], excludedClaims: [],
    assessment: {status: "SufficientWithWarnings"}};
  const output = metadata(config, manifest as never, evidence as never, "youtube", join(home, "metadata-audio-research"),
    {titles: [config.topic], intro: `${config.topic} · Audio scene 001`, tags: ["história", "Audio scene 001"],
      thumbnailText: {title: "Brasil na guerra", subtitle: "DOCUMENTÁRIO"}});
  const json = JSON.parse(readFileSync(output.json, "utf8")) as {description: string; tags: string[]; chapters: {timestamp: string; title: string}[]; sources: {url: string}[]; research:{warnings:string[]}};
  const sourceMarkdown = readFileSync(output.sources, "utf8");
  assert(json.description.startsWith(config.topic));
  assert(!json.description.includes("Audio scene"));
  assert(!json.tags.some((tag) => /Audio scene/iu.test(tag)));
  assert.deepEqual(json.chapters.map(({timestamp,title})=>({timestamp,title})), [{timestamp:"00:00",title:"A fala factual"}]);
  assert.deepEqual(json.sources.map(({url}) => url), [source.url]);
  assert(json.research.warnings.includes("Supplied script not independently checked"));
  assert(sourceMarkdown.includes(source.url));
});

test("asset licensing report records generated origins without claiming checkpoint provenance", () => {
  const report = assetLicensingReport("licensing-fixture", [{id:"image-one",path:"media/image.png",kind:"image",provider:"comfyui",
    sha256:"a".repeat(64),rights:{kind:"original",owner:"Dark Video Studio project",basis:"Generated locally using Stable Diffusion 1.5"}}],
    "v1-5-pruned-emaonly-fp16.safetensors");
  const repeated = assetLicensingReport("licensing-fixture", [{id:"image-one",path:"media/image.png",kind:"image",provider:"comfyui",
    sha256:"a".repeat(64),rights:{kind:"original",owner:"Dark Video Studio project",basis:"Generated locally using Stable Diffusion 1.5"}}],
    "v1-5-pruned-emaonly-fp16.safetensors");
  assert.deepEqual(repeated, report, "approval fingerprints must remain stable across export retries");
  assert.equal(report.summary.generatedLocally, 1);
  assert.equal(report.summary.provenanceReviewRequired, true);
  assert.equal(report.assets[0]?.sha256, "a".repeat(64));
  assert.equal(report.generatedModel?.localCheckpointProvenanceVerified, false);
  assert.match(report.warnings[0]!, /provenance.*not independently verified/u);
});

test("inline narration text plans without storyboard, visual, or rendering stages", async () => {
  const {phaseMain} = await import("../src/production/phase2/cli.ts");
  const original = console.log;
  const messages: string[] = [];
  console.log = (...values: unknown[]) => {messages.push(values.join(" "));};
  try {
    await phaseMain(["production", "plan", "--text", "Uma pequena narração de teste.", "--outputs", "narration-audio"]);
  } finally { console.log = original; }
  const plan = JSON.parse(messages.join("\n")) as {requiredStages: string[]; requiredProviders: string[]; availableInputs: {type: string; status: string}[]};
  assert(plan.requiredStages.includes("narration"));
  assert(!plan.requiredStages.some((stage) => ["storyboard", "assets", "preview", "final"].includes(stage)));
  assert(plan.availableInputs.some(({type, status}) => type === "script" && status === "available"));
});

test("metadata-only request uses a supplied script without scheduling narration, images, or video", () => {
  const script = join(home, "metadata-script.txt");
  writeFileSync(script, "Roteiro revisado para descrição e títulos.");
  const config = configSchema.parse({id: "metadata-only-plan", topic: "Descrição independente", inputs: {script},
    providers: {llm: "gemini"}});
  const plan = planProduction(config, ["youtube-metadata"]);
  assert(plan.requiredStages.includes("metadata"));
  assert(!plan.requiredStages.some((stage) => ["narration", "storyboard", "assets", "preview", "final"].includes(stage)));
  assert(plan.estimatedApiUsage.some(({operation}) => operation === "youtube-metadata"));
});
