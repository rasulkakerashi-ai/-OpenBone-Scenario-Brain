import test from "node:test";
import assert from "node:assert/strict";
import { applySparseAdditiveOverlay } from "../src/sparse-overlay-native.js";

function fixture() {
  const calls = [];
  const client = {
    async listTools() {
      return { tools: ["create_animation", "set_keys", "add_layer", "add_state"].map(name => ({ name })) };
    },
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      const value = name === "create_animation" ? { id: "anim-1" } :
        name === "add_layer" ? { id: "layer-1" } : { ok: true };
      return { content: [{ type: "text", text: JSON.stringify(value) }] };
    }
  };
  return { client, calls };
}
const plan = {
  status: "planned", blend: "add", duration: 1.4,
  tracks: [{ boneId: "arm.L", property: "rotation", setupValue: 12, keys: [
    { time: 0, value: 0, curve: "easeInOut" },
    { time: 0.7, value: 32, curve: "easeInOut" },
    { time: 1.4, value: 0, curve: "easeInOut" }
  ] }]
};

test("materializes sparse deltas as native animation keys and additive layer", async () => {
  const { client, calls } = fixture();
  const result = await applySparseAdditiveOverlay(client, {
    stateMachine: "story", layerName: "gesture_overlay", animationName: "wave_overlay", plan
  });
  assert.equal(result.status, "applied");
  assert.equal(result.blend, "add");
  assert.deepEqual(calls.map(call => call.name), [
    "create_animation", "set_keys", "add_layer", "add_state"
  ]);
  assert.equal(calls[1].args.target, "bone");
  assert.equal(calls[1].args.id, "arm.L");
  assert.equal(calls[1].args.keys[0].value, 12, "native keys must be absolute values");
  assert.equal(calls[1].args.keys[1].value, 44);
  assert.equal(calls[2].args.blend, "add");
  assert.equal(calls[3].args.layer, "layer-1");
});

test("preflights all required native tools before mutating", async () => {
  const { client, calls } = fixture();
  client.listTools = async () => ({ tools: [{ name: "create_animation" }] });
  await assert.rejects(() => applySparseAdditiveOverlay(client, {
    stateMachine: "story", layerName: "overlay", animationName: "wave", plan
  }), /missing required tool/);
  assert.equal(calls.length, 0);
});

test("rejects malformed plans before making native calls", async () => {
  const { client, calls } = fixture();
  const invalid = { ...plan, tracks: [{ ...plan.tracks[0], keys: [{ time: 1, value: 0 }, { time: 0, value: 1 }] }] };
  await assert.rejects(() => applySparseAdditiveOverlay(client, {
    stateMachine: "story", layerName: "overlay", animationName: "wave", plan: invalid
  }), /invalid key/);
  assert.equal(calls.length, 0);
});
