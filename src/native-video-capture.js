import { access, copyFile, constants, mkdir, stat, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { toolText } from "./openbone-client.js";

function resultText(result) {
  return (result?.content ?? []).filter(item => item.type === "text").map(item => item.text).join("\n");
}

/**
 * Capture a reference video through OpenBone's connected editor tracker.
 * The source rig is copied first; tracking edits and saves only the copy.
 */
export async function captureNativeVideoMotion(client, options = {}) {
  if (!options.project) throw new Error("An input .obone project is required.");
  if (!options.video) throw new Error("A reference video is required.");
  if (!options.track) throw new Error("A destination .pose.json path is required.");
  const input = resolve(String(options.project));
  if (!input.toLowerCase().endsWith(".obone")) throw new Error("Input project must end in .obone.");
  const video = resolve(String(options.video));
  const track = resolve(String(options.track));
  const output = resolve(String(options.output ?? input.replace(/\.obone$/iu, "") + "-capture.obone"));
  const comparable = value => process.platform === "win32" ? value.toLowerCase() : value;
  const paths = { input: comparable(input), video: comparable(video), track: comparable(track), output: comparable(output) };
  if (paths.input === paths.output) throw new Error("Capture output must differ from the source project.");
  if (paths.input === paths.video || paths.track === paths.input || paths.track === paths.output || paths.track === paths.video || paths.output === paths.video) {
    throw new Error("Capture outputs must be separate from the source project and reference video.");
  }
  if (!track.toLowerCase().endsWith(".pose.json")) throw new Error("Pose-track output must end in .pose.json.");
  const start = Number(options.start ?? 0);
  const end = options.end == null ? undefined : Number(options.end);
  const at = Number(options.at ?? 0);
  const fps = options.fps == null ? undefined : Number(options.fps);
  if (!Number.isFinite(start) || start < 0 || (end != null && (!Number.isFinite(end) || end <= start))) {
    throw new Error("Capture range must have a non-negative start and an end greater than start.");
  }
  if (!Number.isFinite(at) || at < 0) throw new Error("Animation start must be non-negative.");
  if (fps != null && (!Number.isInteger(fps) || fps < 1 || fps > 120)) throw new Error("Capture FPS must be an integer from 1 to 120.");
  if (options.frontSide && !["left", "right"].includes(options.frontSide)) throw new Error("Front side must be left or right.");
  if (options.mapping !== undefined && (!options.mapping || typeof options.mapping !== "object" || Array.isArray(options.mapping))) {
    throw new Error("Bone mapping must be a JSON object.");
  }

  // Fail before contacting the editor or creating output folders when either input is missing.
  for (const [label, path] of [["Source OpenBone project", input], ["Reference video", video]]) {
    let details;
    try { details = await stat(path); }
    catch (error) { throw new Error(`${label} is missing or cannot be accessed: ${path}`, { cause: error }); }
    if (!details.isFile()) throw new Error(`${label} must be a regular file: ${path}`);
  }

  const available = new Set((await client.listTools()).tools?.map(tool => tool.name) ?? []);
  for (const name of ["open_project", "animate_from_video", "save_project"]) {
    if (!available.has(name)) throw new Error(`OpenBone MCP is missing native video-capture tool: ${name}`);
  }
  await mkdir(dirname(output), { recursive: true });
  await mkdir(dirname(track), { recursive: true });
  for (const destination of [output, track]) {
    try {
      await access(destination);
      throw new Error(`Refusing to overwrite an existing capture output: ${destination}`);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  let outputCreated = false;
  let trackingStarted = false;
  try {
    await copyFile(input, output, constants.COPYFILE_EXCL);
    outputCreated = true;
    const opened = await client.callTool({ name: "open_project", arguments: { path: output } });
    if (opened?.isError) throw new Error("OpenBone could not open the copied project: " + resultText(opened));
    const args = {
      path: video, saveTrack: track, at,
      ...(options.animation ? { animation: String(options.animation) } : {}),
      ...(start ? { start } : {}),
      ...(end == null ? {} : { end }),
      ...(fps == null ? {} : { fps }),
      ...(options.frontSide ? { frontSide: options.frontSide } : {}),
      ...(options.mapping && Object.keys(options.mapping).length ? { mapping: options.mapping } : {}),
      ...(options.mirror === true ? { mirror: true } : {}),
      ...(options.rootMotion ? { rootMotion: options.rootMotion } : {}),
      ...(options.mode ? { mode: options.mode } : {}),
      ...(options.smoothing == null ? {} : { smoothing: Number(options.smoothing) }),
      ...(options.tolerance == null ? {} : { tolerance: Number(options.tolerance) })
    };
    trackingStarted = true;
    const tracked = await client.callTool({ name: "animate_from_video", arguments: args });
    if (tracked?.isError) throw new Error("OpenBone video tracking failed. Confirm the editor is open and MCP is connected: " + resultText(tracked));
    const saved = await client.callTool({ name: "save_project", arguments: { path: output } });
    if (saved?.isError) throw new Error("OpenBone could not save the captured project: " + resultText(saved));
    return { project: output, video, track, tracking: resultText(tracked) || toolText(tracked), saved: true };
  } catch (error) {
    if (outputCreated) await unlink(output).catch(() => {});
    // The destination was proven absent before tracking began, so a partially
    // written pose file is ours to roll back even if the native call throws.
    if (trackingStarted) {
      try { await access(track); await unlink(track); } catch {}
    }
    throw error;
  }
}
