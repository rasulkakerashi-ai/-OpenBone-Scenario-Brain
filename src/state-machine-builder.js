import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { connectOpenBone, toolText } from "./openbone-client.js";
import { matchPlanToAnimations } from "./action-matcher.js";
import { buildProceduralMotion, inferMotionType } from "./procedural-motion.js";
import { planNativeFacialActingForMatches } from "./facial-acting.js";
import { importCharacterRigs, inferCharacterTravelDirection, inferCharacterTravelDistance, matchPlanByCharacter } from "./character-rigs.js";
import { measureAdjacentPoseContinuity, normalizePoseSnapshot, verifyPoseHandoff } from "./pose-continuity.js";
import { buildRootTranslationKeys, findRootMotionBone, rootMotionOffset } from "./root-motion.js";
import { planNativeFootLockPass } from "./native-quality.js";
import { planNativeDialogueAudioPass, planNativeLipSyncPass } from "./dialogue-audio.js";
import { planSparseAdditiveOverlay } from "./sparse-overlay.js";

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


async function inspectRootPose(client, animation, time, boneId, boneName) {
  const result = await client.callTool({
    name: "inspect_pose",
    arguments: { animation, time, bones: [boneId] }
  });
  const pose = normalizePoseSnapshot(toolText(result)).get(boneName);
  if (!pose) throw new Error('OpenBone could not measure root-motion bone "' + boneName + '" in "' + animation + '".');
  return pose;
}

/**
 * Give every beat its own animation occurrence. Root translation is rebased
 * against the previous occurrence's measured end pose; source clips are never
 * edited, so reusing a walk/run clip cannot accumulate offsets in its source.
 */
