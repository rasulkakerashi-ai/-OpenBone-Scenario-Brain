/**
 * Conservative, capability-first profile for an arbitrary OpenBone document.
 * This module describes observed native structure; it does not author motion,
 * infer species, or treat name matches as confirmed anatomical mappings.
 */

const ACTION_HINTS = [
  ["walk", /\bwalk(?:ing)?\b|راه\s*رفتن/iu],
  ["run", /\brun(?:ning)?\b|دویدن/iu],
  ["jump", /\bjump(?:ing)?\b|پرش/iu],
  ["idle", /\bidle\b|ایستادن/iu],
  ["talk", /\b(?:talk|speak|dialogue)\b|صحبت/iu],
  ["turn", /\bturn(?:ing)?\b/iu],
  ["gesture", /\b(?:wave|point|gesture)\b/iu]
];

const HINT_PATTERNS = {
  left: /(?:^|[^a-z])left(?:$|[^a-z])|(?:^|[_-])l(?:$|[_-])/iu,
  right: /(?:^|[^a-z])right(?:$|[^a-z])|(?:^|[_-])r(?:$|[_-])/iu,
  upperLimb: /arm|shoulder|elbow|wrist|hand|wing/iu,
  lowerLimb: /leg|thigh|shin|knee|ankle|foot|feet|paw|hoof/iu,
  torso: /torso|spine|chest|body|pelvis|hip/iu,
  head: /head|neck|skull/iu,
  tail: /tail/iu,
  support: /foot|feet|paw|hoof|wheel|support|ground/iu
};

function array(value) { return Array.isArray(value) ? value : []; }
function label(value) { return String(value ?? ""); }
function normalizedId(value) { return value == null ? null : String(value); }

function skeletonOf(document) {
  return document?.skeleton && typeof document.skeleton === "object" ? document.skeleton : document ?? {};
}

function timelineTargets(animation) {
  return array(animation?.timelines).map(timeline => ({
    type: timeline?.type ?? timeline?.targetType ?? null,
    target: normalizedId(timeline?.bone ?? timeline?.slot ?? timeline?.target ?? timeline?.id),
    keyCount: array(timeline?.keys).length
  }));
}

function collectConstraints(skeleton) {
  const values = [];
  for (const [key, value] of Object.entries(skeleton ?? {})) {
    if (!/constraint/iu.test(key)) continue;
    if (Array.isArray(value)) {
      for (const item of value) values.push({ collection: key, type: item?.type ?? null, name: item?.name ?? null, bones: array(item?.bones), target: item?.target ?? item?.targetBone ?? null });
    }
  }
  return values;
}

function boneDepths(bones) {
  const byId = new Map(bones.map(b => [normalizedId(b?.id), b]));
  return bones.map(bone => {
    let parent = normalizedId(bone?.parent), depth = 0;
    const seen = new Set([normalizedId(bone?.id)]);
    while (parent && byId.has(parent) && !seen.has(parent)) {
      seen.add(parent); depth++; parent = normalizedId(byId.get(parent)?.parent);
    }
    return { id: normalizedId(bone?.id), depth, parent: normalizedId(bone?.parent) };
  });
}

function collectNameHints(bones) {
  return bones.map(bone => {
    const name = label(bone?.name);
    const hints = Object.entries(HINT_PATTERNS).filter(([, pattern]) => pattern.test(name)).map(([key]) => key);
    return { id: normalizedId(bone?.id), name, hints, confidence: hints.length ? "name-hint-only" : "unknown" };
  });
}

export function profileOpenBoneCharacter(document = {}, animationsInput, validation = null) {
  const skeleton = skeletonOf(document);
  const bones = array(skeleton?.bones);
  const slots = array(skeleton?.slots);
  const skins = array(skeleton?.skins ?? document?.skins);
  const animationSection = animationsInput ?? document?.animations;
  const animations = array(Array.isArray(animationSection) ? animationSection : animationSection?.animations);
  const depths = boneDepths(bones);
  const roots = bones.filter(bone => !bone?.parent || !bones.some(candidate => normalizedId(candidate?.id) === normalizedId(bone.parent)));
  const constraints = collectConstraints(skeleton);
  const hints = collectNameHints(bones);
  const animationInventory = animations.map(animation => {
    const name = label(animation?.name);
    const targets = timelineTargets(animation);
    const lowerName = name.toLocaleLowerCase();
    return {
      id: normalizedId(animation?.id),
      name,
      duration: Number.isFinite(animation?.duration) ? animation.duration : null,
      timelineCount: targets.length,
      keyedTimelineCount: targets.filter(target => target.keyCount > 0).length,
      targets,
      actionHints: ACTION_HINTS.filter(([, pattern]) => pattern.test(lowerName)).map(([action]) => action)
    };
  });
  const supportHints = hints.filter(item => item.hints.includes("support"));
  const limbs = hints.filter(item => item.hints.some(hint => ["upperLimb","lowerLimb"].includes(hint)));

  return {
    profileVersion: 1,
    status: "observed-structure-only",
    species: "not-inferred",
    counts: {
      bones: bones.length,
      slots: slots.length,
      skins: skins.length,
      animations: animations.length,
      constraints: constraints.length
    },
    topology: {
      rootBoneIds: roots.map(bone => normalizedId(bone?.id)),
      maxHierarchyDepth: Math.max(0, ...depths.map(item => item.depth)),
      bones: depths
    },
    anatomicalNameHints: hints,
    candidateLimbBones: limbs,
    candidateSupportBones: supportHints,
    constraints,
    nativeAnimations: animationInventory,
    actionCoverage: Object.fromEntries(ACTION_HINTS.map(([action]) => [
      action, animationInventory.filter(animation => animation.actionHints.includes(action)).map(animation => animation.name)
    ])),
    validation: validation ?? null,
    safety: {
      nameHintsAreNotConfirmedMappings: true,
      noMotionWasAuthored: true,
      videoTrackerCompatibility: "not-established-by-document-inspection",
      retargetCompatibility: "requires-explicit-source-target-review-and-rendered-preview"
    }
  };
}
