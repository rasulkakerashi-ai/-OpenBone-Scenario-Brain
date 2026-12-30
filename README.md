# OpenBone Scenario Brain

> **Development rule — work in verified batches:** Group related work into larger cycles, parallelize independent tasks safely, run chained tests, fix issues before reporting, and never claim an unrun test succeeded. Scenario Brain is the planner/orchestrator; native OpenBone tools remain the animation engine. **Until animation quality is accepted, keep animation/render/export on OpenBone's native path; consider FFmpeg only after that quality milestone.**

**Always follow the [Development Playbook](docs/DEVELOPMENT_PLAYBOOK.md)** before starting a development batch. It defines the batch workflow, safe parallelism, OpenBone-first boundaries, FFmpeg timing, evidence-based acceptance, and reporting rules.

## Native motion donor inspection

The Scenario tab can inspect an uploaded donor `.obone` before retargeting. The read-only catalog reports each authored clip's duration, timeline/key counts, foot-target swing, root/hip displacement and background/ground-layer scrolling. It distinguishes character-root travel from scene-scroll travel and from an in-place cycle, so a walk clip is not mistakenly presented as a complete forward-travel solution after retargeting. This inspection reads project JSON only; it does not generate, rewrite or render animation. OpenBone remains responsible for retargeting, editing, simulation and rendering.

The official OpenBone Walker example is a useful reference: its walk is a one-second native cycle with alternating foot-target motion, while forward travel is expressed through scrolling environment layers. Retargeting only the character clip therefore cannot, by itself, move the scenery. Browser Studio now surfaces that distinction before automatic character motion transfer.

## Browser Studio (local web interface)

Start the browser workspace on the same computer that has Scenario Brain, OpenBone MCP and (optionally) Ollama installed:

```bash
npm install
npm run studio
```

Then open `http://127.0.0.1:4173`. On Windows, `start-studio.bat` is also provided. The server binds to loopback only; it is not exposed to the LAN or public internet. Uploaded projects and generated files stay under the ignored `.scenario-brain-workspace/` directory.

The browser workspace also includes a native artwork-preparation panel: select an uploaded PNG/JPG/WebP, optionally key out a flat green background, trim transparent margins and remove stray specks. It calls OpenBone's `process_image` tool and keeps the original file unchanged. Its returned pixel-space `box` helps preserve the part's original placement. This does not split a flattened character into body parts; AutoRig still needs separate named layers/slots.

The first browser milestone exposes the main workflows: upload local `.obone` projects, inspect and validate a project, request a native AutoRig plan or run AutoRig on a safe copy, create a character from a prompt with local Ollama, compile a scenario, prepare it against a stage, and build/render it. The browser calls the existing Scenario Brain CLI, which in turn uses the real OpenBone MCP tools; it does not emulate the animation engine.

This is the initial browser control surface, not yet a claim that every advanced CLI option has a visual editor. Fine-grained animation editing, per-character dialogue/audio mapping, camera controls, live timeline preview, job progress streaming and in-browser asset management are follow-on UI milestones. OpenBone remains a local desktop/MCP dependency; the browser is the control panel.

A lightweight, cross-platform project focused on one job: **turn a written 2D animation scenario into a timed OpenBone animation using a character rig that already exists in the project**.

This repository is an orchestration layer, not a replacement for OpenBone. OpenBone remains responsible for rigging, animation editing, rendering, validation and export. Its MCP server exposes those editor operations to the automation client.

## Current milestone: native-only motion enforcement

