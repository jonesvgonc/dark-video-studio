import assert from "node:assert/strict";
import { test } from "node:test";

const {apiArray}=await import("../src/ui/api.ts");
const originalFetch=globalThis.fetch;
test.after(()=>{globalThis.fetch=originalFetch;});

test("UI list client unwraps direct and nested application-service list envelopes",async()=>{
  const rows=[{version:2,createdAt:"2026-12-11T12:00:00.000Z"},{version:1,createdAt:"2026-12-10T12:00:00.000Z"}];
  globalThis.fetch=async()=>new Response(JSON.stringify({data:{data:rows}}),{status:200,headers:{"Content-Type":"application/json"}});
  assert.deepEqual(await apiArray("creative/creators/test/versions"),rows);
  globalThis.fetch=async()=>new Response(JSON.stringify({data:rows}),{status:200,headers:{"Content-Type":"application/json"}});
  assert.deepEqual(await apiArray("creative/creators/test/versions"),rows);
});
