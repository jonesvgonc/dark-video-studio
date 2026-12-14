import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const sandbox=mkdtempSync(join(tmpdir(),"dvs-pexels-import-"));
const previousWorkspace=process.env.DVS_WORKSPACE;
process.env.DVS_WORKSPACE=sandbox;
const [{Store},{ffmpeg},{findPexelsClips,importPexelsClip,pexelsSelection}]=await Promise.all([
  import("../src/production/store.ts"),import("../src/production/io.ts"),import("../src/production/phase2/pexels.ts"),
]);
if(previousWorkspace===undefined)delete process.env.DVS_WORKSPACE;else process.env.DVS_WORKSPACE=previousWorkspace;

test("approved Pexels video imports are validated, cached and retain licensing provenance",async(t)=>{
  const {mock}=t;
  t.after(()=>rmSync(sandbox,{recursive:true,force:true}));
  const originalKey=process.env.PEXELS_API_KEY;process.env.PEXELS_API_KEY="mock-pexels-key";
  const source=join(sandbox,"source.mp4");ffmpeg(["-f","lavfi","-i","color=c=navy:s=1920x1080:r=24:d=1","-c:v","libx264","-pix_fmt","yuv420p",source]);
  const sourceBytes=readFileSync(source);let sourceDownloads=0;let detailRequests=0;
  const response={id:42,url:"https://www.pexels.com/video/archival-footage-42/",duration:1,
    user:{id:7,name:"Fixture Creator",url:"https://www.pexels.com/@fixture/"},
    video_files:[{id:11,width:1920,height:1080,file_type:"video/mp4",link:"https://videos.pexels.com/video-files/42-hd.mp4"}]};
  mock.method(globalThis,"fetch",async(input:string|URL)=>{
    const url=new URL(String(input));
    if(url.hostname==="api.pexels.com"&&url.pathname.endsWith("/search"))return Response.json({videos:[response]});
    if(url.hostname==="api.pexels.com"&&url.pathname.endsWith("/42")){detailRequests++;return Response.json(response);}
    if(url.hostname==="videos.pexels.com"){sourceDownloads++;return new Response(sourceBytes,{headers:{"content-type":"video/mp4","content-length":String(sourceBytes.length)}});}
    throw new Error("Unexpected mocked provider URL");
  });
  const store=new Store(join(sandbox,".studio","pexels-fixture"),"phase2");
  try{
    const search=await findPexelsClips("archival footage","youtube","scene-42");
    const candidate=search.candidates[0];assert(candidate);
    store.approve("stock","youtube",candidate.fingerprint,"local-test-reviewer");
    const selection=pexelsSelection.parse({format:"youtube",candidate});
    const imported=await importPexelsClip(store,"pexels-fixture","scene-42",selection,new AbortController().signal);
    assert.equal(imported.rights.kind,"licensed");
    assert.equal(imported.rights.sourceUrl,candidate.url);
    assert.equal(imported.rights.creatorUrl,candidate.user.url);
    assert.equal(imported.rights.licenseUrl,"https://www.pexels.com/license/");
    assert.equal(detailRequests,1);assert.equal(sourceDownloads,1);
    const cached=await importPexelsClip(store,"pexels-fixture","scene-42",selection,new AbortController().signal);
    assert.deepEqual(cached,imported);
    assert.equal(detailRequests,1,"cache replay does not re-fetch Pexels metadata");
    assert.equal(sourceDownloads,1,"cache replay does not download the video again");
  }finally{
    store.close();if(originalKey===undefined)delete process.env.PEXELS_API_KEY;else process.env.PEXELS_API_KEY=originalKey;
  }
});
