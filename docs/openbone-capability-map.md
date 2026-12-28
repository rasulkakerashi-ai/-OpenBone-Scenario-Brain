# OpenBone capability map and development policy

## Why this document exists

OpenBone is the animation engine and editor. Scenario Brain must orchestrate it, not recreate its editor features. Before writing code for rigging, image preparation, animation, interaction, audio, validation, rendering or export, inspect the live tool catalog in [openbone-tool-catalog.md](./openbone-tool-catalog.md).

## Version and tool-count accuracy

The project currently pins `@openbone/mcp` to **0.6.2**. The number of tools is version-dependent because the MCP server automatically exposes core editing operations. The remembered figure of roughly 146 is a useful expectation, **not a verified count**. The exact count and every input schema must come from the connected server's MCP `tools/list` response. Never hard-code 146 or claim a full inventory until the live discovery has completed.

Regenerate the inventory after changing the pinned OpenBone package version, and whenever a new upstream version is adopted:

```bash
npm install
npm run openbone:catalog
```

This creates:
- `docs/openbone-tool-catalog.md`: readable tool names, descriptions and full input schemas.
- `docs/openbone-tool-catalog.json`: machine-readable raw discovery result.

## Capability groups to check before implementing

The upstream MCP documentation describes these capability families. The exact available tools and schemas for this repository's pinned version are in the live catalog, not inferred from this overview.

| Area | Native OpenBone capability | Scenario Brain should do |
|---|---|---|
| Project/document | Create/open/save projects; inspect summary/document; validate; undo/redo; read authoring guide | Select the right project, inspect it first, validate after edits, and use undo/rollback safely |
| Import and art preparation | Import images/audio; process/trace image assets; import skeleton data | Reuse native import/preparation before adding external image-processing code |
| Rigging | Bones, slots, skins, attachments, meshes, weights, constraints, auto-rigging and pose helpers | Use existing rig tools and helpers; only add orchestration for multi-character story needs |
| Animation | Animations, property keys, key editing, events, sequences, particles and related animation operations | Prefer existing clips and native keyframe tools; generate procedural keys only when no suitable native clip exists |
| State machines and interaction | State machines, layers, inputs, states, transitions, listeners, bindings and scripts | Build scenario timing and character tracks on native state-machine features |
| Audio and dialogue | Audio assets, buses, mix, audio keys, event/state sounds and lip-sync helpers where available | Use native audio/lip-sync tools when available; do not build a parallel audio system |
| Checking and inspection | Frame/GIF rendering, simulation, pose inspection and performance statistics | Inspect, simulate and render after meaningful edits; use outputs as acceptance evidence |
| Export | Native image, animation, project and video export formats | Use OpenBone export first; use FFmpeg only for a documented gap such as joining separately rendered segments |

## Required workflow before adding a feature

1. Search the live catalog by capability and likely tool name.
2. Read the tool description and complete JSON input schema.
3. Check whether an existing tool already performs the operation directly.
4. If it does, call it through the MCP client and add only the scenario-specific orchestration.
5. If several native tools compose the feature, compose them rather than creating a duplicate implementation.
6. If no native tool exists, document the gap, evidence, and smallest adapter needed before implementing it.
7. Validate the project, inspect the resulting pose/state, and render a short preview after visual changes.

## Safety and file handling

OpenBone MCP tools can read and write files accessible to the current OS user. Treat project paths and export destinations as explicit inputs. Prefer temporary copies for experiments; do not run destructive or irreversible tools against the user's source project without an explicit decision. Use `--no-bridge` in automated tests when the editor bridge is not needed.

## Official upstream references

- [OpenBone MCP package documentation](https://openbone.io/packages/mcp/)
- [OpenBone MCP reference](https://openbone.io/reference/mcp/)
- [OpenBone MCP agent guide](https://openbone.io/guides/mcp-agent/)
