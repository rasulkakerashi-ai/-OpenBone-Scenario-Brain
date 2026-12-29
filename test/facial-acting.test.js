import test from "node:test";
import assert from "node:assert/strict";
import { planNativeFacialActingPass } from "../src/facial-acting.js";

const mouth = { mouth: { id: "slot-mouth", attachments: [
  "mouth_rest", "mouth_closed", "mouth_small", "mouth_open", "mouth_wide", "mouth_round"
] } };

test("plans a restrained surprise expression with a neutral return", () => {
  const [task] = planNativeFacialActingPass({ content: "looks surprised and gasps" }, mouth, 1.05);
  assert.equal(task.tool, "set_keys");
  assert.equal(task.arguments.target, "slot");
  assert.equal(task.arguments.id, "slot-mouth");
  assert.equal(task.arguments.property, "attachment");
  assert.deepEqual(task.arguments.keys.map(key => key.value), ["mouth_rest", "mouth_round", "mouth_round", "mouth_rest"]);
  assert.equal(task.arguments.keys.at(-1).time, 1.05);
});

test("maps agreement and sadness to available mouth attachments", () => {
  assert.equal(planNativeFacialActingPass({ content: "nods in agreement" }, mouth)[0].expression, "mouth_wide");
  assert.equal(planNativeFacialActingPass({ content: "looks sad and cries" }, mouth)[0].expression, "mouth_small");
});

test("skips rigs without a mouth slot or without the requested attachment", () => {
  assert.deepEqual(planNativeFacialActingPass({ content: "looks surprised" }, {}), []);
  assert.deepEqual(planNativeFacialActingPass({ content: "looks surprised" }, {
    mouth: { id: "m", attachments: ["mouth_rest", "mouth_small"] }
  }), []);
  assert.deepEqual(planNativeFacialActingPass({ content: "writes a letter" }, mouth), []);
});
