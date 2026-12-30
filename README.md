# OpenBone Scenario Brain

> **Development rule — work in verified batches:** Group related work into larger cycles, parallelize independent tasks safely, run chained tests, fix issues before reporting, and never claim an unrun test succeeded. Scenario Brain is the planner/orchestrator; native OpenBone tools remain the animation engine. **Until animation quality is accepted, keep animation/render/export on OpenBone's native path; consider FFmpeg only after that quality milestone.**

**Always follow the [Development Playbook](docs/DEVELOPMENT_PLAYBOOK.md)** before starting a development batch. It defines the batch workflow, safe parallelism, OpenBone-first boundaries, FFmpeg timing, evidence-based acceptance, and reporting rules.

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

## Current milestone: 1.0 — real segmented rendering and video joining

Implemented:
- Persian/English scenario compiler with character roles, actions and dialogue.
- Optional local Ollama interpretation for free-form story text, followed by deterministic schema validation.
- One-click Browser Studio sample-character creation with native OpenBone rig, PNG previews and an animated Walk GIF; no imported character or Ollama required.
- Continuous scene timeline and duration control.
- Read-only OpenBone MCP inspection and document validation.
- Action/dialogue matching against real animation clips, with explicit JSON overrides.
- Native OpenBone clip matching and explicit rejection of unmatched beats; no automatic custom bone-keyframe synthesis in the sequence executor.
- State-machine construction through OpenBone MCP, clip speed adjustment, simulation, validation and GIF preview.
- Measured pose-boundary diagnostics and verified pose-handoff clips.
- Occurrence-specific animation clips and measured root-motion rebasing without modifying reusable source clips.
- Optional MP4/WebM export through OpenBone only after explicit animation-quality acceptance (`OPENBONE_QUALITY_ACCEPTED=true`).
- Rollback of newly added state-machine edits if simulation, validation or preview fails.
- Automated tests and Linux/Windows CI.
- Real OpenBone MCP integration tests that create temporary rigs, verify motion and continuity, and render native GIF previews by default; MP4 export and FFmpeg joining are opt-in only after quality acceptance.
- Multi-character imports using one existing `.obone` rig per declared character.
- Long-form rendering architecture that splits stories at beat boundaries and carries measured per-character root positions forward; final MP4 joining remains gated until quality acceptance.

**Current limits:** multi-character builds require a separate existing `.obone` project for every declared character and a stage `.obone` project to receive them. Simultaneous beats across different characters run on independent OpenBone state-machine layers with a shared timeline. On one character, one action may overlap one dialogue beat: the action stays on the base layer and dialogue uses OpenBone's native additive layer. Other same-character overlap combinations (action/action or dialogue/dialogue) are still rejected pending explicit body-part choreography. Pose-continuity diagnostics skip overlapping pairs because they are concurrent layers, not sequential handoffs. Characters use dialogue-aware initial blocking: the most frequent nearby speaker/responder exchange is placed as an adjacent focus pair, while explicit cast order remains stable. Imported rigs are placed using those calculated stage positions, and generated speaking/look clips receive a small directional head-and-torso gaze offset toward the focus partner. This is a first-pass rig-local rotation heuristic, not full eye tracking or calibrated facing; per-scene movement, physical interaction choreography and camera-aware staging remain future work. The segmented renderer still accepts sequential stories only and rejects overlapping plans; each OpenBone render is limited to 20 seconds before segmentation. Cross-segment continuity carries measured hip/pelvis/root translation, not full-body pose, and keeps a fixed stage artboard/camera. Camera pans/zooms/shots, scene transitions and audio mixing are not yet implemented. Root-motion rebasing recognizes hip/pelvis/root bone names and stops if matched source clips contain audio keys that cannot yet be copied losslessly. Procedural motion remains a conservative bone-name-driven first pass, not motion capture or professional acting; dialogue gestures are not phoneme-accurate lip sync. Simple nod and listening reactions are generated as restrained head/torso keyframes when the rig exposes those bones. Unmatched dialogue is not silently replaced with idle.

