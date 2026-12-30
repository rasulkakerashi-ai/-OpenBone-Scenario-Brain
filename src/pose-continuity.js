/**
 * Measure pose differences between adjacent animation clips using OpenBone's
 * evaluated world-space skeleton, rather than guessing from source keyframes.
 */
export function normalizePoseSnapshot(value) {
  let parsed = value;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); }
    catch { throw new Error("OpenBone inspect_pose returned invalid JSON."); }
  }
  if (!Array.isArray(parsed)) throw new Error("OpenBone inspect_pose must return an array of bone poses.");
  const bones = new Map();
  for (const item of parsed) {
    if (!item || typeof item.bone !== "string" || !item.bone) continue;
    const values = [item.worldX, item.worldY, item.worldRotation, item.local?.x, item.local?.y, item.local?.rotation];
    if (!values.every(Number.isFinite)) throw new Error(`OpenBone returned invalid world/local pose for bone "${item.bone}".`);
    bones.set(item.bone, {
      x: item.worldX, y: item.worldY, rotation: item.worldRotation,
      local: { x: item.local.x, y: item.local.y, rotation: item.local.rotation }
    });
  }
  if (!bones.size) throw new Error("OpenBone inspect_pose returned no measurable bones.");
  return bones;
}

function angleDelta(a, b) {
  return Math.abs(((a - b + 180) % 360 + 360) % 360 - 180);
}

export function comparePoseSnapshots(fromValue, toValue, options = {}) {
  const maxPositionDelta = options.maxPositionDelta ?? 2.5;
  const maxRotationDelta = options.maxRotationDelta ?? 8;
  if (!Number.isFinite(maxPositionDelta) || maxPositionDelta < 0 ||
      !Number.isFinite(maxRotationDelta) || maxRotationDelta < 0) {
    throw new Error("Pose continuity tolerances must be finite non-negative numbers.");
  }
  const from = fromValue instanceof Map ? fromValue : normalizePoseSnapshot(fromValue);
  const to = toValue instanceof Map ? toValue : normalizePoseSnapshot(toValue);
  const shared = [...from.keys()].filter(name => to.has(name)).sort();
  const missingFrom = [...to.keys()].filter(name => !from.has(name)).sort();
  const missingTo = [...from.keys()].filter(name => !to.has(name)).sort();
  const bones = shared.map(name => {
    const a = from.get(name), b = to.get(name);
    const dx = b.x - a.x, dy = b.y - a.y;
    const positionDelta = Math.hypot(dx, dy);
    const rotationDelta = angleDelta(a.rotation, b.rotation);
    return { bone: name, positionDelta: Number(positionDelta.toFixed(3)), rotationDelta: Number(rotationDelta.toFixed(3)) };
  });
  const maxMeasuredPositionDelta = Math.max(0, ...bones.map(item => item.positionDelta));
  const maxMeasuredRotationDelta = Math.max(0, ...bones.map(item => item.rotationDelta));
  const outliers = bones.filter(item => item.positionDelta > maxPositionDelta || item.rotationDelta > maxRotationDelta);
  return {
    continuous: shared.length > 0 && missingFrom.length === 0 && missingTo.length === 0 && outliers.length === 0,
    comparedBones: shared.length,
    missingFrom,
    missingTo,
    maxPositionDelta: maxMeasuredPositionDelta,
    maxRotationDelta: maxMeasuredRotationDelta,
    tolerances: { maxPositionDelta, maxRotationDelta },
    outliers
  };
}

export async function measureAdjacentPoseContinuity(client, plan, matching, options = {}) {
  const available = new Set((await client.listTools()).tools.map(tool => tool.name));
  if (!available.has("inspect_pose")) {
    return { status: "unavailable", reason: "OpenBone MCP does not expose inspect_pose.", checks: [] };
  }
  const flat = plan.scenes.flatMap(scene => scene.beats);
  const byBeat = new Map(matching.matches.map(match => [match.beatId, match]));
  const tracks = new Map();
  for (const beat of flat) {
    if (!tracks.has(beat.characterId)) tracks.set(beat.characterId, []);
    tracks.get(beat.characterId).push(beat);
  }
  const checks = [];
  const overlappingPairsSkipped = [];
  for (const track of tracks.values()) {
    track.sort((a, b) => a.start - b.start || a.end - b.end);
    for (let index = 1; index < track.length; index += 1) {
    const previousBeat = track[index - 1], nextBeat = track[index];
    // Overlapping clips are concurrent layers, not a sequential handoff.
    // Comparing their endpoints creates false discontinuities and unsafe handoff clips.
    if (nextBeat.start < previousBeat.end - 1e-9) {
      overlappingPairsSkipped.push({ characterId: previousBeat.characterId, fromBeatId: previousBeat.id, toBeatId: nextBeat.id });
      continue;
    }
    const previous = byBeat.get(previousBeat.id), next = byBeat.get(nextBeat.id);
    if (!previous || !next) continue;
    // OpenBone inspect_pose currently evaluates animations as looping; sample just before the exact duration
    // so the end pose is not wrapped back to the first frame.
    const endTime = Math.max(0, previous.animationDuration - (options.endEpsilon ?? 0.0001));
    const [fromText, toText] = await Promise.all([
      client.callTool({ name: "inspect_pose", arguments: { animation: previous.animationName, time: endTime, ...(options.bonesByCharacter?.[previousBeat.characterId] ? { bones: options.bonesByCharacter[previousBeat.characterId] } : {}) } }),
      client.callTool({ name: "inspect_pose", arguments: { animation: next.animationName, time: 0, ...(options.bonesByCharacter?.[nextBeat.characterId] ? { bones: options.bonesByCharacter[nextBeat.characterId] } : {}) } })
    ]);
    const from = normalizePoseSnapshot(fromText.content?.filter(item => item.type === "text").map(item => item.text).join("\n") ?? "");
    const to = normalizePoseSnapshot(toText.content?.filter(item => item.type === "text").map(item => item.text).join("\n") ?? "");
    checks.push({
      characterId: previousBeat.characterId,
      fromBeatId: previousBeat.id,
      toBeatId: nextBeat.id,
      fromAnimation: previous.animationName,
      toAnimation: next.animationName,
      ...comparePoseSnapshots(from, to, options)
    });
    }
  }
  return {
    status: "measured",
    checkedTransitions: checks.length,
    overlappingPairsSkipped: overlappingPairsSkipped.length,
    skippedOverlaps: overlappingPairsSkipped,
    continuousTransitions: checks.filter(item => item.continuous).length,
    discontinuousTransitions: checks.filter(item => !item.continuous).length,
    checks
  };
}

