import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkComfyUI, ComfyOwnershipStore, ComfyProviderWaitError, comfySettings, defaultComfyUrl, generateComfyImage, validateComfyWorkflow } from "../src/production/phase2/comfyui.ts";
import { classifyProductionWait } from "../src/production/phase2/runner.ts";

const info = () => Response.json({
  CheckpointLoaderSimple: {input: {required: {ckpt_name: [["test.safetensors"], {}]}}},
  CLIPTextEncode: {input: {required: {clip: ["CLIP", {}], text: ["STRING", {}]}}},
  EmptyLatentImage: {input: {required: {width: ["INT", {}], height: ["INT", {}], batch_size: ["INT", {}]}}},
  KSampler: {input: {required: {model: ["MODEL", {}], positive: ["CONDITIONING", {}], negative: ["CONDITIONING", {}],
    latent_image: ["LATENT", {}], seed: ["INT", {}], steps: ["INT", {}], cfg: ["FLOAT", {}], sampler_name: [["euler"], {}],
    scheduler: [["normal"], {}], denoise: ["FLOAT", {}]}}},
  VAEDecode: {input: {required: {samples: ["LATENT", {}], vae: ["VAE", {}]}}},
  SaveImage: {input: {required: {images: ["IMAGE", {}], filename_prefix: ["STRING", {}]}}},
});

test("checks that the requested ComfyUI checkpoint is installed", async ({ mock }) => {
  mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/object_info")) return info();
    if(url.endsWith("/object_info/CheckpointLoaderSimple"))return Response.json({ CheckpointLoaderSimple: {
      input: { required: { ckpt_name: [["a.safetensors", "b.safetensors"], {}] } },
    } });
    if(url.endsWith("/object_info/UNETLoader"))return Response.json({UNETLoader:{input:{required:{unet_name:[["flux-2-klein-4b.safetensors"],{}]}}}});
    assert.fail(`Unexpected ComfyUI endpoint ${url}`);
  });
  assert.equal((await checkComfyUI()).available, false);
  assert.equal((await checkComfyUI(defaultComfyUrl, "b.safetensors")).model, "b.safetensors");
  assert.equal((await checkComfyUI(defaultComfyUrl, "missing.safetensors")).available, false);
  assert.equal((await checkComfyUI("https://example.com", "b.safetensors")).available, true);
});

test("finds diffusion models even when the checkpoint loader does not list them",async({mock})=>{
  mock.method(globalThis,"fetch",async(url:string)=>{
    if(url.endsWith("/object_info/CheckpointLoaderSimple"))return Response.json({CheckpointLoaderSimple:{input:{required:{ckpt_name:[["other.safetensors"],{}]}}}});
    if(url.endsWith("/object_info/UNETLoader"))return Response.json({UNETLoader:{input:{required:{unet_name:[["flux-2-klein-4b.safetensors"],{}]}}}});
    assert.fail(`Unexpected ComfyUI endpoint ${url}`);
  });
  const result=await checkComfyUI(defaultComfyUrl,"flux-2-klein-4b.safetensors");
  assert.equal(result.available,true);assert.equal(result.model,"flux-2-klein-4b.safetensors");
});

test("accepts ComfyUI dimensions aligned to the model latent grid",()=>{
  assert.deepEqual(comfySettings.parse({checkpoint:"test.safetensors",width:768,height:432}).width,768);
  assert.throws(()=>comfySettings.parse({checkpoint:"test.safetensors",width:768,height:430}));
});

