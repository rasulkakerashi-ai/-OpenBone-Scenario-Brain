import { copyFile, mkdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { connectOpenBone } from "./openbone-client.js";
import { buildSequenceWithClient } from "./state-machine-builder.js";
import { buildSegmentRenderPlan, segmentScenarioPlan } from "./segment-planner.js";

function safeName(value) {
  return String(value).normalize("NFKD").replace(/[^a-zA-Z0-9]+/gu, "_").replace(/^_+|_+$/gu, "").toLowerCase().slice(0, 48) || "story";
}

function requireFile(path, minimumBytes, label) {
  return stat(path).then(info => {
    if (!info.isFile() || info.size < minimumBytes) {
      throw new Error(label + " was not produced as a valid non-empty file: " + path);
    }
    return info;
  });
}

/**
 * Render each story segment in a fresh copy of the same stage project.
 * Measured per-character root positions are carried into the next segment;
 * the fixed stage artboard keeps the camera framing identical across renders.
 */
export async function renderSegmentedSequenceWithClient(client, projectPath, plan, options = {}) {
  const maxDuration = options.maxSegmentDuration ?? 20;
  if (maxDuration > 20) {
    throw new Error("OpenBone's current sequence renderer supports segments up to 20 seconds; use --max-seconds 20 or less.");
  }
  if (options.allowFfmpegPostProcessing !== true) {
    throw new Error("Long-form MP4 joining is disabled until animation quality is explicitly accepted. Set OPENBONE_QUALITY_ACCEPTED=true only after acceptance.");
  }
  throw new Error("Segmented rendering is temporarily disabled in native-only mode: the previous cross-segment root-motion rebasing authored custom keyframes. Use a single native OpenBone motion clip/scene until a verified native cross-segment workflow is available.");
  const ffmpeg = options.ffmpegPath ?? process.env.FFMPEG_PATH ?? (process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  const ffmpegCheck = spawnSync(ffmpeg, ["-version"], { encoding: "utf8", windowsHide: true });
  if (ffmpegCheck.error || ffmpegCheck.status !== 0) {
    throw new Error("FFmpeg is required to join rendered segments. Install FFmpeg or set FFMPEG_PATH.");
  }

  if (plan.characters.length > 1 && !options.characterProjects) {
    throw new Error("Segmented multi-character rendering needs one --character id=rig.obone path for every declared character so stage positions remain stable.");
  }
  const baseProject = resolve(projectPath);
  const outputDir = resolve(options.outputDir ?? join(process.cwd(), safeName(plan.title) + "-rendered"));
  await mkdir(outputDir, { recursive: true });
  const segmented = segmentScenarioPlan(plan, {
    maxDuration,
    maxBeats: options.maxSegmentBeats ?? 12
  });
  const rootPositions = { ...(options.initialRootPositions ?? {}) };
  const rendered = [];
  const crossSegmentRootChecks = [];
  const dialogueAudio = options.dialogueAudio
    ? Object.fromEntries(Object.entries(options.dialogueAudio).map(([beatId, path]) => [beatId, resolve(dirname(baseProject), path)]))
    : undefined;

  for (const segment of segmented.segments) {
    const renderPlan = buildSegmentRenderPlan(plan, segment);
    const stagePath = join(outputDir, segment.id + ".obone");
    const previewPath = join(outputDir, segment.id + ".gif");
    const videoPath = join(outputDir, segment.id + ".mp4");
    await copyFile(baseProject, stagePath);

    const characterProjects = options.characterProjects
      ? Object.fromEntries(renderPlan.characters.map(character => {
          const path = options.characterProjects[character.id];
          if (!path) throw new Error('Missing --character rig path for "' + character.id + '" in ' + segment.id + ".");
          return [character.id, path];
        }))
      : undefined;

    const result = await buildSequenceWithClient(client, stagePath, renderPlan, {
      mapping: options.mapping ?? {},
      name: safeName(plan.title) + "_" + segment.id,
      characterProjects,
      characterOrder: plan.characters.map(character => character.id),
      previewPath,
      exportFormat: "mp4",
      exportPath: videoPath,
      initialRootPositions: rootPositions,
      dialogueAudio,
      mouthSlots: options.mouthSlots,
      mouthMappings: options.mouthMappings
    });

    if (result.status !== "preview-rendered") {
      throw new Error("OpenBone did not render " + segment.id + ".");
    }
    const gifInfo = await requireFile(previewPath, 100, segment.id + " GIF preview");
    const mp4Info = await requireFile(videoPath, 1000, segment.id + " MP4 segment");
    if (result.exportError || !result.exportResult) {
      throw new Error("OpenBone MP4 export failed for " + segment.id + ": " + (result.exportError ?? "no export result"));
    }

    if (result.rootMotionRebase.status !== "applied" || result.rootMotionRebase.missingRootCharacters?.length) {
      throw new Error(
        "Cannot guarantee character continuity for " + segment.id + ": " +
        (result.rootMotionRebase.reason ?? "missing root-motion bone for " + (result.rootMotionRebase.missingRootCharacters ?? []).join(", "))
      );
    }
    for (const check of result.rootMotionRebase.verified.filter(item => item.carriedFromPreviousSegment)) {
      crossSegmentRootChecks.push({
        segmentId: segment.id,
        beatId: check.beatId,
        characterRootId: check.rootBoneId,
        startError: check.startError
      });
    }
    Object.assign(rootPositions, result.rootMotionRebase.finalRootPositions);

    rendered.push({
      id: segment.id,
      index: segment.index,
      sourceStart: segment.sourceStart,
      sourceEnd: segment.sourceEnd,
      duration: segment.duration,
      renderDuration: result.duration,
      project: basename(stagePath),
      gif: basename(previewPath),
      gifBytes: gifInfo.size,
      mp4: basename(videoPath),
      mp4Bytes: mp4Info.size,
      facialActing: result.facialActing ?? [],
      rootMotionRebase: result.rootMotionRebase
    });
  }

  const concatList = join(outputDir, "segments.concat.txt");
  await writeFile(concatList, rendered.map(item => "file '" + item.mp4 + "'").join("\n") + "\n", "utf8");
  const finalVideo = resolve(options.finalVideoPath ?? join(outputDir, safeName(plan.title) + ".mp4"));
  let joined = spawnSync(ffmpeg, [
    "-y", "-f", "concat", "-safe", "0", "-i", concatList,
    "-c", "copy", finalVideo
  ], { cwd: outputDir, encoding: "utf8", windowsHide: true });
  let joinMode = "stream-copy";
  if (joined.error || joined.status !== 0) {
    joined = spawnSync(ffmpeg, [
      "-y", "-f", "concat", "-safe", "0", "-i", concatList,
      "-map", "0:v:0", "-map", "0:a?",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
      "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", finalVideo
    ], { cwd: outputDir, encoding: "utf8", windowsHide: true });
    joinMode = "re-encoded";
  }
  if (joined.error || joined.status !== 0) {
    throw new Error("FFmpeg could not join the rendered segments: " + (joined.stderr || joined.error?.message || "unknown error"));
  }
  const finalInfo = await requireFile(finalVideo, 1000, "Joined story video");

  const manifest = {
    status: "segmented-video-rendered",
    title: plan.title,
    fps: plan.fps,
    totalDuration: plan.duration,
    renderedDuration: Number(rendered.reduce((sum, item) => sum + item.renderDuration, 0).toFixed(3)),
    segmentCount: rendered.length,
    joinMode,
    camera: "Fixed stage artboard copied unchanged for every segment.",
    rootContinuity: {
      status: options.characterProjects ? "measured-and-carried" : "single-project-fixed-stage",
      checks: crossSegmentRootChecks
    },
    facialActing: rendered.flatMap(item => item.facialActing),
    segments: rendered.map(({ rootMotionRebase, ...item }) => item),
    finalVideo: basename(finalVideo),
    finalVideoBytes: finalInfo.size
  };
  const manifestPath = join(outputDir, "render-manifest.json");
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return {
    ...manifest,
    outputDir,
    finalVideoPath: finalVideo,
    manifestPath,
    segmentDetails: rendered
  };
}

export async function renderSegmentedSequenceOnProject(projectPath, plan, options = {}) {
  const client = await connectOpenBone(options.connection ?? {});
  try {
    return await renderSegmentedSequenceWithClient(client, projectPath, plan, options);
  } finally {
    await client.close().catch(() => {});
  }
}
