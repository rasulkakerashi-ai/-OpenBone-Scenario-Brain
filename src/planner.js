import { createDialogueReactions } from "./dialogue-reactions.js";

const DEFAULT_DURATION = { action: 2, dialogue: 3 };

export function compileScenario(parsed, options = {}) {
  const fps = options.fps ?? 24;
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) {
    throw new Error("FPS must be an integer between 1 and 120.");
  }

  const characters = new Map(parsed.characters.map(character => [character.id, character]));
  let sceneCursor = 0;
  let hasOverlaps = false;
  const scenes = parsed.scenes.map(scene => {
    const sceneStart = sceneCursor;
    let localCursor = 0;
    const scheduled = [];
    const beats = scene.beats.map((beat, index) => {
      const character = characters.get(beat.characterId);
      if (!character) throw new Error(`Unknown character id "${beat.characterId}".`);
      const duration = beat.duration ?? DEFAULT_DURATION[beat.kind];
      if (!Number.isFinite(duration) || duration <= 0 || duration > 3600) throw new Error(`Beat ${index + 1} has an invalid duration.`);
      const localStart = beat.at ?? localCursor;
      if (!Number.isFinite(localStart) || localStart < 0 || localStart > 3600) throw new Error(`Beat ${index + 1} has an invalid scene-local start time.`);
      const localEnd = localStart + duration;
      if (scheduled.some(item => localStart < item.end - 1e-9 && localEnd > item.start + 1e-9)) hasOverlaps = true;
      scheduled.push({ start: localStart, end: localEnd, characterId: character.id });
      const start = sceneStart + localStart;
      const end = sceneStart + localEnd;
      localCursor = Math.max(localCursor, localEnd);
      const planned = {
        id: `${scene.id}-beat-${index + 1}`,
        kind: beat.kind,
        characterId: character.id,
        characterName: character.name,
        characterRole: character.role,
        content: beat.content,
        localStart: Number(localStart.toFixed(3)),
        start: Number(start.toFixed(3)),
        duration,
        end: Number(end.toFixed(3)),
        ...(beat.at === undefined ? {} : { scheduledAt: Number(beat.at.toFixed(3)) }),
        ...(beat.targetCharacterIds === undefined ? {} : { targetCharacterIds: beat.targetCharacterIds })
      };
      return planned;
    });
    const reactions = options.autoDialogueReactions === false ? [] : createDialogueReactions({
      sceneId: scene.id, characters: parsed.characters, beats
    });
    if (reactions.length) hasOverlaps = true;
    const allBeats = [...beats, ...reactions];
    sceneCursor += localCursor;
    const tracks = parsed.characters
      .map(character => {
        const trackBeats = allBeats
          .filter(beat => beat.characterId === character.id)
          .sort((a, b) => a.start - b.start || a.end - b.end);
        if (!trackBeats.length) return null;
        return {
          characterId: character.id,
          characterName: character.name,
          start: trackBeats[0].start,
          end: Math.max(...trackBeats.map(beat => beat.end)),
          beats: trackBeats
        };
      })
      .filter(Boolean);
    return {
      id: scene.id,
      title: scene.title,
      start: Number(sceneStart.toFixed(3)),
      end: Number(sceneCursor.toFixed(3)),
      duration: Number(localCursor.toFixed(3)),
      tracks,
      beats: allBeats
    };
  });

  return {
    planVersion: 2,
    status: "plan-only",
    engine: "OpenBone",
    title: parsed.title,
    fps,
    duration: Number(sceneCursor.toFixed(3)),
    hasOverlaps,
    scheduling: hasOverlaps ? "scene-local-overlap" : "sequential",
    characters: parsed.characters,
    scenes,
    nextStep: hasOverlaps
      ? "This plan contains simultaneous beats. Use a multi-layer OpenBone executor; the sequential executor must not be used."
      : "Execute this plan through the OpenBone MCP server after a compatible character rig is available."
  };
}
