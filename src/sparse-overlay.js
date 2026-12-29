const DEFAULT_GROUPS = Object.freeze(["head", "torso", "arms", "forearms", "hands", "eyes", "jaw"]);
const ALLOWED_PROPERTIES = new Set(["x", "y", "rotation"]);

function normalize(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase()
    .replace(/[\\u064A]/gu, "ی").replace(/[\\u0643]/gu, "ک")
    .replace(/[_-]+/gu, " ").replace(/\\s+/gu, " ").trim();
}

function boneGroup(name) {
  const value = normalize(name);
  if (/jaw|mouth|چانه|فک/u.test(value)) return "jaw";
  if (/(?:^| )(?:eye|eyes|pupil|iris)(?: |$)|چشم/u.test(value)) return "eyes";
  if (/forearm|lower arm|ساعد/u.test(value)) return "forearms";
  if (/hand|wrist|دست/u.test(value) && !/upper|arm/u.test(value)) return "hands";
  if (/upper arm|arm|بازو/u.test(value)) return "arms";
  if (/head|سر/u.test(value)) return "head";
  if (/torso|chest|spine|body|سینه|تنه/u.test(value)) return "torso";
  if (/thigh|shin|calf|leg|foot|ankle|paw|ران|ساق/u.test(value)) return "legs";
  if (/hip|pelvis|root|لگن/u.test(value)) return "root";
  return "other";
}

/**
 * Convert a procedural motion's absolute setup-relative keys into a sparse
 * OpenBone additive overlay. Only explicitly allowed upper-body groups are
 * copied; every key is converted to a delta from the bone's setup property.
 *
 * This is a planner only: callers must create an OpenBone state-machine layer
 * with blend:"add" and apply the returned keys to that layer's state animation.
 */
export function planSparseAdditiveOverlay({
  motion,
  bones,
  allowedGroups = DEFAULT_GROUPS,
  maxTracks = 24
} = {}) {
  if (!motion || !Array.isArray(motion.timelines) || !Array.isArray(bones)) {
    return { status: "skipped", reason: "A motion and a bone list are required.", tracks: [], selectedBones: [], skippedTracks: [] };
  }
  const allowed = new Set(allowedGroups);
  const boneById = new Map(bones.filter(bone => bone && bone.id != null).map(bone => [String(bone.id), bone]));
  const tracks = [];
  const selectedBones = new Set();
  const skippedTracks = [];

  for (const timeline of motion.timelines) {
    const bone = boneById.get(String(timeline?.boneId ?? ""));
    if (!bone) {
      skippedTracks.push({ boneId: timeline?.boneId ?? null, reason: "unknown-bone" });
      continue;
    }
    const group = boneGroup(bone.name);
    if (!allowed.has(group)) {
      skippedTracks.push({ boneId: bone.id, group, reason: "group-not-allowed" });
      continue;
    }
    if (!ALLOWED_PROPERTIES.has(timeline.property)) {
      skippedTracks.push({ boneId: bone.id, property: timeline.property, reason: "property-not-supported" });
      continue;
    }
    const setupValue = Number(bone[timeline.property]);
    if (!Number.isFinite(setupValue)) {
      skippedTracks.push({ boneId: bone.id, property: timeline.property, reason: "missing-setup-value" });
      continue;
    }
    if (!Array.isArray(timeline.keys) || timeline.keys.length < 2) {
      skippedTracks.push({ boneId: bone.id, property: timeline.property, reason: "insufficient-keys" });
      continue;
    }

    let previousTime = -Infinity;
    const keys = [];
    let valid = true;
    for (const key of timeline.keys) {
      const time = Number(key?.time);
      const value = Number(key?.value);
      if (!Number.isFinite(time) || !Number.isFinite(value) || time < 0 ||
          time > Number(motion.duration) + 1e-8 || time <= previousTime) {
        valid = false;
        break;
      }
      previousTime = time;
      keys.push({
        time,
        value: Number((value - setupValue).toFixed(5)),
        curve: key.curve ?? "linear"
      });
    }
    if (!valid) {
      skippedTracks.push({ boneId: bone.id, property: timeline.property, reason: "invalid-key-timing-or-value" });
      continue;
    }
    tracks.push({ boneId: bone.id, group, property: timeline.property, setupValue, keys });
    selectedBones.add(String(bone.id));
  }

  if (tracks.length > maxTracks) {
    return {
      status: "skipped",
      reason: "Overlay exceeds the configured sparse-track limit.",
      tracks: [],
      selectedBones: [],
      skippedTracks: [...skippedTracks, { reason: "track-limit-exceeded", count: tracks.length, maxTracks }]
    };
  }
  return {
    status: tracks.length ? "planned" : "skipped",
    reason: tracks.length ? null : "No safe upper-body tracks were available.",
    motionType: motion.type ?? null,
    duration: Number(motion.duration) || 0,
    blend: "add",
    tracks,
    selectedBones: [...selectedBones],
    skippedTracks
  };
}

export { DEFAULT_GROUPS as DEFAULT_ADDITIVE_OVERLAY_GROUPS };
