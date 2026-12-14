import assert from "node:assert/strict";
import test from "node:test";
import { projectStudioDestinations } from "../src/ui/project-studio-destinations.ts";

test("project workspace studio actions preserve and encode project context", () => {
  const links = projectStudioDestinations("history / pt-BR");
  assert.deepEqual(links.map(({ id }) => id), ["visuals", "timeline", "youtube"]);
  assert.equal(links[0]?.href, "/visuals?projectId=history%20%2F%20pt-BR&tab=project");
  assert.equal(links[1]?.href, "/timeline?projectId=history%20%2F%20pt-BR");
  assert.equal(links[2]?.href, "/youtube?projectId=history%20%2F%20pt-BR");
});
