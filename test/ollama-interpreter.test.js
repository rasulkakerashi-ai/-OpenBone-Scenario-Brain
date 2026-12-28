import test from "node:test";
import assert from "node:assert/strict";
import { interpretScenarioWithOllama } from "../src/ollama-interpreter.js";

const interpreted = {
  title: "Lost Key",
  characters: [{ id: "sara", name: "سارا", role: "curious child" }],
  scenes: [{
    title: "Outside the house",
    beats: [
      { kind: "action", characterId: "sara", content: "looks under the steps", duration: 2 },
      { kind: "dialogue", characterId: "sara", content: "I think it is here." }
    ]
  }]
};

test("uses local Ollama JSON mode and validates character dialogue attribution", async () => {
  let request;
  const result = await interpretScenarioWithOllama("A short story in Persian.", {
    fetchImpl: async (url, options) => {
      request = { url, body: JSON.parse(options.body) };
      return { ok: true, json: async () => ({ response: JSON.stringify(interpreted) }) };
    }
  });
  assert.equal(request.url, "http://127.0.0.1:11434/api/generate");
  assert.equal(request.body.model, "qwen2.5:3b");
  assert.equal(request.body.format, "json");
  assert.equal(result.characters[0].name, "سارا");
  assert.equal(result.scenes[0].beats[1].characterId, "sara");
});

test("rejects model output that attributes dialogue to an undeclared character", async () => {
  const invalid = structuredClone(interpreted);
  invalid.scenes[0].beats[1].characterId = "narrator";
  await assert.rejects(() => interpretScenarioWithOllama("story", {
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ response: JSON.stringify(invalid) })
    })
  }), /undeclared character/);
});

test("reports an unavailable local Ollama service clearly", async () => {
  await assert.rejects(() => interpretScenarioWithOllama("story", {
    fetchImpl: async () => { throw new Error("connection refused"); }
  }), /Could not reach local Ollama/);
});
