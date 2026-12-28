const DEFAULT_DURATION = { action: 2, dialogue: 3 };

export function compileScenario(parsed, options = {}) {
  const fps = options.fps ?? 24;
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) {
    throw new Error("FPS must be an integer between 1 and 120.");
  }

  const characters = new Map(parsed.characters.map(character => [character.id, character]));
  const scenes = parsed.scenes.map(scene => {
    let cursor = 0;
    const beats = scene.beats.map((beat, index) => {
      const character = characters.get(beat.characterId);
      if (!character) throw new Error(`Unknown character id "${beat.characterId}".`);
      const duration = beat.duration ?? DEFAULT_DURATION[beat.kind];
      const planned = {
        id: `${scene.id}-beat-${index + 1}`,
        kind: beat.kind,
        characterId: character.id,
        characterName: character.name,
        characterRole: character.role,
        content: beat.content,
        start: Number(cursor.toFixed(3)),
        duration,
        end: Number((cursor + duration).toFixed(3))
      };
      cursor += duration;
      return planned;
    });
    return { id: scene.id, title: scene.title, duration: Number(cursor.toFixed(3)), beats };
  });

  return {
    planVersion: 1,
    status: "plan-only",
    engine: "OpenBone",
    title: parsed.title,
    fps,
    duration: Number(scenes.reduce((sum, scene) => sum + scene.duration, 0).toFixed(3)),
    characters: parsed.characters,
    scenes,
    nextStep: "Execute this plan through the OpenBone MCP server after a compatible character rig is available."
  };
}
