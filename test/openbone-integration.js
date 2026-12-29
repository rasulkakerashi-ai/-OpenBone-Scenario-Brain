import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { connectOpenBone, toolText } from "../src/openbone-client.js";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";
import { buildSequenceWithClient } from "../src/state-machine-builder.js";
import { renderSegmentedSequenceWithClient } from "../src/segment-renderer.js";
import { createProceduralCharacter } from "../src/character-creator.js";
import { characterSpecToOptions } from "../src/character-spec.js";
import { importLayeredCharacter } from "../src/character-image-importer.js";



function pngCrc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function makeLayerPng(width, height, rect, color) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y += 1) {
    const row = y * (1 + width * 4);
    raw[row] = 0;
    if (y < rect.y || y >= rect.y + rect.height) continue;
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      const nx = (x + 0.5 - (rect.x + rect.width / 2)) / Math.max(1, rect.width / 2);
      const ny = (y + 0.5 - (rect.y + rect.height / 2)) / Math.max(1, rect.height / 2);
      if (nx * nx + ny * ny > 1) continue;
      const offset = row + 1 + x * 4;
      raw[offset] = color[0]; raw[offset + 1] = color[1];
      raw[offset + 2] = color[2]; raw[offset + 3] = 255;
    }
  }
  const chunk = (type, data) => {
    const name = Buffer.from(type);
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const crcInput = Buffer.concat([name, data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(pngCrc32(crcInput));
    return Buffer.concat([length, crcInput, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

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
const creatorProfileWalkPath = join(directory, "native-created-hero-walk-profile.gif");
const customCharacterPath = join(directory, "native-created-elder-sage.obone");
const customCharacterPreviewPath = join(directory, "native-created-elder-sage-preview.png");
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
      output: creatorProjectPath,
      preview: creatorPreviewPath
    });
    assert.equal(created.bones, 18);
    assert.equal(created.constraints, 2, "native two-leg IK constraints must be present");
    assert.deepEqual(created.skins, ["default", "Adventure", "Formal", "Happy", "Sad", "Surprised", "Angry"]);
    assert.equal(created.skinSets.length, 8, "outfits and expressions must be composable as native skin sets");
    assert.ok(created.stats, "native OpenBone rig statistics must be collected");
    assert.deepEqual(created.animations, ["Blink", "Idle", "Walk", "Walk-Profile", "Run", "Talk", "Wave", "Jump", "Point"]);
    assert.equal(created.validation?.issues?.length ?? 0, 0, "native character project must validate without issues");
    const [characterFile, characterPreview, adventurePreview, formalPreview, happyPreview, sadPreview, surprisedPreview, angryPreview, walkPreview, profileWalkPreview] = await Promise.all([
      stat(creatorProjectPath), stat(creatorPreviewPath), stat(creatorAdventurePath),
      stat(creatorFormalPath), stat(creatorHappyPath), stat(creatorSadPath),
      stat(creatorSurprisedPath), stat(creatorAngryPath), stat(creatorWalkPath), stat(creatorProfileWalkPath)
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
    assert.ok(profileWalkPreview.size > 1000, "OpenBone must export the native side-profile Walk GIF preview");
    characterCreatorSummary = {
      status: "passed", bones: created.bones, constraints: created.constraints,
      skins: created.skins, animations: created.animations, stats: created.stats,
      projectBytes: characterFile.size, previewBytes: characterPreview.size,
      adventureBytes: adventurePreview.size, formalBytes: formalPreview.size,
      expressionPreviewBytes: { Happy: happyPreview.size, Sad: sadPreview.size, Surprised: surprisedPreview.size, Angry: angryPreview.size },
      skinSets: created.skinSets, walkGifBytes: walkPreview.size, profileWalkGifBytes: profileWalkPreview.size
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

    const importedCharacterPath = join(directory, "native-imported-layered-hero.obone");
    const importedViews = {};
    const anatomy = [
      ["torso", { x: 48, y: 48, width: 32, height: 48 }, [65, 135, 190]],
      ["head", { x: 50, y: 12, width: 28, height: 32 }, [225, 170, 125]],
      ["upper-arm-left", { x: 30, y: 51, width: 18, height: 26 }, [65, 135, 190]],
      ["forearm-left", { x: 24, y: 74, width: 13, height: 25 }, [65, 135, 190]],
      ["hand-left", { x: 20, y: 96, width: 17, height: 12 }, [225, 170, 125]],
      ["upper-arm-right", { x: 80, y: 51, width: 18, height: 26 }, [65, 135, 190]],
      ["forearm-right", { x: 91, y: 74, width: 13, height: 25 }, [65, 135, 190]],
      ["hand-right", { x: 91, y: 96, width: 17, height: 12 }, [225, 170, 125]],
      ["thigh-left", { x: 49, y: 92, width: 14, height: 18 }, [55, 95, 145]],
      ["shin-left", { x: 48, y: 107, width: 13, height: 15 }, [55, 95, 145]],
      ["foot-left", { x: 42, y: 118, width: 22, height: 8 }, [35, 65, 105]],
      ["thigh-right", { x: 65, y: 92, width: 14, height: 18 }, [55, 95, 145]],
      ["shin-right", { x: 67, y: 107, width: 13, height: 15 }, [55, 95, 145]],
      ["foot-right", { x: 65, y: 118, width: 22, height: 8 }, [35, 65, 105]]
    ];
    for (const [view, shift] of [["front", 0], ["profile", 5], ["back", -4]]) {
      const parts = [];
      for (const [name, rect, color] of anatomy) {
        const path = join(directory, `import-${view}-${name}.png`);
        await writeFile(path, makeLayerPng(128, 128, { ...rect, x: rect.x + shift }, color));
        parts.push({ name, path });
      }
      importedViews[view] = parts;
    }
    const imported = await importLayeredCharacter(creatorClient, {
      name: "Native Imported Layered Hero",
      output: importedCharacterPath,
      views: importedViews,
      deformMeshes: true
    });
    assert.equal(imported.parts.length, anatomy.length, "native importer should preserve every named anatomical image layer");
    assert.deepEqual(imported.views, ["front", "profile", "back"], "native importer should create all three view skins");
    assert.equal(imported.deformMeshes, true);
    assert.equal(imported.meshReports.length, anatomy.length, "OpenBone should trace each imported front-view anatomical part");
    assert.ok(imported.stats.vertices >= anatomy.length * 5, `native mesh tracing should produce meaningful vertices across the full character; stats=${JSON.stringify(imported.stats)} reports=${JSON.stringify(imported.meshReports.map(item => ({ part: item.part, result: item.result })))}`);
    assert.ok((imported.stats.vertexTransforms ?? imported.stats.weightedVertexTransforms ?? 0) > 0,
      "the visible Front-skin meshes must have native weighted vertex transforms");
    assert.deepEqual(imported.viewAnimations, ["View-Front", "View-Profile", "View-Back"], "native importer should create native view-switch clips");
    assert.equal(imported.walkAnimation, "Walk-Imported", "native AutoRig foot targets should drive a real imported-character walk clip");
    assert.ok(imported.walkPreview, "the imported walk should be exported as a GIF");
    assert.ok((await stat(imported.walkPreview)).size > 1000, "OpenBone must export the imported character walk GIF");
    const walkSetup = JSON.parse(toolText(await creatorClient.callTool({ name: "inspect_pose", arguments: { animation: "Walk-Imported", time: 0 } })));
    const walkMid = JSON.parse(toolText(await creatorClient.callTool({ name: "inspect_pose", arguments: { animation: "Walk-Imported", time: 0.5 } })));
    const poseByName = pose => new Map((Array.isArray(pose) ? pose : (pose.bones ?? [])).map(bone => [bone.bone ?? bone.name, bone]));
    const setupFeet = poseByName(walkSetup), midFeet = poseByName(walkMid);
    for (const foot of ["foot_target_l", "foot_target_r"]) {
      assert.ok(setupFeet.has(foot) && midFeet.has(foot), `native IK foot target ${foot} must be inspectable; setup=${JSON.stringify(walkSetup).slice(0,4000)}; mid=${JSON.stringify(walkMid).slice(0,4000)}`);
      const setupX = setupFeet.get(foot).worldX ?? setupFeet.get(foot).x;
      const midX = midFeet.get(foot).worldX ?? midFeet.get(foot).x;
      assert.notEqual(midX, setupX, `imported walk must move ${foot} horizontally`);
    }
    assert.ok(imported.autoRig.plan.parts.length >= anatomy.length - 1, "native AutoRig dry-run should identify the character anatomy");
    assert.ok((imported.autoRig.rig.bones?.length ?? 0) >= 8, "native AutoRig should build a multi-limb skeleton");
    assert.equal(imported.validation?.issues?.length ?? 0, 0, "native imported character must validate without issues");
    const importedProjectFile = await stat(importedCharacterPath);
    const importedPreviewFiles = await Promise.all(["front", "profile", "back"].map(view => stat(imported.previews[view])));
    assert.ok(importedProjectFile.size > 1000, "OpenBone must save the imported layered character project");
    for (const [index, view] of ["front", "profile", "back"].entries()) {
      assert.ok(importedPreviewFiles[index].size > 1000, `OpenBone must export the ${view} view preview`);
    }
    characterCreatorSummary.layeredImport = {
      status: "passed", parts: imported.parts.map(part => part.name),
      tracedMeshes: imported.meshReports.length, meshVertices: imported.stats.vertices,
      autoRigBones: imported.autoRig.rig.bones?.length ?? null,
      autoRigBoneRecords: imported.autoRig.rig.bones ?? null,
      meshVertexTransforms: imported.stats.vertexTransforms ?? imported.stats.weightedVertexTransforms ?? null,
      meshWeightingVerified: (imported.stats.vertexTransforms ?? imported.stats.weightedVertexTransforms ?? 0) > 0,
      walkAnimation: imported.walkAnimation, walkPreviewBytes: (await stat(imported.walkPreview)).size,
      projectBytes: importedProjectFile.size,
      previewBytes: Object.fromEntries(["front", "profile", "back"].map((view, index) => [view, importedPreviewFiles[index].size]))
    };
    if (process.env.GITHUB_WORKSPACE) {
      await Promise.all([
        copyFile(imported.preview, join(process.env.GITHUB_WORKSPACE, "openbone-layered-import-preview.png")),
        copyFile(imported.walkPreview, join(process.env.GITHUB_WORKSPACE, "openbone-imported-character-walk.gif")),
        ...Object.entries(imported.previews).map(([view, path]) =>
          copyFile(path, join(process.env.GITHUB_WORKSPACE, `openbone-imported-character-${view}.png`))
        )
      ]);
    }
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
        copyFile(creatorProfileWalkPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-walk-profile-preview.gif")),
        copyFile(customCharacterPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-custom-design-preview.png")),
        copyFile(imported.walkPreview, join(process.env.GITHUB_WORKSPACE, "openbone-imported-character-walk.gif"))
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
    "Dialogue: ci_actor | Hello from the integration test | 1",
    "Action: ci_actor | jumps over a puddle | 1",
    "Action: ci_actor | waves hello | 1",
    "Action: ci_friend | looks around | 1",
    "Action: ci_friend | runs across the stage | 1",
    "Action: ci_friend | turns toward the door | 1",
    "Action: ci_actor | points toward the door | 1",
    "Action: ci_friend | looks surprised and gasps | 1"
  ].join("\n"));
  const plan = compileScenario(scenario, { fps: 24 });

  const ffmpegCheck = spawnSync(process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg", ["-version"], { stdio: "ignore" });
  const canExportMp4 = ffmpegCheck.status === 0;
  const videoPath = join(directory, "ci-preview.mp4");
  const result = await buildSequenceWithClient(client, stagePath, plan, {
    characterProjects: { ci_actor: projectPath, ci_friend: friendPath },
    previewPath,
    ...(canExportMp4 ? { exportFormat: "mp4", exportPath: videoPath } : {})
  });
  assert.equal(result.status, "preview-rendered");
  const appliedFootLocks = (result.nativeQuality ?? []).filter(item => item.tool === "lock_feet" && item.status === "applied").length;
  if (canExportMp4) {
    assert.ok(result.exportResult, result.exportError ?? "OpenBone MP4 export should succeed when FFmpeg is available");
    const video = await stat(videoPath);
    assert.ok(video.size > 1000, "OpenBone should write a non-empty MP4 video");
  }
  assert.equal(result.beatsCreated, 9);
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
  // temporary mouth rig. The fixture tone is only a CI signal, not story audio.
  await writeFile(audioWavPath, makeWavTone());
  const audioStage = JSON.parse(toolText(await client.callTool({
    name: "new_project",
    arguments: { name: "Scenario Brain Dialogue Audio Stage", path: audioStagePath, width: 480, height: 240 }
  })));
  assert.ok(audioStage.rootBone, "OpenBone should create the stage for the dialogue audio test");
  const audioScenario = parseScenario([
    "Character: ci_actor | Test actor | integration fixture",
    "Scene: Native WAV dialogue",
    "Dialogue: ci_actor | Hello from native OpenBone lip sync | 1.5"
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
    ...(canExportMp4 ? { exportFormat: "mp4", exportPath: audioVideoPath } : {})
  });
  assert.equal(audioResult.status, "preview-rendered");
  assert.equal(audioResult.dialogueLipSync.length, 1);
  assert.equal(audioResult.dialogueLipSync[0].status, "applied");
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
      maxSegmentBeats: 3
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
  let longStorySummary = { status: "skipped", reason: "FFmpeg unavailable on this runner" };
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
    maxSegmentBeats: 20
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
