import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createProceduralCharacter, autoRigCharacter } from "../src/character-creator.js";

test("creates a native OpenBone character structure without authoring animation keys", async () => {
  const calls = [];
  const client = {
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === "new_project") return { content: [{ type: "text", text: "{}" }] };
      if (name === "add_bone" || name === "add_slot") return { content: [{ type: "text", text: JSON.stringify({ id: args.name }) }] };
      if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [] }) }] };
      if (name === "export_file") return { content: [{ type: "text", text: JSON.stringify({ path: args.out, size: 1234 }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  const result = await createProceduralCharacter(client, {
    name: "Test Hero", output: "/tmp/test-hero.obone", preview: "/tmp/test-hero.png"
  });
  assert.equal(result.name, "Test Hero");
  assert.equal(result.bones, 18);
  assert.equal(result.constraints, 2);
  assert.deepEqual(result.skins, ["default", "Adventure", "Formal", "Happy", "Sad", "Surprised", "Angry"]);
  assert.equal(result.skinSets.length, 8);
  assert.deepEqual(Object.keys(result.expressionPreviews), ["Happy", "Sad", "Surprised", "Angry"]);
  assert.deepEqual(result.animations, []);
  assert.equal(calls.filter(call => call.name === "add_shape").length, 82);
  assert.equal(calls.filter(call => call.name === "add_ik_constraint").length, 2);
  assert.equal(calls.filter(call => call.name === "add_skin").length, 6);
  assert.equal(calls.filter(call => call.name === "add_skin_set").length, 8);
  assert.ok(calls.some(call => call.name === "get_stats"));
  assert.equal(calls.filter(call => call.name === "create_animation").length, 1, "only one temporary empty native still-preview clip may be created");
  assert.equal(calls.some(call => call.name === "delete_animation" && call.args.animation === "__scenario_still_preview"), true, "the temporary still-preview clip must be removed before saving");
  assert.equal(calls.some(call => call.name === "set_keys"), false, "Scenario Brain must not synthesize sample motion keys");
  assert.equal(calls.some(call => call.name === "lock_feet"), false);
  assert.equal(calls.some(call => call.name === "find_loop"), false);
  assert.equal(calls.some(call => call.name === "export_file" && call.args.format === "gif"), false);
  assert.equal(calls.some(call => call.name === "save_project"), true);
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.name === "face"));
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.skin === "Happy" && call.args.name === "mouth_rest"));
  assert.ok(calls.some(call => call.name === "add_skin_set" && call.args.name === "Adventure-Happy"));
  assert.ok(calls.some(call => call.name === "validate"));
  assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "png" && !call.args.skin));
  assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "png" && call.args.skin === "Adventure"));
  assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "png" && call.args.skin === "Formal"));
  assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "png" && call.args.skin === "Happy"));
  assert.deepEqual(Object.keys(result.outfitPreviews), ["Adventure", "Formal"]);
  assert.equal(result.walkPreview, undefined);
});

