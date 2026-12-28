# OpenBone Scenario Brain

A lightweight, cross-platform project focused on one job: **turn a written 2D animation scenario into a timed OpenBone animation using a character rig that already exists in the project**.

This repository is an orchestration layer, not a replacement for OpenBone. OpenBone remains responsible for rigging, animation editing, rendering, validation and export. Its MCP server exposes those editor operations to the automation client.

## Current milestone: 0.5 — tested scenario-to-GIF pipeline

Implemented:
- Persian/English scenario compiler with character roles, actions and dialogue.
- Continuous scene timeline and duration control.
- Read-only OpenBone MCP inspection and document validation.
- Action/dialogue matching against real animation clips, with explicit JSON overrides.
- State-machine construction through OpenBone MCP, clip speed adjustment, simulation, validation and GIF preview.
- Rollback of newly added state-machine edits if simulation, validation or preview fails.
- Automated tests and Linux/Windows CI.
- A real OpenBone MCP integration test that creates a temporary vector rig, adds walk/talk clips, builds a scenario state machine and renders a GIF.

**Current limits:** the first executor accepts one character rig and complete previews up to 20 seconds. Multi-character staging, long-form segmentation and MP4 export are subsequent milestones. It refuses unmatched dialogue instead of replacing it with idle.

## Requirements

- Node.js 20 or newer.
- Run `npm install` once.
- OpenBone MCP server is downloaded on first use via `npx`; first use needs internet access.
- GIF preview does not require FFmpeg.

## Run

```bash
npm install
npm test
npm run check
node src/cli.js examples/short-scene.txt --out short-scene.plan.json
node src/cli.js inspect path/to/character.obone
node src/cli.js prepare examples/short-scene.txt --project path/to/character.obone
node src/cli.js build examples/short-scene.txt --project path/to/character.obone
```

The `build` command modifies the selected OpenBone project by adding a new state machine. It first validates the existing document, only uses existing clips, simulates the sequence and renders a uniquely named GIF preview. If a later step fails, it attempts to undo the new edits.

Run the real engine integration check with `npm run test:openbone`. It creates and removes its own temporary project and preview.

## Project principles

1. Scenario-to-animation is the product; this is not a general chatbot.
2. Characters speak their own dialogue. Narration is not silently substituted for character dialogue.
3. Keep the planner small and runnable on modest Windows hardware.
4. Use OpenBone's public MCP/CLI interfaces; do not fork or modify its engine.
5. Every animation must be rendered and validated before it is called complete.
6. Develop and test in Linux and Windows CI; reserve the final hands-on acceptance test for the user's Windows PC.

See [architecture](docs/architecture.md), [scenario format](docs/scenario-format.md), [MCP integration](docs/openbone-integration.md) and [action matching](docs/action-matching.md).