Implemented:
- Persian/English scenario compiler with character roles, actions and dialogue.
- Optional local Ollama interpretation for free-form story text, followed by deterministic schema validation.
- One-click Browser Studio sample-character structure creation through OpenBone's native rig/shape tools, with PNG previews; motion clips are not synthesized by Scenario Brain.
- Continuous scene timeline and duration control.
- Read-only OpenBone MCP inspection and document validation.
- Action/dialogue matching against real animation clips, with explicit JSON overrides.
- Native OpenBone clip matching and explicit rejection of unmatched beats; no automatic custom bone-keyframe synthesis in the sequence executor.
- State-machine construction through OpenBone MCP, clip speed adjustment, native OpenBone cross-fade transitions between consecutive clips, simulation, validation and GIF preview.
- Measured pose-boundary diagnostics; custom pose-handoff key generation has been removed.
- Per-beat occurrence clips copied from native source timelines through OpenBone's `create_animation` and `paste_keys`; source clips stay unchanged, with no custom root-motion offsets.
- Optional MP4/WebM export through OpenBone only after explicit animation-quality acceptance (`OPENBONE_QUALITY_ACCEPTED=true`).
- Rollback of newly added state-machine edits if simulation, validation or preview fails.
- Automated tests and Linux/Windows CI.
- Real OpenBone MCP integration tests that create a temporary native rig, seed Walk/Talk clips through OpenBone's editor tools, copy those native timelines with `paste_keys`, run native foot locking and lip-sync, and render a real GIF preview.
- Multi-character imports using one existing `.obone` rig per declared character.
- Planner-only story segmentation remains available; actual segmented rendering is disabled until cross-segment continuity can be handled natively.

**Current limits:** multi-character builds require one existing `.obone` rig per declared character and a stage `.obone` project. Simultaneous beats across different characters use native OpenBone state-machine layers. One action plus one dialogue beat may overlap on a character only when compatible native clips exist; an additive layer is not a body-part mask. Unmatched beats are rejected before animation edits—Scenario Brain no longer synthesizes walk, gesture, dialogue, facial, root-motion or handoff keyframes. Root-motion rebasing and pose-handoff generation have been removed from the executor; source clips are preserved and continuity diagnostics report any discontinuity. Automatic facial-expression/blink key planning has also been removed; use authored native facial clips and OpenBone's native `lip_sync`. Use OpenBone's native `lock_feet` operation after pose-track capture when the rig exposes valid foot/IK targets. Segmented rendering is temporarily disabled because its previous cross-segment continuity depended on custom root-motion keys. Each native OpenBone render remains limited to 20 seconds. Camera moves, scene transitions and audio mixing are still future work.

### Long-form rendering

**Temporarily disabled in native-only mode.** The previous segmented renderer depended on custom root-motion key rebasing between segments, which violates the project's OpenBone-only animation rule. The planner-only `segment` command may still produce a `.segments.json` plan without editing an OpenBone project. Do not use `render-segments` until a verified native OpenBone cross-segment workflow replaces that custom rebasing.

Single native OpenBone renders remain limited to 20 seconds. Longer stories must wait for a native solution rather than being silently joined through the old custom path.

## FFmpeg quality gate

The project defaults to native OpenBone GIF previews and does not probe or invoke FFmpeg before the animation-quality milestone is accepted. MP4/WebM export is guarded in the orchestration layer. Long-form segmented rendering is additionally disabled until native cross-segment continuity is available. After the user has reviewed a real OpenBone output and explicitly accepted its quality, set the environment variable OPENBONE_QUALITY_ACCEPTED=true; GitHub Actions reads the repository Actions variable with the same name to enable optional FFmpeg integration coverage. Merely having FFmpeg installed does not enable it.

See [the quality acceptance checklist](docs/QUALITY_ACCEPTANCE.md) before changing this gate.

## Requirements

- Node.js 20 or newer.
- Native OpenBone GIF previews require no FFmpeg. MP4/WebM export and long-form joining require FFmpeg and remain disabled until explicit quality acceptance.
- A local Ollama server and selected model only for free-form story interpretation.

## Quick start

The platform launchers check the Node.js version, install missing npm dependencies, and pass all arguments to the scenario CLI.

**Windows (Command Prompt):**

```bat
run-windows.bat --help
run-windows.bat examples/short-scene.txt --out short-scene.plan.json
```

**Linux:**

