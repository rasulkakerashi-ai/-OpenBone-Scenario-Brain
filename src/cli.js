#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { parseScenario } from "./scenario-parser.js";
import { compileScenario } from "./planner.js";
import { inspectOpenBoneProject } from "./openbone-client.js";
import { matchPlanToAnimations } from "./action-matcher.js";
import { buildSequenceOnProject } from "./state-machine-builder.js";
import { interpretScenarioWithOllama } from "./ollama-interpreter.js";
import { segmentScenarioPlan } from "./segment-planner.js";
import { renderSegmentedSequenceOnProject } from "./segment-renderer.js";
import { connectOpenBone } from "./openbone-client.js";
import { createProceduralCharacter, autoRigCharacter, applyPoseTrack } from "./character-creator.js";
import { refineCharacterMeshes } from "./character-mesh.js";
import { prepareCharacterImage } from "./character-image.js";
import { suggestCharacterMappings } from "./character-mapping.js";
import { interpretCharacterDescription, characterSpecToOptions } from "./character-spec.js";
import { captureNativeVideoMotion } from "./native-video-capture.js";
import { retargetNativeAnimations } from "./native-retarget.js";

function usage() {
  console.log("Usage:");
  console.log("  node src/cli.js <scenario.txt> [--out plan.json] [--fps 24]");
  console.log("  node src/cli.js interpret <free-form-story.txt> [--model qwen2.5:3b] [--ollama-url http://127.0.0.1:11434]");
  console.log("  node src/cli.js segment <scenario.txt> [--max-seconds 20] [--max-beats 12] [--ollama] [--out segments.json]");
  console.log("  node src/cli.js render-segments <scenario.txt> --project <stage.obone> --character id=rig.obone [--max-seconds 20] [--max-beats 12] [--dialogue-audio beat_id=voice.wav] [--mouth-slot character_id=slot] [--mouth-shape character_id=shape=attachment] [--no-dialogue-reactions] [--export-path story.mp4]");
  console.log("  node src/cli.js inspect <project.obone>");
  console.log("  node src/cli.js character create --prompt \"A tall old man with a white beard and cane\" --out characters/old-man.obone [--model qwen2.5:3b]");
  console.log("  node src/cli.js character create --name \"Story Hero\" --out characters/story-hero.obone [--skin #e8aa78] [--shirt #3978a8]");
  console.log("  node src/cli.js character rig --project layered-parts.obone [--out character-rigged.obone] [--no-ik] [--details share|bones] [--dry-run]");
  console.log("  node src/cli.js character capture --project character.obone --video reference.mp4 --track walk.pose.json [--out character-capture.obone] [--start 0 --end 3] [--front-side left|right]");
  console.log("  node src/cli.js character motion --project character.obone --track walk.pose.json [--animation Walk] [--mapping bones.json] [--out character-motion.obone]");
  console.log("  node src/cli.js character retarget --project target.obone --source donor.obone [--animations idle,walk,jump] [--map bones.json] [--on-conflict rename|replace|skip] [--scale 1.0] [--out target-retargeted.obone]");
  console.log("  node src/cli.js character map --project imported-character.obone");
  console.log("  node src/cli.js character mesh --project layered.obone --mesh slot=attachment --bones slot=bone1,bone2 [--out refined.obone]");
  console.log("  node src/cli.js character prepare-image --input character.png --out parts/character-clean.png [--key-color #00ff00] [--trim] [--keep-largest]");
  console.log("  node src/cli.js prepare <scenario.txt> --project <project.obone> [--ollama] [--map mapping.json]");
  console.log("  node src/cli.js build <scenario.txt> --project <stage.obone> [--auto-characters --motion-donor donor.obone --motion-animations idle,walk] [--character-view-mode front|profile] [--character id=rig.obone] [--dialogue-audio beat_id=voice.wav] [--export mp4]");
}

