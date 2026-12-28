import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectOpenBone, toolText } from "../src/openbone-client.js";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";
import { buildSequenceWithClient } from "../src/state-machine-builder.js";

const directory = await mkdtemp(join(tmpdir(), "openbone-scenario-brain-"));
const projectPath = join(directory, "ci-character.obone");
const previewPath = join(directory, "ci-preview.gif");
let client;

try {
  client = await connectOpenBone();
  const project = JSON.parse(toolText(await client.callTool({
    name: "new_project",
    arguments: { name: "Scenario Brain CI Character", path: projectPath, width: 320, height: 240 }
  })));

  assert.ok(project.rootBone, "OpenBone should return the new project's root bone id");

  const operations = [
    ["add_bone", { name: "body", parent: project.rootBone, length: 60, x: 0, y: 0 }],
    ["add_slot", { name: "body", bone: "body" }],
    ["add_shape", { slot: "body", shape: "rect", width: 36, height: 72, fill: "#55aadd" }],
    ["create_animation", { name: "walk", duration: 1 }],
    ["set_keys", {
      animation: "walk", target: "bone", id: "body", property: "rotation", replace: true,
      keys: [{ time: 0, value: -8 }, { time: 0.5, value: 8 }, { time: 1, value: -8 }]
    }],
    ["create_animation", { name: "talk", duration: 1 }],
    ["set_keys", {
      animation: "talk", target: "bone", id: "body", property: "rotation", replace: true,
      keys: [{ time: 0, value: 0 }, { time: 0.5, value: 2 }, { time: 1, value: 0 }]
    }]
  ];

  for (const [name, args] of operations) {
    toolText(await client.callTool({ name, arguments: args }));
  }

  const scenario = parseScenario([
    "Character: ci_actor | Test actor | integration fixture",
    "Scene: MCP integration",
    "Action: ci_actor | walks across the stage | 1",
    "Dialogue: ci_actor | Hello from the integration test | 1"
  ].join("\n"));
  const plan = compileScenario(scenario, { fps: 24 });

  const result = await buildSequenceWithClient(client, projectPath, plan, { previewPath });
  assert.equal(result.status, "preview-rendered");
  assert.equal(result.statesCreated, 2);
  const preview = await stat(previewPath);
  assert.ok(preview.size > 100, "OpenBone should write a non-empty GIF preview");

  console.log(JSON.stringify({
    integration: "passed",
    openBoneTools: "MCP stdio",
    statesCreated: result.statesCreated,
    previewBytes: preview.size
  }));
} finally {
  if (client) await client.close().catch(() => {});
  await rm(directory, { recursive: true, force: true });
}
