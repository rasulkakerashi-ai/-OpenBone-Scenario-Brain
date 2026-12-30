import test from "node:test";
import assert from "node:assert/strict";
import { buildSequenceWithClient } from "../src/state-machine-builder.js";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";

const plan = compileScenario(parseScenario([
  "Character: sara | Sara",
  "Scene: Garden",
  "Action: sara | walks to the gate | 2",
  "Dialogue: sara | Hello there | 2"
].join("\n")));

class FakeClient {
  constructor({ failOn, animations, bones } = {}) {
    this.calls = [];
    this.failOn = failOn;
    this.animations = animations ?? [
      { id: "walk-id", name: "walk", duration: 1 },
      { id: "talk-id", name: "talk", duration: 1 }
    ];
    this.bones = bones ?? [];
  }
  async listTools() {
    return { tools: [
      "open_project", "get_document", "validate", "create_state_machine",
      "create_animation", "set_keys", "add_state", "simulate_state_machine", "render_gif", "inspect_pose", "export_file", "undo", "paste_keys", "import_audio", "add_audio_key", "lip_sync", "add_layer"
    ].map(name => ({ name })) };
  }
  async callTool({ name, arguments: args }) {
    this.calls.push({ name, args });
    if (name === this.failOn) {
      return { isError: true, content: [{ type: "text", text: "simulated failure" }] };
    }
    if (name === "get_document" && args.section === "animations") {
      return { content: [{ type: "text", text: JSON.stringify(this.animations) }] };
    }
    if (name === "get_document" && args.section === "stateMachines") {
      return { content: [{ type: "text", text: "[]" }] };
    }
    if (name === "get_document" && args.section === "skeleton") {
      return { content: [{ type: "text", text: JSON.stringify({ bones: this.bones }) }] };
    }
    if (name === "validate") {
      return { content: [{ type: "text", text: "No issues found." }] };
    }
    if (name === "create_animation") {
      this.animations.push({ id: `id_${args.name}`, name: args.name, duration: args.duration, timelines: [] });
      return { content: [{ type: "text", text: JSON.stringify({ id: `id_${args.name}` }) }] };
    }
    if (name === "set_keys") {
      const animation = this.animations.find(item => item.name === args.animation);
      animation.timelines.push({ target: args.target, id: args.id, property: args.property, keys: args.keys });
      return { content: [{ type: "text", text: "{}" }] };
    }
    if (name === "create_state_machine") {
      return { content: [{ type: "text", text: JSON.stringify({ id: "sm1", layer: "sm1_layer1" }) }] };
    }
    if (name === "add_layer") {
      return { content: [{ type: "text", text: JSON.stringify({ id: args.name }) }] };
    }
    if (name === "inspect_pose") {
      const animation = this.animations.find(item => item.name === args.animation);
      const sample = property => {
        const timeline = animation?.timelines?.find(item => item.id === "root" && item.property === property);
        if (!timeline?.keys?.length) return args.time ?? 0;
        const first = timeline.keys[0], last = timeline.keys.at(-1);
        const fraction = Math.max(0, Math.min(1, (args.time ?? 0) / (animation.duration || 1)));
        return first.value + (last.value - first.value) * fraction;
      };
      const x = sample("x"), y = sample("y"), rotation = sample("rotation");
      return { content: [{ type: "text", text: JSON.stringify([{ bone: "root", worldX: x, worldY: y, worldRotation: rotation, local: { x, y, rotation } }]) }] };
    }
    if (name === "render_gif") {
      return { content: [{ type: "text", text: "Saved preview.gif" }] };
    }
    if (name === "export_file") {
      return { content: [{ type: "text", text: `Saved ${args.out}` }] };
    }
    return { content: [{ type: "text", text: "{}" }] };
  }
  async close() {}
}

test("requires separate native OpenBone rig projects for simultaneous multi-character beats", async () => {
  const overlapping = compileScenario(parseScenario([
    "Character: sara | Sara",
    "Character: ali | Ali",
    "Scene: Garden",
    "Action: sara | walks to the gate | 2 | 0",
    "Action: ali | waves hello | 2 | 1"
  ].join("\n")));
  const client = new FakeClient();
  await assert.rejects(
    () => buildSequenceWithClient(client, "character.obone", overlapping),
    /separate OpenBone rig project for every character/i
  );
  assert.equal(client.calls.length, 0, "unsupported concurrency must be rejected before project mutation");
});

