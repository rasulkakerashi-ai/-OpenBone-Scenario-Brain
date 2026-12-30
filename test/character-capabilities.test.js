import test from "node:test";
import assert from "node:assert/strict";
import { profileOpenBoneCharacter } from "../src/character-capabilities.js";

test("profiles an arbitrary native rig from observed hierarchy, constraints and clips", () => {
  const profile = profileOpenBoneCharacter({
    skeleton: {
      bones: [
        { id: "body", name: "creature_root" },
        { id: "wing", name: "left_wing", parent: "body" },
        { id: "paw", name: "front_left_paw", parent: "body" },
        { id: "tail", name: "Tail_01", parent: "body" }
      ],
      slots: [{ id: "body-slot", name: "body", bone: "body" }],
      skins: [{ name: "default", attachments: {} }],
      ikConstraints: [{ name: "front-paw-ik", bones: ["paw"], target: "ground-target" }]
    }
  }, [
    { id: "a1", name: "Walk Quadruped", duration: 1.2, timelines: [{ bone: "paw", keys: [{ time: 0 }, { time: 1 }] }] },
    { id: "a2", name: "Tail Flick", timelines: [{ bone: "tail", keys: [{ time: 0 }] }] }
  ], { valid: true });

  assert.equal(profile.status, "observed-structure-only");
  assert.equal(profile.species, "not-inferred");
  assert.equal(profile.counts.bones, 4);
  assert.deepEqual(profile.topology.rootBoneIds, ["body"]);
  assert.equal(profile.topology.maxHierarchyDepth, 1);
  assert.equal(profile.candidateSupportBones[0].name, "front_left_paw");
  assert.deepEqual(profile.actionCoverage.walk, ["Walk Quadruped"]);
  assert.equal(profile.nativeAnimations[0].keyedTimelineCount, 1);
  assert.equal(profile.constraints.length, 1);
  assert.equal(profile.safety.noMotionWasAuthored, true);
});

test("does not invent anatomy, species, motion or tracker compatibility from empty documents", () => {
  const profile = profileOpenBoneCharacter({});
  assert.equal(profile.species, "not-inferred");
  assert.deepEqual(profile.candidateLimbBones, []);
  assert.deepEqual(profile.candidateSupportBones, []);
  assert.deepEqual(profile.actionCoverage.walk, []);
  assert.equal(profile.safety.videoTrackerCompatibility, "not-established-by-document-inspection");
  assert.equal(profile.safety.nameHintsAreNotConfirmedMappings, true);
});

test("keeps ambiguous and arbitrary rig names as unknown instead of guessing a body type", () => {
  const profile = profileOpenBoneCharacter({
    skeleton: { bones: [{ id: "b0", name: "Bone_001" }, { id: "b1", name: "Segment_A", parent: "b0" }] }
  }, []);
  assert.deepEqual(profile.anatomicalNameHints.map(item => item.confidence), ["unknown", "unknown"]);
  assert.deepEqual(profile.topology.bones.map(item => item.depth), [0, 1]);
});
