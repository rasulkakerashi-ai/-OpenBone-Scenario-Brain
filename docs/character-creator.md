# Procedural Character Creator

Scenario Brain can now ask the native OpenBone MCP server to create an editable cartoon humanoid from native vector shapes. It does not create a parallel animation format or renderer.

## Create a character from a written description

Use the local Ollama model to translate a free-form description into a validated design specification, then pass that specification into the same native OpenBone character builder:

```bash
node src/cli.js character create --prompt "A tall, stocky elderly man with long white hair, a long white beard, traditional brown clothes and a wooden cane" --out characters/old-sage.obone --model qwen2.5:3b
```

The interpreter validates all generated fields before OpenBone is modified. Supported variation includes body build (slim, average, athletic, stocky, heavy), height, head size, hair style (short, spiky, long, curly, bald), facial hair, palette colours and simple accessories (glasses, hat, backpack or cane). The generated body proportions affect bone lengths and torso/head geometry; facial hair, hair variants and accessories are separate native slots/shapes. The original description and structured spec are returned to the caller for traceability. If Ollama is unavailable or returns invalid data, creation stops instead of silently generating a default character.


## One-click sample character in Browser Studio

Open **آزمایشگاه کاراکتر** and choose **ساخت شخصیت آزمایشی آماده**. No uploaded `.obone`, image, prompt or running Ollama server is required. The studio calls the same native OpenBone character creator with its built-in starter design, then registers the `.obone` project, default PNG, outfit/expression PNGs and animated Walk GIF in the workspace file list. It opens the still preview and walk animation so the first-time user can inspect the result immediately. All generated assets remain inside `.scenario-brain-workspace/outputs/`.

## Inspect and map an imported character

First inspect the exact names supplied by the imported OpenBone document, then request conservative mapping suggestions:

```bash
node src/cli.js inspect imports/character.obone
node src/cli.js character map --project imports/character.obone
```

The mapping assistant compares attachment and bone names already present in the document. It reports up to three candidates, a confidence band and an explicit confirmation requirement. It does not invent bones, rename parts, or apply a mapping automatically. Generic names such as `layer_07` remain unmapped until a person identifies them.

After confirming the actual slot, attachment, optional skin and influencing bones, pass those exact names to the native mesh pipeline:

```bash
node src/cli.js character mesh --project imports/character.obone \
  --mesh torso=shirt --bones torso=torso,neck \
  --mesh left-arm=sleeve --bones left-arm=left-upper-arm,left-forearm \
  --out outputs/character-refined.obone
```

The browser studio offers the same read-only **پیشنهاد نگاشت قطعات** action after selecting an imported project. It displays advisory results only; the native mesh refinement remains a separate, explicit action. Source projects are preserved and the mesh pipeline validates the output before saving.

## Create a character

```bash
node src/cli.js character create --name "Story Hero" --out characters/story-hero.obone
```

The built-in template creates an 18-bone rig with separate torso, neck, head, jaw, upper arms, forearms, hands, thighs, shins, feet and independent foot IK targets. Native two-bone IK constraints are added to both legs so the feet can be repositioned without manually solving the leg joints. Face details are separate vector attachments. The `Mouth` slot includes `mouth_rest`, `mouth_closed`, `mouth_small`, `mouth_open`, `mouth_wide` and `mouth_round` attachments, with a jaw bone for generated speaking gestures. This makes the starter rig compatible with the project's six-shape dialogue/lip-sync mapping. It creates eight editable native clips (`Blink`, `Idle`, `Walk`, `Run`, `Talk`, `Wave`, `Jump`, `Point`). The Walk clip uses four alternating stride phases and calls OpenBone's native `lock_feet` tool on both leg IK targets, followed by native `find_loop` analysis with loop cropping enabled. The creator returns both native reports, and the real-engine integration test asserts that both operations ran. Blink swaps the eye-slot attachment using OpenBone's native slot-attachment timeline keys. Four expression skins (`Happy`, `Sad`, `Surprised`, `Angry`) replace the brow and mouth attachments without changing the rig. Native skin sets combine each expression with both outfit skins, so a user can select an outfit and expression together. The creator validates the project, measures rig complexity with `get_stats` and exports default/outfit/expression PNG previews plus a Walk GIF. The face and outfit include ears, brows, eye highlights, collar, pocket, belt and buckle details, all as separate recolourable vector attachments. Left/right shoes are mirrored around the foot bones. The leg IK bend directions are explicitly mirrored, and long hair receives separate native physics-driven swing bones.

