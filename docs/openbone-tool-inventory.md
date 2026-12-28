# OpenBone native tool inventory (verified)

**Verified package:** `@openbone/mcp 0.6.2`  
**Live discovery:** 2026-12-28, MCP `tools/list`  
**Exact discovered count:** **164 tools** (not 146).  
**Evidence:** GitHub Actions run [52345712015](https://github.com/rasulkakerashi-ai/-OpenBone-Scenario-Brain/actions/runs/52345712015), job "Real OpenBone MCP integration", log line: "Discovered 164 OpenBone MCP tools". The complete live descriptions and JSON input schemas were generated as `docs/openbone-tool-catalog.md` and `docs/openbone-tool-catalog.json` and uploaded in the `openbone-preview-linux` artifact for that run.

This file is the quick human index. The generated catalog is the exact reference for every argument, enum, default and required field. Re-run `npm run openbone:catalog` after changing the MCP version. Do not treat this list as the schema.

## Project and document (12)

Project lifecycle, imports, file/document configuration, inspection and history:
- `new_project` — create a new project; refuses to overwrite an existing file unless explicitly allowed.
- `open_project` — open an existing .obone project.
- `save_project` — save the current project, optionally to another path.
- `set_document` — set document/artboard-level settings.
- `get_summary` — concise outline of the current document.
- `get_document` — read the full document or a selected section.
- `get_guide` — retrieve OpenBone's authoring guide and coordinate/workflow notes.
- `validate` — check references and document integrity; can return suggested fixes and advisory hints.
- `undo` / `redo` — use native edit history.
- `import_data` — bring data from another OpenBone project into the current project.
- `import_skeleton` — import a supported external 2D skeleton project and report approximations.

## Rig, characters and reusable structures (18)

Bones, slots, skins, skin sets and nested skeletons:
- `add_bone`, `update_bone`, `delete_bone` — create, modify and remove bones.
- `add_slot`, `update_slot`, `delete_slot` — create, modify and remove draw-order slots.
- `add_skin`, `rename_skin`, `delete_skin`, `duplicate_skin`, `add_to_skin`, `remove_from_skin` — manage skin variants and their attachments.
- `add_skin_set`, `update_skin_set`, `delete_skin_set` — manage named combinations of skins.
- `add_nested_skeleton`, `update_nested_skeleton`, `delete_nested_skeleton` — embed and manage another project skeleton in a slot, with its own animation clock.

## Attachments, meshes and art (25)

Visual objects, masks, text, image geometry, mesh weights and particle/sequence attachments:
- `copy_attachment` — duplicate an attachment.
- `add_region`, `add_shape`, `add_mesh`, `add_linked_mesh` — add image regions and geometric/deformable attachments.
- `add_bounding_box`, `add_clipping`, `add_outline` — hit areas, clipping masks and outlines/glows.
- `add_point`, `add_path` — point and path attachments.
- `update_attachment`, `delete_attachment` — edit or remove attachments.
- `set_vertex_colors` — set mesh vertex colors or gradients.
- `auto_weights`, `set_weights`, `set_mesh_weights`, `set_weights_in_area`, `smooth_weights`, `prune_weights`, `swap_weights` — assign, edit, smooth, prune or exchange mesh-to-bone influences.
- `add_sequence`, `set_sequence_frames` — add and edit image sequences.
- `add_particles`, `update_particles` — add and modify particle attachments.
- `add_text` — add text attachments.

## Constraints and rig physics (13)

- `add_ik_constraint`, `update_ik_constraint` — one- or two-bone inverse kinematics.
- `add_transform_constraint`, `update_transform_constraint` — copy/relate transforms between bones.
- `add_path_constraint`, `update_path_constraint` — constrain bones to a path.
- `add_physics_constraint`, `update_physics_constraint` — physics-driven bone behavior.
- `delete_constraint` — remove a constraint.
- `set_constraint_order` — control evaluation order.
- `add_slider`, `update_slider`, `delete_slider` — add and manage rig sliders.

## Animation and poses (25)

- `create_animation`, `update_animation`, `delete_animation` — animation lifecycle.
- `set_keys`, `delete_key`, `move_key`, `delete_timeline`, `remove_broken_keys`, `transform_keys`, `paste_keys`, `delete_keys` — create and edit keyed timelines.
- `add_event`, `add_event_key`, `delete_event_key` — define and trigger animation events.
- `add_marker`, `update_marker`, `delete_marker` — timeline notes/markers.
- `sync_loop`, `stagger_keys`, `crop_animation` — close loops, offset chain motion and crop takes.
- `save_pose`, `apply_pose`, `update_pose`, `delete_pose` — store and reuse poses.
- `mirror_keys` — mirror left/right pose or animation keys.

## State machines and interaction (24)

- `create_state_machine`, `delete_state_machine` — state machine lifecycle.
- `add_layer`, `update_layer` — animation layers, including additive blending.
- `add_input`, `update_input`, `delete_input` — bool/number/string/trigger inputs.
- `add_state`, `update_state`, `delete_state` — states and their animation behavior.
- `add_transition`, `update_transition`, `delete_transition` — state transitions and fades.
- `add_listener`, `delete_listener` — pointer/event listeners and actions.
- `add_script`, `update_script`, `attach_script`, `delete_script` — state-machine scripts and attachment.
- `set_state_input`, `set_state_emitter` — configure state inputs and event emitters.
- `add_binding`, `update_binding`, `delete_binding` — bind inputs to bone, slot or constraint properties.

## Audio and dialogue (16)

- `add_audio`, `update_audio`, `delete_audio` — audio assets.
- `add_sound`, `update_sound`, `delete_sound` — sound objects.
- `add_bus`, `update_bus`, `delete_bus`, `set_audio_mix` — audio routing, buses and mix.
- `add_audio_key`, `update_audio_key`, `delete_audio_key` — audio on animation timelines.
- `set_event_sound`, `set_state_sound`, `delete_state_sound` — sound triggered by events or states.

## Utility, rigging, checking and export (31)

These tools are exposed alongside the core-op groups:
- `import_image`, `import_font`, `import_audio` — import files from disk; audio import can create a sound asset too.
- `auto_rig` — infer a skeleton for a character assembled from separate named image parts.
- `process_image` — prepare art: remove flat backgrounds, difference matte, trim, crop, resize, flip, feather edges and remove specks.
- `trace_mesh` — trace image alpha into a deformable mesh and bind it.
- `pose_bones` — pose a bone chain using inverse kinematics without adding a persistent constraint.
- `lip_sync` — derive mouth-shape keys from a WAV file.
- `animate_from_video` — track a person in a video and key a rig; tracking requires the connected editor.
- `animate_from_pose_track` — apply a previously saved pose track without the editor.
- `bake_constraints` — bake evaluated constraints into ordinary animation keys.
- `smooth_keys` — smooth jittery motion keys.
- `lock_feet` — detect foot contacts and reduce foot sliding.
- `find_loop` — find the best looping range in a motion take.
- `retarget_animations` — map animations from another rig using bone names/body-part matching and size scaling.
- `pack_atlas` — pack images into texture atlas pages.
- `render_frame`, `render_gif` — render still frames or animation previews.
- `simulate_state_machine` — run state machines headlessly and inspect state/event/input/audio/script logs.
- `inspect_pose` — inspect world-space bone positions and rotations.
- `get_stats` — report skeleton/mesh/triangle/draw-call/image statistics.
- `export_file` — export projects, runtime data, images, GIF/APNG, PSD, AVI/MOV/MP4/WebM, spritesheets and web packages.

## What this means for Scenario Brain

The strongest native opportunities to evaluate first are:
1. `auto_rig` + `process_image` + `trace_mesh` + weight tools for imported character preparation.
2. `animate_from_video` + `animate_from_pose_track` + `smooth_keys` + `lock_feet` + `find_loop` + `retarget_animations` for motion capture, cleanup and reuse.
3. `save_pose` / `apply_pose`, `mirror_keys`, `stagger_keys`, `sync_loop` and additive `add_layer` for expressive reusable acting.
4. `lip_sync`, audio timeline and state/event sound tools for character dialogue and sound.
5. `simulate_state_machine`, `inspect_pose`, `render_frame`, `render_gif`, `get_stats`, `validate` and `export_file` for automated quality checks and delivery.

These are capabilities to investigate and test, not a claim that Scenario Brain already uses them. In particular, `animate_from_video` needs the connected editor; do not assume it works headlessly. Use the generated schema catalog for exact inputs and preconditions.

## Mandatory no-duplicate rule

Before implementing any feature:
1. Search this inventory and the generated full catalog.
2. Read the exact input schema and tool description.
3. If OpenBone has the operation, call it; Scenario Brain should only plan/orchestrate it.
4. If multiple native operations compose the feature, compose them.
5. Add custom code only for scenario understanding, sequencing/orchestration, missing capabilities, safety checks or documented gaps.
6. For visual edits, validate and render a short preview; inspect the result before calling the phase complete.

## Refresh and source links

```bash
npm install
npm run openbone:catalog
```

- [Live OpenBone MCP tool catalog](./openbone-tool-catalog.md) (generated Markdown with full JSON schemas; produced as a CI artifact).
- [Machine-readable live catalog](./openbone-tool-catalog.json) (generated JSON; produced as a CI artifact).
- [OpenBone MCP package reference](https://openbone.io/packages/mcp/)
- [OpenBone MCP server reference](https://openbone.io/reference/mcp/)
- [OpenBone agent guide](https://openbone.io/guides/mcp-agent/)
