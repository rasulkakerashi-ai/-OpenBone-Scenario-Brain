import test from "node:test";
import assert from "node:assert/strict";
import { suggestCharacterMappings } from "../src/character-mapping.js";

test("suggests only existing bones with meaningful name overlap and flags confirmation", () => {
  const result = suggestCharacterMappings({
    bones: [
      { name: "root" }, { name: "left_upper_arm" }, { name: "right_upper_arm" },
      { name: "left_forearm" }, { name: "head" }
    ],
    attachments: [
      { skin: "default", slot: "left_arm", name: "left_upper_arm_art", type: "mesh" },
      { skin: "default", slot: "background", name: "cloud_layer", type: "region" }
    ]
  });
  assert.equal(result.status, "advisory-only");
  assert.equal(result.counts.attachments, 2);
  assert.equal(result.counts.suggestions, 1);
  assert.equal(result.suggestions[0].candidates[0].bone, "left_upper_arm");
  assert.equal(result.suggestions[0].requiresConfirmation, true);
  assert.equal(result.suggestions[1].confidence, "none");
  assert.deepEqual(result.suggestions[1].candidates, []);
});

test("does not confuse opposite left/right bones", () => {
  const result = suggestCharacterMappings({
    bones: [{ name: "right_arm" }],
    attachments: [{ slot: "arm", name: "left_arm" }]
  });
  assert.deepEqual(result.suggestions[0].candidates, []);
});

test("handles incomplete native structure without inventing entries", () => {
  const result = suggestCharacterMappings({});
  assert.deepEqual(result.counts, { attachments: 0, suggestions: 0, unmapped: 0 });
  assert.deepEqual(result.suggestions, []);
});
