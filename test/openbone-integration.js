import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { connectOpenBone, toolText } from "../src/openbone-client.js";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";
import { buildSequenceWithClient } from "../src/state-machine-builder.js";
import { renderSegmentedSequenceWithClient } from "../src/segment-renderer.js";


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

    ["add_shape", { slot: "head", shape: "ellipse", width: 26, height: 26, fill: "#f0c090" }],
    ["add_slot", { name: "Mouth", bone: "head" }],
    ["add_shape", { slot: "Mouth", name: "mouth_rest", shape: "ellipse", width: 6, height: 2, x: 0, y: -10, fill: "#222222", activate: true }],
    ["add_shape", { slot: "Mouth", name: "mouth_closed", shape: "ellipse", width: 7, height: 1, x: 0, y: -10, fill: "#222222", activate: false }],
    ["add_shape", { slot: "Mouth", name: "mouth_small", shape: "ellipse", width: 5, height: 3, x: 0, y: -10, fill: "#222222", activate: false }],
    ["add_shape", { slot: "Mouth", name: "mouth_open", shape: "ellipse", width: 7, height: 6, x: 0, y: -10, fill: "#222222", activate: false }],
    ["add_shape", { slot: "Mouth", name: "mouth_wide", shape: "ellipse", width: 9, height: 4, x: 0, y: -10, fill: "#222222", activate: false }],
    ["add_shape", { slot: "Mouth", name: "mouth_round", shape: "ellipse", width: 6, height: 6, x: 0, y: -10, fill: "#222222", activate: false }],
    ["add_bone", { name: "jaw", parent: "head", length: 8, x: 0, y: -8 }],
    ["add_bone", { name: "front-thigh", parent: "torso", length: 32, x: -10, y: -34, rotation: -90 }],
    ["add_slot", { name: "front-thigh", bone: "front-thigh" }],
    ["add_shape", { slot: "front-thigh", shape: "rect", width: 10, height: 32, fill: "#334455" }],
    ["add_bone", { name: "back-thigh", parent: "torso", length: 32, x: 10, y: -34, rotation: -90 }],
    ["add_slot", { name: "back-thigh", bone: "back-thigh" }],
    ["add_shape", { slot: "back-thigh", shape: "rect", width: 10, height: 32, fill: "#667788" }],
    ["add_bone", { name: "front-shin", parent: "front-thigh", length: 28, x: 0, y: -28 }],
    ["add_bone", { name: "back-shin", parent: "back-thigh", length: 28, x: 0, y: -28 }],
    ["add_bone", { name: "front-arm", parent: "torso", length: 28, x: -18, y: 24, rotation: 180 }],
    ["add_slot", { name: "front-arm", bone: "front-arm" }],
    ["add_shape", { slot: "front-arm", shape: "rect", width: 10, height: 28, fill: "#f0c090" }],
    ["add_bone", { name: "front-forearm", parent: "front-arm", length: 22, x: 0, y: -24 }],
    ["add_bone", { name: "back-arm", parent: "torso", length: 28, x: 18, y: 24, rotation: 180 }],
    ["add_slot", { name: "back-arm", bone: "back-arm" }],
    ["add_shape", { slot: "back-arm", shape: "rect", width: 10, height: 28, fill: "#d0a070" }],
    ["add_bone", { name: "back-forearm", parent: "back-arm", length: 22, x: 0, y: -24 }]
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
  const longScenes = [
    { title: "The Meeting", dialogue: ["I saw a light near the old gate.", "Then let's take a closer look."] },
    { title: "The Hidden Trail", dialogue: ["Look, these footprints are fresh.", "They lead toward the garden."] },
    { title: "The Strange Discovery", dialogue: ["There is something under the tree.", "I think it is an old map."] },
    { title: "The Lost Book", dialogue: ["This book might explain the symbols.", "Let me hold it while you read."] },
    { title: "The Final Clue", dialogue: ["The last mark points back home.", "We solved the mystery together."] },
    { title: "Home Again", dialogue: ["What an adventure that was.", "And tomorrow we explore again."] }
  ];
  const longStoryLines = [
    "Title: The Lost Map — One Minute OpenBone Story",
    "Character: ci_actor | Explorer | curious and brave",
    "Character: ci_friend | Companion | thoughtful and careful",
    ...longScenes.flatMap(scene => [
      "Scene: " + scene.title,
      "Action: ci_actor | walks across the stage | 1",
      "Action: ci_friend | looks around | 1",
      "Dialogue: ci_actor | " + scene.dialogue[0] + " | 1",
      "Dialogue: ci_friend | " + scene.dialogue[1] + " | 1",
      "Action: ci_actor | points toward the old gate | 1",
      "Action: ci_friend | looks surprised and gasps | 1",
      "Action: ci_actor | offers the book to ci_friend | 1",
      "Action: ci_friend | receives the book from ci_actor | 1",
      "Action: ci_actor | nods to show agreement | 1",
      "Action: ci_friend | waves goodbye | 1"
    ])
  ];
  const longStoryPlan = compileScenario(parseScenario(longStoryLines.join("\n")), {
    fps: 24, autoDialogueReactions: false
  });
  assert.equal(longStoryPlan.duration, 60, "the story source must be exactly 60 seconds");
  assert.equal(longStoryPlan.scenes.reduce((sum, scene) => sum + scene.beats.length, 0), 60);
  const longStoryResult = await renderSegmentedSequenceWithClient(client, segmentStagePath, longStoryPlan, {
    characterProjects: { ci_actor: projectPath, ci_friend: friendPath },
    characterOrder: longStoryPlan.characters.map(character => character.id),
    outputDir: longStoryOutputDir,
    maxSegmentDuration: 10,
    maxSegmentBeats: 10
  });
  assert.equal(longStoryResult.status, "segmented-video-rendered");
  assert.equal(longStoryResult.totalDuration, 60);
  assert.equal(longStoryResult.segmentCount, 6);
  assert.ok(longStoryResult.renderedDuration >= 60 && longStoryResult.renderedDuration < 72,
    "one-minute source story should render to approximately one minute including measured pose handoffs");
  assert.ok(longStoryResult.rootContinuity.checks.length >= 10,
    "both characters must carry measured root positions across the two segment boundaries");
  assert.ok(longStoryResult.rootContinuity.checks.every(item => item.startError <= 0.15));
  assert.ok(longStoryResult.segmentDetails.every(item => item.duration === 10 && item.gifBytes > 100 && item.mp4Bytes > 1000));
  const longStoryVideo = await stat(longStoryResult.finalVideoPath);
  assert.ok(longStoryVideo.size > 10000, "the one-minute OpenBone render must be a substantial MP4 file");
  longStorySummary = { status: longStoryResult.status, sourceSeconds: longStoryResult.totalDuration, renderedSeconds: longStoryResult.renderedDuration, segments: longStoryResult.segmentCount, bytes: longStoryVideo.size };
  if (process.env.GITHUB_WORKSPACE) {
    await copyFile(longStoryResult.finalVideoPath, join(process.env.GITHUB_WORKSPACE, "openbone-60s-story.mp4"));
    await copyFile(longStoryResult.manifestPath, join(process.env.GITHUB_WORKSPACE, "openbone-60s-story-manifest.json"));
    await copyFile(join(longStoryOutputDir, longStoryResult.segmentDetails[0].gif), join(process.env.GITHUB_WORKSPACE, "openbone-60s-story-segment-001.gif"));
  }

  }

  console.log(JSON.stringify({
    poseDiagnostics: result.poseContinuity.checks.map(item => ({ from: item.fromAnimation, to: item.toAnimation, maxPositionDelta: item.maxPositionDelta, maxRotationDelta: item.maxRotationDelta, handoff: item.handoff ? { bones: item.handoff.bones.length, duration: item.handoff.duration } : null })),
    integration: "passed",
    openBoneTools: "MCP stdio",
    generatedMotions: result.generatedMotions.map(item => item.type),
    statesCreated: result.statesCreated,
    beatsCreated: result.beatsCreated,
    poseHandoffsCreated: result.poseHandoffsCreated,
    poseHandoffsVerified: result.poseHandoffs.filter(item => item.verified).length,
    rootMotionRebase: { status: result.rootMotionRebase.status, clonedOccurrences: result.rootMotionRebase.clonedOccurrences, verified: result.rootMotionRebase.verified?.length ?? 0, distinctRigRoots: new Set(result.rootMotionRebase.verified.map(item => item.rootBoneId)).size },
    poseContinuity: { checked: result.poseContinuity.checkedTransitions, continuous: result.poseContinuity.continuousTransitions, discontinuous: result.poseContinuity.discontinuousTransitions },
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
