import { access, copyFile, mkdir, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, resolve } from "node:path";

function textOf(result) {
  if (result?.isError) throw new Error((result.content ?? []).filter(x => x.type === "text").map(x => x.text).join("\n") || "OpenBone MCP call failed.");
  return (result?.content ?? []).filter(x => x.type === "text").map(x => x.text).join("\n");
}
async function call(client, name, args) {
  const raw = textOf(await client.callTool({ name, arguments: args }));
  try { return JSON.parse(raw); } catch {
    if (/^no issues found\.?$/iu.test(raw.trim()) || /^validation (passed|successful)\.?$/iu.test(raw.trim())) return { issues: [] };
    const saved = raw.trim().match(/^Saved\s+(.+?)\s+\(([\d.]+)\s*(B|KB|MB)\)/iu);
    if (saved) return { path: saved[1] };
    throw new Error("OpenBone returned an unreadable response from " + name + ": " + raw.slice(0, 200));
  }
}

/** Apply OpenBone's native mesh and skin-weight tools to explicit imported parts on a safe copy. */
export async function refineCharacterMeshes(client, options = {}) {
  if (!options.project) throw new Error("An input .obone project is required.");
  if (!Array.isArray(options.meshes) || !options.meshes.length) throw new Error("Supply explicit --mesh and --bones mappings.");
  const input = resolve(options.project);
  const output = resolve(options.output ?? input.replace(/\.obone$/iu, "-deformed.obone"));
  const preview = resolve(options.preview ?? output.replace(/\.obone$/iu, "-preview.png"));
  if (new Set([input, output, preview]).size !== 3) throw new Error("Source, output and preview paths must be different.");
  const seen = new Set();
  for (const mesh of options.meshes) {
    if (!mesh?.slot || !mesh?.attachment || !Array.isArray(mesh.bones) || !mesh.bones.length ||
        mesh.bones.some(b => typeof b !== "string" || !b.trim())) throw new Error("Each mesh needs a slot, attachment and explicit influencing bones.");
    const key = mesh.slot + "\0" + mesh.attachment;
    if (seen.has(key)) throw new Error("Duplicate slot/attachment mapping: " + key);
    seen.add(key);
  }
  const maxHull = options.maxHull ?? 48, interior = options.interior ?? 4;
  const maxInfluences = options.maxInfluences ?? 2, smoothing = options.smoothing ?? 0.35;
  const threshold = options.threshold ?? 0.03;
  if (!Number.isInteger(maxHull) || maxHull < 3 || maxHull > 200) throw new Error("maxHull must be 3..200.");
  if (!Number.isInteger(interior) || interior < 0 || interior > 32) throw new Error("interior must be 0..32.");
  if (!Number.isInteger(maxInfluences) || maxInfluences < 1 || maxInfluences > 4) throw new Error("maxInfluences must be 1..4.");
  if (!Number.isFinite(smoothing) || smoothing < 0 || smoothing > 1) throw new Error("smoothing must be between 0 and 1.");
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error("threshold must be between 0 and 1.");
  for (const path of [output, preview]) {
    try { await access(path); throw new Error("Refusing to overwrite existing file: " + path); }
    catch (e) { if (e.code !== "ENOENT") throw e; }
  }
  await mkdir(dirname(output), { recursive: true });
  await copyFile(input, output, constants.COPYFILE_EXCL);
  try {
    textOf(await client.callTool({ name: "open_project", arguments: { path: output } }));
    const meshes = [];
    for (const item of options.meshes) {
      const target = { slot: item.slot, attachment: item.attachment, ...(item.skin ? { skin: item.skin } : {}) };
      const traced = await call(client, "trace_mesh", { ...target, maxHull, interior });
      const weighted = await call(client, "auto_weights", { ...target, bones: item.bones, maxInfluences, falloff: options.falloff ?? 2 });
      const smoothed = await call(client, "smooth_weights", { ...target, strength: smoothing });
      const pruned = await call(client, "prune_weights", { ...target, threshold, maxInfluences });
      meshes.push({ ...target, bones: item.bones, traced, weighted, smoothed, pruned });
    }
    const validation = await call(client, "validate", { hints: true });
    if (Array.isArray(validation.issues) && validation.issues.length) throw new Error("Mesh refinement validation failed: " + JSON.stringify(validation.issues));
    textOf(await client.callTool({ name: "save_project", arguments: { path: output } }));
    const [pose, stats] = await Promise.all([call(client, "inspect_pose", {}), call(client, "get_stats", {})]);
    textOf(await client.callTool({ name: "render_frame", arguments: { showBones: false, showBoundingBoxes: false } }));
    const exported = await call(client, "export_file", { format: "png", out: preview, transparent: false });
    return { project: output, preview: exported.path ?? preview, meshes, validation, pose, stats };
  } catch (error) {
    await unlink(output).catch(() => {});
    await unlink(preview).catch(() => {});
    throw error;
  }
}
