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
test("imports separate PNG art parts and delegates rigging to native OpenBone AutoRig",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"ob-image-import-"));
 try {
  const torso=join(dir,"torso.png"),head=join(dir,"head.png"),out=join(dir,"hero.obone");
  await writeFile(torso,png(120,180)); await writeFile(head,png(120,180));
  const calls=[];
  const client={async callTool({name,arguments:args}) {
   calls.push({name,args});
   const data=name==="new_project"?{rootBone:"root"}:name==="add_image"?{id:args.name}:name==="add_slot"?{id:args.name}:name==="auto_rig"?(args.dryRun?{parts:[{name:"torso"},{name:"head"}],bones:["root"]}:{bones:["torso","head"],warnings:[]}):name==="validate"?{issues:[]}:name==="get_stats"?{bones:3,slots:2}:name==="inspect_pose"?{bones:[{name:"root"}]}:name==="export_file"?{path:args.out}: {};
   return {content:[{type:"text",text:JSON.stringify(data)}]};
  }};
  const result=await importLayeredCharacter(client,{name:"Hero",output:out,parts:[{name:"torso",path:torso},{name:"head",path:head}]});
  assert.equal(result.parts.length,2);
  assert.equal(calls.filter(c=>c.name==="add_image").length,2);
  assert.equal(calls.filter(c=>c.name==="add_region").length,2);
  assert.deepEqual(calls.filter(c=>c.name==="auto_rig").map(c=>c.args.dryRun),[true,false]);
  assert.ok(calls.some(c=>c.name==="validate"));
  assert.ok(calls.some(c=>c.name==="export_file"&&c.args.format==="png"));
  assert.ok(calls.some(c=>c.name==="save_project"));
  assert.deepEqual(png(120,180),await readFile(join(result.assetsDir,"torso.png")));
 } finally { await rm(dir,{recursive:true,force:true}); }
});
test("rejects malformed or duplicate imported part names before opening OpenBone",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"ob-image-import-invalid-"));
 try {
  const p=join(dir,"part.png"); await writeFile(p,png(10,10)); let opened=false;
  const client={async callTool(){opened=true;return {content:[{type:"text",text:"{}"}]};}};
  await assert.rejects(importLayeredCharacter(client,{name:"Hero",output:join(dir,"x.obone"),parts:[{name:"head",path:p},{name:"head",path:p}]}),/Duplicate part name/);
  await assert.rejects(importLayeredCharacter(client,{name:"Hero",output:join(dir,"x.obone"),parts:[{name:"head",path:p},{name:"torso",path:join(dir,"missing.png")}]}),/ENOENT/);
  const other=join(dir,"other.png"); await writeFile(other,png(12,10));
  await assert.rejects(importLayeredCharacter(client,{name:"Hero",output:join(dir,"x.obone"),parts:[{name:"head",path:p},{name:"torso",path:other}]}),/same full-canvas dimensions/);
  assert.equal(opened,false);
 } finally {await rm(dir,{recursive:true,force:true});}
});
