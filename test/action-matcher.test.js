import test from "node:test";
import assert from "node:assert/strict";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";
import { matchPlanToAnimations } from "../src/action-matcher.js";

const clips = [
  { id: "anim-walk", name: "walk", duration: 1.2 },
  { id: "anim-talk", name: "talk", duration: 0.8 },
  { id: "anim-kneel", name: "kneel", duration: 1.5 }
];

test("matches action and dialogue only to real named clips", () => {
  const parsed = parseScenario([
    "Character: sara | Sara | curious",
    "Scene: Yard",
    "Action: sara | walks to the gate",
    "Dialogue: sara | Hello there"
  ].join("\n"));
  const result = matchPlanToAnimations(compileScenario(parsed), clips);
  assert.equal(result.readyForExecution, true);
  assert.equal(result.matches[0].animationName, "walk");
  assert.equal(result.matches[1].animationName, "talk");
});

test("supports Persian action matching", () => {
  const parsed = parseScenario([
    "شخصیت: sara | سارا | کنجکاو",
    "صحنه: حیاط",
    "کنش: sara | زانو می‌زند"
  ].join("\n"));
  const result = matchPlanToAnimations(compileScenario(parsed), clips);
  assert.equal(result.matches[0].animationName, "kneel");
});

test("matches surprise reactions before generic look actions", () => {
  for (const content of ["looks surprised and gasps", "جا می‌خورد و متعجب می‌شود"]) {
    const parsed = parseScenario([
      "Character: sara | Sara",
      `Action: sara | ${content}`
    ].join("\n"));
    const result = matchPlanToAnimations(compileScenario(parsed), [
      { id: "anim-look", name: "look", duration: 1.2 },
      { id: "anim-surprise", name: "surprise", duration: 1.05 }
    ]);
    assert.equal(result.readyForExecution, true, content);
    assert.equal(result.matches[0].animationName, "surprise", content);
  }
});

test("matches generated offer and receive clips in English and Persian", () => {
  for (const [content, clipName] of [
    ["Sara offers the book to Ali", "offer"],
    ["سارا کتاب را به علی تعارف می‌کند", "offer"],
    ["Ali receives the book from Sara", "receive"],
    ["علی کتاب را از سارا می‌گیرد", "receive"]
  ]) {
    const parsed = parseScenario([
      "Character: sara | Sara",
      `Action: sara | ${content}`
    ].join("\n"));
    const result = matchPlanToAnimations(compileScenario(parsed), [
      { id: `anim-${clipName}`, name: `sara_auto_${clipName}`, duration: 1.2 }
    ]);
    assert.equal(result.readyForExecution, true, content);
    assert.equal(result.matches[0].animationName, `sara_auto_${clipName}`, content);
  }
});

test("does not substitute idle for missing dialogue animation", () => {
  const parsed = parseScenario([
    "Character: sara | Sara",
    "Dialogue: sara | Hello"
  ].join("\n"));
  const result = matchPlanToAnimations(compileScenario(parsed), [{ id: "idle", name: "idle", duration: 2 }]);
  assert.equal(result.readyForExecution, false);
  assert.match(result.unmatched[0].reason, /not replaced with idle/);
});

test("accepts explicit per-beat clip mappings", () => {
  const parsed = parseScenario([
    "Character: sara | Sara",
    "Action: sara | searches beneath the stairs"
  ].join("\n"));
  const plan = compileScenario(parsed);
  const result = matchPlanToAnimations(plan, [{ id: "search", name: "search", duration: 2 }], {
    "searches beneath the stairs": "search"
  });
  assert.equal(result.readyForExecution, true);
  assert.equal(result.matches[0].reason, "explicit mapping");
});

test("blocks multi-character plans from single-rig execution", () => {
  const parsed = parseScenario([
    "Character: sara | Sara",
    "Character: ali | Ali",
    "Action: sara | walks",
    "Action: ali | walks"
  ].join("\n"));
  const result = matchPlanToAnimations(compileScenario(parsed), clips);
  assert.equal(result.readyForExecution, false);
  assert.equal(result.characterCount, 2);
});


test("matches generated nod and listening reaction clips", () => {
  for (const [content, clipName] of [
    ["nods to show agreement", "nod"],
    ["listens carefully", "listen"],
    ["سر تکان می‌دهد", "nod"],
    ["با دقت گوش می‌دهد", "listen"]
  ]) {
    const parsed = parseScenario([
      "Character: sara | Sara",
      `Action: sara | ${content}`
    ].join("\n"));
    const result = matchPlanToAnimations(compileScenario(parsed), [
      { id: `anim-${clipName}`, name: clipName, duration: 0.9 }
    ]);
    assert.equal(result.readyForExecution, true, content);
    assert.equal(result.matches[0].animationName, clipName, content);
  }
});

