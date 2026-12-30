# Using the supplied GIFs as motion references

## What the archive contains

The user's Library archive contains animated visual references, not source animation projects or live-action motion-capture footage. Inspection of the converted preview frames confirms that the two full-body walk samples are illustrated/cartoon characters, and the feet sample is an illustrated lower-leg rig/animation. They are useful for visual gait analysis, but they are not ordinary camera footage.

## Prepared reference derivatives

The supplied pack contains three H.264 MP4 derivatives:

| File | Source GIF frames | MP4 frames | Duration | Frame rate | Dimensions |
|---|---:|---:|---:|---:|---:|
| walk-casual-man.mp4 | 121 | 109 | 3.633 s | 30 fps | 224×224 |
| walk-business-man.mp4 | 78 | 70 | 2.333 s | 30 fps | 256×256 |
| walk-feet-closeup.mp4 | 106 | 95 | 3.167 s | 30 fps | 192×192 |

These are H.264/yuv420p derivatives suitable as ordinary MP4 files, but they are not lossless copies: the conversion uses video encoding and 30 fps timing. Keep the original GIFs as the authoritative visual references. Do not treat the MP4 derivatives as frame-perfect source data.

## Important native-tracker limitation

OpenBone MCP 0.6.2 exposes native `animate_from_video`, which accepts MP4/WebM/MOV and runs a body tracker in the connected editor/browser. Format compatibility alone does not establish that the tracker can recognize an illustrated/cartoon character. MediaPipe-style human pose tracking is generally intended for a visible person; these illustrated references may fail or produce unreliable joints.

Therefore:
- Do not claim that these GIFs have been motion-captured.
- Do not run or accept a capture merely because the MP4 opens.
- A capture experiment is justified only if the connected editor is available and the tracker can visibly identify the character's torso, limbs and ankles across several frames.
- Reject partial, unstable or anatomically incorrect tracks. Do not repair them with custom keys or a custom tracker.
- The close-up feet reference is not a full-body capture candidate.

## Native-only route forward

1. Use the GIFs to define a visual gait checklist: alternating support/swing legs, clear planted-foot intervals, body-weight shift, arm counter-swing, and repeatable cycle timing.
2. Inspect the target OpenBone rig and its existing native animation library for a matching walk clip or saved pose track.
3. If an actual source OpenBone project/clip is available, use native OpenBone retargeting. The native `retarget_animations` tool accepts another OpenBone document and animation names; it does not convert GIFs into editable animation data.
4. Use native `paste_keys`, `lock_feet`, `add_transition` and `render_gif` only after a real native source clip/pose track has been identified.
5. Compare the rendered result against the supplied GIFs. Keep the quality gate closed until the foot contacts, weight shifts and cycle continuity are visibly acceptable.

## Example capture command (conditional, not yet run)

Only if an editor-side test proves that the body tracker recognizes the illustrated subject, the existing CLI can invoke it:

```bash
node src/cli.js character capture \
  --project characters/side-profile.obone \
  --video references/walk-casual-man.mp4 \
  --track captures/walk-casual-man.pose.json \
  --out captures/walk-casual-man-captured.obone \
  --start 0 --end 3 --front-side right
```

This command has not been run on the supplied references. The current environment does not expose a connected OpenBone editor/MCP session, so no capture result is claimed.

## Architecture boundary

The GIFs remain visual references. No custom animation engine, custom tracker, procedural gait, generated keyframes, or hand-authored motion keys are allowed. The user's original character project and original GIFs must remain unchanged.