```bash
chmod +x run-linux.sh
./run-linux.sh --help
./run-linux.sh examples/short-scene.txt --out short-scene.plan.json
```

You can still use Node directly:

```bash
npm install
npm test
npm run check
node src/cli.js examples/short-scene.txt --out short-scene.plan.json
node src/cli.js interpret story.txt --model qwen2.5:3b
node src/cli.js inspect path/to/character.obone
node src/cli.js prepare story.txt --project path/to/character.obone --ollama
node src/cli.js build story.txt --project path/to/stage.obone --character sara=path/to/sara.obone --character ali=path/to/ali.obone --ollama --export mp4
```

The `build` command modifies the selected OpenBone stage project by importing each `--character id=rig.obone` rig, matching every beat to an existing native OpenBone animation (or explicit mapping), and creating a new state machine. Unmatched beats stop before animation edits; provide a native clip, saved pose/pose track, or reference capture instead of expecting Scenario Brain to synthesize motion. For a single existing rig, `--character` remains optional. It validates the document, simulates the sequence and renders a uniquely named GIF preview. Add `--export mp4` only after animation quality is accepted and `OPENBONE_QUALITY_ACCEPTED=true` is set in the process environment. If sequence validation or rendering fails, it attempts to undo new edits; if optional MP4 export fails, it keeps the valid state machine and GIF and reports the export error.

The browser studio also accepts per-beat dialogue recordings and explicit mouth-slot/attachment maps, then routes them through OpenBone's native audio and lip-sync tools. Dialogue recordings can be attached per dialogue beat with repeated `--dialogue-audio beat_id=voice.wav` options. For example, `build` accepts `--mouth-slot sara=Mouth` and repeated `--mouth-shape sara=rest=mouth_rest` (shapes: rest, closed, small, open, wide, round). WAV files with all six mouth attachments use OpenBone's native `lip_sync`; other supported audio files play through the native `add_audio_key` track. If lip-sync fails, audio playback falls back to `add_audio_key`. Beat IDs can be read from the compiled plan JSON. Long-story segmented rendering is disabled until a native cross-segment continuity path is verified.

Run the real engine integration check with `npm run test:openbone`. It creates and removes its own temporary project and preview.

See the [native-only architecture audit](docs/NATIVE_ONLY_ARCHITECTURE_AUDIT.md) before changing execution logic. It classifies brain responsibilities, native OpenBone operations, and remaining custom-keyframe paths. See the [OpenBone capability map](docs/openbone-capability-map.md) and the [live MCP tool catalog](docs/openbone-tool-catalog.md) before adding functionality; use `npm run openbone:catalog` to refresh the inventory from the connected server. See [local Ollama interpretation](docs/ollama-interpreter.md) for model and endpoint options, and [deprecated legacy procedural-motion notes](docs/procedural-motion.md) for historical prototype details only.


## Concurrent scene timing

Scenario beats can include a fourth field for an explicit scene-local start time:

```text
Action: sara | walks toward Ali | 4 | 0
Dialogue: ali | Wait for me! | 2 | 1
```

The compiler preserves explicit overlap, builds sorted per-character tracks and marks `hasOverlaps: true`. For cross-character overlap, the executor creates one native OpenBone state-machine layer per character, inserts timed hold states where needed, and renders the layers together on the same clock. Overlap within one character is rejected because this milestone does not yet compose simultaneous body-part actions. The long-form segment renderer also remains sequential-only.


## Long-form segmented rendering

**Temporarily disabled.** The previous renderer depended on custom cross-segment root-motion key rewriting, which has been removed to preserve the OpenBone-only boundary. The `segment` command may still produce a planning manifest, but `render-segments` must not be used until a native OpenBone continuity workflow is verified.

## Bandit02 sprite-sequence acceptance rig

The Bandit02 sample is a native OpenBone sprite-sequence rig (one root bone and one sprite slot), not a cut-up skeletal character. The scenario matcher recognizes its real named clips, including the project's `Idle`, `Walk`, `Attack`, `Jump`, `Fall`, `Hurt` and `Die` animations. English and Persian action phrases are covered by automated matcher tests.

