# Architecture and delivery plan

## Boundary

OpenBone is the animation engine. This repository owns the scenario workflow around it:

```text
Written scenario
      |
      v
Scenario parser ----> validation
      |
      v
Timed scene plan (JSON)
      |
      v
Rig-aware action planner
      |
      v
OpenBone MCP executor
      |
      v
OpenBone document (.obone)
      |
      +----> render frame / GIF
      |
      +----> validate + inspect pose
      |
      v
Exported animation
```

OpenBone's MCP server exposes project operations, rigging, animation keys, state machines, rendering, validation and export. The executor calls those documented tools rather than writing undocumented internals into an `.obone` file.

## Milestones

### 0.1 — scenario compiler (implemented)
- Parse a deliberately small, unambiguous English/Persian text format.
- Preserve character names and roles.
- Convert action and dialogue lines into ordered, timed beats.
- Emit a versioned JSON plan.

### 0.2 — OpenBone MCP inspection (implemented)
- Launch the official MCP server through the MCP SDK.
- Discover available tools at runtime.
- Open an existing project and inspect its skeleton and animations.
- Run the OpenBone document validator.
- Keep this command read-only.

### 0.3 — rig-aware animation
- Map scenario actions to available animation clips and bone controls.
- Generate transitions and timing while respecting the inspected rig.
- Never assume that a character has a bone or animation that has not been inspected.
- Apply edits only through documented OpenBone MCP tools.

### 0.4 — visual quality gate
- Render preview frames and GIFs.
- Validate the document and inspect poses.
- Detect obvious failures (empty output, missing attachments, invalid document, unusable duration).
- Iterate before export; retain diagnostic artifacts.

### 0.5 — Windows acceptance
- Package a simple launcher and setup checks.
- Test on the user's actual Windows PC only after Linux/Windows CI and automated checks pass.

## Design constraints

- Keep the compiler dependency-light and low-memory.
- Do not require a local language model for basic parsing.
- Add an optional model-assisted interpretation layer only after deterministic validation exists.
- Do not create placeholder characters or claim an animation exists when only a plan was produced.
- Keep generated projects and media outside source control unless explicitly needed for a small test fixture.

## OpenBone compatibility

The upstream project is `UXCentury/open-bone` and is MIT-licensed. Its MCP server exposes editor operations as tools, and offers checks such as document validation, frame/GIF rendering and pose inspection. We target these public interfaces and discover tool schemas from the running server instead of hard-coding assumptions about undocumented operations.
