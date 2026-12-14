import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportImageWorkflow, importImageWorkflowOffline, listImageWorkflowVersions, updateImageWorkflowBindings, validateImageWorkflowContract } from "../src/production/phase2/visual-intelligence.ts";

test("offline workflow imports are versioned, exportable and never initialize ComfyUI",()=>{
  const directory=mkdtempSync(join(tmpdir(),"dvs-workflow-registry-"));
  try{
    const file=join(directory,"workflow.json"),registry=join(directory,"registry");
    writeFileSync(file,JSON.stringify({"1":{class_type:"CheckpointLoaderSimple",inputs:{ckpt_name:"local-checkpoint.safetensors"}},"2":{class_type:"KSampler",inputs:{seed:4}}}));
    const first=importImageWorkflowOffline(file,"acceptance-workflow","Acceptance Workflow",{workflowDirectory:registry});
    writeFileSync(file,JSON.stringify({"1":{class_type:"CheckpointLoaderSimple",inputs:{ckpt_name:"another.safetensors"}}}));
    const second=importImageWorkflowOffline(file,"acceptance-workflow","Acceptance Workflow",{workflowDirectory:registry});
    assert.equal(first.version,1);assert.equal(second.version,2);assert.equal(first.validationStatus,"unvalidated");
    assert.deepEqual(listImageWorkflowVersions("acceptance-workflow",registry).map(({version})=>version),[1,2]);
    assert.equal(exportImageWorkflow("acceptance-workflow",1,registry).graph["1"]?.inputs.ckpt_name,"__DVS_CHECKPOINT__");
    assert.equal(exportImageWorkflow("acceptance-workflow",1,registry).bindingDefaults.checkpoint,"local-checkpoint.safetensors");
    assert.equal(exportImageWorkflow("acceptance-workflow",undefined,registry).version,2);
    assert.throws(()=>importImageWorkflowOffline(file,"../escape","Unsafe",{workflowDirectory:registry}));
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test("workflow bindings can be remapped into a new immutable version without losing widget defaults",()=>{
  const directory=mkdtempSync(join(tmpdir(),"dvs-workflow-binding-edit-"));
  try{
    const file=join(directory,"workflow.json"),registry=join(directory,"registry");
    writeFileSync(file,JSON.stringify({
      "1":{class_type:"CheckpointLoaderSimple",inputs:{ckpt_name:"local.safetensors"}},
      "2":{class_type:"CLIPTextEncode",inputs:{clip:["1",1],text:"positive placeholder source"}},
      "3":{class_type:"CLIPTextEncode",inputs:{clip:["1",1],text:"negative placeholder source"}},
      "4":{class_type:"EmptyLatentImage",inputs:{width:768,height:432,batch_size:1}},
      "5":{class_type:"KSampler",inputs:{seed:123,steps:24,cfg:7,sampler_name:"euler",scheduler:"normal",denoise:1}},
      "6":{class_type:"KSampler",inputs:{steps:18,extra:"unchanged"}},
    }));
    const original=importImageWorkflowOffline(file,"editable-workflow","Editable Workflow",{workflowDirectory:registry});
    const nextBindings={...original.bindings,positivePrompt:original.bindings.negativePrompt!,negativePrompt:original.bindings.positivePrompt!,steps:{nodeId:"6",inputName:"steps"}};
    const revised=updateImageWorkflowBindings(original.id,original.version,nextBindings,registry);
    assert.equal(revised.version,2);
    assert.equal(revised.graph["2"]?.inputs.text,"__DVS_NEGATIVE_PROMPT__");
    assert.equal(revised.graph["3"]?.inputs.text,"__DVS_POSITIVE_PROMPT__");
    assert.equal(revised.graph["5"]?.inputs.steps,24,"old input widget value is restored");
    assert.equal(revised.graph["6"]?.inputs.steps,"__DVS_STEPS__");
    assert.equal(revised.bindingDefaults.steps,18);
    assert.equal(validateImageWorkflowContract(revised).valid,true);
    assert.equal(validateImageWorkflowContract(revised).runtimeValidated,false);
    assert.equal(exportImageWorkflow(original.id,1,registry).graph["2"]?.inputs.text,"__DVS_POSITIVE_PROMPT__","historical revision remains unchanged");
    assert.equal(exportImageWorkflow(original.id,1,registry).bindingDefaults.positivePrompt,"positive placeholder source");
    assert.deepEqual(listImageWorkflowVersions(original.id,registry).map(item=>item.version),[1,2]);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test("workflow binding validation rejects invalid nodes, duplicate targets, incompatible widgets and missing required fields",()=>{
  const directory=mkdtempSync(join(tmpdir(),"dvs-workflow-binding-reject-"));
  try{
    const file=join(directory,"workflow.json"),registry=join(directory,"registry");
    writeFileSync(file,JSON.stringify({"1":{class_type:"CheckpointLoaderSimple",inputs:{ckpt_name:"local.safetensors"}},"2":{class_type:"CLIPTextEncode",inputs:{text:"prompt"}},"3":{class_type:"EmptyLatentImage",inputs:{width:640,height:360}},"4":{class_type:"KSampler",inputs:{seed:1,steps:24,cfg:6}},"5":{class_type:"SaveImage",inputs:{filename_prefix:"fixture"}}}));
    const workflow=importImageWorkflowOffline(file,"guarded-workflow","Guarded Workflow",{workflowDirectory:registry});
    assert.throws(()=>updateImageWorkflowBindings(workflow.id,1,{...workflow.bindings,width:workflow.bindings.height},registry),/distinct graph inputs/u);
    assert.throws(()=>updateImageWorkflowBindings(workflow.id,1,{...workflow.bindings,width:{nodeId:"5",inputName:"filename_prefix"}},registry),/numeric widget/u);
    assert.throws(()=>updateImageWorkflowBindings(workflow.id,1,{...workflow.bindings,width:{nodeId:"999",inputName:"width"}},registry),/missing node/u);
    const {checkpoint:_checkpoint,...missingRequired}=workflow.bindings;assert.throws(()=>updateImageWorkflowBindings(workflow.id,1,missingRequired,registry),/Required parameter/u);
    assert.equal(listImageWorkflowVersions(workflow.id,registry).length,1,"invalid edits do not create revisions");
  }finally{rmSync(directory,{recursive:true,force:true});}
});
