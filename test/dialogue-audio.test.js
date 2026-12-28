import test from "node:test";
import assert from "node:assert/strict";
import { planNativeDialogueAudioPass, planNativeLipSyncPass } from "../src/dialogue-audio.js";

const plan = {
  scenes: [{ beats: [
    { id: "s1-dialogue", kind: "dialogue", characterId: "sara" },
    { id: "s1-action", kind: "action", characterId: "sara" },
    { id: "s1-other", kind: "dialogue", characterId: "ali" },
    { id: "s1-mp3", kind: "dialogue", characterId: "sara" },
    { id: "s1-bad", kind: "dialogue", characterId: "ali" }
  ] }]
};
const matching = { matches: [
  { beatId: "s1-dialogue", animationName: "occ_s1_dialogue_speak" },
  { beatId: "s1-action", animationName: "occ_s1_action_walk" },
  { beatId: "s1-other", animationName: "talk" },
  { beatId: "s1-mp3", animationName: "occ_s1_mp3_speak" },
  { beatId: "s1-bad", animationName: "occ_s1_bad_speak" }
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

test("plans dialogue audio playback independently from WAV lip-sync and mouth slots", () => {
  const result = planNativeDialogueAudioPass({
    plan, matching,
    dialogueAudio: {
      "s1-dialogue": "voices/sara.wav",
      "s1-mp3": "voices/sara_take.mp3",
      "s1-other": "voices/ali.ogg",
      "s1-action": "voices/not-dialogue.wav",
      "missing": "voices/missing.wav",
      "s1-bad": "voices/no-audio.txt"
    }
  });
  assert.deepEqual(result.tasks, [
    { beatId: "s1-dialogue", characterId: "sara", path: "voices/sara.wav", animation: "occ_s1_dialogue_speak", format: "wav" },
    { beatId: "s1-mp3", characterId: "sara", path: "voices/sara_take.mp3", animation: "occ_s1_mp3_speak", format: "mp3" }
  ]);
  assert.equal(result.skipped.length, 4);
  assert.match(result.skipped.find(item => item.beatId === "s1-other").reason, /occurrence animation/);
  assert.match(result.skipped.find(item => item.beatId === "s1-bad").reason, /WAV, MP3, OGG and FLAC/);
});
