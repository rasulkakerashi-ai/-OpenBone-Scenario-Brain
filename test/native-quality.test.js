import test from "node:test";
import assert from "node:assert/strict";
import { planNativeFootLockPass } from "../src/native-quality.js";

const plan = {
  fps: 24,
  scenes: [{ beats: [
    { id: "walk-1", characterId: "sara", kind: "action", content: "walks across the room" },
    { id: "talk-1", characterId: "sara", kind: "dialogue", content: "Hello" }
  ] }]
};
const matching = { matches: [
  { beatId: "walk-1", animationName: "occ_walk_1" },
  { beatId: "talk-1", animationName: "occ_talk_1" },
  { beatId: "walk-1", animationName: "walk_source" }
] };

test("plans native OpenBone foot locking only for locomotion occurrence clips with foot targets", () => {
  const tasks = planNativeFootLockPass({
    plan, matching,
    characterRigs: { sara: { bones: [
      { id: "foot-left", name: "foot_L" },
      { id: "ankle-right", name: "ankle_R" },
      { id: "shin", name: "shin" }
    ] } },
    availableTools: new Set(["lock_feet"])
  });
  assert.equal(tasks.length, 1);
  assert.deepEqual(tasks[0], {
    tool: "lock_feet",
    arguments: { animation: "occ_walk_1", bones: ["foot-left", "ankle-right"], fps: 24, threshold: 1, height: 1 }
  });
});

test("does not mutate source clips or run when native tool / foot targets are absent", () => {
  const base = { plan, matching, bones: [{ id: "shin", name: "shin" }] };
  assert.deepEqual(planNativeFootLockPass({ ...base, availableTools: new Set() }), []);
  assert.deepEqual(planNativeFootLockPass({ ...base, availableTools: new Set(["lock_feet"]) }), []);
});
