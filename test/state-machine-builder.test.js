import test from "node:test";
import assert from "node:assert/strict";
import { buildSequenceWithClient } from "../src/state-machine-builder.js";
import { parseScenario } from "../src/scenario-parser.js";
import { compileScenario } from "../src/planner.js";

const plan = compileScenario(parseScenario([
  "Character: sara | Sara",
  "Scene: Garden",
  "Action: sara | walks to the gate | 2",
  "Dialogue: sara | Hello there | 2"
].join("\n")));

class FakeClient {
  constructor({ failOn } = {}) {
    this.calls = [];
    this.failOn = failOn;
  }
  async listTools() {
    return { tools: [
      "open_project", "get_document", "validate", "create_state_machine",
      "add_state", "simulate_state_machine", "render_gif", "undo"
    ].map(name => ({ name })) };
  }
  async callTool({ name, arguments: args }) {
    this.calls.push({ name, args });
    if (name === this.failOn) {
      return { isError: true, content: [{ type: "text", text: "simulated failure" }] };
    }
    if (name === "get_document" && args.section === "animations") {
      return { content: [{ type: "text", text: JSON.stringify([
        { id: "walk-id", name: "walk", duration: 1 },
        { id: "talk-id", name: "talk", duration: 1 }
      ]) }] };
    }
    if (name === "get_document" && args.section === "stateMachines") {
      return { content: [{ type: "text", text: "[]" }] };
    }
    if (name === "validate") {
      return { content: [{ type: "text", text: "No issues found." }] };
    }
    if (name === "create_state_machine") {
      return { content: [{ type: "text", text: JSON.stringify({ id: "sm1", layer: "sm1_layer1" }) }] };
    }
    if (name === "render_gif") {
      return { content: [{ type: "text", text: "Saved preview.gif" }] };
    }
    return { content: [{ type: "text", text: "{}" }] };
  }
  async close() {}
}

test("creates a sequential state machine in reverse dependency order", async () => {
  const client = new FakeClient();
  const result = await buildSequenceWithClient(client, "character.obone", plan, { previewPath: "preview.gif" });
  const states = client.calls.filter(call => call.name === "add_state").map(call => call.args);
  assert.equal(result.status, "preview-rendered");
  assert.deepEqual(states.map(state => state.name), ["beat_002", "beat_001"]);
  assert.equal(states[0].entry, false);
  assert.equal(states[0].onComplete, undefined);
  assert.equal(states[1].entry, true);
  assert.equal(states[1].onComplete, "beat_002");
  assert.equal(states[0].speed, 0.5);
});

test("rejects an unmapped dialogue before changing the project", async () => {
  const client = new FakeClient();
  client.callTool = async ({ name, arguments: args }) => {
    client.calls.push({ name, args });
    if (name === "get_document" && args.section === "animations") {
      return { content: [{ type: "text", text: JSON.stringify([{ id: "idle", name: "idle", duration: 2 }]) }] };
    }
    if (name === "get_document" && args.section === "stateMachines") return { content: [{ type: "text", text: "[]" }] };
    if (name === "validate") return { content: [{ type: "text", text: "No issues found." }] };
    return { content: [{ type: "text", text: "{}" }] };
  };
  await assert.rejects(() => buildSequenceWithClient(client, "character.obone", plan), /not ready for execution/i);
  assert.equal(client.calls.some(call => call.name === "create_state_machine"), false);
});

test("rolls back created edits when simulation fails", async () => {
  const client = new FakeClient({ failOn: "simulate_state_machine" });
  await assert.rejects(() => buildSequenceWithClient(client, "character.obone", plan), /rolled back/i);
  assert.equal(client.calls.filter(call => call.name === "undo").length, 3);
});
