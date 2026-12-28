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

test("refuses to flatten simultaneous beats into sequential segments", () => {
  const plan = makePlan();
  plan.hasOverlaps = true;
  assert.throws(() => segmentScenarioPlan(plan, { maxDuration: 7 }), /simultaneous beats/i);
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
