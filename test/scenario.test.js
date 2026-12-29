import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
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

test("places multiple scenes on one continuous timeline", () => {
  const parsed = parseScenario([
    "Character: a | A",
    "Scene: First",
    "Action: a | waits | 2",
    "Scene: Second",
    "Action: a | walks | 3"
  ].join("\n"));
  const plan = compileScenario(parsed);
  assert.equal(plan.scenes[1].start, 2);
  assert.equal(plan.scenes[1].beats[0].localStart, 0);
  assert.equal(plan.scenes[1].beats[0].start, 2);
  assert.equal(plan.duration, 5);
});

test("schedules overlapping actions and dialogue at explicit scene-local times", () => {
  const parsed = parseScenario([
    "Character: sara | Sara",
    "Character: ali | Ali",
    "Scene: Conversation",
    "Action: sara | walks to Ali | 4 | 0",
    "Dialogue: ali | Wait for me | 2 | 1",
    "Action: ali | waves | 1 | 4"
  ].join("\n"));
  const plan = compileScenario(parsed);
  assert.equal(plan.planVersion, 2);
  assert.equal(plan.hasOverlaps, true);
  assert.equal(plan.scheduling, "scene-local-overlap");
  assert.deepEqual(plan.scenes[0].beats.map(beat => [beat.start, beat.end]), [[0, 4], [1, 3], [4, 5]]);
  assert.equal(plan.duration, 5);
  assert.deepEqual(plan.scenes[0].tracks.map(track => track.characterId), ["sara", "ali"]);
  assert.deepEqual(plan.scenes[0].tracks[0].beats.map(beat => beat.id), ["scene-1-beat-1"]);
  assert.deepEqual(plan.scenes[0].tracks[1].beats.map(beat => beat.id), ["scene-1-beat-2", "scene-1-beat-3"]);
});