export function parseOptions(argv, startIndex) {
  const options = {};
  for (let i = startIndex; i < argv.length; i += 1) {
    if (argv[i] === "--project" && argv[i + 1]) options.project = argv[++i];
    else if (argv[i] === "--source" && argv[i + 1]) options.source = argv[++i];
    else if (argv[i] === "--animations" && argv[i + 1]) {
      const names = argv[++i].split(",").map(name => name.trim()).filter(Boolean);
      if (!names.length) throw new Error("--animations requires one or more comma-separated native clip names.");
      options.animations = [...(options.animations ?? []), ...names];
    }
    else if (argv[i] === "--on-conflict" && argv[i + 1]) options.onConflict = argv[++i];
    else if (argv[i] === "--scale" && argv[i + 1]) options.scale = Number(argv[++i]);
    else if (argv[i] === "--motion-donor" && argv[i + 1]) options.motionDonor = argv[++i];
    else if (argv[i] === "--motion-behavior-machine" && argv[i + 1]) options.motionBehaviorMachine = argv[++i];
    else if (argv[i] === "--motion-animations" && argv[i + 1]) {
      const names = argv[++i].split(",").map(name => name.trim()).filter(Boolean);
      if (!names.length) throw new Error("--motion-animations requires one or more comma-separated clip names.");
      options.motionAnimations = [...(options.motionAnimations ?? []), ...names];
    }
    else if (argv[i] === "--character-view-mode" && argv[i + 1]) {
      options.characterViewMode = argv[++i];
      if (!["front", "profile"].includes(options.characterViewMode)) throw new Error("--character-view-mode must be front or profile.");
    }
    else if (argv[i] === "--map" && argv[i + 1]) options.mappingPath = argv[++i];
    else if (argv[i] === "--out" && argv[i + 1]) options.output = argv[++i];
    else if (argv[i] === "--out-dir" && argv[i + 1]) options.outputDir = argv[++i];
    else if (argv[i] === "--preview" && argv[i + 1]) options.previewPath = argv[++i];
    else if (argv[i] === "--export" && argv[i + 1]) options.exportFormat = argv[++i];
    else if (argv[i] === "--export-path" && argv[i + 1]) options.exportPath = argv[++i];
    else if (argv[i] === "--name" && argv[i + 1]) options.name = argv[++i];
    else if (argv[i] === "--fps" && argv[i + 1]) options.fps = Number(argv[++i]);
    else if (argv[i] === "--no-dialogue-reactions") options.autoDialogueReactions = false;
    else if (argv[i] === "--max-seconds" && argv[i + 1]) options.maxSegmentDuration = Number(argv[++i]);
    else if (argv[i] === "--max-beats" && argv[i + 1]) options.maxSegmentBeats = Number(argv[++i]);
    else if (argv[i] === "--model" && argv[i + 1]) options.model = argv[++i];
    else if (argv[i] === "--ollama-url" && argv[i + 1]) options.ollamaUrl = argv[++i];
    else if (argv[i] === "--dialogue-audio" && argv[i + 1]) {
      const entry = argv[++i];
      const separator = entry.indexOf("=");
      if (separator < 1 || separator === entry.length - 1) throw new Error("--dialogue-audio format is beat_id=path/to/voice.wav.");
      const beatId = entry.slice(0, separator);
      const path = entry.slice(separator + 1);
      options.dialogueAudio ??= {};
      if (Object.hasOwn(options.dialogueAudio, beatId)) throw new Error(`Dialogue audio for beat "${beatId}" was supplied more than once.`);
      options.dialogueAudio[beatId] = path;
    }
    else if (argv[i] === "--mouth-slot" && argv[i + 1]) {
      const entry = argv[++i];
      const separator = entry.indexOf("=");
      if (separator < 1 || separator === entry.length - 1) throw new Error("--mouth-slot format is character_id=slot_name.");
      const characterId = entry.slice(0, separator);
      const slot = entry.slice(separator + 1);
      options.mouthSlots ??= {};
      if (Object.hasOwn(options.mouthSlots, characterId)) throw new Error(`Mouth slot for character "${characterId}" was supplied more than once.`);
      options.mouthSlots[characterId] = slot;
    }
    else if (argv[i] === "--mouth-shape" && argv[i + 1]) {
      const entry = argv[++i];
      const first = entry.indexOf("=");
      const second = entry.indexOf("=", first + 1);
      if (first < 1 || second < 0 || second === entry.length - 1) throw new Error("--mouth-shape format is character_id=shape=attachment_name.");
      const characterId = entry.slice(0, first);
      const shape = entry.slice(first + 1, second);
      const attachment = entry.slice(second + 1);
      if (!["rest", "closed", "small", "open", "wide", "round"].includes(shape)) throw new Error("Mouth shape must be rest, closed, small, open, wide or round.");
      options.mouthMappings ??= {};
      options.mouthMappings[characterId] ??= {};
      if (Object.hasOwn(options.mouthMappings[characterId], shape)) throw new Error(`Mouth shape "${shape}" for character "${characterId}" was supplied more than once.`);
      options.mouthMappings[characterId][shape] = attachment;
    }
    else if (argv[i] === "--character" && argv[i + 1]) {
      const entry = argv[++i];
      const separator = entry.indexOf("=");
      if (separator < 1 || separator === entry.length - 1) {
        throw new Error("--character format is character_id=path/to/rig.obone.");
      }
      const id = entry.slice(0, separator);
      const path = entry.slice(separator + 1);
      options.characterProjects ??= {};
      if (options.characterProjects[id]) throw new Error(`Character rig "${id}" was supplied more than once.`);
      options.characterProjects[id] = path;
    }
    else if (argv[i] === "--auto-characters") options.autoCharacters = true;
    else if (argv[i] === "--character-dir" && argv[i + 1]) options.characterOutputDir = argv[++i];
    else if (argv[i] === "--ollama") options.ollama = true;
    else throw new Error(`Unknown or incomplete option: ${argv[i]}`);
  }
  return options;
}

