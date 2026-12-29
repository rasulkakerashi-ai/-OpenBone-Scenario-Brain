import test from "node:test";
import assert from "node:assert/strict";
import { planSparseAdditiveOverlay } from "../src/sparse-overlay.js";

const bones = [
  { id: "head", name: "head", rotation: 12, x: 0, y: 0 },
  { id: "arm", name: "left-arm", rotation: 30, x: 0, y: 0 },
  { id: "hand", name: "right-hand", rotation: -5, x: 0, y: 0 },
  { id: "torso", name: "torso", rotation: 0, x: 0, y: 0 },
  { id: "leg", name: "left-thigh", rotation: -90, x: 0, y: 0 },
  { id: "root", name: "root", rotation: 0, x: 0, y: 0 }
];

test("converts absolute procedural keys to setup-pose-relative additive deltas", () => {
  const result = planSparseAdditiveOverlay({
    motion: { type: "wave", duration: 1, timelines: [
      { boneId: "head", property: "rotation", keys: [{ time: 0, value: 12 }, { time: 1, value: 20 }] },
      { boneId: "arm", property: "rotation", keys: [{ time: 0, value: 30 }, { time: 1, value: 55 }] }
    ] },
    bones
  });
  assert.equal(result.status, "planned");
  assert.equal(result.blend, "add");
  assert.deepEqual(result.selectedBones, ["head", "arm"]);
  assert.deepEqual(result.tracks[0].keys.map(key => key.value), [0, 8]);
  assert.deepEqual(result.tracks[1].keys.map(key => key.value), [0, 25]);
});

test("excludes legs and root motion from a gesture overlay", () => {
  const result = planSparseAdditiveOverlay({
    motion: { duration: 1, timelines: [
      { boneId: "leg", property: "rotation", keys: [{ time: 0, value: -90 }, { time: 1, value: -60 }] },
      { boneId: "root", property: "x", keys: [{ time: 0, value: 0 }, { time: 1, value: 40 }] },
      { boneId: "head", property: "rotation", keys: [{ time: 0, value: 12 }, { time: 1, value: 15 }] }
    ] },
    bones
  });
  assert.equal(result.tracks.length, 1);
  assert.equal(result.tracks[0].boneId, "head");
  assert.equal(result.skippedTracks.filter(item => item.reason === "group-not-allowed").length, 2);
});

test("rejects unknown bones, unsupported properties and malformed timelines", () => {
  const result = planSparseAdditiveOverlay({
    motion: { duration: 1, timelines: [
      { boneId: "missing", property: "rotation", keys: [{ time: 0, value: 0 }, { time: 1, value: 1 }] },
      { boneId: "head", property: "scaleX", keys: [{ time: 0, value: 1 }, { time: 1, value: 2 }] },
      { boneId: "arm", property: "rotation", keys: [{ time: 0, value: 30 }, { time: 1, value: 40 }, { time: 0.5, value: 35 }] }
    ] },
    bones
  });
  assert.equal(result.status, "skipped");
  assert.deepEqual(result.tracks, []);
  assert.deepEqual(result.skippedTracks.map(item => item.reason), [
    "unknown-bone", "property-not-supported", "invalid-key-timing-or-value"
  ]);
});

test("enforces the sparse track budget instead of creating a broad overlay", () => {
  const result = planSparseAdditiveOverlay({
    motion: { duration: 1, timelines: [
      { boneId: "head", property: "rotation", keys: [{ time: 0, value: 12 }, { time: 1, value: 14 }] },
      { boneId: "arm", property: "rotation", keys: [{ time: 0, value: 30 }, { time: 1, value: 40 }] }
    ] },
    bones,
    maxTracks: 1
  });
  assert.equal(result.status, "skipped");
  assert.deepEqual(result.tracks, []);
  assert.equal(result.skippedTracks.at(-1).reason, "track-limit-exceeded");
});
