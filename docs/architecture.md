# Architecture and delivery plan

## Boundary

OpenBone is the animation engine. This repository owns the scenario workflow around it:

```text
Written scenario
      |
      v
Scenario parser ----> validation
      |                  |
      v                  v
Timed scene plan (JSON)
      |
      v
OpenBone MCP executor       [next milestone]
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

OpenBone's MCP server exposes project operations, rigging, animation keys, state machines, rendering, validation and export. The executor should call those documented tools rather than writing undocumented internals into an `.obone` file.

## Milestones

### 0.1 — scenario compiler (implemented)
- Parse a deliberately small, unambiguous English/Persian text format.
- Preserve character names and roles.
- Convert action and dialogue lines into ordered, timed beats.
- Emit a versioned JSON plan.
- Run dependency-free tests on Linux and Windows.

### 0.2 — OpenBone MCP connection
- Start or connect to a local OpenBone MCP server.
- Discover available tools and schemas at runtime.
- Create/open a project without overwriting existing work.
- Report missing assets, missing rigs and unsupported actions clearly.

### 0.3 — rig-aware animation
- Inspect the target project's skeleton, slots, skins and animations.
- Map scenario actions to available animation clips and bone controls.
- Generate transitions and timing while respecting the rig.
- Never assume that a character has a bone or animation that has not been inspected.

### 0.4 — visual quality gate
- Render preview frames and GIFs.
- Validate the document and inspect poses.
- Detect obvious failures (empty output, missing attachments, invalid document, unusable duration).
- Iterate before export; retain diagnostic artifacts.

### 0.5 — Windows acceptance
- Package a simple launcher and setup checks.
- Test on the user's actual Windows PC only after Linux/Windows CI and automated checks pass.

## Design constraints

- Keep the compiler dependency-free and low-memory.
- Do not require a local language model for basic parsing.
- Add an optional model-assisted interpretation layer only after deterministic validation exists.
- Do not create placeholder characters or claim an animation exists when only a plan was produced.
- Keep generated projects and media outside source control unless explicitly needed for a small test fixture.

## OpenBone compatibility

The upstream project is `UXCentury/open-bone` and is MIT-licensed. Its MCP server exposes editor operations as tools, and offers checks such as document validation, frame/GIF rendering and pose inspection. We will target these public interfaces and discover tool schemas from the running server instead of hard-coding assumptions about undocumented operations.