async function loadScenario(input, fps = 24, options = {}) {
  const source = await readFile(input, "utf8");
  const parsed = options.ollama
    ? await interpretScenarioWithOllama(source, { model: options.model, baseUrl: options.ollamaUrl })
    : parseScenario(source);
  return compileScenario(parsed, { fps, autoDialogueReactions: options.autoDialogueReactions });
}

export async function ensureScenarioCharacterRigs(plan, options = {}) {
  const projects = { ...(options.characterProjects ?? {}) };
  if (!options.autoCharacters) {
    if (options.motionDonor) throw new Error("--motion-donor requires --auto-characters; use the project inspector to retarget an existing rig.");
    if (options.motionAnimations?.length) throw new Error("--motion-animations requires --motion-donor.");
    return projects;
  }
  if (options.motionAnimations?.length && !options.motionDonor) throw new Error("--motion-animations requires --motion-donor.");
  const outputDir = options.characterOutputDir ?? "characters";
  await mkdir(outputDir, { recursive: true });
  const createCharacter = options.createCharacter ?? createProceduralCharacter;
  const retarget = options.retarget ?? retargetNativeAnimations;
  const usedSafeIds = new Set();
  for (const [index, character] of plan.characters.entries()) {
    if (projects[character.id]) continue;
    let safeId = character.id.toLowerCase().replace(/[^a-z0-9_-]+/gu, "-").replace(/^-+|-+$/gu, "") || `character-${index + 1}`;
    if (usedSafeIds.has(safeId)) safeId = `${safeId}-${index + 1}`;
    usedSafeIds.add(safeId);
    const output = join(outputDir, `${safeId}.obone`);
    const client = options.client ?? await connectOpenBone();
    try {
      await createCharacter(client, {
        name: character.name || character.id,
        output,
        viewMode: options.characterViewMode ?? (options.motionDonor ? "profile" : "front")
      });
      if (options.motionDonor) {
        const retargetOutput = join(outputDir, `${safeId}-native-motion-${randomUUID().slice(0, 6)}.obone`);
        const result = await retarget(client, {
          project: output,
          source: options.motionDonor,
          output: retargetOutput,
          animations: options.motionAnimations,
          behaviorMachine: options.motionBehaviorMachine
        });
        projects[character.id] = result.project;
      } else {
        projects[character.id] = output;
      }
    } finally {
      if (!options.client) await client.close().catch(() => {});
    }
  }
  return projects;
}

async function loadMapping(path) {
  return path ? JSON.parse(await readFile(path, "utf8")) : {};
}

async function writePlan(target, plan) {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
}

function parseCharacterCreateOptions(argv) {
  const options = {};
  const flags = new Map([
    ["--name", "name"], ["--out", "output"], ["--preview", "preview"],
    ["--skin", "skin"], ["--hair", "hair"], ["--shirt", "shirt"],
    ["--trousers", "trousers"], ["--shoes", "shoes"],
    ["--accent", "accent"], ["--background", "background"], ["--prompt", "prompt"], ["--model", "model"], ["--ollama-url", "ollamaUrl"]
  ]);
  for (let i = 0; i < argv.length; i += 1) {
    const key = flags.get(argv[i]);
    if (!key || !argv[i + 1] || argv[i + 1].startsWith("--")) {
      throw new Error(`Unknown or incomplete character option: ${argv[i]}`);
    }
    options[key] = argv[++i];
  }
  if (!options.name && !options.prompt) throw new Error('character create requires --name "Character Name" or --prompt "description".');
  return options;
}