test("builds a visibly distinct native character from structured AI design traits", async () => {
  const calls = [];
  const client = {
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === "new_project") return { content: [{ type: "text", text: "{}" }] };
      if (name === "add_bone" || name === "add_slot") return { content: [{ type: "text", text: JSON.stringify({ id: args.name }) }] };
      if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [] }) }] };
      if (name === "export_file") return { content: [{ type: "text", text: JSON.stringify({ path: args.out, size: 1234 }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  const spec = {
    body: { build: "heavy", height: "tall", headSize: "large" },
    appearance: { hairStyle: "long", beard: "long", outfit: "traditional", accessory: "cane" }
  };
  const result = await createProceduralCharacter(client, {
    name: "Old Sage", output: "/tmp/old-sage.obone", spec
  });
  assert.equal(result.name, "Old Sage");
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "cane-prop"));
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "cane-prop" && call.args.parent === "right-hand"));
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.name === "facial-hair" && call.args.shape === "polygon"));
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.name === "left-long-hair"));
  assert.ok(calls.some(call => call.name === "add_physics_constraint" && call.args.name === "left-hair-secondary-motion"));
  assert.ok(calls.some(call => call.name === "add_physics_constraint" && call.args.name === "right-hair-secondary-motion"));
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "left-thigh" && call.args.length > 42));
  const customBaseBody = calls.find(call => call.name === "add_shape" && !call.args.skin && call.args.name === "shirt-body");
  assert.ok(Array.isArray(customBaseBody.args.points), "traditional body geometry should use native polygon points");
  const baseBodyX = customBaseBody.args.points.filter((_, index) => index % 2 === 0);
  assert.ok(Math.max(...baseBodyX) - Math.min(...baseBodyX) > 53,
    "heavy-character polygon should retain its wider torso silhouette");
  const customAdventureBody = calls.find(call => call.name === "add_shape" && call.args.skin === "Adventure" && call.args.name === "shirt-body");
  assert.ok(Array.isArray(customAdventureBody.args.points), "traditional polygon outfits should retain their polygon silhouette");
  const customAdventureTrouser = calls.find(call => call.name === "add_shape" && call.args.skin === "Adventure" && call.args.name === "left-trouser");
  assert.ok(customAdventureTrouser.args.height > 43, "outfit changes must retain tall-character leg proportions");
  assert.ok(customAdventureTrouser.args.width > 19, "outfit changes must retain heavy-character limb width");
});

