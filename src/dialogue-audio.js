/**
 * Plan optional dialogue lip-sync using OpenBone's native WAV analyser.
 * A caller must explicitly supply a recording per dialogue beat and the
 * mouth slot for that beat's character. Source clips are never modified:
 * the builder targets the per-beat occurrence animation.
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
    const mapping = candidateMapping && shapes.every(shape => typeof candidateMapping[shape] === "string" && candidateMapping[shape].trim())
      ? Object.fromEntries(shapes.map(shape => [shape, candidateMapping[shape].trim()]))
      : undefined;
    tasks.push({
      beatId: beat.id,
      characterId: beat.characterId,
      path: path.trim(),
      slot: slot.trim(),
      animation: match.animationName,
      ...(mapping && typeof mapping === "object" ? { mapping } : {})
    });
  }
  return tasks;
}
