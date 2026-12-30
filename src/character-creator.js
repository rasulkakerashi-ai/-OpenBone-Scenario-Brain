import { copyFile, mkdir, open, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, resolve } from "node:path";
import { toolText } from "./openbone-client.js";

function parseToolJson(result, label) {
  const text = toolText(result);
  try { return JSON.parse(text); }
  catch {
    // OpenBone's validate tool returns plain text on a clean project.
    if (/^no issues found\.?$/iu.test(text.trim())) return { issues: [], message: text.trim() };
    if (/^validation (passed|successful)\.?$/iu.test(text.trim())) return { issues: [], message: text.trim() };
    // OpenBone export_file reports successful writes as human-readable text, e.g.:
    // "Saved /path/to/preview.png (10.7 KB)" rather than JSON.
    const saved = text.trim().match(/^Saved\s+(.+?)\s+\(([\d.]+)\s*(B|KB|MB)\)(?:\s+.*)?$/iu);
    if (saved) return { path: saved[1], size: Number(saved[2]), unit: saved[3], message: text.trim() };
    throw new Error(`OpenBone returned an unreadable response while ${label}: ${text.slice(0, 240)}`);
  }
}

async function invoke(client, name, args, label = name) {
  return parseToolJson(await client.callTool({ name, arguments: args }), label);
}

/**
 * Auto-rig a user's already-imported, separated character parts with OpenBone's
 * native AutoRig tool. The source project is copied first and never modified.
 */
export async function autoRigCharacter(client, options = {}) {
  const input = resolve(String(options.project ?? ""));
  if (!options.project) throw new Error("An input .obone project is required.");
  const defaultOutput = /\.obone$/iu.test(input) ? input.replace(/\.obone$/iu, "-rigged.obone") : `${input}-rigged.obone`;
  const output = resolve(options.output ?? defaultOutput);
  const previewDefault = /\.obone$/iu.test(output) ? output.replace(/\.obone$/iu, "-preview.png") : `${output}-preview.png`;
  const previewPath = resolve(options.preview ?? previewDefault);
  if (input === output) throw new Error("Auto-rig output must differ from the source project; the source is preserved.");
  if (previewPath === input || previewPath === output) throw new Error("Auto-rig preview must be a separate file from the source and output projects.");
  await mkdir(dirname(output), { recursive: true });
  await copyFile(input, output, constants.COPYFILE_EXCL);
  let before;
  let plan;
  const autoRigOptions = {
    ...(Array.isArray(options.slots) && options.slots.length ? { slots: options.slots } : {}),
    ik: options.ik !== false,
    details: options.details ?? "share",
    ...(options.root ? { root: options.root } : {})
  };
  let previewMayExist = false;
  try {
    const opened = await client.callTool({ name: "open_project", arguments: { path: output } });
    if (opened?.isError) {
      const detail = (opened.content ?? []).filter(item => item.type === "text").map(item => item.text).join("\n");
      throw new Error("OpenBone could not open the copied project: " + (detail || "unknown OpenBone error"));
    }
    const summaryResponse = await client.callTool({ name: "get_summary", arguments: {} });
    if (summaryResponse?.isError) {
      const detail = (summaryResponse.content ?? []).filter(item => item.type === "text").map(item => item.text).join("\n");
      throw new Error("OpenBone could not inspect the copied project: " + (detail || "unknown OpenBone error"));
    }
    const summaryText = toolText(summaryResponse);
    try { before = JSON.parse(summaryText); }
    catch { before = { summary: summaryText }; }
    plan = await invoke(client, "auto_rig", { ...autoRigOptions, dryRun: true }, "planning the native character skeleton");
    if (options.dryRun === true) return { project: output, before, plan, rigged: plan, dryRun: true };
    const noBones = Array.isArray(plan.bones) && plan.bones.length === 0;
    const noParts = Array.isArray(plan.parts) && plan.parts.length === 0;
    if (noBones && (noParts || !Array.isArray(plan.parts))) {
      throw new Error("OpenBone AutoRig found no riggable image/mesh parts. Separate the character into named image or mesh slots first; vector-only shapes are not AutoRig inputs.");
    }
    const rigged = await invoke(client, "auto_rig", { ...autoRigOptions, dryRun: false }, "building the native character skeleton");
    const validation = await invoke(client, "validate", { hints: true }, "validating the auto-rigged character");
    if (Array.isArray(validation.issues) && validation.issues.length) {
      throw new Error("Auto-rig validation failed: " + JSON.stringify(validation.issues));
    }
    const saved = await client.callTool({ name: "save_project", arguments: { path: output } });
    if (saved?.isError) throw new Error("OpenBone could not save the auto-rigged project: " + toolText(saved));
    const pose = await invoke(client, "inspect_pose", {}, "inspecting the native auto-rig setup pose");
    const rendered = await client.callTool({ name: "render_frame", arguments: { showBones: false, showBoundingBoxes: false } });
    if (rendered?.isError) throw new Error(toolText(rendered));
    await mkdir(dirname(previewPath), { recursive: true });
    const previewReservation = await open(previewPath, "wx");
    await previewReservation.close();
    previewMayExist = true;
    const preview = await invoke(client, "export_file", {
      format: "png", out: previewPath, transparent: false
    }, "exporting the auto-rigged character preview");
    const stats = await invoke(client, "get_stats", {}, "measuring the auto-rigged character");
    return { project: output, preview: preview.path ?? previewPath, before, plan, rigged, pose, validation, stats };
  } catch (error) {
    await unlink(output).catch(() => {});
    if (previewMayExist) await unlink(previewPath).catch(() => {});
    throw error;
  }
}

