# OpenBone Scenario Brain

A lightweight, cross-platform project focused on one job: **turn a written 2D animation scenario into a structured, timed plan that can be executed through OpenBone**.

This repository is an orchestration layer, not a replacement for OpenBone. OpenBone remains responsible for rigging, animation editing, rendering, validation and export. Its MCP server exposes those editor operations to an automation client.

## Current milestone: 0.1 — scenario compiler

The first milestone provides:
- A small, explicit scenario text format (English and Persian labels).
- Character and role declarations.
- Action and character-dialogue beats.
- Deterministic timing and a machine-readable animation plan.
- Automated tests and Linux/Windows CI.

**Important:** this milestone produces a plan JSON file. It does not yet create a finished `.obone` animation. The next milestone is the OpenBone MCP executor, followed by rig-aware motion generation and render-based checks.

## Requirements

- Node.js 20 or newer.
- No npm dependencies for the scenario compiler.
- OpenBone editor / MCP server will be required for the animation-execution milestone.

## Run

```bash
npm test
npm run check
node src/cli.js examples/short-scene.txt --out build/short-scene.plan.json
```

The output is a JSON plan containing scenes, timed beats, character roles, actions and dialogue.

## Project principles

1. Scenario-to-animation is the product; this is not a general chatbot.
2. Characters speak their own dialogue. Narration is not silently substituted for character dialogue.
3. Keep the planner small and runnable on modest Windows hardware.
4. Use OpenBone's public MCP/CLI interfaces; do not fork or modify its engine.
5. Every animation must be rendered and validated before it is called complete.
6. Develop and test in Linux and Windows CI; reserve the final hands-on acceptance test for the user's Windows PC.

See [architecture](docs/architecture.md) and [scenario format](docs/scenario-format.md).
