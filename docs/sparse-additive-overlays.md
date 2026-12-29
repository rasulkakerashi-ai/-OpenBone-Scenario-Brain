# Sparse additive gesture overlays

Scenario Brain's procedural motion generator emits absolute property values based on the imported rig's setup pose. OpenBone's native `add_layer` with `blend: "add"` expects bone changes to be added relative to that setup pose. Passing the absolute values through unchanged would therefore double the setup transform.

`src/sparse-overlay.js` is a pure planning adapter that:

- Keeps only explicitly allowed upper-body groups (head, torso, arms, forearms, hands, eyes and jaw by default).
- Excludes legs and root/hip motion by default, so a gesture cannot accidentally replace the supporting walk cycle or character travel.
- Converts each accepted key to `value - setupPose[property]`, with a zero delta at neutral keys.
- Rejects unknown bones, unsupported properties, missing setup values, malformed/non-monotonic key times and overlays exceeding the configured track budget.
- Reports every skipped track with a reason; it never silently broadens the mask.

This is deliberately a sparse allowlist, **not an OpenBone body-part mask**. The function only plans tracks; it does not mutate a project or claim the layer is playable. Integration must create the native state-machine layer with `blend: "add"`, attach a state/animation to that layer, then apply the returned deltas with native `set_keys`. That integration requires a separate end-to-end render acceptance test before it is enabled in scenario compilation.

Run the unit tests with `npm test`.
