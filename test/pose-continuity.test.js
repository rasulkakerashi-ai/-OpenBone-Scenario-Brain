import test from "node:test";
import assert from "node:assert/strict";
import { buildPoseHandoff, comparePoseSnapshots, measureAdjacentPoseContinuity, normalizePoseSnapshot, verifyPoseHandoff } from "../src/pose-continuity.js";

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

test("builds local transform handoffs and avoids full-turn rotation snaps", () => {
  const from = normalizePoseSnapshot([{ bone: "arm", worldX: 0, worldY: 0, worldRotation: 350, local: { x: 2, y: 3, rotation: 350 } }]);
  const to = normalizePoseSnapshot([{ bone: "arm", worldX: 0, worldY: 0, worldRotation: 10, local: { x: 8, y: 9, rotation: 10 } }]);
  const handoff = buildPoseHandoff(from, to, 0.2);
  assert.equal(handoff.duration, 0.2);
  assert.deepEqual(handoff.bones[0].from, { x: 2, y: 3, rotation: 350 });
  assert.deepEqual(handoff.bones[0].to, { x: 8, y: 9, rotation: 370 });
  assert.equal(buildPoseHandoff(from, from), null);
  assert.throws(() => buildPoseHandoff(from, to, 0), /positive/);
});

test("verifies generated handoff start and end poses against measured OpenBone snapshots", () => {
  const from = normalizePoseSnapshot([{ bone: "arm", worldX: 2, worldY: 3, worldRotation: 350, local: { x: 2, y: 3, rotation: 350 } }]);
  const to = normalizePoseSnapshot([{ bone: "arm", worldX: 8, worldY: 9, worldRotation: 10, local: { x: 8, y: 9, rotation: 10 } }]);
  const handoff = buildPoseHandoff(from, to, 0.2);
  const end = normalizePoseSnapshot([{ bone: "arm", worldX: 8, worldY: 9, worldRotation: 370, local: { x: 8, y: 9, rotation: 370 } }]);
  const result = verifyPoseHandoff(from, end, handoff);
  assert.equal(result.valid, true);
  assert.equal(result.checkedBones, 1);
  assert.equal(result.maxEndError, 0);
  const bad = verifyPoseHandoff(from, from, handoff);
  assert.equal(bad.valid, false);
});


test("measures and targets handoffs with character-specific bone IDs", async () => {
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
    boneIdsByCharacter: { actor: { arm: "actor-arm-id" } }
  });
  assert.equal(result.checks[0].handoff.bones[0].id, "actor-arm-id");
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
