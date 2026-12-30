const LOCOMOTION_ACTION = /\\b(?:walk|walks|walking|run|runs|running|approach|approaches|retreat|retreats)\\b|راه\\s*رفتن|دویدن|نزدیک(?:شدن)?|عقب(?:رفتن)?/iu;
const FOOT_TARGET = /(?:foot|feet|ankle|paw)/iu;

/**
 * Build a conservative plan for OpenBone's native lock_feet tool.
 * Only per-beat occurrence clips are eligible: source clips are reusable
 * assets and must never be destructively polished in place.
 */
export function planNativeFootLockPass({ plan, matching, characterRigs, bones, availableTools }) {
  if (!availableTools?.has?.("lock_feet")) return [];
  const beatById = new Map((plan.scenes ?? []).flatMap(scene => scene.beats ?? []).map(beat => [beat.id, beat]));
  const tasks = [];
  for (const match of matching.matches ?? []) {
    const beat = beatById.get(match.beatId);
    if (!beat || beat.kind !== "action" || !LOCOMOTION_ACTION.test(String(beat.content ?? ""))) continue;
    if (!String(match.animationName ?? "").startsWith("occ_")) continue;
    const rigBones = characterRigs?.[beat.characterId]?.bones ?? bones ?? [];
    const targets = rigBones.filter(bone => FOOT_TARGET.test(String(bone.name ?? "")));
    if (!targets.length) continue;
    tasks.push({
      tool: "lock_feet",
      arguments: {
        animation: match.animationName,
        bones: targets.map(bone => String(bone.id ?? bone.name)),
        fps: plan.fps ?? 30,
        // Loosen native contact detection for short retreat steps: height=1 disables
        // the default height gate, while threshold=1 accepts slower planted frames.
        threshold: 1,
        height: 1
      }
    });
  }
  return tasks;
}