async function rebaseRootMotionOccurrences(client, plan, matching, animations, bones, characterRigs, onMutation, initialRootPositions = {}) {
  const tools = await client.listTools();
  if (!tools.tools.some(tool => tool.name === "paste_keys")) {
    return { matching, status: "skipped", reason: "OpenBone MCP does not expose paste_keys." };
  }

  const rootByCharacter = {};
  for (const character of plan.characters) {
    const rig = characterRigs?.[character.id];
    const preferred = rig
      ? [rig.rootName, ...rig.bones.map(bone => bone.name)].filter(name =>
          typeof name === "string" && /^(?:hip|hips|pelvis|root(?:[-_ ]?motion)?)(?:[ _-]?\d+)?$/iu.test(name))
      : [];
    const allowedIds = rig ? [rig.rootId, ...rig.bones.map(bone => bone.id)] : null;
    const importedRoot = rig ? bones.find(bone => bone.id === rig.rootId) : null;
    rootByCharacter[character.id] = importedRoot ?? findRootMotionBone(bones, preferred, allowedIds);
  }
  const rootBoneCandidates = Object.fromEntries(plan.characters.map(character => {
    const rig = characterRigs?.[character.id];
    const allowed = rig ? new Set([rig.rootId, ...rig.bones.map(bone => bone.id)]) : null;
    return [character.id, bones.filter(bone => !allowed || allowed.has(bone.id)).map(bone => ({ id: bone.id, name: bone.name, parent: bone.parent }))];
  }));
  if (!Object.values(rootByCharacter).some(Boolean)) {
    return { matching, status: "skipped", reason: "No recognizable hip, pelvis or root-motion bone was found." };
  }

  const sourceByName = new Map(animations.map(animation => [animation.name, animation]));
  const sourceAnimations = matching.matches.map(match => sourceByName.get(match.animationName));
  if (sourceAnimations.some(animation => animation?.audio?.length)) {
    return { matching, status: "skipped", reason: "A matched source clip contains audio keys that this OpenBone paste operation cannot clone without loss." };
  }

  const beats = plan.scenes.flatMap(scene => scene.beats).sort((a, b) => a.start - b.start || a.characterId.localeCompare(b.characterId));
  const matchByBeat = new Map(matching.matches.map(match => [match.beatId, match]));
  const previousEndByCharacter = new Map(Object.entries(initialRootPositions).map(([id, point]) => [id, { x: point.x, y: point.y }]));
  const seededCharacterIds = new Set(Object.keys(initialRootPositions));
  const seenCharacterIds = new Set();
  const missingRootCharacters = plan.characters.filter(character => !rootByCharacter[character.id]).map(character => character.id);
  const clonedNames = new Set(animations.map(animation => animation.name));
  const occurrenceMatches = [];
  const verified = [];

  for (const beat of beats) {
    const originalMatch = matchByBeat.get(beat.id);
    if (!originalMatch) continue;
    const rootBone = rootByCharacter[beat.characterId];
    if (!rootBone) {
      occurrenceMatches.push(originalMatch);
      continue;
    }
    const source = sourceByName.get(originalMatch.animationName);
    if (!source) throw new Error('Could not find source animation "' + originalMatch.animationName + '" for root-motion cloning.');
    const duration = originalMatch.animationDuration;
    const endTime = Math.max(0, duration - 0.0001);
    const [sourceStart, sourceEnd] = await Promise.all([
      inspectRootPose(client, source.name, 0, rootBone.id, rootBone.name),
      inspectRootPose(client, source.name, endTime, rootBone.id, rootBone.name)
    ]);
    const previousEnd = previousEndByCharacter.get(beat.characterId);
    const offset = rootMotionOffset(previousEnd, sourceStart.local);
    const baseName = "occ_" + safeName(beat.id) + "_" + safeName(source.name);
    let occurrenceName = baseName;
    let suffix = 2;
    while (clonedNames.has(occurrenceName)) occurrenceName = baseName + "_" + suffix++;
    clonedNames.add(occurrenceName);

    parseJson(await call(client, "create_animation", { name: occurrenceName, duration }), "create occurrence animation");
    onMutation();

    const copiedKeys = (source.timelines ?? []).flatMap(timeline =>
      (timeline.keys ?? []).map(key => ({
        target: timeline.target,
        ...(timeline.id !== undefined ? { id: timeline.id } : {}),
        ...(timeline.property !== undefined ? { property: timeline.property } : {}),
        ...(timeline.attachment !== undefined ? { attachment: timeline.attachment } : {}),
        ...(timeline.slots !== undefined ? { slots: timeline.slots } : {}),
        time: key.time,
        value: key.value,
        curve: key.curve ?? "linear",
        ...(key.fade !== undefined ? { fade: key.fade } : {})
      }))
    );
    const copiedEvents = (source.events ?? []).map(event => ({
      event: event.event,
      time: event.time,
      ...(event.int !== undefined ? { int: event.int } : {}),
      ...(event.float !== undefined ? { float: event.float } : {}),
      ...(event.string !== undefined ? { string: event.string } : {})
    }));
    if (copiedKeys.length || copiedEvents.length) {
      await call(client, "paste_keys", { animation: occurrenceName, at: 0, keys: copiedKeys, events: copiedEvents });
      onMutation();
    }

    const rootKeys = buildRootTranslationKeys(
      source.timelines ?? [],
      rootBone.id,
      sourceStart.local,
      sourceEnd.local,
      offset,
      duration
    );
    for (const item of rootKeys) {
      await call(client, "set_keys", {
        animation: occurrenceName,
        target: "bone",
        id: rootBone.id,
        property: item.property,
        keys: item.keys,
        replace: true
      });
      onMutation();
    }

    const [actualStart, actualEnd] = await Promise.all([
      inspectRootPose(client, occurrenceName, 0, rootBone.id, rootBone.name),
      inspectRootPose(client, occurrenceName, endTime, rootBone.id, rootBone.name)
    ]);
    const startError = previousEnd
      ? Math.max(Math.abs(actualStart.local.x - previousEnd.x), Math.abs(actualStart.local.y - previousEnd.y))
      : Math.max(Math.abs(actualStart.local.x - sourceStart.local.x), Math.abs(actualStart.local.y - sourceStart.local.y));
    if (startError > 0.15) {
      throw new Error("Root-motion rebase for " + beat.id + " failed measured start-pose verification (error " + startError.toFixed(3) + ").");
    }
    const carriedFromPreviousSegment = seededCharacterIds.has(beat.characterId) && !seenCharacterIds.has(beat.characterId);
    previousEndByCharacter.set(beat.characterId, { x: actualEnd.local.x, y: actualEnd.local.y });
    seenCharacterIds.add(beat.characterId);
    verified.push({
      beatId: beat.id,
      characterId: beat.characterId,
      sourceAnimation: source.name,
      occurrenceAnimation: occurrenceName,
      rootBone: rootBone.name,
      rootBoneId: rootBone.id,
      offset,
      startPosition: { x: actualStart.local.x, y: actualStart.local.y },
      endPosition: { x: actualEnd.local.x, y: actualEnd.local.y },
      carriedFromPreviousSegment,
      startError: Number(startError.toFixed(4))
    });
    occurrenceMatches.push({ ...originalMatch, animationName: occurrenceName });
  }

  return {
    matching: { ...matching, matches: occurrenceMatches },
    status: verified.length ? "applied" : "skipped",
    missingRootCharacters,
    rootBoneSelections: Object.fromEntries(Object.entries(rootByCharacter).map(([id, bone]) => [id, bone ? { id: bone.id, name: bone.name } : null])),
    rootBoneCandidates,
    finalRootPositions: Object.fromEntries(previousEndByCharacter),
    ...(verified.length ? { rootBones: [...new Set(verified.map(item => item.rootBone))], rootBoneIds: [...new Set(verified.map(item => item.rootBoneId))], clonedOccurrences: verified.length, verified } : {}),
    ...(!verified.length ? { reason: "No matched beat had a measurable root-motion bone." } : {})
  };
}

