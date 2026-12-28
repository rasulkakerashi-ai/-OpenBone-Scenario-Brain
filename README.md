# OpenBone Scenario Brain

A lightweight, cross-platform project focused on one job: **turn a written 2D animation scenario into a structured plan that can be checked against an OpenBone character rig and then executed through OpenBone**.

This repository is an orchestration layer, not a replacement for OpenBone. OpenBone remains responsible for rigging, animation editing, rendering, validation and export. Its MCP server exposes those editor operations to an automation client.

## Current milestone: 0.3 — scenario compiler, MCP inspection and clip matching

Implemented:
- A small, explicit scenario text format (English and Persian labels).
- Character and role declarations.
- Action and character-dialogue beats on a continuous timeline.
- A read-only OpenBone MCP inspection command: discover tools, open a project, inspect its skeleton and animations, and validate it.
- A preparation command that maps scenario beats to existing animation clips, with explicit JSON overrides.
- Automated tests and Linux/Windows CI.

**Important:** this milestone can compile and prepare a scenario, but it does not yet create a finished animation. Actual state-machine construction and rendered export are the next milestone. Multi-character scene composition is also not yet implemented; a multi-character plan is blocked rather than misrepresented as executable.

## Requirements

- Node.js 20 or newer.
- Run `npm install` once.
- OpenBone MCP server is downloaded on first inspection via `npx`; first use needs internet access.

## Run

```bash
npm install
npm test
npm run check
node src/cli.js examples/short-scene.txt --out short-scene.plan.json
node src/cli.js inspect path/to/character.obone
node src/cli.js prepare examples/short-scene.txt --project path/to/character.obone
```

## Project principles

1. Scenario-to-animation is the product; this is not a general chatbot.
2. Characters speak their own dialogue. Narration is not silently substituted for character dialogue.
3. Keep the planner small and runnable on modest Windows hardware.
4. Use OpenBone's public MCP/CLI interfaces; do not fork or modify its engine.
5. Every animation must be rendered and validated before it is called complete.
6. Develop and test in Linux and Windows CI; reserve the final hands-on acceptance test for the user's Windows PC.

See [architecture](docs/architecture.md), [scenario format](docs/scenario-format.md), [MCP integration](docs/openbone-integration.md) and [action matching](docs/action-matching.md).
