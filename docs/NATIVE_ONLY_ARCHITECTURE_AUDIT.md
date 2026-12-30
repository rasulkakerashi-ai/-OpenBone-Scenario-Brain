# Native-only architecture audit

**Audit date:** 2026-12-30  
**Audited base:** `work/quality-gated-ffmpeg`  
**OpenBone dependency:** `@openbone/mcp 0.6.2`  
**Live tool inventory recorded by the project:** 164 tools

## Non-negotiable boundary

OpenBone is the only animation authoring and rendering engine. Scenario Brain may understand the story, select characters, map story beats to existing/native motion sources, schedule timing, select native tools, prepare arguments, validate results, and report limitations.

Scenario Brain must not synthesize bone/slot keyframes, create imitation animation clips, implement a parallel IK/rig/acting engine, or replace a missing OpenBone capability with hand-authored motion math. A native OpenBone MCP call is not enough to make an operation native if Scenario Brain has already invented the animation keys itself.

When no compatible native motion source or native operation is available, the correct behavior is to stop that beat with a clear explanation and request a suitable native clip, saved pose, pose track, or reference capture. Do not silently generate a substitute.

## Responsibility classification

### A. Brain/orchestration responsibilities — keep

| Area | Files / modules | Allowed responsibility |
|---|---|---|
| Story parsing | `src/scenario-parser.js` | Parse Persian/English character, scene, action and dialogue declarations |
| Story planning | `src/planner.js` | Assign beat IDs, durations, start times, roles and scene-local overlap |
| Clip selection | `src/action-matcher.js` | Match a beat to an existing animation in the OpenBone document; accept explicit user mapping |
| Character/story association | `src/character-rigs.js` | Associate declared story characters with imported OpenBone rigs and preserve story identity |
| MCP transport | `src/openbone-client.js` | Connect to the installed OpenBone MCP server and call its advertised tools |
| Validation/reporting | CLI, diagnostics and browser control surface | Present plans, invoke native operations, validate, and report measured results |

### B. Native OpenBone operations — use directly

The pinned live catalog includes native operations such as:

- `auto_rig` for supported separated artwork and native rig creation.
- `animate_from_video` and `animate_from_pose_track` for reference-driven motion capture and applying saved pose tracks.
- `save_pose`, `apply_pose`, `pose_bones`, and `retarget_animations` for native pose and motion workflows.
- `create_animation`, `update_animation`, `set_keys`, `paste_keys`, `add_state`, `add_layer`, and state-machine tools for editor-native authoring and playback.
- `lip_sync` and `add_audio_key` for native dialogue animation/audio.
- `inspect_pose`, `simulate_state_machine`, `validate`, `render_frame`, and `render_gif` for native inspection and acceptance.

**Important distinction:** tools like `set_keys` and `create_animation` are native OpenBone tools, but Scenario Brain must not calculate new animation curves and feed them to those tools as a replacement animation engine. Use them only when the user explicitly authors keys/poses or when an approved native workflow itself requires the operation.

## C. Custom animation logic found — migration required

| Current code | Why it crosses the boundary | Required direction |
|---|---|---|
| `src/procedural-motion.js` | Infers action types from text, classifies bones, calculates gait/gesture/jump/dialogue curves, and produces hand-authored bone timelines | Do not call it from execution. Use an existing native clip, a saved native pose/pose track, or OpenBone's reference-video workflow |
| `src/sparse-overlay.js` and `src/sparse-overlay-native.js` | Builds custom upper-body motion curves and converts them into additive animation keys | Use an authored compatible native dialogue/gesture clip on a native OpenBone layer; do not synthesize overlay keys |
| `src/root-motion.js` and `rebaseRootMotionOccurrences` in `src/state-machine-builder.js` | Copies source timelines and calculates/re-writes root translation keys for each occurrence | Replace with a native OpenBone motion/retarget/state-machine capability if available; otherwise reject unsupported continuity rather than rewriting motion keys |
| Pose-handoff generation in `src/state-machine-builder.js` | Calculates transition poses and creates custom bone-key animations between clips | Use native transition/pose tools or preserve the source clips and report a discontinuity |
| `src/facial-acting.js` | Chooses emotion/blink timings and emits custom slot-attachment keys | Prefer authored native facial clips/poses and native lip-sync; do not create expression key sequences in Scenario Brain |
| `src/dialogue-reactions.js` | Invents additional listener action beats from dialogue text | Keep only if treated as semantic suggestions requiring a matching native reaction clip; never imply that the reaction has been animated automatically |

## Changes in this audit branch

1. Removed the executor's automatic call to `buildProceduralMotion`. A beat with no matching native clip now fails before creating an animation or writing keys, and the error explains that a native clip, saved pose/pose track, or explicit mapping is required.
2. Removed the executor's custom sparse additive dialogue-overlay generator. Concurrent dialogue uses an existing matched native clip on OpenBone's additive layer; no custom overlay animation or keyframes are created.
3. Updated executor tests to assert that missing native motion is rejected without calling `create_animation`, `set_keys`, or `create_state_machine`, and that dialogue overlap uses the existing native dialogue clip.

## Remaining work — do not describe the project as fully native-only yet

This branch is a first enforcement step, not completion of the full migration. The following code paths still need to be removed or replaced before the strict boundary is fully satisfied:

1. Root-motion occurrence rebasing currently authors keys with `create_animation` / `paste_keys` / `set_keys`.
2. Pose-handoff creation currently authors interpolated bone keys.
3. Facial acting currently plans slot keys and writes them with native `set_keys`.
4. The legacy procedural/sparse modules and their unit tests remain in the repository, although the sequence executor no longer invokes them for missing clips or dialogue overlays.
5. The automatic listener-reaction planner creates semantic action beats; those beats must be treated as suggestions and must be rejected unless a native reaction clip can be matched.

For each remaining item, inspect the exact live MCP schema first. Use native `animate_from_video`, `animate_from_pose_track`, `save_pose`, `apply_pose`, `pose_bones`, `retarget_animations`, existing clips, native state-machine transitions, and native facial/lip-sync facilities where they actually cover the need. If the pinned OpenBone version has no equivalent, document the gap and stop rather than implementing a replacement.

## Acceptance and verification

A code change is not accepted merely because it compiles. Required evidence for the completed migration:

- Focused unit tests and full `npm test`.
- `npm run check`.
- Real OpenBone MCP integration run against the pinned 0.6.2 tool catalog.
- A real short GIF rendered by OpenBone from an actual scenario using native motion sources.
- Inspection proving that the Scenario Brain execution path did not generate custom bone/slot keyframes.
- User review of the real OpenBone output. CI success is not visual quality acceptance.

Until all remaining work is complete, report the status as **native-only enforcement in progress**, not "fully native-only".
