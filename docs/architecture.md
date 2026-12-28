# Architecture and delivery plan

## Boundary

OpenBone is the animation engine. This repository owns the scenario workflow around it:

```text
Free-form story
      |
      v
Optional local Ollama interpreter
      |
      v
Scenario schema validation
      |
      v
Timed scene plan (JSON)
      |
      v
OpenBone MCP inspection
      |
      v
Action-to-clip matching
      |
      v
Sequence state machine
      |
      v
Simulate + validate + render preview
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

### 0.3 — rig-aware clip matching (implemented)
- Match common English/Persian action words to actual clips in the inspected rig.
- Require explicit mapping when inference is uncertain.
- Block dialogue when no speaking clip exists.
- Block multi-character plans from the single-rig execution path unless a separate rig project is supplied for every declared character.

### 0.4 — state-machine execution (implemented, automated tests)
- Create a sequence state machine through documented MCP tools.
- Use only clips that exist in the target project.
- Time clip playback to the requested beat duration.
- Validate and simulate before rendering a preview.
- Roll back newly added state-machine data if execution fails.

### 0.5 — real OpenBone integration test (implemented)
- Create a disposable vector rig through OpenBone MCP.
- Add walk and talk animation clips.
- Compile a scenario, build its state machine and render a real GIF.
- Run this integration test in Linux CI after the cross-platform unit-test matrix.

### 0.6 — local free-form story interpretation (implemented)
- Optionally call local Ollama with JSON mode.
- Validate character references, roles, scenes, action beats and dialogue attribution.
- Keep the explicit DSL available as a deterministic fallback.
- Do not use hosted AI APIs or require a model for basic compilation.

### 0.7 — procedural motion generation (implemented, first pass)
- Generate editable keyframes for walk/run/jump/wave/talk/look/turn from existing bone names and setup values.
- Prefer existing matching clips; generate only when a beat has no suitable clip.
- Reject rigs that do not expose bones required for an action.
- Roll back generated helper animations if the build later fails.

### 0.8 — visual quality gate
- Inspect rendered preview frames and GIFs.
- Catch invalid, empty or visibly incorrect output.
- Export video only after validation and preview checks pass.

### 0.8 — multi-character rig import (first pass implemented)
- Accept one existing `.obone` rig path for each declared character.
- Import each rig and its existing clips into a stage project using OpenBone's public `import_data` operation.
- Keep clip matching scoped to the owning character and generate missing keyframes only against that character's imported bones.
- Space imported character roots across the stage and build a native OpenBone state-machine layer for each concurrently acting character.
- Remaining work: dialogue-aware character blocking, gaze/facing, physical interaction choreography, camera framing and transitions.

### 0.9 — scene-local concurrent timing and layered execution (first pass implemented)
- Allow an explicit fourth DSL field for a beat's scene-local start time.
- Preserve overlapping action and dialogue intervals in the versioned plan and compile sorted per-character tracks.
- Teach local Ollama interpretation to retain only explicitly stated timing.
- Execute cross-character overlap in native OpenBone state-machine layers, with hold states preserving each track's start-time offsets.
- Reject same-character overlap until additive/body-part composition is implemented; keep long-form segmentation guarded against flattening concurrent plans.
- Remaining work: dialogue-aware blocking, gaze/facing, physical interaction choreography and concurrent long-form segmentation.

### 0.10 — long-form segmentation planning (first pass implemented)
- Split long scenarios into bounded segments at beat boundaries, without cutting a spoken line or action in half.
- Preserve global timestamps, source scene/beat IDs, segment-local timing, character IDs and previous/next segment references.
- Reject an individual beat longer than the configured segment limit rather than silently truncating it.
- CLI: `node src/cli.js segment story.txt --max-seconds 20 --max-beats 12`.
- This milestone produces a segmentation manifest only; it does not yet render segments or claim pose/camera continuity.

### 1.0 — segmented rendering and measured continuity
- Render each segment as a separate OpenBone output.
- Measure end pose and character transforms and pass those values into the next segment.
- Verify camera and character continuity before joining outputs.
- Support long-form video export without relying on one oversized state machine.
- Preserve each character's own dialogue and actions.

### 1.0 — Windows acceptance
- Package a simple launcher and setup checks.
- Test on the user's actual Windows PC only after Linux/Windows CI and automated checks pass.

## Design constraints

- Keep the compiler dependency-light and low-memory.
- Do not require a local language model for basic parsing.
- Add an optional model-assisted interpretation layer only after deterministic validation exists.
- Do not create placeholder characters or claim an animation exists when only a plan was produced.
- Keep generated projects and media outside source control unless explicitly needed for a small test fixture.

## OpenBone compatibility

The upstream project is `UXCentury/open-bone` and is MIT-licensed. Its MCP server exposes editing operations and checks including validation, state-machine simulation, frame/GIF rendering and pose inspection. We target these public interfaces and discover tool schemas from the running server instead of hard-coding assumptions about undocumented operations.