test("keeps implicit beats sequential after the furthest scheduled end", () => {
  const parsed = parseScenario([
    "Character: a | A",
    "Action: a | first | 3 | 2",
    "Action: a | second | 1"
  ].join("\n"));
  const plan = compileScenario(parsed);
  assert.deepEqual(plan.scenes[0].beats.map(beat => beat.localStart), [2, 5]);
  assert.equal(plan.duration, 6);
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

test("CLI creates a nested output directory and writes a JSON plan", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-"));
  try {
    const input = fileURLToPath(new URL("../examples/short-scene.txt", import.meta.url));
    const output = join(directory, "nested", "sample.plan.json");
    const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
    const run = spawnSync(process.execPath, [cli, input, "--out", output], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const plan = JSON.parse(await readFile(output, "utf8"));
    assert.equal(plan.title, "کلید گمشده");
    assert.equal(plan.scenes[0].beats.length, 6);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("CLI writes a long-form segmented plan without modifying an OpenBone project", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-segments-"));
  try {
    const input = join(directory, "story.txt");
    const output = join(directory, "nested", "story.segments.json");
    await (await import("node:fs/promises")).writeFile(input, [
      "Title: Long story",
      "Character: sara | Sara",
      "Scene: Arrival",
      "Action: sara | walks to the gate | 4",
      "Dialogue: sara | I am here | 3",
      "Scene: Departure",
      "Action: sara | walks away | 4"
    ].join("\n"));
    const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
    const run = spawnSync(process.execPath, [cli, "segment", input, "--max-seconds", "5", "--out", output], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const segmented = JSON.parse(await readFile(output, "utf8"));
    assert.equal(segmented.segmentCount, 3);
    assert.ok(segmented.segments.every(segment => segment.duration <= 5));
    assert.match(run.stdout, /Planning only/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("adds a simultaneous listener reaction for two-character dialogue", () => {
  const parsed = parseScenario([
    "Character: sara | Sara | curious",
    "Character: ali | Ali | careful",
    "Scene: Conversation",
    "Dialogue: sara | I found it | 2",
    "Dialogue: ali | Let me see | 1"
  ].join("\n"));
  const plan = compileScenario(parsed);
  const reactions = plan.scenes[0].beats.filter(beat => beat.generated === true);
  assert.equal(reactions.length, 2);
  assert.equal(reactions[0].characterId, "ali");
  assert.equal(reactions[0].content, "listens attentively");
  assert.equal(reactions[0].reactionForBeatId, "scene-1-beat-1");
  assert.equal(reactions[0].start, 0);
  assert.equal(reactions[0].duration, 2);
  assert.equal(reactions[1].characterId, "sara");
  assert.equal(reactions[1].reactionForBeatId, "scene-1-beat-2");
  assert.equal(plan.hasOverlaps, true);
  assert.equal(plan.scenes[0].tracks.find(track => track.characterId === "ali").beats.length, 2);
});

test("compiles dialogue cues into distinct surprise and agreement reactions", () => {
  const parsed = parseScenario([
    "Character: sara | Sara",
    "Character: ali | Ali",
    "Scene: Emotional conversation",
    "Dialogue: sara | What? Really? | 2",
    "Dialogue: ali | Yes, exactly! | 2"
  ].join("\n"));
  const plan = compileScenario(parsed);
  const reactions = plan.scenes[0].beats.filter(beat => beat.generated);
  assert.deepEqual(reactions.map(beat => beat.content), [
    "looks surprised and gasps",
    "nods in agreement"
  ]);
  assert.equal(plan.scenes[0].tracks.find(track => track.characterId === "ali").beats[0].content, "looks surprised and gasps");
  assert.equal(plan.scenes[0].tracks.find(track => track.characterId === "sara").beats[1].content, "nods in agreement");
});

test("recognizes Persian surprise and agreement dialogue cues", () => {
  const parsed = parseScenario([
    "شخصیت: sara | سارا",
    "شخصیت: ali | علی",
    "صحنه: گفتگوی احساسی",
    "گفتگو: sara | واقعاً؟ باورم نمی‌شه! | 2",
    "گفتگو: ali | بله، درسته. | 2"
  ].join("\n"));
  const reactions = compileScenario(parsed).scenes[0].beats.filter(beat => beat.generated);
  assert.deepEqual(reactions.map(beat => beat.content), [
    "looks surprised and gasps",
    "nods in agreement"
  ]);
});

test("does not overlap a listener's existing action and supports opting out", () => {
  const parsed = parseScenario([
    "Character: sara | Sara",
    "Character: ali | Ali",
    "Scene: Conversation",
    "Dialogue: sara | Look at this | 3",
    "Action: ali | walks away | 2 | 1"
  ].join("\n"));
  assert.equal(compileScenario(parsed).scenes[0].beats.some(beat => beat.generated), false);
  assert.equal(compileScenario(parsed, { autoDialogueReactions: false }).scenes[0].beats.length, 2);
});

test("does not guess listeners in a cast larger than two", () => {
  const parsed = parseScenario([
    "Character: sara | Sara",
    "Character: ali | Ali",
    "Character: reza | Reza",
    "Scene: Group",
    "Dialogue: sara | Hello everyone | 2",
    "Action: ali | waits | 1",
    "Action: reza | waits | 1"
  ].join("\n"));
  assert.equal(compileScenario(parsed).scenes[0].beats.some(beat => beat.generated), false);
});

test("compiles English and Persian disagreement cues into native head-shake reactions", () => {
  const english = parseScenario([
    "Character: sara | Sara",
    "Character: ali | Ali",
    "Scene: Disagreement",
    "Dialogue: sara | No, that is not right. | 2",
    "Dialogue: ali | I understand. | 2"
  ].join("\n"));
  const englishReactions = compileScenario(english).scenes[0].beats.filter(beat => beat.generated);
  assert.equal(englishReactions[0].content, "shakes head in disagreement");

  const persian = parseScenario([
    "شخصیت: sara | سارا",
    "شخصیت: ali | علی",
    "صحنه: مخالفت",
    "گفتگو: sara | نه، اینطور نیست. | 2",
    "گفتگو: ali | متوجه شدم. | 2"
  ].join("\n"));
  const persianReactions = compileScenario(persian).scenes[0].beats.filter(beat => beat.generated);
  assert.equal(persianReactions[0].content, "shakes head in disagreement");
});

test("routes English and Persian group dialogue reactions to explicit recipients", () => {
  const english = parseScenario([
    "Character: sara | Sara",
    "Character: ali | Ali",
    "Character: reza | Reza",
    "Scene: Group conversation",
    "Dialogue: sara | No, I disagree. | 2 | 0 | to=ali,reza",
    "Dialogue: ali | I hear you. | 1 | 3",
    "Dialogue: reza | Let us discuss. | 1 | 3"
  ].join("\\n"));
  const englishPlan = compileScenario(english);
  const englishReactions = englishPlan.scenes[0].beats.filter(beat => beat.generated && beat.reactionForBeatId === "scene-1-beat-1");
  assert.deepEqual(englishReactions.map(beat => beat.characterId), ["ali", "reza"]);
  assert.ok(englishReactions.every(beat => beat.content === "shakes head in disagreement"));

  const persian = parseScenario([
    "شخصیت: sara | سارا",
    "شخصیت: ali | علی",
    "شخصیت: reza | رضا",
    "صحنه: گفتگو",
    "گفتگو: sara | واقعاً؟ | 2 | 0 | to=ali",
    "گفتگو: ali | بله | 1 | 3",
    "گفتگو: reza | من هم گوش می‌دهم | 1 | 3"
  ].join("\\n"));
  const persianReactions = compileScenario(persian).scenes[0].beats.filter(beat => beat.generated);
  assert.deepEqual(persianReactions.map(beat => beat.characterId), ["ali"]);
  assert.equal(persianReactions[0].content, "looks surprised and gasps");
});

test("rejects undeclared or self-addressed dialogue recipients", () => {
  const prefix = ["Character: sara | Sara", "Character: ali | Ali", "Scene: Group"];
  assert.throws(() => parseScenario([...prefix, "Dialogue: sara | Hello | 2 | 0 | to=ghost"].join("\\n")), /recipients must be declared/);
  assert.throws(() => parseScenario([...prefix, "Dialogue: sara | Hello | 2 | 0 | to=sara"].join("\\n")), /recipients must be declared/);
});
