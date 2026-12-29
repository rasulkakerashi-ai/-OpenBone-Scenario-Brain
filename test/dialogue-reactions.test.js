import test from "node:test";
import assert from "node:assert/strict";
import { createDialogueReactions } from "../src/dialogue-reactions.js";

const characters = [{ id: "sara", name: "Sara", role: "curious" }, { id: "ali", name: "Ali", role: "careful" }];
const speaker = { id: "scene-1-beat-1", kind: "dialogue", characterId: "sara", start: 0, end: 2, localStart: 0, duration: 2 };

test("creates a listener beat with matching timing and role metadata", () => {
  const reactions = createDialogueReactions({ sceneId: "scene-1", characters, beats: [speaker, { id: "scene-1-beat-2", kind: "dialogue", characterId: "ali", start: 3, end: 4, localStart: 3, duration: 1 }] });
  assert.equal(reactions.length, 2);
  assert.deepEqual(reactions[0], {
    id: "scene-1-reaction-scene-1-beat-1", kind: "action", characterId: "ali",
    characterName: "Ali", characterRole: "careful", content: "listens attentively",
    localStart: 0, start: 0, duration: 2, end: 2, generated: true,
    reactionForBeatId: "scene-1-beat-1"
  });
  assert.equal(reactions[1].characterId, "sara");
});

test("turns surprised dialogue into a native surprise reaction", () => {
  const reactions = createDialogueReactions({
    sceneId: "scene-1", characters,
    beats: [{ ...speaker, content: "What? Really!" }, { ...speaker, id: "scene-1-beat-2", characterId: "ali", start: 3, end: 4 }]
  });
  assert.equal(reactions[0].content, "looks surprised and gasps");
});

test("turns clear agreement into a native nod reaction", () => {
  const reactions = createDialogueReactions({
    sceneId: "scene-1", characters,
    beats: [{ ...speaker, content: "Yes, exactly!" }, { ...speaker, id: "scene-1-beat-2", characterId: "ali", start: 3, end: 4 }]
  });
  assert.equal(reactions[0].content, "nods in agreement");
});

test("skips reactions when the listener is busy", () => {
  const busy = { id: "scene-1-beat-2", kind: "dialogue", characterId: "ali", start: 1, end: 3, localStart: 1, duration: 2 };
  assert.deepEqual(createDialogueReactions({ sceneId: "scene-1", characters, beats: [speaker, busy] }), []);
});

test("turns clear disagreement into a head-shake reaction", () => {
  const reactions = createDialogueReactions({
    sceneId: "scene-1", characters,
    beats: [{ ...speaker, content: "No, that is not right." }, { ...speaker, id: "scene-1-beat-2", characterId: "ali", start: 3, end: 4 }]
  });
  assert.equal(reactions[0].content, "shakes head in disagreement");
});

test("supports explicitly addressed reactions in a three-character cast", () => {
  const cast = [...characters, { id: "reza", name: "Reza", role: "observer" }];
  const beats = [
    { ...speaker, targetCharacterIds: ["ali", "reza"] },
    { ...speaker, id: "scene-1-beat-2", characterId: "ali", start: 3, end: 4 },
    { ...speaker, id: "scene-1-beat-3", characterId: "reza", start: 4, end: 5 }
  ];
  const reactions = createDialogueReactions({ sceneId: "scene-1", characters: cast, beats });
  assert.deepEqual(reactions.filter(beat => beat.reactionForBeatId === speaker.id).map(beat => beat.characterId), ["ali", "reza"]);
});

test("does not guess an audience for a group dialogue without recipients", () => {
  const cast = [...characters, { id: "reza", name: "Reza" }];
  const beats = [speaker, { ...speaker, id: "b2", characterId: "ali", start: 3, end: 4 }, { ...speaker, id: "b3", characterId: "reza", start: 4, end: 5 }];
  assert.deepEqual(createDialogueReactions({ sceneId: "scene-1", characters: cast, beats }), []);
});

test("skips only the addressed listener who is occupied", () => {
  const cast = [...characters, { id: "reza", name: "Reza" }];
  const beats = [
    { ...speaker, targetCharacterIds: ["ali", "reza"] },
    { id: "busy", kind: "action", characterId: "ali", start: 1, end: 3 },
    { ...speaker, id: "b2", characterId: "ali", start: 4, end: 5 },
    { ...speaker, id: "b3", characterId: "reza", start: 4, end: 5 }
  ];
  const reactions = createDialogueReactions({ sceneId: "scene-1", characters: cast, beats });
  assert.equal(reactions.some(beat => beat.reactionForBeatId === speaker.id && beat.characterId === "ali"), false);
  assert.equal(reactions.some(beat => beat.reactionForBeatId === speaker.id && beat.characterId === "reza"), true);
});