test("layers a dialogue beat additively over the same character's action without importing a duplicate rig", async () => {
  const sameCharacterOverlap = compileScenario(parseScenario([
    "Character: sara | Sara",
    "Scene: Garden",
    "Action: sara | walks to the gate | 2 | 0",
    "Dialogue: sara | Hello there | 2 | 1"
  ].join("\n")));
  assert.equal(sameCharacterOverlap.hasOverlaps, true);
  const client = new FakeClient();
  const result = await buildSequenceWithClient(client, "character.obone", sameCharacterOverlap, {
    previewPath: "walk-and-talk.gif"
  });
  const addedLayer = client.calls.find(call => call.name === "add_layer");
  assert.ok(addedLayer, "dialogue should receive its own parallel layer");
  assert.equal(addedLayer.args.blend, "add");
  assert.match(addedLayer.args.name, /dialogue_add/);
  const states = client.calls.filter(call => call.name === "add_state").map(call => call.args);
  assert.equal(states.length, 3, "base action plus dialogue hold and dialogue animation should be scheduled");
  assert.ok(states.some(state => state.animation === "walk"));
  assert.ok(states.some(state => state.animation === "talk"));
  assert.equal(result.status, "preview-rendered");
  assert.equal(result.concurrent, true);
  assert.equal(client.calls.some(call => call.name === "import_data"), false, "single-character overlap must reuse its existing rig");
});

test("rejects unsupported same-character action/action overlaps before opening the project", async () => {
  const unsupported = compileScenario(parseScenario([
    "Character: sara | Sara",
    "Scene: Garden",
    "Action: sara | walks to the gate | 2 | 0",
    "Action: sara | runs to the gate | 2 | 1"
  ].join("\n")));
  const client = new FakeClient();
  await assert.rejects(
    () => buildSequenceWithClient(client, "character.obone", unsupported),
    /action plus one dialogue beat/i
  );
  assert.equal(client.calls.length, 0);
});

test("uses sparse native additive upper-body dialogue motion over a concurrent walk", async () => {
  const overlap = compileScenario(parseScenario([
    "Character: sara | Sara",
    "Scene: Garden",
    "Action: sara | walks to the gate | 2 | 0",
    "Dialogue: sara | Hello there | 2 | 1"
  ].join("\n")));
  const client = new FakeClient({
    bones: [
      { id: "root", name: "root", parent: null, x: 0, y: 0, rotation: 0 },
      { id: "head", name: "head", parent: "root", x: 0, y: 0, rotation: 0 },
      { id: "jaw", name: "jaw", parent: "head", x: 0, y: 0, rotation: 0 },
      { id: "torso", name: "torso", parent: "root", x: 0, y: 0, rotation: 0 },
      { id: "upper-arm", name: "right-upper-arm", parent: "torso", x: 0, y: 0, rotation: 0 },
      { id: "forearm", name: "right-forearm", parent: "upper-arm", x: 0, y: 0, rotation: 0 },
      { id: "hand", name: "right-hand", parent: "forearm", x: 0, y: 0, rotation: 0 },
      { id: "thigh", name: "front-thigh", parent: "root", x: 0, y: 0, rotation: 0 }
    ]
  });
  const result = await buildSequenceWithClient(client, "character.obone", overlap, { previewPath: "walk-talk-sparse.gif" });
  const overlay = result.sparseAdditiveOverlays.find(item => item.beatId === "scene-1-beat-2");
  assert.equal(overlay.status, "applied");
  assert.equal(overlay.blend, "add");
  assert.ok(overlay.tracks > 0);
  assert.equal(overlay.bones.includes("thigh"), false, "sparse overlay must not key locomotion legs");
  const overlayAnimation = client.calls.find(call => call.name === "create_animation" && call.args.name === overlay.animation);
  assert.ok(overlayAnimation);
  const overlayKeys = client.calls.filter(call => call.name === "set_keys" && call.args.animation === overlay.animation);
  assert.ok(overlayKeys.length > 0);
  assert.equal(overlayKeys.some(call => call.args.id === "thigh"), false);
  const dialogueState = client.calls.find(call => call.name === "add_state" && call.args.animation === overlay.animation);
  assert.ok(dialogueState, "the additive dialogue state must play the sparse overlay animation");
  assert.equal(client.calls.some(call => call.name === "add_layer" && call.args.blend === "add"), true);
});

