import test from "node:test";
import assert from "node:assert/strict";
import { inspectNativeMotionCatalog } from "../src/native-motion-catalog.js";

test("identifies keyed scene-scroll travel separately from an in-place walk cycle", () => {
  const report = inspectNativeMotionCatalog({
    name: "Walker",
    skeleton: { bones: [
      { id: "r", name: "root" }, { id: "h", name: "hip" },
      { id: "f", name: "front-foot" }, { id: "bg", name: "bg-ground" }
    ] },
    animations: [{ name: "walk", duration: 1, timelines: [
      { id: "f", property: "x", keys: [{time:0,value:-36},{time:.5,value:36}] },
      { id: "h", property: "y", keys: [{time:0,value:123},{time:.5,value:133}] },
      { id: "bg", property: "x", keys: [{time:0,value:700},{time:1,value:340}] }
    ] }]
  });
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
  assert.match(report.clips[0].warnings[0], /no measurable root or keyed scene displacement/);
});

test("rejects documents without native skeleton and animation data", () => {
  assert.throws(() => inspectNativeMotionCatalog({animations:[]}), /valid OpenBone project/);
});

test("recognizes the actual Walker foot-follow parallax script and nested state machine", () => {
  const report = inspectNativeMotionCatalog({
    name: "Walker",
    skeleton: { bones: [
      {id:"f",name:"front-foot"},{id:"b",name:"back-foot"},{id:"g",name:"bg-ground"}
    ] },
    animations: [{name:"walk",duration:1,timelines:[
      {id:"f",property:"x",keys:[{time:0,value:-30},{time:.5,value:30}]}
    ]}],
    stateMachines: [{name:"character",layers:[{states:[{name:"idle"},{name:"locomotion"}]}]}],
    scripts: [{name:"scroll",code:`
      const feet = ["front-foot", "back-foot"];
      function onUpdate(dt) {
        const b = ob.bone("front-foot");
        const x = b.worldX, y = b.worldY;
        ob.setBone("bg-ground", { x: 700 - x, y: -6 });
      }
    `}]
  });
  assert.equal(report.nativeSceneMotion, true);
  assert.equal(report.scripts[0].nativeFootFollowParallax, true);
  assert.equal(report.stateMachines[0].stateCount, 2);
  assert.match(report.clips[0].warnings[0], /native OpenBone script supplies foot-follow scene travel/);
});

test("does not mistake the Walker speed-easing script for scene travel", () => {
  const report = inspectNativeMotionCatalog({
    skeleton: { bones: [{id:"r",name:"root"}] },
    animations: [{name:"walk",duration:1,timelines:[]}],
    scripts: [{name:"ease-speed",code:`
      function onUpdate(dt) {
        const target = ob.input("walk") ? 1 : 0;
        const v = Number(ob.input("speed")) || 0;
        ob.setInput("speed", v + (target - v) * Math.min(1, dt * 4));
      }
    `}]
  });
  assert.equal(report.nativeSceneMotion, false);
  assert.equal(report.scripts[0].nativeFootFollowParallax, false);
  assert.equal(report.scripts[0].scrollsLayers, false);
});
