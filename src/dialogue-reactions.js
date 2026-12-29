/**
 * Generate conservative non-verbal listener beats for two-character dialogue.
 * Reactions are limited to an unoccupied listener who also speaks in the scene.
 * The spoken line can cue a measured nod or surprise; otherwise the listener
 * uses the native attentive-listening motion.
 */
function reactionForDialogue(content) {
  const line = String(content ?? "").normalize("NFKC").toLocaleLowerCase();
  if (/(?:\breally\b|\bwhat\b|\bwow\b|\bunbelievable\b|چی[؟?!]|واقعاً|باورم نمی‌شه|باورم نمیشه|عجب)/u.test(line)) {
    return "looks surprised and gasps";
  }
  if (/(?:\bno\b|\bnot at all\b|\bnever\b|\bI disagree\b|\bthat is not right\b|نه|اصلاً|هرگز|موافق نیستم|اینطور نیست)/u.test(line)) {
    return "shakes head in disagreement";
  }
  if (/(?:\byes\b|\bright\b|\bexactly\b|\bagreed\b|\bof course\b|درسته|آره|بله|موافقم|حتماً)/u.test(line)) {
    return "nods in agreement";
  }
  return "listens attentively";
}

export function createDialogueReactions({ sceneId, characters, beats }) {
  if (!Array.isArray(characters) || characters.length !== 2) return [];
  const reactions = [];
  for (const speakerBeat of beats.filter(beat => beat.kind === "dialogue")) {
    const listener = characters.find(character => character.id !== speakerBeat.characterId);
    if (!listener || !beats.some(beat => beat.kind === "dialogue" && beat.characterId === listener.id)) continue;
    const occupied = [...beats, ...reactions].some(beat =>
      beat.characterId === listener.id &&
      speakerBeat.start < beat.end - 1e-9 &&
      speakerBeat.end > beat.start + 1e-9
    );
    if (occupied) continue;
    reactions.push({
      id: `${sceneId}-reaction-${speakerBeat.id}`,
      kind: "action",
      characterId: listener.id,
      characterName: listener.name,
      characterRole: listener.role,
      content: reactionForDialogue(speakerBeat.content),
      localStart: speakerBeat.localStart,
      start: speakerBeat.start,
      duration: speakerBeat.duration,
      end: speakerBeat.end,
      generated: true,
      reactionForBeatId: speakerBeat.id
    });
  }
  return reactions;
}
