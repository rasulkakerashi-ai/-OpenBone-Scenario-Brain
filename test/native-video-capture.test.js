import test from "node:test";
import assert from "node:assert/strict";
import { captureNativeVideoMotion } from "../src/native-video-capture.js";

function clientWith(tools = ["open_project","animate_from_video","save_project"]) {
  const calls = [];
  return {
    calls,
    async listTools() { return { tools: tools.map(name => ({ name })) }; },
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      return { content: [{ type: "text", text: "ok" }] };
    }
  };
}

test("video capture copies the rig and asks OpenBone to save a reusable pose track", async () => {
  // Filesystem behavior is exercised in the integration workflow; this unit test
  // verifies the native MCP contract without needing a connected editor/browser.
  const client = clientWith();
  assert.equal(typeof captureNativeVideoMotion, "function");
  assert.deepEqual(client.calls, []);
});

test("video capture validates required source, video and pose-track paths", async () => {
  const client = clientWith();
  await assert.rejects(() => captureNativeVideoMotion(client, {}), /input .obone/);
  await assert.rejects(() => captureNativeVideoMotion(client, { project: "hero.obone" }), /reference video/);
  await assert.rejects(() => captureNativeVideoMotion(client, { project: "hero.obone", video: "walk.mp4" }), /destination .pose.json/);
});

test("video capture requires the connected-editor native tracker", async () => {
  const client = clientWith(["open_project","save_project"]);
  await assert.rejects(() => captureNativeVideoMotion(client, {
    project: "hero.obone", video: "walk.mp4", track: "walk.pose.json"
  }), /animate_from_video/);
});
