import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureScenarioCharacterRigs } from "../src/cli.js";

test("auto-created story characters receive native retargeted clips from the selected donor", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-auto-motion-"));
  const calls = [];
  const client = {};
  const plan = { characters: [{ id: "hero", name: "Hero" }, { id: "friend", name: "Friend" }] };
  const createCharacter = async (_client, options) => {
    calls.push({ type: "create", ...options });
    await writeFile(options.output, "native rig");
  };
  const retarget = async (_client, options) => {
    calls.push({ type: "retarget", ...options });
    await writeFile(options.output, "retargeted native rig");
    return { project: options.output, addedAnimations: [{ name: "Idle" }, { name: "Walk" }] };
  };
  try {
    const projects = await ensureScenarioCharacterRigs(plan, {
      autoCharacters: true,
      characterOutputDir: directory,
      motionDonor: join(directory, "walker.obone"),
      motionAnimations: ["Idle", "Walk"],
      characterViewMode: "profile",
      client,
      createCharacter,
      retarget
    });
    assert.equal(Object.keys(projects).length, 2);
    for (const id of ["hero", "friend"]) {
      assert.match(projects[id], new RegExp(id + "-native-motion-[a-f0-9]{6}\\.obone$"));
      assert.equal(await readFile(projects[id], "utf8"), "retargeted native rig");
    }
    assert.equal(calls.filter(call => call.type === "create").length, 2);
    assert.equal(calls.filter(call => call.type === "retarget").length, 2);
    assert.ok(calls.filter(call => call.type === "create").every(call => call.viewMode === "profile"));
    assert.ok(calls.filter(call => call.type === "retarget").every(call => call.animations.join(",") === "Idle,Walk"));
    assert.ok(calls.filter(call => call.type === "retarget").every(call => call.source.endsWith("walker.obone")));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("auto-created characters keep native structure only when no motion donor is selected", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-auto-plain-"));
  let retargetCalls = 0;
  const client = {};
  try {
    const projects = await ensureScenarioCharacterRigs({ characters: [{ id: "hero", name: "Hero" }] }, {
      autoCharacters: true,
      characterOutputDir: directory,
      client,
      createCharacter: async (_client, options) => writeFile(options.output, "native rig"),
      retarget: async () => { retargetCalls += 1; }
    });
    assert.equal(projects.hero, join(directory, "hero.obone"));
    assert.equal(await readFile(projects.hero, "utf8"), "native rig");
    assert.equal(retargetCalls, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("requires automatic character creation when a motion donor is supplied", async () => {
  await assert.rejects(
    ensureScenarioCharacterRigs({ characters: [] }, { motionDonor: "walker.obone" }),
    /requires --auto-characters/
  );
});

test("uses distinct safe filenames for Persian character IDs", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-brain-persian-ids-"));
  const client = {};
  try {
    const projects = await ensureScenarioCharacterRigs({ characters: [
      { id: "قهرمان", name: "قهرمان" },
      { id: "دوست", name: "دوست" }
    ] }, {
      autoCharacters: true,
      characterOutputDir: directory,
      client,
      createCharacter: async (_client, options) => writeFile(options.output, "native rig")
    });
    assert.notEqual(projects["قهرمان"], projects["دوست"]);
    assert.match(projects["قهرمان"], /character-1\\.obone$/);
    assert.match(projects["دوست"], /character-2\\.obone$/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
