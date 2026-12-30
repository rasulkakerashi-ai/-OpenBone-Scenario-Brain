import { toolText } from "./openbone-client.js";

function parseResult(result, label) {
  const text = toolText(result);
  try { return JSON.parse(text); }
  catch { return { message: text, label }; }
}

async function call(client, name, args) {
  return parseResult(await client.callTool({ name, arguments: args }), name);
}

const PARTS = new Set([
  "leftUpperArm","leftForearm","leftHand","rightUpperArm","rightForearm","rightHand",
  "leftThigh","leftShin","leftFoot","rightThigh","rightShin","rightFoot",
  "spine","neck","head","hips","leftWrist","rightWrist","leftAnkle","rightAnkle"
]);

/**
 * Apply a previously captured OpenBone/MediaPipe pose track to a side-view rig,
 * then run native cleanup and produce an OpenBone GIF for visual review.
 * This never edits the source .obone file outside the already-open project;
 * callers should open a temporary copy before invoking it.
 */
export async function applyNativeMotionCapture(client, options = {}) {
  const trackPath = String(options.trackPath ?? "").trim();
  const animation = String(options.animation ?? "native_motion_capture").trim();
  const out = String(options.out ?? "native-motion-capture-preview.gif").trim();
  if (!trackPath) throw new Error("A saved .pose.json track from animate_from_video is required.");
  if (!animation) throw new Error("An animation name is required.");
  if (!out) throw new Error("A GIF output path is required.");

  const tools = await client.listTools();
  const available = new Set((tools.tools ?? []).map(tool => tool.name));
  for (const name of ["animate_from_pose_track","smooth_keys","lock_feet","inspect_pose","render_gif"]) {
    if (!available.has(name)) throw new Error(`OpenBone MCP is missing native motion tool: ${name}`);
  }

  const bones = Array.isArray(options.bones) ? options.bones : [];
  const mapping = {};
  for (const [boneName, part] of Object.entries(options.mapping ?? {})) {
    if (!PARTS.has(part)) throw new Error(`Unsupported OpenBone pose-track body part "${part}" for bone "${boneName}".`);
    mapping[boneName] = part;
  }
  if (!Object.keys(mapping).length && bones.length) {
    const aliases = [
      [/left[-_ ]?upper[-_ ]?arm/iu,"leftUpperArm"],[/left[-_ ]?forearm/iu,"leftForearm"],[/left[-_ ]?hand/iu,"leftHand"],
      [/right[-_ ]?upper[-_ ]?arm/iu,"rightUpperArm"],[/right[-_ ]?forearm/iu,"rightForearm"],[/right[-_ ]?hand/iu,"rightHand"],
      [/left[-_ ]?thigh/iu,"leftThigh"],[/left[-_ ]?shin/iu,"leftShin"],[/left[-_ ]?foot(?![-_ ]?target)/iu,"leftFoot"],
      [/right[-_ ]?thigh/iu,"rightThigh"],[/right[-_ ]?shin/iu,"rightShin"],[/right[-_ ]?foot(?![-_ ]?target)/iu,"rightFoot"],
      [/spine|torso/iu,"spine"],[/neck/iu,"neck"],[/head/iu,"head"],[/hips|pelvis|root/iu,"hips"],
      [/left[-_ ]?wrist/iu,"leftWrist"],[/right[-_ ]?wrist/iu,"rightWrist"],
      [/left[-_ ]?ankle|left[-_ ]?foot[-_ ]?target/iu,"leftAnkle"],[/right[-_ ]?ankle|right[-_ ]?foot[-_ ]?target/iu,"rightAnkle"]
    ];
    for (const bone of bones) {
      const name = String(bone.name ?? bone.id ?? "");
      const match = aliases.find(([pattern]) => pattern.test(name));
      if (match) mapping[String(bone.id ?? bone.name)] = match[1];
    }
  }

  const start = Math.max(0, Number(options.start ?? 0));
  const end = options.end == null ? undefined : Math.max(start, Number(options.end));
  const fps = Math.min(120, Math.max(1, Number(options.fps ?? 30)));
  const capture = await call(client, "animate_from_pose_track", {
    path: trackPath, animation, at: Number(options.at ?? 0),
    ...(Object.keys(mapping).length ? { mapping } : {}),
    frontSide: options.frontSide === "right" ? "right" : "left",
    mirror: options.mirror === true,
    rootMotion: ["full","inPlace","off"].includes(options.rootMotion) ? options.rootMotion : "full",
    mode: options.mode === "relative" ? "relative" : "direction",
    smoothing: Math.min(1, Math.max(0, Number(options.smoothing ?? 0.5))),
    tolerance: Math.max(0, Number(options.tolerance ?? 1))
  });
  const cleanRange = { animation, start, ...(end == null ? {} : { end }), fps };
  const smooth = await call(client, "smooth_keys", {
    ...cleanRange, ...(Object.keys(mapping).length ? { bones: Object.keys(mapping) } : {}),
    strength: Math.min(30, Math.max(0.1, Number(options.strength ?? 2))),
    tolerance: Math.max(0, Number(options.keyTolerance ?? 0.05))
  });
  const footBones = bones.filter(bone => /(?:foot[-_ ]?target|ankle|foot|feet|paw)/iu.test(String(bone.name ?? "")));
  const footLock = await call(client, "lock_feet", {
    ...cleanRange,
    ...(footBones.length ? { bones: footBones.map(bone => String(bone.id ?? bone.name)) } : {}),
    threshold: options.footThreshold == null ? undefined : Math.max(0, Number(options.footThreshold)),
    height: 0.35
  });
  const checkpoints = [...new Set([start, end == null ? start + 0.5 : Math.max(start, end - 0.05)])];
  const poses = [];
  for (const time of checkpoints) poses.push(await call(client, "inspect_pose", {
    animation, time, ...(bones.length ? { bones: bones.map(bone => String(bone.id ?? bone.name)) } : {})
  }));
  const duration = Math.min(20, Math.max(0.1, Number(options.duration ?? (end == null ? 3 : end - start))));
  const preview = await call(client, "render_gif", {
    animation, duration, fps: Math.min(60, fps),
    scale: Math.min(2, Math.max(0.1, Number(options.scale ?? 0.75))),
    showBones: false, out
  });
  return { animation, mapping, capture, smooth, footLock, poses, preview, out };
}
