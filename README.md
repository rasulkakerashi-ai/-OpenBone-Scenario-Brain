# OpenBone Scenario Brain

A lightweight, cross-platform project focused on one job: **turn a written 2D animation scenario into a timed OpenBone animation using a character rig that already exists in the project**.

This repository is an orchestration layer, not a replacement for OpenBone. OpenBone remains responsible for rigging, animation editing, rendering, validation and export. Its MCP server exposes those editor operations to the automation client.

## Current milestone: 1.0 — real segmented rendering and video joining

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
- Long-form renderer: split stories at beat boundaries, render every segment in a fresh copy of the same OpenBone stage, export per-segment GIF/MP4 previews, carry measured per-character root positions into later segments, and join MP4s with FFmpeg. Each segment uses the same stage artboard and stable character placement based on the full story cast.

**Current limits:** multi-character builds require a separate existing `.obone` project for every declared character and a stage `.obone` project to receive them. Characters are spaced horizontally in stable cast order and their beats are still sequenced one after another; simultaneous acting, dialogue-aware blocking and interaction choreography are not implemented. Each OpenBone render is limited to 20 seconds; longer stories are split and joined by the new segmented renderer. Cross-segment continuity currently carries measured hip/pelvis/root translation and holds the same fixed stage artboard/camera framing. Full-body pose handoffs across segment boundaries, camera pans/zooms/shots, scene transitions and audio mixing are not yet implemented. Root-motion rebasing recognizes hip/pelvis/root bone names and stops if matched source clips contain audio keys that cannot yet be copied losslessly. Procedural motion remains a conservative bone-name-driven first pass, not motion capture or professional acting; dialogue gestures are not phoneme-accurate lip sync. Unmatched dialogue is not silently replaced with idle.

### Long-form rendering

Stories can be rendered as real OpenBone segments and joined into one MP4 without cutting an action or dialogue beat in half:

```bash
node src/cli.js render-segments story.txt \
  --project path/to/clean-stage.obone \
  --character sara=path/to/sara.obone \
  --character ali=path/to/ali.obone \
  --max-seconds 18 --max-beats 10 \
  --out-dir rendered-story --ollama
```

The command creates a separate stage-project copy for each segment, renders a GIF preview and MP4 for every segment, carries measured root positions forward per character, then joins the MP4 files with FFmpeg. It writes `render-manifest.json` with source time ranges, actual render durations, file sizes and cross-segment root-continuity checks. The fixed stage artboard is copied unchanged, and multi-character spacing uses the full story cast order so a character does not jump horizontally just because another character is absent from one segment.

The existing `segment` command still writes a planning-only `.segments.json` manifest without touching OpenBone. If a beat exceeds the segment limit, rendering stops rather than silently cutting dialogue or motion. Use a clean stage project as the `--project` input; the renderer copies it for each segment. Multi-character stories need one `--character id=rig.obone` argument per declared character. FFmpeg is required for MP4 joining. Segment renders currently carry root translation and fixed camera framing; full-body pose handoffs across segment boundaries, camera moves, scene transitions and audio mixing remain future work.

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