test("submits the ComfyUI workflow and consumes only its saved image", async ({ mock }) => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXsQAAAAASUVORK5CYII=", "base64");
  const steps: string[] = [];
  mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    steps.push(url.pathname);
    if (url.pathname === "/object_info") return info();
    if (url.pathname === "/prompt") {
      const { prompt } = JSON.parse(String(init.body));
      assert.equal(init.method, "POST");
      assert.equal(prompt["1"].inputs.ckpt_name, "test.safetensors");
      assert.match(prompt["2"].inputs.text, /^A distant planet/);
      assert.match(prompt["3"].inputs.text, /watermark/);
      assert.equal(prompt["5"].inputs.seed, 42);
      assert.equal(prompt["4"].inputs.width, 768);
      assert.equal(prompt["4"].inputs.height, 432);
      return Response.json({ prompt_id: "job" });
    }
    if (url.pathname === "/history/job") {
      if (steps.length === 2) return Response.json({});
      return Response.json({ job: {
        status: { completed: true, status_str: "success" },
        outputs: { "7": { images: [{ filename: "scene 1.png", subfolder: "dvs", type: "output" }] } },
      } });
    }
    if(url.pathname==="/queue")return Response.json({queue_running:[["1","job"]],queue_pending:[]});
    assert.equal(url.pathname, "/view");
    assert.deepEqual(Object.fromEntries(url.searchParams), { filename: "scene 1.png", subfolder: "dvs", type: "output" });
    return new Response(png);
  });
  const settings = comfySettings.parse({ checkpoint: "test.safetensors" });
  assert.deepEqual(await generateComfyImage(settings, "A distant planet", 42, new AbortController().signal), png);
  assert.deepEqual(steps, ["/object_info", "/prompt", "/history/job", "/view"]);
});

test("cancels ComfyUI polling when the pipeline is interrupted", async ({ mock }) => {
  const controller = new AbortController();
  const fetch = mock.method(globalThis, "fetch", async (input: string) => {
    if (new URL(input).pathname === "/object_info") return info();
    if (new URL(input).pathname === "/prompt") return Response.json({ prompt_id: "job" });
    controller.abort();
    return Response.json({});
  });
  const settings = comfySettings.parse({ checkpoint: "test.safetensors" });
  await assert.rejects(generateComfyImage(settings, "A distant planet", 42, controller.signal), { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 4);
});

test("validates workflow node compatibility and respects configured sampling and dimensions", async ({mock}) => {
  let promptBody: Record<string, {class_type: string; inputs: Record<string, unknown>}> | undefined;
  mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === "/object_info") return info();
    if (url.pathname === "/prompt") {
      promptBody = JSON.parse(String(init.body)).prompt;
      return Response.json({prompt_id: "job"});
    }
    if (url.pathname === "/history/job") return Response.json({job: {status: {completed: true, status_str: "success"},
      outputs: {"7": {images: [{filename: "generated.png", subfolder: "", type: "output"}]}}}});
    if(url.pathname==="/queue")return Response.json({queue_running:[["1","job"]],queue_pending:[]});
    return new Response(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXsQAAAAASUVORK5CYII=", "base64"));
  });
  const settings = comfySettings.parse({checkpoint: "test.safetensors", steps: 31, cfg: 7.25, sampler: "euler",
    scheduler: "normal", resolution: "landscape"});
  await validateComfyWorkflow(settings);
  await generateComfyImage(settings, "documentary shot", 111, new AbortController().signal, {negativePrompt: "bad text", width: 1280, height: 720});
  assert.equal(promptBody?.["4"]?.inputs.width, 1280);
  assert.equal(promptBody?.["4"]?.inputs.height, 720);
  assert.equal(promptBody?.["3"]?.inputs.text, "bad text");
  assert.equal(promptBody?.["5"]?.inputs.steps, 31);
  assert.equal(promptBody?.["5"]?.inputs.cfg, 7.25);
});

