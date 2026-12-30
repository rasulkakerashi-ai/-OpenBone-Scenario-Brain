import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { retargetNativeAnimations } from "../src/native-retarget.js";

test("retargets selected native clips into a safe copy and renders a native preview", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-native-retarget-"));
  const target = join(directory, "hero.obone");
  const source = join(directory, "walker.obone");
  const output = join(directory, "hero-retargeted.obone");
  const preview = join(directory, "hero-retargeted.gif");
  await writeFile(target, "original target");
  await writeFile(source, JSON.stringify({
    format: "openbone", version: 1,
    skeleton: { bones: [{ id: "source-root", name: "root" }] },
    animations: [{ id: "walk-source", name: "Walk", duration: 1 }, { id: "idle-source", name: "Idle", duration: 2 }]
  }));
  const calls = [];
  let targetAnimations = [];
  const client = {
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === "get_document") return { content: [{ type: "text", text: JSON.stringify(targetAnimations) }] };
      if (name === "retarget_animations") {
        targetAnimations = args.animations.map(name => ({ id: "retargeted-" + name.toLowerCase(), name, duration: name === "Walk" ? 1 : 2, timelines: [{ keys: [1, 2] }] }));
        return { content: [{ type: "text", text: JSON.stringify({ mapping: { root: "root" }, scale: 1.1, imported: targetAnimations.length }) }] };
      }
      if (name === "validate") return { content: [{ type: "text", text: "No issues found." }] };
      if (name === "render_gif") { await writeFile(args.out, Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64")); return { content: [{ type: "text", text: "Rendered GIF to " + args.out }] }; }
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  try {
    const result = await retargetNativeAnimations(client, {
      project: target, source, output, preview, animations: ["Walk"],
      mapping: { "left-thigh": "front-thigh" }, onConflict: "rename"
    });
    assert.equal(await readFile(target, "utf8"), "original target");
    assert.equal(await readFile(output, "utf8"), "original target");
    assert.equal(result.status, "retargeted");
    assert.equal(result.addedAnimations.length, 1);
    assert.equal(result.addedAnimations[0].name, "Walk");
    assert.equal(result.preview, preview);
    const call = calls.find(item => item.name === "retarget_animations");
    assert.deepEqual(call.args.animations, ["Walk"]);
    assert.deepEqual(call.args.mapping, { "left-thigh": "front-thigh" });
    assert.equal(call.args.onConflict, "rename");
    assert.equal(call.args.document.name, undefined);
    assert.ok(calls.some(item => item.name === "open_project" && item.args.path === output));
    assert.ok(calls.some(item => item.name === "save_project" && item.args.path === output));
    assert.ok(calls.some(item => item.name === "render_gif" && item.args.animation === "Walk" && item.args.scale === 1.5));
    assert.equal((await readFile(preview)).subarray(0, 3).toString("ascii"), "GIF");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects unknown source clips before opening or copying the target project", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-native-retarget-missing-"));
  const target = join(directory, "hero.obone");
  const source = join(directory, "walker.obone");
  await writeFile(target, "original target");
  await writeFile(source, JSON.stringify({ skeleton: { bones: [{ id: "root" }] }, animations: [{ name: "Walk" }] }));
  const calls = [];
  const client = { async callTool(args) { calls.push(args); return { content: [{ type: "text", text: "{}" }] }; } };
  try {
    await assert.rejects(retargetNativeAnimations(client, { project: target, source, animations: ["Fly"] }), /not found: Fly/);
    assert.equal(calls.length, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("removes the working copy when OpenBone validation rejects retargeted clips", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-native-retarget-invalid-"));
  const target = join(directory, "hero.obone");
  const source = join(directory, "walker.obone");
  const output = join(directory, "hero-retargeted.obone");
  await writeFile(target, "original target");
  await writeFile(source, JSON.stringify({ skeleton: { bones: [{ id: "root" }] }, animations: [{ name: "Walk" }] }));
  let targetAnimations = [];
  const calls = [];
  const client = {
    async callTool({ name, arguments: args }) {
      calls.push(name);
      if (name === "get_document") return { content: [{ type: "text", text: JSON.stringify(targetAnimations) }] };
      if (name === "retarget_animations") { targetAnimations = [{ id: "walk", name: "Walk" }]; return { content: [{ type: "text", text: "{}" }] }; }
      if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [{ message: "bad bone" }] }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  try {
    await assert.rejects(retargetNativeAnimations(client, { project: target, source, output }), /validation failed/);
    await assert.rejects(readFile(output, "utf8"), /ENOENT/);
    assert.ok(calls.includes("undo"));
    assert.equal(await readFile(target, "utf8"), "original target");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