test("matches generated offer and receive clips in English and Persian", () => {
  for (const [content, clipName] of [
    ["offers the book to Ali", "offer"],
    ["receives the book from Sara", "receive"],
    ["به او کتاب می‌دهد", "offer"],
    ["کتاب را از او می‌گیرد", "receive"]
  ]) {
    const parsed = parseScenario([
      "Character: sara | Sara",
      `Action: sara | ${content}`
    ].join("\n"));
    const result = matchPlanToAnimations(compileScenario(parsed), [
      { id: `anim-${clipName}`, name: clipName, duration: 1.1 }
    ]);
    assert.equal(result.readyForExecution, true, content);
    assert.equal(result.matches[0].animationName, clipName, content);
  }
});

test("matches approach and retreat actions to direction-specific clips", () => {
  for (const [content, clipName] of [
    ["approaches Ali", "sara_auto_approach_left"],
    ["walks toward Sara", "sara_auto_approach_right"],
    ["retreats from Guard", "sara_auto_retreat_left"],
    ["backs away from Ali", "sara_auto_retreat_right"],
    ["به سارا نزدیک می‌شود", "sara_auto_approach_left"],
    ["از نگهبان عقب می‌رود", "sara_auto_retreat_right"]
  ]) {
    const parsed = parseScenario([
      "Character: sara | Sara",
      `Action: sara | ${content}`
    ].join("\n"));
    const result = matchPlanToAnimations(compileScenario(parsed), [
      { id: clipName, name: clipName, duration: 1.35 }
    ]);
    assert.equal(result.readyForExecution, true, content);
    assert.equal(result.matches[0].animationName, clipName, content);
  }
});

test("does not mistake a target-directed approach for a generic walk clip", () => {
  const parsed = parseScenario([
    "Character: sara | Sara",
    "Action: sara | walks toward Ali"
  ].join("\n"));
  const result = matchPlanToAnimations(compileScenario(parsed), [
    { id: "walk", name: "walk", duration: 1.2 }
  ]);
  assert.equal(result.readyForExecution, false);
  assert.match(result.unmatched[0].reason, /no matching animation clip found/);
});

test("matches Bandit02 native sprite-sequence actions by their real OpenBone clip names", () => {
  const banditClips = [
    { id: "anim_bandit_idle", name: "Idle", duration: 2 },
    { id: "anim_bandit_walk", name: "Walk", duration: 2 / 3 },
    { id: "anim_bandit_attack", name: "Attack", duration: 2 / 3 },
    { id: "anim_bandit_jump", name: "Jump", duration: 2 / 3 },
    { id: "anim_bandit_fall", name: "FallDown", duration: 2 / 3 },
    { id: "anim_bandit_hurt", name: "Hurt", duration: 2 / 3 },
    { id: "anim_bandit_die", name: "Die", duration: 2 / 3 }
  ];
  const cases = [
    ["walks across the courtyard", "Walk"],
    ["attacks the wooden target", "Attack"],
    ["jumps over the gap", "Jump"],
    ["falls down", "FallDown"],
    ["gets hurt by the trap", "Hurt"],
    ["dies after the final blow", "Die"],
    ["waits quietly", "Idle"],
    ["به هدف حمله می‌کند", "Attack"],
    ["از روی مانع می‌پرد", "Jump"],
    ["زمین می‌خورد", "FallDown"],
    ["زخمی می‌شود", "Hurt"],
    ["جان می‌دهد", "Die"]
  ];
  for (const [content, expected] of cases) {
    const parsed = parseScenario([
      "Character: bandit | Bandit 02",
      `Action: bandit | ${content}`
    ].join("\n"));
    const result = matchPlanToAnimations(compileScenario(parsed), banditClips);
    assert.equal(result.readyForExecution, true, content);
    assert.equal(result.matches[0].animationName, expected, content);
  }
});


test("does not fake a get-up action with Bandit02 idle", () => {
  const parsed = parseScenario([
    "Character: bandit | Bandit 02",
    "Action: bandit | gets back up and waits quietly"
  ].join("\\n"));
  const result = matchPlanToAnimations(compileScenario(parsed), [
    { id: "anim_bandit_idle", name: "Idle", duration: 2 },
    { id: "anim_bandit_fall", name: "FallDown", duration: 2 / 3 }
  ]);
  assert.equal(result.readyForExecution, false);
  assert.equal(result.matches.length, 0);
  assert.match(result.unmatched[0].reason, /no matching animation clip found/);
});
