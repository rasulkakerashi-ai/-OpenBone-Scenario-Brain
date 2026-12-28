# Procedural motion generation

The executor can create deterministic, editable helper animations when the target rig has no matching clip. This is not a generative video model: it creates OpenBone keyframes from the rig's existing bone names and setup-pose values.

First-pass supported actions:
- Walk and run: alternating thigh/shin and arm motion, with optional torso/head counter-motion, hip bounce and forward travel through the hip bone. Phrases such as "walks in place" suppress forward travel.
- Jump: crouch, take-off, airborne pose and landing keys.
- Wave: upper-arm, forearm and hand keys.
- Dialogue: a speaking gesture using jaw/head/torso bones. This is not phoneme-accurate lip sync.
- Look and turn: head/torso motion.
- Listen and nod: restrained listener reactions without invented arm movement.
- Point: a one-sided arm/forearm/hand gesture that holds its target direction.
- Surprise: a readable head-and-torso recoil with both arms raised; it requires recognizable head, torso and arm bones.

The generator recognizes conservative English/Persian bone-name patterns and writes absolute bone-property values through OpenBone's public `create_animation` and `set_keys` MCP tools. It does not rename bones, change the setup pose, or invent missing limbs. If the rig lacks bones required for an action, execution stops and explains what it could not identify.

Generated helper animations are named `<scene>_auto_<action>`. Existing matching clips always take priority. New animation and state-machine edits are tracked for rollback if validation, simulation or preview rendering fails.

Accurate phoneme-driven mouth shapes, foot locking, IK-aware contacts, nuanced facial acting, physical prop contact and motion-quality review remain future work. Pointing and surprise are deterministic first-pass gestures; they are not context-aware acting or hand-to-object contact.
