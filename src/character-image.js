import { access, mkdir, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { toolText } from "./openbone-client.js";

const ALLOWED_OPS = new Set(["keyColor", "differenceMatte", "trim", "crop", "resize", "flip", "featherEdges", "keepLargest"]);

function parseToolResult(response) {
  const text = toolText(response);
  try { return JSON.parse(text); } catch { return { message: text }; }
}

/** Run OpenBone's native image-preparation pipeline without changing its source. */
export async function prepareCharacterImage(client, options = {}) {
  if (!options.input || !options.output) throw new Error("Both an input image and a new output PNG path are required.");
  const input = resolve(String(options.input));
  const output = resolve(String(options.output));
  if (input === output) throw new Error("Prepared image output must differ from the source image.");
  if (!/\.png$/iu.test(output)) throw new Error("Prepared character image output must use the .png extension.");
  const ops = options.ops;
  if (!Array.isArray(ops) || !ops.length) throw new Error("At least one native image operation is required.");
  for (const operation of ops) {
    if (!operation || typeof operation !== "object" || !ALLOWED_OPS.has(operation.op)) {
      throw new Error("Unsupported OpenBone image operation: " + String(operation?.op));
    }
  }
  await access(input);
  try {
    await access(output);
    throw new Error("Prepared image output already exists; choose a new path to avoid overwriting files.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await mkdir(dirname(output), { recursive: true });
  let outputCreated = false;
  try {
    const response = await client.callTool({
      name: "process_image",
      arguments: {
        input,
        out: output,
        ops,
        ...(options.importAs ? { importAs: String(options.importAs) } : {}),
        ...(options.replace ? { replace: String(options.replace) } : {})
      }
    });
    outputCreated = true;
    const result = parseToolResult(response);
    if (response?.isError) throw new Error(result.message || "OpenBone image preparation failed.");
    return { input, output: result.path ?? output, operations: ops, ...result };
  } catch (error) {
    if (outputCreated) await unlink(output).catch(() => {});
    throw error;
  }
}
