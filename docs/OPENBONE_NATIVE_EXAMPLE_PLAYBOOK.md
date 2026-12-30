# OpenBone native example and tool playbook

> Status: repository/source inspection complete. This document does not claim that a live editor render or retarget operation has been executed.

## Decision

Scenario Brain must treat OpenBone as the animation engine. It should inspect native projects, select a compatible native source, call OpenBone tools, and inspect the resulting native render. It must not synthesize replacement motion keys when a source is missing.

## Verified native tool capabilities

| Need | OpenBone-native operation | Inputs / guardrails |
|---|---|---|
| Inspect a project | get_summary, get_document, validate | Read skeleton, slots, skins, constraints, clips and timeline targets before planning. |
| Inspect a pose | inspect_pose, render_frame | Sample setup pose and representative contact/action times. |
| Reuse a clip already on the rig | create_animation + paste_keys | Copy keys into an occurrence clip; preserve reusable source clip. |
| Import clips or skins from another OpenBone project | import_data | Supply source document; select exact animation/skin names; review name conflicts and import report. |
| Transfer motion between rigs | retarget_animations | Supply source document; inspect/override target-bone → source-bone mapping; check scale and hierarchy; render before acceptance. |
| Repair a captured loop | find_loop | Search a bounded time range; keep crop=false for diagnosis; only crop after reviewing candidate range. |
| Reduce foot sliding | lock_feet | Only on confirmed foot/IK-target bones and occurrence clips; verify contact report and render. |
| Test interaction | simulate_state_machine | Exercise actual declared inputs/triggers and inspect state/event log. |
| Render review artifact | render_gif, render_frame | Render native project output; visual review is mandatory. |
| Export portable project | export_file with format=obone, embed=true | Embeds images and sounds so the downloaded project is self-contained. |

The pinned tool catalog marks these MCP operations as editor/project operations, not pure planning functions. They require a connected OpenBone MCP session and an open project where specified.

## Official example projects inspected

The upstream UXCentury/open-bone repository contains the example projects and their source art under examples/ and examples/assets/. The raw GitHub .obone source files reference those asset paths; do not assume a raw file downloaded by itself contains all art. The editor's Examples dialog Download action and Project export with Embed images/audio produce a self-contained .obone.

| Example | Native structure observed | Best use in the first test pass |
|---|---|---|
| Walker | 22 bones, 2 leg IK constraints; idle, walk and jump clips; locomotion state machine | Primary biped locomotion baseline. Inspect planted/swing feet, hip bob and transitions. |
| Knight | 22 bones, 2 leg IK constraints; idle, walk, attack and salute clips; state machine | Secondary biped source for action/gesture and retarget mapping tests. |
| Pip the fox (fox.obone) | 5 bones, mouth attachments, idle/talk clips | Dialogue/mouth workflow only; not a quadruped locomotion source. |
| Shapeshifter | Shared mesh morphs between multiple forms | Study shared-mesh form changes; do not treat as ordinary skeletal retargeting. |
| Windswept | Character, hair/skirt physics, gulls, weather/ambience and lip-synced lines | Later scene-composition and dialogue reference. |
| Starcaller | Character, pointer-driven IK/script, staff, scarf physics and spoken line | Later interaction/acting reference. |

The source art tree includes distinct Walker and Knight body-part images, backgrounds, audio, and Aster view-specific artwork (front, side, back and three-quarter). This is evidence that view-specific artwork exists in the upstream examples; it is not evidence that a generic front-view character can be automatically redrawn into a profile.

## First controlled experiment sequence

1. Open/download the official Walker example through OpenBone's Examples dialog. Prefer the editor's Download action or export with Embed enabled so the .obone is portable.
2. Open it in the connected OpenBone MCP editor. Run get_summary, get_document for skeleton and animations, and validate.
3. Inspect the native walk clip at several phases with inspect_pose and render_frame; render a short render_gif. Record whether feet plant, lift, and alternate. Do not call it successful merely because the tool returns.
4. Repeat on Knight's walk, then compare the affected bones, IK constraints, duration, and visible foot contacts.
5. On a disposable copy of Knight, test retarget_animations from Walker with an explicit mapping report. Do not overwrite the source project. Render and compare; reject if the silhouette, contact or limb articulation breaks.
6. Test import_data separately to copy only one named clip into a disposable target. Verify conflict behavior and that the source remains unchanged.
7. Only after these tests, add orchestration that selects the native operation based on the observed target capabilities. Keep unsupported story beats blocked with a clear missing-source request.

## Compatibility and stop rules

- Native clip reuse is the default when the target rig already contains a matching action.
- Retargeting is conditional, not universal. Bone-name guesses are proposals only; ambiguous pairs require explicit mapping and visual review.
- A pose is not a motion cycle. A state-machine transition is not proof of good acting.
- The 33-point video tracker is for a visible human body; do not route animal/quadruped or arbitrary drawn-cartoon references through it as if it were generic motion capture.
- If the target lacks a compatible clip, pose or track, stop that beat and ask for a suitable native source or an editor-authored motion. Do not fill the gap with generated keys.
- Keep FFmpeg/MP4 and long-form joining disabled until the user accepts native visual quality.

## Verification boundary

Completed from source inspection:
- Read the pinned Scenario Brain tool schemas for import_data, retarget_animations, get_document, inspect_pose, render_frame, render_gif, find_loop and simulate_state_machine.
- Inspected upstream Walker, Knight and Fox native project structures.
- Confirmed upstream example art files exist under examples/assets/.
- Confirmed the official editor can download examples as self-contained .obone files and the export flow can embed art/audio.

Not yet performed:
- No live OpenBone editor/MCP session was connected during this pass.
- No live import, retarget, pose inspection or fresh render was executed for these upstream examples.
- Therefore this playbook is a verified implementation plan, not a visual-quality acceptance report.
