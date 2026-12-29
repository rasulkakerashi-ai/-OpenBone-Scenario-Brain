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

export function buildPoseHandoff(previous, next, duration = 0.16) {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Pose handoff duration must be positive.");
  const bones = [...previous.keys()].filter(name => next.has(name)).sort().map(name => {
    const from = previous.get(name).local;
    const target = next.get(name).local;
    const rotationDelta = ((target.rotation - from.rotation + 180) % 360 + 360) % 360 - 180;
    const to = { ...target, rotation: from.rotation + rotationDelta };
    return { bone: name, from, to };
  });
  if (!bones.length) return null;
  const changed = bones.some(item => Math.abs(item.from.x - item.to.x) > 0.001 ||
    Math.abs(item.from.y - item.to.y) > 0.001 ||
    Math.abs(((item.from.rotation - item.to.rotation + 180) % 360 + 360) % 360 - 180) > 0.001);
  return changed ? { duration, bones } : null;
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
    const handoff = buildPoseHandoff(from, to, options.handoffDuration ?? 0.16);
    if (handoff && options.boneIdsByCharacter?.[previousBeat.characterId]) {
      const ids = options.boneIdsByCharacter[previousBeat.characterId];
      handoff.bones = handoff.bones.map(item => ({ ...item, id: ids[item.bone] ?? item.bone }));
    }
    checks.push({
      characterId: previousBeat.characterId,
      fromBeatId: previousBeat.id,
      toBeatId: nextBeat.id,
      fromAnimation: previous.animationName,
      toAnimation: next.animationName,
      handoff,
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

export function verifyPoseHandoff(startValue, endValue, handoff, tolerance = 0.15) {
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error("Pose handoff verification tolerance must be non-negative.");
  const start = startValue instanceof Map ? startValue : normalizePoseSnapshot(startValue);
  const end = endValue instanceof Map ? endValue : normalizePoseSnapshot(endValue);
  const checks = handoff.bones.map(item => {
    const actualStart = start.get(item.bone)?.local;
    const actualEnd = end.get(item.bone)?.local;
    if (!actualStart || !actualEnd) return { bone: item.bone, valid: false, reason: "bone missing from measured handoff" };
    const startError = Math.max(
      Math.abs(actualStart.x - item.from.x),
      Math.abs(actualStart.y - item.from.y),
      angleDelta(actualStart.rotation, item.from.rotation)
    );
    const endError = Math.max(
      Math.abs(actualEnd.x - item.to.x),
      Math.abs(actualEnd.y - item.to.y),
      angleDelta(actualEnd.rotation, item.to.rotation)
    );
    return {
      bone: item.bone,
      valid: startError <= tolerance && endError <= tolerance,
      startError: Number(startError.toFixed(4)),
      endError: Number(endError.toFixed(4))
    };
  });
  return {
    valid: checks.length === handoff.bones.length && checks.every(item => item.valid),
    checkedBones: checks.length,
    tolerance,
    maxStartError: Math.max(0, ...checks.map(item => item.startError ?? Infinity)),
    maxEndError: Math.max(0, ...checks.map(item => item.endError ?? Infinity)),
    checks
  };
}
