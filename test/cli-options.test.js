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
