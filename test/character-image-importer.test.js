import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importLayeredCharacter } from "../src/character-image-importer.js";

function png(width,height) {
 const b=Buffer.alloc(24); Buffer.from("89504e470d0a1a0a","hex").copy(b,0);
 b.write("IHDR",12,"ascii"); b.writeUInt32BE(width,16); b.writeUInt32BE(height,20); return b;
}
function fakeClient(calls) {
 return {async callTool({name,arguments:args}) {
  calls.push({name,args});
  const data=name==="new_project"?{rootBone:"root"}:name==="add_image"?{id:args.name}:name==="add_slot"?{id:args.name}:name==="auto_rig"?(args.dryRun?{parts:[{name:"torso"},{name:"head"}],bones:["root"]}:{bones:["torso","head","foot_target_l","foot_target_r","upper_arm_l","upper_arm_r"].map(name=>({name})),warnings:[]}):name==="validate"?{issues:[]}:name==="get_stats"?{bones:3,slots:2,vertices:24,weightedVertexTransforms:9}:name==="inspect_pose"?[{bone:"root",worldX:0,worldY:0},{bone:"foot_target_l",worldX:-12,worldY:-60},{bone:"foot_target_r",worldX:12,worldY:-60},{bone:"upper_arm_l",worldX:-10,worldY:20},{bone:"upper_arm_r",worldX:10,worldY:20}]:{};
  return {content:[{type:"text",text:JSON.stringify(data)}]};
 }};
}
test("imports a three-view character using one native rig, three skins and view animations",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"ob-image-import-"));
 try {
  const views={};
  for(const view of ["front","profile","back"]) {
   views[view]=[];
   for(const part of ["torso","head"]) {
    const path=join(dir,`${view}-${part}.png`); await writeFile(path,png(120,180));
    views[view].push({name:part,path});
   }
  }
  const calls=[];
  const result=await importLayeredCharacter(fakeClient(calls),{name:"Hero",output:join(dir,"hero.obone"),views});
  assert.deepEqual(result.views,["front","profile","back"]);
  assert.equal(result.walkAnimation,"Walk-Imported");
  assert.equal(result.walkPreview,join(dir,"hero-walk.gif"));
  assert.equal(calls.filter(c=>c.name==="create_animation"&&c.args.name==="Walk-Imported").length,1);
  assert.equal(calls.filter(c=>c.name==="set_keys"&&c.args.animation==="Walk-Imported").length,6);
  assert.ok(calls.some(c=>c.name==="render_frame"&&c.args.animation==="Walk-Imported"&&c.args.time===0.5));
  assert.ok(calls.some(c=>c.name==="export_file"&&c.args.format==="gif"&&c.args.animation==="Walk-Imported"));
  assert.equal(result.deformMeshes,false);
  assert.equal(calls.filter(c=>c.name==="trace_mesh").length,0);
  assert.deepEqual(result.skins,["Front","Profile","Back"]);
  assert.deepEqual(result.viewAnimations,["View-Front","View-Profile","View-Back"]);
  assert.equal(calls.filter(c=>c.name==="new_project").length,1);
  assert.equal(calls.filter(c=>c.name==="auto_rig").length,2);
  assert.equal(calls.filter(c=>c.name==="add_skin").length,3);
  assert.equal(calls.filter(c=>c.name==="add_region").length,8);
  assert.equal(calls.filter(c=>c.name==="set_keys"&&c.args.target==="skin").length,3);
  assert.deepEqual(Object.keys(result.previews),["front","profile","back"]);
  assert.equal(result.preview,result.previews.front);
  assert.equal(calls.filter(c=>c.name==="render_frame").length,4);
  assert.equal(calls.filter(c=>c.name==="export_file").length,4);
  assert.deepEqual(calls.filter(c=>c.name==="render_frame").map(c=>c.args.animation),["Walk-Imported","View-Front","View-Profile","View-Back"]);
  assert.ok(calls.some(c=>c.name==="save_project"));
  assert.deepEqual(png(120,180),await readFile(join(result.assetsDir,"front-torso.png")));
 } finally {await rm(dir,{recursive:true,force:true});}
});
test("rejects mismatched part names or canvas sizes before opening OpenBone",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"ob-image-import-invalid-"));
 try {
  const mk=async(name,w=10,h=10)=>{const path=join(dir,name);await writeFile(path,png(w,h));return path;};
  const front=[{name:"head",path:await mk("fh.png")},{name:"torso",path:await mk("ft.png")}];
  const profile=[{name:"head",path:await mk("ph.png")},{name:"torso",path:await mk("pt.png")}];
  const back=[{name:"head",path:await mk("bh.png")},{name:"torso",path:await mk("bt.png")}];
  let opened=false; const client={async callTool(){opened=true;return {content:[{type:"text",text:"{}"}]};}};
  await assert.rejects(importLayeredCharacter(client,{name:"Hero",output:join(dir,"bad.obone"),views:{front,profile:[profile[0],{name:"arm",path:profile[1].path}],back}}),/exactly the same named parts/);
  const wrong=await mk("wrong.png",12,10);
  await assert.rejects(importLayeredCharacter(client,{name:"Hero",output:join(dir,"bad.obone"),views:{front,profile:[{name:"head",path:wrong},profile[1]],back}}),/identical full-canvas dimensions/);
  assert.equal(opened,false);
 } finally {await rm(dir,{recursive:true,force:true});}
});

test("opt-in native mesh tracing converts default front regions before AutoRig without changing the default path",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"ob-image-mesh-"));
 try {
  const views={};
  for(const view of ["front","profile","back"]) {
   views[view]=[];
   for(const part of ["torso","head"]) {
    const path=join(dir,`${view}-${part}.png`); await writeFile(path,png(120,180));
    views[view].push({name:part,path});
   }
  }
  const calls=[];
  const result=await importLayeredCharacter(fakeClient(calls),{name:"Mesh Hero",output:join(dir,"mesh-hero.obone"),views,deformMeshes:true});
  const traces=calls.filter(c=>c.name==="trace_mesh");
  assert.equal(result.deformMeshes,true);
  assert.equal(traces.length,2,"each front-view part must be traced by native OpenBone");
  assert.ok(calls.findIndex(c=>c.name==="trace_mesh") < calls.findIndex(c=>c.name==="auto_rig"&&!c.args.dryRun),"trace the valid default-skin regions before AutoRig mutates slot attachments");
  assert.ok(traces.every(c=>c.args.skin==="default"),"native tracing starts from the actual default-skin regions");
  assert.ok(traces.every(c=>c.args.attachment==="torso"||c.args.attachment==="head"),"each trace targets the named default attachment");
  assert.ok(traces.every(c=>c.args.maxHull===48&&c.args.interior===3&&c.args.tolerance===1.5));
  assert.equal(result.meshReports.length,2);
  assert.equal(result.stats.weightedVertexTransforms,9,"native tracing on Front skin must create weighted vertex transforms");
 } finally {await rm(dir,{recursive:true,force:true});}
});
