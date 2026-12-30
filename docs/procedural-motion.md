# DELETED LEGACY MOTION PROTOTYPE — HISTORICAL NOTES

 > **The source module and its tests have been deleted.** This file is retained only as a historical record of the rejected custom motion approach. Do not recreate or port these recipes into Scenario Brain. A beat without a suitable native OpenBone clip must be rejected and supplied with a native clip, saved pose/pose track, or reference-video capture.

# Legacy procedural motion generation

The historical prototype described below created deterministic helper animations by calculating bone keys inside Scenario Brain. That approach violated the native-only architecture and has been removed. This is not a generative video model: it creates OpenBone keyframes from the rig's existing bone names and setup-pose values.

First-pass supported actions:
- Walk and run: alternating thigh/shin and arm motion, with optional torso/head counter-motion, hip bounce and forward travel through the hip bone. Phrases such as "walks in place" suppress forward travel.\n- Approach and retreat: a walk-cycle variant with a root-translation path toward or away from the partner; callers may set `travelDirection` from the stage layout. This is linear root motion, not collision-aware navigation.
- Jump: crouch, take-off, airborne pose and landing keys.
- Wave: upper-arm, forearm and hand keys.
- Dialogue: a speaking gesture using jaw/head/torso bones. This is not phoneme-accurate lip sync.
- Look and turn: head/torso motion.
- Listen and nod: restrained listener reactions without invented arm movement.
- Point: a one-sided arm/forearm/hand gesture that holds its target direction.\n- Reach: a one-sided arm extension with a brief hold and controlled recovery; optional head/torso gaze can orient toward a dialogue partner. This is a reaching pose, not verified hand-to-object contact.
- Offer and receive: distinct one-sided arm/forearm/hand gestures with optional partner-directed gaze. They provide readable give/accept acting beats, but do not transfer a prop or calculate hand-to-hand contact.
- Surprise: a readable head-and-torso recoil with both arms raised; it requires recognizable head, torso and arm bones.

The generator recognizes conservative English/Persian bone-name patterns and writes absolute bone-property values through OpenBone's public `create_animation` and `set_keys` MCP tools. It does not rename bones, change the setup pose, or invent missing limbs. If the rig lacks bones required for an action, execution stops and explains what it could not identify.

Generated helper animations are named `<scene>_auto_<action>`. Existing matching clips always take priority. New animation and state-machine edits are tracked for rollback if validation, simulation or preview rendering fails.

Accurate phoneme-driven mouth shapes, foot locking, IK-aware contacts, nuanced facial acting, physical prop transfer/contact and motion-quality review remain future work. Offer/receive gestures are independent acting poses: they do not prove that the hands meet or that an object changes ownership. Reach is an expressive approximation and does not attach the hand to a prop or another character. Pointing and surprise are deterministic first-pass gestures; they are not context-aware acting or hand-to-object contact.



## Partner-directed approach and retreat

Generated approach/retreat clips use the explicitly named character in the action text when available; otherwise they move toward the nearest staged partner. Retreat reverses that direction. Direction-specific generated clips are cached separately so a character can approach a partner on either side without reusing the wrong-way animation.