export async function buildSequenceWithClient(client, projectPath, plan, options = {}) {
  const hasOverlaps = Boolean(plan.hasOverlaps || plan.scenes?.some(scene => scene.beats?.some((beat, index, beats) =>
    beats.slice(0, index).some(other => beat.start < other.end - 1e-9 && beat.end > other.start + 1e-9)
  )));
  const concurrent = hasOverlaps;
  if (concurrent) {
    const characterIds = new Set(plan.characters.map(character => character.id));
    if (characterIds.size > 1 && !options.characterProjects) {
      throw new Error("Simultaneous multi-character beats require a separate OpenBone rig project for every character.");
    }
    const beats = plan.scenes?.flatMap(scene => scene.beats ?? []) ?? [];
    for (let index = 0; index < beats.length; index += 1) {
      for (const other of beats.slice(0, index)) {
        const beat = beats[index];
        const overlaps = beat.start < other.end - 1e-9 && beat.end > other.start + 1e-9;
        if (!overlaps || beat.characterId !== other.characterId) continue;
        const supportedPair = beat.kind !== other.kind &&
          [beat.kind, other.kind].includes("dialogue") &&
          [beat.kind, other.kind].includes("action");
        if (!supportedPair) {
          throw new Error("Same-character overlap currently supports one action plus one dialogue beat; overlapping action/action or dialogue/dialogue beats need explicit body-part choreography.");
        }
      }
    }
  }
  const tools = await client.listTools();
  const available = new Set(tools.tools.map(tool => tool.name));
  const required = [
    "open_project", "get_document", "validate", "create_state_machine",
    "create_animation", "set_keys", "add_state", "simulate_state_machine", "render_gif", "inspect_pose", "undo",
    ...(concurrent ? ["add_layer"] : []),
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
  let bones = Array.isArray(skeleton) ? skeleton : skeleton.bones;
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
  if (["mp4", "webm"].includes(options.exportFormat) && options.allowFfmpegPostProcessing !== true) {
    throw new Error("MP4/WebM export is disabled until animation quality is explicitly accepted. Set OPENBONE_QUALITY_ACCEPTED=true only after the user accepts the quality milestone.");
  }
  let mutationCount = 0;
  const generatedMotions = [];
    const facialActing = [];
  const generationFailures = [];
  const sparseOverlayReports = [];
  const sparseOverlayAnimationByBeat = new Map();
  const generatedByType = new Map();
  const generatedMapping = { ...(options.mapping ?? {}) };
  let characterRigs = null;

  try {
    if (options.characterProjects) {
      const stageRoot = bones.find(bone => bone.parent === null);
      if (!stageRoot) throw new Error("The stage project needs a root bone before character rigs can be imported.");
      const absoluteCharacterProjects = Object.fromEntries(
        Object.entries(options.characterProjects).map(([id, path]) => [id, resolve(path)])
      );
      characterRigs = await importCharacterRigs(
        client, plan, absoluteCharacterProjects, stageRoot.id, call, () => { mutationCount += 1; }, { characterOrder: options.characterOrder }
      );
      animations = parseJson(await call(client, "get_document", { section: "animations" }), "imported character animations");
      const importedSkeleton = parseJson(await call(client, "get_document", { section: "skeleton" }), "imported character skeleton");
      bones = Array.isArray(importedSkeleton) ? importedSkeleton : importedSkeleton.bones;
    }
    const rematch = () => characterRigs
      ? matchPlanByCharacter(plan, animations, characterRigs, generatedMapping)
      : matchPlanToAnimations(plan, animations, generatedMapping);
    let matching = rematch();
    if (matching.unmatched.length) {
      const flatBeats = plan.scenes.flatMap(scene => scene.beats);
      for (const unmatched of matching.unmatched) {
        const beat = flatBeats.find(item => item.id === unmatched.beatId);
        if (!beat) continue;
        const explicit = generatedMapping[beat.id] ?? generatedMapping[beat.content] ?? generatedMapping[beat.kind];
        if (typeof explicit === "string") continue;

        let motion;
        try {
          const motionBones = characterRigs?.[beat.characterId]?.bones ?? bones;
          motion = buildProceduralMotion(beat, motionBones, plan.title, {
            gazeDirection: characterRigs?.[beat.characterId]?.gazeDirection ?? 0,
            travelRootId: characterRigs?.[beat.characterId]?.rootId,
            travelDirection: characterRigs ? inferCharacterTravelDirection(beat, plan, characterRigs, inferMotionType(beat)) : 1,
            travelDistance: characterRigs && ["approach", "retreat"].includes(inferMotionType(beat))
              ? inferCharacterTravelDistance(beat, plan, characterRigs, inferMotionType(beat))
              : undefined
          });
        } catch (error) {
          generationFailures.push(`${beat.id}: ${error.message}`);
          motion = null;
        }
        const directionKey = motion && ["approach", "retreat"].includes(motion.type) ? `:${motion.travelDirection}:${motion.travelDistance}` : "";
        const motionKey = `${beat.characterId}:${motion?.type ?? "unknown"}${directionKey}`;
        if (!motion) continue;
        const reusedMotion = generatedByType.get(motionKey);
        if (reusedMotion) {
          generatedMapping[beat.id] = reusedMotion;
          continue;
        }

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
        generatedMapping[beat.id] = motion.name;
        generatedMotions.push({
          characterId: beat.characterId,
          type: motion.type,
          travelDirection: motion.travelDirection ?? null,
          // The motion planner already supplies the signed displacement. Do not
          // infer it from the first x-track: walk cycles may list foot targets first.
          travelDistance: ["approach", "retreat"].includes(motion.type)
            ? Number((motion.travelDirection * motion.travelDistance).toFixed(4))
            : null,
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
    // For same-character action + dialogue overlaps, replace the full-body
    // dialogue clip on the additive layer with a sparse upper-body overlay.
    // OpenBone remains responsible for blending and state-machine playback.
    if (concurrent) {
      const flatBeatsForOverlays = plan.scenes.flatMap(scene => scene.beats);
      const overlappingDialogue = flatBeatsForOverlays.filter(beat => beat.kind === "dialogue" &&
        flatBeatsForOverlays.some(other => other.characterId === beat.characterId && other.kind === "action" &&
          beat.start < other.end - 1e-9 && beat.end > other.start + 1e-9));
      for (const beat of overlappingDialogue) {
        try {
          const motionBones = characterRigs?.[beat.characterId]?.bones ?? bones;
          const motion = buildProceduralMotion(beat, motionBones, plan.title, {
            gazeDirection: characterRigs?.[beat.characterId]?.gazeDirection ?? 0,
            travelRootId: characterRigs?.[beat.characterId]?.rootId,
            travelDirection: characterRigs ? inferCharacterTravelDirection(beat, plan, characterRigs) : 1
          });
          const overlayPlan = planSparseAdditiveOverlay({ motion, bones: motionBones });
          if (overlayPlan.status !== "planned") {
            sparseOverlayReports.push({ beatId: beat.id, characterId: beat.characterId, status: "skipped", reason: overlayPlan.reason, skippedTracks: overlayPlan.skippedTracks });
            continue;
          }
          const existingNames = new Set(animations.map(animation => animation.name));
          const base = "dialogue_overlay_" + safeName(beat.id);
          let animationName = base;
          let index = 2;
          while (existingNames.has(animationName)) animationName = base + "_" + index++;
          parseJson(await call(client, "create_animation", { name: animationName, duration: overlayPlan.duration }), "create sparse dialogue overlay");
          mutationCount += 1;
          for (const track of overlayPlan.tracks) {
            await call(client, "set_keys", {
              animation: animationName, target: "bone", id: track.boneId,
              property: track.property,
              keys: track.keys.map(key => ({ time: key.time, value: track.setupValue + key.value, curve: key.curve })),
              replace: true
            });
            mutationCount += 1;
          }
          sparseOverlayAnimationByBeat.set(beat.id, { animationName, duration: overlayPlan.duration });
          sparseOverlayReports.push({ beatId: beat.id, characterId: beat.characterId, status: "applied", animation: animationName, blend: "add", tracks: overlayPlan.tracks.length, bones: overlayPlan.selectedBones });
        } catch (error) {
          sparseOverlayReports.push({ beatId: beat.id, characterId: beat.characterId, status: "skipped", reason: error.message });
        }
      }
    }

    const rootMotionRebase = await rebaseRootMotionOccurrences(
      client, plan, matching, animations, bones, characterRigs, () => { mutationCount += 1; }, options.initialRootPositions
    );
    matching = rootMotionRebase.matching;
    // Facial keys are authored on reusable source clips, then copied with all
    // timelines into each measured occurrence. Report the occurrence actually
    // played by the state machine so downstream checks compare the same clip.
    const occurrenceByBeat = new Map((matching.matches ?? []).map(item => [item.beatId, item.animationName]));
    for (const item of facialActing) {
      const occurrenceAnimation = occurrenceByBeat.get(item.beatId);
      if (occurrenceAnimation) item.animation = occurrenceAnimation;
    }
    // Apply face acting to the exact per-beat occurrence clip used at runtime.
    // This also covers imported/reused dialogue animations, not just generated clips.
    const facialTasks = planNativeFacialActingForMatches({ plan, matching, characterRigs });
    for (const task of facialTasks) {
      await call(client, task.tool, { animation: task.animation, ...task.arguments });
      mutationCount += 1;
      facialActing.push({
        beatId: task.beatId, characterId: task.characterId,
        animation: task.animation, expression: task.expression, status: "applied"
      });
    }
    // Use OpenBone's own foot-contact cleanup on per-beat copies only. Never
    // mutate a reusable source clip shared by another scene or character.
    const nativeQuality = [];
    const footLockTasks = planNativeFootLockPass({
      plan, matching, characterRigs, bones, availableTools: available
    });
    for (const task of footLockTasks) {
      try {
        const result = await call(client, task.tool, task.arguments);
        mutationCount += 1;
        nativeQuality.push({ tool: task.tool, animation: task.arguments.animation, status: "applied", result });
      } catch (error) {
        nativeQuality.push({ tool: task.tool, animation: task.arguments.animation, status: "skipped", reason: error.message });
      }
    }
    // Use OpenBone's native WAV analysis and mouth-attachment keying when
    // callers explicitly provide dialogue recordings and per-character mouth slots.
    const dialogueLipSync = [];
    const dialogueAudioTracks = [];
    const audioPlan = planNativeDialogueAudioPass({ plan, matching, dialogueAudio: options.dialogueAudio });
    for (const skipped of audioPlan.skipped) dialogueAudioTracks.push({ ...skipped, status: "skipped" });
    const lipSyncTasks = planNativeLipSyncPass({
      plan, matching, dialogueAudio: options.dialogueAudio, mouthSlots: options.mouthSlots, mouthMappings: options.mouthMappings,
      availableTools: available
    });
    const lipSyncByBeat = new Map(lipSyncTasks.map(task => [task.beatId, task]));
    for (const task of audioPlan.tasks) {
      if (!available.has("import_audio")) {
        dialogueAudioTracks.push({ beatId: task.beatId, status: "skipped", reason: "OpenBone does not expose import_audio." });
        continue;
      }
      const soundName = "voice_" + safeName(task.beatId);
      try {
        await call(client, "import_audio", { path: resolve(dirname(absolutePath), task.path), name: soundName, embed: true });
        mutationCount += 1;
      } catch (error) {
        dialogueAudioTracks.push({ beatId: task.beatId, status: "skipped", reason: "Audio import failed: " + error.message });
        continue;
      }
      const lipSync = lipSyncByBeat.get(task.beatId);
      let audioScheduled = false;
      if (lipSync) {
        try {
          await call(client, "lip_sync", { sound: soundName, slot: lipSync.slot, animation: lipSync.animation, start: 0, ...(lipSync.mapping ? { mapping: lipSync.mapping } : {}) });
          mutationCount += 1;
          audioScheduled = true;
          dialogueLipSync.push({ beatId: task.beatId, characterId: task.characterId, animation: lipSync.animation, sound: soundName, slot: lipSync.slot, status: "applied" });
        } catch (error) {
          dialogueLipSync.push({ beatId: task.beatId, characterId: task.characterId, animation: lipSync.animation, sound: soundName, slot: lipSync.slot, status: "skipped", reason: error.message });
        }
      }
      if (!audioScheduled && available.has("add_audio_key")) {
        try {
          await call(client, "add_audio_key", { animation: task.animation, sound: soundName, time: 0 });
          mutationCount += 1;
          audioScheduled = true;
        } catch (error) {
          dialogueAudioTracks.push({ beatId: task.beatId, status: "skipped", reason: "Could not schedule dialogue audio: " + error.message });
        }
      }
      if (audioScheduled) {
        dialogueAudioTracks.push({ beatId: task.beatId, characterId: task.characterId, animation: task.animation, sound: soundName, format: task.format, status: "applied", lipSync: Boolean(lipSync && dialogueLipSync.at(-1)?.status === "applied") });
      } else if (!dialogueAudioTracks.some(item => item.beatId === task.beatId)) {
        dialogueAudioTracks.push({ beatId: task.beatId, status: "skipped", reason: "OpenBone exposes neither a successful lip_sync path nor add_audio_key for playback." });
      }
    }
        const bonesByCharacter = characterRigs
      ? Object.fromEntries(Object.entries(characterRigs).map(([id, rig]) => [id, [rig.rootId, ...rig.bones.map(bone => bone.id)]]))
      : Object.fromEntries(plan.characters.map(character => [character.id, bones.map(bone => bone.name).filter(Boolean)]));
    const boneIdsByCharacter = characterRigs
      ? Object.fromEntries(Object.entries(characterRigs).map(([id, rig]) => [id, Object.fromEntries([
          [rig.rootName, rig.rootId],
          ...rig.bones.map(bone => [bone.name, bone.id])
        ])]))
      : {};
    const poseContinuity = await measureAdjacentPoseContinuity(client, plan, matching, { bonesByCharacter, boneIdsByCharacter });

    if (plan.duration <= 0 || plan.duration > 20) {
      throw new Error("The first sequence executor supports complete preview renders up to 20 seconds. Longer scenes need the segmented-render milestone.");
    }

    for (const match of matching.matches) {
      if (!(match.animationDuration > 0)) {
        throw new Error(`Animation "${match.animationName}" has no measurable duration; cannot safely time this beat.`);
      }
    }

    const flatBeats = plan.scenes.flatMap(scene => scene.beats);
    const matchesByBeat = new Map(matching.matches.map(match => [match.beatId, match]));
    const handoffByBeat = new Map();
    const generatedPoseHandoffs = [];
    for (const check of (concurrent ? [] : poseContinuity.checks)) {
      if (!check.handoff) continue;
      const base = `handoff_${safeName(check.fromBeatId)}_${safeName(check.toBeatId)}`;
      const existingNames = new Set(animations.map(animation => animation.name));
      let animationName = base;
      let suffix = 2;
      while (existingNames.has(animationName)) animationName = `${base}_${suffix++}`;
      const handoff = check.handoff;
      parseJson(await call(client, "create_animation", { name: animationName, duration: handoff.duration }), "create pose handoff animation");
      mutationCount += 1;
      for (const item of handoff.bones) {
        for (const property of ["x", "y", "rotation"]) {
          await call(client, "set_keys", {
            animation: animationName,
            target: "bone",
            id: item.id ?? item.bone,
            property,
            keys: [
              { time: 0, value: item.from[property], curve: "easeInOut" },
              { time: handoff.duration, value: item.to[property], curve: "easeInOut" }
            ],
            replace: true
          });
          mutationCount += 1;
        }
      }
      const handoffBones = handoff.bones.map(item => item.id ?? item.bone);
      const handoffEndTime = Math.max(0, handoff.duration - 0.0001);
      const [handoffStartText, handoffEndText] = await Promise.all([
        client.callTool({ name: "inspect_pose", arguments: { animation: animationName, time: 0, bones: handoffBones } }),
        client.callTool({ name: "inspect_pose", arguments: { animation: animationName, time: handoffEndTime, bones: handoffBones } })
      ]);
      const verification = verifyPoseHandoff(
        normalizePoseSnapshot(toolText(handoffStartText)),
        normalizePoseSnapshot(toolText(handoffEndText)),
        handoff
      );
      if (!verification.valid) {
        throw new Error(`OpenBone pose handoff "${animationName}" failed its measured start/end verification.`);
      }
      const record = {
        fromBeatId: check.fromBeatId,
        toBeatId: check.toBeatId,
        animationName,
        duration: handoff.duration,
        bones: handoff.bones.length,
        verified: verification.valid,
        verificationMaxError: Math.max(verification.maxStartError, verification.maxEndError)
      };
      handoffByBeat.set(check.fromBeatId, record);
      generatedPoseHandoffs.push(record);
    }
    // A raw clip boundary may exceed the direct continuity tolerance while a
    // measured, verified handoff bridges it in the actual state-machine track.
    // Report those separately instead of calling a successfully bridged cut
    // an unresolved discontinuity.
    const verifiedHandoffPairs = new Set(generatedPoseHandoffs
      .filter(item => item.verified)
      .map(item => item.fromBeatId + "\\u0000" + item.toBeatId));
    poseContinuity.bridgedTransitions = poseContinuity.checks.filter(check =>
      verifiedHandoffPairs.has(check.fromBeatId + "\\u0000" + check.toBeatId)
    ).length;
    poseContinuity.unresolvedTransitions = poseContinuity.discontinuousTransitions - poseContinuity.bridgedTransitions;
    poseContinuity.continuousAfterHandoffs = poseContinuity.continuousTransitions + poseContinuity.bridgedTransitions;

    let characterTracks;
    if (!concurrent) {
      characterTracks = [{ key: "scenario", characterId: null, characterName: layerName, blend: "replace", beats: flatBeats }];
    } else {
      const dialogueOverlayIds = new Set();
      for (let index = 0; index < flatBeats.length; index += 1) {
        const beat = flatBeats[index];
        if (beat.kind !== "dialogue") continue;
        const overlapsAction = flatBeats.some(other =>
          other.characterId === beat.characterId && other.kind === "action" &&
          beat.start < other.end - 1e-9 && beat.end > other.start + 1e-9
        );
        if (overlapsAction) dialogueOverlayIds.add(beat.id);
      }
      const baseTracks = plan.characters.map(character => ({
        key: `${safeName(character.id)}_base`,
        characterId: character.id,
        characterName: character.name,
        layerName: `${safeName(character.id)}_track`,
        blend: "replace",
        beats: flatBeats.filter(beat => beat.characterId === character.id && !dialogueOverlayIds.has(beat.id))
          .sort((a, b) => a.start - b.start || a.end - b.end)
      })).filter(track => track.beats.length);
      const overlayTracks = plan.characters.map(character => ({
        key: `${safeName(character.id)}_dialogue_add`,
        characterId: character.id,
        characterName: character.name,
        layerName: `${safeName(character.id)}_dialogue_add`,
        blend: "add",
        beats: flatBeats.filter(beat => beat.characterId === character.id && dialogueOverlayIds.has(beat.id))
          .sort((a, b) => a.start - b.start || a.end - b.end)
      })).filter(track => track.beats.length);
      characterTracks = [...baseTracks, ...overlayTracks];
    }
    const firstLayerName = concurrent ? characterTracks[0].layerName : layerName;
    const created = parseJson(await call(client, "create_state_machine", {
      name: machineName,
      layerName: firstLayerName
    }), "create_state_machine");
    mutationCount += 1;

    const stateEntries = [];
    const layerReports = [];
    for (let trackIndex = 0; trackIndex < characterTracks.length; trackIndex += 1) {
      const track = characterTracks[trackIndex];
      let layerRef = trackIndex === 0 ? (created.layer ?? firstLayerName) : firstLayerName;
      if (concurrent && trackIndex > 0) {
        const layerNameForTrack = track.layerName;
        const addedLayer = parseJson(await call(client, "add_layer", {
          stateMachine: machineName,
          name: layerNameForTrack,
          blend: track.blend
        }), "add_layer");
        mutationCount += 1;
        layerRef = addedLayer.id ?? layerNameForTrack;
      }

      const entries = [];
      let cursor = 0;
      for (let index = 0; index < track.beats.length; index += 1) {
        const beat = track.beats[index];
        if (concurrent && beat.start < cursor - 1e-6) {
          throw new Error(`Character "${track.characterId ?? "scene"}" has overlapping or out-of-order beats near "${beat.id}".`);
        }
        const gap = Math.max(0, beat.start - cursor);
        if (gap > 1e-6) {
          const holdName = `hold_${safeName(track.key ?? track.characterId ?? "scene")}_${String(index + 1).padStart(3, "0")}`;
          const holdAnimation = parseJson(await call(client, "create_animation", {
            name: holdName,
            duration: gap
          }), "create timeline hold animation");
          mutationCount += 1;
          entries.push({
            name: holdName,
            animation: holdAnimation.name ?? holdName,
            animationDuration: gap,
            duration: gap,
            kind: "hold"
          });
          cursor += gap;
        }

        const match = matchesByBeat.get(beat.id);
        if (!match) throw new Error(`No animation match was retained for beat "${beat.id}".`);
        const sparseOverlay = sparseOverlayAnimationByBeat.get(beat.id);
        entries.push({
          name: concurrent
            ? `beat_${safeName(track.key ?? track.characterId)}_${String(index + 1).padStart(3, "0")}`
            : `beat_${String(index + 1).padStart(3, "0")}`,
          animation: sparseOverlay?.animationName ?? match.animationName,
          animationDuration: sparseOverlay?.duration ?? match.animationDuration,
          duration: beat.duration,
          kind: "beat",
          beatId: beat.id,
          ...(sparseOverlay ? { sparseAdditiveOverlay: true } : {})
        });
        cursor = beat.end;

        // An additive animation holds its last keyed pose when it completes.
        // Follow it with an empty native animation on the same additive layer
        // so the layer contributes zero again before the next dialogue beat.
        if (sparseOverlay) {
          const neutralDuration = 0.12;
          const neutralName = `neutral_${safeName(beat.id)}`;
          const neutralAnimation = parseJson(await call(client, "create_animation", {
            name: neutralName,
            duration: neutralDuration
          }), "create sparse overlay neutral animation");
          mutationCount += 1;
          entries.push({
            name: `neutral_${safeName(beat.id)}`,
            animation: neutralAnimation.name ?? neutralName,
            animationDuration: neutralDuration,
            duration: neutralDuration,
            kind: "overlay-neutral",
            beatId: beat.id
          });
          cursor += neutralDuration;
        }

        const handoff = concurrent ? null : handoffByBeat.get(beat.id);
        if (handoff) {
          entries.push({
            name: `handoff_${String(index + 1).padStart(3, "0")}`,
            animation: handoff.animationName,
            animationDuration: handoff.duration,
            duration: handoff.duration,
            kind: "handoff"
          });
          cursor += handoff.duration;
        }
      }

      let nextState;
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const entry = entries[index];
        await call(client, "add_state", {
          stateMachine: machineName,
          layer: layerRef,
          name: entry.name,
          type: "animation",
          animation: entry.animation,
          loop: false,
          speed: entry.animationDuration / entry.duration,
          entry: index === 0,
          ...(nextState ? { onComplete: nextState } : {})
        });
        mutationCount += 1;
        nextState = entry.name;
      }
      stateEntries.push(...entries);
      layerReports.push({
        characterId: track.characterId,
        characterName: track.characterName,
        layer: layerRef,
        blend: track.blend,
        beats: track.beats.length,
        states: entries.length,
        scheduledDuration: cursor
      });
    }
    const renderDuration = concurrent
      ? Math.max(plan.duration, ...layerReports.map(item => item.scheduledDuration))
      : plan.duration + generatedPoseHandoffs.reduce((sum, item) => sum + item.duration, 0);

    const validation = await call(client, "validate", { hints: false });
    ensureNoValidationIssues(validation);

    const fps = Math.min(30, Math.max(12, plan.fps));
    const frameCount = Math.max(1, Math.ceil(renderDuration * fps));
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
      duration: renderDuration,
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
          duration: renderDuration,
          fps,
          scale: 1,
          audio: dialogueAudioTracks.some(item => item.status === "applied"),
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
      statesCreated: stateEntries.length,
      beatsCreated: flatBeats.length,
      concurrent,
      characterLayers: layerReports,
      poseHandoffsCreated: generatedPoseHandoffs.length,
      poseHandoffs: generatedPoseHandoffs,
      rootMotionRebase,
      duration: renderDuration,
      storyDuration: plan.duration,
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
      sparseAdditiveOverlays: sparseOverlayReports,
      facialActing,
      nativeQuality,
      footLockPlan: footLockTasks.map(task => ({ animation: task.arguments.animation, bones: task.arguments.bones })),
      dialogueLipSync,
      dialogueAudioTracks,
      ...(characterRigs ? {
        characterRigs: Object.fromEntries(Object.entries(characterRigs).map(([id, rig]) => [id, {
          rootId: rig.rootId, rootName: rig.rootName, x: rig.x, bones: rig.bones.length,
          boneNames: rig.bones.map(bone => ({ id: bone.id, name: bone.name })), importedAnimations: rig.importedAnimations.length,
          gazeTargetId: rig.gazeTargetId, gazeDirection: rig.gazeDirection, facialSlots: rig.facialSlots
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
