import test from "node:test";
import assert from "node:assert/strict";
import { inspectNativeBehaviorCompatibility, transferNativeSceneBehavior } from "../src/native-scene-behavior.js";

function fixture() {
  const sourceDocument = {
    skeleton: {
      bones: [{id:"root",name:"root"},{id:"front",name:"front-foot"},{id:"back",name:"back-foot"},{id:"far",name:"bg-far"},{id:"mid",name:"bg-mid"},{id:"ground",name:"bg-ground"}],
      slots: [{id:"body-slot",name:"body"}]
    },
    animations: [{id:"walk-id",name:"Walk"},{id:"idle-id",name:"Idle"},{id:"jump-id",name:"Jump"}],
    scripts: [{id:"ease-id",name:"ease-speed",code:'function onUpdate(dt) { ob.setInput("speed", 1); }'},{id:"scroll-id",name:"scroll",code:'const layers = [{"bone":"bg-far"},{"bone":"bg-mid"},{"bone":"bg-ground"}]; const feet = ["front-foot", "back-foot"]; function onUpdate(dt) { const b=ob.bone("front-foot"); ob.setBone("bg-ground", {x:b.worldX}); }'}],
    stateMachines: [{
      id:"machine-id",name:"character",
      inputs:[{id:"walk-input",name:"walk",type:"bool",default:false},{id:"speed-input",name:"speed",type:"number",default:0},{id:"jump-input",name:"jump",type:"trigger"}],
      scripts:["ease-id","scroll-id"],bindings:[],
      layers:[{id:"layer-id",name:"Layer 1",entry:"locomotion-id",states:[
        {id:"locomotion-id",name:"locomotion",type:"blend1d",blendInput:"speed-input",blend:[{animation:"idle-id",value:0},{animation:"walk-id",value:1}]},
        {id:"jump-state",name:"jump",type:"animation",animation:"jump-id",loop:false}
      ],transitions:[{from:"@any",to:"jump-state",conditions:[{input:"jump-input",op:"==",value:true}],duration:.06,exitTime:null}]}],
      listeners:[{name:"click",slot:"body-slot",event:"click",actions:[{type:"toggleInput",input:"walk-input"}]}]
    }]
  };
  return {sourceDocument,targetDocument:structuredClone(sourceDocument)};
}

test("detects missing native scene bones, slots and clips before mutation", () => {
  const {sourceDocument,targetDocument}=fixture();
  targetDocument.skeleton.bones=targetDocument.skeleton.bones.filter(b=>b.name!=="bg-ground");
  targetDocument.animations=targetDocument.animations.filter(a=>a.name!=="Jump");
  const report=inspectNativeBehaviorCompatibility(sourceDocument,targetDocument,"character");
  assert.equal(report.compatible,false);
  assert.deepEqual(report.missingBones,["bg-ground"]);
  assert.deepEqual(report.missingAnimations,["Jump"]);
});

test("transfers scripts, inputs, blend states, transitions, listeners and attachments with native tools", async () => {
  const {sourceDocument,targetDocument}=fixture();
  const calls=[];
  const client={callTool:async ({name,arguments:args})=>{calls.push({name,args});return {content:[{type:"text",text:JSON.stringify({id:args.name+"-created"})}]};}};
  const result=await transferNativeSceneBehavior(client,{sourceDocument,targetDocument,machineName:"character"});
  assert.equal(result.status,"transferred");
  assert.deepEqual(result.compatibility.requiredBones.sort(),["back-foot","bg-far","bg-ground","bg-mid","front-foot"]);
  assert.equal(result.machine,"character_Imported");
  for (const name of ["add_script","create_state_machine","add_input","add_state","add_transition","add_listener","attach_script"]) {
    assert.ok(calls.some(c=>c.name===name),`expected native call ${name}`);
  }
  const blend=calls.find(c=>c.name==="add_state"&&c.args.name==="locomotion");
  assert.deepEqual(blend.args.blend,[{animation:"Idle",value:0},{animation:"Walk",value:1}]);
  const listener=calls.find(c=>c.name==="add_listener");
  assert.equal(listener.args.slot,"body");
  assert.equal(listener.args.actions[0].input,"walk");
});

test("refuses incompatible donor behavior without changing the target", async () => {
  const {sourceDocument,targetDocument}=fixture();
  targetDocument.skeleton.bones=targetDocument.skeleton.bones.filter(b=>b.name!=="front-foot");
  const calls=[];
  const client={callTool:async args=>{calls.push(args);return {content:[]};}};
  await assert.rejects(()=>transferNativeSceneBehavior(client,{sourceDocument,targetDocument,machineName:"character"}),/missing bones/);
  assert.equal(calls.length,0);
});
