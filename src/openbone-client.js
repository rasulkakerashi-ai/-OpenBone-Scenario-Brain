import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { profileOpenBoneCharacter } from "./character-capabilities.js";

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

export function openBoneLaunchConfig(platform = process.platform, environment = process.env, fileExists = existsSync) {
  const localEntry = resolve(dirname(fileURLToPath(import.meta.url)), "..", "node_modules", "@openbone", "mcp", "dist", "bin.js");
  if (fileExists(localEntry)) {
    return { command: "node", args: [localEntry, "--no-bridge"] };
  }
  if (platform === "win32") {
    return {
      command: environment.ComSpec || "cmd.exe",
      args: ["/d", "/s", "/c", "npx.cmd --yes @openbone/mcp@0.6.2 --no-bridge"]
    };
  }
  return { command: "npx", args: ["--yes", "@openbone/mcp@0.6.2", "--no-bridge"] };
}

export async function connectOpenBone(options = {}) {
  const defaults = openBoneLaunchConfig();
  const transport = new StdioClientTransport({
    command: options.command ?? defaults.command,
    args: options.args ?? defaults.args,
    stderr: "inherit"
  });
  const client = new Client(
    { name: "openbone-scenario-brain", version: "0.4.0" },
    { capabilities: {} }
  );
  await client.connect(transport);
  const originalCallTool=client.callTool.bind(client);
  client.callTool=async(params,...rest)=>{
    const started=Date.now();
    try {
      const result=await originalCallTool(params,...rest);
      process.stderr.write("SCENARIO_BRAIN_MCP_TRACE "+JSON.stringify({tool:params?.name||"unknown",durationMs:Date.now()-started,ok:!result?.isError})+"\n");
      return result;
    } catch(error) {
      process.stderr.write("SCENARIO_BRAIN_MCP_TRACE "+JSON.stringify({tool:params?.name||"unknown",durationMs:Date.now()-started,ok:false,error:String(error?.message||error).slice(0,240)})+"\n");
      throw error;
    }
  };
  return client;
}

export function summarizeOpenBoneStructure(document = {}) {
  const skeleton = document?.skeleton ?? document ?? {};
  const bones = Array.isArray(skeleton.bones) ? skeleton.bones : [];
  const slots = Array.isArray(skeleton.slots) ? skeleton.slots : [];
  const skins = Array.isArray(document?.skins) ? document.skins : [];
  const names = values => values.map(item => ({
    id: item?.id ?? null,
    name: item?.name ?? null,
    parent: item?.parent ?? null,
    bone: item?.bone ?? null
  }));
  const attachmentNames = [];
  for (const skin of skins) {
    const slotAttachments = skin?.attachments;
    if (!slotAttachments || typeof slotAttachments !== "object" || Array.isArray(slotAttachments)) continue;
    for (const [slotName, attachments] of Object.entries(slotAttachments)) {
      if (!attachments || typeof attachments !== "object" || Array.isArray(attachments)) continue;
      for (const [attachmentName, attachment] of Object.entries(attachments)) {
        attachmentNames.push({
          skin: skin?.name ?? null,
          slot: slotName,
          name: attachmentName,
          type: attachment?.type ?? null
        });
      }
    }
  }
  return {
    counts: { bones: bones.length, slots: slots.length, skins: skins.length, attachments: attachmentNames.length },
    bones: names(bones),
    slots: names(slots),
    skins: skins.map(skin => skin?.name).filter(name => typeof name === "string"),
    attachments: attachmentNames
  };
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

    const [summary, skeleton, animations, document, validation] = await Promise.all([
      client.callTool({ name: "get_summary", arguments: {} }),
      client.callTool({ name: "get_document", arguments: { section: "skeleton" } }),
      client.callTool({ name: "get_document", arguments: { section: "animations" } }),
      client.callTool({ name: "get_document", arguments: { section: "all" } }),
      client.callTool({ name: "validate", arguments: { hints: false } })
    ]);

    return {
      projectPath: absolutePath,
      openBoneToolsDiscovered: discovered.tools.length,
      summary: parseJsonOrText(toolText(summary)),
      skeleton: parseJsonOrText(toolText(skeleton)),
      animations: parseJsonOrText(toolText(animations)),
      document: parseJsonOrText(toolText(document)),
      structure: summarizeOpenBoneStructure(parseJsonOrText(toolText(document))),
      validation: parseJsonOrText(toolText(validation)),
      capabilityProfile: profileOpenBoneCharacter(
        parseJsonOrText(toolText(document)),
        parseJsonOrText(toolText(animations)),
        parseJsonOrText(toolText(validation))
      )
    };
  } finally {
    await client.close().catch(() => {});
  }
}