Two additional editable OpenBone outfit skins are included: `Adventure` and `Formal`. They reuse the existing garment slots and attachment names, so outfit switching does not alter the skeleton, mouth mapping or animation clips. The creator exports three still previews (default, Adventure and Formal) plus a native one-second `Walk` GIF next to the `.obone` file. The result JSON reports the skin names, constraint count, rig statistics and preview paths.

Optional palette flags:
- `--skin #e8aa78`
- `--hair #493329`
- `--shirt #3978a8`
- `--trousers #34445e`
- `--shoes #292a32`
- `--accent #e6b84d`
- `--background #f4f1e8`

This is a modular flat-vector character generator with a validated natural-language design path, not yet a high-detail illustrated character. The design vocabulary is intentionally bounded so every generated property maps to a known native rig/shape operation. The current generated artwork is front-facing; side/back turnarounds, more outfit variants, a complete expression library, custom imported-part editor and a drag-and-drop visual character builder remain future work. Existing user-supplied `.obone` rigs remain preferred and are not overwritten by auto-generation.

The implementation uses native OpenBone operations, including `new_project`, `add_bone`, `add_slot`, `add_shape`, `add_ik_constraint`, `add_skin`, `create_animation`, `set_keys`, `get_stats`, `validate`, `render_frame` and `export_file`. Scenario Brain orchestrates these operations; it does not create a parallel rig format or renderer.

## Inspect an imported character before mapping parts

Run the native project inspection before assigning body-part roles or refining weights:

```bash
node src/cli.js inspect characters/imported-character.obone
```

The inspection now requests OpenBone's complete document through `get_document(section: "all")` and reports the exact bone, slot, skin and attachment names exposed by that document, alongside the existing summary, skeleton, animation and validation results. Attachment entries retain their native skin and slot context. This is an inventory, not an automatic semantic guess: a slot named `layer_07` is never silently treated as an arm or leg. Use the returned names to prepare an explicit `character mesh` mapping, then let OpenBone's native mesh tracing and weight tools do the deformation work. The original project remains read-only during inspection.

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


## Retarget a saved body-motion track

OpenBone can map a previously tracked body onto a character rig without requiring the editor to remain connected. A `.pose.json` track can be created by the native `animate_from_video` tool (use its `saveTrack` option while the OpenBone editor is connected), or by the editor's **Animate from video → Save tracking** workflow. Once the track exists, Scenario Brain uses native `animate_from_pose_track`:

```bash
node src/cli.js character motion --project characters/hero.obone --track motion/walk.pose.json --animation Walk --out characters/hero-walk.obone
```

The command copies the source rig, applies the motion to the copy, validates and saves it, inspects the retargeted pose, and exports a GIF preview. The original rig and the saved pose track are not modified. The command refuses to overwrite the input project.

Optional controls:

- `--mapping bones.json`: explicit OpenBone bone-name → tracked body-part mapping.
- `--at 1.5`: start the motion at this animation time in seconds.
- `--smoothing 0.6`: jitter filtering from 0 (raw) to 1 (very smooth).
- `--mode direction|relative`: point bones along tracked segments, or preserve their setup angle and apply relative changes.
- `--root-motion full|inPlace|off`: choose how the hips follow the tracked body.
- `--mirror`: mirror the track and swap left/right.
- `--front-side left|right`: identify the front side for rigs with front/back bone names.
- `--fps 24`: preview GIF frame rate (1–60).

