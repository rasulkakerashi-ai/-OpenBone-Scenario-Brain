import test from "node:test";
import assert from "node:assert/strict";
import { buildSegmentRenderPlan, segmentScenarioPlan } from "../src/segment-planner.js";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";

function makePlan() {
  return compileScenario(parseScenario([
    "Title: A long afternoon",
    "Character: sara | Sara | explorer",
    "Character: ali | Ali | friend",
    "Scene: At the gate",
    "Action: sara | walks to the gate | 4",
    "Dialogue: ali | Wait for me | 3",
    "Scene: In the garden",
    "Action: sara | opens the gate | 5",
    "Dialogue: sara | We made it | 4",
    "Action: ali | waves | 3"
  ].join("\n")), { autoDialogueReactions: false });
}

test("segments long stories at beat boundaries and preserves global time and scene identity", () => {
  const plan = makePlan();
  const result = segmentScenarioPlan(plan, { maxDuration: 7, maxBeats: 2 });
  assert.equal(result.status, "segmented-plan-only");
  assert.equal(result.segmentCount, 3);
  assert.deepEqual(result.segments.map(segment => segment.duration), [7, 5, 7]);
  assert.equal(result.segments[0].scenes[0].title, "At the gate");
  assert.equal(result.segments[1].scenes[0].sourceSceneId, "scene-2");
  assert.equal(result.segments[0].scenes[0].beats[0].segmentStart, 0);
  assert.equal(result.segments[1].scenes[0].beats[0].segmentStart, 0);
  assert.equal(result.segments[1].sourceStart, 7);
  assert.equal(result.segments[2].sourceEnd, plan.duration);
  assert.equal(result.segments[0].continuity.nextSegment, "segment-002");
  assert.equal(result.segments[1].continuity.previousSegment, "segment-001");
  assert.deepEqual(result.segments[1].characters, ["sara"]);
  assert.match(result.segments[0].continuity.note, /not fabricated/);
});

test("never cuts a dialogue or action beat to satisfy segment duration", () => {
  const plan = makePlan();
  assert.throws(
    () => segmentScenarioPlan(plan, { maxDuration: 3 }),
    /longer than the 3s segment limit/
  );
});

test("keeps cross-character overlapping dialogue and listener reactions together", () => {
  const plan = makePlan();
  plan.scenes[0].beats.push({
    id: "listener-reaction", kind: "action", characterId: "ali", characterName: "Ali",
    content: "listens attentively", start: 0, end: 4, duration: 4, localStart: 0
  });
  plan.hasOverlaps = true;
  const segmented = segmentScenarioPlan(plan, { maxDuration: 7, maxBeats: 1 });
  const first = segmented.segments[0];
  const renderPlan = buildSegmentRenderPlan(plan, first);
  const simultaneous = first.scenes.flatMap(scene => scene.beats).filter(beat => beat.start === 0);
  assert.equal(first.duration, 4);
  assert.equal(simultaneous.length, 2, "overlap cluster may exceed maxBeats but must remain atomic");
  assert.equal(renderPlan.hasOverlaps, true);
  assert.equal(renderPlan.characters.length, 2);
});

test("rejects overlapping beats on the same character and clusters beyond max duration", () => {
  const sameCharacter = makePlan();
  sameCharacter.scenes[0].beats.push({
    id: "sara-overlap", kind: "action", characterId: "sara",
    content: "jumps", start: 1, end: 2, duration: 1, localStart: 1
  });
  assert.throws(() => segmentScenarioPlan(sameCharacter, { maxDuration: 7 }), /same character/i);

  const tooLong = makePlan();
  tooLong.scenes[0].beats.push({
    id: "ali-long", kind: "action", characterId: "ali",
    content: "listens", start: 0, end: 8, duration: 8, localStart: 0
  });
  assert.throws(() => segmentScenarioPlan(tooLong, { maxDuration: 7 }), /longer than the 7s segment limit/);
});

test("validates segment limits", () => {
  const plan = makePlan();
  assert.throws(() => segmentScenarioPlan(plan, { maxDuration: 0 }), /Maximum segment duration/);
  assert.throws(() => segmentScenarioPlan(plan, { maxBeats: 0 }), /Maximum beats/);
});

test("keeps all beats exactly once across segments", () => {
  const plan = makePlan();
  const result = segmentScenarioPlan(plan, { maxDuration: 6 });
  const original = plan.scenes.flatMap(scene => scene.beats.map(beat => beat.id));
  const segmented = result.segments.flatMap(segment => segment.scenes.flatMap(scene => scene.beats.map(beat => beat.id)));
  assert.deepEqual(segmented, original);
});


test("builds segment-local plans with zero-based timestamps and only active characters", () => {
  const plan = makePlan();
  const segmented = segmentScenarioPlan(plan, { maxDuration: 7, maxBeats: 2 });
  const second = buildSegmentRenderPlan(plan, segmented.segments[1]);
  assert.equal(second.duration, 5);
  assert.deepEqual(second.characters.map(character => character.id), ["sara"]);
  assert.equal(second.scenes[0].beats[0].start, 0);
  assert.equal(second.scenes[0].beats[0].end, 5);
  assert.equal(second.scenes[0].beats[0].localStart, 0);
  assert.equal(second.sourceSegment.sourceStart, 7);
  assert.equal(second.status, "segment-render-plan");
});
