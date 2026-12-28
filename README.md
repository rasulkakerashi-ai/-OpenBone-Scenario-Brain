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
- Procedural editable keyframe generation for walk/run/jump/wave/talk/look/turn when a rig has recognizable bones but no matching clip, including hip translation for walking across a scene.\n- State-machine construction through OpenBone MCP, clip speed adjustment, simulation, validation and GIF preview.
- Rollback of newly added state-machine edits if simulation, validation or preview fails.
- Automated tests and Linux/Windows CI.
- A real OpenBone MCP integration test that creates a temporary vector rig, adds walk/talk clips, builds a scenario state machine and renders a GIF.

**Current limits:** the first executor accepts one character rig and complete previews up to 20 seconds. Procedural motion is a conservative first pass driven by bone names; it is not full-body motion capture or high-quality acting. Multi-character staging, long-form segmentation and MP4 export are subsequent milestones. It refuses unmatched dialogue instead of replacing it with idle.

## Requirements

- Node.js 20 or newer.
- Run `npm install` once.
- OpenBone MCP server is downloaded on first use via `npx`; first use needs internet access.
- Free-form story interpretation requires a local Ollama server and the selected model.
- GIF preview does not require FFmpeg.

## Run

```bash
npm install
npm test
npm run check
node src/cli.js examples/short-scene.txt --out short-scene.plan.json
node src/cli.js interpret story.txt --model qwen2.5:3b
node src/cli.js inspect path/to/character.obone
node src/cli.js prepare story.txt --project path/to/character.obone --ollama
node src/cli.js build story.txt --project path/to/character.obone --ollama
```

The `build` command modifies the selected OpenBone project by adding a new state machine. It first validates the existing document, only uses existing clips, simulates the sequence and renders a uniquely named GIF preview. If a later step fails, it attempts to undo the new edits.

Run the real engine integration check with `npm run test:openbone`. It creates and removes its own temporary project and preview.

See [local Ollama interpretation](docs/ollama-interpreter.md) for model and endpoint options, and [procedural motion generation](docs/procedural-motion.md) for the first generated keyframe actions.
