import test from "node:test";
import assert from "node:assert/strict";
import { buildRootTranslationKeys, findRootMotionBone, rootMotionOffset } from "../src/root-motion.js";

test("prefers a character hip/pelvis over a generic stage root", () => {
  const result = findRootMotionBone([
    { id: "stage", name: "root" },
    { id: "hip", name: "hip" },
    { id: "torso", name: "torso" }
  ]);
  assert.equal(result.id, "hip");
});

test("rebases a later clip to the measured previous end without changing source keys", () => {
  const source = [{ target: "bone", id: "hip", property: "x", keys: [
    { time: 0, value: 0, curve: "linear" },
    { time: 1, value: 80, curve: "easeInOut" }
  ] }];
  const offset = rootMotionOffset({ x: 80, y: 4 }, { x: 0, y: 0 });
  const result = buildRootTranslationKeys(source, "hip", { x: 0, y: 0 }, { x: 30, y: 0 }, offset, 1);
  assert.deepEqual(result[0].keys, [
    { time: 0, value: 80, curve: "linear" },
    { time: 1, value: 110, curve: "linear" }
  ]);
  assert.deepEqual(source[0].keys.map(key => key.value), [0, 80]);
  assert.deepEqual(result[1].keys.map(key => key.value), [4, 4]);
});

test("adds constant root translation keys when a clip has no root translation track", () => {
  const result = buildRootTranslationKeys([], "hip", { x: 12, y: 5 }, { x: 12, y: 5 }, { x: 90, y: -3 }, 0.8);
  assert.deepEqual(result.map(item => item.keys.map(key => key.value)), [[102, 102], [2, 2]]);
});

test("rejects incomplete measured root positions", () => {
  assert.throws(() => rootMotionOffset(null, { x: NaN, y: 0 }), /measured current start/);
  assert.throws(() => buildRootTranslationKeys([], "hip", { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 0 }, 0), /positive/);
});


test("selects root motion only inside the requested character rig", () => {
  const result = findRootMotionBone([
    { id: "actor-hip", name: "hip" },
    { id: "friend-hip", name: "hip" },
    { id: "stage-root", name: "root" }
  ], ["hip"], ["friend-hip"]);
  assert.equal(result.id, "friend-hip");
});


test("recognizes OpenBone collision-renamed root bones without a separator", () => {
  const result = findRootMotionBone([
    { id: "friend-root", name: "ScenarioRig2" },
    { id: "friend-hip", name: "hip2" }
  ], ["ScenarioRig2", "hip2"], ["friend-root", "friend-hip"]);
  assert.equal(result.id, "friend-hip");
});
