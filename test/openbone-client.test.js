import test from "node:test";
import assert from "node:assert/strict";
import { toolText } from "../src/openbone-client.js";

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

test("prefers the pinned local OpenBone MCP binary when installed", () => {
  const linux = openBoneLaunchConfig("linux", {}, () => true);
  assert.match(linux.command, /node_modules[\\/]\.bin[\\/]openbone-mcp$/);
  assert.deepEqual(linux.args, ["--no-bridge"]);

  const windows = openBoneLaunchConfig("win32", { ComSpec: "cmd.exe" }, () => true);
  assert.equal(windows.command, "cmd.exe");
  assert.match(windows.args[3], /openbone-mcp\.cmd" --no-bridge$/);
});
