import { strict as assert } from "node:assert";
import { test } from "node:test";
import { apiRaw, getLocalApiHealth } from "../src/ui/api.ts";

test("local health payload status is read as data, not a service response envelope",async()=>{
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(input)=>{
    assert.equal(String(input),"/api/health");
    return new Response(JSON.stringify({status:"ready",mode:"local"}),{status:200,headers:{"Content-Type":"application/json"}});
  };
  try{
    assert.deepEqual(await getLocalApiHealth(),{status:"ready",mode:"local"});
  }finally{
    globalThis.fetch=originalFetch;
  }
});

test("local API errors include actionable schema field paths",async()=>{
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async()=>new Response(JSON.stringify({status:"blocked",error:"Validation failed",validationErrors:[{path:"visualPacing.averageSeconds",code:"too_small",message:"Must be at least 3"}]}),{status:422,headers:{"Content-Type":"application/json"}});
  try{await assert.rejects(apiRaw("config-registries/video"),/visualPacing\.averageSeconds: Must be at least 3/u);}
  finally{globalThis.fetch=originalFetch;}
});