test("keeps bald characters free of hair attachments", async () => {
  const calls = [];
  const client = {
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === "new_project") return { content: [{ type: "text", text: "{}" }] };
      if (name === "add_bone" || name === "add_slot") return { content: [{ type: "text", text: JSON.stringify({ id: args.name }) }] };
      if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [] }) }] };
      if (name === "export_file") return { content: [{ type: "text", text: JSON.stringify({ path: args.out, size: 1234 }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  await createProceduralCharacter(client, {
    name: "Bald Character", output: "/tmp/bald-character.obone",
    spec: { appearance: { hairStyle: "bald" } }
  });
  assert.ok(!calls.some(call => call.name === "add_shape" && /hair-(cap|fringe)/u.test(call.args.name)));
});

test("rejects an empty character name before opening OpenBone", async () => {
  let called = false;
  await assert.rejects(() => createProceduralCharacter({
    callTool: async () => { called = true; return { content: [{ type: "text", text: "{}" }] }; }
  }, { name: "  " }), /cannot be empty/);
  assert.equal(called, false);
});

test("refuses unsupported vector-only AutoRig input and removes the unused copy", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openbone-autorig-empty-"));
  const source = join(directory, "vector-only.obone");
  const output = join(directory, "vector-only-rigged.obone");
  await writeFile(source, "original vector project");
  const calls = [];
  const client = {
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === "auto_rig") return { content: [{ type: "text", text: JSON.stringify({ bones: [], parts: [], warnings: ["No image or mesh attachments"] }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  try {
    await assert.rejects(
      autoRigCharacter(client, { project: source, output }),
      /no riggable image\/mesh parts/i
    );
    assert.equal(await readFile(source, "utf8"), "original vector project");
    await assert.rejects(readFile(output), { code: "ENOENT" });
    assert.equal(calls.filter(call => call.name === "auto_rig").length, 1, "must stop after the native dry-run plan");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("removes the copied output when native AutoRig preflight cannot open the project", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openbone-autorig-open-failure-"));
  const source = join(directory, "parts.obone");
  const output = join(directory, "parts-rigged.obone");
  await writeFile(source, "original user character project");
  const client = {
    async callTool({ name }) {
      if (name === "open_project") return { isError: true, content: [{ type: "text", text: "invalid project" }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  try {
    await assert.rejects(autoRigCharacter(client, { project: source, output }), /could not open the copied project/i);
    assert.equal(await readFile(source, "utf8"), "original user character project");
    await assert.rejects(readFile(output), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("auto-rigs a copied user project with native OpenBone tools and preserves the source", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openbone-autorig-test-"));
  const source = join(directory, "parts.obone");
  const output = join(directory, "parts-rigged.obone");
  const preview = join(directory, "parts-rigged-preview.png");
  await writeFile(source, "original user character project");
  const calls = [];
  const client = {
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === "auto_rig") return { content: [{ type: "text", text: JSON.stringify({ bones: ["torso", "head"], warnings: [], dryRun: args.dryRun }) }] };
      if (name === "inspect_pose") return { content: [{ type: "text", text: JSON.stringify({ bones: [{ name: "root", x: 0, y: 0, rotation: 0 }] }) }] };
      if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [] }) }] };
      if (name === "export_file") return { content: [{ type: "text", text: JSON.stringify({ path: args.out, size: 1234 }) }] };
      if (name === "get_stats") return { content: [{ type: "text", text: JSON.stringify({ bones: 8, slots: 10 }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  try {
    const result = await autoRigCharacter(client, { project: source, output, preview });
    assert.equal(await readFile(source, "utf8"), "original user character project");
    assert.equal(await readFile(output, "utf8"), "original user character project");
    assert.equal(result.project, output);
    assert.equal(result.preview, preview);
    assert.equal(calls.filter(call => call.name === "auto_rig").length, 2, "native AutoRig must plan first and then apply");
    assert.equal(calls.find(call => call.name === "auto_rig").args.ik, true);
    assert.equal(calls.find(call => call.name === "auto_rig").args.dryRun, true);
    assert.equal(calls.filter(call => call.name === "auto_rig")[1].args.dryRun, false);
    assert.ok(calls.some(call => call.name === "inspect_pose"), "native setup pose must be inspected after rigging");
    assert.ok(result.pose.bones.length > 0);
    assert.ok(calls.some(call => call.name === "get_summary"));
    assert.ok(calls.some(call => call.name === "save_project"));
    assert.ok(calls.some(call => call.name === "validate"));
    assert.ok(calls.some(call => call.name === "render_frame"));
    assert.ok(calls.some(call => call.name === "get_stats"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("removes the copied rig and partial preview when native validation fails", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openbone-autorig-validation-failure-"));
  const source = join(directory, "parts.obone");
  const output = join(directory, "parts-rigged.obone");
  const preview = join(directory, "parts-preview.png");
  await writeFile(source, "original user character project");
  const client = {
    async callTool({ name, arguments: args }) {
      if (name === "auto_rig") return { content: [{ type: "text", text: JSON.stringify({ bones: ["torso"], parts: ["torso"] }) }] };
      if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [{ message: "broken attachment" }] }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  try {
    await assert.rejects(autoRigCharacter(client, { project: source, output, preview }), /validation failed/i);
    assert.equal(await readFile(source, "utf8"), "original user character project");
    await assert.rejects(readFile(output), { code: "ENOENT" });
    await assert.rejects(readFile(preview), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects preview path collisions before opening or modifying a project copy", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openbone-autorig-preview-collision-"));
  const source = join(directory, "parts.obone");
  const output = join(directory, "parts-rigged.obone");
  await writeFile(source, "original user character project");
  let called = false;
  try {
    await assert.rejects(autoRigCharacter({
      callTool: async () => { called = true; return { content: [{ type: "text", text: "{}" }] }; }
    }, { project: source, output, preview: output }), /preview must be a separate file/i);
    assert.equal(called, false);
    await assert.rejects(readFile(output), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("does not overwrite an existing preview file during native AutoRig", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openbone-autorig-preview-exists-"));
  const source = join(directory, "parts.obone");
  const output = join(directory, "parts-rigged.obone");
  const preview = join(directory, "existing-preview.png");
  await writeFile(source, "original user character project");
  await writeFile(preview, "keep this preview");
  const client = {
    async callTool({ name }) {
      if (name === "auto_rig") return { content: [{ type: "text", text: JSON.stringify({ bones: ["torso"], parts: ["torso"] }) }] };
      return { content: [{ type: "text", text: "{}" }] };
    }
  };
  try {
    await assert.rejects(autoRigCharacter(client, { project: source, output, preview }), { code: "EEXIST" });
    assert.equal(await readFile(source, "utf8"), "original user character project");
    assert.equal(await readFile(preview, "utf8"), "keep this preview");
    await assert.rejects(readFile(output), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});