# OpenBone MCP integration

## What the integration uses

The integration launches the official `@openbone/mcp` server as a child process using the Model Context Protocol SDK. It does not modify OpenBone files directly.

For the read-only inspection command, it:
1. Connects to the local MCP server over stdio.
2. Discovers the server's tools and verifies the required tool names exist.
3. Opens the requested `.obone` project.
4. Reads the project summary, skeleton and animations.
5. Runs OpenBone's document validator.
6. Closes the MCP client.

## Command

```bash
node src/cli.js inspect path/to/character.obone
```

The report is printed as JSON. Inspection does not intentionally edit or save the project.

## Safety and compatibility

- The project path is resolved to an absolute path before it is sent to OpenBone.
- The client checks tool availability at runtime instead of assuming every server version has identical capabilities.
- The current command is read-only after opening the project. Future write operations must be explicit and must not overwrite an existing project.
- OpenBone MCP tools can read and write files with the permissions of the current user. Only inspect trusted project files and keep the MCP server local.
- The OpenBone package is installed on demand by `npx`; first use requires internet access. A later offline-friendly installation path can be added once the runtime packaging is selected.

## Verified upstream tool contract

The upstream MCP server registers `open_project`, `get_summary`, `get_document` and `validate`. The latter returns document issues or a clean validation message. The executor relies only on these public tools for inspection.
