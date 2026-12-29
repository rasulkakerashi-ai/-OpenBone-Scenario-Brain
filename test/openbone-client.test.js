import test from "node:test";
import assert from "node:assert/strict";
import { toolText, summarizeOpenBoneStructure } from "../src/openbone-client.js";

test("extracts text from a successful MCP tool result", () => {
  assert.equal(toolText({ content: [{ type: "text", text: "ready" }] }), "ready");
});

test("surfaces MCP tool errors", () => {
  assert.throws(() => toolText({
    isError: true,
    content: [{ type: "text", text: "project file not found" }]
  }), /project file not found/);
});

test("handles a result without text content", () => {
  assert.equal(toolText({ content: [{ type: "image", data: "x" }] }), "");
});

import { openBoneLaunchConfig } from "../src/openbone-client.js";

test("uses cmd.exe to launch the MCP server on Windows", () => {
  const config = openBoneLaunchConfig("win32", { ComSpec: "C:\\Windows\\System32\\cmd.exe" }, () => false);
  assert.equal(config.command, "C:\\Windows\\System32\\cmd.exe");
  assert.deepEqual(config.args, ["/d", "/s", "/c", "npx.cmd --yes @openbone/mcp@0.6.2 --no-bridge"]);
});

test("uses npx directly on Linux", () => {
  const config = openBoneLaunchConfig("linux", {}, () => false);
  assert.equal(config.command, "npx");
  assert.deepEqual(config.args, ["--yes", "@openbone/mcp@0.6.2", "--no-bridge"]);
});

test("runs the pinned local MCP JavaScript entrypoint directly on Windows and Linux", () => {
  for (const platform of ["linux", "win32"]) {
    const config = openBoneLaunchConfig(platform, { ComSpec: "cmd.exe" }, () => true);
    assert.equal(config.command, "node");
    assert.match(config.args[0], /node_modules[\\/]@openbone[\\/]mcp[\\/]dist[\\/]bin\.js$/);
    assert.deepEqual(config.args.slice(1), ["--no-bridge"]);
  }
});


test("summarizes exact native bones, slots, skins and attachment names without inventing mappings", () => {
  const report = summarizeOpenBoneStructure({
    skeleton: {
      bones: [{ id: "root", name: "root" }, { id: "arm", name: "left-upper-arm", parent: "root" }],
      slots: [{ id: "torso-slot", name: "torso", bone: "root" }]
    },
    skins: [{
      name: "default",
      attachments: {
        torso: { shirt: { type: "mesh" } },
        face: { eyes: { type: "region" } }
      }
    }]
  });
  assert.deepEqual(report.counts, { bones: 2, slots: 1, skins: 1, attachments: 2 });
  assert.deepEqual(report.bones[1], { id: "arm", name: "left-upper-arm", parent: "root", bone: null });
  assert.deepEqual(report.slots[0], { id: "torso-slot", name: "torso", parent: null, bone: "root" });
  assert.deepEqual(report.attachments.map(item => [item.skin, item.slot, item.name, item.type]), [
    ["default", "torso", "shirt", "mesh"],
    ["default", "face", "eyes", "region"]
  ]);
});

test("returns an empty structure for incomplete native document sections", () => {
  assert.deepEqual(summarizeOpenBoneStructure({}), {
    counts: { bones: 0, slots: 0, skins: 0, attachments: 0 },
    bones: [], slots: [], skins: [], attachments: []
  });
});