test("loads ComfyUI API workflow JSON templates and rejects missing required nodes", async ({mock}) => {
  mock.method(globalThis, "fetch", async (input: string) => {
    assert.match(input, /\/object_info$/);
    return info();
  });
  const directory = mkdtempSync(join(tmpdir(), "dvs-comfy-template-"));
  try {
    const template = join(directory, "workflow.json");
    writeFileSync(template, JSON.stringify({"1": {class_type: "CheckpointLoaderSimple", inputs: {ckpt_name: "__DVS_CHECKPOINT__"}},
      "2": {class_type: "MissingNode", inputs: {}}, "3": {class_type: "SaveImage", inputs: {images: "__DVS_POSITIVE_PROMPT__",
        description: "__DVS_NEGATIVE_PROMPT__", w: "__DVS_WIDTH__", h: "__DVS_HEIGHT__", seed: "__DVS_SEED__", steps: "__DVS_STEPS__",
        cfg: "__DVS_CFG__", sampler: "__DVS_SAMPLER__", scheduler: "__DVS_SCHEDULER__", denoise: "__DVS_DENOISE__"}}}));
    const settings = comfySettings.parse({checkpoint: "test.safetensors", workflowTemplate: template});
    await assert.rejects(validateComfyWorkflow(settings), /unavailable ComfyUI nodes: MissingNode/);
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

test("limits concurrent generation per ComfyUI endpoint and releases the next job", async ({mock}) => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXsQAAAAASUVORK5CYII=", "base64");
  const submitted: string[] = [];
  let firstDone = false;
  mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === "/object_info") return info();
    if (url.pathname === "/prompt") {
      const id = "job-" + (submitted.length + 1);
      submitted.push(id);
      return Response.json({prompt_id: id});
    }
    const id = url.pathname.split("/").at(-1)!;
    if (url.pathname.startsWith("/history/")) {
      if (id === "job-1" && !firstDone) return Response.json({});
      return Response.json({[id]: {status: {completed: true, status_str: "success"},
        outputs: {"7": {images: [{filename: id + ".png", subfolder: "", type: "output"}]}}}});
    }
    if(url.pathname==="/queue")return Response.json(firstDone
      ?{queue_running:[["1",submitted.at(-1)]],queue_pending:[]}
      :{queue_running:[["1",submitted[0]]],queue_pending:submitted.slice(1).map((id)=>["2",id])});
    assert.equal(init.method, undefined);
    return new Response(png);
  });
  const settings = comfySettings.parse({endpoint: "http://comfy-concurrency.test", checkpoint: "test.safetensors", generationConcurrency: 1});
  const controller = new AbortController();
  const first = generateComfyImage(settings, "first", 1, controller.signal);
  while (submitted.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  const second = generateComfyImage(settings, "second", 2, controller.signal);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(submitted, ["job-1"]);
  firstDone = true;
  await Promise.all([first, second]);
  assert.deepEqual(submitted, ["job-1", "job-2"]);
});

test("reattaches to a persisted owned ComfyUI prompt without duplicate submission",async({mock})=>{
  const directory=mkdtempSync(join(tmpdir(),"dvs-comfy-owner-"));const store=new ComfyOwnershipStore(join(directory,"queue.sqlite"));
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXsQAAAAASUVORK5CYII=","base64");
  try{
    const owner={projectId:"doc-test",stage:"visual-assets",requestKey:"stable-key"};store.save({...owner,promptId:"persisted-job",endpoint:"http://comfy-owner.test",clientId:"client",status:"Running",updatedAt:new Date().toISOString()});
    let polls=0;
    mock.method(globalThis,"fetch",async(input:string)=>{
      const url=new URL(input);if(url.pathname==="/object_info")return info();
      if(url.pathname==="/history/persisted-job"){polls++;return polls===1?Response.json({}):Response.json({"persisted-job":{status:{completed:true,status_str:"success"},outputs:{"7":{images:[{filename:"resumed.png",subfolder:"",type:"output"}]}}}});}
      if(url.pathname==="/queue")return Response.json({queue_running:[["1","persisted-job"]],queue_pending:[]});
      if(url.pathname==="/progress")return Response.json({prompt_id:"persisted-job",value:2,max:4});
      if(url.pathname==="/view")return new Response(png);
      assert.notEqual(url.pathname,"/prompt","resuming must not submit a duplicate workflow");
      throw new Error("Unexpected route "+url.pathname);
    });
    const settings=comfySettings.parse({endpoint:"http://comfy-owner.test",checkpoint:"test.safetensors",pollIntervalMs:250});
    const result=await generateComfyImage(settings,"resume",7,new AbortController().signal,{owner,ownershipStore:store});
    assert.deepEqual(result,png);assert.equal(store.find(owner.requestKey)?.status,"Completed");
  }finally{store.close();rmSync(directory,{recursive:true,force:true});}
});

test("routes ComfyUI capacity waits into resumable provider waiting state",()=>{
  assert.equal(classifyProductionWait(new ComfyProviderWaitError("ComfyUI queue is busy")),"WaitingForProvider");
});
