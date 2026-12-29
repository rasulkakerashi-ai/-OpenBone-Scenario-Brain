import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareCharacterImage } from "../src/character-image.js";

test("prepares artwork with the native OpenBone process_image tool and preserves source", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openbone-image-"));
  const input = join(dir, "source.png"), output = join(dir, "clean.png");
  await writeFile(input, "source image bytes");
  const calls = [];
  const client = { async callTool(args) {
    calls.push(args);
    return { content: [{ type: "text", text: JSON.stringify({ path: output, width: 200, height: 300, box: { x: 12, y: 8, width: 200, height: 300 } }) }] };
  } };
  try {
    const result = await prepareCharacterImage(client, { input, output, ops: [{ op: "keyColor", color: "#00ff00" }, { op: "trim", padding: 2 }] });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, "process_image");
    assert.deepEqual(calls[0].arguments.ops, [{ op: "keyColor", color: "#00ff00" }, { op: "trim", padding: 2 }]);
    assert.deepEqual(result.box, { x: 12, y: 8, width: 200, height: 300 });
    assert.equal(await readFile(input, "utf8"), "source image bytes");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects output collisions and unsupported operations before calling OpenBone", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openbone-image-"));
  const input = join(dir, "source.png"), output = join(dir, "existing.png");
  await writeFile(input, "source"); await writeFile(output, "keep");
  let called = false;
  try {
    const client = { callTool: async () => { called = true; return { content: [] }; } };
    await assert.rejects(prepareCharacterImage(client, { input, output, ops: [{ op: "trim" }] }), /already exists/i);
    await assert.rejects(prepareCharacterImage(client, { input, output: join(dir, "new.png"), ops: [{ op: "invented" }] }), /unsupported/i);
    assert.equal(called, false);
    assert.equal(await readFile(output, "utf8"), "keep");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects same source and output and requires PNG output", async () => {
  const dir = await mkdtemp(join(tmpdir(), "openbone-image-"));
  const input = join(dir, "source.png"); await writeFile(input, "source");
  try {
    const client = { callTool: async () => ({ content: [] }) };
    await assert.rejects(prepareCharacterImage(client, { input, output: input, ops: [{ op: "trim" }] }), /differ/i);
    await assert.rejects(prepareCharacterImage(client, { input, output: join(dir, "out.jpg"), ops: [{ op: "trim" }] }), /png/i);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
