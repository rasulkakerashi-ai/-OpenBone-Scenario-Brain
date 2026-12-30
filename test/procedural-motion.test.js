import test from "node:test";
import assert from "node:assert/strict";
import { buildProceduralMotion, inferMotionType } from "../src/procedural-motion.js";

const bones = [
  { id: "hip", name: "hip", rotation: 0, y: 120 },
  { id: "thigh-front", name: "front-thigh", rotation: -90, y: 0 },
  { id: "thigh-back", name: "back-thigh", rotation: -90, y: 0 },
  { id: "shin-front", name: "front-shin", rotation: 0, y: 0 },
  { id: "arm-front", name: "front-arm", rotation: 180, y: 0 },
  { id: "arm-back", name: "back-arm", rotation: 180, y: 0 },
  { id: "torso", name: "torso", rotation: 0, y: 0 },
  { id: "head", name: "head", rotation: 0, y: 0 },
  { id: "jaw", name: "jaw", rotation: 0, y: 0 }
];

test("recognizes Persian and English action phrases", () => {
  assert.equal(inferMotionType({ kind: "action", content: "سارا آرام راه می‌رود" }), "walk");
  assert.equal(inferMotionType({ kind: "action", content: "the character jumps" }), "jump");
  assert.equal(inferMotionType({ kind: "action", content: "walks toward Sara" }), "approach");
  assert.equal(inferMotionType({ kind: "dialogue", content: "سلام!" }), "talk");
});

test("builds walk keyframes from named leg and arm bones using absolute values", () => {
  const motion = buildProceduralMotion({ kind: "action", content: "walks to the door" }, bones, "Garden");
  assert.equal(motion.type, "walk");
  assert.ok(motion.duration > 0);
  const front = motion.timelines.find(item => item.boneId === "thigh-front");
  assert.equal(front.keys[0].value, -90);
  assert.notEqual(front.keys[1].value, -90);
  assert.equal(front.keys.at(-1).value, -90);
  const hipTravel = motion.timelines.find(item => item.boneId === "hip" && item.property === "x");
  assert.equal(hipTravel.keys.at(-1).value, 85);
  const stationary = buildProceduralMotion({ kind: "action", content: "walks in place" }, bones, "Garden");
  assert.equal(stationary.timelines.some(item => item.boneId === "hip" && item.property === "x"), false);
});

test("uses native IK foot targets instead of fighting thigh and shin constraints", () => {
  const rig = [
    ...bones,
    { id: "left-foot-target", name: "left-foot-target", x: -25, y: -82 },
    { id: "right-foot-target", name: "right-foot-target", x: 25, y: -73 },
    { id: "left-forearm", name: "left-forearm", rotation: 0 },
    { id: "right-forearm", name: "right-forearm", rotation: 0 },
    { id: "left-hand", name: "left-hand", rotation: 0 },
    { id: "right-hand", name: "right-hand", rotation: 0 }
  ];
  const walk = buildProceduralMotion({ kind: "action", content: "walks in place" }, rig, "IK Walk");
  assert.ok(walk.timelines.some(track => track.boneId === "left-foot-target" && track.property === "x"));
  assert.ok(walk.timelines.some(track => track.boneId === "right-foot-target" && track.property === "y"));
  assert.equal(walk.timelines.some(track => /thigh|shin/.test(track.boneId) && track.property === "rotation"), false,
    "IK-owned leg bones must not receive competing direct rotation keys");
  assert.ok(walk.timelines.some(track => track.boneId === "left-forearm"), "forearms should counter-swing with the upper arms");
  assert.ok(walk.timelines.some(track => track.boneId === "left-hand"), "hands should have subtle follow-through");
  assert.equal(walk.timelines.some(track => track.boneId === "hip" && track.property === "x"), false,
    "an in-place walk must not translate the character root");

  const jump = buildProceduralMotion({ kind: "action", content: "jumps" }, rig, "IK Jump");
  assert.ok(jump.timelines.some(track => track.boneId === "left-foot-target" && track.property === "y"));
  assert.equal(jump.timelines.some(track => /thigh|shin/.test(track.boneId) && track.property === "rotation"), false,
    "jump must leave IK-owned leg rotations to OpenBone");
});