function parseCharacterRigOptions(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--no-ik") options.ik = false;
    else if (flag === "--dry-run") options.dryRun = true;
    else if (["--project", "--out", "--preview", "--details", "--root", "--slots"].includes(flag) && argv[i + 1] && !argv[i + 1].startsWith("--")) {
      const value = argv[++i];
      if (flag === "--project") options.project = value;
      else if (flag === "--out") options.output = value;
      else if (flag === "--preview") options.preview = value;
      else if (flag === "--details") options.details = value;
      else if (flag === "--root") options.root = value;
      else if (flag === "--slots") options.slots = value.split(",").map(item => item.trim()).filter(Boolean);
    } else {
      throw new Error(`Unknown or incomplete character rig option: ${flag}`);
    }
  }
  if (!options.project) throw new Error("character rig requires --project <layered-parts.obone>.");
  if (options.details && !["share", "bones"].includes(options.details)) throw new Error("--details must be share or bones.");
  return options;
}



async function runCharacterImage(argv) {
  const options = { ops: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i], value = argv[i + 1];
    if (["--input", "--out", "--key-color", "--tolerance", "--softness"].includes(flag) && value && !value.startsWith("--")) {
      i += 1;
      if (flag === "--input") options.input = value;
      else if (flag === "--out") options.output = value;
      else if (flag === "--key-color") options.ops.push({ op: "keyColor", color: value });
      else if (flag === "--tolerance") {
        const tolerance = Number(value);
        if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 441) throw new Error("--tolerance must be between 0 and 441.");
        const key = options.ops.find(op => op.op === "keyColor") ?? (options.ops.push({ op: "keyColor" }), options.ops.at(-1));
        key.tolerance = tolerance;
      } else {
        const softness = Number(value);
        if (!Number.isFinite(softness) || softness < 1 || softness > 441) throw new Error("--softness must be between 1 and 441.");
        const key = options.ops.find(op => op.op === "keyColor") ?? (options.ops.push({ op: "keyColor" }), options.ops.at(-1));
        key.softness = softness;
      }
    } else if (flag === "--trim") options.ops.push({ op: "trim", padding: 2 });
    else if (flag === "--keep-largest") options.ops.push({ op: "keepLargest" });
    else throw new Error("Unknown or incomplete character prepare-image option: " + flag);
  }
  if (!options.input || !options.output) throw new Error("character prepare-image requires --input <image> and --out <prepared.png>.");
  if (!options.ops.length) options.ops.push({ op: "trim", padding: 2 });
  const client = await connectOpenBone();
  try {
    const result = await prepareCharacterImage(client, options);
    console.log(JSON.stringify(result, null, 2));
    return 0;
  } finally { await client.close().catch(() => {}); }
}

async function runCharacterMesh(argv) {
  const options = { meshes: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i], value = argv[i + 1];
    if (["--mesh", "--bones", "--skin"].includes(flag) && value && !value.startsWith("--")) {
      i += 1;
      const split = value.indexOf("=");
      if (split < 1 || split === value.length - 1) throw new Error(flag + " format is slot=value.");
      const slot = value.slice(0, split), part = value.slice(split + 1);
      if (flag === "--mesh") options.meshes.push({ slot, attachment: part });
      else {
        const mesh = [...options.meshes].reverse().find(item => item.slot === slot && (flag !== "--bones" || !item.bones));
        if (!mesh) throw new Error(flag + " must follow --mesh for that slot.");
        if (flag === "--bones") mesh.bones = part.split(",").map(x => x.trim()).filter(Boolean);
        else mesh.skin = part;
      }
    } else if (["--project", "--out", "--preview"].includes(flag) && value && !value.startsWith("--")) {
      i += 1;
      if (flag === "--project") options.project = value;
      else if (flag === "--out") options.output = value;
      else options.preview = value;
    } else if (["--max-hull", "--interior", "--max-influences", "--smoothing", "--threshold"].includes(flag) && value && !value.startsWith("--")) {
      i += 1; const number = Number(value);
      if (flag === "--max-hull") options.maxHull = number;
      else if (flag === "--interior") options.interior = number;
      else if (flag === "--max-influences") options.maxInfluences = number;
      else if (flag === "--smoothing") options.smoothing = number;
      else options.threshold = number;
    } else throw new Error("Unknown or incomplete character mesh option: " + flag);
  }
  if (!options.project) throw new Error("character mesh requires --project <layered.obone>.");
  const client = await connectOpenBone();
  try {
    const result = await refineCharacterMeshes(client, options);
    console.log(JSON.stringify(result, null, 2));
    return result.validation?.issues?.length ? 1 : 0;
  } finally { await client.close().catch(() => {}); }
}

