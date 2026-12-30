import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { connectOpenBone, toolText } from "../src/openbone-client.js";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";
import { buildSequenceWithClient } from "../src/state-machine-builder.js";
import { renderSegmentedSequenceWithClient } from "../src/segment-renderer.js";
import { createProceduralCharacter } from "../src/character-creator.js";
import { planSparseAdditiveOverlay } from "../src/sparse-overlay.js";
import { applySparseAdditiveOverlay } from "../src/sparse-overlay-native.js";
import { characterSpecToOptions } from "../src/character-spec.js";


async function addStageEnvironment(client, rootBone) {
  const shapes = [
    ["sky", "rect", { width: 480, height: 240, x: 0, y: 0, fill: "#e8f3fa" }],
    ["sun", "ellipse", { width: 30, height: 30, x: -195, y: 82, fill: "#f7c85e" }],
    ["cloud", "ellipse", { width: 54, height: 18, x: -55, y: 78, fill: "#ffffff" }],
    ["ground", "rect", { width: 480, height: 48, x: 0, y: -96, fill: "#9fc17c" }],
    ["garden-path", "rect", { width: 170, height: 14, x: 0, y: -77, fill: "#d7c49b" }],
    ["tree-trunk", "rect", { width: 15, height: 65, x: -168, y: -54, fill: "#87552e" }],
    ["tree-crown", "ellipse", { width: 78, height: 68, x: -168, y: 12, fill: "#5d9c55" }],
    ["gate-left", "rect", { width: 9, height: 92, x: 145, y: -34, fill: "#765233" }],
    ["gate-right", "rect", { width: 9, height: 92, x: 215, y: -34, fill: "#765233" }],
    ["gate-top", "rect", { width: 78, height: 9, x: 180, y: 12, fill: "#765233" }],
    ["gate-bar-one", "rect", { width: 4, height: 58, x: 162, y: -18, fill: "#a17b51" }],
    ["gate-bar-two", "rect", { width: 4, height: 58, x: 180, y: -18, fill: "#a17b51" }],
    ["gate-bar-three", "rect", { width: 4, height: 58, x: 198, y: -18, fill: "#a17b51" }]
  ];
  for (let index = 0; index < shapes.length; index += 1) {
    const [name, shape, geometry] = shapes[index];
    await client.callTool({ name: "add_slot", arguments: { name, bone: rootBone, index } });
    await client.callTool({ name: "add_shape", arguments: { slot: name, shape, ...geometry } });
  }
}

function createSpokenDialogueWav(path) {
  const spokenLine = "Hello! I found the map. Do you see it?";
  if (process.platform === "win32") {
    // Use the built-in Windows speech synthesizer; no network or paid API.
    const escapedPath = path.replaceAll("'", "''");
    const script = [
      "Add-Type -AssemblyName System.Speech",
      "$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer",
      "$speaker.Rate = 0",
      "$speaker.SetOutputToWaveFile('" + escapedPath + "')",
      "$speaker.Speak('" + spokenLine.replaceAll("'", "''") + "')",
      "$speaker.Dispose()"
    ].join("; ");
    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], {
      encoding: "utf8", windowsHide: true
    });
    assert.equal(result.status, 0, result.stderr || "Windows speech synthesis should create the spoken WAV fixture");
    return { engine: "Windows System.Speech", text: spokenLine };
  }
  // eSpeak is a lightweight offline TTS engine installed by the Linux CI job.
  const result = spawnSync("espeak", ["-v", "en-us", "-s", "145", "-w", path, spokenLine], {
    encoding: "utf8"
  });
  assert.equal(result.status, 0, result.stderr || "eSpeak should create the spoken WAV fixture");
  return { engine: "eSpeak", text: spokenLine };
}

function makeWavTone(duration = 0.8, sampleRate = 16000, frequency = 330) {
  const sampleCount = Math.floor(duration * sampleRate);
  const dataBytes = sampleCount * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < sampleCount; i += 1) {
    const envelope = Math.min(1, i / 320, (sampleCount - i) / 320);
    const sample = Math.round(Math.sin(2 * Math.PI * frequency * i / sampleRate) * 1800 * envelope);
    wav.writeInt16LE(sample, 44 + i * 2);
  }
  return wav;
}

const directory = await mkdtemp(join(tmpdir(), "openbone-scenario-brain-"));
const creatorProjectPath = join(directory, "native-created-hero.obone");
const creatorPreviewPath = join(directory, "native-created-hero.png");
const creatorAdventurePath = join(directory, "native-created-hero-adventure.png");
const creatorFormalPath = join(directory, "native-created-hero-formal.png");
const creatorHappyPath = join(directory, "native-created-hero-happy-expression.png");
const creatorSadPath = join(directory, "native-created-hero-sad-expression.png");
const creatorSurprisedPath = join(directory, "native-created-hero-surprised-expression.png");
const creatorAngryPath = join(directory, "native-created-hero-angry-expression.png");
const creatorWalkPath = join(directory, "native-created-hero-walk.gif");
const sparseOverlayPath = join(directory, "native-created-hero-sparse-overlay.gif");
const customCharacterPath = join(directory, "native-created-elder-sage.obone");
const customCharacterPreviewPath = join(directory, "native-created-elder-sage-preview.png");
const friendCharacterPath = join(directory, "native-created-mira.obone");
const friendCharacterPreviewPath = join(directory, "native-created-mira-preview.png");
const twoCharacterStagePath = join(directory, "two-character-demo-stage.obone");
const twoCharacterOutputDir = join(directory, "two-character-demo-rendered");
let characterCreatorSummary;
const projectPath = join(directory, "ci-character.obone");
const audioStagePath = join(directory, "ci-audio-stage.obone");
const audioPreviewPath = join(directory, "ci-audio-preview.gif");
const audioVideoPath = join(directory, "ci-audio-preview.mp4");
const audioWavPath = join(directory, "ci-dialogue.wav");
const friendPath = join(directory, "ci-friend.obone");
const stagePath = join(directory, "ci-stage.obone");
const previewPath = join(directory, "ci-preview.gif");
const overlapStagePath = join(directory, "ci-overlap-stage.obone");
const overlapPreviewPath = join(directory, "ci-overlap-preview.gif");
const segmentStagePath = join(directory, "ci-segment-stage.obone");
const segmentOutputDir = join(directory, "segmented-story");
const longStoryOutputDir = join(directory, "sixty-second-story");
let client;