test("creates a sequential state machine in reverse dependency order", async () => {
  const client = new FakeClient();
  const result = await buildSequenceWithClient(client, "character.obone", plan, { previewPath: "preview.gif" });
  const states = client.calls.filter(call => call.name === "add_state").map(call => call.args);
  assert.equal(result.status, "preview-rendered");
  assert.deepEqual(states.map(state => state.name), ["beat_002", "handoff_001", "beat_001"]);
  assert.equal(states[0].entry, false);
  assert.equal(states[0].onComplete, undefined);
  assert.equal(states[1].entry, false);
  assert.equal(states[1].onComplete, "beat_002");
  assert.equal(states[2].entry, true);
  assert.equal(states[2].onComplete, "handoff_001");
  assert.equal(states[0].speed, 0.5);
  assert.equal(states[1].speed, 1);
  assert.equal(result.poseHandoffsCreated, 1);
  assert.equal(result.statesCreated, 3);
  assert.equal(result.generatedMotions.length, 0);
});

test("creates missing walk and speaking clips from the target rig's bones", async () => {
  const client = new FakeClient({
    animations: [],
    bones: [
      { id: "thigh-front", name: "front-thigh", rotation: -90 },
      { id: "thigh-back", name: "back-thigh", rotation: -90 },
      { id: "head", name: "head", rotation: 0 },
      { id: "jaw", name: "jaw", rotation: 0 }
    ]
  });
  const result = await buildSequenceWithClient(client, "character.obone", plan, { previewPath: "generated.gif" });
  assert.equal(result.status, "preview-rendered");
  assert.deepEqual(result.generatedMotions.map(item => item.type).sort(), ["talk", "walk"]);
  assert.equal(client.calls.filter(call => call.name === "create_animation").length, 3);
  assert.ok(client.calls.filter(call => call.name === "set_keys").length >= 4);
  assert.equal(result.matching.unmatched.length, 0);
});


test("plays supplied dialogue audio even when no mouth slot is configured", async () => {
  const rootTimelines = ["x", "y"].map(property => ({
    target: "bone", id: "root", property,
    keys: [{ time: 0, value: 0 }, { time: 1, value: 0 }]
  }));
  const client = new FakeClient({
    bones: [{ id: "root", name: "root", x: 0, y: 0, rotation: 0 }],
    animations: [
      { id: "walk-id", name: "walk", duration: 1, timelines: rootTimelines },
      { id: "talk-id", name: "talk", duration: 1, timelines: rootTimelines }
    ]
  });
  const result = await buildSequenceWithClient(client, "character.obone", plan, {
    previewPath: "voice-preview.gif",
    exportFormat: "mp4",
    allowFfmpegPostProcessing: true,
    dialogueAudio: { "scene-1-beat-2": "voices/sara.mp3" }
  });
  const imported = client.calls.find(call => call.name === "import_audio");
  const audioKey = client.calls.find(call => call.name === "add_audio_key");
  const exportCall = client.calls.find(call => call.name === "export_file");
  assert.ok(imported, "voice recording should be imported");
  assert.ok(audioKey, "voice should be scheduled even without a mouth slot");
  assert.equal(audioKey.args.time, 0);
  assert.match(audioKey.args.animation, /^occ_/);
  assert.equal(exportCall.args.audio, true);
  assert.equal(result.dialogueAudioTracks[0].status, "applied");
  assert.equal(result.dialogueAudioTracks[0].lipSync, false);
});

