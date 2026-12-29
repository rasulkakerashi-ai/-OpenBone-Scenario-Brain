import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { dirname, basename, extname, join, relative, resolve } from "node:path";
import { toolText } from "./openbone-client.js";

function resultJson(response, label) {
  const text = toolText(response);
  try { return JSON.parse(text); }
  catch { if (/^no issues found\.?$/iu.test(text.trim())) return { issues: [] }; throw new Error(`OpenBone returned an unreadable response while ${label}: ${text.slice(0, 200)}`); }
}
async function call(client, name, args, label=name) {
  const response = await client.callTool({ name, arguments: args });
  if (response?.isError) throw new Error(`OpenBone failed while ${label}: ${toolText(response).slice(0, 240)}`);
  return resultJson(response, label);
}
function pngSize(buffer) {
  if (buffer.length < 24 || buffer.toString("hex",0,8) !== "89504e470d0a1a0a" || buffer.toString("ascii",12,16) !== "IHDR") {
    throw new Error("Only PNG part images are currently supported; export each character part as a transparent PNG.");
  }
  const width=buffer.readUInt32BE(16), height=buffer.readUInt32BE(20);
  if (!width || !height) throw new Error("PNG part has invalid dimensions.");
  return { width, height };
}
function safeName(value) {
  const clean=String(value).trim().toLowerCase().replace(/[^a-z0-9_-]+/gu,"-").replace(/^-+|-+$/gu,"");
  if (!clean) throw new Error("Every imported part needs a simple non-empty slot name.");
  return clean;
}
function prepareView(name, parts) {
  if (!Array.isArray(parts) || parts.length < 2) throw new Error(`View "${name}" needs at least two named PNG parts.`);
  const seen=new Set();
  return parts.map(part=>{
    const slot=safeName(part.name);
    if(seen.has(slot)) throw new Error(`Duplicate part name "${slot}" in view "${name}".`);
    seen.add(slot);
    if(!part.path) throw new Error(`Part "${slot}" in view "${name}" needs a PNG path.`);
    return {name:slot,path:part.path};
  });
}

