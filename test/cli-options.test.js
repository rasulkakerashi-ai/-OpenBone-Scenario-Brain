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
