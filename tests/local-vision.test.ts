import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("local vision requires consent and capability, caches validated descriptions",async()=>{
  const root=mkdtempSync(join(tmpdir(),"dvs-vision-test-"));process.env.DVS_WORKSPACE=root;
  try{
    const {analyzeLocalImage}=await import("../src/production/phase2/local-vision.ts");
    const image=join(root,"image.png");writeFileSync(image,"test-image-bytes");
    const signal=new AbortController().signal,options={endpoint:"http://127.0.0.1:11434",model:"vision-test",authorized:true};
    let generations=0;
    const request:typeof fetch=async(url)=>{
      if(String(url).endsWith("/api/show"))return Response.json({capabilities:["vision"]});
      generations++;return Response.json({response:JSON.stringify({subjects:["shape"],actions:[],environment:"studio",objects:[],style:"flat",visibleText:[],relationships:[],relevance:"unknown",uncertainty:[],description:"A shape"})});
    };
    await assert.rejects(analyzeLocalImage(image,1,{...options,authorized:false},signal,request),/authorization/);
    await assert.rejects(analyzeLocalImage(image,1,{...options,endpoint:"https://example.com"},signal,request),/local/);
    await assert.rejects(analyzeLocalImage(image,1,options,signal,async()=>Response.json({capabilities:[]})),/vision/);
    assert.equal((await analyzeLocalImage(image,1,options,signal,request)).analysis.description,"A shape");
    await analyzeLocalImage(image,2,options,signal,request);assert.equal(generations,1);
  }finally{rmSync(root,{recursive:true,force:true});}
});