/** Import aligned PNG layers and let OpenBone own the shared skeleton, skins and view clips. */
export async function importLayeredCharacter(client, options={}) {
  if (!String(options.name ?? "").trim()) throw new Error("Character name cannot be empty.");
  if (!options.output) throw new Error("A new .obone output path is required.");
  const output=resolve(options.output);
  if (extname(output).toLowerCase() !== ".obone") throw new Error("Output must use the .obone extension.");
  const viewInput=options.views ?? {front:options.parts};
  for(const required of ["front","profile","back"]) if(!viewInput[required]) throw new Error(`Multi-view import requires a "${required}" view.`);
  const views={};
  for(const name of ["front","profile","back"]) views[name]=prepareView(name,viewInput[name]);
  const canonical=views.front;
  const canonicalNames=canonical.map(part=>part.name).sort();
  for(const name of ["profile","back"]) {
    const actual=views[name].map(part=>part.name).sort();
    if(actual.length!==canonicalNames.length || actual.some((part,index)=>part!==canonicalNames[index])) {
      throw new Error(`View "${name}" must contain exactly the same named parts as the front view so all views share one skeleton.`);
    }
  }
  const prepared={};
  let canvas=null;
  for(const viewName of ["front","profile","back"]) {
    prepared[viewName]=[];
    for(const part of views[viewName]) {
      const source=resolve(part.path);
      const bytes=await readFile(source);
      const size=pngSize(bytes);
      if(!canvas) canvas=size;
      if(size.width!==canvas.width || size.height!==canvas.height) throw new Error("All part PNGs across all views must use identical full-canvas dimensions with transparent padding.");
      prepared[viewName].push({...part,source,size});
    }
  }
  await mkdir(dirname(output),{recursive:true});
  try { await stat(output); throw new Error(`Output project already exists: ${output}`); }
  catch(error){if(error.code!=="ENOENT") throw error;}
  const assetsDir=join(dirname(output),`${basename(output,".obone")}-parts`);
  try {
    await stat(assetsDir);
    throw new Error(`Character asset folder already exists: ${assetsDir}. Choose a new output name; imported artwork is never overwritten.`);
  } catch(error) {
    if(error.code!=="ENOENT") throw error;
  }
  await mkdir(assetsDir);
  const project=await call(client,"new_project",{name:options.name.trim(),path:output,width:480,height:480,background:null},"creating imported character project");
  const root=project.rootBone ?? "root";
  const slotIds={};
  const imageIds={};
  const attachments=[];
  const meshReports=[];
  for(const part of prepared.front) {
    const target=join(assetsDir,`front-${part.name}.png`);
    await copyFile(part.source,target,1);
    const src=relative(dirname(output),target).split("\\").join("/");
    const image=await call(client,"add_image",{name:`front-${part.name}`,src,width:part.size.width,height:part.size.height},`registering front ${part.name} image`);
    imageIds[`front:${part.name}`]=image.id ?? image.image?.id ?? `front-${part.name}`;
    const slot=await call(client,"add_slot",{name:part.name,bone:root},`creating ${part.name} slot`);
    slotIds[part.name]=slot.id ?? slot.slot?.id ?? part.name;
    await call(client,"add_region",{slot:slotIds[part.name],name:part.name,image:imageIds[`front:${part.name}`],x:0,y:0,width:canvas.width,height:canvas.height},"attaching front artwork");
    if(options.deformMeshes) {
      const mesh=await call(client,"trace_mesh",{slot:slotIds[part.name],attachment:part.name,skin:"default",maxHull:48,interior:3,tolerance:1.5},`tracing default-skin ${part.name} before native AutoRig`);
      meshReports.push({view:"front",part:part.name,result:mesh});
    }
    attachments.push({view:"front",part:part.name});
  }
  const plan=await call(client,"auto_rig",{ik:options.ik!==false,details:"share",dryRun:true},"planning native AutoRig");
  if(!Array.isArray(plan.parts)||!plan.parts.length) throw new Error("OpenBone AutoRig found no riggable image parts. Check visible artwork and recognised anatomical part names.");
  const skinNames={front:"Front",profile:"Profile",back:"Back"};
  const rig=await call(client,"auto_rig",{ik:options.ik!==false,details:"share",dryRun:false},"applying native AutoRig");
  const rigBoneNames=new Set((rig.bones ?? []).map(bone=>bone.name));
  const importedWalkTargets=["foot_target_l","foot_target_r"].filter(name=>rigBoneNames.has(name));
  let walkAnimation=null;
  let walkPreview=null;
  if(importedWalkTargets.length===2) {
    const setup=await call(client,"inspect_pose",{},"reading imported foot target setup positions");
    const poseBones=Array.isArray(setup)?setup:(Array.isArray(setup.bones)?setup.bones:[]);
    const byName=new Map(poseBones.map(bone=>[bone.bone ?? bone.name,bone]));
    await call(client,"create_animation",{name:"Walk-Imported",duration:1},"creating native imported-character walk");
    for(const [name,side] of [["foot_target_l",-1],["foot_target_r",1]]) {
      const base=byName.get(name) ?? {};
      const x=Number.isFinite(base.worldX)?base.worldX:(Number.isFinite(base.x)?base.x:0);
      const y=Number.isFinite(base.worldY)?base.worldY:(Number.isFinite(base.y)?base.y:0);
      await call(client,"set_keys",{animation:"Walk-Imported",target:"bone",id:name,property:"x",keys:[
        {time:0,value:x-side*5,curve:"easeInOut"},{time:0.5,value:x+side*5,curve:"easeInOut"},{time:1,value:x-side*5}
      ]},`keying ${name} horizontal stride`);
      await call(client,"set_keys",{animation:"Walk-Imported",target:"bone",id:name,property:"y",keys:[
        {time:0,value:y,curve:"easeInOut"},{time:0.25,value:y+5,curve:"easeInOut"},{time:0.5,value:y,curve:"easeInOut"},{time:0.75,value:y+5,curve:"easeInOut"},{time:1,value:y}
      ]},`keying ${name} foot lift`);
    }
    for(const [name,side] of [["upper_arm_l",-1],["upper_arm_r",1]]) {
      if(!rigBoneNames.has(name)) continue;
      await call(client,"set_keys",{animation:"Walk-Imported",target:"bone",id:name,property:"rotation",keys:[
        {time:0,value:side*12,curve:"easeInOut"},{time:0.5,value:side*-12,curve:"easeInOut"},{time:1,value:side*12}
      ]},`keying ${name} counter-swing`);
    }
    walkAnimation="Walk-Imported";
  }
  for(const viewName of ["front","profile","back"]) {
    await call(client,"add_skin",{name:skinNames[viewName]},`creating ${viewName} view skin`);
    for(const part of prepared[viewName]) {
      let imageId=imageIds[`${viewName}:${part.name}`];
      if(!imageId) {
        const target=join(assetsDir,`${viewName}-${part.name}.png`);
        await copyFile(part.source,target,1);
        const src=relative(dirname(output),target).split("\\").join("/");
        const image=await call(client,"add_image",{name:`${viewName}-${part.name}`,src,width:part.size.width,height:part.size.height},`registering ${viewName} ${part.name} image`);
        imageId=image.id ?? image.image?.id ?? `${viewName}-${part.name}`;
        imageIds[`${viewName}:${part.name}`]=imageId;
      }
      await call(client,"add_region",{slot:slotIds[part.name],name:part.name,skin:skinNames[viewName],image:imageId,x:0,y:0,width:canvas.width,height:canvas.height,activate:viewName==="front"},`attaching ${viewName} ${part.name} artwork`);
      attachments.push({view:viewName,part:part.name});
          }
    const animation=`View-${viewName[0].toUpperCase()}${viewName.slice(1)}`;
    await call(client,"create_animation",{name:animation,duration:0.1},`creating ${viewName} view animation`);
    await call(client,"set_keys",{animation,target:"skin",keys:[{time:0,value:skinNames[viewName]}]},`keying ${viewName} skin`);
  }
  if(walkAnimation) {
    const frame=await client.callTool({name:"render_frame",arguments:{animation:walkAnimation,time:0.5,skin:"Front",showBones:false,showBoundingBoxes:false}});
    if(frame?.isError) throw new Error(`OpenBone failed while rendering imported walk: ${toolText(frame).slice(0,240)}`);
    walkPreview=output.slice(0,-extname(output).length)+"-walk.gif";
    const exported=await client.callTool({name:"export_file",arguments:{format:"gif",out:walkPreview,animation:walkAnimation,duration:1,fps:12,skin:"Front",transparent:true}});
    if(exported?.isError) throw new Error(`OpenBone failed while exporting imported walk: ${toolText(exported).slice(0,240)}`);
  }
  const validation=await call(client,"validate",{},"validating imported character");
  const stats=await call(client,"get_stats",{},"measuring imported character");
  const pose=await call(client,"inspect_pose",{},"inspecting imported setup pose");
  const previews={};
  for(const viewName of ["front","profile","back"]) {
    const animation=`View-${viewName[0].toUpperCase()}${viewName.slice(1)}`;
    const previewPath=output.slice(0,-extname(output).length)+`-${viewName}.png`;
    const rendered=await client.callTool({name:"render_frame",arguments:{animation,time:0,showBones:false,showBoundingBoxes:false}});
    if(rendered?.isError) throw new Error(`OpenBone failed while rendering ${viewName} character preview: ${toolText(rendered).slice(0,240)}`);
    const exported=await client.callTool({name:"export_file",arguments:{format:"png",out:previewPath,transparent:true}});
    if(exported?.isError) throw new Error(`OpenBone failed while exporting ${viewName} character preview: ${toolText(exported).slice(0,240)}`);
    previews[viewName]=previewPath;
  }
  await call(client,"save_project",{path:output},"saving imported character");
  return {name:options.name.trim(),project:output,assetsDir,deformMeshes:Boolean(options.deformMeshes),meshReports,walkAnimation,walkPreview,views:["front","profile","back"],skins:Object.values(skinNames),viewAnimations:["View-Front","View-Profile","View-Back"],parts:canonical.map(({name})=>({name,...canvas})),attachments,autoRig:{plan,rig},validation,stats,pose,previews,preview:previews.front};
}
