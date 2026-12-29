import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { writeLimitedUpload } from "../src/stream-upload.js";

test("streams an upload to disk without changing its bytes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scenario-brain-upload-"));
  try {
    const target = join(dir, "character.obone");
    const expected = Buffer.concat([Buffer.alloc(64 * 1024, 7), Buffer.from("openbone")]);
    const chunks = [expected.subarray(0, 17000), expected.subarray(17000, 48000), expected.subarray(48000)];
    const result = await writeLimitedUpload(Readable.from(chunks), target, expected.length);
    assert.deepEqual(result, { size: expected.length, exceeded: false });
    assert.deepEqual(await readFile(target), expected);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("removes a partial upload when the configured byte limit is exceeded", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scenario-brain-upload-limit-"));
  try {
    const target = join(dir, "too-large.obone");
    const result = await writeLimitedUpload(
      Readable.from([Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8)]),
      target,
      12
    );
    assert.deepEqual(result, { size: 24, exceeded: true });
    assert.deepEqual(await readdir(dir), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("removes an empty upload rather than leaving a zero-byte file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scenario-brain-upload-empty-"));
  try {
    const target = join(dir, "empty.obone");
    const result = await writeLimitedUpload(Readable.from([]), target, 10);
    assert.deepEqual(result, { size: 0, exceeded: false });
    assert.deepEqual(await readdir(dir), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("cleans up partial files when the incoming stream fails", async () => {
  const dir = await mkdtemp(join(tmpdir(), "scenario-brain-upload-abort-"));
  try {
    const target = join(dir, "aborted.obone");
    async function* brokenUpload() {
      yield Buffer.from("partial data");
      throw new Error("simulated interrupted upload");
    }
    await assert.rejects(
      writeLimitedUpload(Readable.from(brokenUpload()), target, 1024),
      /simulated interrupted upload/
    );
    assert.deepEqual(await readdir(dir), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
