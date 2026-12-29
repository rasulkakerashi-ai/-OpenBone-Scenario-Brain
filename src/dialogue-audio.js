/**
 * Plan explicit dialogue recordings for OpenBone's native animation audio track.
 * Playback is independent from lip-sync; only per-beat occurrence clips are
 * targeted, never reusable source clips.
 */
export function planNativeDialogueAudioPass({ plan, matching, dialogueAudio }) {
  if (!dialogueAudio || typeof dialogueAudio !== "object") return { tasks: [], skipped: [] };
  const beatById = new Map((plan.scenes ?? []).flatMap(scene => scene.beats ?? []).map(beat => [beat.id, beat]));
  const matchById = new Map((matching.matches ?? []).map(match => [match.beatId, match]));
  const tasks = [];
  const skipped = [];
  for (const [beatId, rawPath] of Object.entries(dialogueAudio)) {
    if (typeof rawPath !== "string" || !rawPath.trim()) {
      skipped.push({ beatId, reason: "Audio path must be a non-empty string." });
      continue;
    }
    const beat = beatById.get(beatId);
    if (!beat || beat.kind !== "dialogue") {
      skipped.push({ beatId, reason: "Audio was supplied for an unknown or non-dialogue beat." });
      continue;
    }
    const match = matchById.get(beatId);
    if (!match || !String(match.animationName ?? "").startsWith("occ_")) {
      skipped.push({ beatId, reason: "Dialogue audio requires a matched per-beat occurrence animation; source clips are never modified." });
      continue;
    }
    const path = rawPath.trim();
    if (!/\.(?:wav|mp3|ogg|flac)$/iu.test(path)) {
      skipped.push({ beatId, reason: "OpenBone import_audio supports WAV, MP3, OGG and FLAC dialogue files." });
      continue;
    }
    tasks.push({ beatId, characterId: beat.characterId, path, animation: match.animationName, format: path.split(".").pop().toLowerCase() });
  }
  return { tasks, skipped };
}

/**
 * Plan optional native lip-sync using OpenBone's WAV analyser.
 * lip_sync also places its sound on the animation audio track.
 */
export function planNativeLipSyncPass({ plan, matching, dialogueAudio, mouthSlots, mouthMappings, availableTools }) {
  if (!availableTools?.has?.("import_audio") || !availableTools?.has?.("lip_sync")) return [];
  if (!dialogueAudio || typeof dialogueAudio !== "object" || !mouthSlots || typeof mouthSlots !== "object") return [];
  const beatById = new Map((plan.scenes ?? []).flatMap(scene => scene.beats ?? []).map(beat => [beat.id, beat]));
  const tasks = [];
  for (const match of matching.matches ?? []) {
    const beat = beatById.get(match.beatId);
    if (!beat || beat.kind !== "dialogue") continue;
    const path = dialogueAudio[beat.id];
    const slot = mouthSlots[beat.characterId];
    if (typeof path !== "string" || !path.trim() || !/\.wav$/iu.test(path.trim()) || typeof slot !== "string" || !slot.trim()) continue;
    if (!String(match.animationName ?? "").startsWith("occ_")) continue;
    const candidateMapping = mouthMappings?.[beat.characterId];
    const shapes = ["rest", "closed", "small", "open", "wide", "round"];
    // Never let OpenBone guess attachment names: require all six explicit mappings.
    if (!candidateMapping || !shapes.every(shape => typeof candidateMapping[shape] === "string" && candidateMapping[shape].trim())) continue;
    const mapping = Object.fromEntries(shapes.map(shape => [shape, candidateMapping[shape].trim()]));
    tasks.push({ beatId: beat.id, characterId: beat.characterId, path: path.trim(), slot: slot.trim(), animation: match.animationName, mapping });
  }
  return tasks;
}
