import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { refineCharacterMeshes } from "../src/character-mesh.js";

const document = { skeleton: { bones: [{ name: "torso" }, { name: "neck" }, { name: "root" }], slots: [{ name: "torso" }, { name: "body" }] }, skins: [{ name: "default", attachments: { torso: { shirt: { type: "mesh" } }, body: { body: { type: "mesh" } } } }] };

test("uses native OpenBone mesh tracing and weight cleanup on a safe copy", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scenario-brain-mesh-"));
  const source = join(dir, "hero.obone"), output = join(dir, "refined.obone"), preview = join(dir, "preview.png");
  await writeFile(source, "source");
  const calls = [];
  const client = { async callTool({ name, arguments: args }) {
    calls.push({ name, args });
    if (name === "get_document") return { content: [{ type: "text", text: JSON.stringify(document) }] };
    if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [] }) }] };
    if (name === "export_file") return { content: [{ type: "text", text: JSON.stringify({ path: args.out }) }] };
    return { content: [{ type: "text", text: "{}" }] };
  }};
  try {
    const result = await refineCharacterMeshes(client, { project: source, output, preview, meshes: [
      { slot: "torso", attachment: "shirt", bones: ["torso", "neck"] }
    ] });
    assert.equal(await readFile(source, "utf8"), "source");
    assert.equal(await readFile(output, "utf8"), "source");
    assert.equal(result.preview, preview);
    assert.deepEqual(calls.filter(c => ["trace_mesh", "auto_weights", "smooth_weights", "prune_weights"].includes(c.name)).map(c => c.name),
      ["trace_mesh", "auto_weights", "smooth_weights", "prune_weights"]);
    assert.deepEqual(calls.find(c => c.name === "auto_weights").args, {
      slot: "torso", attachment: "shirt", bones: ["torso", "neck"], maxInfluences: 2, falloff: 2
    });
    assert.ok(calls.some(c => c.name === "validate"));
    assert.ok(calls.some(c => c.name === "save_project"));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects incomplete mappings and invalid smoothing before copying", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scenario-brain-mesh-invalid-"));
  const source = join(dir, "hero.obone"); await writeFile(source, "source");
  try {
    await assert.rejects(refineCharacterMeshes({}, { project: source, meshes: [{ slot: "torso", attachment: "shirt", bones: [] }] }), /explicit influencing bones/);
    await assert.rejects(refineCharacterMeshes({}, { project: source, meshes: [{ slot: "torso", attachment: "shirt", bones: ["torso"] }], smoothing: 2 }), /between 0 and 1/);
    assert.deepEqual(await readdir(dir), ["hero.obone"]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("removes the working copy when OpenBone validation fails", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scenario-brain-mesh-fail-"));
  const source = join(dir, "hero.obone"), output = join(dir, "copy.obone");
  await writeFile(source, "source");
  const client = { async callTool({ name }) {
    if (name === "get_document") return { content: [{ type: "text", text: JSON.stringify(document) }] };
    if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [{ message: "invalid weights" }] }) }] };
    return { content: [{ type: "text", text: "{}" }] };
  }};
  try {
    await assert.rejects(refineCharacterMeshes(client, { project: source, output, meshes: [{ slot: "body", attachment: "body", bones: ["root"] }] }), /validation failed/i);
    assert.equal(await readFile(source, "utf8"), "source");
    await assert.rejects(readFile(output), { code: "ENOENT" });
  } finally { await rm(dir, { recursive: true, force: true }); }
});


test("derives safe output names when the source has no .obone extension", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scenario-brain-mesh-noext-"));
  const source = join(dir, "imported-character");
  const expectedOutput = source + "-deformed.obone";
  const expectedPreview = source + "-deformed-preview.png";
  await writeFile(source, "source");
  const client = { async callTool({ name, arguments: args }) {
    if (name === "get_document") return { content: [{ type: "text", text: JSON.stringify(document) }] };
    if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [] }) }] };
    if (name === "export_file") return { content: [{ type: "text", text: "Saved " + args.out + " (2 KB)" }] };
    return { content: [{ type: "text", text: "{}" }] };
  }};
  try {
    const result = await refineCharacterMeshes(client, { project: source, meshes: [
      { slot: "body", attachment: "body", bones: ["root"] }
    ] });
    assert.equal(result.project, expectedOutput);
    assert.equal(result.preview, expectedPreview);
    assert.equal(await readFile(source, "utf8"), "source");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects unknown slot, attachment, skin or bone before native mesh mutation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scenario-brain-mesh-preflight-"));
  const source = join(dir, "hero.obone"), output = join(dir, "refined.obone");
  await writeFile(source, "source");
  const calls = [];
  const client = { async callTool({ name }) {
    calls.push(name);
    if (name === "get_document") return { content: [{ type: "text", text: JSON.stringify(document) }] };
    return { content: [{ type: "text", text: "{}" }] };
  }};
  try {
    await assert.rejects(refineCharacterMeshes(client, { project: source, output, meshes: [
      { slot: "torso", attachment: "shirt", bones: ["missing-bone"] }
    ] }), /unknown OpenBone bone/);
    assert.deepEqual(calls, ["open_project", "get_document"]);
    await assert.rejects(readFile(output), { code: "ENOENT" });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
