import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { connectOpenBone, toolText } from "../src/openbone-client.js";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";
import { buildSequenceWithClient } from "../src/state-machine-builder.js";
import { createProceduralCharacter } from "../src/character-creator.js";
import { retargetNativeAnimations } from "../src/native-retarget.js";
import { ensureScenarioCharacterRigs } from "../src/cli.js";

async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  if (result?.isError) throw new Error("OpenBone " + name + " failed: " + toolText(result));
  return toolText(result);
}

function createSpokenDialogueWav(path) {
  const spokenLine = "Hello! I found the map. Do you see it?";
  if (process.platform === "win32") {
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
  const result = spawnSync("espeak", ["-v", "en-us", "-s", "145", "-w", path, spokenLine], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || "eSpeak should create the spoken WAV fixture");
  return { engine: "eSpeak", text: spokenLine };
}

// This fixture authors its source clips directly through OpenBone's native
// editor tools. Production Scenario Brain only copies those native keys with
// paste_keys; it never calculates or writes replacement motion curves.
async function addNativeFixtureClips(client, character) {
  await call(client, "create_animation", { name: "Walk", duration: 2 });
  await call(client, "set_keys", {
    animation: "Walk", target: "bone", id: character.boneIds["left-foot-target"], property: "y", replace: true,
    keys: [{ time: 0, value: 0 }, { time: 0.65, value: 0 }, { time: 1, value: 18 }, { time: 1.35, value: 18 }, { time: 2, value: 0 }]
  });
  await call(client, "set_keys", {
    animation: "Walk", target: "bone", id: character.boneIds["right-foot-target"], property: "y", replace: true,
    keys: [{ time: 0, value: 18 }, { time: 0.65, value: 18 }, { time: 1, value: 0 }, { time: 1.35, value: 0 }, { time: 2, value: 18 }]
  });
  await call(client, "set_keys", {
    animation: "Walk", target: "bone", id: character.boneIds["left-thigh"], property: "rotation", replace: true,
    keys: [{ time: 0, value: -8 }, { time: 1, value: 12 }, { time: 2, value: -8 }]
  });
  await call(client, "set_keys", {
    animation: "Walk", target: "bone", id: character.boneIds["right-thigh"], property: "rotation", replace: true,
    keys: [{ time: 0, value: 8 }, { time: 1, value: -12 }, { time: 2, value: 8 }]
  });
  await call(client, "set_keys", {
    animation: "Walk", target: "bone", id: character.boneIds["right-upper-arm"], property: "rotation", replace: true,
    keys: [{ time: 0, value: -90 }, { time: 0.5, value: -35 }, { time: 1, value: -145 }, { time: 1.5, value: -35 }, { time: 2, value: -90 }]
  });
  await call(client, "set_keys", {
    animation: "Walk", target: "bone", id: character.boneIds["right-forearm"], property: "rotation", replace: true,
    keys: [{ time: 0, value: 0 }, { time: 0.5, value: 42 }, { time: 1, value: 0 }, { time: 1.5, value: 42 }, { time: 2, value: 0 }]
  });

  await call(client, "create_animation", { name: "Talk", duration: 2 });
  await call(client, "set_keys", {
    animation: "Talk", target: "bone", id: character.boneIds.jaw, property: "rotation", replace: true,
    keys: [{ time: 0, value: 0 }, { time: 0.5, value: 8 }, { time: 1, value: 0 }, { time: 1.5, value: 8 }, { time: 2, value: 0 }]
  });
  await call(client, "save_project", {});
}

const directory = await mkdtemp(join(tmpdir(), "openbone-native-only-"));
const projectPath = join(directory, "native-only-hero.obone");
const donorProjectPath = join(directory, "native-motion-donor.obone");
const retargetedProjectPath = join(directory, "native-only-retargeted-hero.obone");
const retargetPreviewPath = join(directory, "native-only-retargeted-walk.gif");
const characterPreviewPath = join(directory, "native-only-hero.png");
const scenarioPreviewPath = join(directory, "native-only-walk-talk.gif");
const nativeWalkPreviewPath = join(directory, "native-only-walk-clip.gif");
const dialogueWavPath = join(directory, "native-only-dialogue.wav");
let client;

try {
  client = await connectOpenBone();
  const created = await createProceduralCharacter(client, {
    name: "Native Only Scenario Hero",
    viewMode: "profile",
    output: projectPath,
    preview: characterPreviewPath
  });
  assert.equal(created.bones, 18);
  assert.equal(created.constraints, 2);
  assert.deepEqual(created.animations, [], "the character creator must not synthesize motion clips");
  assert.equal((await stat(projectPath)).size > 1000, true);
  assert.equal((await stat(characterPreviewPath)).size > 1000, true);

  const donor = await createProceduralCharacter(client, {
    name: "Native Motion Donor",
    viewMode: "profile",
    output: donorProjectPath
  });
  assert.deepEqual(donor.animations, [], "the motion donor starts without synthesized clips");
  await addNativeFixtureClips(client, donor);
  const retargeted = await retargetNativeAnimations(client, {
    project: projectPath,
    source: donorProjectPath,
    output: retargetedProjectPath,
    preview: retargetPreviewPath,
    animations: ["Walk", "Talk"],
    onConflict: "rename"
  });
  assert.equal(retargeted.status, "retargeted");
  assert.deepEqual(retargeted.addedAnimations.map(animation => animation.name).sort(), ["Talk", "Walk"]);
  assert.equal((await stat(retargetedProjectPath)).size > 1000, true, "native retargeting must save a separate target project");
  assert.equal((await stat(retargetPreviewPath)).size > 1000, true, "OpenBone must render a preview of the retargeted native clip");
  assert.equal((await readFile(retargetPreviewPath)).subarray(0, 3).toString("ascii"), "GIF", "the native retarget preview must be an actual GIF, not a mislabeled project file");

  const autoCharacterDir = join(directory, "auto-generated-characters");
  const autoProjects = await ensureScenarioCharacterRigs({
    characters: [{ id: "generated-hero", name: "Generated Hero" }]
  }, {
    autoCharacters: true,
    characterOutputDir: autoCharacterDir,
    motionDonor: donorProjectPath,
    motionAnimations: ["Walk", "Talk"],
    characterViewMode: "profile",
    client
  });
  const autoProjectPath = autoProjects["generated-hero"];
  assert.ok(autoProjectPath, "automatic story character creation must return a retargeted native rig");
  assert.equal((await stat(autoProjectPath)).size > 1000, true, "automatic character motion transfer must save a new native project");
  const autoRetargetPreviewPath = autoProjectPath.replace(/\\.obone$/iu, "-retarget-preview.gif");
  assert.equal((await stat(autoRetargetPreviewPath)).size > 1000, true, "automatic character retargeting must render a native GIF preview");
  assert.equal((await readFile(autoRetargetPreviewPath)).subarray(0, 3).toString("ascii"), "GIF", "automatic retarget preview must be a real GIF");
  await call(client, "open_project", { path: autoProjectPath });
  const sourceBefore = JSON.parse(await call(client, "get_document", { section: "animations" }));
  const walkBefore = sourceBefore.find(animation => animation.name === "Walk");
  const talkBefore = sourceBefore.find(animation => animation.name === "Talk");
  assert.ok(walkBefore?.timelines?.length, "the auto-retargeted native Walk clip must contain editor-authored keys");
  assert.ok(talkBefore?.timelines?.length, "the auto-retargeted native Talk clip must contain editor-authored keys");

  const speech = createSpokenDialogueWav(dialogueWavPath);
  const plan = compileScenario(parseScenario([
    "Character: hero | Hero",
    "Scene: Garden",
    "Action: hero | walks in place | 2 | 0",
    "Dialogue: hero | Hello there | 2 | 1"
  ].join("\n")), { fps: 24 });
  assert.equal(plan.hasOverlaps, true);

  const result = await buildSequenceWithClient(client, autoProjectPath, plan, {
    previewPath: scenarioPreviewPath,
    dialogueAudio: { "scene-1-beat-2": dialogueWavPath },
    mouthSlots: { hero: "Mouth" },
    mouthMappings: {
      hero: {
        rest: "mouth_rest",
        closed: "mouth_closed",
        small: "mouth_small",
        open: "mouth_open",
        wide: "mouth_wide",
        round: "mouth_round"
      }
    }
  });

  assert.equal(result.status, "preview-rendered");
  assert.equal(result.concurrent, true);
  assert.equal(result.occurrenceClips.length, 2, "each story beat must get its own native clip copy");
  assert.ok(result.occurrenceClips.every(item => item.copiedKeys > 0), "native source keys must be copied with OpenBone paste_keys");
  assert.equal(result.generatedMotions.length, 0, "Scenario Brain must not synthesize motion");
  assert.equal(result.rootMotionRebase.status, "skipped", "root motion must remain native and unmodified");
  const footLock = result.nativeQuality.find(item => item.tool === "lock_feet");
  assert.ok(footLock, "OpenBone native foot locking must target the copied Walk clip");
  const footLockReport = JSON.parse(footLock.result);
  assert.ok(Object.values(footLockReport.contacts ?? {}).some(contacts => contacts.length > 0), "the native foot-lock pass must detect real stance contacts");
  assert.equal(result.dialogueLipSync[0]?.status, "applied", "OpenBone native lip_sync should process the supplied WAV");
  assert.equal(result.dialogueAudioTracks[0]?.status, "applied");
  assert.equal(result.dialogueAudioTracks[0]?.lipSync, true);
  assert.ok((await stat(scenarioPreviewPath)).size > 1000, "OpenBone must render a real GIF from the native state machine");
  const walkOccurrence = result.occurrenceClips.find(item => item.sourceAnimation === "Walk")?.occurrenceAnimation;
  assert.ok(walkOccurrence, "the native Walk source must have a per-beat copy");
  const nativeWalkPreview = await call(client, "render_gif", {
    animation: walkOccurrence, duration: 2, fps: 24, scale: 0.5, showBones: false, out: nativeWalkPreviewPath
  });
  assert.ok((await stat(nativeWalkPreviewPath)).size > 1000, "OpenBone must render the native Walk occurrence clip directly");

  // Exercise a genuinely sequential pair so the real engine must create and
  // simulate an automatic native cross-fade, not merely a parallel-layer setup.
  const sequentialPlan = compileScenario(parseScenario([
    "Character: hero | Hero",
    "Scene: Garden",
    "Action: hero | walks in place | 2 | 0",
    "Dialogue: hero | Hello there | 2 | 2"
  ].join("\n")), { fps: 24 });
  assert.equal(sequentialPlan.hasOverlaps, false);
  const sequentialPreviewPath = join(directory, "native-only-crossfade.gif");
  const sequentialResult = await buildSequenceWithClient(client, autoProjectPath, sequentialPlan, {
    name: "Native_Crossfade_Integration",
    previewPath: sequentialPreviewPath,
    transitionDuration: 0.2
  });
  assert.equal(sequentialResult.status, "preview-rendered");
  assert.equal(sequentialResult.transitionsCreated, 1, "OpenBone must receive one native transition between sequential clips");
  assert.equal(sequentialResult.transitionDuration, 0.2);
  assert.ok((await stat(sequentialPreviewPath)).size > 1000, "OpenBone must render the sequential native cross-fade state machine");
  const stateMachinesAfterCrossfade = JSON.parse(await call(client, "get_document", { section: "stateMachines" }));
  const crossfadeMachine = stateMachinesAfterCrossfade.find(machine => machine.name === "Native_Crossfade_Integration");
  assert.ok(crossfadeMachine, "the native cross-fade state machine must persist in the OpenBone document");

  const sourceAfter = JSON.parse(await call(client, "get_document", { section: "animations" }));
  const walkAfter = sourceAfter.find(animation => animation.name === "Walk");
  const talkAfter = sourceAfter.find(animation => animation.name === "Talk");
  assert.deepEqual(walkAfter.timelines, walkBefore.timelines, "the reusable native Walk source clip must remain unchanged");
  assert.deepEqual(talkAfter.timelines, talkBefore.timelines, "the reusable native Talk source clip must remain unchanged");
  const occurrenceNames = new Set(result.occurrenceClips.map(item => item.occurrenceAnimation));
  assert.ok(sourceAfter.some(animation => occurrenceNames.has(animation.name)), "OpenBone must persist the per-beat clip copies");

  if (process.env.GITHUB_WORKSPACE) {
    await copyFile(scenarioPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-generated-preview.gif"));
    await copyFile(sequentialPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-native-crossfade-preview.gif"));
    await copyFile(nativeWalkPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-native-walk-preview.gif"));
    await copyFile(characterPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-character-creator-preview.png"));
    await copyFile(retargetPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-native-retarget-preview.gif"));
    await copyFile(autoRetargetPreviewPath, join(process.env.GITHUB_WORKSPACE, "openbone-auto-character-retarget-preview.gif"));
  }

  console.log(JSON.stringify({
    integration: "passed",
    engine: "OpenBone MCP",
    openBoneVersion: "0.6.2",
    speechFixture: speech.engine,
    character: { name: created.name, bones: created.bones, constraints: created.constraints },
    nativeMotionRetarget: { source: "separate native donor rig", clips: retargeted.addedAnimations, previewBytes: (await stat(retargetPreviewPath)).size },
    automaticNativeMotionRetarget: { project: autoProjectPath, clips: sourceBefore.map(animation => animation.name).filter(name => ["Walk", "Talk"].includes(name)), previewBytes: (await stat(autoRetargetPreviewPath)).size },
    nativeSourceClips: ["Walk", "Talk"],
    occurrenceClips: result.occurrenceClips,
    generatedMotions: result.generatedMotions,
    nativeQuality: result.nativeQuality,
    dialogueLipSync: result.dialogueLipSync,
    dialogueAudioTracks: result.dialogueAudioTracks,
    poseContinuity: result.poseContinuity,
    simulationLog: result.simulationLog,
    nativeWalkPreviewBytes: (await stat(nativeWalkPreviewPath)).size,
    previewBytes: (await stat(scenarioPreviewPath)).size,
    nativeCrossfade: { transitionsCreated: sequentialResult.transitionsCreated, duration: sequentialResult.transitionDuration, previewBytes: (await stat(sequentialPreviewPath)).size },
    nativeCrossfade: { transitionsCreated: sequentialResult.transitionsCreated, duration: sequentialResult.transitionDuration, previewBytes: (await stat(sequentialPreviewPath)).size }
  }));
} finally {
  if (client) await client.close().catch(() => {});
  await rm(directory, { recursive: true, force: true });
}
