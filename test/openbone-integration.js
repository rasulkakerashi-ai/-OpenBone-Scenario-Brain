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
    ["add_bone", { name: "torso", parent: project.rootBone, length: 60, x: 0, y: 0 }],
    ["add_slot", { name: "torso", bone: "torso" }],
    ["add_shape", { slot: "torso", shape: "rect", width: 36, height: 72, fill: "#55aadd" }],
    ["add_bone", { name: "head", parent: "torso", length: 24, x: 0, y: 42 }],
    ["add_slot", { name: "head", bone: "head" }],
    ["add_shape", { slot: "head", shape: "ellipse", width: 26, height: 26, fill: "#f0c090" }],
    ["add_bone", { name: "jaw", parent: "head", length: 8, x: 0, y: -8 }],
    ["add_bone", { name: "front-thigh", parent: "torso", length: 32, x: -10, y: -34, rotation: -90 }],
    ["add_bone", { name: "back-thigh", parent: "torso", length: 32, x: 10, y: -34, rotation: -90 }],
    ["add_bone", { name: "front-arm", parent: "torso", length: 28, x: -18, y: 24, rotation: 180 }],
    ["add_bone", { name: "back-arm", parent: "torso", length: 28, x: 18, y: 24, rotation: 180 }]
  ];

  for (const [name, args] of operations) {
    toolText(await client.callTool({ name, arguments: args }));
  }

  const scenario = parseScenario([
    "Character: ci_actor | Test actor | integration fixture",
    "Scene: MCP procedural motion integration",
    "Action: ci_actor | walks across the stage | 1",
    "Dialogue: ci_actor | Hello from the integration test | 1"
  ].join("\n"));
  const plan = compileScenario(scenario, { fps: 24 });

  const result = await buildSequenceWithClient(client, projectPath, plan, { previewPath });
  assert.equal(result.status, "preview-rendered");
  assert.equal(result.statesCreated, 2);
  assert.deepEqual(result.generatedMotions.map(item => item.type).sort(), ["talk", "walk"]);
  assert.ok(result.matching.readyForExecution);
  const preview = await stat(previewPath);
  assert.ok(preview.size > 100, "OpenBone should write a non-empty GIF preview");

  console.log(JSON.stringify({
    integration: "passed",
    openBoneTools: "MCP stdio",
    generatedMotions: result.generatedMotions.map(item => item.type),
    statesCreated: result.statesCreated,
    previewBytes: preview.size
  }));
} finally {
  if (client) await client.close().catch(() => {});
  await rm(directory, { recursive: true, force: true });
}