try {
  // Exercise the new character creator against the actual OpenBone MCP engine
  // on a separate server instance so it cannot replace the scenario test rig.
  const creatorClient = await connectOpenBone();
  try {
    const created = await createProceduralCharacter(creatorClient, {
      name: "Scenario Brain Created Hero",
      viewMode: "profile",
      output: creatorProjectPath,
      preview: creatorPreviewPath
    });
    assert.equal(created.viewMode, "profile", "the native walk sample must be authored for a side-facing character");
    assert.equal(created.bones, 18);
    assert.equal(created.constraints, 2, "native two-leg IK constraints must be present");
    assert.deepEqual(created.skins, ["default", "Adventure", "Formal", "Happy", "Sad", "Surprised", "Angry"]);
    assert.equal(created.skinSets.length, 8, "outfits and expressions must be composable as native skin sets");
    assert.ok(created.stats, "native OpenBone rig statistics must be collected");
    assert.deepEqual(created.animations, ["Blink", "Idle", "Walk", "Run", "Talk", "Wave", "Jump", "Point"]);
    assert.ok(created.walkFootLocks !== undefined, "native OpenBone foot-contact analysis must run for the Walk animation");
    assert.ok(created.walkLoop !== undefined, "native OpenBone loop analysis must run and report the closed Walk cycle");

    assert.equal(created.validation?.issues?.length ?? 0, 0, "native character project must validate without issues");
    const [characterFile, characterPreview, adventurePreview, formalPreview, happyPreview, sadPreview, surprisedPreview, angryPreview, walkPreview] = await Promise.all([
      stat(creatorProjectPath), stat(creatorPreviewPath), stat(creatorAdventurePath),
      stat(creatorFormalPath), stat(creatorHappyPath), stat(creatorSadPath),
      stat(creatorSurprisedPath), stat(creatorAngryPath), stat(creatorWalkPath)
    ]);
    assert.ok(characterFile.size > 1000, "OpenBone must save the generated .obone character");
    assert.ok(characterPreview.size > 1000, "OpenBone must export the character PNG preview");
    assert.ok(adventurePreview.size > 1000, "OpenBone must export the Adventure outfit preview");
    assert.ok(formalPreview.size > 1000, "OpenBone must export the Formal outfit preview");
    assert.ok(happyPreview.size > 1000, "OpenBone must export the Happy expression preview");
    assert.ok(sadPreview.size > 1000, "OpenBone must export the Sad expression preview");
    assert.ok(surprisedPreview.size > 1000, "OpenBone must export the Surprised expression preview");
    assert.ok(angryPreview.size > 1000, "OpenBone must export the Angry expression preview");
    assert.ok(walkPreview.size > 1000, "OpenBone must export the animated Walk GIF preview");

    // End-to-end scenario acceptance: the compiler must schedule a sparse
    // dialogue overlay on the additive track while Walk continues on locomotion.
    const scenarioOverlayProjectPath = join(directory, "scenario-walk-talk-overlay.obone");
    const scenarioOverlayPreviewPath = join(directory, "scenario-walk-talk-overlay.gif");
    await copyFile(creatorProjectPath, scenarioOverlayProjectPath);
    const walkTalkPlan = compileScenario(parseScenario([
      "Character: hero | Hero",
      "Scene: Garden",
      "Action: hero | walks to the gate | 2 | 0",
      "Dialogue: hero | Hello there | 2 | 1"
    ].join("\n")));
    const scenarioOverlayResult = await buildSequenceWithClient(creatorClient, scenarioOverlayProjectPath, walkTalkPlan, {
      previewPath: scenarioOverlayPreviewPath
    });
    const scenarioOverlayReport = scenarioOverlayResult.sparseAdditiveOverlays.find(item => item.beatId === "scene-1-beat-2");
    assert.equal(scenarioOverlayReport?.status, "applied", "scenario compiler must apply a native sparse overlay for overlapping dialogue");
    assert.equal(scenarioOverlayReport.blend, "add");
    assert.ok(scenarioOverlayReport.tracks >= 1, "dialogue overlay must contain sparse upper-body tracks");
    assert.equal(scenarioOverlayReport.bones.includes(created.boneIds.root), false, "dialogue overlay must not animate the locomotion root");
    const scenarioMachines = JSON.parse(toolText(await creatorClient.callTool({
      name: "get_document",
      arguments: { section: "stateMachines" }
    })));
    const scenarioMachine = scenarioMachines.find(item => item.name === scenarioOverlayResult.stateMachine);
    assert.ok(scenarioMachine, "OpenBone must persist the scenario state machine");
    const additiveLayer = scenarioMachine.layers.find(layer => layer.name === "hero_dialogue_add");
    assert.ok(additiveLayer, "dialogue gesture must be attached to the dedicated native dialogue layer");
    const machineStates = [
      ...(scenarioMachine.states ?? []),
      ...scenarioMachine.layers.flatMap(layer => layer.states ?? [])
    ];
    const neutralState = machineStates.find(state => state.name === "neutral_scene_1_beat_2");
    assert.ok(neutralState, "the state machine must contain a neutral state after the dialogue gesture");
    const overlayState = additiveLayer.states.find(state =>
      state.name === "beat_hero_dialogue_add_001" &&
      state.onComplete === neutralState.id
    );
    assert.ok(overlayState, "the sparse dialogue animation must be attached to the additive dialogue layer and hand off to neutral");
    assert.ok(overlayState.animation, "the additive dialogue state must reference a persisted OpenBone animation id");
    assert.notEqual(overlayState.animation, scenarioOverlayReport.animation,
      "the state stores OpenBone's persisted animation id, not the requested animation name");
    assert.ok(scenarioOverlayResult.duration >= walkTalkPlan.duration + 0.1,
      "the rendered preview must include the short neutralization tail");
    const scenarioOverlayFile = await stat(scenarioOverlayPreviewPath);
    assert.ok(scenarioOverlayFile.size > 1000, "OpenBone must render the compiler-generated walk-plus-dialogue preview");
    if (process.env.GITHUB_WORKSPACE) {
      await copyFile(scenarioOverlayPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-scenario-walk-talk-overlay.gif"));
    }

    // Real OpenBone additive overlay: locomotion stays on the base layer.
    const machine = await creatorClient.callTool({ name: "create_state_machine", arguments: { name: "Walk plus sparse gesture", layerName: "locomotion" } });
    assert.notEqual(machine?.isError, true, "OpenBone must create the native state machine");
    const machineData = JSON.parse(toolText(machine));
    const machineId = machineData.id ?? "Walk plus sparse gesture";
    const baseState = await creatorClient.callTool({ name: "add_state", arguments: {
      stateMachine: machineId, name: "walk_base", type: "animation", animation: "Walk", loop: true, entry: true
    } });
    assert.notEqual(baseState?.isError, true, "OpenBone must attach Walk as the base state");
    const overlayPlan = planSparseAdditiveOverlay({
      motion: {
        type: "wave-and-look",
        duration: 1.4,
        timelines: [
          { boneId: created.boneIds["right-upper-arm"], property: "rotation", keys: [
            { time: 0, value: 0 }, { time: 0.35, value: -34 }, { time: 0.7, value: -48 }, { time: 1.05, value: -30 }, { time: 1.4, value: 0 }
          ] },
          { boneId: created.boneIds.head, property: "rotation", keys: [
            { time: 0, value: 0 }, { time: 0.7, value: 8 }, { time: 1.4, value: 0 }
          ] }
        ]
      },
      bones: [
        { id: created.boneIds["right-upper-arm"], name: "right-upper-arm", rotation: 0 },
        { id: created.boneIds.head, name: "head", rotation: 0 }
      ]
    });
    assert.equal(overlayPlan.status, "planned", "sparse gesture planner must produce a valid overlay");
    const appliedOverlay = await applySparseAdditiveOverlay(creatorClient, {
      stateMachine: machineId, layerName: "gesture_overlay", animationName: "wave_and_look_overlay", plan: overlayPlan
    });
    assert.equal(appliedOverlay.status, "applied", "OpenBone must accept the sparse additive gesture");
    assert.equal(appliedOverlay.tracks, 2, "gesture should touch only arm and head");
    const overlayValidation = await creatorClient.callTool({ name: "validate", arguments: { hints: true } });
    assert.notEqual(overlayValidation?.isError, true, "OpenBone must validate the additive state machine");
    const overlayExport = await creatorClient.callTool({ name: "export_file", arguments: {
      format: "gif", stateMachine: machineId, duration: 3, fps: 12, out: sparseOverlayPath, transparent: false
    } });
    assert.notEqual(overlayExport?.isError, true, "OpenBone must render the locomotion-plus-gesture state machine");
    const sparseOverlayPreview = await stat(sparseOverlayPath);
    assert.ok(sparseOverlayPreview.size > 1000, "native additive gesture GIF must be created");
    characterCreatorSummary = {
      status: "passed", bones: created.bones, constraints: created.constraints,
      skins: created.skins, animations: created.animations, stats: created.stats,
      projectBytes: characterFile.size, previewBytes: characterPreview.size,
      adventureBytes: adventurePreview.size, formalBytes: formalPreview.size,
      expressionPreviewBytes: { Happy: happyPreview.size, Sad: sadPreview.size, Surprised: surprisedPreview.size, Angry: angryPreview.size },
      skinSets: created.skinSets, walkGifBytes: walkPreview.size, sparseOverlay: { status: appliedOverlay.status, tracks: appliedOverlay.tracks, previewBytes: sparseOverlayPreview.size }
    };
    const elderSpec = {
      name: "Elder Sage",
      description: "A tall stocky elderly man with long white hair, a long white beard, traditional brown clothes and a wooden cane.",
      body: { build: "stocky", height: "tall", headSize: "large" },
      appearance: {
        hairStyle: "long", beard: "long", outfit: "traditional",
        skin: "#d99b72", hairColor: "#eeeeee", shirt: "#72543a",
        trousers: "#493c32", shoes: "#302820", accent: "#c5a15b",
        iris: "#526b72", accessory: "cane", role: "wise elder"
      }
    };
    const customCreated = await createProceduralCharacter(creatorClient, {
      ...characterSpecToOptions(elderSpec),
      output: customCharacterPath,
      preview: customCharacterPreviewPath
    });
    assert.equal(customCreated.name, "Elder Sage");
    assert.equal(customCreated.bones, 21, "the long-hair rig needs two secondary-motion bones and the cane needs its own prop bone");
    assert.equal(customCreated.designSpec.body.build, "stocky");
    assert.ok(customCreated.validation?.issues?.length === 0, "custom design must pass native OpenBone validation");
    assert.ok((await stat(customCharacterPath)).size > 1000, "custom character project must be saved");
    assert.ok((await stat(customCharacterPreviewPath)).size > 1000, "custom character must render to a PNG");
    characterCreatorSummary.customDesign = {
      name: customCreated.name, bones: customCreated.bones,
      build: customCreated.designSpec.body.build,
      hairStyle: customCreated.designSpec.appearance.hairStyle,
      beard: customCreated.designSpec.appearance.beard,
      outfit: customCreated.designSpec.appearance.outfit,
      accessory: customCreated.designSpec.appearance.accessory,
      previewBytes: (await stat(customCharacterPreviewPath)).size
    };
    const miraSpec = {
      name: "Mira the Cartographer",
      description: "A short, slim young cartographer with warm brown skin, curly dark violet hair, an orange adventure jacket, teal trousers and a small backpack.",
      body: { build: "slim", height: "short", headSize: "average" },
      appearance: {
        hairStyle: "curly", beard: "none", outfit: "adventure",
        skin: "#b97955", hairColor: "#28213d", shirt: "#d66a42",
        trousers: "#28566b", shoes: "#332a30", accent: "#f3c65e",
        iris: "#356b62", accessory: "backpack", role: "cartographer"
      }
    };
    const miraCreated = await createProceduralCharacter(creatorClient, {
      ...characterSpecToOptions(miraSpec),
      output: friendCharacterPath,
      preview: friendCharacterPreviewPath
    });
    assert.equal(miraCreated.name, "Mira the Cartographer");
    assert.equal(miraCreated.bones, created.bones, "the second character should retain the same compatible 18-bone motion rig");
    assert.equal(miraCreated.validation?.issues?.length ?? 0, 0, "Mira's distinct native rig must validate cleanly");
    assert.ok((await stat(friendCharacterPath)).size > 1000, "Mira's native .obone rig must be saved");
    assert.ok((await stat(friendCharacterPreviewPath)).size > 1000, "Mira's distinct character art must render");
    characterCreatorSummary.secondCharacter = {
      name: miraCreated.name, bones: miraCreated.bones,
      build: miraCreated.designSpec.body.build,
      hairStyle: miraCreated.designSpec.appearance.hairStyle,
      outfit: miraCreated.designSpec.appearance.outfit,
      accessory: miraCreated.designSpec.appearance.accessory,
      previewBytes: (await stat(friendCharacterPreviewPath)).size
    };
    if (process.env.GITHUB_WORKSPACE) {
      await Promise.all([
        copyFile(creatorPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-creator-preview.png")),
        copyFile(creatorAdventurePath, join(process.env.GITHUB_WORKSPACE, "openbone-character-adventure-preview.png")),
        copyFile(creatorFormalPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-formal-preview.png")),
        copyFile(creatorHappyPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-happy-expression.png")),
        copyFile(creatorSadPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-sad-expression.png")),
        copyFile(creatorSurprisedPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-surprised-expression.png")),
        copyFile(creatorAngryPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-angry-expression.png")),
        copyFile(creatorWalkPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-walk-preview.gif")),
        copyFile(sparseOverlayPath, join(process.env.GITHUB_WORKSPACE, "openbone-sparse-additive-gesture.gif")),
        copyFile(customCharacterPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-custom-design-preview.png")),
        copyFile(friendCharacterPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-mira-preview.png")),
        copyFile(creatorProjectPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-arin.obone")),
        copyFile(friendCharacterPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-mira.obone"))
      ]);
    }
  } finally {
    await creatorClient.close().catch(() => {});
  }

  client = await connectOpenBone();
  const project = JSON.parse(toolText(await client.callTool({
    name: "new_project",
    arguments: { name: "Scenario Brain CI Character", path: projectPath, width: 320, height: 240 }
  })));

  assert.ok(project.rootBone, "OpenBone should return the new project's root bone id");

  const operations = [
    ["add_bone", { name: "hip", parent: project.rootBone, length: 0, x: 0, y: 0 }],
    ["add_bone", { name: "torso", parent: "hip", length: 60, x: 0, y: 0 }],
    ["add_slot", { name: "torso", bone: "torso" }],
    ["add_shape", { slot: "torso", shape: "rect", width: 36, height: 72, fill: "#55aadd" }],
    ["add_bone", { name: "head", parent: "torso", length: 24, x: 0, y: 42 }],
    ["add_slot", { name: "head", bone: "head" }],

    ["add_shape", { slot: "head", shape: "ellipse", width: 30, height: 30, fill: "#f0c090" }],
    ["add_slot", { name: "eye-left", bone: "head" }],
    ["add_shape", { slot: "eye-left", shape: "ellipse", width: 6, height: 8, x: -7, y: 6, fill: "#ffffff" }],
    ["add_slot", { name: "eye-right", bone: "head" }],
    ["add_shape", { slot: "eye-right", shape: "ellipse", width: 6, height: 8, x: 7, y: 6, fill: "#ffffff" }],
    ["add_slot", { name: "pupil-left", bone: "head" }],
    ["add_shape", { slot: "pupil-left", shape: "ellipse", width: 3, height: 4, x: -6, y: 6, fill: "#26364a" }],
    ["add_slot", { name: "pupil-right", bone: "head" }],
    ["add_shape", { slot: "pupil-right", shape: "ellipse", width: 3, height: 4, x: 8, y: 6, fill: "#26364a" }],
    ["add_slot", { name: "Mouth", bone: "head" }],
    ["add_shape", { slot: "Mouth", name: "mouth_rest", shape: "ellipse", width: 10, height: 3, x: 0, y: -8, fill: "#222222", activate: true }],
    ["add_shape", { slot: "Mouth", name: "mouth_closed", shape: "ellipse", width: 10, height: 2, x: 0, y: -8, fill: "#222222", activate: false }],
    ["add_shape", { slot: "Mouth", name: "mouth_small", shape: "ellipse", width: 8, height: 5, x: 0, y: -8, fill: "#222222", activate: false }],
    ["add_shape", { slot: "Mouth", name: "mouth_open", shape: "ellipse", width: 10, height: 9, x: 0, y: -8, fill: "#222222", activate: false }],
    ["add_shape", { slot: "Mouth", name: "mouth_wide", shape: "ellipse", width: 14, height: 6, x: 0, y: -8, fill: "#222222", activate: false }],
    ["add_shape", { slot: "Mouth", name: "mouth_round", shape: "ellipse", width: 9, height: 9, x: 0, y: -8, fill: "#222222", activate: false }],
    ["add_bone", { name: "jaw", parent: "head", length: 8, x: 0, y: -8 }],
    ["add_bone", { name: "front-thigh", parent: "torso", length: 32, x: -10, y: -34, rotation: -90 }],
    ["add_slot", { name: "front-thigh", bone: "front-thigh" }],
    ["add_shape", { slot: "front-thigh", shape: "rect", width: 10, height: 32, fill: "#334455" }],
    ["add_bone", { name: "back-thigh", parent: "torso", length: 32, x: 10, y: -34, rotation: -90 }],
    ["add_slot", { name: "back-thigh", bone: "back-thigh" }],
    ["add_shape", { slot: "back-thigh", shape: "rect", width: 10, height: 32, fill: "#667788" }],
    ["add_bone", { name: "front-shin", parent: "front-thigh", length: 28, x: 0, y: -28 }],
    ["add_slot", { name: "front-shin", bone: "front-shin" }],
    ["add_shape", { slot: "front-shin", shape: "rect", width: 8, height: 28, fill: "#334455" }],
    ["add_bone", { name: "front-foot", parent: "front-shin", length: 14, x: 0, y: -26 }],
    ["add_slot", { name: "front-foot", bone: "front-foot" }],
    ["add_shape", { slot: "front-foot", shape: "rect", width: 18, height: 7, x: 5, y: -2, fill: "#26364a" }],
    ["add_bone", { name: "back-shin", parent: "back-thigh", length: 28, x: 0, y: -28 }],
    ["add_slot", { name: "back-shin", bone: "back-shin" }],
    ["add_shape", { slot: "back-shin", shape: "rect", width: 8, height: 28, fill: "#667788" }],
    ["add_bone", { name: "back-foot", parent: "back-shin", length: 14, x: 0, y: -26 }],
    ["add_slot", { name: "back-foot", bone: "back-foot" }],
    ["add_shape", { slot: "back-foot", shape: "rect", width: 18, height: 7, x: 5, y: -2, fill: "#43546a" }],
    ["add_bone", { name: "front-arm", parent: "torso", length: 28, x: -18, y: 24, rotation: 180 }],
    ["add_slot", { name: "front-arm", bone: "front-arm" }],
    ["add_shape", { slot: "front-arm", shape: "rect", width: 10, height: 28, fill: "#f0c090" }],
    ["add_bone", { name: "front-forearm", parent: "front-arm", length: 22, x: 0, y: -24 }],
    ["add_slot", { name: "front-forearm", bone: "front-forearm" }],
    ["add_shape", { slot: "front-forearm", shape: "rect", width: 8, height: 22, fill: "#f0c090" }],
    ["add_bone", { name: "front-hand", parent: "front-forearm", length: 10, x: 0, y: -20 }],
    ["add_slot", { name: "front-hand", bone: "front-hand" }],
    ["add_shape", { slot: "front-hand", shape: "ellipse", width: 12, height: 10, fill: "#f0c090" }],
    ["add_bone", { name: "back-arm", parent: "torso", length: 28, x: 18, y: 24, rotation: 180 }],
    ["add_slot", { name: "back-arm", bone: "back-arm" }],
    ["add_shape", { slot: "back-arm", shape: "rect", width: 10, height: 28, fill: "#d0a070" }],
    ["add_bone", { name: "back-forearm", parent: "back-arm", length: 22, x: 0, y: -24 }],
    ["add_slot", { name: "back-forearm", bone: "back-forearm" }],
    ["add_shape", { slot: "back-forearm", shape: "rect", width: 8, height: 22, fill: "#d0a070" }],
    ["add_bone", { name: "back-hand", parent: "back-forearm", length: 10, x: 0, y: -20 }],
    ["add_slot", { name: "back-hand", bone: "back-hand" }],
    ["add_shape", { slot: "back-hand", shape: "ellipse", width: 12, height: 10, fill: "#d0a070" }]
  ];

  for (const [name, args] of operations) {
    toolText(await client.callTool({ name, arguments: args }));
  }

  await copyFile(projectPath, friendPath);
  const stage = JSON.parse(toolText(await client.callTool({
    name: "new_project",
    arguments: { name: "Scenario Brain CI Stage", path: stagePath, width: 480, height: 240 }
  })));
  assert.ok(stage.rootBone, "OpenBone should create a stage root bone");
  await addStageEnvironment(client, typeof stage.rootBone === "string" ? stage.rootBone : stage.rootBone.id ?? stage.rootBone.name);

  const scenario = parseScenario([
    "Character: ci_actor | Test actor | integration fixture",
    "Character: ci_friend | Test friend | integration fixture",
    "Scene: MCP multi-character procedural motion integration",
    "Action: ci_actor | walks across the stage | 1",
    "Dialogue: ci_actor | Wow! Hello from the integration test! | 1",
    "Action: ci_actor | jumps over a puddle | 1",
    "Action: ci_actor | waves hello | 1",
    "Action: ci_friend | looks around | 1",
    "Action: ci_friend | runs across the stage | 1",
    "Action: ci_friend | turns toward the door | 1",
    "Action: ci_actor | points toward the door | 1",
    "Action: ci_friend | looks surprised and gasps | 1"
  ].join("\n"));
  const plan = compileScenario(scenario, { fps: 24 });

  const qualityAcceptedForFfmpeg = process.env.OPENBONE_QUALITY_ACCEPTED === "true";
  const ffmpegCheck = qualityAcceptedForFfmpeg
    ? spawnSync(process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg", ["-version"], { stdio: "ignore" })
    : { status: 1 };
  const canExportMp4 = qualityAcceptedForFfmpeg && ffmpegCheck.status === 0;
  const videoPath = join(directory, "ci-preview.mp4");
  const facialDialogueWavPath = join(directory, "ci-facial-dialogue.wav");
  createSpokenDialogueWav(facialDialogueWavPath);
  const dialogueBeat = plan.scenes.flatMap(scene => scene.beats).find(beat => beat.kind === "dialogue");
  const result = await buildSequenceWithClient(client, stagePath, plan, {
    characterProjects: { ci_actor: projectPath, ci_friend: friendPath },
    dialogueAudio: { [dialogueBeat.id]: facialDialogueWavPath },
    mouthSlots: { ci_actor: "Mouth" },
    mouthMappings: { ci_actor: {
      rest: "mouth_rest", closed: "mouth_closed", small: "mouth_small",
      open: "mouth_open", wide: "mouth_wide", round: "mouth_round"
    } },
    previewPath,
    ...(canExportMp4 ? { exportFormat: "mp4", exportPath: videoPath, allowFfmpegPostProcessing: true } : {})
  });
  assert.equal(result.status, "preview-rendered");
  const appliedFootLocks = (result.nativeQuality ?? []).filter(item => item.tool === "lock_feet" && item.status === "applied").length;
  assert.ok(appliedFootLocks >= 1,
    "the real OpenBone integration rig must exercise the native lock_feet cleanup on a locomotion occurrence");
  if (canExportMp4) {
    assert.ok(result.exportResult, result.exportError ?? "OpenBone MP4 export should succeed when FFmpeg is available");
    const video = await stat(videoPath);
    assert.ok(video.size > 1000, "OpenBone should write a non-empty MP4 video");
  }
  assert.equal(result.beatsCreated, 9);
  const surpriseFace = result.facialActing.find(item => item.beatId === dialogueBeat.id && item.expression === "mouth_round");
  const spokenLipSync = result.dialogueLipSync.find(item => item.beatId === dialogueBeat.id && item.status === "applied");
  assert.ok(surpriseFace?.status === "applied", "spoken surprise dialogue must apply its native facial reaction");
  assert.ok(spokenLipSync?.status === "applied", "the same spoken dialogue beat must also receive native audio lip sync");
  assert.equal(surpriseFace.animation, spokenLipSync.animation,
    "facial reaction and phoneme mouth keys must target the same occurrence animation");
  assert.ok(result.dialogueAudioTracks.some(item => item.beatId === dialogueBeat.id && item.status === "applied" && item.lipSync),
    "spoken dialogue audio must remain attached when facial reaction keys are present");
  assert.equal(result.statesCreated, result.beatsCreated + result.poseHandoffsCreated);
  assert.ok(result.poseHandoffsCreated >= 1, "real OpenBone should create a measured handoff after a non-neutral look pose");
  assert.ok(result.poseHandoffs.every(item => item.verified), "each generated handoff must be re-measured and verified in OpenBone");
  assert.equal(result.rootMotionRebase.status, "applied", JSON.stringify(result.rootMotionRebase));
  assert.equal(result.rootMotionRebase.clonedOccurrences, result.beatsCreated, JSON.stringify(result.rootMotionRebase));
  assert.ok(result.rootMotionRebase.verified.every(item => item.startError <= 0.15), "each occurrence must start at the previous measured root position");
  assert.equal(new Set(result.rootMotionRebase.verified.map(item => item.rootBoneId)).size, 2, "each character must use its own rig root-motion bone");
  assert.deepEqual(new Set(result.rootMotionRebase.verified.map(item => item.characterId)), new Set(["ci_actor", "ci_friend"]));

  assert.deepEqual(result.generatedMotions.map(item => item.type).sort(), ["jump", "look", "point", "run", "surprise", "talk", "turn", "walk", "wave"]);
  assert.deepEqual(Object.keys(result.characterRigs).sort(), ["ci_actor", "ci_friend"]);
  assert.equal(result.characterRigs.ci_actor.bones, result.characterRigs.ci_friend.bones);
  assert.notEqual(result.characterRigs.ci_actor.x, result.characterRigs.ci_friend.x);
  assert.ok(result.matching.readyForExecution);
  assert.equal(result.poseContinuity.status, "measured");
  assert.ok(result.poseContinuity.checkedTransitions >= 1, "OpenBone should measure same-character clip boundaries");
  assert.equal(result.poseContinuity.continuousAfterHandoffs + result.poseContinuity.unresolvedTransitions,
    result.poseContinuity.checkedTransitions, "every measured transition must be continuous, bridged by a verified handoff, or explicitly unresolved");
  assert.equal(result.poseContinuity.bridgedTransitions, result.poseHandoffs.filter(item => item.verified).length,
    "only measured and verified handoffs count as continuity bridges");
  const preview = await stat(previewPath);
  assert.ok(preview.size > 100, "OpenBone should write a non-empty GIF preview");
  const artifactPath = process.env.GITHUB_WORKSPACE
    ? join(process.env.GITHUB_WORKSPACE, "openbone-generated-preview.gif")
    : null;
  if (artifactPath) await copyFile(previewPath, artifactPath);
  const mp4ArtifactPath = artifactPath && result.exportResult
    ? join(process.env.GITHUB_WORKSPACE, "openbone-generated-preview.mp4")
    : null;
  if (mp4ArtifactPath) await copyFile(videoPath, mp4ArtifactPath);


  // Exercise the real OpenBone WAV analyser and animation audio track on a
  // temporary mouth rig. Offline synthesized speech exercises phonemes and phrasing.
  const spokenFixture = createSpokenDialogueWav(audioWavPath);
  const spokenWavInfo = await stat(audioWavPath);
  assert.ok(spokenWavInfo.size > 12000, "real synthesized speech must be present, not a short tone fixture");
  const audioStage = JSON.parse(toolText(await client.callTool({
    name: "new_project",
    arguments: { name: "Scenario Brain Dialogue Audio Stage", path: audioStagePath, width: 480, height: 240 }
  })));
  assert.ok(audioStage.rootBone, "OpenBone should create the stage for the dialogue audio test");
  const audioScenario = parseScenario([
    "Character: ci_actor | Test actor | integration fixture",
    "Scene: Native WAV dialogue",
    "Dialogue: ci_actor | Hello! I found the map. Do you see it? | 3.5"
  ].join("\n"));
  const audioPlan = compileScenario(audioScenario, { fps: 24 });
  const audioBeat = audioPlan.scenes.flatMap(scene => scene.beats).find(beat => beat.kind === "dialogue");
  const audioResult = await buildSequenceWithClient(client, audioStagePath, audioPlan, {
    characterProjects: { ci_actor: projectPath },
    previewPath: audioPreviewPath,
    dialogueAudio: { [audioBeat.id]: audioWavPath },
    mouthSlots: { ci_actor: "Mouth" },
    mouthMappings: {
      ci_actor: {
        rest: "mouth_rest", closed: "mouth_closed", small: "mouth_small",
        open: "mouth_open", wide: "mouth_wide", round: "mouth_round"
      }
    },
    ...(canExportMp4 ? { exportFormat: "mp4", exportPath: audioVideoPath, allowFfmpegPostProcessing: true } : {})
  });
  assert.equal(audioResult.status, "preview-rendered");
  assert.equal(audioResult.dialogueLipSync.length, 1);
  assert.equal(audioResult.dialogueLipSync[0].status, "applied");
  assert.ok(spokenFixture.engine && spokenFixture.text.includes("Do you see it?"));
  const audioTrack = audioResult.dialogueAudioTracks.find(item => item.beatId === audioBeat.id);
  assert.equal(audioTrack.status, "applied");
  assert.equal(audioTrack.lipSync, true);
  const audioPreviewInfo = await stat(audioPreviewPath);
  assert.ok(audioPreviewInfo.size > 100, "OpenBone should render the WAV lip-sync preview");
  let audioStreamVerified = false;
  if (canExportMp4) {
    assert.ok(audioResult.exportResult, audioResult.exportError ?? "OpenBone should export the dialogue audio MP4");
    const probe = spawnSync(process.platform === "win32" ? "ffprobe.exe" : "ffprobe", [
      "-v", "error", "-select_streams", "a:0",
      "-show_entries", "stream=codec_type",
      "-of", "default=noprint_wrappers=1:nokey=1", audioVideoPath
    ], { encoding: "utf8", windowsHide: true });
    assert.equal(probe.status, 0, probe.stderr || "ffprobe should inspect the dialogue MP4");
    assert.equal(probe.stdout.trim(), "audio", "the exported MP4 must contain a real audio stream");
    audioStreamVerified = true;
  }
  if (process.env.GITHUB_WORKSPACE) {
    await copyFile(audioPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-dialogue-audio-preview.gif"));
    await copyFile(audioWavPath, join(process.env.GITHUB_WORKSPACE, "openbone-dialogue-speech.wav"));
    if (audioStreamVerified) await copyFile(audioVideoPath, join(process.env.GITHUB_WORKSPACE, "openbone-dialogue-audio.mp4"));
  }

  // Two independent character tracks start together, then continue with their
  // own second beat. This proves native OpenBone layer playback, not just plan data.
  const overlapStage = JSON.parse(toolText(await client.callTool({
    name: "new_project",
    arguments: { name: "Scenario Brain Concurrent Stage", path: overlapStagePath, width: 480, height: 240 }
  })));
  assert.ok(overlapStage.rootBone, "OpenBone should create the stage for concurrent character tracks");
  await addStageEnvironment(client, typeof overlapStage.rootBone === "string" ? overlapStage.rootBone : overlapStage.rootBone.id ?? overlapStage.rootBone.name);
  const overlapScenario = parseScenario([
    "Character: ci_actor | Test actor | integration fixture",
    "Character: ci_friend | Test friend | integration fixture",
    "Scene: Concurrent character tracks",
    "Action: ci_actor | walks across the stage | 1 | 0",
    "Action: ci_friend | waves hello | 1 | 0",
    "Dialogue: ci_actor | Hello from the concurrent scene | 1 | 1",
    "Dialogue: ci_friend | Hello back from the other side | 1 | 1",
    "Action: ci_friend | nods to show agreement | 1 | 2",
    "Action: ci_actor | offers the book to ci_friend | 1 | 2",
    "Action: ci_friend | receives the book from ci_actor | 1 | 3"
  ].join("\n"));
  const overlapPlan = compileScenario(overlapScenario, { fps: 24 });
  assert.equal(overlapPlan.hasOverlaps, true, "the fixture must contain simultaneous actions");
  const overlapResult = await buildSequenceWithClient(client, overlapStagePath, overlapPlan, {
    characterProjects: { ci_actor: projectPath, ci_friend: friendPath },
    characterOrder: ["ci_actor", "ci_friend"],
    previewPath: overlapPreviewPath
  });
  assert.equal(overlapResult.status, "preview-rendered");
  assert.equal(overlapResult.concurrent, true);
  assert.equal(overlapResult.duration, 4, "concurrent tracks must preserve the shared four-second timeline including the offer/receive exchange");
  assert.equal(overlapResult.beatsCreated, 7);
  assert.equal(overlapResult.characterLayers.length, 2);
  assert.deepEqual(new Set(overlapResult.characterLayers.map(item => item.characterId)), new Set(["ci_actor", "ci_friend"]));
  assert.equal(overlapResult.characterRigs.ci_actor.gazeDirection, 1, "the left speaker should look toward the right-hand dialogue partner");
  assert.equal(overlapResult.characterRigs.ci_friend.gazeDirection, -1, "the right speaker should look toward the left-hand dialogue partner");
  assert.deepEqual(new Set(overlapResult.generatedMotions.filter(item => item.type === "talk").map(item => item.characterId)), new Set(["ci_actor", "ci_friend"]));
  assert.ok(overlapResult.generatedMotions.some(item => item.type === "nod" && item.characterId === "ci_friend"), "the listener should receive a generated nod reaction after hearing the reply");
  assert.ok(overlapResult.generatedMotions.some(item => item.type === "offer" && item.characterId === "ci_actor"), "the first character should generate an offer gesture");
  assert.ok(overlapResult.generatedMotions.some(item => item.type === "receive" && item.characterId === "ci_friend"), "the second character should generate a receiving gesture");
  assert.equal(overlapResult.poseContinuity.checkedTransitions, 5, "pose continuity must compare consecutive beats within each interleaved character track");
  assert.deepEqual(new Set(overlapResult.poseContinuity.checks.map(item => item.characterId)), new Set(["ci_actor", "ci_friend"]));
  const concurrentMachines = JSON.parse(toolText(await client.callTool({
    name: "get_document",
    arguments: { section: "stateMachines" }
  })));
  const concurrentMachine = concurrentMachines.find(item => item.name === overlapResult.stateMachine);
  assert.ok(concurrentMachine, "OpenBone should persist the concurrent state machine");
  assert.equal(concurrentMachine.layers.length, 2, "each character must have an independent state-machine layer");
  assert.deepEqual(concurrentMachine.layers.map(layer => layer.states.length).sort(), [3, 4], "each character layer should include its offer/receive action after the dialogue exchange");
  const overlapPreview = await stat(overlapPreviewPath);
  assert.ok(overlapPreview.size > 100, "OpenBone should render a combined GIF with both character layers");
  if (process.env.GITHUB_WORKSPACE) {
    await copyFile(overlapPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-overlap-preview.gif"));
  }

  let segmentedResult = null;
  let segmentedVideoBytes = 0;
  if (canExportMp4) {
    const segmentStage = JSON.parse(toolText(await client.callTool({
      name: "new_project",
      arguments: { name: "Scenario Brain Segmented Stage", path: segmentStagePath, width: 480, height: 240 }
    })));
    assert.ok(segmentStage.rootBone, "OpenBone should create the clean base stage for segment renders");
    await addStageEnvironment(client, typeof segmentStage.rootBone === "string" ? segmentStage.rootBone : segmentStage.rootBone.id ?? segmentStage.rootBone.name);
    segmentedResult = await renderSegmentedSequenceWithClient(client, segmentStagePath, plan, {
      characterProjects: { ci_actor: projectPath, ci_friend: friendPath },
      characterOrder: plan.characters.map(character => character.id),
      outputDir: segmentOutputDir,
      maxSegmentDuration: 3,
      maxSegmentBeats: 3,
      allowFfmpegPostProcessing: true
    });
    assert.equal(segmentedResult.status, "segmented-video-rendered");
    assert.equal(segmentedResult.segmentCount, 3);
    assert.ok(segmentedResult.rootContinuity.checks.length >= 2, "later segments must carry measured positions for characters seen earlier");
    assert.ok(segmentedResult.rootContinuity.checks.every(item => item.startError <= 0.15), "cross-segment root starts must be verified");
    const joinedVideo = await stat(segmentedResult.finalVideoPath);
    segmentedVideoBytes = joinedVideo.size;
    assert.ok(joinedVideo.size > 1000, "FFmpeg should join all rendered segment MP4s into a non-empty story video");
    assert.ok(segmentedResult.segmentDetails.every(item => item.gifBytes > 100 && item.mp4Bytes > 1000), "every segment must have a GIF and MP4 render");
    if (process.env.GITHUB_WORKSPACE) {
      await copyFile(segmentedResult.finalVideoPath, join(process.env.GITHUB_WORKSPACE, "openbone-segmented-story.mp4"));
      await copyFile(join(segmentOutputDir, segmentedResult.segmentDetails[0].gif), join(process.env.GITHUB_WORKSPACE, "openbone-segment-001.gif"));
    }
  }


  // A full one-minute story is rendered by OpenBone in six native 10-second
  // segments, leaving headroom for measured pose handoffs under the 20s cap.
  let longStorySummary = { status: "skipped", reason: "post-quality FFmpeg processing is disabled until explicit quality acceptance" };
  if (canExportMp4) {
  const longStoryText = await readFile(new URL("../examples/one-minute-story.txt", import.meta.url), "utf8");
  const longStoryPlan = compileScenario(parseScenario(longStoryText), { fps: 24 });
  assert.equal(longStoryPlan.duration, 60, "the story source must be exactly 60 seconds");
  const longStoryBeats = longStoryPlan.scenes.flatMap(scene => scene.beats);
  assert.equal(longStoryBeats.filter(beat => !beat.generated).length, 60, "the story source must contain 60 authored beats");
  assert.equal(longStoryBeats.filter(beat => beat.generated).length, 12, "each dialogue line should add a simultaneous listener reaction");
  assert.equal(longStoryPlan.hasOverlaps, true, "the long story must retain simultaneous listener acting");
  const longStoryResult = await renderSegmentedSequenceWithClient(client, segmentStagePath, longStoryPlan, {
    characterProjects: { ci_actor: projectPath, ci_friend: friendPath },
    characterOrder: longStoryPlan.characters.map(character => character.id),
    outputDir: longStoryOutputDir,
    maxSegmentDuration: 10,
    maxSegmentBeats: 20,
    allowFfmpegPostProcessing: true
  });
  assert.equal(longStoryResult.status, "segmented-video-rendered");
  assert.equal(longStoryResult.totalDuration, 60);
  assert.equal(longStoryResult.segmentCount, 6);
  assert.ok(longStoryResult.renderedDuration >= 60 && longStoryResult.renderedDuration < 61,
    "one-minute source story should render to approximately one minute including measured pose handoffs");
  assert.ok(longStoryResult.rootContinuity.checks.length >= 10,
    "both characters must carry measured root positions across the two segment boundaries");
  assert.ok(longStoryResult.rootContinuity.checks.every(item => item.startError <= 0.15));
  assert.ok(longStoryResult.segmentDetails.every(item => item.duration === 10 && item.gifBytes > 100 && item.mp4Bytes > 1000));
  const longStoryVideo = await stat(longStoryResult.finalVideoPath);
  assert.ok(longStoryVideo.size > 10000, "the one-minute OpenBone render must be a substantial MP4 file");
  const longStoryProbe = spawnSync(process.platform === "win32" ? "ffprobe.exe" : "ffprobe", [
    "-v", "error", "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", longStoryResult.finalVideoPath
  ], { encoding: "utf8", windowsHide: true });
  assert.equal(longStoryProbe.status, 0, longStoryProbe.stderr || "ffprobe should inspect the one-minute MP4");
  const actualVideoSeconds = Number(longStoryProbe.stdout.trim());
  assert.ok(Number.isFinite(actualVideoSeconds) && Math.abs(actualVideoSeconds - 60) < 0.25,
    `the joined MP4 must be 60 seconds; ffprobe reported ${actualVideoSeconds}`);
  longStorySummary = { status: longStoryResult.status, sourceSeconds: longStoryResult.totalDuration, renderedSeconds: longStoryResult.renderedDuration, actualVideoSeconds, segments: longStoryResult.segmentCount, bytes: longStoryVideo.size };
  if (process.env.GITHUB_WORKSPACE) {
    await copyFile(longStoryResult.finalVideoPath, join(process.env.GITHUB_WORKSPACE, "openbone-60s-story.mp4"));
    await copyFile(longStoryResult.manifestPath, join(process.env.GITHUB_WORKSPACE, "openbone-60s-story-manifest.json"));
    await copyFile(join(longStoryOutputDir, longStoryResult.segmentDetails[0].gif), join(process.env.GITHUB_WORKSPACE, "openbone-60s-story-segment-001.gif"));
  }

  }

  // Targeted distance-aware movement acceptance: this is compiled by Scenario Brain
  // and rendered by the native OpenBone MCP engine, not a hand-authored preview.
  {
    const distanceStagePath = join(directory, "distance-aware-approach-retreat-stage.obone");
    const distancePreviewPath = join(directory, "distance-aware-approach-retreat.gif");
    const distanceVideoPath = join(directory, "distance-aware-approach-retreat.mp4");
    const distanceStage = JSON.parse(toolText(await client.callTool({
      name: "new_project",
      arguments: { name: "Distance-aware Approach and Retreat", path: distanceStagePath, width: 480, height: 240 }
    })));
    assert.ok(distanceStage.rootBone, "OpenBone should create the distance-aware acceptance stage");
    await addStageEnvironment(client, typeof distanceStage.rootBone === "string" ? distanceStage.rootBone : distanceStage.rootBone.id ?? distanceStage.rootBone.name);
    const distanceScenario = parseScenario([
      "Title: Meet, Pause and Step Back",
      "Character: explorer | Arin | curious explorer",
      "Character: mira | Mira | cartographer",
      "Scene: Garden meeting",
      "Action: explorer | approaches Mira | 1 | 0",
      "Action: explorer | retreats from Mira | 1 | 1.2",
      "Action: mira | approaches Arin | 1 | 2.4"
    ].join("\n"));
    const distancePlan = compileScenario(distanceScenario, { fps: 24 });
    const distanceResult = await buildSequenceWithClient(client, distanceStagePath, distancePlan, {
      characterProjects: { explorer: creatorProjectPath, mira: friendCharacterPath },
      previewPath: distancePreviewPath,
      ...(canExportMp4 ? { exportFormat: "mp4", exportPath: distanceVideoPath, allowFfmpegPostProcessing: true } : {})
    });
    assert.equal(distanceResult.status, "preview-rendered");
    assert.equal(distanceResult.rootMotionRebase?.status, "applied",
      "distance-aware clips must be rebased using each imported character root");
    const travelMotions = distanceResult.generatedMotions.filter(item => ["approach", "retreat"].includes(item.type));
    assert.deepEqual(travelMotions.map(item => item.type), ["approach", "retreat", "approach"]);
    const travelBeatIds = new Set(distancePlan.scenes.flatMap(scene => scene.beats).map(beat => beat.id));
    const travelFootLocks = distanceResult.nativeQuality.filter(item =>
      item.tool === "lock_feet" && item.status === "applied" &&
      distanceResult.matching.matches.some(match => travelBeatIds.has(match.beatId) && match.animationName === item.animation)
    );
    assert.equal(travelFootLocks.length, 3,
      "OpenBone native foot locking must be applied to all three approach/retreat occurrence clips; " +
      JSON.stringify({
        travelBeats: distancePlan.scenes.flatMap(scene => scene.beats)
          .filter(beat => ["approach", "retreat"].includes(beat.content.toLowerCase().includes("retreat") ? "retreat" : beat.content.toLowerCase().includes("approach") ? "approach" : ""))
          .map(beat => ({ id: beat.id, characterId: beat.characterId, content: beat.content })),
        matches: distanceResult.matching.matches
          .filter(match => travelBeatIds.has(match.beatId))
          .map(match => ({ beatId: match.beatId, animationName: match.animationName, characterId: match.characterId })),
        rigs: Object.fromEntries(Object.entries(distanceResult.characterRigs).map(([id, rig]) => [id, {
          rootId: rig.rootId, boneNames: distanceResult.characterRigs[id].bones, rigBoneDetails: distanceResult.matching.characterRigs?.[id]?.bones?.map(bone => ({ id: bone.id, name: bone.name }))
        }])),
        footLockPlan: distanceResult.footLockPlan,
        footLocks: distanceResult.nativeQuality.filter(item => item.tool === "lock_feet")
      })
    );
    assert.ok(travelMotions.every(item => Number.isFinite(item.travelDistance) &&
      Math.abs(item.travelDistance) > 0 && Math.abs(item.travelDistance) <= 105),
      "native generated root translations must be finite, non-zero and bounded");
    assert.deepEqual(travelMotions.map(item => item.travelDirection), [1, -1, -1],
      "approach must move toward its addressed partner, retreat away, and the second character toward Arin");
    assert.deepEqual(travelMotions.map(item => Math.sign(item.travelDistance)), [1, -1, -1],
      "reported root displacement must be signed in the actual stage-travel direction");
    const distanceAnimations = JSON.parse(toolText(await client.callTool({
      name: "get_document",
      arguments: { section: "animations" }
    })));
    const measuredTravel = [];
    const rootTrackDiagnostics = [];
    for (let index = 0; index < travelMotions.length; index += 1) {
      const motion = travelMotions[index];
      const rig = distanceResult.characterRigs[motion.characterId];
      assert.ok(rig?.rootId, "each travel actor must expose its imported OpenBone root bone");
      const beat = distancePlan.scenes.flatMap(scene => scene.beats)[index];
      const occurrence = distanceResult.matching.matches.find(match => match.beatId === beat.id);
      assert.ok(occurrence?.animationName, "each travel beat must resolve to its occurrence-specific OpenBone clip");
      const endTime = Math.max(0, motion.duration - 1 / 24);
      const startPose = JSON.parse(toolText(await client.callTool({
        name: "inspect_pose",
        arguments: { animation: occurrence.animationName, time: 0, bones: [rig.rootId] }
      })));
      const endPose = JSON.parse(toolText(await client.callTool({
        name: "inspect_pose",
        arguments: { animation: occurrence.animationName, time: endTime, bones: [rig.rootId] }
      })));
      const findRoot = poses => poses.find(item => item.bone === rig.rootName || item.bone === rig.rootId);
      const startRoot = findRoot(startPose);
      const endRoot = findRoot(endPose);
      assert.ok(startRoot && endRoot, "OpenBone must return measured world poses for the imported character root");
      const actualDelta = Number((endRoot.worldX - startRoot.worldX).toFixed(3));
      const clip = distanceAnimations.find(animation => animation.name === occurrence.animationName);
      const rootTrack = clip?.timelines?.find(track => track.target === "bone" && track.id === rig.rootId && track.property === "x");
      const sourceClip = distanceAnimations.find(animation => animation.name === motion.animation);
      const sourceRootTrack = sourceClip?.timelines?.find(track => track.target === "bone" && track.id === rig.rootId && track.property === "x");
      assert.ok(sourceRootTrack?.keys?.length >= 2,
        "the generated native OpenBone source clip must contain x-translation keys for the exact imported root");
      assert.ok(Math.abs(sourceRootTrack.keys.at(-1).value - sourceRootTrack.keys[0].value) > 1,
        "the generated source clip must encode non-zero root displacement");
      rootTrackDiagnostics.push({
        characterId: motion.characterId, type: motion.type, clip: occurrence.animationName,
        sourceClip: motion.animation, rootId: rig.rootId, rootName: rig.rootName,
        plannedDirection: motion.travelDirection, plannedDistance: motion.travelDistance,
        sourceRootTrackKeys: sourceRootTrack?.keys ?? null,
        rootTrackKeys: rootTrack?.keys ?? null,
        startWorldX: startRoot.worldX, endWorldX: endRoot.worldX, actualDelta
      });
      measuredTravel.push({ characterId: motion.characterId, type: motion.type, planned: motion.travelDistance, actual: actualDelta });
    }
    console.log("DISTANCE_AWARE_NATIVE_POSE_CHECKS " + JSON.stringify(measuredTravel));
    console.log("DISTANCE_AWARE_ROOT_TRACK_DIAGNOSTICS " + JSON.stringify(rootTrackDiagnostics));
    for (const measurement of measuredTravel) {
      assert.equal(Math.sign(measurement.actual), Math.sign(measurement.planned),
        "the evaluated OpenBone root must move in the planned world-space direction");
      assert.ok(Math.abs(measurement.actual) > 1 && Math.abs(measurement.actual) <= 105,
        "the evaluated OpenBone root must travel a real, bounded distance");
    }
    assert.ok((await stat(distancePreviewPath)).size > 1000, "OpenBone must render the targeted approach/retreat GIF");
    if (canExportMp4) {
      assert.ok(distanceResult.exportResult, distanceResult.exportError ?? "OpenBone must export the targeted approach/retreat MP4");
      assert.ok((await stat(distanceVideoPath)).size > 10000, "targeted approach/retreat MP4 must be substantial");
    }
    if (process.env.GITHUB_WORKSPACE) {
      await copyFile(distancePreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-distance-aware-approach-retreat.gif"));
      if (canExportMp4) await copyFile(distanceVideoPath, join(process.env.GITHUB_WORKSPACE, "openbone-distance-aware-approach-retreat.mp4"));
    }
  }
  // A separate real-engine story uses two independently designed .obone rigs:
  // Arin (the default explorer) and Mira (curly hair, orange jacket, backpack).
  // This is the user-facing acceptance sample, not the simplified CI fixture.
  if (canExportMp4) {
    const demoStage = JSON.parse(toolText(await client.callTool({
      name: "new_project",
      arguments: { name: "Two Character Story Demo Stage", path: twoCharacterStagePath, width: 480, height: 240 }
    })));
    assert.ok(demoStage.rootBone, "OpenBone should create the two-character demo stage");
    await addStageEnvironment(client, typeof demoStage.rootBone === "string" ? demoStage.rootBone : demoStage.rootBone.id ?? demoStage.rootBone.name);
    const demoText = await readFile(new URL("../examples/two-character-demo.txt", import.meta.url), "utf8");
    const demoPlan = compileScenario(parseScenario(demoText), { fps: 24 });
    assert.equal(demoPlan.characters.length, 2, "the acceptance story must declare two characters");
    assert.equal(demoPlan.duration, 15, "the acceptance story must be fifteen seconds long");
    const demoResult = await renderSegmentedSequenceWithClient(client, twoCharacterStagePath, demoPlan, {
      characterProjects: { explorer: creatorProjectPath, mira: friendCharacterPath },
      characterOrder: demoPlan.characters.map(character => character.id),
      outputDir: twoCharacterOutputDir,
      maxSegmentDuration: 10,
      maxSegmentBeats: 12
    });
    assert.equal(demoResult.status, "segmented-video-rendered");
    assert.ok(demoResult.facialActing.some(item => item.expression === "mouth_round" && item.status === "applied"),
      "the surprised listener should receive a native mouth-expression timeline");
    assert.ok(demoResult.facialActing.some(item => item.expression === "mouth_wide" && item.status === "applied"),
      "the agreeing listener should receive a native mouth-expression timeline");
    assert.ok(demoResult.segmentCount >= 2, "the acceptance video should exercise segment rendering");
    assert.ok(demoResult.rootContinuity.checks.every(item => item.startError <= 0.15), "both native character rigs must preserve root positions between segments");
    const demoVideo = await stat(demoResult.finalVideoPath);
    assert.ok(demoVideo.size > 10000, "the two-character acceptance MP4 must be a substantial rendered video");
    const demoProbe = spawnSync(process.platform === "win32" ? "ffprobe.exe" : "ffprobe", [
      "-v", "error", "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1", demoResult.finalVideoPath
    ], { encoding: "utf8", windowsHide: true });
    assert.equal(demoProbe.status, 0, demoProbe.stderr || "ffprobe should inspect the two-character demo video");
    const demoSeconds = Number(demoProbe.stdout.trim());
    assert.ok(Number.isFinite(demoSeconds) && Math.abs(demoSeconds - 15) < 0.25,
      `the two-character demo should be 15 seconds; ffprobe reported ${demoSeconds}`);
    if (process.env.GITHUB_WORKSPACE) {
      await copyFile(demoResult.finalVideoPath, join(process.env.GITHUB_WORKSPACE, "openbone-two-character-story.mp4"));
      await copyFile(join(twoCharacterOutputDir, demoResult.segmentDetails[0].gif), join(process.env.GITHUB_WORKSPACE, "openbone-two-character-story-segment-001.gif"));
    }
  }

  console.log(JSON.stringify({
    poseDiagnostics: result.poseContinuity.checks.map(item => ({ from: item.fromAnimation, to: item.toAnimation, maxPositionDelta: item.maxPositionDelta, maxRotationDelta: item.maxRotationDelta, handoff: item.handoff ? { bones: item.handoff.bones.length, duration: item.handoff.duration } : null })),
    integration: "passed",
    characterCreator: characterCreatorSummary,
    openBoneTools: "MCP stdio",
    generatedMotions: result.generatedMotions.map(item => item.type),
    nativeFootLocks: result.nativeQuality.map(item => ({ animation: item.animation, status: item.status })),
    statesCreated: result.statesCreated,
    beatsCreated: result.beatsCreated,
    poseHandoffsCreated: result.poseHandoffsCreated,
    poseHandoffsVerified: result.poseHandoffs.filter(item => item.verified).length,
    rootMotionRebase: { status: result.rootMotionRebase.status, clonedOccurrences: result.rootMotionRebase.clonedOccurrences, verified: result.rootMotionRebase.verified?.length ?? 0, distinctRigRoots: new Set(result.rootMotionRebase.verified.map(item => item.rootBoneId)).size },
    poseContinuity: { checked: result.poseContinuity.checkedTransitions, rawContinuous: result.poseContinuity.continuousTransitions, bridged: result.poseContinuity.bridgedTransitions, unresolved: result.poseContinuity.unresolvedTransitions, continuousAfterHandoffs: result.poseContinuity.continuousAfterHandoffs },
    previewBytes: preview.size,
    nativeDialogueAudio: { status: audioTrack.status, lipSync: audioTrack.lipSync, audioStreamVerified },
    concurrentRender: {
      status: overlapResult.concurrent ? "passed" : "failed",
      characterLayers: overlapResult.characterLayers.length,
      duration: overlapResult.duration,
      previewBytes: overlapPreview.size
    },
    mp4Exported: Boolean(result.exportResult),
    mp4Error: result.exportError ?? null,
    segmentedRender: segmentedResult ? { status: segmentedResult.status, segments: segmentedResult.segmentCount, crossSegmentRootChecks: segmentedResult.rootContinuity.checks.length, joinedVideoBytes: segmentedVideoBytes } : { status: "skipped", reason: "FFmpeg unavailable on this runner" },
    artifactPath,
    mp4ArtifactPath,
    oneMinuteStory: longStorySummary
  }));
} finally {
  if (client) await client.close().catch(() => {});
  await rm(directory, { recursive: true, force: true });
}
