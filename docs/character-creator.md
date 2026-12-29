# Procedural Character Creator

Scenario Brain can now ask the native OpenBone MCP server to create an editable cartoon humanoid from native vector shapes. It does not create a parallel animation format or renderer.

## Create a character from a written description

Use the local Ollama model to translate a free-form description into a validated design specification, then pass that specification into the same native OpenBone character builder:

```bash
node src/cli.js character create --prompt "A tall, stocky elderly man with long white hair, a long white beard, traditional brown clothes and a wooden cane" --out characters/old-sage.obone --model qwen2.5:3b
```

The interpreter validates all generated fields before OpenBone is modified. Supported variation includes body build (slim, average, athletic, stocky, heavy) with distinct tapered shoulder/chest/waist/hip silhouettes, height, head size, hair style (short, spiky, long, curly, bald), facial hair, palette colours and simple accessories (glasses, hat, backpack or cane). The generated body proportions affect bone lengths and torso/head geometry; facial hair, hair variants and accessories are separate native slots/shapes. The original description and structured spec are returned to the caller for traceability. If Ollama is unavailable or returns invalid data, creation stops instead of silently generating a default character.

## Create a character

```bash
node src/cli.js character create --name "Story Hero" --out characters/story-hero.obone
```

The built-in template creates an 18-bone rig with separate torso, neck, head, jaw, upper arms, forearms, hands, thighs, shins, feet and independent foot IK targets. Native two-bone IK constraints are added to both legs so the feet can be repositioned without manually solving the leg joints. Face details are separate vector attachments. The `Mouth` slot includes `mouth_rest`, `mouth_closed`, `mouth_small`, `mouth_open`, `mouth_wide` and `mouth_round` attachments, with a jaw bone for generated speaking gestures. This makes the starter rig compatible with the project's six-shape dialogue/lip-sync mapping. It creates nine editable native clips (`Blink`, `Idle`, `Walk`, `Walk-Profile`, `Run`, `Talk`, `Wave`, `Jump`, `Point`). The `Walk-Profile` clip is authored with OpenBone native `mirror_keys` using `flip:false` and a half-cycle offset, so the far-side limbs follow side-view gait rules rather than front-view reflection; a separate `*-walk-profile.gif` preview is exported. Blink swaps the eye-slot attachment using OpenBone's native slot-attachment timeline keys. Four expression skins (`Happy`, `Sad`, `Surprised`, `Angry`) replace the brow and mouth attachments and add expression-specific cheek layers without changing the rig. Native skin sets combine each expression with both outfit skins, so a user can select an outfit and expression together. The creator validates the project, measures rig complexity with `get_stats` and exports default/outfit/expression PNG previews plus a Walk GIF. The face and outfit include ears, brows, eye highlights, collar, pocket, belt and buckle details, all as separate recolourable vector attachments. Left/right shoes are mirrored around the foot bones. The leg IK bend directions are explicitly mirrored, and long hair receives separate native physics-driven swing bones.

Two additional editable OpenBone outfit skins are included: `Adventure` and `Formal`. They reuse the existing garment slots and attachment names, so outfit switching does not alter the skeleton, mouth mapping or animation clips. The creator exports three still previews (default, Adventure and Formal) plus a native one-second `Walk` GIF next to the `.obone` file. The result JSON reports the skin names, constraint count, rig statistics and preview paths.

Optional palette flags:
- `--skin #e8aa78`
- `--hair #493329`
- `--shirt #3978a8`
- `--trousers #34445e`
- `--shoes #292a32`
- `--accent #e6b84d`
- `--background #f4f1e8`

This is a modular flat-vector character generator with a validated natural-language design path, not yet a high-detail illustrated character. The design vocabulary is intentionally bounded so every generated property maps to a known native rig/shape operation. The torso now uses five distinct editable polygon silhouettes (slim, average, athletic, stocky and heavy), and outfit skins preserve the exact body geometry. The current generated artwork is still front-facing; static side/back turnarounds, true profile/back artwork skins, more outfit variants, a complete expression library, custom imported-part editor and a drag-and-drop visual character builder remain future work. The new `Walk-Profile` is a side-view motion clip, not a finished side-view character turnaround. Existing user-supplied `.obone` rigs remain preferred and are not overwritten by auto-generation.

The implementation uses native OpenBone operations, including `new_project`, `add_bone`, `add_slot`, `add_shape`, `add_ik_constraint`, `add_skin`, `create_animation`, `set_keys`, `get_stats`, `validate`, `render_frame` and `export_file`. Scenario Brain orchestrates these operations; it does not create a parallel rig format or renderer.

## Rig an imported character

If artwork has already been separated into individual named image parts (for example, layers from a PSD imported into OpenBone as separate slots), let OpenBone build the skeleton instead of recreating its AutoRig logic in Scenario Brain:

```bash
node src/cli.js character rig --project characters/my-layered-parts.obone
```

The command creates a separate `*-rigged.obone` copy and asks OpenBone's native `auto_rig` for a dry-run joint/part plan before applying anything. It then applies the same plan with leg IK enabled and small details sharing their parent bone, validates and saves the copy, inspects the setup pose with native `inspect_pose`, and exports a PNG preview. The result includes both the plan and the measured pose. The original source project is never overwritten. Use `--dry-run` to return only OpenBone's plan without applying changes, `--no-ik` to disable leg IK, `--details bones` to give every part its own bone, or `--slots head,torso,left-upper-arm,right-upper-arm,left-thigh,right-thigh` to select parts explicitly.

