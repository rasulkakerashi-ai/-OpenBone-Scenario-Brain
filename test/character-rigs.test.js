import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importCharacterRigs, inferCharacterTravelDirection, inferCharacterTravelDistance, matchPlanByCharacter } from "../src/character-rigs.js";

test("imports separate character rigs and preserves character-specific clip ownership", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-character-rigs-"));
  try {
    const paths = {};
    for (const [id, animation] of [["alice", "walk"], ["bob", "talk"]]) {
      paths[id] = join(directory, `${id}.obone`);
      await writeFile(paths[id], JSON.stringify({
        name: id,
        format: "openbone",
        skeleton: { bones: [{ id: `${id}-root`, name: "root" }, { id: `${id}-thigh`, name: "thigh" }] },
        animations: [{ id: `${id}-anim`, name: animation }]
      }));
    }

    const bones = [{ id: "stage-root", name: "root", parent: null }];
    const imported = [];
    const calls = [];
    const call = async (_client, name, args) => {
      calls.push({ name, args });
      if (name === "get_document") return JSON.stringify({ bones });
      if (name === "import_data") {
        const id = args.document.includes("alice") ? "alice" : "bob";
        const root = { id: `${id}-container`, name: id, parent: "stage-root" };
        const child = { id: `${id}-thigh`, name: "thigh", parent: root.id };
        bones.push(root, child);
        imported.push({ id, animation: args.document.includes("alice") ? "walk" : "talk" });
        return JSON.stringify({ animations: [{ id: `${id}-clip`, name: imported.at(-1).animation }] });
      }
      if (name === "update_bone") {
        const bone = bones.find(item => item.id === args.bone);
        bone.x = args.x;
        return "{}";
      }
      throw new Error(`Unexpected tool: ${name}`);
    };
    const plan = {
      title: "Two actors",
      characters: [{ id: "alice", name: "Alice" }, { id: "bob", name: "Bob" }],
      scenes: [{ id: "scene-1", title: "Meet", beats: [
        { id: "a1", kind: "action", characterId: "alice", characterName: "Alice", content: "walks forward" },
        { id: "b1", kind: "dialogue", characterId: "bob", characterName: "Bob", content: "Hello" }
      ] }]
    };
    const rigs = await importCharacterRigs(
      { }, plan, paths, "stage-root", call, () => {}
    );
    assert.equal(rigs.alice.bones.length, 2);
    assert.equal(rigs.bob.bones.length, 2);
    assert.equal(rigs.alice.bones[0].id, "alice-container", "the imported character root must be retained for whole-rig motion");
    assert.equal(rigs.bob.bones[0].id, "bob-container", "each character keeps its own imported root");
    assert.equal(rigs.alice.bones[0].x, -70, "the returned root descriptor must reflect its actual OpenBone stage position");
    assert.equal(rigs.bob.bones[0].x, 70, "the returned root descriptor must reflect its actual OpenBone stage position");
    assert.equal(rigs.alice.x, -70);
    assert.equal(rigs.bob.x, 70);
    assert.equal(calls.filter(item => item.name === "import_data").length, 2);
    assert.equal(calls.filter(item => item.name === "update_bone").length, 2);

    const animations = [
      { id: "alice-clip", name: "walk", duration: 1 },
      { id: "bob-clip", name: "talk", duration: 1 }
    ];
    const matching = matchPlanByCharacter(plan, animations, rigs);
    assert.equal(matching.readyForExecution, true);
    assert.deepEqual(matching.matches.map(item => item.animationId), ["alice-clip", "bob-clip"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects missing rig paths instead of reusing another character's rig", async () => {
  const plan = {
    characters: [{ id: "alice" }, { id: "bob" }],
    scenes: []
  };
  await assert.rejects(
    () => importCharacterRigs({}, plan, { alice: "alice.obone" }, "root", async () => "{}"),
    /Multi-character build needs a rig project for "bob"/
  );
});


test("keeps a character's stage x-position when earlier characters are absent from a segment", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scenario-character-position-"));
  try {
    const bobPath = join(directory, "bob.obone");
    await writeFile(bobPath, JSON.stringify({
      skeleton: { bones: [{ id: "bob-root", name: "root" }, { id: "bob-hip", name: "hip" }] },
      animations: [{ id: "bob-walk", name: "walk" }]
    }));
    const bones = [{ id: "stage-root", name: "root", parent: null }];
    const call = async (_client, name, args) => {
      if (name === "get_document") return JSON.stringify({ bones });
      if (name === "import_data") {
        bones.push({ id: "bob-container", name: "root", parent: "stage-root" }, { id: "bob-hip", name: "hip", parent: "bob-container" });
        return JSON.stringify({ animations: [{ id: "bob-walk-imported", name: "walk" }] });
      }
      if (name === "update_bone") {
        bones.find(item => item.id === args.bone).x = args.x;
        return "{}";
      }
      throw new Error("Unexpected tool " + name);
    };
    const plan = {
      characters: [{ id: "bob", name: "Bob" }],
      scenes: [{ id: "s", beats: [{ id: "b", characterId: "bob" }] }]
    };
    const rigs = await importCharacterRigs({}, plan, { bob: bobPath }, "stage-root", call, () => {}, {
      characterOrder: ["alice", "bob"]
    });
    assert.equal(rigs.bob.x, 70);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test("places the most frequent dialogue partners beside one another near stage center", async () => {
  const { planDialogueBlocking } = await import("../src/character-rigs.js");
  const plan = {
    characters: ["narrator", "sara", "ali", "guard"].map(id => ({ id })),
    scenes: [{ beats: [
      { id: "d1", kind: "dialogue", characterId: "sara", start: 0, duration: 1 },
      { id: "d2", kind: "dialogue", characterId: "ali", start: 2, duration: 1 },
      { id: "d3", kind: "dialogue", characterId: "sara", start: 4, duration: 1 },
      { id: "d4", kind: "dialogue", characterId: "ali", start: 6, duration: 1 },
      { id: "d5", kind: "dialogue", characterId: "guard", start: 20, duration: 1 }
    ] }]
  };
  const blocking = planDialogueBlocking(plan);
  assert.deepEqual(blocking.focusPair, ["sara", "ali"]);
  assert.equal(blocking.exchangeCount, 3);
  assert.deepEqual(blocking.order, ["narrator", "sara", "ali", "guard"]);
  assert.equal(blocking.positions.sara, -70);
  assert.equal(blocking.positions.ali, 70);
});

test("preserves an explicit stable cast order while still reporting the dialogue focus pair", async () => {
  const { planDialogueBlocking } = await import("../src/character-rigs.js");
  const plan = {
    characters: [{ id: "sara" }, { id: "ali" }, { id: "guard" }],
    scenes: [{ beats: [
      { id: "d1", kind: "dialogue", characterId: "ali", start: 0, duration: 1 },
      { id: "d2", kind: "dialogue", characterId: "sara", start: 1, duration: 1 }
    ] }]
  };
  const blocking = planDialogueBlocking(plan, ["guard", "sara", "ali"]);
  assert.deepEqual(blocking.order, ["guard", "sara", "ali"]);
  assert.deepEqual(blocking.focusPair, ["ali", "sara"]);
  assert.deepEqual(blocking.positions, { guard: -140, sara: 0, ali: 140 });
});

test("directs approach and retreat toward the named or nearest staged partner", () => {
  const plan = {
    characters: [{ id: "sara", name: "Sara" }, { id: "ali", name: "Ali" }, { id: "guard", name: "Guard" }]
  };
  const rigs = {
    sara: { x: -140, gazeDirection: 1 },
    ali: { x: 0, gazeDirection: -1 },
    guard: { x: 140, gazeDirection: -1 }
  };
  assert.equal(inferCharacterTravelDirection({ characterId: "sara", content: "approaches Guard" }, plan, rigs), 1);
  assert.equal(inferCharacterTravelDirection({ characterId: "sara", content: "moves closer" }, plan, rigs), 1);
  assert.equal(inferCharacterTravelDirection({ characterId: "guard", content: "backs away from Sara" }, plan, rigs, "retreat"), 1);
  assert.equal(inferCharacterTravelDirection({ characterId: "guard", content: "approaches Sara" }, plan, rigs, "approach"), -1);
  assert.equal(inferCharacterTravelDirection({ characterId: "ali", content: "approaches Sara" }, plan, rigs), -1);
});


test("aims each member of a three-character addressed conversation toward the correct partner", async () => {
  const { planDialogueBlocking } = await import("../src/character-rigs.js");
  const plan = {
    characters: [{ id: "sara" }, { id: "ali" }, { id: "reza" }],
    scenes: [{ beats: [
      { id: "d1", kind: "dialogue", characterId: "sara", targetCharacterIds: ["ali", "reza"], start: 0, duration: 2 },
      { id: "d2", kind: "dialogue", characterId: "ali", targetCharacterIds: ["sara"], start: 3, duration: 1 },
      { id: "d3", kind: "dialogue", characterId: "reza", targetCharacterIds: ["sara"], start: 5, duration: 1 }
    ] }]
  };
  const blocking = planDialogueBlocking(plan, ["sara", "ali", "reza"]);
  assert.deepEqual(blocking.gazeTargets, { sara: "ali", ali: "sara", reza: "sara" });
});

test("sizes approach and retreat travel from the addressed partner's stage gap", () => {
  const plan = { characters: [
    { id: "sara", name: "Sara" }, { id: "ali", name: "Ali" }, { id: "guard", name: "Guard" }
  ] };
  const rigs = { sara: { x: -140 }, ali: { x: 0 }, guard: { x: 260 } };
  assert.equal(inferCharacterTravelDistance({ characterId: "sara", content: "approaches Guard" }, plan, rigs), 105);
  assert.equal(inferCharacterTravelDistance({ characterId: "sara", content: "approaches Ali" }, plan, rigs), 30);
  assert.equal(inferCharacterTravelDistance({ characterId: "sara", content: "approaches Ali" }, plan, { sara: { x: 0 }, ali: { x: 80 } }), 0);
  assert.equal(inferCharacterTravelDistance({ characterId: "sara", content: "backs away from Ali" }, plan, rigs, "retreat"), 40);
});