async function runCharacterCapture(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--mirror") options.mirror = true;
    else if (["--project","--video","--track","--out","--animation","--mapping","--start","--end","--at","--fps","--front-side","--root-motion","--mode","--smoothing","--tolerance"].includes(flag) && argv[i + 1] && !argv[i + 1].startsWith("--")) {
      const value = argv[++i];
      if (flag === "--project") options.project = value;
      else if (flag === "--video") options.video = value;
      else if (flag === "--track") options.track = value;
      else if (flag === "--out") options.output = value;
      else if (flag === "--animation") options.animation = value;
      else if (flag === "--mapping") options.mapping = JSON.parse(await readFile(value, "utf8"));
      else if (flag === "--start") options.start = Number(value);
      else if (flag === "--end") options.end = Number(value);
      else if (flag === "--at") options.at = Number(value);
      else if (flag === "--fps") options.fps = Number(value);
      else if (flag === "--front-side") options.frontSide = value;
      else if (flag === "--root-motion") options.rootMotion = value;
      else if (flag === "--mode") options.mode = value;
      else if (flag === "--smoothing") options.smoothing = Number(value);
      else if (flag === "--tolerance") options.tolerance = Number(value);
    } else throw new Error(`Unknown or incomplete character capture option: ${flag}`);
  }
  if (!options.project || !options.video || !options.track) {
    throw new Error("character capture requires --project <rig.obone> --video <reference.mp4> --track <motion.pose.json>.");
  }
  const client = await connectOpenBone();
  try {
    const result = await captureNativeVideoMotion(client, options);
    console.log(JSON.stringify(result, null, 2));
    return 0;
  } finally { await client.close().catch(() => {}); }
}

async function runCharacterMotion(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--mirror") options.mirror = true;
    else if (["--project", "--track", "--out", "--preview", "--animation", "--mapping", "--at", "--fps", "--smoothing", "--mode", "--root-motion", "--front-side"].includes(flag) && argv[i + 1] && !argv[i + 1].startsWith("--")) {
      const value = argv[++i];
      if (flag === "--project") options.project = value;
      else if (flag === "--track") options.track = value;
      else if (flag === "--out") options.output = value;
      else if (flag === "--preview") options.preview = value;
      else if (flag === "--animation") options.animation = value;
      else if (flag === "--mapping") options.mappingPath = value;
      else if (flag === "--at") options.at = Number(value);
      else if (flag === "--fps") options.fps = Number(value);
      else if (flag === "--smoothing") options.smoothing = Number(value);
      else if (flag === "--mode") options.mode = value;
      else if (flag === "--root-motion") options.rootMotion = value;
      else if (flag === "--front-side") options.frontSide = value;
    } else throw new Error(`Unknown or incomplete character motion option: ${flag}`);
  }
  if (!options.project) throw new Error("character motion requires --project <character.obone>.");
  if (!options.track) throw new Error("character motion requires --track <body.pose.json>.");
  if (options.mappingPath) options.mapping = JSON.parse(await readFile(options.mappingPath, "utf8"));
  const client = await connectOpenBone();
  try {
    const result = await applyPoseTrack(client, options);
    console.log(JSON.stringify(result, null, 2));
    return 0;
  } finally {
    await client.close().catch(() => {});
  }
}