test("builds a wave only when an arm bone is identifiable", () => {
  const motion = buildProceduralMotion({ kind: "action", content: "waves hello" }, bones, "Greeting");
  assert.equal(motion.type, "wave");
  assert.ok(motion.timelines.some(item => item.boneId === "arm-front"));
  assert.equal(motion.timelines.some(item => item.boneId === "arm-back"), false, "a wave should animate one arm, not both");
  assert.throws(() => buildProceduralMotion({ kind: "action", content: "waves hello" }, [{ id: "root", name: "root" }]), /Wave requires a recognizable arm/);
});

test("does not invent a motion for unsupported actions or unknown skeletons", () => {
  assert.equal(buildProceduralMotion({ kind: "action", content: "writes a letter" }, bones), null);
  assert.equal(buildProceduralMotion({ kind: "action", content: "walks" }, []), null);
});

test("creates a speaking gesture from a jaw/head rig", () => {
  const motion = buildProceduralMotion({ kind: "dialogue", content: "Hello" }, bones, "Speech");
  assert.equal(motion.type, "talk");
  assert.ok(motion.timelines.some(item => item.boneId === "jaw"));
  assert.ok(motion.timelines.some(item => item.boneId === "head"));
});

test("leaves a subtle held gaze at the end of a look action", () => {
  const motion = buildProceduralMotion({ kind: "action", content: "looks around" }, bones, "Garden");
  const head = motion.timelines.find(item => item.boneId === "head" && item.property === "rotation");
  assert.equal(head.keys.at(-1).value, 8);
});


test("directs a speaking character's head toward its dialogue partner", async () => {
  const { buildProceduralMotion } = await import("../src/procedural-motion.js");
  const beat = { id: "hello", kind: "dialogue", content: "Hello" };
  const bones = [
    { id: "head", name: "head", rotation: 0 },
    { id: "torso", name: "torso", rotation: 0 }
  ];
  const motion = buildProceduralMotion(beat, bones, "meeting", { gazeDirection: 1 });
  const head = motion.timelines.find(track => track.boneId === "head");
  assert.equal(head.keys.at(-1).value, 10);
  const away = buildProceduralMotion(beat, bones, "meeting", { gazeDirection: -1 });
  const awayHead = away.timelines.find(track => track.boneId === "head");
  assert.equal(awayHead.keys.at(-1).value, -10);
});

test("keeps the neutral speaking pose when no dialogue gaze target is known", async () => {
  const { buildProceduralMotion } = await import("../src/procedural-motion.js");
  const motion = buildProceduralMotion(
    { id: "hello", kind: "dialogue", content: "Hello" },
    [{ id: "head", name: "head", rotation: 0 }]
  );
  const head = motion.timelines.find(track => track.boneId === "head");
  assert.equal(head.keys.at(-1).value, 0);
});

test("recognizes and builds a compact listener nod reaction", () => {
  const beat = { kind: "action", content: "nods to show agreement" };
  assert.equal(inferMotionType(beat), "nod");
  const motion = buildProceduralMotion(beat, bones, "Conversation");
  assert.equal(motion.type, "nod");
  const head = motion.timelines.find(item => item.boneId === "head" && item.property === "rotation");
  assert.deepEqual(head.keys.map(key => key.time), [0, 0.18, 0.378, 0.576, 0.738, 0.9]);
  assert.equal(head.keys.at(-1).value, 0);
  assert.throws(() => buildProceduralMotion(beat, [{ id: "root", name: "root" }]), /Nod requires a recognizable head or torso/);
});

test("builds a restrained listening reaction without inventing arm movement", () => {
  const beat = { kind: "action", content: "listens carefully" };
  assert.equal(inferMotionType(beat), "listen");
  const motion = buildProceduralMotion(beat, bones, "Conversation");
  assert.equal(motion.type, "listen");
  assert.ok(motion.timelines.some(item => item.boneId === "head"));
  assert.ok(motion.timelines.some(item => item.boneId === "torso"));
  assert.equal(motion.timelines.some(item => item.boneId.startsWith("arm-")), false);
});