test("uses OpenBone lip_sync when a WAV and mouth slot are explicitly configured", async () => {
  const client = new FakeClient({
    bones: [{ id: "root", name: "root", x: 0, y: 0, rotation: 0 }]
  });
  const result = await buildSequenceWithClient(client, "character.obone", plan, {
    previewPath: "voice-lipsync-preview.gif",
    dialogueAudio: { "scene-1-beat-2": "voices/sara.wav" },
    mouthSlots: { sara: "Mouth" },
    mouthMappings: { sara: { rest: "mouth_rest", closed: "mouth_closed", small: "mouth_small", open: "mouth_open", wide: "mouth_wide", round: "mouth_round" } }
  });
  assert.ok(client.calls.some(call => call.name === "lip_sync"));
  assert.equal(client.calls.some(call => call.name === "add_audio_key"), false);
  assert.equal(result.dialogueLipSync[0].status, "applied");
  assert.equal(result.dialogueAudioTracks[0].lipSync, true);
});

test("rejects an unmapped dialogue before changing the project when the rig cannot speak", async () => {
  const client = new FakeClient({
    animations: [{ id: "idle", name: "idle", duration: 2 }],
    bones: [{ id: "root", name: "root" }]
  });
  await assert.rejects(() => buildSequenceWithClient(client, "character.obone", plan), /not ready for execution/i);
  assert.equal(client.calls.some(call => call.name === "create_state_machine"), false);
  assert.equal(client.calls.some(call => call.name === "create_animation"), false);
});

test("rolls back created edits when simulation fails", async () => {
  const client = new FakeClient({ failOn: "simulate_state_machine" });
  await assert.rejects(() => buildSequenceWithClient(client, "character.obone", plan), /rolled back/i);
  assert.equal(client.calls.filter(call => call.name === "undo").length, 8);
});

test("optionally exports an MP4 while preserving the rendered GIF preview", async () => {
  const client = new FakeClient();
  const result = await buildSequenceWithClient(client, "character.obone", plan, {
    previewPath: "preview.gif",
    exportFormat: "mp4",
    allowFfmpegPostProcessing: true,
    exportPath: "final.mp4"
  });
  const exportCall = client.calls.find(call => call.name === "export_file");
  assert.equal(exportCall.args.format, "mp4");
  assert.equal(exportCall.args.out.endsWith("final.mp4"), true);
  assert.equal(exportCall.args.audio, false);
  assert.equal(exportCall.args.steps.length, Math.ceil((plan.duration + 0.16) * 24));
  assert.equal(exportCall.args.steps[0].advance, 1 / 24);
  assert.equal(result.exportPath.endsWith("final.mp4"), true);
  assert.match(result.exportResult, /Saved/);
});

test("keeps a valid state machine and GIF when optional MP4 export fails", async () => {
  const client = new FakeClient({ failOn: "export_file" });
  const result = await buildSequenceWithClient(client, "character.obone", plan, {
    previewPath: "preview.gif",
    exportFormat: "mp4",
    allowFfmpegPostProcessing: true
  });
  assert.equal(result.status, "preview-rendered");
  assert.match(result.exportError, /simulated failure/);
  assert.equal(client.calls.some(call => call.name === "undo"), false);
});

test("maps generated approach motions back to their exact scenario beats", async () => {
  const approachPlan = compileScenario(parseScenario([
    "Character: sara | Sara",
    "Scene: Meeting",
    "Action: sara | approaches the gate | 1"
  ].join("\n")));
  const client = new FakeClient({
    animations: [],
    bones: [
      { id: "root", name: "root", parent: null, x: 0, y: 0, rotation: 0 },
      { id: "hip", name: "hip", parent: "root", x: 0, y: 0, rotation: 0 },
      { id: "thigh", name: "front-thigh", parent: "hip", x: 0, y: 0, rotation: 0 }
    ]
  });
  const listTools = client.listTools.bind(client);
  client.listTools = async () => {
    const result = await listTools();
    return { tools: result.tools.filter(tool => tool.name !== "paste_keys") };
  };
  const result = await buildSequenceWithClient(client, "character.obone", approachPlan, {
    previewPath: "approach-preview.gif"
  });
  assert.equal(result.matching.readyForExecution, true);
  assert.equal(result.matching.matches.length, 1);
  assert.match(result.matching.matches[0].animationName, /approach/);
  assert.equal(result.matching.matches[0].reason, "explicit mapping");
  assert.equal(result.generatedMotions[0].type, "approach");
});
