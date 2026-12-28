import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { resolve } from "node:path";

export function toolText(result) {
  if (result?.isError) {
    const message = (result.content ?? []).filter(item => item.type === "text").map(item => item.text).join("\n");
    throw new Error(message || "OpenBone MCP tool call failed.");
  }
  return (result?.content ?? [])
    .filter(item => item.type === "text")
    .map(item => item.text)
    .join("\n");
}

function parseJsonOrText(value) {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export async function connectOpenBone(options = {}) {
  const transport = new StdioClientTransport({
    command: options.command ?? "npx",
    args: options.args ?? ["--yes", "@openbone/mcp", "--no-bridge"],
    stderr: "inherit"
  });
  const client = new Client(
    { name: "openbone-scenario-brain", version: "0.4.0" },
    { capabilities: {} }
  );
  await client.connect(transport);
  return client;
}

export async function inspectOpenBoneProject(projectPath, options = {}) {
  if (!projectPath) throw new Error("An OpenBone .obone project path is required.");
  const absolutePath = resolve(projectPath);
  const client = await connectOpenBone(options);

  try {
    const discovered = await client.listTools();
    const available = new Set(discovered.tools.map(tool => tool.name));
    for (const required of ["open_project", "get_summary", "get_document", "validate"]) {
      if (!available.has(required)) {
        throw new Error(`The connected OpenBone MCP server does not expose required tool "${required}".`);
      }
    }

    const opened = await client.callTool({
      name: "open_project",
      arguments: { path: absolutePath }
    });
    toolText(opened);

    const [summary, skeleton, animations, validation] = await Promise.all([
      client.callTool({ name: "get_summary", arguments: {} }),
      client.callTool({ name: "get_document", arguments: { section: "skeleton" } }),
      client.callTool({ name: "get_document", arguments: { section: "animations" } }),
      client.callTool({ name: "validate", arguments: { hints: false } })
    ]);

    return {
      projectPath: absolutePath,
      openBoneToolsDiscovered: discovered.tools.length,
      summary: parseJsonOrText(toolText(summary)),
      skeleton: parseJsonOrText(toolText(skeleton)),
      animations: parseJsonOrText(toolText(animations)),
      validation: parseJsonOrText(toolText(validation))
    };
  } finally {
    await client.close().catch(() => {});
  }
}
