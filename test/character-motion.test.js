import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyPoseTrack } from "../src/character-creator.js";

test("retargets a saved pose track through native OpenBone tools on a safe project copy", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-pose-track-"));
  const source = join(directory, "hero.obone");
  const track = join(directory, "walk.pose.json");
  const output = join(directory, "hero-motion.obone");
  const preview = join(directory, "hero-walk.gif");
  await writeFile(source, "original character project");
  await writeFile(track, JSON.stringify({ width: 640, height: 480, fps: 30, frames: [] }));
  const calls = [];
  const client = {
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [] }) }] };
      if (name === "inspect_pose") return { content: [{ type: "text", text: JSON.stringify({ bones: [{ name: "root", x: 0, y: 0, rotation: 0 }] }) }] };
      if (name === "export_file") return { content: [{ type: "text", text: JSON.stringify({ path: args.out, size: 2048 }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  try {
    const result = await applyPoseTrack(client, {
      project: source, track, output, preview, animation: "Walk",
      mapping: { "left-thigh": "leftThigh", "right-thigh": "rightThigh" },
      at: 1.25, smoothing: 0.7, mode: "relative", rootMotion: "inPlace",
      mirror: true, fps: 24
    });
    assert.equal(await readFile(source, "utf8"), "original character project");
    assert.equal(await readFile(output, "utf8"), "original character project");
    assert.equal(result.project, output);
    assert.equal(result.preview, preview);
    const motion = calls.find(call => call.name === "animate_from_pose_track");
    assert.deepEqual(motion.args, {
      path: track, animation: "Walk", at: 1.25, smoothing: 0.7,
      mode: "relative", rootMotion: "inPlace", mirror: true,
      mapping: { "left-thigh": "leftThigh", "right-thigh": "rightThigh" }
    });
    assert.ok(calls.some(call => call.name === "validate"));
    assert.ok(calls.some(call => call.name === "save_project" && call.args.path === output));
    assert.ok(calls.some(call => call.name === "inspect_pose" && call.args.animation === "Walk" && call.args.time === 1.25));
    assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "gif" && call.args.animation === "Walk" && call.args.fps === 24));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("removes the working copy when native motion validation fails", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-pose-track-failure-"));
  const source = join(directory, "hero.obone");
  const track = join(directory, "walk.pose.json");
  const output = join(directory, "hero-motion.obone");
  await writeFile(source, "original character project");
  await writeFile(track, "{}");
  const client = {
    async callTool({ name }) {
      if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [{ message: "broken bone reference" }] }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  try {
    await assert.rejects(applyPoseTrack(client, { project: source, track, output }), /validation failed/i);
    assert.equal(await readFile(source, "utf8"), "original character project");
    await assert.rejects(readFile(output), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects unsafe pose-track options before copying the source project", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-pose-track-options-"));
  const source = join(directory, "hero.obone");
  const track = join(directory, "walk.pose.json");
  await writeFile(source, "original character project");
  await writeFile(track, "{}");
  try {
    await assert.rejects(applyPoseTrack({}, { project: source, track, smoothing: 2 }), /between 0 and 1/);
    assert.deepEqual((await readdir(directory)).sort(), ["hero.obone", "walk.pose.json"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("refuses output paths that would overwrite the source pose track", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-pose-track-collision-"));
  const source = join(directory, "hero.obone");
  const track = join(directory, "walk.pose.json");
  await writeFile(source, "original character project");
  await writeFile(track, "saved pose track");
  try {
    await assert.rejects(applyPoseTrack({}, { project: source, track, output: track }), /must not overwrite the saved pose track/i);
    assert.equal(await readFile(track, "utf8"), "saved pose track");
    assert.deepEqual(await readdir(directory), ["hero.obone", "walk.pose.json"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
