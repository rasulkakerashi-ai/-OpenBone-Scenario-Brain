import test from "node:test";
import assert from "node:assert/strict";
import { planNativeFacialActingPass } from "../src/facial-acting.js";

const mouth = { mouth: { id: "slot-mouth", attachments: [
  "mouth_rest", "mouth_closed", "mouth_small", "mouth_open", "mouth_wide", "mouth_round"
] } };

test("plans a restrained surprise expression with a neutral return", () => {
  const [task] = planNativeFacialActingPass({ content: "looks surprised and gasps" }, mouth, 1.05);
  assert.equal(task.tool, "set_keys");
  assert.equal(task.arguments.target, "slot");
  assert.equal(task.arguments.id, "slot-mouth");
  assert.equal(task.arguments.property, "attachment");
  assert.deepEqual(task.arguments.keys.map(key => key.value), ["mouth_rest", "mouth_round", "mouth_round", "mouth_rest"]);
  assert.equal(task.arguments.keys.at(-1).time, 1.05);
});

test("maps agreement and sadness to available mouth attachments", () => {
  assert.equal(planNativeFacialActingPass({ content: "nods in agreement" }, mouth)[0].expression, "mouth_wide");
  assert.equal(planNativeFacialActingPass({ content: "looks sad and cries" }, mouth)[0].expression, "mouth_small");
});

test("skips rigs without a mouth slot or without the requested attachment", () => {
  assert.deepEqual(planNativeFacialActingPass({ content: "looks surprised" }, {}), []);
  assert.deepEqual(planNativeFacialActingPass({ content: "looks surprised" }, {
    mouth: { id: "m", attachments: ["mouth_rest", "mouth_small"] }
  }), []);
  assert.deepEqual(planNativeFacialActingPass({ content: "writes a letter" }, mouth), []);
});

test("adds native eye blinks without changing mouth or outfit slots", () => {
  const slots = {
    ...mouth,
    eyes: [
      { id: "left-eye-white", attachments: ["left-eye-white", "eye-closed"] },
      { id: "right-eye-white", attachments: ["right-eye-white", "eye-closed"] },
      { id: "left-iris", attachments: ["iris"] }
    ]
  };
  const tasks = planNativeFacialActingPass({ content: "Wow! That is surprising!" }, slots, 3.5);
  assert.equal(tasks.filter(task => task.expression === "mouth_round").length, 1);
  const blinks = tasks.filter(task => task.expression === "blink");
  assert.equal(blinks.length, 2);
  assert.deepEqual(blinks.map(task => task.arguments.id), ["left-eye-white", "right-eye-white"]);
  for (const task of blinks) {
    assert.equal(task.tool, "set_keys");
    assert.equal(task.arguments.target, "slot");
    assert.equal(task.arguments.property, "attachment");
    assert.ok(task.arguments.keys.some(key => key.value === "eye-closed"));
    assert.equal(task.arguments.keys.at(-1).time, 3.5);
  }
});

test("skips eye slots without an authored closed-eye attachment", () => {
  const tasks = planNativeFacialActingPass({ content: "speaks calmly" }, {
    eyes: [{ id: "eye", attachments: ["eye-open"] }]
  }, 2);
  assert.deepEqual(tasks, []);
});

test("uses authored eyebrow variants for surprise and anger without skin switching", () => {
  const slots = {
    brows: [
      { id: "left-brow", attachments: ["brow_neutral", "brow_raised", "brow_furrowed"] },
      { id: "right-brow", attachments: ["brow_neutral", "brow_raised", "brow_furrowed"] }
    ]
  };
  const surprise = planNativeFacialActingPass({ content: "Wow! Really?" }, slots, 2);
  assert.deepEqual(surprise.map(task => task.arguments.id), ["left-brow", "right-brow"]);
  assert.ok(surprise.every(task => task.expression === "brow_brow_raised"));
  assert.deepEqual(surprise[0].arguments.keys.map(key => key.value), [
    "brow_neutral", "brow_raised", "brow_raised", "brow_neutral"
  ]);
  const anger = planNativeFacialActingPass({ content: "She is angry" }, slots, 2);
  assert.ok(anger.every(task => task.expression === "brow_brow_furrowed"));
});

test("does not guess eyebrow variants when neutral or emotional art is missing", () => {
  assert.deepEqual(planNativeFacialActingPass({ content: "Wow!" }, {
    brows: [{ id: "brow", attachments: ["brow_base", "brow_raised"] }]
  }), []);
  assert.deepEqual(planNativeFacialActingPass({ content: "Wow!" }, {
    brows: [{ id: "brow", attachments: ["brow_neutral"] }]
  }), []);
});


test("plans facial acting on matched imported dialogue and generated listener-reaction clips", async () => {
  const { planNativeFacialActingForMatches } = await import("../src/facial-acting.js");
  const plan = { scenes: [{ beats: [
    { id: "line-1", kind: "dialogue", characterId: "mira", content: "Wow!" },
    { id: "reaction-1", kind: "action", characterId: "mira", content: "looks surprised and gasps", generated: true, reactionForBeatId: "line-other" },
    { id: "move-1", kind: "action", characterId: "mira", content: "walks" }
  ] }] };
  const characterRigs = { mira: { facialSlots: {
    mouth: { id: "mouth", attachments: ["mouth_rest", "mouth_round"] },
    eyes: [
      { id: "eye-left", attachments: ["eye-white", "eye-closed"] },
      { id: "eye-right", attachments: ["eye-white", "eye-closed"] }
    ]
  } } };
  const tasks = planNativeFacialActingForMatches({
    plan,
    matching: { matches: [
      { beatId: "line-1", animationName: "Imported_Dialogue_beat_1", animationDuration: 2.4 },
      { beatId: "reaction-1", animationName: "Generated_Listener_Reaction", animationDuration: 1.1 },
      { beatId: "move-1", animationName: "Imported_Walk", animationDuration: 1.2 }
    ] },
    characterRigs
  });
  assert.ok(tasks.length > 0);
  assert.ok(tasks.some(task => task.animation === "Imported_Dialogue_beat_1"));
  assert.ok(tasks.some(task => task.animation === "Generated_Listener_Reaction" && task.expression === "mouth_round"));
  assert.ok(tasks.filter(task => task.animation === "Generated_Listener_Reaction").every(task => task.beatId === "reaction-1"));
  assert.ok(tasks.some(task => task.arguments.id === "mouth"));
  assert.equal(tasks.some(task => task.animation === "Imported_Walk"), false);
});

test("plans native facial acting for explicitly authored emotional action beats", async () => {
  const { planNativeFacialActingForMatches } = await import("../src/facial-acting.js");
  const plan = { scenes: [{ beats: [
    { id: "surprise-action", kind: "action", characterId: "mira", content: "looks surprised and gasps", generated: false }
  ] }] };
  const characterRigs = { mira: { facialSlots: {
    mouth: { id: "mouth", attachments: ["mouth_rest", "mouth_round"] }
  } } };
  const tasks = planNativeFacialActingForMatches({
    plan,
    matching: { matches: [
      { beatId: "surprise-action", animationName: "Imported_Surprise_Action", animationDuration: 1.2 }
    ] },
    characterRigs
  });
  assert.ok(tasks.some(task => task.animation === "Imported_Surprise_Action" && task.expression === "mouth_round"));
});
