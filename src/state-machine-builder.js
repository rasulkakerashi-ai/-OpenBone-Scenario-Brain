import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { connectOpenBone, toolText } from "./openbone-client.js";
import { matchPlanToAnimations } from "./action-matcher.js";
import { importCharacterRigs, matchPlanByCharacter } from "./character-rigs.js";
import { measureAdjacentPoseContinuity } from "./pose-continuity.js";
import { planNativeFootLockPass } from "./native-quality.js";
import { planNativeDialogueAudioPass, planNativeLipSyncPass } from "./dialogue-audio.js";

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

async function cloneNativeOccurrenceClips(client, plan, matching, animations, onMutation) {
  const sourceByName = new Map(animations.map(animation => [animation.name, animation]));
  const names = new Set(animations.map(animation => animation.name));
  const beatById = new Map(plan.scenes.flatMap(scene => scene.beats).map(beat => [beat.id, beat]));
  const matches = [];
  const reports = [];

  // Preflight every source before making the first edit.
  for (const match of matching.matches) {
    const source = sourceByName.get(match.animationName);
    if (!source) throw new Error('Could not find native source animation "' + match.animationName + '" for beat "' + match.beatId + '".');
    if (Array.isArray(source.audio) && source.audio.length) {
      throw new Error('Native source animation "' + source.name + '" contains audio keys that paste_keys cannot clone losslessly. Remove or separately re-author that audio in OpenBone before using it.');
    }
  }

  for (const match of matching.matches) {
    const beat = beatById.get(match.beatId);
    const source = sourceByName.get(match.animationName);
    const base = "occ_" + safeName(match.beatId) + "_" + safeName(source.name);
    let name = base;
    let suffix = 2;
    while (names.has(name)) name = base + "_" + suffix++;
    names.add(name);

    await call(client, "create_animation", { name, duration: match.animationDuration });
    onMutation();

    const keys = (source.timelines ?? []).flatMap(timeline =>
      (timeline.keys ?? []).map(key => ({
        target: timeline.target,
        ...(timeline.id !== undefined ? { id: timeline.id } : {}),
        ...(timeline.property !== undefined ? { property: timeline.property } : {}),
        ...(timeline.attachment !== undefined ? { attachment: timeline.attachment } : {}),
        ...(timeline.slots !== undefined ? { slots: timeline.slots } : {}),
        time: key.time,
        value: key.value,
        ...(key.curve !== undefined ? { curve: key.curve } : {}),
        ...(key.fade !== undefined ? { fade: key.fade } : {})
      }))
    );
    const events = (source.events ?? []).map(event => ({
      event: event.event,
      time: event.time,
      ...(event.int !== undefined ? { int: event.int } : {}),
      ...(event.float !== undefined ? { float: event.float } : {}),
      ...(event.string !== undefined ? { string: event.string } : {})
    }));
    if (keys.length || events.length) {
      await call(client, "paste_keys", { animation: name, at: 0, ...(keys.length ? { keys } : {}), ...(events.length ? { events } : {}) });
      onMutation();
    }

    matches.push({ ...match, animationName: name, sourceAnimationName: source.name });
    reports.push({
      beatId: beat?.id ?? match.beatId,
      sourceAnimation: source.name,
      occurrenceAnimation: name,
      copiedTimelines: (source.timelines ?? []).length,
      copiedKeys: keys.length,
      copiedEvents: events.length
    });
  }

  return {
    matching: { ...matching, matches },
    reports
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
    "create_animation", "paste_keys", "add_state", "add_transition", "simulate_state_machine", "render_gif", "inspect_pose", "undo",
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
  const transitionDuration = options.transitionDuration ?? 0.12;
  if (!Number.isFinite(transitionDuration) || transitionDuration < 0 || transitionDuration > 1) {
    throw new Error("Native transition duration must be between 0 and 1 second.");
  }
  let mutationCount = 0;
  const generatedMotions = [];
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

    if (!matching.readyForExecution) {
      const details = matching.unmatched.map(item => `${item.beatId}: ${item.reason}`).join("; ");
      throw new Error(`Scenario is not ready for native OpenBone execution. ${details || matching.limitations.join(" ")} Add or capture a suitable native OpenBone animation, save a native pose/pose track, or explicitly map the beat to an existing clip. Scenario Brain will not synthesize bone keyframes.`);
    }
    const occurrenceClone = await cloneNativeOccurrenceClips(
      client, plan, matching, animations, () => { mutationCount += 1; }
    );
    matching = occurrenceClone.matching;
    const rootMotionRebase = {
      status: "skipped",
      reason: "Native source keys are copied unchanged into per-beat OpenBone clips. Root-motion offsets are not rewritten; continuity diagnostics report any discontinuity."
    };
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
    const poseContinuity = await measureAdjacentPoseContinuity(client, plan, matching, { bonesByCharacter });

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
        entries.push({
          name: concurrent
            ? `beat_${safeName(track.key ?? track.characterId)}_${String(index + 1).padStart(3, "0")}`
            : `beat_${String(index + 1).padStart(3, "0")}`,
          animation: match.animationName,
          animationDuration: match.animationDuration,
          duration: beat.duration,
          kind: "beat",
          beatId: beat.id,
        });
        cursor = beat.end;



      }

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
          entry: index === 0
        });
        mutationCount += 1;
      }
      for (let index = 0; index < entries.length - 1; index += 1) {
        await call(client, "add_transition", {
          stateMachine: machineName,
          layer: layerRef,
          from: entries[index].name,
          to: entries[index + 1].name,
          conditions: [],
          exitTime: 1,
          duration: transitionDuration,
          curve: "easeInOut"
        });
        mutationCount += 1;
      }
      stateEntries.push(...entries);
      layerReports.push({
        characterId: track.characterId,
        characterName: track.characterName,
        layer: layerRef,
        blend: track.blend,
        beats: track.beats.length,
        states: entries.length,
        transitions: Math.max(0, entries.length - 1),
        scheduledDuration: cursor
      });
    }
    const renderDuration = concurrent
      ? Math.max(plan.duration, ...layerReports.map(item => item.scheduledDuration))
      : plan.duration;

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
      steps,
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
      transitionsCreated: layerReports.reduce((sum, item) => sum + item.transitions, 0),
      transitionDuration: options.transitionDuration ?? 0.12,
      beatsCreated: flatBeats.length,
      concurrent,
      characterLayers: layerReports,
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
      occurrenceClips: occurrenceClone.reports,
      sparseAdditiveOverlays: [],
      facialActing: [],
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