The tracking file uses OpenBone's MediaPipe Pose Landmarker format: `{width, height, fps, frames}`, with 33 normalized landmark points per frame. This workflow retargets body motion; it does not invent missing joints or guarantee a perfect fit for every differently proportioned rig. Review the GIF and the returned pose report before using the result in a final scene. The native video tracker requires a connected OpenBone editor, but applying an already-saved pose track does not.


## Improve deformation on imported character parts

For layered artwork already imported into OpenBone, explicitly select each slot, attachment and the bones allowed to influence it. Scenario Brain composes OpenBone's native trace_mesh, auto_weights, smooth_weights and prune_weights tools on a separate copy:

```bash
node src/cli.js character mesh --project characters/layered.obone \
  --mesh torso=shirt --bones torso=torso,neck \
  --mesh left-arm=sleeve --bones left-arm=left-upper-arm,left-forearm \
  --out characters/layered-deformed.obone
```

Repeat --mesh slot=attachment followed immediately by --bones slot=bone1,bone2 for every part. Names must match the actual OpenBone document; the command never guesses attachments or bones. Optional controls: --max-hull 48, --interior 4, --max-influences 2, --smoothing 0.35 and --threshold 0.03. It validates and saves the copy, inspects the setup pose, measures mesh complexity and exports a PNG preview. Automated weights are a starting point; review the preview around joints, clothing overlaps and accessories before using the result in a final scene.


## Prepare imported character artwork with OpenBone

Use OpenBone's native `process_image` tool to remove a flat background, trim transparent margins and discard stray pixels before importing a character part. The source image is never changed; output must be a new PNG path:

```bash
node src/cli.js character prepare-image --input imports/character-green-screen.png \\
  --key-color "#00ff00" --tolerance 24 --softness 28 --trim --keep-largest \\
  --out outputs/character-clean.png
```

The command returns OpenBone's measured `box` (the prepared image's position in source-image pixels). Keep this box when placing separated parts back onto the original canvas so the character does not drift. This does not separate overlapping limbs or invent missing artwork: use genuinely separate source layers/parts for native AutoRig.


## Attach real dialogue recordings and native lip-sync

The browser studio's **صدای واقعی دیالوگ و هماهنگی لب‌ها** panel accepts three JSON maps. In the browser studio, upload each audio file into the workspace first, then use its workspace-relative path in the dialogue map (for example, `imports/hero.wav`). For direct CLI use, the path is resolved relative to the stage project's folder. Beat IDs must match the compiled scenario beat IDs exactly.

Example:

```json
{
  "dialogueAudio": {
    "scene1-dialogue1": "imports/hero.wav",
    "scene1-dialogue2": "imports/friend.mp3"
  },
  "mouthSlots": {
    "hero": "Mouth"
  },
  "mouthMappings": {
    "hero": {
      "rest": "mouth_rest",
      "closed": "mouth_closed",
      "small": "mouth_small",
      "open": "mouth_open",
      "wide": "mouth_wide",
      "round": "mouth_round"
    }
  }
}
```

The build uses OpenBone's native `import_audio` and `add_audio_key` for dialogue playback. For WAV, an explicitly supplied mouth slot, and all six explicit attachment names, it uses native `lip_sync`, which analyses the recording and keys those mouth attachments on the matched per-beat occurrence animation. If the six-name mapping is incomplete, lip-sync is skipped rather than allowing OpenBone to guess attachment names. MP3/OGG/FLAC are scheduled as audio only. The original source clips are not edited. No voice recording, mouth slot or attachment mapping is invented. Audio file paths are resolved inside the local studio workspace.


## Long-story segmented rendering from the browser studio

The **رندر بخش‌بندی‌شده برای سناریوی بلند** option uses the existing native `render-segments` pipeline. It splits a story into render-sized chunks (up to 20 seconds and 12 beats), renders every chunk through OpenBone on a fresh copy of the stage, measures and carries character root positions between chunks, validates non-empty GIF/MP4 outputs, and joins MP4 files with FFmpeg. Simultaneous acting by different characters stays in the same segment. FFmpeg must be installed and available on PATH. The final video and per-segment files are kept in the local workspace outputs folder. This option is separate from the single-pass build path.
