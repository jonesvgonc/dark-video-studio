import test from "node:test";
import assert from "node:assert/strict";
import { canContinueProductionStep } from "../src/ui/production-wizard-state.ts";

test("production wizard permits input collection before requiring a ready project", () => {
  assert.equal(canContinueProductionStep(0, false), true);
  assert.equal(canContinueProductionStep(1, false), true);
  assert.equal(canContinueProductionStep(2, false), false);
  assert.equal(canContinueProductionStep(5, false), false);
});

test("production wizard permits all steps once required project details are valid", () => {
  for (let step = 0; step <= 5; step += 1) {
    assert.equal(canContinueProductionStep(step, true), true);
  }
});
