import test from "node:test";
import assert from "node:assert/strict";
import { planNativeLipSyncPass } from "../src/dialogue-audio.js";

const plan = {
  scenes: [{ beats: [
    { id: "s1-dialogue", kind: "dialogue", characterId: "sara" },
    { id: "s1-action", kind: "action", characterId: "sara" },
    { id: "s1-other", kind: "dialogue", characterId: "ali" }
  ] }]
};
const matching = { matches: [
  { beatId: "s1-dialogue", animationName: "occ_s1_dialogue_speak" },
  { beatId: "s1-action", animationName: "occ_s1_action_walk" },
  { beatId: "s1-other", animationName: "talk" }
] };
const availableTools = new Set(["import_audio", "lip_sync"]);

test("plans native lip sync only for dialogue occurrence clips with explicit WAV and mouth slot", () => {
  const tasks = planNativeLipSyncPass({
    plan, matching,
    dialogueAudio: { "s1-dialogue": "voices/sara.wav", "s1-action": "voices/action.wav" },
    mouthSlots: { sara: "Mouth" }, mouthMappings: { sara: { rest: "rest", closed: "closed", small: "small", open: "open", wide: "wide", round: "round" } },
    availableTools
  });
  assert.deepEqual(tasks, [{
    beatId: "s1-dialogue",
    characterId: "sara",
    path: "voices/sara.wav",
    slot: "Mouth",
    animation: "occ_s1_dialogue_speak",
    mapping: { rest: "rest", closed: "closed", small: "small", open: "open", wide: "wide", round: "round" }
  }]);
});

test("does not plan lip sync without native tools, an audio path, or a mouth slot", () => {
  assert.deepEqual(planNativeLipSyncPass({
    plan, matching, dialogueAudio: { "s1-dialogue": "voices/sara.wav" },
    mouthSlots: { sara: "Mouth" }, availableTools: new Set(["import_audio"])
  }), []);
  assert.deepEqual(planNativeLipSyncPass({
    plan, matching, dialogueAudio: {}, mouthSlots: { sara: "Mouth" }, availableTools
  }), []);
  assert.deepEqual(planNativeLipSyncPass({
    plan, matching, dialogueAudio: { "s1-dialogue": "voices/sara.mp3" }, mouthSlots: { sara: "Mouth" }, availableTools
  }), []);
  const partialMapping = planNativeLipSyncPass({
    plan, matching, dialogueAudio: { "s1-dialogue": "voices/sara.wav" }, mouthSlots: { sara: "Mouth" },
    mouthMappings: { sara: { open: "mouth_open" } }, availableTools
  });
  assert.equal(partialMapping[0].mapping, undefined);
  assert.deepEqual(planNativeLipSyncPass({
    plan, matching, dialogueAudio: { "s1-dialogue": "voices/sara.wav" },
    mouthSlots: {}, availableTools
  }), []);
});
