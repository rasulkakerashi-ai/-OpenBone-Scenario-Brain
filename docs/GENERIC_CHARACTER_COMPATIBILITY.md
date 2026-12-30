# Generic character compatibility gate

## Goal

Scenario Brain must work with different character designs without assuming that every character is a human biped. The supported input is an OpenBone `.obone` project; character identity, species, proportions, view and rig topology are not fixed by the planner.

"Generic" means that the brain inspects the actual document and chooses only operations supported by that document. It does **not** mean that one motion-capture model or one animation clip can correctly drive every possible rig.

## Capability-first inspection

For every imported character, inspect the native OpenBone document before selecting motion:

1. Read the document summary and the skeleton, animations and state-machine sections with `get_summary` and `get_document`.
2. Record actual bone IDs/names, parent hierarchy, bone lengths, slots, skins, attachments, IK constraints/targets, animation names and timeline targets.
3. Validate references with `validate`; inspect setup and representative animated poses with `inspect_pose` and `render_frame`.
4. Build a capability profile from observed structure, not from a guessed species label:
   - **native clips**: the actual action names and which bones/slots they animate;
   - **locomotion anatomy**: observed leg/foot or paw chains, support targets and IK constraints;
   - **view**: evidence for front, side or back artwork/rig structure; do not infer a side view from a name;
   - **dialogue**: mouth slot/attachments and existing facial clips;
   - **motion source compatibility**: explicit mapping, source/target hierarchy and scale evidence.
5. Match a story beat only to a compatible native clip or a supported native operation. If evidence is incomplete, report the missing capability and stop that beat before editing.

The profile is descriptive and conservative. Bone names can suggest candidates but never prove that a bone is an ankle, paw, wing or hand. Ambiguous mappings require explicit confirmation.

## Motion-source compatibility matrix

| Source or operation | What it actually supports | Generic-character policy |
|---|---|---|
| Existing OpenBone animation | Authored native timelines on the current rig | Preferred. Inspect animated targets and preview before matching a beat. |
| `paste_keys` / occurrence clip copy | Copies existing native timeline keys | Reuse only a compatible clip already present on that rig; preserve the source clip. |
| `retarget_animations` | Native retargeting from another OpenBone document/animation | Conditional. Require explicit bone correspondence, compatible hierarchy/proportions and a rendered review; never assume species-independent retargeting. |
| `save_pose` / `apply_pose` | Native reusable poses | Use only poses authored for a compatible rig; a pose is not a full motion cycle. |
| `animate_from_video` | Tracks one visible person's human body using a 33-point body model; MP4/WebM/MOV; tracking runs in the connected editor/browser | **Human-body reference only.** Not a general animal, creature, quadruped, winged-character or arbitrary-cartoon tracker. A cartoon human may also fail tracking. |
| `animate_from_pose_track` | Applies a previously saved track in the same 33-point MediaPipe body format | Inherits the human-body limitation. A saved track does not become species-neutral. |
| `lock_feet` | Detects slow/low foot contacts on selected foot/IK target bones | Conditional. Use only after confirming the rig's support limbs and targets represent the intended ground contacts. Do not automatically treat paws, hooves, wheels or wings as human feet. |
| Native OpenBone editor-authored animation | A human author can create/adjust native clips in OpenBone | Valid native source after inspection and preview; Scenario Brain orchestrates but does not calculate replacement keys. |

## Safe selection policy

- **Green — reuse:** the target rig contains a real native clip whose animated targets and visual action match the requested beat.
- **Amber — inspect/confirm:** a candidate clip or retarget exists, but mapping, hierarchy, contact targets, view or scale is uncertain. Do not apply until confirmed and previewed.
- **Red — unsupported:** no compatible native clip/source exists, or the only proposed path is to feed a non-human character into the human body tracker. Stop before animation edits and explain what native source is needed.

Never silently convert an unmatched beat into a generic walk, idle, gesture or dialogue animation. Never create procedural motion or hand-authored keyframes in Scenario Brain to fill a gap.

## Character families are observations, not hard-coded templates

The planner should not contain a closed list such as "human/rabbit/dog/dragon" with fabricated default bone maps. A quadruped may have four ground-contact limbs; a bird may have wings and legs; a stylized character may have a single sprite-sequence root. Their capabilities must be read from their actual native document and existing clips. If the rig cannot express an action independently, report that limitation instead of pretending it can.

## Required acceptance evidence

A compatibility decision is not accepted from matching names alone. Keep evidence for:

- native document inspection and validation;
- confirmed bone/slot/IK mappings;
- source and target animation names and affected timelines;
- rendered native preview at representative action/contact frames;
- visible absence of broken limbs, foot/paw sliding, unintended flips, or source-clip damage.

CI can verify orchestration and schema handling; only a real OpenBone render can establish that a particular character/action pairing looks correct. User visual acceptance remains required for the animation-quality milestone.
