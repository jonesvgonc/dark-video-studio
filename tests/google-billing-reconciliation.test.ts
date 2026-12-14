import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { GoogleBillingReconciliationStore, parseGoogleBillingSnapshotCsv } from "../src/production/google-billing-reconciliation.ts";

const workspace=mkdtempSync(join(tmpdir(),"dvs-google-billing-"));
const file=join(workspace,".studio","google-billing.sqlite");
const csv=(project="demo-project",month="202612",micros="1250000")=>`project_id,invoice_month,currency,net_cost_micros\n${project},${month},USD,${micros}\n`;
test.after(()=>rmSync(workspace,{recursive:true,force:true}));

test("imports project-scoped Google billing snapshots and updates a month idempotently",()=>{
  const first=parseGoogleBillingSnapshotCsv(csv(),"demo-project");const store=new GoogleBillingReconciliationStore(file);
  const written=store.import(first);assert.equal(written.snapshots,1);assert.equal(store.list("demo-project")[0]?.netCostMicros,1_250_000);
  const changed=parseGoogleBillingSnapshotCsv(csv("demo-project","202612","875000"),"demo-project");store.import(changed);
  assert.equal(store.list("demo-project").length,1);assert.equal(store.list("demo-project")[0]?.netCostMicros,875_000);assert.equal(store.list("another-project").length,0);
});

test("rejects foreign project IDs, duplicate month currencies and unsafe monetary values",()=>{
  assert.throws(()=>parseGoogleBillingSnapshotCsv(csv("other-project"),"demo-project"),/not the configured Google project/u);
  assert.throws(()=>parseGoogleBillingSnapshotCsv("project_id,invoice_month,currency,net_cost_micros\ndemo-project,202612,USD,1\ndemo-project,202612,USD,2\n","demo-project"),/duplicate snapshot/u);
  assert.throws(()=>parseGoogleBillingSnapshotCsv(csv("demo-project","202613","1"),"demo-project"),/invalid invoice_month/u);
  assert.throws(()=>parseGoogleBillingSnapshotCsv(csv("demo-project","202612","9007199254740992"),"demo-project"),/safe integer/u);
  assert.throws(()=>parseGoogleBillingSnapshotCsv("project_id,invoice_month,currency,net_cost_micros\ndemo-project,202612,USD,\"12","demo-project"),/unterminated quoted field/u);
});

test("accepts quoted fields and negative net totals for credits and adjustments",()=>{
  const parsed=parseGoogleBillingSnapshotCsv('project_id,invoice_month,currency,net_cost_micros\n"demo-project",202611,USD,-500\n',"demo-project");
  assert.equal(parsed.snapshots[0]?.netCostMicros,-500);
});