/**
 * Create a complete, editable cartoon humanoid using OpenBone-native vector
 * attachments. No external character pack, raster art, or parallel renderer.
 * The generated shapes are intentionally modular so users can recolour and
 * replace parts in the OpenBone editor later.
 */
export async function createProceduralCharacter(client, options = {}) {
  const name = String(options.name ?? "Story Hero").trim();
  if (!name) throw new Error("Character name cannot be empty.");
  const output = resolve(options.output ?? `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.obone`);
  await mkdir(dirname(output), { recursive: true });

  const project = await invoke(client, "new_project", {
    name, path: output, width: 480, height: 480,
    background: options.background ?? "#f4f1e8"
  }, "creating the character project");

  const spec = options.spec ?? {};
  const viewMode = options.viewMode === "profile" ? "profile" : "front";
  const bodySpec = spec.body ?? {};
  const appearance = spec.appearance ?? {};
  const buildScale = ({ slim:0.88, average:1, athletic:1.04, stocky:1.16, heavy:1.28 })[bodySpec.build] ?? 1;
  const heightScale = ({ short:0.9, average:1, tall:1.12 })[bodySpec.height] ?? 1;
  const headScale = ({ small:0.88, average:1, large:1.16 })[bodySpec.headSize] ?? 1;
  const root = project.rootBone ?? "root";
  const palette = {
    skin: options.skin ?? "#e8aa78",
    hair: options.hair ?? "#493329",
    shirt: options.shirt ?? "#3978a8",
    trousers: options.trousers ?? "#34445e",
    shoes: options.shoes ?? "#292a32",
    accent: options.accent ?? "#e6b84d",
    outline: "#24242b",
    white: "#fffaf0",
    iris: options.iris ?? "#3d6575",
    mouth: "#813f42"
  };

  const bones = {};
  const slots = {};
  async function bone(key, parent, x, y, length, rotation = 0) {
    const result = await invoke(client, "add_bone", {
      name: key, parent, x, y, length, rotation
    }, `adding bone ${key}`);
    bones[key] = result.id ?? result.bone?.id ?? key;
    return bones[key];
  }
  async function part(key, boneId, shape, geometry, fill, stroke = palette.outline, strokeWidth = 3) {
    const slot = await invoke(client, "add_slot", { name: key, bone: boneId }, `adding slot ${key}`);
    const slotId = slot.id ?? slot.slot?.id ?? key;
    slots[key] = slotId;
    await invoke(client, "add_shape", {
      slot: slotId, name: key, shape, ...geometry, fill, stroke, strokeWidth
    }, `drawing ${key}`);
    return slotId;
  }

  const legLength = 43 * heightScale, shinLength = 39 * heightScale;
  // A profile rig is built as a narrow side silhouette, not a front rig with one eye hidden.
  const hipWidth = (viewMode === "profile" ? 8 : 25) * buildScale;
  const torsoWidth = (viewMode === "profile" ? 22 : 53) * buildScale;
  const torsoHeight = 72 * heightScale;
  const headWidth = (viewMode === "profile" ? 43 : 59) * headScale;
  const headHeight = 69 * headScale;

  // Legs: independent thigh, shin and foot chains.
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? -1 : 1;
    // In profile view both legs occupy almost the same depth plane. A
    // front-view +/-hipWidth spread makes the gait read as a frontal pose.
    const hipX = viewMode === "profile" ? (side === "left" ? -1.5 : 1.5) : sign * hipWidth;
    const depthOffset = viewMode === "profile" ? (side === "left" ? -1.5 : 1.5) : 0;
    const thigh = await bone(`${side}-thigh`, root, hipX, -4 + depthOffset, legLength, -90);
    // OpenBone bones extend along their local +X axis. Place each child at
    // its parent's endpoint so the native two-bone IK chain is contiguous.
    const shin = await bone(`${side}-shin`, thigh, legLength, 0, shinLength, 0);
    const foot = await bone(`${side}-foot`, shin, shinLength, 0, 18 * heightScale, 90);
    const footTarget = await bone(`${side}-foot-target`, root, hipX, -85 * heightScale + depthOffset, 0, 0);
    await invoke(client, "add_ik_constraint", {
      name: `${side}-leg-ik`, bones: [thigh, shin], target: footTarget,
      mix: 1, bendPositive: side === "left", softness: 2, stretch: false
    }, `adding ${side} leg inverse kinematics`);
    await part(`${side}-trouser`, thigh, "rect", { x: legLength / 2, y: 0, width: (viewMode === "profile" ? 14 : 19) * buildScale, height: legLength, rotation: 90, radius: 8 }, palette.trousers);
    await part(`${side}-shin-piece`, shin, "rect", { x: shinLength / 2, y: 0, width: (viewMode === "profile" ? 12 : 16) * buildScale, height: shinLength, rotation: 90, radius: 7 }, palette.trousers);
    await part(`${side}-shoe`, foot, "ellipse", { x: 9 * heightScale, y: -2, width: 30 * buildScale, height: (viewMode === "profile" ? 12 : 15) * buildScale }, palette.shoes);
  }

  // Arms are behind the torso; forearms and hands remain independently poseable.
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? -1 : 1;
    const armX = viewMode === "profile" ? 9.5 * buildScale : sign * 23 * buildScale;
    const upper = await bone(`${side}-upper-arm`, root, armX, 55 * heightScale, 31 * heightScale, -90 + (viewMode === "profile" ? 0 : sign * 10));
    const fore = await bone(`${side}-forearm`, upper, 31 * heightScale, 0, 28 * heightScale, sign * -3);
    const hand = await bone(`${side}-hand`, fore, 28 * heightScale, 0, 12 * heightScale, 90);
    // In profile, render only the near arm; keep the far bone chain for rig compatibility.
    if (viewMode !== "profile" || side === "right") {
      await part(`${side}-sleeve`, upper, "ellipse", { x: 15.5 * heightScale, y: 0, width: 20 * buildScale, height: 31 * heightScale, rotation: 90 }, palette.shirt);
      await part(`${side}-forearm-skin`, fore, "ellipse", { x: 14 * heightScale, y: 0, width: 15, height: 28 * heightScale, rotation: 90 }, palette.skin);
      await part(`${side}-palm`, hand, "ellipse", { x: 5 * heightScale, y: 0, width: 18, height: 17 }, palette.skin);
    }
  }

  const torso = await bone("torso", root, 0, 0, 74 * heightScale);
  const outfitStyle = appearance.outfit ?? "casual";
  const torsoShape = outfitStyle === "traditional" ? "polygon" : "rect";
  const torsoGeometry = outfitStyle === "traditional"
    ? { points: [-torsoWidth * 0.46, 69 * heightScale, torsoWidth * 0.46, 69 * heightScale, torsoWidth * 0.62, -3, -torsoWidth * 0.62, -3] }
    : { x: 0, y: 34 * heightScale, width: outfitStyle === "formal" ? torsoWidth * 0.92 : torsoWidth, height: torsoHeight, radius: outfitStyle === "work" ? 5 : 13 };
  await part("shirt-body", torso, torsoShape, torsoGeometry, palette.shirt);
  await part("shirt-badge", torso, "ellipse", { x: viewMode === "profile" ? 9 : 0, y: 46, width: viewMode === "profile" ? 5 : 15, height: 15 }, palette.accent, palette.outline, 2);
  await part("shirt-collar", torso, "polygon", { points: [-10, 70, 0, 60, 10, 70, 5, 58, -5, 58] }, palette.white, palette.outline, 1.5);
  if (viewMode !== "profile") {
    await part("shirt-pocket", torso, "rect", { x: 15, y: 35, width: 11, height: 15, radius: 2 }, palette.shirt, palette.outline, 1.2);
    await part("shirt-pocket-flap", torso, "polygon", { points: [9, 43, 21, 43, 15, 37] }, palette.accent, palette.outline, 1);
  }
  if (viewMode !== "profile") {
    await part("shirt-left-seam", torso, "rect", { x: -18, y: 29, width: 2, height: 35, radius: 1 }, "#ffffff", "#ffffff", 0);
    await part("shirt-right-seam", torso, "rect", { x: 18, y: 29, width: 2, height: 35, radius: 1 }, "#ffffff", "#ffffff", 0);
    await part("shirt-button-1", torso, "ellipse", { x: 0, y: 27, width: 3, height: 3 }, palette.accent, palette.accent, 0);
    await part("shirt-button-2", torso, "ellipse", { x: 0, y: 18, width: 3, height: 3 }, palette.accent, palette.accent, 0);
  }
  await part("belt", torso, "rect", { x: 0, y: 1, width: 39, height: 7, radius: 2 }, "#5b4034", palette.outline, 1.5);
  await part("belt-buckle", torso, "rect", { x: 0, y: 1, width: 8, height: 8, radius: 1 }, palette.accent, palette.outline, 1);

  const neck = await bone("neck", torso, 0, 72 * heightScale, 12 * heightScale);
  await part("neck-skin", neck, "rect", { x: 0, y: 1, width: 17, height: 22, radius: 5 }, palette.skin);

  const head = await bone("head", neck, 0, 18 * heightScale, 48 * headScale);
  await part("face", head, "ellipse", { x: viewMode === "profile" ? 5 : 0, y: 18 * headScale, width: headWidth, height: headHeight }, palette.skin);
  if (viewMode !== "profile") {
    await part("left-ear-inner", head, "ellipse", { x: -29, y: 12, width: 6, height: 10 }, "#c98578", "#c98578", 0);
    await part("right-ear-inner", head, "ellipse", { x: 29, y: 12, width: 6, height: 10 }, "#c98578", "#c98578", 0);
    await part("left-cheek", head, "ellipse", { x: -17, y: 3, width: 10, height: 5 }, "#d98f82", "#d98f82", 0);
    await part("right-cheek", head, "ellipse", { x: 17, y: 3, width: 10, height: 5 }, "#d98f82", "#d98f82", 0);
  }
  const hairStyle = appearance.hairStyle ?? "short";
  if (hairStyle !== "bald") {
    const hairGeometry = hairStyle === "long" ? { x:0,y:43,width:62*headScale,height:31*headScale } : hairStyle === "curly" ? { x:0,y:45,width:68*headScale,height:39*headScale } : { x:0,y:43,width:62*headScale,height:31*headScale };
    await part("hair-cap", head, "ellipse", hairGeometry, palette.hair);
    if (hairStyle !== "long") await part("hair-fringe", head, "polygon", { points: hairStyle === "spiky" ? [-27,38,-20,58,-10,43,0,60,10,43,24,55,25,30,-25,28] : [-27,38,-18,53,-4,42,8,54,25,39,24,30,-25,28] }, palette.hair);
    if (hairStyle === "curly") {
      // Distinct curl clusters keep curly-haired characters from collapsing into
      // the same smooth cap silhouette as short-haired characters.
      for (const [index, x, y, size] of [
        [1,-25,49,15],[2,-13,57,16],[3,0,60,17],[4,14,55,16],[5,26,47,14]
      ]) await part("hair-curl-" + index, head, "ellipse",
        { x, y, width: size, height: size * 0.88 }, palette.hair, palette.outline, 1.4);
    } else if (hairStyle === "spiky") {
      await part("hair-side-tuft-left", head, "polygon",
        { points: [-27,39,-34,50,-23,48,-18,42] }, palette.hair, palette.outline, 1.2);
      await part("hair-side-tuft-right", head, "polygon",
        { points: [27,39,34,50,23,48,18,42] }, palette.hair, palette.outline, 1.2);
    }
    if (hairStyle === "long") for (const side of ["left","right"]) {
      const sign = side === "left" ? -1 : 1;
      const hairBone = await bone(side + "-hair-swing", head, sign * 24, 20, 42, sign * -3);
      await part(side + "-long-hair", hairBone, "rect", { x: 0, y: -18, width: 12, height: 48, radius: 5 }, palette.hair);
      await invoke(client, "add_physics_constraint", {
        name: side + "-hair-secondary-motion", bone: hairBone,
        rotate: 0.24, inertia: 0.72, strength: 34, damping: 7.5,
        mass: 1, gravity: -18, wind: 0, mix: 0.7, fps: 30
      }, "adding native secondary motion to " + side + " hair");
    }
  }

  // A profile character must not retain a pair of front-facing eyes.
  // Keep the near-side eye and suppress the far-side facial features.
  const visibleEyeSides = viewMode === "profile" ? ["right"] : ["left", "right"];
  for (const side of visibleEyeSides) {
    const sign = side === "left" ? -1 : 1;
    const eyeSlot = await part(`${side}-eye-white`, head, "ellipse", { x: viewMode === "profile" ? 16 : sign * 12, y: 17, width: viewMode === "profile" ? 9 : 10, height: 15 }, palette.white, palette.outline, 1.5);
    await invoke(client, "add_shape", {
      slot: eyeSlot, name: "eye-closed", shape: "ellipse",
      x: viewMode === "profile" ? 16 : sign * 12, y: 17, width: 11, height: 2.5,
      fill: palette.skin, stroke: palette.outline, strokeWidth: 1.5, activate: false
    }, `adding ${side} blink attachment`);
    await part(`${side}-iris`, head, "ellipse", { x: viewMode === "profile" ? 19 : sign * 12, y: 16, width: 5, height: 8 }, palette.iris, palette.outline, 1);
  }
  if (viewMode === "profile") {
    await part("right-ear", head, "ellipse", { x: -17, y: 12, width: 13, height: 19 }, palette.skin, palette.outline, 2);
    await part("left-eyebrow", head, "rect", { x: 13, y: 29, width: 1, height: 3, radius: 1 }, palette.hair, palette.hair, 0);
    await part("right-eyebrow", head, "rect", { x: 13, y: 29, width: 10, height: 3, radius: 2 }, palette.hair, palette.hair, 0);
    await part("right-eye-glint", head, "ellipse", { x: 18, y: 19, width: 2.5, height: 3.5 }, palette.white, palette.white, 0);
  } else {
    await part("left-ear", head, "ellipse", { x: -28, y: 12, width: 13, height: 19 }, palette.skin, palette.outline, 2);
    await part("right-ear", head, "ellipse", { x: 28, y: 12, width: 13, height: 19 }, palette.skin, palette.outline, 2);
    await part("left-eyebrow", head, "rect", { x: -12, y: 29, width: 12, height: 3, radius: 2 }, palette.hair, palette.hair, 0);
    await part("right-eyebrow", head, "rect", { x: 12, y: 29, width: 12, height: 3, radius: 2 }, palette.hair, palette.hair, 0);
    await part("left-eye-glint", head, "ellipse", { x: -13, y: 19, width: 2.5, height: 3.5 }, palette.white, palette.white, 0);
    await part("right-eye-glint", head, "ellipse", { x: 11, y: 19, width: 2.5, height: 3.5 }, palette.white, palette.white, 0);
  }
  await part("nose", head, "ellipse", viewMode === "profile"
    ? { x: 28, y: 7, width: 11, height: 7 }
    : { x: 0, y: 8, width: 5, height: 7 }, "#c98562", "#c98562", 0);

  // Native mouth attachments follow the same naming contract used by the
  // dialogue/lip-sync pipeline: one rest shape plus five phoneme-friendly poses.
  const beardStyle = appearance.beard ?? "none";
  if (beardStyle !== "none") {
    const beard = await invoke(client,"add_slot",{name:"facial-hair",bone:head},"adding facial-hair slot");
    const beardSlot = beard.id ?? beard.slot?.id ?? "facial-hair";
    const beardShape = beardStyle === "mustache"
      ? { shape: "ellipse", x: 0, y: 2, width: 27, height: 7 }
      : beardStyle === "stubble"
        ? { shape: "ellipse", x: 0, y: -8, width: 35, height: 17 }
        : beardStyle === "long"
          ? { shape: "polygon", points: [-15, -1, -18, -10, -15, -21, -9, -31, 0, -40, 9, -31, 15, -21, 18, -10, 15, -1, 9, -9, 0, -13, -9, -9] }
          : { shape: "polygon", points: [-16, -7, -16, -15, -10, -24, 0, -30, 10, -24, 16, -15, 16, -7, 8, -13, 0, -16, -8, -13] };
    await invoke(client,"add_shape",{slot:beardSlot,name:"facial-hair",...beardShape,fill:palette.hair,stroke:palette.outline,strokeWidth:1},"drawing facial hair");
  }
  const accessory = String(appearance.accessory ?? "none").toLowerCase();
  if(accessory.includes("glass")) for(const side of ["left","right"]) await part(side+"-glasses",head,"ellipse",{x:side==="left"?-12:12,y:17,width:14,height:17},"none","#24242b",2);
  else if(accessory.includes("hat")) await part("hat",head,"ellipse",{x:0,y:60,width:72,height:13},palette.accent);
  else if(accessory.includes("backpack")) await part("backpack",torso,"rect",{x:-29,y:22,width:15,height:48,radius:6},palette.accent);
  else if(accessory.includes("cane")) { const cane=await bone("cane-prop",bones["right-hand"],0,-8,74); await part("cane-shaft",cane,"rect",{x:0,y:35,width:4,height:70,radius:2},"#76502f"); await part("cane-handle",cane,"ellipse",{x:0,y:72,width:13,height:8},"#76502f"); }

  await bone("jaw", head, 0, -2, 10);
  const mouthSlot = await invoke(client, "add_slot", { name: "Mouth", bone: head }, "adding the dialogue mouth slot");
  const mouthShapes = [
    ["mouth_rest", 16, 4, true],
    ["mouth_closed", 15, 2, false],
    ["mouth_small", 11, 6, false],
    ["mouth_open", 13, 11, false],
    ["mouth_wide", 19, 7, false],
    ["mouth_round", 10, 10, false]
  ];
  for (const [shapeName, width, height, activate] of mouthShapes) {
    await invoke(client, "add_shape", {
      slot: mouthSlot.id ?? mouthSlot.slot?.id ?? "Mouth",
      name: shapeName, shape: "ellipse", x: 0, y: -2,
      width, height, fill: palette.mouth, stroke: palette.mouth,
      strokeWidth: 0, activate
    }, `adding dialogue mouth shape ${shapeName}`);
  }

  // Outfit skins are native OpenBone alternatives. Reuse the same slot and
  // attachment names so changing a skin swaps art without changing the rig.
  const outfitSkins = [];
  const outfitVariants = [
    { name: "Adventure", shirt: "#a65b35", trousers: "#596b3c", shoes: "#493329", accent: "#e6b84d" },
    { name: "Formal", shirt: "#263b59", trousers: "#202b3b", shoes: "#17191f", accent: "#c7a86b" }
  ];
  for (const outfit of outfitVariants) {
    await invoke(client, "add_skin", { name: outfit.name }, `creating the ${outfit.name} outfit skin`);
    // Skin alternatives must preserve the exact local geometry of the base
    // rig. Replacing an attachment with generic 43px shapes made tall/heavy
    // characters snap back to a different silhouette when an outfit changed.
    const sleeveGeometry = { x: 15.5 * heightScale, y: 0, width: 20 * buildScale, height: 31 * heightScale, rotation: 90 };
    const thighGeometry = { x: legLength / 2, y: 0, width: 19 * buildScale, height: legLength, rotation: 90, radius: 8 };
    const shinGeometry = { x: shinLength / 2, y: 0, width: 16 * buildScale, height: shinLength, rotation: 90, radius: 7 };
    const shoeGeometry = { x: 9 * heightScale, y: -2, width: 30 * buildScale, height: 15 * buildScale };
    const variants = [
      ["shirt-body", torsoShape, torsoGeometry, outfit.shirt],
      ["left-sleeve", "ellipse", sleeveGeometry, outfit.shirt],
      ["right-sleeve", "ellipse", sleeveGeometry, outfit.shirt],
      ["left-trouser", "rect", thighGeometry, outfit.trousers],
      ["right-trouser", "rect", thighGeometry, outfit.trousers],
      ["left-shin-piece", "rect", shinGeometry, outfit.trousers],
      ["right-shin-piece", "rect", shinGeometry, outfit.trousers],
      ["left-shoe", "ellipse", shoeGeometry, outfit.shoes],
      ["right-shoe", "ellipse", shoeGeometry, outfit.shoes],
      ["shirt-badge", "ellipse", { x: 0, y: 46, width: 15, height: 15 }, outfit.accent]
    ];
    for (const [slotName, shape, geometry, fill] of variants) {
      // Profile rigs intentionally omit the far-side sleeve artwork slot.
      // Only create skin variants for slots that exist in this view.
      if (!slots[slotName]) continue;
      await invoke(client, "add_shape", {
        slot: slots[slotName], skin: outfit.name, name: slotName,
        shape, ...geometry, fill, stroke: palette.outline, strokeWidth: 2
      }, `adding ${outfit.name} variant for ${slotName}`);
    }
    outfitSkins.push(outfit.name);
  }

  // Native expression skins replace facial attachments without changing the rig.
  const expressions = [
    { name: "Happy", left: { x: -12, y: 31, rotation: -12 }, right: { x: 12, y: 31, rotation: 12 },
      mouth: [-8, -3, -5, -6, 0, -7, 5, -6, 8, -3, 8, -1, 4, -3, 0, -4, -4, -3, -8, -1] },
    { name: "Sad", left: { x: -12, y: 27, rotation: 12 }, right: { x: 12, y: 27, rotation: -12 },
      mouth: [-8, -7, -5, -4, 0, -3, 5, -4, 8, -7, 8, -5, 4, -2, 0, -1, -4, -2, -8, -5] },
    { name: "Surprised", left: { x: -12, y: 34, rotation: 0 }, right: { x: 12, y: 34, rotation: 0 },
      mouth: null },
    { name: "Angry", left: { x: -12, y: 31, rotation: 18 }, right: { x: 12, y: 31, rotation: -18 },
      mouth: [-8, -4, -4, -2, 0, -1, 4, -2, 8, -4, 8, -2, 4, -4, 0, -3, -4, -4, -8, -2] }
  ];
  for (const expression of expressions) {
    await invoke(client, "add_skin", { name: expression.name }, `creating ${expression.name} expression skin`);
    await invoke(client, "add_shape", {
      slot: slots["left-eyebrow"], skin: expression.name, name: "left-eyebrow",
      shape: "rect", x: expression.left.x, y: expression.left.y, width: 12, height: 3,
      rotation: expression.left.rotation, radius: 2, fill: palette.hair, stroke: palette.hair, strokeWidth: 0
    }, `adding left brow for ${expression.name}`);
    await invoke(client, "add_shape", {
      slot: slots["right-eyebrow"], skin: expression.name, name: "right-eyebrow",
      shape: "rect", x: expression.right.x, y: expression.right.y, width: 12, height: 3,
      rotation: expression.right.rotation, radius: 2, fill: palette.hair, stroke: palette.hair, strokeWidth: 0
    }, `adding right brow for ${expression.name}`);
    await invoke(client, "add_shape", {
      slot: mouthSlot.id ?? mouthSlot.slot?.id ?? "Mouth", skin: expression.name,
      name: "mouth_rest", shape: expression.name === "Surprised" ? "ellipse" : "polygon",
      ...(expression.mouth ? { points: expression.mouth } : { x: 0, y: -3, width: 10, height: 13 }),
      fill: palette.mouth, stroke: palette.mouth, strokeWidth: 0
    }, `adding mouth for ${expression.name}`);
  }
  for (const outfit of outfitSkins) {
    for (const expression of expressions) {
      await invoke(client, "add_skin_set", {
        name: `${outfit}-${expression.name}`, skins: [outfit, expression.name]
      }, `combining ${outfit} outfit with ${expression.name} expression`);
    }
  }

  // Native reusable acting clips. The scenario compiler can still generate
  // beat-specific motion, while these named clips provide clean editable bases.
  async function animation(name, duration, tracks) {
    await invoke(client, "create_animation", { name, duration }, `creating ${name} animation`);
    for (const [id, property, keys, target = "bone", curve = "easeInOut"] of tracks) {
      await invoke(client, "set_keys", {
        animation: name, target, id, property,
        keys: keys.map(([time, value]) => ({ time: time * duration, value, curve }))
      }, `keying ${name} motion`);
    }
  }
  await animation("Blink", 0.18, visibleEyeSides.map(side => [
    slots[`${side}-eye-white`], "attachment",
    [[0, `${side}-eye-white`], [0.45, "eye-closed"], [1, `${side}-eye-white`]],
    "slot", "stepped"
  ]));
  await animation("Idle", 2, [
    [torso, "y", [[0, 0], [0.25, 1.5], [0.5, 2], [0.75, 1.5], [1, 0]]],
    [torso, "rotation", [[0, 0], [0.5, 0.6], [1, 0]]],
    [head, "rotation", [[0, 0], [0.25, -0.8], [0.5, -1.5], [0.75, -0.8], [1, 0]]],
    [bones["left-upper-arm"], "rotation", [[0, 0], [0.5, 1.2], [1, 0]]],
    [bones["right-upper-arm"], "rotation", [[0, 0], [0.5, -1.2], [1, 0]]],
    [bones["left-forearm"], "rotation", [[0, 0], [0.5, 0.8], [1, 0]]],
    [bones["right-forearm"], "rotation", [[0, 0], [0.5, -0.8], [1, 0]]],
    // Natural idle includes two quick blinks; only authored eyes receive keys.
    ...visibleEyeSides.map(side => [
      slots[`${side}-eye-white`], "attachment",
      [[0, `${side}-eye-white`], [0.18, `${side}-eye-white`], [0.205, "eye-closed"], [0.245, `${side}-eye-white`], [0.72, `${side}-eye-white`], [0.745, "eye-closed"], [0.785, `${side}-eye-white`], [1, `${side}-eye-white`]],
      "slot", "stepped"
    ])
  ]);
  // Eight-phase grounded gait: stance holds the setup ground line (-85),
  // while the opposite foot lifts, swings, lands and compresses before support swaps.
  // The cycle starts and ends on the same asymmetric pose for a seamless loop.
  await animation("Walk", 1, [
    [bones["left-foot-target"], "x", [[0, -hipWidth], [0.125, -hipWidth], [0.25, -hipWidth + 10 * buildScale], [0.375, -hipWidth + 12 * buildScale], [0.5, -hipWidth], [0.625, -hipWidth], [0.75, -hipWidth - 10 * buildScale], [0.875, -hipWidth - 12 * buildScale], [1, -hipWidth]]],
    [bones["left-foot-target"], "y", [[0, -85 * heightScale], [0.125, -85 * heightScale], [0.25, -72 * heightScale], [0.375, -78 * heightScale], [0.5, -85 * heightScale], [0.625, -85 * heightScale], [0.75, -72 * heightScale], [0.875, -78 * heightScale], [1, -85 * heightScale]]],
    [bones["right-foot-target"], "x", [[0, hipWidth], [0.125, hipWidth], [0.25, hipWidth - 10 * buildScale], [0.375, hipWidth - 12 * buildScale], [0.5, hipWidth], [0.625, hipWidth], [0.75, hipWidth + 10 * buildScale], [0.875, hipWidth + 12 * buildScale], [1, hipWidth]]],
    [bones["right-foot-target"], "y", [[0, -72 * heightScale], [0.125, -78 * heightScale], [0.25, -85 * heightScale], [0.375, -85 * heightScale], [0.5, -72 * heightScale], [0.625, -78 * heightScale], [0.75, -85 * heightScale], [0.875, -85 * heightScale], [1, -72 * heightScale]]],
    [bones["left-upper-arm"], "rotation", [[0, 16], [0.25, -4], [0.5, -16], [0.75, 4], [1, 16]]],
    [bones["right-upper-arm"], "rotation", [[0, -16], [0.25, 4], [0.5, 16], [0.75, -4], [1, -16]]],
    [bones["left-forearm"], "rotation", [[0, 3], [0.25, -5], [0.5, -3], [0.75, 5], [1, 3]]],
    [bones["right-forearm"], "rotation", [[0, -3], [0.25, 5], [0.5, 3], [0.75, -5], [1, -3]]],
    [bones["left-hand"], "rotation", [[0, 0], [0.25, 4], [0.5, 0], [0.75, -4], [1, 0]]],
    [bones["right-hand"], "rotation", [[0, 0], [0.25, -4], [0.5, 0], [0.75, 4], [1, 0]]],
    [torso, "rotation", [[0, -2], [0.25, 1], [0.5, 2], [0.75, -1], [1, -2]]],
    [head, "rotation", [[0, 1], [0.25, -1], [0.5, -1], [0.75, 1], [1, 1]]],
    [torso, "y", [[0, 0], [0.25, 2], [0.5, 0], [0.75, 2], [1, 0]]]
  ]);
  // Let OpenBone's native foot-contact solver pin stance phases in place,
  // then ask its loop analyzer to crop/synchronize the cleanest seamless cycle.
  const walkFootLocks = await invoke(client, "lock_feet", {
    animation: "Walk", fps: 30,
    bones: [bones["left-foot-target"], bones["right-foot-target"]],
    height: 0.35, minFrames: 3, blend: 3, tolerance: 0.05
  }, "locking planted feet in the native walk cycle");
  const walkLoop = await invoke(client, "find_loop", {
    animation: "Walk", fps: 30, minLength: 0.8, maxLength: 1,
    crop: true
  }, "finding and closing the native walk loop");

  await animation("Run", 0.72, [
    [bones["left-foot-target"], "x", [[0, -hipWidth], [0.5, -hipWidth - 13], [1, -hipWidth]]],
    [bones["left-foot-target"], "y", [[0, -82 * heightScale], [0.5, -58 * heightScale], [1, -82 * heightScale]]],
    [bones["right-foot-target"], "x", [[0, hipWidth], [0.5, hipWidth + 13], [1, hipWidth]]],
    [bones["right-foot-target"], "y", [[0, -58 * heightScale], [0.5, -82 * heightScale], [1, -58 * heightScale]]],
    [bones["left-upper-arm"], "rotation", [[0, 27], [0.5, -27], [1, 27]]],
    [bones["right-upper-arm"], "rotation", [[0, -27], [0.5, 27], [1, -27]]],
    [torso, "rotation", [[0, -4], [0.5, 4], [1, -4]]]
  ]);
  await animation("Talk", 1.2, [
    [bones.jaw, "rotation", [[0, 0], [0.2, 9], [0.4, 1], [0.6, 11], [0.8, 0], [1, 8]]],
    [head, "rotation", [[0, 0], [0.5, 2], [1, 0]]],
    [torso, "rotation", [[0, 0], [0.5, 1.5], [1, 0]]]
  ]);
  await animation("Wave", 1.4, [
    [bones["right-upper-arm"], "rotation", [[0, 0], [0.2, -38], [0.5, -48], [0.8, -42], [1, 0]]],
    [bones["right-forearm"], "rotation", [[0, 0], [0.2, -28], [0.5, -8], [0.8, -28], [1, 0]]],
    [bones["right-hand"], "rotation", [[0, 0], [0.3, 18], [0.5, -18], [0.7, 18], [1, 0]]]
  ]);
  // Leg IK owns thigh and shin rotations. Jump, like Walk and Run, must
  // animate only the foot targets; direct thigh keys fight the native solver.
  await animation("Jump", 1.15, [
    [bones["left-foot-target"], "y", [[0, -72 * heightScale], [0.2, -58 * heightScale], [0.5, -44 * heightScale], [0.8, -58 * heightScale], [1, -72 * heightScale]]],
    [bones["right-foot-target"], "y", [[0, -72 * heightScale], [0.2, -58 * heightScale], [0.5, -44 * heightScale], [0.8, -58 * heightScale], [1, -72 * heightScale]]],
    [bones["left-upper-arm"], "rotation", [[0, 0], [0.2, -15], [0.5, 42], [0.8, -8], [1, 0]]],
    [bones["right-upper-arm"], "rotation", [[0, 0], [0.2, 15], [0.5, -42], [0.8, 8], [1, 0]]],
    [torso, "y", [[0, 0], [0.2, -5], [0.5, 25], [0.8, -4], [1, 0]]]
  ]);
  await animation("Point", 0.95, [
    [bones["right-upper-arm"], "rotation", [[0, 0], [0.25, -24], [0.6, -30], [1, -28]]],
    [bones["right-forearm"], "rotation", [[0, 0], [0.25, -18], [0.6, -12], [1, -14]]],
    [bones["right-hand"], "rotation", [[0, 0], [0.25, 8], [0.6, 12], [1, 10]]],
    [head, "rotation", [[0, 0], [0.4, 7], [1, 7]]]
  ]);

  const validation = await invoke(client, "validate", { hints: true }, "validating the generated character");
  const stats = await invoke(client, "get_stats", {}, "measuring generated character complexity");
  const render = await client.callTool({ name: "render_frame", arguments: { showBones: false, showBoundingBoxes: false } });
  if (render?.isError) toolText(render);
  const previewPath = options.preview ?? output.replace(/\.obone$/iu, "-preview.png");
  const exported = await invoke(client, "export_file", {
    format: "png", out: previewPath, transparent: false, showBones: false
  }, "exporting the character preview");
  const outfitPreviews = {};
  for (const outfit of outfitSkins) {
    const outfitPath = output.replace(/\.obone$/iu, `-${outfit.toLowerCase()}.png`);
    const outfitExport = await invoke(client, "export_file", {
      format: "png", out: outfitPath, skin: outfit, transparent: false
    }, `exporting the ${outfit} outfit preview`);
    outfitPreviews[outfit] = outfitExport.path ?? outfitPath;
  }
  const expressionPreviews = {};
  for (const expression of expressions) {
    const expressionPath = output.replace(/\.obone$/iu, `-${expression.name.toLowerCase()}-expression.png`);
    const expressionExport = await invoke(client, "export_file", {
      format: "png", out: expressionPath, skin: expression.name, transparent: false
    }, `exporting the ${expression.name} expression preview`);
    expressionPreviews[expression.name] = expressionExport.path ?? expressionPath;
  }
  const walkPreviewPath = output.replace(/\.obone$/iu, "-walk.gif");
  const walkExport = await invoke(client, "export_file", {
    format: "gif", animation: "Walk", duration: 1, fps: 12,
    out: walkPreviewPath, transparent: false
  }, "exporting the native Walk animation preview");
  return {
    name, designSpec: spec, viewMode, project: output, boneIds: { ...bones }, preview: exported.path ?? previewPath, outfitPreviews, expressionPreviews,
    walkPreview: walkExport.path ?? walkPreviewPath, walkFootLocks, walkLoop,
    bones: Object.keys(bones).length, constraints: 2 + (hairStyle === "long" ? 2 : 0),
    skins: ["default", ...outfitSkins, ...expressions.map(item => item.name)],
    skinSets: outfitSkins.flatMap(outfit => expressions.map(item => `${outfit}-${item.name}`)),
    animations: ["Blink", "Idle", "Walk", "Run", "Talk", "Wave", "Jump", "Point"],
    validation, stats, exported
  };
}


