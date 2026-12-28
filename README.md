# OpenBone Scenario Brain

A lightweight, cross-platform project focused on one job: **turn a written 2D animation scenario into a timed OpenBone animation using a character rig that already exists in the project**.

This repository is an orchestration layer, not a replacement for OpenBone. OpenBone remains responsible for rigging, animation editing, rendering, validation and export. Its MCP server exposes those editor operations to the automation client.

## Current milestone: 0.9 — long-form segmentation planning and multi-character first pass

Implemented:
- Persian/English scenario compiler with character roles, actions and dialogue.
- Optional local Ollama interpretation for free-form story text, followed by deterministic schema validation.
- Continuous scene timeline and duration control.
- Read-only OpenBone MCP inspection and document validation.
- Action/dialogue matching against real animation clips, with explicit JSON overrides.
- Procedural editable keyframe generation for walk/run/jump/wave/talk/look/turn when a rig has recognizable bones but no matching clip, including hip translation for walking across a scene.
- State-machine construction through OpenBone MCP, clip speed adjustment, simulation, validation and GIF preview.
- Measured pose-boundary diagnostics: query OpenBone's evaluated world-space bone positions/rotations and local transforms at adjacent same-character clip boundaries.
- Occurrence-specific animation clips: each story beat gets a private copy of its source clip, preserving the original reusable animation. For rigs with a recognizable hip/pelvis/root bone, measured local root translation is rebased so each occurrence starts where the previous same-character beat ended; OpenBone re-inspects and verifies the new start pose. Source clips are never offset in place.
- Automatic short pose-handoff clips: when adjacent beats have different measured poses, create a transition animation using local bone x/y/rotation keyframes, insert it between the story states, then re-sample its start/end in OpenBone and verify the generated keyframes against the measured target poses. Handoff duration is included in simulation, GIF and video export.
- Optional MP4/WebM export through OpenBone when FFmpeg is installed.
- Rollback of newly added state-machine edits if simulation, validation or preview fails.
- Automated tests and Linux/Windows CI.
- A real OpenBone MCP integration test that creates temporary vector rigs, generates walk/talk/jump/wave/look/run/turn motions, clones each beat into an occurrence-specific clip, verifies cumulative root-position handoffs and pose handoffs, builds a seven-beat state machine, and renders a GIF plus an MP4 on Linux (GIF on Windows where FFmpeg is not installed).
- Optional multi-character builds: import one existing `.obone` rig per scenario character into a stage project, keep imported clips scoped to their owner, space the rigs across the stage, and generate missing motions against that character's own bones.
- Long-form segmentation planner: divide stories into bounded segments at beat boundaries while preserving global time, source scene/beat identity and character continuity references.

**Current limits:** multi-character builds require a separate existing `.obone` project for every declared character and a stage `.obone` project to receive them. The current staging pass spaces characters horizontally and sequences their beats one at a time; it does not yet provide dialogue-aware blocking, simultaneous acting, camera shots or automatic scene transitions. Complete previews remain limited to 20 seconds. Root-motion rebasing currently recognizes hip/pelvis/root bone names and skips the occurrence-copy pass if a matched source animation contains audio keys that cannot yet be copied losslessly. It preserves source clips by creating a separate animation for each beat. It does not yet maintain camera/scene continuity; long-form segments are still planning manifests rather than independently rendered clips joined into one film. Procedural motion is a conservative first pass driven by bone names; it is not full-body motion capture or high-quality acting. Dialogue gestures are not phoneme-accurate lip sync. It refuses unmatched dialogue instead of replacing it with idle.

### Long-form planning (new first pass)

Stories can now be split into render-sized segments without cutting an action or dialogue beat in half:

```bash
node src/cli.js segment story.txt --max-seconds 20 --max-beats 12 --ollama
```

This writes a `.segments.json` manifest with stable source scene/beat IDs, global source timestamps, segment-local timestamps, participating character IDs and previous/next segment links. If a single beat exceeds the requested segment limit, the planner stops with a clear error rather than silently cutting dialogue or motion.

This is a **planning milestone only**: it does not yet render each segment or guarantee pose/camera continuity. The manifest explicitly avoids inventing screen positions or poses. The current build now measures adjacent same-character clip boundaries with OpenBone's `inspect_pose` and reports world-space pose differences. This is diagnostic only: it does not yet apply a measured end pose to the next segment or join multi-segment video. The next implementation step is engine-side segment rendering, measured end-pose handoff and a continuity check before joining outputs.

## Requirements

- Node.js 20 or newer.
- Run `npm install` once.
- `npm install` installs the pinned OpenBone MCP server (0.6.2); subsequent runs use the local binary. If it is absent, the launcher falls back to pinned `npx`.
- Free-form story interpretation requires a local Ollama server and the selected model.
- GIF preview does not require FFmpeg.
- MP4/WebM export requires FFmpeg on PATH.

## Run

```bash
npm install
npm test
npm run check
node src/cli.js examples/short-scene.txt --out short-scene.plan.json
node src/cli.js interpret story.txt --model qwen2.5:3b
node src/cli.js inspect path/to/character.obone
node src/cli.js prepare story.txt --project path/to/character.obone --ollama
node src/cli.js build story.txt --project path/to/stage.obone --character sara=path/to/sara.obone --character ali=path/to/ali.obone --ollama --export mp4
```

The `build` command modifies the selected OpenBone stage project by importing each `--character id=rig.obone` rig, adding generated helper animations when needed and creating a new state machine. For a single existing rig, `--character` remains optional. It validates the document, simulates the sequence and renders a uniquely named GIF preview. Add `--export mp4` for a video file. If sequence validation or rendering fails, it attempts to undo new edits; if optional MP4 export fails, it keeps the valid state machine and GIF and reports the export error.

Run the real engine integration check with `npm run test:openbone`. It creates and removes its own temporary project and preview.

See [local Ollama interpretation](docs/ollama-interpreter.md) for model and endpoint options, and [procedural motion generation](docs/procedural-motion.md) for the first generated keyframe actions.