test("adds subtle partner-directed eye acting only when a rig exposes eye bones", () => {
  const facialRig = [
    { id: "head", name: "head", rotation: 0 },
    { id: "torso", name: "torso", rotation: 0 },
    { id: "left-eye", name: "left-eye", rotation: 0 },
    { id: "right-eye", name: "right-eye", rotation: 0 },
    { id: "jaw", name: "jaw", rotation: 0 }
  ];
  const speaking = buildProceduralMotion(
    { kind: "dialogue", content: "Hello" }, facialRig, "Conversation", { gazeDirection: 1 }
  );
  const eyeTracks = speaking.timelines.filter(track => track.boneId.endsWith("-eye"));
  assert.equal(eyeTracks.length, 2);
  assert.ok(eyeTracks.every(track => Math.abs(track.keys.at(-1).value) <= 2),
    "eye focus should remain subtle rather than competing with head direction");

  const listening = buildProceduralMotion(
    { kind: "action", content: "listens carefully" }, facialRig, "Conversation", { gazeDirection: -1 }
  );
  const listenerEyes = listening.timelines.filter(track => track.boneId.endsWith("-eye"));
  assert.equal(listenerEyes.length, 2);
  assert.ok(listenerEyes.every(track => track.keys.at(-1).value < 0),
    "the listener should keep a quiet gaze toward the partner");

  const minimal = buildProceduralMotion(
    { kind: "action", content: "listens carefully" },
    [{ id: "head", name: "head", rotation: 0 }, { id: "torso", name: "torso", rotation: 0 }]
  );
  assert.equal(minimal.timelines.some(track => track.boneId.includes("eye")), false,
    "minimal rigs should continue to work without facial controls");
});

test("builds a one-sided point gesture with a held target direction", () => {
  const motion = buildProceduralMotion({ kind: "action", content: "points toward the door" }, bones, "Conversation");
  assert.equal(inferMotionType({ kind: "action", content: "points toward the door" }), "point");
  assert.equal(motion.type, "point");
  assert.ok(motion.timelines.some(track => track.boneId === "arm-front"));
  assert.equal(motion.timelines.some(track => track.boneId === "arm-back"), false);
  assert.equal(motion.timelines.find(track => track.boneId === "arm-front").keys.at(-1).value, 152);
  assert.throws(() => buildProceduralMotion({ kind: "action", content: "points" }, [{ id: "root", name: "root" }]), /Pointing requires a recognizable arm/);
});

test("builds a readable surprise reaction using both arms and a backward torso recoil", () => {
  const beat = { kind: "action", content: "looks surprised and gasps" };
  assert.equal(inferMotionType(beat), "surprise");
  const motion = buildProceduralMotion(beat, bones, "Conversation");
  assert.equal(motion.type, "surprise");
  assert.ok(motion.timelines.some(track => track.boneId === "arm-front"));
  assert.ok(motion.timelines.some(track => track.boneId === "arm-back"));
  assert.equal(motion.timelines.find(track => track.boneId === "head").keys[1].value, -12);
  assert.equal(motion.timelines.find(track => track.boneId === "torso").keys[1].value, -7);
  assert.throws(() => buildProceduralMotion(beat, [{ id: "head", name: "head" }]), /Surprise requires a recognizable torso bone/);
});


test("builds a one-sided reach gesture with an optional partner-directed gaze", () => {
  const beat = { kind: "action", content: "reaches toward the other character" };
  assert.equal(inferMotionType(beat), "reach");
  const motion = buildProceduralMotion(beat, bones, "Conversation", { gazeDirection: 1 });
  assert.equal(motion.type, "reach");
  assert.ok(motion.duration > 1);
  assert.ok(motion.timelines.some(track => track.boneId === "arm-front"));
  assert.equal(motion.timelines.some(track => track.boneId === "arm-back"), false);
  assert.equal(motion.timelines.find(track => track.boneId === "head").keys.at(-1).value, 4.8);
  assert.throws(
    () => buildProceduralMotion(beat, [{ id: "root", name: "root" }]),
    /Reaching requires a recognizable arm/
  );
});

test("recognizes Persian reach phrasing", () => {
  assert.equal(inferMotionType({ kind: "action", content: "سارا دستش را به سمت علی دراز می‌کند" }), "reach");
});


test("builds approach and retreat travel with a walk cycle and opposite root motion", () => {
  const approachBeat = { kind: "action", content: "Sara approaches Ali" };
  assert.equal(inferMotionType(approachBeat), "approach");
  const approach = buildProceduralMotion(approachBeat, bones, "Meeting", { travelDirection: -1 });
  assert.equal(approach.type, "approach");
  assert.ok(approach.timelines.some(track => track.boneId === "thigh-front"));
  assert.equal(approach.timelines.find(track => track.boneId === "hip" && track.property === "x").keys.at(-1).value, -105);

  const retreatBeat = { kind: "action", content: "backs away from Ali" };
  assert.equal(inferMotionType(retreatBeat), "retreat");
  const retreat = buildProceduralMotion(retreatBeat, bones, "Meeting", { travelDirection: -1 });
  assert.equal(retreat.type, "retreat");
  assert.equal(retreat.timelines.find(track => track.boneId === "hip" && track.property === "x").keys.at(-1).value, -105);
});

