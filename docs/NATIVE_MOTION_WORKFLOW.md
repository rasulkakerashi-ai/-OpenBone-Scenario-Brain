# Native OpenBone motion-first workflow

> Generic-character rule: read [the compatibility gate](GENERIC_CHARACTER_COMPATIBILITY.md) before choosing a motion source. The workflow is capability-first; it does not assume every rig is a human biped.

## Purpose

Use OpenBone's own rigging, motion-tracking, pose, animation, inspection and rendering tools. Do not write custom rigging, motion-generation, keyframe, IK, facial-acting or rendering logic in Scenario Brain. Scenario Brain is responsible for story interpretation, character roles, timing, native-tool selection and safe orchestration only.

## Important limitation: a front-view drawing is not a profile drawing

OpenBone can rig and animate artwork, but the verified MCP catalog does not expose a tool that redraws a front-facing character into a convincing side-view character. Hiding one eye or narrowing the torso is not a true profile conversion. A genuine profile result needs profile artwork (or separately authored profile parts) and a rig whose near/far limbs and attachments are designed for that view.

`auto_rig` builds bones from separate named image/mesh parts. It does not infer a new side-view illustration from front-view art, and its documented inputs are not a substitute for preparing view-specific artwork.

## Recommended native motion-capture pipeline

**Important scope limit:** the video/pose-track steps below apply only to a clearly visible human body that the 33-point tracker can recognize. They are not a universal motion-capture path for animals, quadrupeds, winged creatures or arbitrary cartoon figures. For those characters, prefer existing native clips, a compatible native retarget source, or a pose/animation authored in OpenBone and then inspected. If none exists, stop rather than forcing a human track onto the rig.


1. Prepare/import a real side-profile character with distinct named body-part image or mesh slots.
2. Use `auto_rig` with leg IK enabled when the imported parts are suitable; inspect its dry-run plan first.
3. Check the rig in the setup pose with `inspect_pose` and `render_frame`. Confirm that the near/far limbs and foot targets are correctly identified.
4. Capture a side-view reference clip with one clearly visible person. Use `animate_from_video` from the connected OpenBone editor to track it and save the tracking data as a `.pose.json` file. This tool requires the connected editor/browser tracker.
5. Apply the saved track to the target rig with `animate_from_pose_track`. This is the headless/repeatable stage; configure the bone-to-body-part mapping explicitly when names are ambiguous. Set `frontSide` to match the rig's near/front side.
6. Use `smooth_keys` only when the tracked result has jitter. Then use the native `lock_feet` tool on the per-beat occurrence clip, not on reusable source clips.
7. Use `inspect_pose` at representative contact and swing frames, then render a short GIF with `render_gif`. Reject the take if planted feet slide, legs cross unnaturally, or the silhouette stops reading as side profile.
8. Retarget a proven take with `retarget_animations` only after bone mapping and scale have been checked. Retargeting does not replace correct profile artwork or a correct target rig.


## Running the connected-editor capture command

The repository now exposes the first stage as a CLI command. Keep OpenBone's editor open, open the target rig in that editor, and confirm the MCP bridge shows as connected before running it:

```bash
node src/cli.js character capture \
  --project characters/side-profile.obone \
  --video references/walk-side.mp4 \
  --track captures/walk-side.pose.json \
  --out captures/side-profile-captured.obone \
  --start 0 --end 3 --front-side right
```

This command calls OpenBone's native `animate_from_video` tracker, saves a reusable `.pose.json`, and saves the animation into a copy of the rig. The original rig is preserved. The tracker requires one clearly visible person and a connected editor/browser; it is not a headless CI operation. If the editor is not connected, the command fails rather than substituting a homemade tracker.

Then apply the saved track to a clean target rig with the existing headless command:

```bash
node src/cli.js character motion \
  --project characters/side-profile.obone \
  --track captures/walk-side.pose.json \
  --animation WalkProfile \
  --front-side right \
  --out captures/side-profile-motion.obone
```

The capture and retarget stages are deliberately separate: the capture copy is a reference/diagnostic artifact, while the second command applies the reusable track to a clean target copy. Inspect the resulting native GIF before accepting the take.

## Scenario acting

- Build the base locomotion and action from real native clips or pose-track-derived animations.
- Use `save_pose` / `apply_pose` for reusable acting poses such as attentive, pointing, looking, crouching and reacting.
- Use state-machine layers for simultaneous action and dialogue only when the keyed bones are deliberately compatible. An additive layer is not an automatic body-part mask.
- Use native `lip_sync` for supported WAV dialogue with an explicit mouth slot. Keep speech gestures on selected arm/head/torso bones so they do not overwrite gait keys.
- Render and inspect each character's action independently before combining the scene.

## What is and is not automated today

| Capability | Native OpenBone tool | Constraint |
|---|---|---|
| Rig separated artwork | `auto_rig` | Requires separate named image/mesh parts; does not redraw art |
| Track a reference video | `animate_from_video` | Requires connected editor/browser tracker |
| Reapply saved body tracking | `animate_from_pose_track` | Requires a previously saved `.pose.json` |
| Smooth noisy tracking | `smooth_keys` | Use only for jitter, not as a generic quality filter |
| Reduce foot sliding | `lock_feet` | Needs correctly identified foot/ankle/IK targets |
| Inspect actual pose | `inspect_pose` | Use at stance and swing frames |
| Reuse motion on another rig | `retarget_animations` | Depends on correct bone mapping and scale |
| Convert front-view artwork into profile artwork | No verified native tool | Requires profile art / view-specific parts |

## Acceptance gate

A motion pass is not accepted because the tool call or CI job succeeded. The generated OpenBone preview must visibly demonstrate:
- a genuinely side-on torso, pelvis, arms and legs;
- alternating near/far leg motion with plausible foot contact;
- no foot skating during planted phases;
- upright, role-appropriate scenario actions;
- coherent dialogue gestures that do not destroy locomotion.

Only the user can accept the visual milestone. Until then, keep video post-processing disabled.
