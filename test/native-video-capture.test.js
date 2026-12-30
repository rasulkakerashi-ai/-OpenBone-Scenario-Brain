import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureNativeVideoMotion } from "../src/native-video-capture.js";

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "openbone-video-capture-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const project = join(dir, "hero.obone");
  const video = join(dir, "walk.mp4");
  await writeFile(project, "source rig");
  await writeFile(video, "video fixture");
  return { dir, project, video, track: join(dir, "walk.pose.json"), output: join(dir, "captured.obone") };
}

function fakeClient({ failTool } = {}) {
  const calls = [];
  return {
    calls,
    async listTools() {
      return { tools: ["open_project", "animate_from_video", "save_project"].map(name => ({ name })) };
    },
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === failTool) return { isError: true, content: [{ type: "text", text: "native tool failed" }] };
      return { content: [{ type: "text", text: "ok" }] };
    }
  };
}

test("video capture copies source rig and records reusable tracking through native OpenBone", async t => {
  const files = await fixture(t);
  const client = fakeClient();
  const result = await captureNativeVideoMotion(client, {
    ...files, start: 0.5, end: 2.5, at: 1, frontSide: "right",
    mapping: { "front-foot-ik": "rightAnkle" }, smoothing: 0.4, tolerance: 0.8
  });
  assert.equal(await readFile(files.project, "utf8"), "source rig");
  assert.equal(await readFile(files.output, "utf8"), "source rig");
  assert.equal(result.saved, true);
  assert.deepEqual(client.calls.map(call => call.name), ["open_project", "animate_from_video", "save_project"]);
  assert.deepEqual(client.calls[1].args, {
    path: files.video, saveTrack: files.track, at: 1, start: 0.5, end: 2.5,
    frontSide: "right", mapping: { "front-foot-ik": "rightAnkle" }, smoothing: 0.4, tolerance: 0.8
  });
});

test("video capture derives a valid default .obone output path", async t => {
  const files = await fixture(t);
  const client = fakeClient();
  const { output, ...input } = files;
  const result = await captureNativeVideoMotion(client, input);
  assert.equal(result.project, join(files.dir, "hero-capture.obone"));
  assert.equal(await readFile(result.project, "utf8"), "source rig");
});

test("video capture rejects non-.obone source projects", async t => {
  const files = await fixture(t);
  const client = fakeClient();
  await assert.rejects(() => captureNativeVideoMotion(client, { ...files, project: files.video }), /must end in .obone/);
  assert.deepEqual(client.calls, []);
});

test("video capture rejects missing paths and invalid ranges before touching OpenBone", async t => {
  const client = fakeClient();
  await assert.rejects(() => captureNativeVideoMotion(client, {}), /input .obone/);
  await assert.rejects(() => captureNativeVideoMotion(client, { project: "hero.obone" }), /reference video/);
  await assert.rejects(() => captureNativeVideoMotion(client, { project: "hero.obone", video: "walk.mp4" }), /destination .pose.json/);
  await assert.rejects(() => captureNativeVideoMotion(client, {
    project: "hero.obone", video: "walk.mp4", track: "walk.pose.json", start: 3, end: 2
  }), /Capture range/);
  assert.deepEqual(client.calls, []);
});


test("video capture rejects missing or non-file inputs before contacting OpenBone", async t => {
  const files = await fixture(t);
  const client = fakeClient();
  await rm(files.video);
  await assert.rejects(() => captureNativeVideoMotion(client, files), /Reference video is missing or cannot be accessed/);
  assert.deepEqual(client.calls, []);

  await writeFile(files.video, "video fixture");
  await rm(files.project);
  await assert.rejects(() => captureNativeVideoMotion(client, files), /Source OpenBone project is missing or cannot be accessed/);
  assert.deepEqual(client.calls, []);

  await writeFile(files.project, "source rig");
  const directoryVideo = join(files.dir, "video-directory");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(directoryVideo);
  await assert.rejects(() => captureNativeVideoMotion(client, { ...files, video: directoryVideo }), /Reference video must be a regular file/);
  assert.deepEqual(client.calls, []);
});

test("video capture requires OpenBone's connected-editor tracker", async t => {
  const files = await fixture(t);
  const client = {
    async listTools() { return { tools: [{ name: "open_project" }, { name: "save_project" }] }; },
    async callTool() { throw new Error("must not call missing tracker"); }
  };
  await assert.rejects(() => captureNativeVideoMotion(client, files), /animate_from_video/);
});

test("video capture refuses to overwrite an existing project copy or pose track", async t => {
  const files = await fixture(t);
  const client = fakeClient();
  await writeFile(files.output, "keep existing output");
  await assert.rejects(() => captureNativeVideoMotion(client, files), /Refusing to overwrite/);
  assert.equal(await readFile(files.output, "utf8"), "keep existing output");
  await rm(files.output);
  await writeFile(files.track, "keep existing track");
  await assert.rejects(() => captureNativeVideoMotion(client, files), /Refusing to overwrite/);
  assert.equal(await readFile(files.track, "utf8"), "keep existing track");
  assert.deepEqual(client.calls, []);
});

test("video capture removes its copy if native tracking fails", async t => {
  const files = await fixture(t);
  const client = fakeClient({ failTool: "animate_from_video" });
  await assert.rejects(() => captureNativeVideoMotion(client, files), /video tracking failed/);
  await assert.rejects(() => access(files.output));
  await assert.rejects(() => access(files.track));
});

test("video capture rolls back a partially written pose track when native tracking throws", async t => {
  const files = await fixture(t);
  const client = {
    ...fakeClient(),
    async callTool({ name, arguments: args }) {
      if (name === "animate_from_video") {
        await writeFile(args.saveTrack, "partial native track");
        throw new Error("editor connection dropped");
      }
      return { content: [{ type: "text", text: "ok" }] };
    }
  };
  await assert.rejects(() => captureNativeVideoMotion(client, files), /editor connection dropped/);
  await assert.rejects(() => access(files.output));
  await assert.rejects(() => access(files.track));
});

test("video capture rejects project/video and output path collisions", async t => {
  const files = await fixture(t);
  const client = fakeClient();
  await assert.rejects(() => captureNativeVideoMotion(client, { ...files, video: files.project }), /separate/);
  await assert.rejects(() => captureNativeVideoMotion(client, { ...files, track: files.video }), /separate/);
  assert.deepEqual(client.calls, []);
});