test("recognizes Persian approach and retreat phrasing", () => {
  assert.equal(inferMotionType({ kind: "action", content: "سارا به علی نزدیک می‌شود" }), "approach");
  assert.equal(inferMotionType({ kind: "action", content: "علی از او عقب می‌رود" }), "retreat");
});


test("builds distinct one-sided offer and receive gestures in English and Persian", () => {
  for (const [content, expected] of [
    ["Sara offers the book to Ali", "offer"],
    ["سارا کتاب را به علی تعارف می‌کند", "offer"],
    ["Ali receives the book from Sara", "receive"],
    ["علی کتاب را از سارا می‌گیرد", "receive"]
  ]) {
    const beat = { kind: "action", content };
    assert.equal(inferMotionType(beat), expected, content);
    const motion = buildProceduralMotion(beat, bones, "Exchange", { gazeDirection: 1 });
    assert.equal(motion.type, expected);
    assert.ok(motion.timelines.some(track => track.boneId === "arm-front"), content);
    assert.equal(motion.timelines.some(track => track.boneId === "arm-back"), false, content);
    assert.ok(motion.timelines.some(track => track.boneId === "head"), content);
  }
  assert.throws(() => buildProceduralMotion({ kind: "action", content: "offers a book" }, [{ id: "head", name: "head" }]), /Offering requires a recognizable upper-arm bone/);
});

test("approach and retreat travel toward or away from the staged partner direction", () => {
  const approachLeft = buildProceduralMotion(
    { kind: "action", content: "approaches the companion" }, bones, "Meeting", { travelDirection: -1 }
  );
  const retreatFromLeft = buildProceduralMotion(
    { kind: "action", content: "retreats from the companion" }, bones, "Meeting", { travelDirection: -1 }
  );
  const approachX = approachLeft.timelines.find(item => item.boneId === "hip" && item.property === "x");
  const retreatX = retreatFromLeft.timelines.find(item => item.boneId === "hip" && item.property === "x");
  assert.equal(approachLeft.travelDirection, -1);
  assert.equal(approachX.keys.at(-1).value, -105);
  assert.equal(retreatFromLeft.travelDirection, -1);
  assert.equal(retreatX.keys.at(-1).value, -105);
});

test("builds a native head-shake timeline for disagreement reactions", () => {
  const beat = { kind: "action", content: "shakes head in disagreement" };
  const motion = buildProceduralMotion(beat, bones);
  assert.equal(inferMotionType(beat), "shake");
  assert.ok(motion.timelines.some(item => item.boneId === "head" && item.property === "rotation"));
  assert.ok(motion.timelines.some(item => item.boneId === "torso" && item.property === "rotation"));
  assert.equal(motion.duration, 0.9);
});


test("adds grounded multi-phase IK gait and pelvic weight transfer", () => {
  const rig = [
    { id: "hip", name: "hip", x: 0, y: 120, rotation: 0 },
    { id: "left-foot-target", name: "left-foot-target", x: -25, y: -82 },
    { id: "right-foot-target", name: "right-foot-target", x: 25, y: -73 },
    { id: "torso", name: "torso", rotation: 0 },
    { id: "head", name: "head", rotation: 0 },
    { id: "left-arm", name: "left-arm", rotation: 0 },
    { id: "right-arm", name: "right-arm", rotation: 0 }
  ];
  const motion = buildProceduralMotion({ kind: "action", content: "walks across the stage" }, rig, "Grounded Walk");
  const leftFootY = motion.timelines.find(track => track.boneId === "left-foot-target" && track.property === "y");
  const rightFootY = motion.timelines.find(track => track.boneId === "right-foot-target" && track.property === "y");
  assert.equal(leftFootY.keys.length, 8, "the gait should expose toe-off, swing, landing and stance phases");
  assert.equal(rightFootY.keys.length, 8);
  assert.ok(leftFootY.keys.some(key => key.value > -82), "left foot should lift above its rest pose");
  assert.ok(rightFootY.keys.some(key => key.value > -73), "right foot should lift above its rest pose");
  assert.ok(motion.timelines.some(track => track.boneId === "hip" && track.property === "rotation"),
    "pelvis should counter-rotate during weight transfer");
  assert.ok(motion.timelines.some(track => track.boneId === "torso" && track.property === "rotation"));
});

