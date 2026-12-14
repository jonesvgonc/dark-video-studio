import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const home=mkdtempSync(join(tmpdir(),"dvs-visual-prompts-"));process.env.DVS_WORKSPACE=home;
const prompts=await import("../src/production/phase2/visual-prompts.ts");
const {createProject,getConfig}=await import("../src/production/phase2/config.ts");
const {planProduction}=await import("../src/production/phase2/planning.ts");
const {createApplicationServices}=await import("../src/production/phase2/application.ts");

test("imports TXT prompts in order, preserves Unicode and supports preview before persistence",()=>{
  const file=join(home,"prompts.txt");writeFileSync(file,"\uFEFFFloresta tropical ao amanhecer, névoa suave\n\nCidade costeira com luz âmbar\n","utf8");
  const preview=prompts.previewVisualPromptImport(file,{projectId:"prompt-import"});
  assert.equal(preview.promptCount,2);assert.equal(preview.preview[0]?.positive,"Floresta tropical ao amanhecer, névoa suave");
  assert.equal(existsSync(prompts.visualPromptPath("prompt-import")),false);
  const imported=prompts.importVisualPrompts(file,{projectId:"prompt-import",policy:"Manual"});
  assert.deepEqual(imported.prompts.map(({order,positive,approval,source})=>[order,positive,approval,source]),[
    [1,"Floresta tropical ao amanhecer, névoa suave","pending","user"],[2,"Cidade costeira com luz âmbar","pending","user"]]);
});

test("imports Markdown, CSV and JSON prompt collections with explicit boundaries",()=>{
  const md=join(home,"prompts.md");writeFileSync(md,"## Image 2 — harbor\n\nPorto sob chuva.\n\nNegative: letras, marcas\n\n## Image 10 — lighthouse\n\nFarol na névoa.","utf8");
  const markdown=prompts.importVisualPrompts(md,{projectId:"prompt-md"});
  assert.deepEqual(markdown.prompts.map(({sceneId,positive,negative})=>[sceneId,positive,negative]),[
    ["harbor","Porto sob chuva.","letras, marcas"],["lighthouse","Farol na névoa.",""]]);
  const csv=join(home,"prompts.csv");writeFileSync(csv,"order,prompt,negative,startMs,endMs\n1,Ocean view,words,0,4000\n2,Mountain dawn,,4000,9000\n","utf8");
  assert.equal(prompts.importVisualPrompts(csv,{projectId:"prompt-csv"}).prompts.length,2);
  const json=join(home,"prompts.json");writeFileSync(json,JSON.stringify({prompts:[{positive:"C# gameplay scene",sceneId:"scene-one"}]}),"utf8");
  assert.equal(prompts.importVisualPrompts(json,{projectId:"prompt-json"}).prompts[0]?.positive,"C# gameplay scene");
});

test("numbered TXT parsing rejects ambiguity instead of guessing prompt boundaries",()=>{
  const file=join(home,"numbered.txt");writeFileSync(file,"1. First prompt\nsecond line\n\nThird paragraph without a number","utf8");
  assert.throws(()=>prompts.previewVisualPromptImport(file,{projectId:"ambiguous",parsing:"numbered-blocks"}),/ambiguous/u);
  const clean=join(home,"valid-numbered.txt");writeFileSync(clean,"1. First prompt\n\n2) Second prompt","utf8");
  assert.equal(prompts.previewVisualPromptImport(clean,{projectId:"numbered",parsing:"numbered-blocks"}).promptCount,2);
});

test("editing creates a version, clears prompt approval and locked prompts require explicit unlock",()=>{
  const file=join(home,"edit.txt");writeFileSync(file,"Original approved prompt","utf8");
  const collection=prompts.importVisualPrompts(file,{projectId:"prompt-edit"});const id=collection.prompts[0]!.id;
  prompts.setVisualPromptStatus("prompt-edit",[id],"approved");
  const edited=prompts.editVisualPrompt("prompt-edit",id,{positive:"Revised, approved prompt"});
  assert.equal(edited.version,2);assert.equal(edited.approval,"pending");assert.equal(edited.history.length,1);
  prompts.setVisualPromptStatus("prompt-edit",[id],"locked");
  assert.throws(()=>prompts.editVisualPrompt("prompt-edit",id,{negative:"change"}),/Locked/u);
  prompts.setVisualPromptStatus("prompt-edit",[id],"pending");
  assert.equal(prompts.editVisualPrompt("prompt-edit",id,{negative:"new negative"}).version,3);
});

