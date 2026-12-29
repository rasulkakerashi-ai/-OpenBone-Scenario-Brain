# Sparse additive gesture overlays

Scenario Brain's procedural motion generator emits absolute property values based on the imported rig's setup pose. OpenBone's native `add_layer` with `blend: "add"` expects bone changes to be added relative to that setup pose. Passing the absolute values through unchanged would therefore double the setup transform.

`src/sparse-overlay.js` is a pure planning adapter that:

- Keeps only explicitly allowed upper-body groups (head, torso, arms, forearms, hands, eyes and jaw by default).
- Excludes legs and root/hip motion by default, so a gesture cannot accidentally replace the supporting walk cycle or character travel.
- Converts each accepted key to `value - setupPose[property]`, with a zero delta at neutral keys.
- Rejects unknown bones, unsupported properties, missing setup values, malformed/non-monotonic key times and overlays exceeding the configured track budget.
- Reports every skipped track with a reason; it never silently broadens the mask.

This is deliberately a sparse allowlist, **not an OpenBone body-part mask**. The function only plans tracks; it does not mutate a project or claim the layer is playable. Integration must create the native state-machine layer with `blend: "add"`, attach a state/animation to that layer, then restore each track setup value to its delta keys before sending absolute values to native `set_keys`. OpenBone itself computes the additive difference from setup pose; sending raw deltas as absolute keys would shift the bone toward the origin. That integration requires a separate end-to-end render acceptance test before it is enabled in scenario compilation.

Run the unit tests with `npm test`.


## Native adapter

`src/sparse-overlay-native.js` materializes a validated plan with OpenBone's native MCP operations: it creates a dedicated animation, writes only selected bone/property delta tracks with `set_keys`, adds a state-machine layer using `blend: "add"`, and assigns the animation to that layer with `add_state`. The adapter preflights required tools and validates all tracks before its first mutation. It remains a low-level building block and is not yet enabled in scenario compilation; render-based acceptance and production one-shot scheduling are still required.