test("adds restrained anticipation and settle to gestures without duplicating existing tracks", () => {
  const rig = [
    { id: "torso", name: "torso", rotation: 0 },
    { id: "head", name: "head", rotation: 0 },
    { id: "left-arm", name: "left-arm", rotation: 0 },
    { id: "right-arm", name: "right-arm", rotation: 0 }
  ];
  const wave = buildProceduralMotion({ kind: "action", content: "waves hello" }, rig, "Wave Acting");
  const torsoTracks = wave.timelines.filter(track => track.boneId === "torso" && track.property === "rotation");
  const headTracks = wave.timelines.filter(track => track.boneId === "head" && track.property === "rotation");
  assert.equal(torsoTracks.length, 1);
  assert.equal(headTracks.length, 1);
  assert.ok(torsoTracks[0].keys.length >= 5, "torso should anticipate and settle rather than snap");
  assert.equal(torsoTracks[0].keys.at(-1).value, 0);
});


test("uses the actual root bone for stage travel when a rig has no separate pelvis", () => {
  const rootOnlyRig = [
    { id: "root", name: "root-bone", x: 0, y: 0 },
    { id: "left-foot-target", name: "left-foot-target", x: -20, y: -80 },
    { id: "right-foot-target", name: "right-foot-target", x: 20, y: -80 },
    { id: "left-arm", name: "left-arm", rotation: 0 },
    { id: "right-arm", name: "right-arm", rotation: 0 },
    { id: "torso", name: "torso", rotation: 0 },
    { id: "head", name: "head", rotation: 0 }
  ];
  const walk = buildProceduralMotion(
    { kind: "action", content: "walks across the stage" }, rootOnlyRig, "Root Travel"
  );
  const rootX = walk.timelines.find(track => track.boneId === "root" && track.property === "x");
  assert.ok(rootX, "a root-only rig must receive horizontal stage travel");
  assert.equal(rootX.keys[0].value, 0);
  assert.equal(rootX.keys.at(-1).value, 85);
  const inPlace = buildProceduralMotion(
    { kind: "action", content: "walks in place" }, rootOnlyRig, "Stationary Walk"
  );
  assert.equal(inPlace.timelines.some(track => track.boneId === "root" && track.property === "x"), false);
});


test("varies dialogue mouth rhythm and head acting for questions, emphasis and trailing pauses", () => {
  const rig = [
    { id: "jaw", name: "jaw", rotation: 0 },
    { id: "head", name: "head", rotation: 0 },
    { id: "torso", name: "torso", rotation: 0 }
  ];
  const normal = buildProceduralMotion({ kind: "dialogue", content: "We should go now." }, rig, "Prosody");
  const question = buildProceduralMotion({ kind: "dialogue", content: "Should we go now?" }, rig, "Prosody");
  const emphatic = buildProceduralMotion({ kind: "dialogue", content: "Stop!" }, rig, "Prosody");
  const pause = buildProceduralMotion({ kind: "dialogue", content: "I thought..." }, rig, "Prosody");
  const jaw = motion => motion.timelines.find(track => track.boneId === "jaw");
  const head = motion => motion.timelines.find(track => track.boneId === "head");
  assert.equal(jaw(normal).keys[1].value, 12);
  assert.equal(jaw(question).keys[1].value, 11);
  assert.equal(jaw(emphatic).keys[1].value, 15);
  assert.ok(jaw(pause).keys.some(key => key.time >= 0.9 && key.value === 0), "trailing punctuation should create a readable closed-mouth pause");
  assert.equal(head(question).keys.at(-1).value, -2.5, "questions should finish with a slight inquisitive head tilt");
  assert.equal(head(emphatic).keys[2].value, 2, "emphatic speech should include a restrained head accent");
});


