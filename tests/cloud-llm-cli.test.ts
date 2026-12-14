import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("llm models discover <provider> accepts and executes the fourth positional with the existing CLI", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "dvs-cloud-llm-cli-"));
  const saved = Object.fromEntries(["DVS_WORKSPACE", "GROQ_API_KEY"].map((key) => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const logs: string[] = [];
  let requestedUrl = "";
  let authorization = "";
  process.env.DVS_WORKSPACE = workspace;
  process.env.GROQ_API_KEY = "mock-cli-credential";
  globalThis.fetch = async (input, init) => {
    requestedUrl = String(input);
    authorization = new Headers(init?.headers).get("authorization") ?? "";
    return Response.json({ data: [{ id: "llama-3.3-70b-versatile", name: "Mock model", supported_parameters: ["response_format"] }] });
  };
  console.log = (...values: unknown[]) => { logs.push(values.join(" ")); };
  try {
    const { phaseMain } = await import("../src/production/phase2/cli.ts");
    await phaseMain(["llm", "models", "discover", "groq"]);
    const result = JSON.parse(logs.join("\n")) as { provider: string; discovered: number; models: Array<{id: string}> };
    assert.equal(requestedUrl, "https://api.groq.com/openai/v1/models");
    assert.equal(authorization, "Bearer mock-cli-credential");
    assert.equal(result.provider, "groq");
    assert.equal(result.discovered, 1);
    assert.equal(result.models[0]?.id, "llama-3.3-70b-versatile");
    assert.equal(logs.join("\n").includes("mock-cli-credential"), false);
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(workspace, { recursive: true, force: true });
  }
});
