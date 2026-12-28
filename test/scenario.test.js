import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";

test("parses Persian scenario labels and preserves character dialogue", async () => {
  const source = await readFile(new URL("../examples/short-scene.txt", import.meta.url), "utf8");
  const parsed = parseScenario(source);
  const plan = compileScenario(parsed);
  assert.equal(plan.characters.length, 2);
  assert.equal(plan.scenes.length, 1);
  assert.equal(plan.scenes[0].beats[1].kind, "dialogue");
  assert.equal(plan.scenes[0].beats[1].characterName, "سارا");
  assert.equal(plan.scenes[0].beats[1].start, 2);
  assert.equal(plan.status, "plan-only");
});

test("supports English directives and explicit durations", () => {
  const parsed = parseScenario([
    "Title: Test",
    "Character: alex | Alex | explorer",
    "Scene: Forest",
    "Action: alex | walks forward | 1.5",
    "Dialogue: alex | Hello there | 2"
  ].join("\n"));
  const plan = compileScenario(parsed, { fps: 30 });
  assert.equal(plan.fps, 30);
  assert.equal(plan.duration, 3.5);
});

test("rejects undeclared characters instead of guessing", () => {
  assert.throws(() => parseScenario("Scene: Test\nDialogue: ghost | Boo"), /must be declared/);
});

test("rejects empty scenes", () => {
  assert.throws(() => parseScenario("Character: a | A\nScene: Empty"), /has no action or dialogue/);
});

test("rejects invalid fps", () => {
  const parsed = parseScenario("Character: a | A\nAction: a | waits");
  assert.throws(() => compileScenario(parsed, { fps: 0 }), /FPS/);
});