### Long-form rendering

Stories can be rendered as real OpenBone segments and joined into one MP4 without cutting an action or dialogue beat in half:

```bash
node src/cli.js render-segments story.txt \
  --project path/to/clean-stage.obone \
  --character sara=path/to/sara.obone \
  --character ali=path/to/ali.obone \
  --max-seconds 18 --max-beats 10 \
  --out-dir rendered-story --ollama
```

The command creates a separate stage-project copy for each segment, renders a GIF preview and MP4 for every segment, carries measured root positions forward per character, then joins the MP4 files with FFmpeg. It writes `render-manifest.json` with source time ranges, actual render durations, file sizes and cross-segment root-continuity checks. The fixed stage artboard is copied unchanged, and multi-character spacing uses the full story cast order so a character does not jump horizontally just because another character is absent from one segment.

The existing `segment` command still writes a planning-only `.segments.json` manifest without touching OpenBone. If a beat exceeds the segment limit, rendering stops rather than silently cutting dialogue or motion. Use a clean stage project as the `--project` input; the renderer copies it for each segment. Multi-character stories need one `--character id=rig.obone` argument per declared character. FFmpeg-based MP4 joining is disabled until animation quality is explicitly accepted. Segment renders currently carry root translation and fixed camera framing; full-body pose handoffs across segment boundaries, camera moves, scene transitions and audio mixing remain future work.

## FFmpeg quality gate

The project defaults to native OpenBone GIF previews and does not probe or invoke FFmpeg before the animation-quality milestone is accepted. MP4/WebM export and long-form MP4 joining are guarded in the orchestration layer. After the user has reviewed a real OpenBone output and explicitly accepted its quality, set the environment variable OPENBONE_QUALITY_ACCEPTED=true; GitHub Actions reads the repository Actions variable with the same name to enable optional FFmpeg integration coverage. Merely having FFmpeg installed does not enable it.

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

The browser studio also accepts per-beat dialogue recordings and explicit mouth-slot/attachment maps, then routes them through OpenBone's native audio and lip-sync tools. Dialogue recordings can be attached per dialogue beat with repeated `--dialogue-audio beat_id=voice.wav` options. For example, `build` accepts `--mouth-slot sara=Mouth` and repeated `--mouth-shape sara=rest=mouth_rest` (shapes: rest, closed, small, open, wide, round). WAV files with all six mouth attachments use OpenBone's native `lip_sync`; other supported audio files play through the native `add_audio_key` track. If lip-sync fails, audio playback falls back to `add_audio_key`. Beat IDs can be read from the compiled plan JSON. The segmented renderer accepts the same flags and resolves voice paths relative to the original stage project.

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

Use `render-segments` for stories longer than OpenBone's 20-second per-render limit. The planner keeps simultaneous beats from different characters together in the same segment and the renderer builds independent OpenBone character layers, so dialogue/listener reactions are not flattened into a sequential timeline. An overlap cluster may exceed `--max-beats` to remain atomic, but it may not exceed `--max-seconds`. Simultaneous actions on the same character are still rejected because the current rig-layer strategy cannot safely blend them.

```bash
node src/cli.js render-segments examples/one-minute-story.txt --project stage.obone --character ci_actor=actor.obone --character ci_friend=friend.obone --max-seconds 10 --max-beats 20 --export-path one-minute-story.mp4
```

Dialogue reactions are enabled by default; add `--no-dialogue-reactions` only when a sequential-only timeline is required. Dialogue recordings and mouth-slot mappings can be supplied with the same `--dialogue-audio`, `--mouth-slot` and `--mouth-shape` flags documented above.

## Bandit02 sprite-sequence acceptance rig

