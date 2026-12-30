const MOTION_WORDS = {
  walk: /walk|walking|step|march/iu,
  run: /run|running|sprint/iu,
  idle: /idle|stand|rest/iu,
  jump: /jump|hop/iu,
  talk: /talk|speak|dialogue/iu,
  attack: /attack|hit|strike|punch|kick/iu,
  turn: /turn|turnaround|rotate/iu
};

function range(values) {
  const finite = values.filter(Number.isFinite);
  if (!finite.length) return null;
  const min = Math.min(...finite), max = Math.max(...finite);
  return { min: Number(min.toFixed(3)), max: Number(max.toFixed(3)), span: Number((max - min).toFixed(3)) };
}

/** Read-only inventory of authored OpenBone clips; it never edits or evaluates animation. */
export function inspectNativeMotionCatalog(document) {
  if (!document || !Array.isArray(document.animations) || !Array.isArray(document.skeleton?.bones)) {
    throw new Error("The motion source must be a valid OpenBone project with a skeleton and animation clips.");
  }
  const bones = new Map(document.skeleton.bones.map(bone => [bone.id, bone.name || bone.id]));
  const scripts = (document.scripts || []).map(script => {
    const code = String(script.code || "");
    const name = script.name || "Unnamed script";
    const touchesBones = /ob\.bone\s*\(|ob\.setBone\s*\(/u.test(code);
    const followsFeet = /front-foot|back-foot|foot|ankle/iu.test(code) && /worldX|worldY/u.test(code);
    const scrollsLayers = /bg-|ground|parallax/iu.test(code) && /ob\.setBone\s*\(/u.test(code);
    return {
      name,
      touchesBones,
      followsFeet,
      scrollsLayers,
      nativeFootFollowParallax: followsFeet && scrollsLayers,
      note: followsFeet && scrollsLayers
        ? "Native OpenBone script follows planted feet and scrolls environment layers."
        : scrollsLayers
          ? "Native OpenBone script moves environment layers."
          : touchesBones ? "Native OpenBone script modifies bones." : "Script present; motion role not identified."
    };
  });
  const nativeSceneMotion = scripts.some(script => script.nativeFootFollowParallax || script.scrollsLayers);
  const stateMachines = (document.stateMachines || []).map(machine => ({
    name: machine.name || "Unnamed state machine",
    stateCount: Array.isArray(machine.states) ? machine.states.length : (machine.layers || []).reduce((sum, layer) => sum + (Array.isArray(layer.states) ? layer.states.length : 0), 0)
  }));
  const clips = document.animations.map(animation => {
    const tracks = (animation.timelines || []).map(timeline => ({
      bone: bones.get(timeline.id) || timeline.id || "unknown",
      property: timeline.property || "unknown",
      values: (timeline.keys || []).map(key => Number(key.value)).filter(Number.isFinite),
      keyCount: Array.isArray(timeline.keys) ? timeline.keys.length : 0
    }));
    const byBone = new Map();
    for (const track of tracks) {
      const entry = byBone.get(track.bone) || {};
      entry[track.property] = range(track.values);
      entry.keyCount = (entry.keyCount || 0) + track.keyCount;
      byBone.set(track.bone, entry);
    }
    const root = byBone.get("root") || {};
    const hip = [...byBone.entries()].find(([name]) => /^(hip|pelvis)$/iu.test(name))?.[1] || {};
    const footTracks = [...byBone.entries()].filter(([name]) => /foot|toe|ankle/iu.test(name));
    const environmentTracks = [...byBone.entries()].filter(([name]) => /bg|ground|parallax|camera/iu.test(name));
    const rootTravel = root.x?.span || 0;
    const hipTravel = hip.x?.span || 0;
    const environmentTravel = environmentTracks.reduce((max, [, values]) => Math.max(max, values.x?.span || 0), 0);
    const footSwing = footTracks.reduce((max, [, values]) => Math.max(max, values.x?.span || 0), 0);
    const tags = Object.entries(MOTION_WORDS).filter(([, pattern]) => pattern.test(animation.name || "")).map(([tag]) => tag);
    const hasTravel = rootTravel > 8 || hipTravel > 8;
    const hasScroll = environmentTravel > 8;
    const warnings = [];
    if (tags.includes("walk") || tags.includes("run")) {
      if (!hasTravel && !hasScroll && nativeSceneMotion) warnings.push("The donor native OpenBone script supplies foot-follow scene travel at runtime; retargeting the character clip alone may not transfer that script or its environment layers.");
      else if (!hasTravel && !hasScroll) warnings.push("Cyclic limb motion only: no measurable root or keyed scene displacement and no recognized native scene-scroll script.");
      else if (!hasTravel && hasScroll) warnings.push("Travel is carried by background/ground layers, not the character root; retargeting the character alone will not carry the scenery.");
    }
    if ((tags.includes("walk") || tags.includes("run")) && footSwing < 8) warnings.push("No clear foot-target horizontal swing was detected.");
    return {
      name: animation.name || "Unnamed",
      duration: Number.isFinite(animation.duration) ? animation.duration : null,
      timelineCount: tracks.length,
      keyCount: tracks.reduce((sum, track) => sum + track.keyCount, 0),
      tags,
      motion: {
        rootX: root.x || null,
        hipX: hip.x || null,
        hipY: hip.y || null,
        footTargetXSpan: Number(footSwing.toFixed(3)),
        sceneLayerXSpan: Number(environmentTravel.toFixed(3)),
        hasCharacterTravel: hasTravel,
        hasSceneScroll: hasScroll
      },
      warnings
    };
  });
  const recommended = clips.filter(clip => clip.tags.includes("walk") || clip.tags.includes("run")).map(clip => ({
    name: clip.name,
    kind: clip.tags.includes("run") ? "run" : "walk",
    travelMode: clip.motion.hasCharacterTravel ? "character-root" : clip.motion.hasSceneScroll ? "scene-scroll" : "cycle-only",
    duration: clip.duration,
    warnings: clip.warnings
  }));
  return {
    project: document.name || "OpenBone project",
    dimensions: { width: document.width || null, height: document.height || null },
    boneCount: document.skeleton.bones.length,
    clipCount: clips.length,
    clips,
    recommended,
    scripts,
    nativeSceneMotion,
    stateMachines,
    policy: "Read-only metadata inspection. All animation and rendering remain native OpenBone operations."
  };
}