First inspect and prepare the character project:

```bash
node src/cli.js inspect path/to/Bandit02.obone
node src/cli.js prepare examples/bandit02-story.txt --project path/to/Bandit02.obone
```

Long-form Bandit02 rendering is currently disabled. Use `inspect` and `prepare` to verify the asset; a short single-pass `build` can only be used when the scenario duration is within OpenBone's 20-second limit and every beat maps to a native clip.

The project contains no dialogue/talking clip, so dialogue beats are intentionally reported as unmatched rather than replaced with idle. Since the rig has only one root bone and a flattened sprite sequence, it can play its seven authored actions but cannot provide independent arm/leg IK, custom limb gestures, or generated phoneme lip-sync. Targeted approach/retreat choreography also needs an explicit clip mapping or a future sprite-sequence-aware movement pass. Use a separate skeletal rig when a story requires those capabilities.

## Native character structure creator

Create a complete, editable starter character directly with OpenBone's native vector shapes and rig tools:

```bash
node src/cli.js character create --name "Story Hero" --out characters/story-hero.obone
```

The native template builds an editable sample rig, two-leg IK, dialogue mouth attachments, outfit skins and PNG previews using OpenBone's native structure tools. It deliberately does **not** create Blink/Idle/Walk/Run/Talk/Wave/Jump/Point clips or author animation keys. A second workflow imports user-prepared layered character projects and calls OpenBone's native `auto_rig` tool, preserving the original source file. See [the character creator guide](docs/character-creator.md) for usage and current limitations. This remains a modular flat-vector starter, not a high-detail illustrated character. A saved OpenBone/MediaPipe `.pose.json` track can be applied to a copied rig with `node src/cli.js character motion --project hero.obone --track walk.pose.json --animation Walk`; this uses OpenBone's native `animate_from_pose_track`, validates the result and renders a GIF preview. The initial video tracking pass still requires the connected OpenBone editor; reusing a saved track does not.

## Character construction and outfit consistency

The character builder first interprets a free-form description with the optional local Ollama model, validates the resulting design specification, and then builds editable bones, slots, vector attachments, IK constraints, skins and expression sets through OpenBone's native MCP tools. Motion is supplied separately through native OpenBone clips or pose-track capture; Scenario Brain does not author the animation keys.

Outfit skins are appearance alternatives, not alternate skeletons. Their attachments must preserve the base rig's local geometry: body silhouette, limb lengths, limb-axis rotations, and shoe offsets are reused from the selected character proportions. This prevents a tall, heavy, or traditionally dressed character from snapping to a generic 43-pixel template when the user switches outfits.

For user-supplied layered image characters, the separate native AutoRig path is used only when OpenBone reports actual image/mesh parts. Vector-only projects are not silently passed to AutoRig; they remain on the native vector-rig path. Every generated or imported result still requires a real OpenBone render and pose review before it is treated as production-ready.

## Browser studio developer console

Launch the local browser interface with `npm run studio` (or `start-studio.sh` / `start-studio.bat`). The server binds to `127.0.0.1` by default.

The **کنسول توسعه** view shows the Node.js, Ollama and FFmpeg checks, recent server request events, browser JavaScript errors and failed promise events. The server keeps a bounded in-memory ring buffer of the latest 300 events; the browser keeps up to 100 client-side events. Logs can be copied for troubleshooting. Clearing the view clears only browser-side entries; it does not erase the server log buffer.

OpenBone is reported as available on demand, not as permanently connected: the MCP process is launched by project CLI operations. This distinction avoids presenting an unverified connection as healthy. The diagnostics endpoint is read-only and does not run an animation or modify project files.


## Browser studio: native OpenBone project overview

