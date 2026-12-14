import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AwaitingApproval, Journal, Retryable, execute, type Registry } from "../src/production/phase2/runner.ts";
import { GoogleQuotaWaitError } from "../src/production/google-quota.ts";
import { LlmQuotaWaitError } from "../src/production/phase2/cloud-llm.ts";

test("resumes after a failure and rebuilds a corrupted artifact", async () => {
  const base = mkdtempSync(join(tmpdir(), "dvs-runner-"));
  const file = join(base, "artifact.txt");
  const journal = new Journal(join(base, "journal.sqlite"));
  let calls = 0;
  let attempts = 0;
  let fail = true;
  const graph: Registry<object, { upstream: { value: string }; downstream: { value: string; files: string[] } }> = {
    upstream: { version: 1, run: () => ({ value: String(++calls) }) },
    downstream: { version: 1, deps: ["upstream"], attempts: 2, run: (_ctx, get) => {
      if (attempts++ === 0) throw new Retryable("transient");
      if (fail) throw new Error("simulated failure");
      writeFileSync(file, get("upstream").value);
      return { value: file, files: [file] };
    } },
  };
  const run = () => execute(journal, graph, {}, "downstream", { format: "youtube" });
  try {
    assert.equal((await run()).state, "Failed");
    assert(journal.snapshot().events.some(({ event }) => event === "Retry"));
    fail = false;
    assert.equal((await run()).state, "Completed");
    assert.equal((await run()).state, "Completed");
    assert(journal.snapshot().stages.every(({ state }) => state === "Skipped"));
    writeFileSync(file, "bad");
    assert.equal((await run()).state, "Completed");
    assert.equal(attempts, 4);
    assert.equal(calls, 1);
  } finally { journal.close(); }
});

test("rebuilds a hash-valid checkpoint that fails current semantic validation",async()=>{
  const base=mkdtempSync(join(tmpdir(),"dvs-runner-semantic-cache-"));const journal=new Journal(join(base,"journal.sqlite"));let calls=0;
  const graph:Registry<object,{script:{value:string}}>={script:{version:1,run:()=>({value:++calls===1?"too-short":"target-length"}),
    validateCheckpoint:(_context,artifact)=>artifact.value==="target-length"}};
  try{
    assert.equal((await execute(journal,graph,{},"script",{format:"youtube"})).state,"Completed");
    assert.equal((await execute(journal,graph,{},"script",{format:"youtube"})).state,"Completed");
    assert.equal(calls,2);assert(journal.snapshot().events.some(({event})=>event==="Invalidated"));
  }finally{journal.close();}
});

test("can cancel a live run and persist a distinct approval state", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "dvs-cancel-")), "journal.sqlite");
  const journal = new Journal(file);
  const inspector = new Journal(file);
  type Outputs = { step: { value: string } };
  try {
    const gate: Registry<object, Outputs> = { step: {
      version: 1, run: () => { throw new AwaitingApproval("review"); },
    } };
    assert.equal((await execute(journal, gate, {}, "step", { format: "shorts" })).state, "AwaitingApproval");
    const work: Registry<object, Outputs> = { step: { version: 2, run: async (_ctx, _get, { signal }) => {
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      return { value: "done" };
    } } };
    const pending = execute(journal, work, {}, "step", { format: "shorts" });
    assert(inspector.cancel());
    assert.equal((await pending).state, "Cancelled");
  } finally { inspector.close(); journal.close(); }
});

test("pauses a live run through the persistent journal and can resume from its checkpoint graph", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "dvs-pause-")), "journal.sqlite");
  const journal = new Journal(file);
  const controller = new Journal(file);
  type Outputs = { step: { value: string } };
  let started!: () => void;
  const isStarted = new Promise<void>((resolve) => { started = resolve; });
  const graph: Registry<object, Outputs> = { step: { version: 1, run: async (_ctx, _get, {signal}) => {
    started();
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), {once: true}));
    return {value: "finished"};
  } } };
  try {
    const pending = execute(journal, graph, {}, "step", {format: "youtube"});
    await isStarted;
    assert(controller.pause());
    assert.equal((await pending).state, "Paused");
    assert.equal(controller.snapshot().runs[0]?.state, "Paused");
    assert(controller.resume(String(controller.snapshot().runs[0]?.id)));
  } finally { controller.close(); journal.close(); }
});

