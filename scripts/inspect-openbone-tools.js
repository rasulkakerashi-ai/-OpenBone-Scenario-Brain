import { writeFile } from "node:fs/promises";
import { connectOpenBone } from "../src/openbone-client.js";

export function renderCatalog(tools, version = "@openbone/mcp (installed)") {
  const sorted = [...tools].sort((a, b) => a.name.localeCompare(b.name));
  const lines = [
    "# Live OpenBone MCP Tool Catalog",
    "",
    "> Generated from the connected MCP server tools/list response. Regenerate with npm run openbone:catalog.",
    "",
    "- Package: " + version,
    "- Discovered tools: **" + sorted.length + "**",
    "- Source of truth: live server schemas and descriptions, not guessed tool names.",
    "",
    "## Complete tool index",
    "",
    "| Tool | What it does | Input schema |",
    "|---|---|---|---"
  ];
  for (const tool of sorted) {
    const description = String(tool.description ?? "No description supplied by this server.").replace(/\s+/g, " ").replace(/\|/g, "\\|");
    const schema = JSON.stringify(tool.inputSchema ?? {}).replace(/\\|/g, "\\\\|");
    lines.push("| `" + tool.name + "` | " + description + " | `" + schema + "` |");
  }
  lines.push("", "## Operating rule", "", "Before implementing a capability, search this catalog for an existing OpenBone tool and inspect its input schema. Prefer the native tool. Add Scenario Brain code only for orchestration, missing behavior, validation, or a documented limitation. Never infer that a tool exists from a category name; confirm it in the live catalog.", "");
  return lines.join("\n");
}

const client = await connectOpenBone();
try {
  const result = await client.listTools();
  const tools = result.tools ?? [];
  if (!tools.length) throw new Error("OpenBone returned an empty tools/list response.");
  const names = tools.map(tool => tool.name);
  if (new Set(names).size !== names.length) throw new Error("OpenBone returned duplicate tool names.");
  const missingSchemas = tools.filter(tool => !tool.inputSchema || typeof tool.inputSchema !== "object");
  if (missingSchemas.length) throw new Error("Tools missing input schemas: " + missingSchemas.map(tool => tool.name).join(", "));
  const version = "@openbone/mcp 0.6.2 (project-pinned)";
  const markdown = renderCatalog(tools, version);
  const json = JSON.stringify({ package: version, discoveredAt: new Date().toISOString(), count: tools.length, tools }, null, 2) + "\n";
  await writeFile("docs/openbone-tool-catalog.md", markdown);
  await writeFile("docs/openbone-tool-catalog.json", json);
  process.stdout.write("Discovered " + tools.length + " OpenBone MCP tools; wrote Markdown and JSON catalogs.\n");
} finally {
  await client.close().catch(() => {});
}
