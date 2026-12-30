import test from "node:test";
import assert from "node:assert/strict";
import { comparePoseSnapshots, measureAdjacentPoseContinuity, normalizePoseSnapshot } from "../src/pose-continuity.js";

const pose = (overrides = {}) => [
  { bone: "root", worldX: 0, worldY: 0, worldRotation: 0, local: { x: 0, y: 0, rotation: 0 }, ...overrides.root },
  { bone: "head", worldX: 0, worldY: 10, worldRotation: 350, local: { x: 0, y: 10, rotation: 350 }, ...overrides.head }
];

test("measures matching world-space bones within tolerance", () => {
  const result = comparePoseSnapshots(pose(), pose({
    root: { worldX: 1, worldY: 0, worldRotation: 2 },
    head: { worldX: 0, worldY: 11, worldRotation: 354 }
  }));
  assert.equal(result.continuous, true);
  assert.equal(result.comparedBones, 2);
  assert.equal(result.maxPositionDelta, 1);
  assert.equal(result.maxRotationDelta, 4);
});

test("uses shortest angular distance across the 360-degree boundary", () => {
  const result = comparePoseSnapshots(
    [{ bone: "root", worldX: 0, worldY: 0, worldRotation: 359, local: { x: 0, y: 0, rotation: 359 } }],
    [{ bone: "root", worldX: 0, worldY: 0, worldRotation: 1, local: { x: 0, y: 0, rotation: 1 } }]
  );
  assert.equal(result.maxRotationDelta, 2);
  assert.equal(result.continuous, true);
});

test("reports missing bones and outliers as discontinuities", () => {
  const result = comparePoseSnapshots(
    [{ bone: "root", worldX: 0, worldY: 0, worldRotation: 0, local: { x: 0, y: 0, rotation: 0 } }, { bone: "arm", worldX: 1, worldY: 0, worldRotation: 0, local: { x: 1, y: 0, rotation: 0 } }],
    [{ bone: "root", worldX: 20, worldY: 0, worldRotation: 40, local: { x: 20, y: 0, rotation: 40 } }, { bone: "leg", worldX: 0, worldY: 0, worldRotation: 0, local: { x: 0, y: 0, rotation: 0 } }]
  );
  assert.equal(result.continuous, false);
  assert.deepEqual(result.missingFrom, ["leg"]);
  assert.deepEqual(result.missingTo, ["arm"]);
  assert.equal(result.outliers.length, 1);
});

test("validates malformed pose payloads and tolerances", () => {
  assert.throws(() => normalizePoseSnapshot("not-json"), /invalid JSON/);
  assert.throws(() => normalizePoseSnapshot([]), /no measurable bones/);
  assert.throws(() => comparePoseSnapshots(pose(), pose(), { maxPositionDelta: -1 }), /tolerances/);
});

test("measures native pose continuity with character-specific bone IDs", async () => {
  const calls = [];
  const client = {
    async listTools() { return { tools: [{ name: "inspect_pose" }] }; },
    async callTool({ arguments: args }) {
      calls.push(args);
      const rotation = args.animation === "out" ? 0 : 20;
      return { content: [{ type: "text", text: JSON.stringify([
        { bone: "arm", worldX: 0, worldY: 0, worldRotation: rotation, local: { x: rotation, y: 0, rotation } }
      ]) }] };
    }
  };
  const plan = {
    scenes: [{ beats: [
      { id: "a", characterId: "actor" },
      { id: "b", characterId: "actor" }
    ] }]
  };
  const matching = { matches: [
    { beatId: "a", animationName: "out", animationDuration: 1 },
    { beatId: "b", animationName: "in", animationDuration: 1 }
  ] };
  const result = await measureAdjacentPoseContinuity(client, plan, matching, {
    bonesByCharacter: { actor: ["actor-arm-id"] },
  });
  assert.equal(result.checks[0].continuous, false);
  assert.equal("handoff" in result.checks[0], false, "diagnostics must not plan replacement animation keys");
  assert.deepEqual(calls.map(call => call.bones), [["actor-arm-id"], ["actor-arm-id"]]);
});


test("skips overlapping same-character beats instead of measuring a false sequential handoff", async () => {
  const calls = [];
  const client = {
    async listTools() { return { tools: [{ name: "inspect_pose" }] }; },
    async callTool({ arguments: args }) {
      calls.push(args);
      return { content: [{ type: "text", text: JSON.stringify(pose()) }] };
    }
  };
  const plan = { scenes: [{ beats: [
    { id: "walk", characterId: "actor", start: 0, end: 2 },
    { id: "talk", characterId: "actor", start: 1, end: 2.5 }
  ] }] };
  const matching = { matches: [
    { beatId: "walk", animationName: "walk_clip", animationDuration: 2 },
    { beatId: "talk", animationName: "talk_clip", animationDuration: 1.5 }
  ] };
  const result = await measureAdjacentPoseContinuity(client, plan, matching);
  assert.equal(result.checkedTransitions, 0);
  assert.equal(result.overlappingPairsSkipped, 1);
  assert.deepEqual(result.skippedOverlaps, [{ characterId: "actor", fromBeatId: "walk", toBeatId: "talk" }]);
  assert.equal(calls.length, 0, "overlapping layers must not trigger sequential pose inspection");
});
