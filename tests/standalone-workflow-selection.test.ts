import assert from "node:assert/strict";
import test from "node:test";
import { assertStandaloneWorkflowSelection, listImageWorkflows } from "../src/production/phase2/visual-intelligence.ts";

const builtin=listImageWorkflows().find(({id})=>id==="built-in-sd15-basic");

test("standalone generation delegates the built-in graph to live ComfyUI validation",()=>{
  assert.equal(builtin?.validationStatus,"unvalidated");
  assert.doesNotThrow(()=>assertStandaloneWorkflowSelection(builtin,"sd1.5"));
});

test("standalone generation rejects unvalidated imported workflows",()=>{
  assert.throws(()=>assertStandaloneWorkflowSelection({...builtin!,id:"imported-test",validationStatus:"unvalidated"},"sd1.5"),/validated ComfyUI workflow/u);
});

test("standalone generation rejects a workflow incompatible with the selected architecture",()=>{
  assert.throws(()=>assertStandaloneWorkflowSelection({...builtin!,validationStatus:"validated",modelArchitectures:["flux"]},"sd1.5"),/not validated for sd1.5/u);
});
