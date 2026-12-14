import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const {isolatedRemotionRoot}=await import("../src/production/phase2/finish.ts");

test("Remotion uses a stable workspace-isolated writable cache root",()=>{
  const root=isolatedRemotionRoot();
  assert.ok(resolve(root).startsWith(resolve(tmpdir())));
  assert.equal(JSON.parse(readFileSync(join(root,"package.json"),"utf8")).name,"dark-video-studio-remotion-cache-root");
  assert.equal(realpathSync(join(root,"src")),realpathSync("src"));
  assert.equal(readFileSync(join(root,"tsconfig.json"),"utf8"),readFileSync("tsconfig.json","utf8"));
  assert.ok(!root.includes(join("node_modules",".cache","webpack")));
  assert.equal(existsSync(join(root,"src","index.ts")),true);
});
