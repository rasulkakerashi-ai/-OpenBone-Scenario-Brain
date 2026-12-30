import test from "node:test";
import assert from "node:assert/strict";
import { parseOptions } from "../src/cli.js";

test("parses explicit video export format and destination", () => {
  const options = parseOptions(["build", "story.txt", "--project", "character.obone", "--export", "mp4", "--export-path", "render.mp4"], 2);
  assert.equal(options.project, "character.obone");
  assert.equal(options.exportFormat, "mp4");
  assert.equal(options.exportPath, "render.mp4");
});

test("rejects incomplete export flags", () => {
  assert.throws(() => parseOptions(["--export"], 0), /Unknown or incomplete option/);
});

test("parses repeated per-character rig paths", () => {
  const options = parseOptions([
    "build", "story.txt", "--project", "stage.obone",
    "--character", "sara=assets/sara.obone",
    "--character", "ali=assets/ali.obone"
  ], 2);
  assert.deepEqual(options.characterProjects, {
    sara: "assets/sara.obone",
    ali: "assets/ali.obone"
  });
});

test("rejects malformed or duplicate character rig flags", () => {
  assert.throws(() => parseOptions(["--character", "sara"], 0), /character_id=path/);
  assert.throws(() => parseOptions(["--character", "sara=a.obone", "--character", "sara=b.obone"], 0), /more than once/);
});

test("parses repeated dialogue audio paths, mouth slots and six-shape mappings", () => {
  const options = parseOptions([
    "build", "story.txt",
    "--dialogue-audio", "scene-1-beat-2=voices/sara.wav",
    "--dialogue-audio", "scene-1-beat-4=voices/ali.mp3",
    "--mouth-slot", "sara=Mouth",
    "--mouth-shape", "sara=rest=mouth_rest",
    "--mouth-shape", "sara=closed=mouth_closed",
    "--mouth-shape", "sara=small=mouth_small"
  ], 2);
  assert.deepEqual(options.dialogueAudio, {
    "scene-1-beat-2": "voices/sara.wav",
    "scene-1-beat-4": "voices/ali.mp3"
  });
  assert.deepEqual(options.mouthSlots, { sara: "Mouth" });
  assert.deepEqual(options.mouthMappings, {
    sara: { rest: "mouth_rest", closed: "mouth_closed", small: "mouth_small" }
  });
});

test("rejects malformed, duplicate and unsupported dialogue audio options", () => {
  assert.throws(() => parseOptions(["--dialogue-audio", "voices/sara.wav"], 0), /beat_id=path/);
  assert.throws(() => parseOptions(["--dialogue-audio", "beat=one.wav", "--dialogue-audio", "beat=two.wav"], 0), /more than once/);
  assert.throws(() => parseOptions(["--mouth-slot", "sara"], 0), /character_id=slot_name/);
  assert.throws(() => parseOptions(["--mouth-shape", "sara=teeth=mouth"], 0), /Mouth shape must be/);
});

test("allows dialogue reactions to be disabled explicitly for scenario compilation", () => {
  const options = parseOptions(["build", "story.txt", "--no-dialogue-reactions"], 2);
  assert.equal(options.autoDialogueReactions, false);
});

test("parses automatic scenario character generation and output directory", () => {
  const options = parseOptions(["build", "story.txt", "--auto-characters", "--character-dir", "assets/generated"], 2);
  assert.equal(options.autoCharacters, true);
  assert.equal(options.characterOutputDir, "assets/generated");
});

test("parses native retarget source, selected clips, mapping, conflict mode and scale", () => {
  const options = parseOptions([
    "character", "retarget", "--project", "hero.obone", "--source", "walker.obone",
    "--animations", "idle, walk", "--animations", "jump",
    "--map", "bones.json", "--on-conflict", "rename", "--scale", "1.1",
    "--out", "hero-retargeted.obone", "--preview", "hero-retargeted.gif"
  ], 2);
  assert.equal(options.project, "hero.obone");
  assert.equal(options.source, "walker.obone");
  assert.deepEqual(options.animations, ["idle", "walk", "jump"]);
  assert.equal(options.mappingPath, "bones.json");
  assert.equal(options.onConflict, "rename");
  assert.equal(options.scale, 1.1);
  assert.equal(options.output, "hero-retargeted.obone");
  assert.equal(options.previewPath, "hero-retargeted.gif");
});

test("parses native motion donor and generated-character view settings", () => {
  const options = parseOptions([
    "build", "story.txt", "--auto-characters",
    "--motion-donor", "imports/walker.obone",
    "--motion-animations", "idle,walk", "--motion-animations", "jump",
    "--character-view-mode", "profile"
  ], 2);
  assert.equal(options.autoCharacters, true);
  assert.equal(options.motionDonor, "imports/walker.obone");
  assert.deepEqual(options.motionAnimations, ["idle", "walk", "jump"]);
  assert.equal(options.characterViewMode, "profile");
  assert.throws(() => parseOptions(["--character-view-mode", "back"], 0), /front or profile/);
});