In **پروژه و ریگ**, choose an imported `.obone` file and run **بررسی پروژه**. The overview is populated by the existing CLI inspection workflow, which starts the OpenBone MCP server and invokes its native `open_project`, `get_summary`, `get_document` (skeleton and animations), and `validate` tools. The UI shows counts only when the returned native data exposes recognizable collections or count fields; the complete raw sections remain visible so an unfamiliar MCP response is not silently misrepresented. The tool count is the number advertised by the connected MCP server for that inspection, not a hard-coded catalog claim.


### Imported character mapping assistant

The browser studio can inspect an imported OpenBone project, display conservative name-based attachment-to-bone suggestions, and run native mesh tracing/weighting after the user enters and confirms exact mappings. Suggestions never modify a project. The mesh pipeline checks every slot, attachment, skin and bone against the actual OpenBone document before running `trace_mesh`, `auto_weights`, `smooth_weights` and `prune_weights` on a separate copy; the copy is validated and exported with a PNG preview.


### Browser studio: long-story segmented rendering

The segmented-rendering checkbox is disabled in the Browser Studio while the native-only migration is in progress. The previous renderer depended on custom cross-segment root-motion key rewriting. Use a single native OpenBone scene render (up to 20 seconds) until a verified native continuity workflow is available.

The browser storyboard now renders scene cards, per-beat timeline bars, character/dialogue labels, exact beat IDs with a copy action, and a collapsible raw JSON view. Timeline geometry is a visualization of the compiled plan; it does not pretend to edit or animate the OpenBone project.



### Native animation retargeting

If a character project has no suitable motion clips, use **انتقال انیمیشن‌های بومی از پروژهٔ دیگر** in the project inspector. Select the target character project and a source `.obone` project (for example, an OpenBone example such as Walker or Knight), optionally name the clips to transfer, and optionally provide an explicit bone-name mapping. The workflow calls OpenBone's native `retarget_animations` tool, validates the result, saves a separate `-retargeted.obone` copy, and renders a GIF preview. The target and donor files are preserved. No replacement keyframes or secondary animation engine are generated.

CLI equivalent:

```bash
node src/cli.js character retarget --project target.obone --source donor.obone --animations idle,walk,jump --out target-retargeted.obone
```

Omit `--animations` to transfer all source clips. Use `--map bones.json` only when the native name/body-part matching needs a user-confirmed override. The default conflict policy is `rename`, so existing target clips are not silently replaced.

### Automatic native motion for generated story characters

When **ساخت خودکار کاراکترهای سناریو** is enabled, the Browser Studio can also accept a donor `.obone` project. Scenario Brain creates each missing character rig, then calls OpenBone's native `retarget_animations` tool to transfer the selected donor clips into a separate validated project copy. Choose the character view to match the donor. Omit the clip list to transfer all donor animations. This keeps generated characters from starting with an empty motion inventory while still avoiding custom keyframe synthesis.

CLI example:

```bash
node src/cli.js build story.txt --project stage.obone --auto-characters --motion-donor examples/walker.obone --motion-animations idle,walk,jump --character-view-mode profile
```

## Native motion-first workflow

Before changing the orchestration layer, follow [the native OpenBone motion workflow](docs/NATIVE_MOTION_WORKFLOW.md). Do not add custom rigging or animation logic. It documents the verified MCP tools, the reference-video/pose-track path, and the visual acceptance gate—including the fact that front-view artwork cannot be converted into true profile artwork by a native animation tool.


### Native scene behavior transfer (opt-in)

When a target rig is compatible with a donor's scene bones, clips and listener slots, retargeting can optionally recreate the donor's existing scripts and state machine using OpenBone-native tools. Use `--motion-behavior-machine character` with `character retarget` or the automatic character donor flow. The compatibility gate stops before mutation when required bones, slots or clips are missing. This does not copy the donor's background artwork or skin attachments, and the script source is not proof of correct runtime behavior; inspect and render the result in OpenBone. See [native scene behavior transfer](docs/NATIVE_SCENE_BEHAVIOR_TRANSFER.md).
