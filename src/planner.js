const DEFAULT_DURATION = { action: 2, dialogue: 3 };

export function compileScenario(parsed, options = {}) {
  const fps = options.fps ?? 24;
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) {
    throw new Error("FPS must be an integer between 1 and 120.");
  }

  const characters = new Map(parsed.characters.map(character => [character.id, character]));
  let sceneCursor = 0;
  const scenes = parsed.scenes.map(scene => {
    const sceneStart = sceneCursor;
    let localCursor = 0;
    const beats = scene.beats.map((beat, index) => {
      const character = characters.get(beat.characterId);
      if (!character) throw new Error(`Unknown character id "${beat.characterId}".`);
      const duration = beat.duration ?? DEFAULT_DURATION[beat.kind];
      const start = sceneStart + localCursor;
      const end = start + duration;
      const planned = {
        id: `${scene.id}-beat-${index + 1}`,
        kind: beat.kind,
        characterId: character.id,
        characterName: character.name,
        characterRole: character.role,
        content: beat.content,
        localStart: Number(localCursor.toFixed(3)),
        start: Number(start.toFixed(3)),
        duration,
        end: Number(end.toFixed(3))
      };
      localCursor += duration;
      return planned;
    });
    sceneCursor += localCursor;
    return {
      id: scene.id,
      title: scene.title,
      start: Number(sceneStart.toFixed(3)),
      end: Number(sceneCursor.toFixed(3)),
      duration: Number(localCursor.toFixed(3)),
      beats
    };
  });

  return {
    planVersion: 1,
    status: "plan-only",
    engine: "OpenBone",
    title: parsed.title,
    fps,
    duration: Number(sceneCursor.toFixed(3)),
    characters: parsed.characters,
    scenes,
    nextStep: "Execute this plan through the OpenBone MCP server after a compatible character rig is available."
  };
}