/**
 * Apply a tracked body-motion file through OpenBone's native pose-track retargeter.
 * Work on a copy so the user's source rig is never modified.
 */
export async function applyPoseTrack(client, options = {}) {
  if (!options.project) throw new Error("An input .obone project is required.");
  if (!options.track) throw new Error("A tracked .pose.json file is required.");
  const input = resolve(String(options.project));
  const track = resolve(String(options.track));
  const output = resolve(options.output ?? (input.replace(/\\.obone$/iu, "") + "-motion.obone"));
  if (input === output) throw new Error("Motion output must differ from the source project; the source is preserved.");
  if (track === output) throw new Error("Motion output must not overwrite the saved pose track.");
  const animation = String(options.animation ?? "Motion Capture").trim();
  if (!animation) throw new Error("Animation name cannot be empty.");
  const at = Number(options.at ?? 0);
  if (!Number.isFinite(at) || at < 0) throw new Error("Motion start time must be a non-negative number.");
  const smoothing = Number(options.smoothing ?? 0.5);
  if (!Number.isFinite(smoothing) || smoothing < 0 || smoothing > 1) throw new Error("Motion smoothing must be between 0 and 1.");
  const mode = options.mode ?? "direction";
  if (!["direction", "relative"].includes(mode)) throw new Error("Motion mode must be direction or relative.");
  const rootMotion = options.rootMotion ?? "full";
  if (!["full", "inPlace", "off"].includes(rootMotion)) throw new Error("Root motion must be full, inPlace or off.");
  const fps = Number(options.fps ?? 24);
  if (!Number.isInteger(fps) || fps < 1 || fps > 60) throw new Error("Preview FPS must be an integer from 1 to 60.");
  if (options.frontSide && !["left", "right"].includes(options.frontSide)) throw new Error("Front side must be left or right.");
  if (options.mapping !== undefined && (!options.mapping || typeof options.mapping !== "object" || Array.isArray(options.mapping))) throw new Error("Bone mapping must be a JSON object.");

  const defaultPreview = input.replace(/\\.obone$/iu, "") + "-motion.gif";
  const preview = resolve(options.preview ?? defaultPreview);
  if (preview === input || preview === output || preview === track) throw new Error("Motion preview must use a separate path.");
  await mkdir(dirname(output), { recursive: true });
  await copyFile(input, output, constants.COPYFILE_EXCL);
  try {
    const opened = await client.callTool({ name: "open_project", arguments: { path: output } });
    if (opened?.isError) throw new Error("OpenBone could not open the copied project: " + toolText(opened));
    const args = {
      path: track,
      animation,
      at,
      smoothing,
      mode,
      rootMotion,
      ...(options.mirror === true ? { mirror: true } : {}),
      ...(options.mapping && Object.keys(options.mapping).length ? { mapping: options.mapping } : {}),
      ...(options.frontSide ? { frontSide: options.frontSide } : {})
    };
    const motion = await invoke(client, "animate_from_pose_track", args, "retargeting the tracked body motion");
    const validation = await invoke(client, "validate", { hints: true }, "validating the retargeted motion");
    if (Array.isArray(validation.issues) && validation.issues.length) {
      throw new Error("Retargeted motion validation failed: " + JSON.stringify(validation.issues));
    }
    const saved = await client.callTool({ name: "save_project", arguments: { path: output } });
    if (saved?.isError) throw new Error("OpenBone could not save the retargeted project: " + toolText(saved));
    const pose = await invoke(client, "inspect_pose", { animation, time: at }, "inspecting the retargeted setup pose");
    const rendered = await invoke(client, "export_file", {
      format: "gif", out: preview, animation, fps, transparent: false
    }, "rendering the retargeted motion preview");
    return { project: output, track, animation, motion, validation, pose, preview: rendered.path ?? preview };
  } catch (error) {
    await unlink(output).catch(() => {});
    throw error;
  }
}
