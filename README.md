# OpenBone Scenario Brain

A lightweight, cross-platform project focused on one job: **turn a written 2D animation scenario into a timed OpenBone animation using a character rig that already exists in the project**.

This repository is an orchestration layer, not a replacement for OpenBone. OpenBone remains responsible for rigging, animation editing, rendering, validation and export. Its MCP server exposes those editor operations to the automation client.

## Current milestone: 0.7 — rig-aware procedural keyframe generation

Implemented:
- Persian/English scenario compiler with character roles, actions and dialogue.
- Optional local Ollama interpretation for free-form story text, followed by deterministic schema validation.
- Continuous scene timeline and duration control.
- Read-only OpenBone MCP inspection and document validation.
- Action/dialogue matching against real animation clips, with explicit JSON overrides.
- Procedural editable keyframe generation for walk/run/jump/wave/talk/look/turn when a rig has recognizable bones but no matching clip, including hip translation for walking across a scene.
- State-machine construction through OpenBone MCP, clip speed adjustment, simulation, validation and GIF preview.
- Optional MP4/WebM export through OpenBone when FFmpeg is installed.
- Rollback of newly added state-machine edits if simulation, validation or preview fails.
- Automated tests and Linux/Windows CI.
- A real OpenBone MCP integration test that creates a temporary vector rig, generates walk/talk/jump/wave/look/run/turn motions, builds a seven-beat state machine and renders a GIF on Linux and Windows.

**Current limits:** the first executor accepts one character rig and complete previews up to 20 seconds. Procedural motion is a conservative first pass driven by bone names; it is not full-body motion capture or high-quality acting. Multi-character staging and long-form segmentation are subsequent milestones. Dialogue gestures are not phoneme-accurate lip sync. It refuses unmatched dialogue instead of replacing it with idle.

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
node src/cli.js build story.txt --project path/to/character.obone --ollama --export mp4
```

The `build` command modifies the selected OpenBone project by adding generated helper animations when needed and a new state machine. It validates the document, simulates the sequence and renders a uniquely named GIF preview. Add `--export mp4` for a video file. If sequence validation or rendering fails, it attempts to undo new edits; if optional MP4 export fails, it keeps the valid state machine and GIF and reports the export error.

Run the real engine integration check with `npm run test:openbone`. It creates and removes its own temporary project and preview.

See [local Ollama interpretation](docs/ollama-interpreter.md) for model and endpoint options, and [procedural motion generation](docs/procedural-motion.md) for the first generated keyframe actions.
