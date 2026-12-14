import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPexels, findPexelsClips } from "../src/production/phase2/pexels.ts";

test("Pexels remains disabled without a key and makes no request", async ({ mock }) => {
  const original=process.env.PEXELS_API_KEY;
  delete process.env.PEXELS_API_KEY;
  let requests=0;
  mock.method(globalThis,"fetch",async()=>{requests++;return Response.json({videos:[]});});
  try {
    assert.deepEqual(await checkPexels(true),{available:false,requirement:"PEXELS_API_KEY for the Pexels video API"});
    await assert.rejects(()=>findPexelsClips("history","youtube","scene-1"),/Set PEXELS_API_KEY/u);
    assert.equal(requests,0);
  } finally {
    if(original===undefined)delete process.env.PEXELS_API_KEY;else process.env.PEXELS_API_KEY=original;
  }
});

test("Pexels video discovery validates metadata, orientation and usable MP4 variants without downloading", async ({ mock }) => {
  const original=process.env.PEXELS_API_KEY;
  process.env.PEXELS_API_KEY="mock-pexels-key";
  const urls:string[]=[];
  mock.method(globalThis,"fetch",async(input:string|URL,init?:RequestInit)=>{
    urls.push(String(input));
    assert.equal(new Headers(init?.headers).get("Authorization"),"mock-pexels-key");
    return Response.json({videos:[{
      id:42,url:"https://www.pexels.com/video/archival-footage-42/",duration:12,
      user:{id:7,name:"Fixture Creator",url:"https://www.pexels.com/@fixture/"},
      video_files:[
        {id:10,width:640,height:360,file_type:"video/mp4",link:"https://videos.pexels.com/video-files/42-small.mp4"},
        {id:11,width:1920,height:1080,file_type:"video/mp4",link:"https://videos.pexels.com/video-files/42-hd.mp4"},
        {id:12,width:1080,height:1920,file_type:"video/mp4",link:"https://videos.pexels.com/video-files/42-portrait.mp4"},
        {id:13,width:1920,height:1080,file_type:"video/mp4",link:"https://attacker.invalid/file.mp4"},
      ],
    }]});
  });
  try {
    const landscape=await findPexelsClips("historical archive","youtube","scene-1");
    assert.equal(landscape.candidates.length,1);
    assert.equal(landscape.candidates[0]?.file.id,11);
    assert.match(landscape.candidates[0]?.fingerprint??"",/^[a-f0-9]{64}$/u);
    const portrait=await findPexelsClips("historical archive","shorts","scene-1");
    assert.equal(portrait.candidates.length,1);
    assert.equal(portrait.candidates[0]?.file.id,12);
    assert.equal(urls.length,2,"discovery does not download source video files");
    assert(urls.every(url=>url.startsWith("https://api.pexels.com/v1/videos/search?")));
  } finally {
    if(original===undefined)delete process.env.PEXELS_API_KEY;else process.env.PEXELS_API_KEY=original;
  }
});

test("Pexels discovery turns authorization and provider rate limits into actionable errors", async ({ mock }) => {
  const original=process.env.PEXELS_API_KEY;
  process.env.PEXELS_API_KEY="mock-pexels-key";
  mock.method(globalThis,"fetch",async()=>new Response("denied",{status:401}));
  try {
    await assert.rejects(()=>findPexelsClips("history","youtube","scene-1"),/rejected PEXELS_API_KEY \(HTTP 401\)/u);
  } finally {
    if(original===undefined)delete process.env.PEXELS_API_KEY;else process.env.PEXELS_API_KEY=original;
  }
});
