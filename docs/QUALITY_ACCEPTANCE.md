# Animation Quality Acceptance Gate

This checklist controls when the project may use FFmpeg for MP4/WebM encoding or long-form video joining.

## Before acceptance: native OpenBone only

- Scenario Brain compiles the story and chooses the intended character actions.
- The connected OpenBone MCP engine performs rigging, posing, animation, IK, foot locking, lip-sync, simulation, validation and rendering.
- Native OpenBone GIF previews are used for visual review.
- MP4/WebM export and long-form FFmpeg joining stay disabled. Merely installing FFmpeg must not enable them.

## Required visual acceptance

Review a real artifact rendered by the OpenBone application, not a mock or manually assembled substitute.

- [ ] Approach and retreat travel in the correct direction and stop at sensible partner-relative distances.
- [ ] Feet remain grounded during planted phases; no obvious sliding or floating.
- [ ] Pose handoffs between beats do not snap, teleport or leave limbs disconnected.
- [ ] Multiple characters keep stable spacing and look toward the intended partner.
- [ ] Dialogue reactions and native lip-sync align plausibly with the spoken beat.
- [ ] Character silhouettes, limbs and props remain readable without severe clipping or overlap.
- [ ] The scene remains visually coherent through the complete sample, not just one attractive frame.
- [ ] The user explicitly confirms that the current animation quality is acceptable.

## After explicit acceptance

Only after every relevant item has been reviewed and the user explicitly accepts the quality:

1. Set OPENBONE_QUALITY_ACCEPTED=true in the local process environment when post-processing is needed.
2. Set the GitHub Actions repository variable OPENBONE_QUALITY_ACCEPTED to the string true to enable optional FFmpeg integration coverage on Linux and Windows.
3. Re-run the integration workflow and inspect the resulting MP4 and long-form artifacts.
4. Keep native OpenBone as the animation and rendering engine; FFmpeg is only the later encoding/joining/post-processing step.

Unset the variable to return to the native-GIF-only pre-acceptance mode.

**No automatic CI result can grant quality acceptance.** CI proves that a technical path ran; the user decides whether the animation looks good enough.
