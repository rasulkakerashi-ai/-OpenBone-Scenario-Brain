# Native OpenBone scene behavior transfer

Scenario Brain can now optionally copy an existing OpenBone state machine's behavior into a retargeted target project. This is separate from clip retargeting and is opt-in.

## What is transferred

Using OpenBone's native editor tools, the workflow recreates:
- existing script source with `add_script`;
- state-machine inputs with `add_input`;
- layers and existing animation/blend states with `add_layer` and `add_state`;
- transitions and cross-fade settings with `add_transition`;
- pointer listeners with `add_listener`;
- script attachments with `attach_script`.

It does not generate animation keys, rewrite scripts, or create a secondary animation engine. Animation clips themselves are transferred first with native `retarget_animations`.

## Compatibility gate

Before the first mutation, the transfer inspects the donor state machine and target document. It checks:
- bone names referenced directly or through common feet/layer configuration patterns in scripts;
- all source animation clips used by states and blend states;
- listener slots referenced by the donor.

If a required bone, slot, or clip is missing, the operation stops before adding scripts or state machines. This is important for Walker: its parallax script requires `front-foot`, `back-foot`, `bg-far`, `bg-mid`, and `bg-ground`. A generic character rig without those scene bones is not compatible, even if its walk clip was retargeted successfully.

The compatibility scan is deliberately conservative, not a proof that arbitrary JavaScript will behave correctly. Dynamic property access, custom helper functions, external assets and runtime assumptions still require a live editor simulation and rendered visual review.

## CLI

Opt in when retargeting a compatible target:

```bash
node src/cli.js character retarget \
  --project target.obone \
  --source walker-scene.obone \
  --animations idle,walk,jump \
  --motion-behavior-machine character \
  --out target-with-native-behavior.obone
```

The target is copied before mutation. The donor file remains unchanged. If compatibility fails, the operation aborts and removes the target copy. The native GIF preview is still required; a successful tool call is not a visual-quality acceptance.

## Known limitation

This transfers behavior, not a complete environment artwork package. Walker's background art, paired scrolling slots, images and skin attachments must also exist in the target scene for the parallax script to produce the original visual effect. The compatibility gate checks the bones, clips and listener slots it can identify; it does not claim to transplant missing background art. For a character rig without scene layers, use a full-scene donor/host workflow rather than applying Walker's scene script blindly.
