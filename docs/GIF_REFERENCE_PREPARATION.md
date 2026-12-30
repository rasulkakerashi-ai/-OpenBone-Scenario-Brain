# Preparing user-supplied GIF locomotion references for native OpenBone tracking

## Purpose

Some reference material arrives as animated GIF rather than MP4/WebM/MOV. The pinned OpenBone MCP 0.6.2 `animate_from_video` tool accepts MP4, WebM and MOV, not GIF. A lossless-in-time-format conversion (preserving the GIF frames and timing, without inventing motion frames) can make a GIF a candidate input for the native tracker.

## Prepared candidates from the user Library archive

- `walk-casual-man.mp4`: converted from the 121-frame casual-clothed walking GIF; 3.63 seconds at 30 fps.
- `walk-business-man.mp4`: converted from the 78-frame business-clothed walking GIF; 2.33 seconds at 30 fps.
- `walk-feet-closeup.mp4`: converted from the 106-frame close-up leg/foot GIF; 3.17 seconds at 30 fps.

The conversion changes the container/codec only. It does not create, interpolate, synthesize or edit animation frames.

## Native tracking procedure

1. Open the intended side-profile OpenBone rig in the connected editor and confirm the MCP bridge is connected.
2. Try one full-body candidate first. The close-up feet-only clip is a secondary reference and is not expected to provide a complete body track.
3. Run the existing `character capture` CLI path, which calls native `animate_from_video` and saves a reusable `.pose.json` track.
4. If capture succeeds, apply that saved track to a clean copy of the target rig through native `animate_from_pose_track`.
5. Inspect representative contact/swing poses, run native `lock_feet` only on the occurrence clip, then render and review a short native GIF.

Example (replace project path and side mapping with the actual rig):

```bash
node src/cli.js character capture \
  --project characters/side-profile.obone \
  --video references/walk-casual-man.mp4 \
  --track captures/walk-casual-man.pose.json \
  --out captures/walk-casual-man-captured.obone \
  --start 0 --end 3 --front-side right
```

## Acceptance and limitations

- GIF-to-MP4 conversion only makes the source format compatible with the documented native video input. It does not guarantee that MediaPipe/browser tracking can recognize the subject.
- The capture stage requires the connected OpenBone editor/browser tracker; it is not a headless CI operation.
- These files remain animated-GIF references, not live-action human footage. A successful track must be visually inspected and must not be described as motion-capture quality without evidence.
- The user's original GIFs and original character project remain unchanged. No custom tracker, procedural animation, or hand-authored keyframes are permitted.
- If the native tracker cannot reliably detect the subject, reject the take and retain the GIFs as visual references only.
