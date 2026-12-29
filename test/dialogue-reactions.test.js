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

test("skips reactions when the listener is busy or the cast is larger than two", () => {
  const busy = { id: "scene-1-beat-2", kind: "dialogue", characterId: "ali", start: 1, end: 3, localStart: 1, duration: 2 };
  assert.deepEqual(createDialogueReactions({ sceneId: "scene-1", characters, beats: [speaker, busy] }), []);
  assert.deepEqual(createDialogueReactions({ sceneId: "scene-1", characters: [...characters, { id: "reza" }], beats: [speaker, busy] }), []);
});

test("turns clear disagreement into a head-shake reaction", () => {
  const reactions = createDialogueReactions({
    sceneId: "scene-1", characters,
    beats: [{ ...speaker, content: "No, that is not right." }, { ...speaker, id: "scene-1-beat-2", characterId: "ali", start: 3, end: 4 }]
  });
  assert.equal(reactions[0].content, "shakes head in disagreement");
});
