import test from "node:test";
import assert from "node:assert/strict";
import { applyNativeMotionCapture } from "../src/native-motion-capture.js";

function fakeClient({ tools, responses = {} }) {
  const calls = [];
  return {
    calls,
    async listTools() { return { tools: tools.map(name => ({ name })) }; },
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      return { content: [{ type: "text", text: JSON.stringify(responses[name] ?? { ok: true }) }] };
    }
  };
}

const required = ["animate_from_pose_track","smooth_keys","lock_feet","inspect_pose","render_gif"];

test("native motion capture uses OpenBone tracking, cleanup, inspection and rendering tools", async () => {
  const client = fakeClient({ tools: required });
  const result = await applyNativeMotionCapture(client, {
    trackPath: "/tmp/walk.pose.json", animation: "walk_profile",
    bones: [
      { id: "hip", name: "hips" }, { id: "lt", name: "left-thigh" },
      { id: "la", name: "left-ankle" }, { id: "rt", name: "right-thigh" },
      { id: "ra", name: "right-ankle" }, { id: "head", name: "head" }
    ],
    frontSide: "right", duration: 2.5, out: "/tmp/walk.gif"
  });
  assert.deepEqual(client.calls.map(call => call.name), [
    "animate_from_pose_track","smooth_keys","lock_feet","inspect_pose","inspect_pose","render_gif"
  ]);
  assert.equal(client.calls[0].args.frontSide, "right");
  assert.equal(client.calls[0].args.mapping.hip, "hips");
  assert.equal(client.calls[0].args.mapping.lt, "leftThigh");
  assert.deepEqual(client.calls[2].args.bones, ["la","ra"]);
  assert.equal(client.calls[5].args.out, "/tmp/walk.gif");
  assert.equal(result.animation, "walk_profile");
});

test("native motion capture refuses missing saved tracks and missing native tools", async () => {
  const client = fakeClient({ tools: required });
  await assert.rejects(() => applyNativeMotionCapture(client, {}), /saved .pose.json/);
  const incomplete = fakeClient({ tools: ["animate_from_pose_track"] });
  await assert.rejects(() => applyNativeMotionCapture(incomplete, { trackPath: "/tmp/a.pose.json" }), /missing native motion tool/);
});

test("native motion capture rejects invalid body-part mappings", async () => {
  const client = fakeClient({ tools: required });
  await assert.rejects(() => applyNativeMotionCapture(client, {
    trackPath: "/tmp/a.pose.json", mapping: { torso: "wholeBody" }
  }), /Unsupported OpenBone pose-track body part/);
});
