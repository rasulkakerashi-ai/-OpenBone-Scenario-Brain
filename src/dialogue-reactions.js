/**
 * Generate conservative listener beats for two-character dialogue scenes.
 * A listener is only added when they also have a dialogue line in the scene
 * and have no overlapping beat of their own. Larger casts need explicit staging.
 */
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
      content: "listens attentively",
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
