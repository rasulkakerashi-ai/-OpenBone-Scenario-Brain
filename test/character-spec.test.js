import test from "node:test";
import assert from "node:assert/strict";
import { interpretCharacterDescription, validateCharacterSpec, characterSpecToOptions } from "../src/character-spec.js";

const sample = {
  name: "Old Sage", description: "A tall elderly man with a long white beard and cane.",
  body: { build: "stocky", height: "tall", headSize: "large" },
  appearance: { hairStyle: "long", beard: "long", outfit: "traditional", skin: "#d99b72", hairColor: "#eeeeee", shirt: "#72543a", trousers: "#493c32", shoes: "#302820", accent: "#c5a15b", iris: "#526b72", accessory: "cane", role: "wise elder" }
};

test("validates a detailed character design and maps it to the native creator", () => {
  const clean = validateCharacterSpec(sample);
  const options = characterSpecToOptions(clean);
  assert.equal(clean.body.build, "stocky");
  assert.equal(clean.appearance.beard, "long");
  assert.equal(options.name, "Old Sage");
  assert.equal(options.hair, "#eeeeee");
  assert.equal(options.spec.appearance.accessory, "cane");
});

test("rejects unsafe or unsupported shape values and invalid colors", () => {
  assert.throws(() => validateCharacterSpec({ ...sample, body: { build: "giant" } }), /Unsupported character build/);
  assert.throws(() => validateCharacterSpec({ ...sample, appearance: { ...sample.appearance, skin: "red" } }), /six-digit hex/);
  assert.throws(() => validateCharacterSpec({ ...sample, name: " " }), /needs a name/);
});

test("interprets a free-form description through local Ollama and validates its JSON", async () => {
  let request;
  const fetchImpl = async (url, init) => {
    request = { url, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ response: JSON.stringify(sample) }) };
  };
  const result = await interpretCharacterDescription("Make an elderly tall man with a long white beard and cane.", { fetchImpl });
  assert.equal(request.url, "http://127.0.0.1:11434/api/generate");
  assert.equal(request.body.model, "qwen2.5:3b");
  assert.equal(result.name, "Old Sage");
  assert.equal(result.appearance.accessory, "cane");
});

test("reports invalid model output instead of creating a malformed character", async () => {
  await assert.rejects(() => interpretCharacterDescription("A hero", { fetchImpl: async () => ({ ok: true, json: async () => ({ response: "not json" }) }) }), /valid character-design JSON/);
});