test("pauses a production stage in WaitingForQuota and persists its next availability time", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "dvs-quota-stage-")), "journal.sqlite");
  const journal = new Journal(file);
  type Outputs = { narration: { value: string } };
  const graph: Registry<object, Outputs> = { narration: { version: 1, run: () => {
    throw new GoogleQuotaWaitError("local-quota", "gemini-3.8-flash-tts", "2026-12-09T08:00:00.000Z", "wait");
  } } };
  try {
    const result = await execute(journal, graph, {}, "narration", { format: "youtube" });
    assert.equal(result.state, "WaitingForQuota");
    assert.equal(journal.snapshot().runs[0].state, "WaitingForQuota");
    assert.equal(journal.snapshot().stages[0].state, "WaitingForQuota");
    assert.match(String(journal.snapshot().events.at(-1)?.details), /2026-12-09/);
  } finally { journal.close(); }
});

test("continues independent production work while a Google-dependent stage waits for quota", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "dvs-quota-parallel-")), "journal.sqlite");
  const journal = new Journal(file);
  type Outputs = { remote: { value: string }; local: { value: string }; final: { value: string } };
  let localRuns = 0;
  const graph: Registry<object, Outputs> = {
    remote: { version: 1, run: () => { throw new GoogleQuotaWaitError("local-quota", "gemini-3.8-flash", "2026-12-09T08:00:00.000Z", "wait"); } },
    local: { version: 1, run: () => ({ value: String(++localRuns) }) },
    final: { version: 1, deps: ["remote", "local"], run: () => ({ value: "done" }) },
  };
  try {
    const result = await execute(journal, graph, {}, "final", { format: "youtube" });
    assert.equal(result.state, "WaitingForQuota");
    assert.equal(localRuns, 1);
    const stages = journal.snapshot().stages as { stage: string; state: string }[];
    assert.equal(stages.find(({ stage }) => stage === "local")?.state, "Completed");
    assert.equal(stages.find(({ stage }) => stage === "final")?.state, "Pending");
  } finally { journal.close(); }
});

test("resumes the same quota-waiting run and reuses its completed dependency checkpoint",async()=>{
  const file=join(mkdtempSync(join(tmpdir(),"dvs-quota-resume-")),"journal.sqlite");const journal=new Journal(file);
  let upstreamCalls=0,remoteCalls=0;const graph:Registry<object,{upstream:{value:string};remote:{value:string}}>={
    upstream:{version:1,run:()=>({value:String(++upstreamCalls)})},
    remote:{version:1,deps:["upstream"],run:(_ctx,get)=>{remoteCalls++;if(remoteCalls===1)throw new LlmQuotaWaitError("groq","test-model",new Date(Date.now()-1000).toISOString());return{value:get("upstream").value};}},
  };
  try{
    const paused=await execute(journal,graph,{},"remote",{format:"youtube"});assert.equal(paused.state,"WaitingForQuota");
    const originalId=paused.id;const resumed=await execute(journal,graph,{},"remote",{format:"youtube",resumeRunId:originalId});
    assert.equal(resumed.state,"Completed");assert.equal(resumed.id,originalId);assert.equal(upstreamCalls,1);assert.equal(remoteCalls,2);
    assert.equal((journal.snapshot(originalId).runs as {state:string}[])[0]?.state,"Completed");
    assert(journal.snapshot(originalId).events.some(({event})=>event==="Resumed"));
  }finally{journal.close();}
});

test("quota auto-resume exposes only the latest project run, not historical waiting retries",async()=>{
  const file=join(mkdtempSync(join(tmpdir(),"dvs-latest-quota-run-")),"journal.sqlite");const journal=new Journal(file);
  const graph:Registry<object,{script:{value:string}}>={script:{version:1,run:()=>{throw new LlmQuotaWaitError("groq","model",new Date(Date.now()+60_000).toISOString());}}};
  try{
    const first=await execute(journal,graph,{},"script",{format:"youtube"});
    const second=await execute(journal,graph,{},"script",{format:"youtube"});
    assert.equal(first.state,"WaitingForQuota");assert.equal(second.state,"WaitingForQuota");
    assert.deepEqual((journal.waitingQuotaRuns() as {id:string}[]).map(({id})=>id),[second.id]);
    assert.equal((journal.snapshot().runs as {id:string}[]).length,2);
  }finally{journal.close();}
});
