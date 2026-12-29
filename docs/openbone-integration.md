# OpenBone MCP integration

## What the integration uses

The integration launches the official `@openbone/mcp` server as a child process using the Model Context Protocol SDK. It does not modify OpenBone files directly.

For inspection and execution, it:
1. Connects to the local MCP server over stdio and discovers the available tools.
2. Opens the requested `.obone` project and checks its baseline validation.
3. Reads the existing skeleton, animations and state machines.
4. Prefers existing clips; when a supported action has no matching clip, creates editable keyframes with `create_animation` and `set_keys`.
5. Builds a sequential state machine using the matched or generated clips.
6. Validates and simulates the state machine, then renders a GIF preview.
7. Optionally exports MP4/WebM/AVI/MOV through OpenBone's `export_file` tool using the same state-machine steps.
8. Attempts to undo every edit made by the builder if validation, simulation or GIF rendering fails; optional video-export failure preserves the valid GIF and state machine.

## Commands

```bash
node src/cli.js inspect path/to/character.obone
node src/cli.js prepare story.txt --project path/to/character.obone --ollama
node src/cli.js build story.txt --project path/to/character.obone --ollama --export mp4
```

The `inspect` command is read-only. `prepare` also makes no edits. `build` intentionally edits the selected OpenBone project by adding helper animations and a new state machine; it does not overwrite the project file with a different document. Add `--export mp4` to request an MP4 alongside the GIF preview. MP4/WebM export requires FFmpeg on PATH; if export fails, the valid state machine and GIF preview are kept and the error is reported in the build result.

## Safety and compatibility

- The project path is resolved to an absolute path before it is sent to OpenBone.
- The client checks tool availability at runtime instead of assuming every server version has identical capabilities.
- The builder validates the project before making edits and again before rendering.
- It uses only OpenBone's public MCP editing operations; it does not write undocumented fields into the `.obone` file.
- OpenBone MCP tools can read and write files with the permissions of the current user. Only inspect trusted project files and keep the MCP server local.
- `@openbone/mcp` is pinned to 0.6.2 and installed by `npm install`; the launcher uses the local binary thereafter. If the local binary is missing, it falls back to the same pinned package through `npx` (which requires internet access).

## Verified upstream tool contract

The upstream MCP server registers `open_project`, `get_summary`, `get_document`, `validate`, `create_animation`, `set_keys`, `create_state_machine`, `add_state`, `simulate_state_machine`, `render_gif`, `export_file` (when requested) and `undo`. The builder discovers tools at runtime and calls only the operations required for the selected workflow.
