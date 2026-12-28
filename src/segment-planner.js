/**
 * Split a compiled story into render-sized chunks without cutting an action or
 * dialogue beat in half. Global timestamps and source scene/beat IDs survive.
 * The continuity contract deliberately carries identity and ordering only;
 * it never invents screen positions or poses that the animation engine has
 * not measured.
 */
export function segmentScenarioPlan(plan, options = {}) {
  if (plan?.hasOverlaps || plan?.scenes?.some(scene => scene.beats?.some((beat, index, beats) =>
    beats.slice(0, index).some(other => beat.start < other.end - 1e-9 && beat.end > other.start + 1e-9)
  ))) {
    throw new Error("This scenario contains simultaneous beats. Segmentation currently requires a multi-layer renderer and will not flatten overlapping actions into a false sequential timeline.");
  }
  const maxDuration = options.maxDuration ?? 20;
  const maxBeats = options.maxBeats ?? 12;
  if (!Number.isFinite(maxDuration) || maxDuration <= 0 || maxDuration > 3600) {
    throw new Error("Maximum segment duration must be greater than 0 and no more than 3600 seconds.");
  }
  if (!Number.isInteger(maxBeats) || maxBeats < 1 || maxBeats > 500) {
    throw new Error("Maximum beats per segment must be an integer between 1 and 500.");
  }
  if (!plan || !Array.isArray(plan.scenes) || !Array.isArray(plan.characters)) {
    throw new Error("A compiled scenario plan is required.");
  }

  const sourceBeats = plan.scenes.flatMap(scene =>
    scene.beats.map(beat => ({ ...beat, sourceSceneId: scene.id, sourceSceneTitle: scene.title }))
  );
  if (!sourceBeats.length) throw new Error("Cannot segment a scenario with no beats.");

  const chunks = [];
  let current = [];
  let duration = 0;
  const flush = () => {
    if (!current.length) return;
    chunks.push({ beats: current, duration });
    current = [];
    duration = 0;
  };

  for (const beat of sourceBeats) {
    if (!Number.isFinite(beat.duration) || beat.duration <= 0) {
      throw new Error(`Beat "${beat.id}" has no valid duration.`);
    }
    if (beat.duration > maxDuration) {
      throw new Error(`Beat "${beat.id}" lasts ${beat.duration}s, longer than the ${maxDuration}s segment limit. Shorten or explicitly split this beat in the source scenario.`);
    }
    if (current.length && (duration + beat.duration > maxDuration || current.length >= maxBeats)) flush();
    current.push(beat);
    duration += beat.duration;
  }
  flush();

  const segments = chunks.map((chunk, index) => {
    const start = chunk.beats[0].start;
    const end = chunk.beats.at(-1).end;
    const sceneGroups = [];
    for (const beat of chunk.beats) {
      let scene = sceneGroups.at(-1);
      if (!scene || scene.sourceSceneId !== beat.sourceSceneId) {
        scene = {
          id: `${beat.sourceSceneId}-segment-${index + 1}`,
          sourceSceneId: beat.sourceSceneId,
          title: beat.sourceSceneTitle,
          start: beat.start,
          end: beat.end,
          beats: []
        };
        sceneGroups.push(scene);
      }
      scene.beats.push({
        ...beat,
        segmentStart: Number((beat.start - start).toFixed(3)),
        segmentEnd: Number((beat.end - start).toFixed(3))
      });
      scene.end = beat.end;
    }
    const characterIds = [...new Set(chunk.beats.map(beat => beat.characterId))];
    return {
      id: `segment-${String(index + 1).padStart(3, "0")}`,
      index: index + 1,
      count: chunks.length,
      title: sceneGroups.map(scene => scene.title).filter((title, i, all) => all.indexOf(title) === i).join(" / "),
      sourceStart: start,
      sourceEnd: end,
      duration: Number(chunk.duration.toFixed(3)),
      characters: characterIds,
      scenes: sceneGroups.map(scene => ({
        ...scene,
        start: Number((scene.start - start).toFixed(3)),
        end: Number((scene.end - start).toFixed(3))
      })),
      continuity: {
        previousSegment: index ? `segment-${String(index).padStart(3, "0")}` : null,
        nextSegment: index < chunks.length - 1 ? `segment-${String(index + 2).padStart(3, "0")}` : null,
        declaredCharacterIds: plan.characters.map(character => character.id),
        note: "Character identity and story order are preserved. Pose, screen position and camera continuity require engine-side measurements and are not fabricated by this planner."
      }
    };
  });

  return {
    segmentPlanVersion: 1,
    status: "segmented-plan-only",
    title: plan.title,
    fps: plan.fps,
    totalDuration: plan.duration,
    segmentCount: segments.length,
    limits: { maxDuration, maxBeats },
    characters: plan.characters,
    segments,
    nextStep: "Render each segment in OpenBone, then verify measured pose/camera continuity before joining the outputs."
  };
}


/** Convert one manifest entry into a normal, time-zero-based plan for OpenBone. */
export function buildSegmentRenderPlan(plan, segment) {
  if (!plan || !Array.isArray(plan.characters) || !segment || !Array.isArray(segment.scenes)) {
    throw new Error("A compiled plan and one valid segment are required.");
  }
  const active = new Set(segment.characters ?? []);
  const characters = plan.characters.filter(character => active.has(character.id));
  const scenes = segment.scenes.map(scene => {
    const beats = scene.beats.map(beat => {
      const { segmentStart, segmentEnd, sourceSceneId, sourceSceneTitle, ...source } = beat;
      return {
        ...source,
        localStart: segmentStart,
        start: segmentStart,
        end: segmentEnd
      };
    });
    return {
      id: scene.id,
      title: scene.title,
      start: scene.start,
      end: scene.end,
      duration: Number((scene.end - scene.start).toFixed(3)),
      beats
    };
  });
  return {
    ...plan,
    status: "segment-render-plan",
    title: plan.title + " — " + segment.id,
    duration: segment.duration,
    characters,
    scenes,
    sourceSegment: {
      id: segment.id,
      index: segment.index,
      count: segment.count,
      sourceStart: segment.sourceStart,
      sourceEnd: segment.sourceEnd
    }
  };
}
