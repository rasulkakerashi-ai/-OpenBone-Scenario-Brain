import { copyFile, mkdir, readFile, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, resolve } from "node:path";
import { toolText } from "./openbone-client.js";
import { transferNativeSceneBehavior } from "./native-scene-behavior.js";

function parseToolJson(result, label) {
  const text = toolText(result);
  try { return JSON.parse(text); }
  catch {
    if (/^no issues found\.?$/iu.test(text.trim())) return { issues: [], message: text.trim() };
    if (/^validation (passed|successful)\.?$/iu.test(text.trim())) return { issues: [], message: text.trim() };
    const saved = text.trim().match(/^Saved\s+(.+?)\s+\(([\d.]+)\s*(B|KB|MB)\)(?:\s+.*)?$/iu);
    if (saved) return { path: saved[1], size: Number(saved[2]), unit: saved[3], message: text.trim() };
    throw new Error(`OpenBone returned an unreadable response while ${label}: ${text.slice(0, 240)}`);
  }
}

async function invoke(client, name, args, label = name) {
  return parseToolJson(await client.callTool({ name, arguments: args }), label);
}

function parseAnimationList(value) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.some(name => typeof name !== "string" || !name.trim())) {
    throw new Error("Animation selection must be an array of non-empty clip names.");
  }
  return [...new Set(value.map(name => name.trim()))];
}

/**
 * Transfer existing animation clips with OpenBone's native retarget_animations tool.
 * The user's target project is copied first; its source file is never overwritten.
 */
export async function retargetNativeAnimations(client, options = {}) {
  if (!options.project) throw new Error("A target .obone project is required.");
  if (!options.source) throw new Error("A source .obone motion project is required.");
  const input = resolve(String(options.project));
  const source = resolve(String(options.source));
  if (input === source) throw new Error("The target and source motion projects must be different files.");
  const output = resolve(options.output ?? input.replace(/\.obone$/iu, "-retargeted.obone"));
  if (input === output || source === output) throw new Error("Retarget output must be separate from both source projects.");
  const onConflict = options.onConflict ?? "rename";
  if (!["rename", "replace", "skip"].includes(onConflict)) throw new Error("Conflict handling must be rename, replace or skip.");
  const animations = parseAnimationList(options.animations);
  if (options.mapping !== undefined && (!options.mapping || typeof options.mapping !== "object" || Array.isArray(options.mapping) || Object.entries(options.mapping).some(([bone, sourceBone]) => !bone.trim() || !(sourceBone === null || (typeof sourceBone === "string" && sourceBone.trim()))))) {
    throw new Error("Bone mapping must be a JSON object.");
  }
  if (options.scale !== undefined && (!Number.isFinite(Number(options.scale)) || Number(options.scale) <= 0)) {
    throw new Error("Retarget scale must be a positive number.");
  }
  const sourceDocument = JSON.parse(await readFile(source, "utf8"));
  if (!Array.isArray(sourceDocument?.skeleton?.bones) || !Array.isArray(sourceDocument?.animations) || !sourceDocument.animations.length) {
    throw new Error("The source project must contain an OpenBone skeleton and at least one native animation clip.");
  }
  const availableNames = sourceDocument.animations.map(animation => animation?.name).filter(name => typeof name === "string");
  const selected = animations ?? availableNames;
  const missing = selected.filter(name => !availableNames.includes(name));
  if (missing.length) throw new Error("Source animation clip(s) not found: " + missing.join(", "));
  if (!selected.length) throw new Error("No native animation clips were selected.");

  const defaultPreview = output.replace(/\.obone$/iu, "") + "-retarget-preview.gif";
  const preview = resolve(options.preview ?? defaultPreview);
  if ([input, source, output].includes(preview)) throw new Error("Retarget preview must use a separate path.");
  await mkdir(dirname(output), { recursive: true });
  await mkdir(dirname(preview), { recursive: true });
  await copyFile(input, output, constants.COPYFILE_EXCL);
  let mutated = false;
  try {
    const opened = await client.callTool({ name: "open_project", arguments: { path: output } });
    if (opened?.isError) throw new Error("OpenBone could not open the target project copy: " + toolText(opened));
    const before = await invoke(client, "get_document", { section: "animations" }, "reading target animation clips");
    const beforeAnimations = Array.isArray(before) ? before : [];
    const beforeNames = new Set(beforeAnimations.map(animation => animation?.name).filter(Boolean));
    const retarget = await invoke(client, "retarget_animations", {
      document: sourceDocument,
      animations: selected,
      ...(options.mapping && Object.keys(options.mapping).length ? { mapping: options.mapping } : {}),
      ...(options.scale !== undefined ? { scale: Number(options.scale) } : {}),
      onConflict
    }, "retargeting native animation clips");
    mutated = true;
    const after = await invoke(client, "get_document", { section: "animations" }, "checking retargeted animation clips");
    const afterAnimations = Array.isArray(after) ? after : [];
    const addedAnimations = afterAnimations.filter(animation => animation?.name && !beforeNames.has(animation.name));
    if (!addedAnimations.length && onConflict !== "replace") {
      throw new Error("OpenBone did not add any animation clips. Check the source rig compatibility and conflict setting.");
    }
    let behaviorTransfer = null;
    if (options.behaviorMachine) {
      const targetDocument = await invoke(client, "get_document", { section: "all" }, "checking target compatibility for native scene behavior");
      behaviorTransfer = await transferNativeSceneBehavior(client, {
        sourceDocument,
        targetDocument,
        machineName: options.behaviorMachine,
        targetMachineName: options.targetBehaviorMachine
      });
    }
    const validation = await invoke(client, "validate", { hints: true }, "validating the retargeted project");
    if (validation.valid === false || validation.ok === false || (Array.isArray(validation.issues) && validation.issues.length)) {
      throw new Error("Retargeted project validation failed: " + JSON.stringify(validation.issues));
    }
    const saved = await client.callTool({ name: "save_project", arguments: { path: output } });
    if (saved?.isError) throw new Error("OpenBone could not save the retargeted project: " + toolText(saved));
    const previewAnimation = addedAnimations[0]?.name ?? selected[0];
    let previewResult;
    let previewError;
    try {
      const rendered = await client.callTool({
        name: "render_gif",
        arguments: { animation: previewAnimation, out: preview, fps: 24, scale: 1.5, showBones: false }
      });
      if (rendered?.isError) throw new Error(toolText(rendered));
      const previewBytes = await readFile(preview);
      if (previewBytes.subarray(0, 3).toString("ascii") !== "GIF") {
        throw new Error("OpenBone render_gif did not create a valid GIF file.");
      }
      previewResult = { path: preview, size: previewBytes.length, message: toolText(rendered) };
    } catch (error) {
      previewError = error.message;
    }
    return {
      status: "retargeted",
      project: output,
      source,
      selectedAnimations: selected,
      addedAnimations: addedAnimations.map(animation => ({
        id: animation.id ?? null,
        name: animation.name,
        duration: animation.duration ?? null,
        timelines: Array.isArray(animation.timelines) ? animation.timelines.length : null
      })),
      retarget: {
        mapping: retarget.mapping ?? {},
        scale: retarget.scale ?? null,
        report: retarget
      },
      validation,
      ...(behaviorTransfer ? { behaviorTransfer } : {}),
      preview: previewResult?.path ?? (previewError ? null : preview),
      ...(previewError ? { previewError } : {})
    };
  } catch (error) {
    if (mutated) await client.callTool({ name: "undo", arguments: {} }).catch(() => {});
    await unlink(output).catch(() => {});
    await unlink(preview).catch(() => {});
    throw error;
  }
}
