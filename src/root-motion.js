const ROOT_MOTION_NAMES = /^(?:hip|hips|pelvis|root(?:[-_ ]?motion)?)(?:[ _-]?\d+)?$/iu;

export function findRootMotionBone(bones, preferredNames = [], allowedIds = null) {
  if (!Array.isArray(bones)) return null;
  const preferred = new Set(preferredNames);
  const allowed = allowedIds ? new Set(allowedIds) : null;
  const candidates = bones.filter(bone => bone && typeof bone.id === "string" && typeof bone.name === "string" && (!allowed || allowed.has(bone.id)));
  const rank = bone => {
    const name = bone.name.normalize("NFKC").toLocaleLowerCase();
    if (!ROOT_MOTION_NAMES.test(bone.name)) return 99;
    if (/^(?:hip|hips|pelvis)(?:[ _-]?\d+)?$/u.test(name)) return preferred.has(bone.name) ? -1 : 0;
    if (/^root(?:[-_ ]?motion)?(?:[ _-]?\d+)?$/u.test(name)) return preferred.has(bone.name) ? 1 : 2;
    return 99;
  };
  return candidates
    .map(bone => ({ bone, rank: rank(bone) }))
    .filter(item => item.rank < 99)
    .sort((a, b) => a.rank - b.rank || a.bone.name.localeCompare(b.bone.name))[0]?.bone ?? null;
}

export function rootMotionOffset(previousEnd, currentStart) {
  if (!currentStart || !Number.isFinite(currentStart.x) || !Number.isFinite(currentStart.y)) {
    throw new Error("Root motion needs a measured current start position.");
  }
  if (!previousEnd) return { x: 0, y: 0 };
  if (!Number.isFinite(previousEnd.x) || !Number.isFinite(previousEnd.y)) {
    throw new Error("Root motion needs a measured previous end position.");
  }
  return {
    x: Number((previousEnd.x - currentStart.x).toFixed(6)),
    y: Number((previousEnd.y - currentStart.y).toFixed(6))
  };
}

/**
 * Make absolute root translation keys for one occurrence-specific clip.
 * Source keys are copied, not edited, so a shared source clip stays reusable.
 */
export function buildRootTranslationKeys(timelines, boneId, start, end, offset, duration) {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Root-motion clip duration must be positive.");
  const output = [];
  for (const property of ["x", "y"]) {
    const source = timelines.find(item => item.target === "bone" && item.id === boneId && item.property === property);
    const keys = (source?.keys ?? []).map(key => ({
      time: key.time,
      value: key.value + offset[property],
      curve: key.curve ?? "linear"
    }));
    const upsert = (time, value, curve = "linear") => {
      const index = keys.findIndex(key => Math.abs(key.time - time) < 1e-6);
      const next = { time, value, curve };
      if (index >= 0) keys[index] = next;
      else keys.push(next);
    };
    upsert(0, start[property] + offset[property]);
    upsert(duration, end[property] + offset[property]);
    keys.sort((a, b) => a.time - b.time);
    output.push({ target: "bone", id: boneId, property, keys });
  }
  return output;
}
