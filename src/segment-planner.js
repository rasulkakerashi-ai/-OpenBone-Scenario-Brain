/**
 * Split a compiled story into render-sized chunks without cutting an action or
 * dialogue beat in half. Cross-character overlaps stay together in the same
 * segment so OpenBone can render them on independent character layers.
 */
export function segmentScenarioPlan(plan, options = {}) {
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
  ).sort((a, b) => a.start - b.start || a.end - b.end || a.characterId.localeCompare(b.characterId));
  if (!sourceBeats.length) throw new Error("Cannot segment a scenario with no beats.");

  for (let i = 0; i < sourceBeats.length; i += 1) {
    const beat = sourceBeats[i];
    if (!Number.isFinite(beat.start) || !Number.isFinite(beat.end) || beat.end <= beat.start ||
        !Number.isFinite(beat.duration) || beat.duration <= 0) {
      throw new Error(`Beat "${beat.id}" has no valid timeline interval.`);
    }
    if (beat.duration > maxDuration) {
      throw new Error(`Beat "${beat.id}" lasts ${beat.duration}s, longer than the ${maxDuration}s segment limit. Shorten or explicitly split this beat in the source scenario.`);
    }
    for (let j = 0; j < i; j += 1) {
      const other = sourceBeats[j];
      if (beat.start < other.end - 1e-9 && beat.end > other.start + 1e-9 &&
          beat.characterId === other.characterId) {
        throw new Error(`Simultaneous beats "${other.id}" and "${beat.id}" overlap on the same character. OpenBone's multi-layer renderer requires overlapping beats to belong to different characters.`);
      }
    }
  }

  const chunks = [];
  let current = [];
  let segmentStart = null;
  let segmentEnd = null;
  const flush = () => {
    if (!current.length) return;
    chunks.push({
      beats: current,
      start: segmentStart,
      end: segmentEnd,
      duration: Number((segmentEnd - segmentStart).toFixed(3))
    });
    current = [];
    segmentStart = null;
    segmentEnd = null;
  };

  for (const beat of sourceBeats) {
    if (!current.length) {
      current = [beat];
      segmentStart = beat.start;
      segmentEnd = beat.end;
      continue;
    }
    const overlapsCurrent = beat.start < segmentEnd - 1e-9;
    const candidateEnd = Math.max(segmentEnd, beat.end);
    const candidateDuration = candidateEnd - segmentStart;
    const exceedsDuration = candidateDuration > maxDuration + 1e-9;
    const exceedsBeats = current.length >= maxBeats;

    if (exceedsDuration && overlapsCurrent) {
      throw new Error(`Overlapping beat cluster ending at "${beat.id}" spans ${candidateDuration}s, longer than the ${maxDuration}s segment limit. Shorten or split the overlapping actions.`);
    }
    if ((exceedsDuration || exceedsBeats) && !overlapsCurrent) {
      flush();
      current = [beat];
      segmentStart = beat.start;
      segmentEnd = beat.end;
      continue;
    }
    // A simultaneous cluster is atomic: it may exceed maxBeats, but never
    // maxDuration, because splitting it would destroy the intended acting.
    current.push(beat);
    segmentEnd = candidateEnd;
  }
  flush();

  const segments = chunks.map((chunk, index) => {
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
        segmentStart: Number((beat.start - chunk.start).toFixed(3)),
        segmentEnd: Number((beat.end - chunk.start).toFixed(3))
      });
      scene.start = Math.min(scene.start, beat.start);
      scene.end = Math.max(scene.end, beat.end);
    }
    const characterIds = [...new Set(chunk.beats.map(beat => beat.characterId))];
    return {
      id: `segment-${String(index + 1).padStart(3, "0")}`,
      index: index + 1,
      count: chunks.length,
      title: sceneGroups.map(scene => scene.title).filter((title, i, all) => all.indexOf(title) === i).join(" / "),
      sourceStart: chunk.start,
      sourceEnd: chunk.end,
      duration: chunk.duration,
      characters: characterIds,
      scenes: sceneGroups.map(scene => ({
        ...scene,
        start: Number((scene.start - chunk.start).toFixed(3)),
        end: Number((scene.end - chunk.start).toFixed(3))
      })),
      continuity: {
        previousSegment: index ? `segment-${String(index).padStart(3, "0")}` : null,
        nextSegment: index < chunks.length - 1 ? `segment-${String(index + 2).padStart(3, "0")}` : null,
        declaredCharacterIds: plan.characters.map(character => character.id),
        note: "Cross-character overlaps remain simultaneous inside each segment. Character identity, global timing and source scene/beat IDs are preserved; measured root positions are carried between segments. Screen position and camera continuity are not fabricated by the planner."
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
    nextStep: "Render each segment with OpenBone's per-character layers, then verify measured root and pose continuity before joining the outputs."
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
  const segmentBeats = scenes.flatMap(scene => scene.beats);
  const hasOverlaps = segmentBeats.some((beat, index) => segmentBeats.slice(0, index).some(other =>
    beat.characterId !== other.characterId &&
    beat.start < other.end - 1e-9 &&
    beat.end > other.start + 1e-9
  ));
  return {
    ...plan,
    status: "segment-render-plan",
    title: plan.title + " — " + segment.id,
    duration: segment.duration,
    characters,
    scenes,
    hasOverlaps,
    sourceSegment: {
      id: segment.id,
      index: segment.index,
      count: segment.count,
      sourceStart: segment.sourceStart,
      sourceEnd: segment.sourceEnd
    }
  };
}
