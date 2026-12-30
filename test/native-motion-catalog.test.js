import test from "node:test";
import assert from "node:assert/strict";
import { inspectNativeMotionCatalog } from "../src/native-motion-catalog.js";

test("identifies native Walker-style cycle and scene-scroll travel separately", () => {
  const document = {
    name: "Walker",
    width: 900, height: 560,
    skeleton: { bones: [
      { id: "r", name: "root" }, { id: "h", name: "hip" },
      { id: "f", name: "front-foot" }, { id: "bg", name: "bg-ground" }
    ] },
    animations: [{
      name: "walk", duration: 1,
      timelines: [
        { target: "bone", id: "f", property: "x", keys: [{time:0,value:-36},{time:.5,value:36}] },
        { target: "bone", id: "h", property: "y", keys: [{time:0,value:123},{time:.5,value:133}] },
        { target: "bone", id: "bg", property: "x", keys: [{time:0,value:700},{time:1,value:340}] }
      ]
    }]
  };
  const report = inspectNativeMotionCatalog(document);
  assert.equal(report.recommended[0].travelMode, "scene-scroll");
  assert.equal(report.clips[0].motion.footTargetXSpan, 72);
  assert.equal(report.clips[0].motion.sceneLayerXSpan, 360);
  assert.match(report.clips[0].warnings[0], /background\/ground layers/);
});

test("warns when a walk clip is only an in-place cycle", () => {
  const report = inspectNativeMotionCatalog({
    skeleton: { bones: [{id:"r",name:"root"},{id:"f",name:"front-foot"}] },
    animations: [{name:"Walk",duration:1,timelines:[
      {id:"f",property:"x",keys:[{time:0,value:-20},{time:.5,value:20}]}
    ]}]
  });
  assert.equal(report.recommended[0].travelMode, "cycle-only");
  assert.match(report.clips[0].warnings[0], /no measurable root or scene displacement/);
});

test("rejects documents without native skeleton and animation data", () => {
  assert.throws(() => inspectNativeMotionCatalog({animations:[]}), /valid OpenBone project/);
});

test("recognizes Walker native foot-follow parallax script and warns retargeting is clip-only", () => {
  const report = inspectNativeMotionCatalog({
    name: "Walker",
    skeleton: { bones: [{id:"f",name:"front-foot"},{id:"b",name:"back-foot"},{id:"g",name:"bg-ground"}] },
    animations: [{name:"walk",duration:1,timelines:[
      {id:"f",property:"x",keys:[{time:0,value:-30},{time:.5,value:30}]}
    ]}],
    stateMachines: [{name:"character",layers:[{states:[{name:"idle"},{name:"locomotion"}]}]}],
    scripts: [{name:"scroll",code: