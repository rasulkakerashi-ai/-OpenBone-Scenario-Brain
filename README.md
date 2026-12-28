# OpenBone Scenario Brain

A lightweight, cross-platform project focused on one job: **turn a written 2D animation scenario into a structured, timed plan that can be executed through OpenBone**.

This repository is an orchestration layer, not a replacement for OpenBone. OpenBone remains responsible for rigging, animation editing, rendering, validation and export. Its MCP server exposes those editor operations to an automation client.

## Current milestone: 0.2 — scenario compiler + MCP inspection

Implemented:
- A small, explicit scenario text format (English and Persian labels).
- Character and role declarations.
- Action and character-dialogue beats.
- Deterministic timing and a machine-readable animation plan.
- A read-only OpenBone MCP inspection command: discover tools, open a project, inspect its skeleton and animations, and validate it.
- Automated tests and Linux/Windows CI.

**Important:** scenario compilation produces a plan JSON. The inspect command reads an existing `.obone` project. This milestone does not yet turn a plan into a finished animation. The next milestone is rig-aware motion generation and OpenBone MCP editing, followed by render-based quality checks.

## Requirements

- Node.js 20 or newer.
- OpenBone MCP server is downloaded on first inspection via `npx`; first use needs internet access.
- The scenario compiler itself has no runtime dependency beyond Node.js.

## Run

```bash
npm install
npm test
npm run check
node src/cli.js examples/short-scene.txt --out short-scene.plan.json
node src/cli.js inspect path/to/character.obone
```

## Project principles

1. Scenario-to-animation is the product; this is not a general chatbot.
2. Characters speak their own dialogue. Narration is not silently substituted for character dialogue.
3. Keep the planner small and runnable on modest Windows hardware.
4. Use OpenBone's public MCP/CLI interfaces; do not fork or modify its engine.
5. Every animation must be rendered and validated before it is called complete.
6. Develop and test in Linux and Windows CI; reserve the final hands-on acceptance test for the user's Windows PC.

See [architecture](docs/architecture.md), [scenario format](docs/scenario-format.md) and [MCP integration](docs/openbone-integration.md).
