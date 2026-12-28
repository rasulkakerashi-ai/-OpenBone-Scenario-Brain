import test from "node:test";
import assert from "node:assert/strict";
import { toolText } from "../src/openbone-client.js";

test("extracts text from a successful MCP tool result", () => {
  assert.equal(toolText({ content: [{ type: "text", text: "ready" }] }), "ready");
});

test("surfaces MCP tool errors", () => {
  assert.throws(() => toolText({
    isError: true,
    content: [{ type: "text", text: "project file not found" }]
  }), /project file not found/);
});

test("handles a result without text content", () => {
  assert.equal(toolText({ content: [{ type: "image", data: "x" }] }), "");
});