async function runCharacterRetarget(argv) {
  const options = parseOptions(argv, 0);
  if (!options.project || !options.source) {
    throw new Error("character retarget requires --project <target.obone> and --source <donor.obone>.");
  }
  if (options.mappingPath) options.mapping = JSON.parse(await readFile(options.mappingPath, "utf8"));
  const client = await connectOpenBone();
  try {
    const result = await retargetNativeAnimations(client, {
      ...options,
      preview: options.previewPath
    });
    console.log(JSON.stringify(result, null, 2));
    return result.validation?.issues?.length ? 1 : 0;
  } finally {
    await client.close().catch(() => {});
  }
}

async function main(argv) {
  if (argv[0] === "character" && argv[1] === "retarget") return runCharacterRetarget(argv.slice(2));
  if (argv[0] === "character" && argv[1] === "capture") return runCharacterCapture(argv.slice(2));
  if (argv[0] === "character" && argv[1] === "motion") return runCharacterMotion(argv.slice(2));
  if (argv[0] === "character" && argv[1] === "map") {
    const projectIndex = argv.indexOf("--project");
    const project = projectIndex >= 0 ? argv[projectIndex + 1] : null;
    if (!project) throw new Error("Usage: node src/cli.js character map --project <imported-character.obone>");
    const report = await inspectOpenBoneProject(project);
    console.log(JSON.stringify({ project: report.projectPath, structure: report.structure, capabilityProfile: report.capabilityProfile, mapping: suggestCharacterMappings(report.structure) }, null, 2));
    return 0;
  }
  if (argv[0] === "character" && argv[1] === "mesh") return runCharacterMesh(argv.slice(2));
  if (argv[0] === "character" && argv[1] === "prepare-image") return runCharacterImage(argv.slice(2));
  if (argv[0] === "character" && argv[1] === "rig") {
    const options = parseCharacterRigOptions(argv.slice(2));
    const client = await connectOpenBone();
    try {
      const result = await autoRigCharacter(client, options);
      console.log(JSON.stringify(result, null, 2));
      return result.validation?.issues?.length ? 1 : 0;
    } finally {
      await client.close().catch(() => {});
    }
  }
  if (argv[0] === "character" && argv[1] === "create") {
    const options = parseCharacterCreateOptions(argv.slice(2));
    const client = await connectOpenBone();
    try {
      const design = options.prompt ? characterSpecToOptions(await interpretCharacterDescription(options.prompt, { model: options.model, baseUrl: options.ollamaUrl })) : options;
      const result = await createProceduralCharacter(client, { ...options, ...design, output: options.output });
      console.log(JSON.stringify(result, null, 2));
      return result.validation?.issues?.length ? 1 : 0;
    } finally {
      await client.close().catch(() => {});
    }
  }
  if (argv[0] === "inspect") {
    if (!argv[1]) throw new Error("Usage: node src/cli.js inspect <project.obone>");
    const report = await inspectOpenBoneProject(argv[1]);
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }

  if (argv[0] === "segment") {
    const input = argv[1];
    if (!input) throw new Error("Usage: node src/cli.js segment <scenario.txt> [--max-seconds 20] [--max-beats 12]");
    const options = parseOptions(argv, 2);
    const plan = await loadScenario(input, options.fps ?? 24, options);
    const segmented = segmentScenarioPlan(plan, { maxDuration: options.maxSegmentDuration, maxBeats: options.maxSegmentBeats });
    const target = options.output ?? join(dirname(input), `${basename(input, extname(input))}.segments.json`);
    await writePlan(target, segmented);
    console.log(`Split ${segmented.totalDuration}s into ${segmented.segmentCount} segment(s), each at most ${segmented.limits.maxDuration}s.`);
    console.log(`Segment plan: ${target}`);
    console.log("Planning only: no OpenBone project was modified or rendered.");
    return 0;
  }

  if (argv[0] === "render-segments") {
    const input = argv[1];
    if (!input) throw new Error("Usage: node src/cli.js render-segments <scenario.txt> --project <stage.obone> --character id=rig.obone");
    const options = parseOptions(argv, 2);
    if (!options.project) throw new Error("render-segments requires --project <stage.obone>.");
    if (process.env.OPENBONE_QUALITY_ACCEPTED !== "true") {
      throw new Error("Long-form MP4 joining is disabled until animation quality is explicitly accepted. Review native OpenBone GIF previews first.");
    }
    const plan = await loadScenario(input, options.fps ?? 24, options);
    const mapping = await loadMapping(options.mappingPath);
    const characterProjects = await ensureScenarioCharacterRigs(plan, options);
    const result = await renderSegmentedSequenceOnProject(options.project, plan, {
      mapping,
      characterProjects,
      maxSegmentDuration: options.maxSegmentDuration ?? 20,
      maxSegmentBeats: options.maxSegmentBeats ?? 12,
      outputDir: options.outputDir,
      finalVideoPath: options.exportPath,
      allowFfmpegPostProcessing: process.env.OPENBONE_QUALITY_ACCEPTED === "true",
      dialogueAudio: options.dialogueAudio,
      mouthSlots: options.mouthSlots,
      mouthMappings: options.mouthMappings
    });
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  if (argv[0] === "interpret") {
    const input = argv[1];
    if (!input) throw new Error("Usage: node src/cli.js interpret <free-form-story.txt> [--model qwen2.5:3b]");
    const options = parseOptions(argv, 2);
    const plan = await loadScenario(input, options.fps ?? 24, { ...options, ollama: true });
    const target = options.output ?? join(dirname(input), `${basename(input, extname(input))}.plan.json`);
    await writePlan(target, plan);
    console.log(`Interpreted and compiled ${plan.scenes.length} scene(s), ${plan.characters.length} character(s), ${plan.duration}s total.`);
    console.log(`Plan: ${target}`);
    return 0;
  }

  if (argv[0] === "prepare" || argv[0] === "build") {
    const mode = argv[0];
    const input = argv[1];
    if (!input) throw new Error(`Usage: node src/cli.js ${mode} <scenario.txt> --project <project.obone>`);
    const options = parseOptions(argv, 2);
    if (!options.project) throw new Error(`${mode} requires --project <project.obone>.`);
    if (mode === "build" && ["mp4", "webm"].includes(options.exportFormat) &&
        process.env.OPENBONE_QUALITY_ACCEPTED !== "true") {
      throw new Error("MP4/WebM export is disabled until animation quality is explicitly accepted. Review native OpenBone GIF previews first.");
    }
    const plan = await loadScenario(input, options.fps ?? 24, options);
    const mapping = await loadMapping(options.mappingPath);

    if (mode === "prepare") {
      const projectReport = await inspectOpenBoneProject(options.project);
      const matching = matchPlanToAnimations(plan, projectReport.animations, mapping);
      const prepared = {
        status: matching.readyForExecution ? "ready-for-single-rig-execution" : "needs-review",
        plan,
        project: {
          path: projectReport.projectPath,
          summary: projectReport.summary,
          validation: projectReport.validation
        },
        matching
      };
      const target = options.output ?? join(dirname(input), `${basename(input, extname(input))}.prepared.json`);
      await writePlan(target, prepared);
      console.log(`Preparation: ${prepared.status}`);
      console.log(`Matched ${matching.matches.length} of ${plan.scenes.reduce((n, scene) => n + scene.beats.length, 0)} beats.`);
      console.log(`Report: ${target}`);
      console.log("No OpenBone edits were made.");
      return matching.readyForExecution ? 0 : 1;
    }

    const characterProjects = await ensureScenarioCharacterRigs(plan, options);
    const result = await buildSequenceOnProject(options.project, plan, {
      mapping,
      name: options.name,
      previewPath: options.previewPath,
      exportFormat: options.exportFormat,
      exportPath: options.exportPath,
      allowFfmpegPostProcessing: process.env.OPENBONE_QUALITY_ACCEPTED === "true",
      characterProjects,
      dialogueAudio: options.dialogueAudio,
      mouthSlots: options.mouthSlots,
      mouthMappings: options.mouthMappings
    });
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  const input = argv[0];
  if (!input || input === "--help" || input === "-h") {
    usage();
    return input ? 0 : 2;
  }

  const options = parseOptions(argv, 1);
  const plan = await loadScenario(input, options.fps ?? 24, options);
  const target = options.output ?? join(dirname(input), `${basename(input, extname(input))}.plan.json`);
  await writePlan(target, plan);
  console.log(`Compiled ${plan.scenes.length} scene(s), ${plan.characters.length} character(s), ${plan.duration}s total.`);
  console.log(`Plan: ${target}`);
  console.log(options.ollama ? "Interpretation: local Ollama." : "Note: explicit scenario format used; no model was called.");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  }).catch(error => {
    console.error(`Scenario error: ${error.message}`);
    process.exitCode = 1;
  });
}
