import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createProceduralCharacter, autoRigCharacter } from "../src/character-creator.js";

test("creates a complete native OpenBone character with editable body parts and motion", async () => {
  const calls = [];
  const client = {
    async callTool({ name, arguments: args }) {
      calls.push({ name, args });
      if (name === "new_project") return { content: [{ type: "text", text: "{}" }] };
      if (name === "add_bone" || name === "add_slot") return { content: [{ type: "text", text: JSON.stringify({ id: args.name }) }] };
      if (name === "validate") return { content: [{ type: "text", text: JSON.stringify({ issues: [] }) }] };
      if (name === "export_file") {
        const response = args.format === "gif"
          ? `Saved ${args.out} (74.6 KB) · 12 frames at 12 fps, 480×480`
          : JSON.stringify({ path: args.out, size: 1234 });
        return { content: [{ type: "text", text: response }] };
      }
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
  assert.deepEqual(result.animations, ["Blink", "Idle", "Walk", "Run", "Talk", "Wave", "Jump", "Point"]);
  assert.equal(calls.filter(call => call.name === "add_shape").length, 82);
  assert.equal(calls.filter(call => call.name === "add_ik_constraint").length, 2);
  assert.equal(calls.filter(call => call.name === "add_skin").length, 6);
  assert.equal(calls.filter(call => call.name === "add_skin_set").length, 8);
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.skin === "Adventure" && call.args.name === "shirt-body"));
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.skin === "Formal" && call.args.name === "left-shoe"));
  assert.ok(calls.some(call => call.name === "get_stats"));
  assert.equal(calls.filter(call => call.name === "create_animation").length, 8);
  assert.equal(calls.filter(call => call.name === "set_keys").length, 46);
  const idleBlinkTracks = calls.filter(call => call.name === "set_keys" && call.args.animation === "Idle" && call.args.target === "slot" && call.args.property === "attachment");
  assert.equal(idleBlinkTracks.length, 2, "Idle should animate both eye attachments for natural blinking");
  for (const track of idleBlinkTracks) {
    assert.deepEqual(track.args.keys.map(key => key.value), [
      track.args.id === "left-eye-white" ? "left-eye-white" : "right-eye-white",
      track.args.id === "left-eye-white" ? "left-eye-white" : "right-eye-white",
      "eye-closed",
      track.args.id === "left-eye-white" ? "left-eye-white" : "right-eye-white",
      track.args.id === "left-eye-white" ? "left-eye-white" : "right-eye-white",
      "eye-closed",
      track.args.id === "left-eye-white" ? "left-eye-white" : "right-eye-white",
      track.args.id === "left-eye-white" ? "left-eye-white" : "right-eye-white"
    ]);
    assert.deepEqual(track.args.keys.map(key => key.time), [0, 0.36, 0.41, 0.49, 1.44, 1.49, 1.57, 2]);
  }
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.name === "face"));
  const adventureLeftShoe = calls.find(call => call.name === "add_shape" && call.args.skin === "Adventure" && call.args.name === "left-shoe");
  const formalRightShoe = calls.find(call => call.name === "add_shape" && call.args.skin === "Formal" && call.args.name === "right-shoe");
  assert.equal(adventureLeftShoe.args.x, 9, "outfit skins must preserve the base foot attachment offset");
  assert.equal(formalRightShoe.args.x, 9, "both shoes must keep the same local forward offset");
  const adventureThigh = calls.find(call => call.name === "add_shape" && call.args.skin === "Adventure" && call.args.name === "left-trouser");
  assert.equal(adventureThigh.args.height, 43, "outfit skins must preserve the base leg length");
  assert.equal(adventureThigh.args.rotation, 90, "outfit skins must preserve leg-axis alignment");
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "left-thigh" && call.args.x <= -25));
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "right-thigh" && call.args.x >= 25));
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "left-shin" && call.args.x === 43 && call.args.y === 0));
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "right-foot" && call.args.x === 39 && call.args.y === 0));
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "right-foot" && call.args.rotation === 90), "feet should face horizontally in the neutral stance");
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "left-thigh" && call.args.rotation === -90), "leg chains must point down in setup pose");
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "left-forearm" && call.args.x === 31 && call.args.y === 0), "arm children must attach at parent endpoints");
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "left-hand" && call.args.x === 28 && call.args.y === 0 && call.args.rotation === 90), "hand orientation must compensate for the downward arm chain");
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.skin === "Happy" && call.args.name === "mouth_rest"));
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.skin === "Surprised" && call.args.name === "right-eyebrow"));
  assert.ok(calls.some(call => call.name === "set_keys" && call.args.animation === "Blink" && call.args.target === "slot" && call.args.property === "attachment"));
  assert.ok(calls.some(call => call.name === "add_skin_set" && call.args.name === "Adventure-Happy"));
  assert.ok(calls.some(call => call.name === "set_keys" && call.args.animation === "Walk" && call.args.id === "left-foot-target" && call.args.property === "x"));
  assert.ok(calls.some(call => call.name === "set_keys" && call.args.animation === "Walk" && call.args.id === "right-foot-target" && call.args.property === "y"));
  const leftWalkX = calls.find(call => call.name === "set_keys" && call.args.animation === "Walk" && call.args.id === "left-foot-target" && call.args.property === "x");
  const rightWalkX = calls.find(call => call.name === "set_keys" && call.args.animation === "Walk" && call.args.id === "right-foot-target" && call.args.property === "x");
  const gaitTimes = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
  assert.deepEqual(leftWalkX.args.keys.map(key => key.time), gaitTimes, "walk stride must use eight grounded gait phases and a seamless loop");
  assert.deepEqual(rightWalkX.args.keys.map(key => key.time), gaitTimes);
  assert.equal(leftWalkX.args.keys[2].value, -15, "left foot should swing forward during the first half stride");
  assert.equal(rightWalkX.args.keys[2].value, 15, "right foot should counter-swing during the first half stride");
  assert.equal(leftWalkX.args.keys[6].value, -35, "left foot should counter-swing during the second half stride");
  assert.equal(rightWalkX.args.keys[6].value, 35, "right foot should swing forward during the second half stride");
  const leftWalkY = calls.find(call => call.name === "set_keys" && call.args.animation === "Walk" && call.args.id === "left-foot-target" && call.args.property === "y");
  const rightWalkY = calls.find(call => call.name === "set_keys" && call.args.animation === "Walk" && call.args.id === "right-foot-target" && call.args.property === "y");
  assert.deepEqual(leftWalkY.args.keys.map(key => key.value), [-85, -85, -72, -78, -85, -85, -72, -78, -85],
    "left foot must hold the ground during stance and lift only during swing");
  assert.deepEqual(rightWalkY.args.keys.map(key => key.value), [-72, -78, -85, -85, -72, -78, -85, -85, -72],
    "right foot must alternate support with the left foot");
  assert.equal(leftWalkY.args.keys[0].value, leftWalkY.args.keys.at(-1).value, "left foot must close the loop without a pose pop");
  assert.equal(rightWalkY.args.keys[0].value, rightWalkY.args.keys.at(-1).value, "right foot must close the loop without a pose pop");
  const footLock = calls.find(call => call.name === "lock_feet" && call.args.animation === "Walk");
  assert.deepEqual(footLock.args.bones, ["left-foot-target", "right-foot-target"], "native foot locking must target both leg IK controls");
  assert.equal(footLock.args.fps, 30);
  const loopAnalysis = calls.find(call => call.name === "find_loop" && call.args.animation === "Walk");
  assert.equal(loopAnalysis.args.crop, true, "native loop analysis should close and crop the walk cycle");
  assert.ok(result.walkFootLocks && result.walkLoop, "the native contact and loop reports should be returned");


  assert.ok(calls.some(call => call.name === "set_keys" && call.args.animation === "Run" && call.args.id === "left-foot-target" && call.args.property === "y"));
  assert.ok(calls.some(call => call.name === "set_keys" && call.args.animation === "Jump" && call.args.id === "right-foot-target" && call.args.property === "y"));
  assert.ok(!calls.some(call => call.name === "set_keys" && call.args.animation === "Jump" && /^(left|right)-thigh$/u.test(call.args.id)), "Jump must not key IK-controlled thigh rotations");
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.name === "shirt-collar"));
  assert.ok(calls.some(call => call.name === "add_shape" && call.args.name === "left-eyebrow"));
  assert.ok(calls.some(call => call.name === "add_bone" && call.args.name === "jaw"));
  assert.deepEqual(calls.filter(call => call.name === "add_shape" && /^mouth_/.test(call.args.name) && !call.args.skin).map(call => call.args.name),
    ["mouth_rest", "mouth_closed", "mouth_small", "mouth_open", "mouth_wide", "mouth_round"]);
  assert.ok(calls.some(call => call.name === "validate"));
  assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "png" && !call.args.skin));
  assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "png" && call.args.skin === "Adventure"));
  assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "png" && call.args.skin === "Formal"));
  assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "gif" && call.args.animation === "Walk"));
  assert.ok(calls.some(call => call.name === "export_file" && call.args.format === "png" && call.args.skin === "Happy"));
  assert.deepEqual(Object.keys(result.outfitPreviews), ["Adventure", "Formal"]);
  assert.match(result.walkPreview, /-walk\.gif$/u);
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