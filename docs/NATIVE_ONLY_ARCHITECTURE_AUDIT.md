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
| Former `src/procedural-motion.js` | Calculated gait/gesture/jump/dialogue curves and hand-authored bone timelines | Deleted in this branch; use native clips, poses/pose tracks, or OpenBone reference-video capture |
| Former `src/sparse-overlay.js` and `src/sparse-overlay-native.js` | Built custom upper-body motion curves and additive keys | Deleted in this branch; use authored compatible native dialogue/gesture clips on native OpenBone layers |
| Former `src/root-motion.js` helpers | Copied source timelines and calculated/re-wrote root translation keys | Deleted in this branch; source clips are preserved and unsupported continuity is reported |
| Former pose-handoff helpers in `src/pose-continuity.js` | Calculated interpolated transition poses | Deleted in this branch; the remaining module measures pose continuity only |
| Former `src/facial-acting.js` | Chose emotion/blink timings and emitted custom slot-attachment key plans | Deleted in this branch; use authored native facial clips/poses and native lip-sync |
| `src/dialogue-reactions.js` | Infers semantic listener-reaction beats from dialogue text | Keep as story-planning suggestions only; every reaction still requires a matching native OpenBone clip or the beat is rejected |

## Native tool wrappers retained

- `src/character-creator.js` builds a simple editable sample character by calling OpenBone's own `add_bone`, `add_slot`, `add_shape`, `add_ik_constraint`, skin, validation and export tools. Its previous scripted Blink/Idle/Walk/Run/Talk/Wave/Jump/Point keyframe library has been removed. For PNG still export it creates and then deletes one empty native preview clip; the saved project contains character structure and PNG previews only.
- `autoRigCharacter` delegates rigging to OpenBone's native `auto_rig` tool (dry-run first).
- `src/character-mesh.js` delegates mesh tracing and weights to native `trace_mesh`, `auto_weights`, `smooth_weights`, and `prune_weights` tools.
- `src/character-image.js` delegates image preparation to native `process_image`.
- `applyPoseTrack` delegates motion capture application to native `animate_from_pose_track`; reference capture uses native `animate_from_video`.

## Changes in this audit branch

1. Removed the executor's automatic call to `buildProceduralMotion`. A beat with no matching native clip now fails before creating an animation or writing keys.
2. Removed the custom sparse additive dialogue-overlay generator. Concurrent dialogue uses an occurrence-specific copy of the matched native clip on OpenBone's additive layer; the copy is made by native `create_animation` and `paste_keys` calls.
3. Removed root-motion occurrence rebasing and pose-handoff key creation from the executor. Source clips remain untouched; pose continuity is diagnostic only.
4. Removed automatic facial-expression/blink key planning from the executor. Native `lip_sync` remains available for explicitly supplied supported WAV audio.
5. Removed the sample character creator's scripted animation library; it no longer calls `create_animation` or `set_keys` to invent sample motions.
6. Disabled segmented rendering before it can copy or mutate projects, because the old cross-segment continuity depended on custom root-motion rebasing.
7. Updated executor and character-creator tests to assert that unmatched motion is rejected and no custom keyframes are authored by these paths.

## Remaining work — do not describe the project as fully native-only yet

This branch has removed the main custom keyframe-writing paths from the sequence executor, but the migration is not complete:

1. `src/dialogue-reactions.js` creates semantic listener-reaction beats from dialogue. These are not animation; they must still match a real native reaction clip or cause the scenario to be rejected.
2. Segmented rendering is disabled until OpenBone 0.6.2 provides a verified native way to preserve motion continuity across separate segment projects.
3. Native `lock_feet` is available in the pinned catalog and may be used on per-beat native clips when suitable foot/IK targets exist.

For any future motion authoring, inspect the exact live MCP schema first. Prefer native `animate_from_video`, `animate_from_pose_track`, `save_pose`, `apply_pose`, `pose_bones`, `retarget_animations`, existing clips, and native state-machine tools. For facial motion, use authored native facial clips and native `lip_sync`. If the pinned OpenBone version has no equivalent, document the gap and stop rather than implementing a replacement.

## Acceptance and verification

A code change is not accepted merely because it compiles. Required evidence for the completed migration:

- Focused unit tests and full `npm test`.
- `npm run check`.
- Real OpenBone MCP integration run against the pinned 0.6.2 tool catalog.
- A real short GIF rendered by OpenBone from an actual scenario using native motion sources.
- Inspection proving that the Scenario Brain execution path did not generate custom bone/slot keyframes.
- User review of the real OpenBone output. CI success is not visual quality acceptance.

Until all remaining work is complete, report the status as **native-only enforcement in progress**, not "fully native-only".