test("global composition respects exact manual text and can prepend configured visual direction",()=>{
  const file=join(home,"compose.txt");writeFileSync(file,"A lighthouse under the northern lights","utf8");
  const manual=prompts.importVisualPrompts(file,{projectId:"prompt-compose"}).prompts[0]!;
  const global=prompts.loadVisualPrompts("prompt-compose")!.global;
  global.visualStyle="oil painting";global.compositionPolicy="exact";
  assert.equal(prompts.resolveVisualPrompt(manual,global).positive,manual.positive);
  global.compositionPolicy="prepend";
  assert(prompts.resolveVisualPrompt(manual,global).positive.startsWith("oil painting"));
  assert(prompts.resolveVisualPrompt(manual,global).positive.includes("A lighthouse under the northern lights"));
});

test("clean exports omit prompt IDs, approval history and internal cache metadata",()=>{
  const file=join(home,"export-source.json");writeFileSync(file,JSON.stringify([{positive:"A sweeping valley",negative:"watermark"}]),"utf8");
  const collection=prompts.importVisualPrompts(file,{projectId:"prompt-export"});
  const txt=join(home,"clean-prompts.txt");prompts.exportVisualPrompts(collection,txt,{clean:true});
  assert.equal(readFileSync(txt,"utf8").trim(),"A sweeping valley");
  const json=join(home,"clean-prompts.json");prompts.exportVisualPrompts(collection,json,{clean:true});
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(json,"utf8"))[0]).sort(),["negative","positive"]);
});

test("Hybrid prompts preserve supplied assignments and fill missing storyboard scenes",()=>{
  const file=join(home,"hybrid.json");writeFileSync(file,JSON.stringify([{sceneId:"opening",positive:"User-supplied opening visual"}]),"utf8");
  prompts.importVisualPrompts(file,{projectId:"prompt-hybrid",policy:"Hybrid"});
  const merged=prompts.fromStoryboard("prompt-hybrid",[
    {id:"opening",imagePrompt:"Generated opening"},{id:"ending",imagePrompt:"Generated ending"}],"Hybrid");
  assert.deepEqual(merged.prompts.map(({sceneId,positive,source})=>[sceneId,positive,source]),[
    ["opening","User-supplied opening visual","user"],["ending","Generated ending","generated"]]);
});

test("manual prompt-only production plans no storyboard, LLM, TTS or ComfyUI work",()=>{
  const file=join(home,"manual-only.txt");writeFileSync(file,"A calm city skyline at dusk","utf8");
  const config=createProject({id:"manual-prompt-plan",topic:"City visual",visualPromptPolicy:"Manual",inputs:{visualPrompts:file},providers:{llm:"gemini",tts:"gemini",image:"comfyui"}},home).config;
  const plan=planProduction(config,["visual-prompts"],{visualPrompts:file,visualPromptPolicy:"Manual"});
  assert.deepEqual(plan.requiredStages,["visual-prompts"]);assert.deepEqual(plan.requiredProviders,[]);assert.deepEqual(plan.estimatedApiUsage,[]);
});

test("application import and standalone prompt stage persist the manual collection without calling providers",async()=>{
  const file=join(home,"service-import.txt");writeFileSync(file,"Rua antiga com luz da manhã\nEstação ferroviária vazia","utf8");
  createProject({id:"manual-prompt-service",topic:"Local prompt project",visualPromptPolicy:"Manual",providers:{llm:"gemini",image:"comfyui"}},home);
  const app=createApplicationServices();
  const imported=app.visualPrompts.import("manual-prompt-service",file,{policy:"Manual"});
  assert.equal(imported.status,"completed");
  const config=getConfig("manual-prompt-service");
  const plan=app.production.plan(config,["visual-prompts"],{visualPrompts:config.inputs.visualPrompts,visualPromptPolicy:"Manual"});
  assert.deepEqual(plan.data?.requiredProviders,[]);
  const execution=await app.production.runStage(config,"youtube","visual-prompts");
  assert.equal((execution.data?.result as {state:string}).state,"Completed");
  assert(existsSync(join(home,"out","manual-prompt-service","phase2","visual-prompts.json")));
});
