/**
 * Generate conservative non-verbal listener beats for dialogue.
 * Dyads retain their implicit listener; larger casts require explicit recipients.
 * Only unoccupied recipients who also speak in the scene may react.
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
  if (!Array.isArray(characters) || characters.length < 2) return [];
  const reactions = [];
  const byId = new Map(characters.map(character => [character.id, character]));
  for (const speakerBeat of beats.filter(beat => beat.kind === "dialogue")) {
    const requested = Array.isArray(speakerBeat.targetCharacterIds) && speakerBeat.targetCharacterIds.length
      ? speakerBeat.targetCharacterIds
      : characters.length === 2
        ? characters.filter(character => character.id !== speakerBeat.characterId).map(character => character.id)
        : [];
    const targets = [...new Set(requested)]
      .filter(id => id !== speakerBeat.characterId)
      .map(id => byId.get(id))
      .filter(Boolean);
    for (const listener of targets) {
      if (!beats.some(beat => beat.kind === "dialogue" && beat.characterId === listener.id)) continue;
      const occupied = [...beats, ...reactions].some(beat =>
        beat.characterId === listener.id &&
        speakerBeat.start < beat.end - 1e-9 &&
        speakerBeat.end > beat.start + 1e-9
      );
      if (occupied) continue;
      reactions.push({
        id: `${sceneId}-reaction-${speakerBeat.id}${characters.length === 2 ? "" : `-${listener.id}`}`,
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
  }
  return reactions;
}
