import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { connectOpenBone, toolText } from "./openbone-client.js";
import { matchPlanToAnimations } from "./action-matcher.js";
import { buildProceduralMotion } from "./procedural-motion.js";
import { importCharacterRigs, matchPlanByCharacter } from "./character-rigs.js";
import { measureAdjacentPoseContinuity } from "./pose-continuity.js";

function parseJson(value, label) {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`OpenBone returned invalid JSON for ${label}.`);
  }
}

function ensureNoValidationIssues(value) {
  if (value === "No issues found.") return;
  const parsed = parseJson(value, "validation");
  if (Array.isArray(parsed) && parsed.length === 0) return;
  if (Array.isArray(parsed) && parsed.length > 0) {
    throw new Error(`OpenBone validation found ${parsed.length} issue(s); no animation changes were made.`);
  }
  throw new Error(`OpenBone validation did not return a clean result: ${value}`);
}

function safeName(value) {
  const ascii = String(value).normalize("NFKD").replace(/[^a-zA-Z0-9]+/gu, "_").replace(/^_+|_+$/gu, "").toLowerCase();
  return (ascii || "scenario").slice(0, 40);
}

async function call(client, name, args = {}) {
  return toolText(await client.callTool({ name, arguments: args }));
}

export async function buildSequenceWithClient(client, projectPath, plan, options = {}) {
  const tools = await client.listTools();
  const available = new Set(tools.tools.map(tool => tool.name));
  const required = [
    "open_project", "get_document", "validate", "create_state_machine",
    "create_animation", "set_keys", "add_state", "simulate_state_machine", "render_gif", "inspect_pose", "undo",
    ...(options.exportFormat ? ["export_file"] : []),
    ...(options.characterProjects ? ["import_data", "update_bone"] : [])
  ];
  for (const name of required) {
    if (!available.has(name)) throw new Error(`OpenBone MCP is missing required tool: ${name}`);
  }

  const absolutePath = resolve(projectPath);
  await call(client, "open_project", { path: absolutePath });
  const [animationsText, stateMachinesText, skeletonText, baselineValidation] = await Promise.all([
    call(client, "get_document", { section: "animations" }),
    call(client, "get_document", { section: "stateMachines" }),
    call(client, "get_document", { section: "skeleton" }),
    call(client, "validate", { hints: false })
  ]);
  ensureNoValidationIssues(baselineValidation);

  let animations = parseJson(animationsText, "animations");
  const existingMachines = parseJson(stateMachinesText, "state machines");
  const skeleton = parseJson(skeletonText, "skeleton");
  const bones = Array.isArray(skeleton) ? skeleton : skeleton.bones;
  const baseName = options.name ?? `${safeName(plan.title)}_sequence`;
  let machineName = baseName;
  let suffix = 2;
  while (existingMachines.some(machine => machine.name === machineName)) {
    machineName = `${baseName}_${suffix++}`;
  }
  const layerName = "Scenario";
  const outputToken = randomUUID();
  const allowedVideoFormats = new Set(["mp4", "webm", "avi", "mov"]);
  if (options.exportFormat && !allowedVideoFormats.has(options.exportFormat)) {
    throw new Error("Video export format must be one of: mp4, webm, avi or mov.");
  }
  let mutationCount = 0;
  const generatedMotions = [];
  const generationFailures = [];
  const generatedByType = new Map();
  let characterRigs = null;

  try {
    if (options.characterProjects) {
      const stageRoot = bones.find(bone => bone.parent === null);
      if (!stageRoot) throw new Error("The stage project needs a root bone before character rigs can be imported.");
      const absoluteCharacterProjects = Object.fromEntries(
        Object.entries(options.characterProjects).map(([id, path]) => [id, resolve(path)])
      );
      characterRigs = await importCharacterRigs(
        client, plan, absoluteCharacterProjects, stageRoot.id, call, () => { mutationCount += 1; }
      );
      animations = parseJson(await call(client, "get_document", { section: "animations" }), "imported character animations");
    }
    const rematch = () => characterRigs
      ? matchPlanByCharacter(plan, animations, characterRigs, options.mapping ?? {})
      : matchPlanToAnimations(plan, animations, options.mapping ?? {});
    let matching = rematch();
    if (matching.unmatched.length) {
      const flatBeats = plan.scenes.flatMap(scene => scene.beats);
      for (const unmatched of matching.unmatched) {
        const beat = flatBeats.find(item => item.id === unmatched.beatId);
        if (!beat) continue;
        const explicit = options.mapping?.[beat.id] ?? options.mapping?.[beat.content] ?? options.mapping?.[beat.kind];
        if (typeof explicit === "string") continue;

        let motion;
        try {
          const motionBones = characterRigs?.[beat.characterId]?.bones ?? bones;
          motion = buildProceduralMotion(beat, motionBones, plan.title);
        } catch (error) {
          generationFailures.push(`${beat.id}: ${error.message}`);
          motion = null;
        }
        const motionKey = `${beat.characterId}:${motion?.type ?? "unknown"}`;
        if (!motion || generatedByType.has(motionKey)) continue;

        const existingNames = new Set(animations.map(animation => animation.name));
        const baseMotionName = characterRigs
          ? `${safeName(beat.characterId)}_${motion.name}`
          : motion.name;
        let motionName = baseMotionName;
        let motionSuffix = 2;
        while (existingNames.has(motionName)) motionName = `${baseMotionName}_${motionSuffix++}`;
        motion.name = motionName;

        const createdMotion = parseJson(await call(client, "create_animation", { name: motion.name, duration: motion.duration }), "create_animation");
        mutationCount += 1;
        if (characterRigs?.[beat.characterId] && createdMotion.id) {
          characterRigs[beat.characterId].animationIds.push(createdMotion.id);
        }
        for (const item of motion.timelines) {
          await call(client, "set_keys", {
            animation: motion.name,
            target: "bone",
            id: item.boneId,
            property: item.property,
            keys: item.keys,
            replace: true
          });
          mutationCount += 1;
        }
        generatedByType.set(motionKey, motion.name);
        generatedMotions.push({
          type: motion.type,
          animation: motion.name,
          duration: motion.duration,
          boneTimelines: motion.timelines.length
        });
      }

      if (generatedMotions.length) {
        animations = parseJson(await call(client, "get_document", { section: "animations" }), "generated animations");
        matching = rematch();
      }
    }

    if (!matching.readyForExecution) {
      const details = matching.unmatched.map(item => `${item.beatId}: ${item.reason}`).join("; ");
      const motionDetails = generationFailures.length ? ` Procedural motion could not be generated: ${generationFailures.join("; ")}.` : "";
      throw new Error(`Scenario is not ready for execution. ${details || matching.limitations.join(" ")}${motionDetails}`);
    }
    const poseContinuity = await measureAdjacentPoseContinuity(client, plan, matching);

    if (plan.duration <= 0 || plan.duration > 20) {
      throw new Error("The first sequence executor supports complete preview renders up to 20 seconds. Longer scenes need the segmented-render milestone.");
    }

    for (const match of matching.matches) {
      if (!(match.animationDuration > 0)) {
        throw new Error(`Animation "${match.animationName}" has no measurable duration; cannot safely time this beat.`);
      }
    }

    const created = parseJson(await call(client, "create_state_machine", {
      name: machineName,
      layerName
    }), "create_state_machine");
    mutationCount += 1;

    const flatBeats = plan.scenes.flatMap(scene => scene.beats);
    const matchesByBeat = new Map(matching.matches.map(match => [match.beatId, match]));
    const stateNames = flatBeats.map((beat, index) => `beat_${String(index + 1).padStart(3, "0")}`);
    let nextState;

    for (let index = flatBeats.length - 1; index >= 0; index -= 1) {
      const beat = flatBeats[index];
      const match = matchesByBeat.get(beat.id);
      const animationDuration = match.animationDuration;
      const speed = animationDuration / beat.duration;
      const args = {
        stateMachine: machineName,
        layer: layerName,
        name: stateNames[index],
        type: "animation",
        animation: match.animationName,
        loop: false,
        speed,
        entry: index === 0,
        ...(nextState ? { onComplete: nextState } : {})
      };
      await call(client, "add_state", args);
      mutationCount += 1;
      nextState = stateNames[index];
    }

    const validation = await call(client, "validate", { hints: false });
    ensureNoValidationIssues(validation);

    const fps = Math.min(30, Math.max(12, plan.fps));
    const frameCount = Math.max(1, Math.ceil(plan.duration * fps));
    const steps = Array.from({ length: frameCount }, () => ({ advance: 1 / fps }));
    const simulationLog = await call(client, "simulate_state_machine", {
      stateMachine: machineName,
      steps
    });

    const previewPath = options.previewPath
      ? resolve(options.previewPath)
      : `${absolutePath}.scenario-${outputToken}.gif`;
    const preview = await call(client, "render_gif", {
      stateMachine: machineName,
      duration: plan.duration,
      fps,
      scale: 0.5,
      showBones: false,
      out: previewPath
    });

    let exportPath;
    let exportResult;
    let exportError;
    if (options.exportFormat) {
      exportPath = options.exportPath
        ? resolve(options.exportPath)
        : `${absolutePath}.scenario-${outputToken}.${options.exportFormat}`;
      try {
        exportResult = await call(client, "export_file", {
          format: options.exportFormat,
          stateMachine: machineName,
          steps,
          duration: plan.duration,
          fps,
          scale: 1,
          audio: false,
          out: exportPath
        });
      } catch (error) {
        exportError = error.message;
      }
    }

    return {
      status: "preview-rendered",
      projectPath: absolutePath,
      stateMachine: machineName,
      layer: created.layer ?? layerName,
      statesCreated: flatBeats.length,
      duration: plan.duration,
      fps,
      previewPath,
      previewResult: preview,
      ...(exportPath ? { exportPath } : {}),
      ...(exportResult ? { exportResult } : {}),
      ...(exportError ? { exportError } : {}),
      simulationLog,
      matching,
      poseContinuity,
      generatedMotions,
      ...(characterRigs ? {
        characterRigs: Object.fromEntries(Object.entries(characterRigs).map(([id, rig]) => [id, {
          rootName: rig.rootName, x: rig.x, bones: rig.bones.length, importedAnimations: rig.importedAnimations.length
        }]))
      } : {})
    };
  } catch (error) {
    const rollbackErrors = [];
    for (let index = 0; index < mutationCount; index += 1) {
      try {
        await call(client, "undo");
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError.message);
        break;
      }
    }
    const rollbackNote = rollbackErrors.length
      ? ` Rollback was incomplete: ${rollbackErrors.join("; ")}`
      : mutationCount ? " Newly added animation/state-machine edits were rolled back." : " No edits had been made.";
    throw new Error(`${error.message}${rollbackNote}`);
  }
}

export async function buildSequenceOnProject(projectPath, plan, options = {}) {
  const client = await connectOpenBone(options.connection ?? {});
  try {
    return await buildSequenceWithClient(client, projectPath, plan, options);
  } finally {
    await client.close().catch(() => {});
  }
}