The Bandit02 sample is a native OpenBone sprite-sequence rig (one root bone and one sprite slot), not a cut-up skeletal character. The scenario matcher recognizes its real named clips, including the project's `Idle`, `Walk`, `Attack`, `Jump`, `Fall`, `Hurt` and `Die` animations. English and Persian action phrases are covered by automated matcher tests.

First inspect and prepare the character project:

```bash
node src/cli.js inspect path/to/Bandit02.obone
node src/cli.js prepare examples/bandit02-story.txt --project path/to/Bandit02.obone
```

To render it, provide a separate clean stage project and import Bandit02 as the character rig:

```bash
node src/cli.js render-segments examples/bandit02-story.txt \
  --project path/to/clean-stage.obone \
  --character bandit=path/to/Bandit02.obone \
  --max-seconds 10 --max-beats 12 \
  --export-path bandit02-story.mp4
```

The Bandit02 matcher tests use the exact animation names and IDs read from the supplied `.obone` file. **Important verification boundary:** the automated OpenBone MCP render workflow currently creates its own temporary test rigs; it does not yet import or render this Bandit02 asset. Run the `inspect` command above against the actual file first, then attempt the render command locally with the real MCP server before treating Bandit02 playback as accepted.

The project contains no dialogue/talking clip, so dialogue beats are intentionally reported as unmatched rather than replaced with idle. Since the rig has only one root bone and a flattened sprite sequence, it can play its seven authored actions but cannot provide independent arm/leg IK, custom limb gestures, or generated phoneme lip-sync. Targeted approach/retreat choreography also needs an explicit clip mapping or a future sprite-sequence-aware movement pass. Use a separate skeletal rig when a story requires those capabilities.

## Procedural character creator

Create a complete, editable starter character directly with OpenBone's native vector shapes and rig tools:

```bash
node src/cli.js character create --name "Story Hero" --out characters/story-hero.obone
```

The native template now builds an 18-bone humanoid rig, two-leg IK, six dialogue mouth attachments, seven editable acting clips, Adventure/Formal outfit skins, three outfit PNG previews and a Walk GIF. A second workflow imports user-prepared layered character projects and calls OpenBone's native `auto_rig` tool, preserving the original source file. See [the character creator guide](docs/character-creator.md) for usage and current limitations. This remains a modular flat-vector starter, not a high-detail illustrated character. A saved OpenBone/MediaPipe `.pose.json` track can also be retargeted onto a copied rig with `node src/cli.js character motion --project hero.obone --track walk.pose.json --animation Walk`; this uses OpenBone's native `animate_from_pose_track`, validates the result and renders a GIF preview. The initial video tracking pass still requires the connected OpenBone editor; reusing a saved track does not.

## Character construction and outfit consistency

The character builder first interprets a free-form description with the optional local Ollama model, validates the resulting design specification, and then builds editable bones, slots, vector attachments, IK constraints, skins, expression sets, and animation clips through OpenBone's native MCP tools.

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

The scenario build panel enables segmented rendering by default. It calls the existing `render-segments` CLI path, which renders each chunk through OpenBone on a copied stage project, measures and carries character root positions between segments, verifies the generated GIF/MP4 files, and joins the MP4 chunks with FFmpeg. Each segment is capped at 20 seconds and 12 beats; overlapping multi-character acting clusters remain atomic. Enable automatic character rigs for multi-character stories, or supply explicit per-character rigs through the CLI. This is a real render path, not a slideshow or a browser-side animation substitute.


The browser storyboard now renders scene cards, per-beat timeline bars, character/dialogue labels, exact beat IDs with a copy action, and a collapsible raw JSON view. Timeline geometry is a visualization of the compiled plan; it does not pretend to edit or animate the OpenBone project.


## Native motion-first workflow

Before adding custom rigging or animation logic, follow [the native OpenBone motion workflow](docs/NATIVE_MOTION_WORKFLOW.md). It documents the verified MCP tools, the reference-video/pose-track path, and the visual acceptance gate—including the fact that front-view artwork cannot be converted into true profile artwork by a native animation tool.