test("adds a restrained one-sided conversational hand gesture while speaking", () => {
  const rig = [
    { id: "jaw", name: "jaw", rotation: 0 },
    { id: "head", name: "head", rotation: 0 },
    { id: "torso", name: "torso", rotation: 0 },
    { id: "left-arm", name: "left-arm", rotation: 0 },
    { id: "right-arm", name: "right-arm", rotation: 0 },
    { id: "left-forearm", name: "left-forearm", rotation: 0 },
    { id: "right-forearm", name: "right-forearm", rotation: 0 },
    { id: "left-hand", name: "left-hand", rotation: 0 },
    { id: "right-hand", name: "right-hand", rotation: 0 }
  ];
  const motion = buildProceduralMotion(
    { kind: "dialogue", content: "I think this is the right way." },
    rig, "Natural Conversation", { gazeDirection: 1, gestureDirection: 1 }
  );
  const ids = motion.timelines.map(track => track.boneId);
  assert.ok(ids.includes("left-arm"), "speaker should make a small hand-led conversational accent");
  assert.ok(ids.includes("left-forearm"));
  assert.ok(ids.includes("left-hand"));
  assert.equal(ids.includes("right-arm"), false, "the listener-side arm should not mirror the same gesture");
  assert.equal(motion.timelines.filter(track => track.boneId === "left-arm").length, 1);
  assert.ok(motion.timelines.find(track => track.boneId === "left-arm").keys.some(key => Math.abs(key.value) >= 4));
});

test("keeps speaking motion usable on a minimal face-and-body rig", () => {
  const rig = [
    { id: "jaw", name: "jaw", rotation: 0 },
    { id: "head", name: "head", rotation: 0 },
    { id: "torso", name: "torso", rotation: 0 }
  ];
  const motion = buildProceduralMotion({ kind: "dialogue", content: "Hello." }, rig, "Minimal Dialogue");
  assert.equal(motion.timelines.some(track => track.boneId === "jaw"), true);
  assert.equal(motion.timelines.some(track => track.boneId.includes("arm")), false);
});

test("uses a stage-gap travel distance for approach and retreat without changing gait", () => {
  const beat = { kind: "action", content: "Sara approaches Ali" };
  const approach = buildProceduralMotion(beat, bones, "Meeting", { travelDirection: 1, travelDistance: 28 });
  assert.equal(approach.timelines.find(track => track.boneId === "hip" && track.property === "x").keys.at(-1).value, 28);
  assert.ok(approach.timelines.some(track => track.boneId === "thigh-front"), "approach retains the walk cycle");
  const stop = buildProceduralMotion(beat, bones, "Meeting", { travelDirection: 1, travelDistance: 0 });
  assert.equal(stop.timelines.find(track => track.boneId === "hip" && track.property === "x").keys.at(-1).value, 0);
  const retreat = buildProceduralMotion({ kind: "action", content: "backs away" }, bones, "Meeting", { travelDirection: -1, travelDistance: 72 });
  assert.equal(retreat.timelines.find(track => track.boneId === "hip" && track.property === "x").keys.at(-1).value, -72);
});

test("uses the explicitly supplied imported root even when its name is not conventional", () => {
  const importedRoot = { id: "container-root", name: "ArinContainer", x: -70, y: 0 };
  const motion = buildProceduralMotion(
    { kind: "action", content: "approaches Mira" },
    [importedRoot, ...bones],
    "Explicit Root",
    { travelDirection: 1, travelDistance: 30, travelRootId: "container-root" }
  );
  const rootX = motion.timelines.find(track => track.boneId === "container-root" && track.property === "x");
  assert.ok(rootX, "the exact imported container root must receive the travel timeline");
  assert.equal(rootX.keys[0].value, -70);
  assert.equal(rootX.keys.at(-1).value, -40);
});

test("translates the imported character root instead of only its pelvis", () => {
  const rig = [
    { id: "character-root", name: "root", x: 240, y: 0 },
    { id: "pelvis", name: "hip", x: 0, y: 120 },
    ...bones.filter(bone => bone.id !== "hip")
  ];
  const motion = buildProceduralMotion(
    { kind: "action", content: "approaches the companion" },
    rig,
    "Root Translation",
    { travelDirection: -1, travelDistance: 64 }
  );
  const rootX = motion.timelines.find(track => track.boneId === "character-root" && track.property === "x");
  assert.ok(rootX, "the imported character root must receive the travel timeline");
  assert.equal(rootX.keys[0].value, 240);
  assert.equal(rootX.keys.at(-1).value, 176);
  assert.equal(motion.timelines.some(track => track.boneId === "pelvis" && track.property === "x"), false,
    "the pelvis must not be used for whole-character stage translation when a root exists");
});
