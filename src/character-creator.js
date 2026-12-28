import { mkdir } from "node:fs/promises";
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
    const saved = text.trim().match(/^Saved\s+(.+?)\s+\(([\d.]+)\s*(B|KB|MB)\)$/iu);
    if (saved) return { path: saved[1], size: Number(saved[2]), unit: saved[3], message: text.trim() };
    throw new Error(`OpenBone returned an unreadable response while ${label}: ${text.slice(0, 240)}`);
  }
}

async function invoke(client, name, args, label = name) {
  return parseToolJson(await client.callTool({ name, arguments: args }), label);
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
    iris: "#3d6575",
    mouth: "#813f42"
  };

  const bones = {};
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
    await invoke(client, "add_shape", {
      slot: slotId, name: key, shape, ...geometry, fill, stroke, strokeWidth
    }, `drawing ${key}`);
    return slotId;
  }

  // Legs: independent thigh, shin and foot chains.
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? -1 : 1;
    const thigh = await bone(`${side}-thigh`, root, sign * 13, -4, 39, 0);
    const shin = await bone(`${side}-shin`, thigh, 0, -39, 35, 0);
    const foot = await bone(`${side}-foot`, shin, 0, -35, 18, 0);
    await part(`${side}-trouser`, thigh, "rect", { x: 0, y: -17, width: 19, height: 43, radius: 8 }, palette.trousers);
    await part(`${side}-shin-piece`, shin, "rect", { x: 0, y: -15, width: 16, height: 36, radius: 7 }, palette.trousers);
    await part(`${side}-shoe`, foot, "ellipse", { x: 7, y: -2, width: 30, height: 15 }, palette.shoes);
  }

  // Arms are behind the torso; forearms and hands remain independently poseable.
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? -1 : 1;
    const upper = await bone(`${side}-upper-arm`, root, sign * 23, 55, 31, sign * 8);
    const fore = await bone(`${side}-forearm`, upper, 0, -31, 28, sign * -5);
    const hand = await bone(`${side}-hand`, fore, 0, -28, 12, 0);
    await part(`${side}-sleeve`, upper, "ellipse", { x: 0, y: -14, width: 20, height: 39 }, palette.shirt);
    await part(`${side}-forearm-skin`, fore, "ellipse", { x: 0, y: -13, width: 15, height: 32 }, palette.skin);
    await part(`${side}-palm`, hand, "ellipse", { x: 0, y: -3, width: 18, height: 17 }, palette.skin);
  }

  const torso = await bone("torso", root, 0, 0, 74);
  await part("shirt-body", torso, "rect", { x: 0, y: 34, width: 53, height: 72, radius: 13 }, palette.shirt);
  await part("shirt-badge", torso, "ellipse", { x: 0, y: 46, width: 15, height: 15 }, palette.accent, palette.outline, 2);

  const neck = await bone("neck", torso, 0, 72, 12);
  await part("neck-skin", neck, "rect", { x: 0, y: 1, width: 17, height: 22, radius: 5 }, palette.skin);

  const head = await bone("head", neck, 0, 18, 48);
  await part("face", head, "ellipse", { x: 0, y: 18, width: 59, height: 69 }, palette.skin);
  await part("hair-cap", head, "ellipse", { x: 0, y: 43, width: 62, height: 31 }, palette.hair);
  await part("hair-fringe", head, "polygon", { points: [-27, 38, -18, 53, -4, 42, 8, 54, 25, 39, 24, 30, -25, 28] }, palette.hair);
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? -1 : 1;
    await part(`${side}-eye-white`, head, "ellipse", { x: sign * 12, y: 17, width: 10, height: 15 }, palette.white, palette.outline, 1.5);
    await part(`${side}-iris`, head, "ellipse", { x: sign * 12, y: 16, width: 5, height: 8 }, palette.iris, palette.outline, 1);
  }
  await part("nose", head, "ellipse", { x: 0, y: 8, width: 5, height: 7 }, "#c98562", "#c98562", 0);

  // Native mouth attachments follow the same naming contract used by the
  // dialogue/lip-sync pipeline: one rest shape plus five phoneme-friendly poses.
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

  // A small native acting set: idle breath and a looping walk cycle.
  await invoke(client, "create_animation", { name: "Idle", duration: 2 }, "creating Idle animation");
  await invoke(client, "set_keys", {
    animation: "Idle", target: "bone", id: torso, property: "y",
    keys: [{ time: 0, value: 0 }, { time: 1, value: 2, curve: "easeInOut" }, { time: 2, value: 0 }]
  }, "keying idle breathing");
  await invoke(client, "create_animation", { name: "Walk", duration: 1 }, "creating Walk animation");
  for (const [id, phase] of [[bones["left-thigh"], 0], [bones["right-thigh"], 0.5]]) {
    await invoke(client, "set_keys", {
      animation: "Walk", target: "bone", id, property: "rotation",
      keys: [
        { time: 0, value: phase ? 22 : -22, curve: "easeInOut" },
        { time: 0.5, value: phase ? -22 : 22, curve: "easeInOut" },
        { time: 1, value: phase ? 22 : -22 }
      ]
    }, "keying walk legs");
  }
  for (const [id, phase] of [[bones["left-upper-arm"], 0], [bones["right-upper-arm"], 0.5]]) {
    await invoke(client, "set_keys", {
      animation: "Walk", target: "bone", id, property: "rotation",
      keys: [
        { time: 0, value: phase ? -16 : 16, curve: "easeInOut" },
        { time: 0.5, value: phase ? 16 : -16, curve: "easeInOut" },
        { time: 1, value: phase ? -16 : 16 }
      ]
    }, "keying walk arms");
  }

  const validation = await invoke(client, "validate", { hints: true }, "validating the generated character");
  const render = await client.callTool({ name: "render_frame", arguments: { showBones: false, showBoundingBoxes: false } });
  if (render?.isError) toolText(render);
  const previewPath = options.preview ?? output.replace(/\.obone$/iu, "-preview.png");
  const exported = await invoke(client, "export_file", {
    format: "png", out: previewPath, transparent: false, showBones: false
  }, "exporting the character preview");
  return {
    name, project: output, preview: exported.path ?? previewPath,
    bones: Object.keys(bones).length, animations: ["Idle", "Walk"],
    validation, exported
  };
}
