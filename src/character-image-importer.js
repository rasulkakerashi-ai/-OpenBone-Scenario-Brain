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

/** Build an editable OpenBone project from separately exported transparent PNG layers. */
export async function importLayeredCharacter(client, options={}) {
  if (!String(options.name ?? "").trim()) throw new Error("Character name cannot be empty.");
  if (!options.output) throw new Error("A new .obone output path is required.");
  if (!Array.isArray(options.parts) || options.parts.length < 2) throw new Error("At least two named PNG parts are required.");
  const output=resolve(options.output);
  if (extname(output).toLowerCase() !== ".obone") throw new Error("Output must use the .obone extension.");
  const names=new Set();
  const prepared=[];
  for (const part of options.parts) {
    const name=safeName(part.name);
    if (names.has(name)) throw new Error(`Duplicate part name: ${name}`);
    names.add(name);
    const source=resolve(part.path);
    const bytes=await readFile(source);
    const size=pngSize(bytes);
    prepared.push({name,source,size});
  }
  const canvas=prepared[0].size;
  if (prepared.some(part => part.size.width !== canvas.width || part.size.height !== canvas.height)) {
    throw new Error("All part PNGs must use the same full-canvas dimensions with transparent padding so their artwork stays aligned.");
  }
  await mkdir(dirname(output),{recursive:true});
  try { await stat(output); throw new Error(`Output project already exists: ${output}`); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const assetsDir=join(dirname(output),`${basename(output, ".obone")}-parts`);
  await mkdir(assetsDir);
  const project=await call(client,"new_project",{name:options.name.trim(),path:output,width:480,height:480,background:null},"creating imported character project");
  const root=project.rootBone ?? "root";
  try {
    for (const part of prepared) {
      const fileName=`${part.name}.png`;
      const target=join(assetsDir,fileName);
      await copyFile(part.source,target, 1);
      const src=relative(dirname(output),target).split("\\").join("/");
      const image=await call(client,"add_image",{name:part.name,src,width:part.size.width,height:part.size.height},`registering ${part.name} image`);
      const imageId=image.id ?? image.image?.id ?? part.name;
      const slot=await call(client,"add_slot",{name:part.name,bone:root},`creating ${part.name} slot`);
      const slotId=slot.id ?? slot.slot?.id ?? part.name;
      await call(client,"add_region",{slot:slotId,name:part.name,image:imageId,x:0,y:0,width:canvas.width,height:canvas.height},"attaching imported image part");
    }
    const plan=await call(client,"auto_rig",{ik:options.ik !== false,details:"share",dryRun:true},"planning native AutoRig");
    const planned=Array.isArray(plan.parts)?plan.parts:[];
    if (!planned.length) throw new Error("OpenBone AutoRig found no riggable image parts. Check that the PNGs contain visible artwork and use recognised part names.");
    const rig=await call(client,"auto_rig",{ik:options.ik !== false,details:"share",dryRun:false},"applying native AutoRig");
    const validation=await call(client,"validate",{},"validating imported character");
    const stats=await call(client,"get_stats",{},"measuring imported character");
    const pose=await call(client,"inspect_pose",{},"inspecting imported setup pose");
    // OpenBone requires an active timeline for frame rendering even when the
    // desired image is the untouched setup pose. Create a minimal native clip
    // and render its first frame rather than asking the renderer for no clip.
    const previewAnimation = "Import-Preview";
    await call(client,"create_animation",{name:previewAnimation,duration:0.1},"creating imported character preview timeline");
    const preview=output.replace(/\.obone$/iu,"-preview.png");
    const rendered = await client.callTool({ name: "render_frame", arguments: { animation: previewAnimation, time: 0, showBones: false, showBoundingBoxes: false } });
    if (rendered?.isError) throw new Error(`OpenBone failed while rendering imported character preview: ${toolText(rendered).slice(0, 240)}`);
    // export_file reports a human-readable saved-path message, not JSON.
    const exported = await client.callTool({ name: "export_file", arguments: { format: "png", out: preview, transparent: true } });
    if (exported?.isError) throw new Error(`OpenBone failed while exporting imported character preview: ${toolText(exported).slice(0, 240)}`);
    await call(client,"save_project",{path:output},"saving imported character");
    return {name:options.name.trim(),project:output,assetsDir,parts:prepared.map(({name,size})=>({name,...size})),autoRig:{plan,rig},validation,stats,pose,preview};
  } catch (error) {
    // The project and copied parts are intentionally retained for diagnosis;
    // no user source image or source project is ever modified.
    throw error;
  }
}