AutoRig expects separate image/mesh attachments in named slots and uses their overlap to infer joints. It is not a one-click cutout tool for a single flattened character image. For a flattened source image, separate the body parts first in an image editor or through OpenBone's native image-preparation/import workflow.

## Use generated characters directly in a story

For a scenario whose characters do not yet have rig files, the build and segmented-render commands can create native starter rigs automatically and import them into the stage:

```bash
node src/cli.js build story.txt --project stage.obone --auto-characters --export mp4
```

By default, generated rigs are written to `characters/<character-id>.obone`. Change that folder with `--character-dir path/to/rigs`. Existing `--character id=path.obone` entries take priority, so a mixed cast can combine custom rigs with automatically generated characters. The same flags work with `render-segments`.

Automatic creation requires the local OpenBone MCP server and writes new character project files before the scenario build begins. Review the generated rigs and keep backups of the stage project before rendering.


## Import a character with front, profile and back artwork

Prepare three aligned turnarounds. For each view, export one transparent PNG per anatomical part (for example `head`, `torso`, `left-upper-arm`, `left-forearm`, `left-thigh`, `left-shin`). The three views must use the same part names and the same full-canvas dimensions, with transparent padding preserving each part's position.

Create a JSON manifest such as `art/story-hero-views.json`:

```json
{
  "front": [
    { "name": "torso", "path": "art/front/torso.png" },
    { "name": "head", "path": "art/front/head.png" }
  ],
  "profile": [
    { "name": "torso", "path": "art/profile/torso.png" },
    { "name": "head", "path": "art/profile/head.png" }
  ],
  "back": [
    { "name": "torso", "path": "art/back/torso.png" },
    { "name": "head", "path": "art/back/head.png" }
  ]
}
```

Import the manifest into a new native OpenBone project:

```bash
node src/cli.js character import --name "Story Hero" --out characters/story-hero.obone --views art/story-hero-views.json --deform-meshes

Mesh tracing is applied to the actual visible Front-skin region attachments after the shared AutoRig is built. OpenBone replaces those displayed regions with weighted meshes; Profile and Back remain image regions in this version.
```

Scenario Brain checks every PNG and the matching part-name sets before connecting to OpenBone. It copies source artwork into a sibling `story-hero-parts/` folder, registers images and region attachments with native `add_image`, `add_slot` and `add_region`, then asks OpenBone's native `auto_rig` for a dry-run plan before applying one shared skeleton from the front view. It creates native `Front`, `Profile` and `Back` skins and view-switch clips using skin keys. The importer validates, measures and saves the result, then exports one transparent PNG preview for each view. Add `--deform-meshes` to opt in to OpenBone native `trace_mesh` on each displayed Front-skin part (balanced outline, three interior rows, 1.5-pixel edge tolerance). The importer verifies that OpenBone reports weighted vertex transforms for the generated meshes. Profile and Back remain region attachments for now; leave the flag off for the lighter region-only workflow.

**Important:** this workflow does not invent side/back artwork or automatically cut a flattened image into limbs. The artist must supply genuine turnarounds with matching part names and aligned canvas positions. All part PNGs must use identical full-canvas dimensions; do not tightly crop limbs independently. PNG is the supported import format in this workflow. Existing project files and asset folders are never overwritten. Keep the generated assets folder beside the `.obone` project because image references are relative.

The three preview files are written beside the project:
- `story-hero-front.png`
- `story-hero-profile.png`
- `story-hero-back.png`


### True front / profile / back turnarounds

The multi-view importer accepts a JSON manifest with the same anatomical part names in all three views. Every PNG must use the same full-canvas dimensions and transparent padding; align the artwork in your drawing program before export.

```json
{
  "front": [
    { "name": "torso", "path": "art/front/torso.png" },
    { "name": "head", "path": "art/front/head.png" }
  ],
  "profile": [
    { "name": "torso", "path": "art/profile/torso.png" },
    { "name": "head", "path": "art/profile/head.png" }
  ],
  "back": [
    { "name": "torso", "path": "art/back/torso.png" },
    { "name": "head", "path": "art/back/head.png" }
  ]
}
```

Save this as `art/story-hero-views.json`. Scenario Brain builds the rig once from the front view using OpenBone native AutoRig, then attaches the corresponding profile/back art to the same slots in native `Profile` and `Back` skins. It creates `Front`, `Profile` and `Back` skin sets plus `View-Front`, `View-Profile` and `View-Back` helper clips with native skin keys. The front attachments remain the setup-pose artwork. This does not invent side/back artwork: the artist must provide genuine turnarounds with matching part names and aligned canvas positions. The three views share one skeleton; complex perspective-specific bone offsets may still need manual tuning in OpenBone.


The importer exports three independent transparent PNG previews beside the project:
- `<name>-front.png`
- `<name>-profile.png`
- `<name>-back.png`

These previews are rendered by OpenBone from the corresponding native view-switch clips, not assembled by the importer.
