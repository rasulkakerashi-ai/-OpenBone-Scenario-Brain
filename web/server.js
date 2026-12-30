import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile, stat, readdir, realpath, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, extname, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRingLogger } from "./diagnostics.js";
import { inspectNativeMotionCatalog } from "../src/native-motion-catalog.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const WEB = join(ROOT, "web", "public");
const WORK = join(ROOT, ".scenario-brain-workspace");
const UPLOADS = join(WORK, "imports");
const OUTPUTS = join(WORK, "outputs");
const PORT = Number(process.env.SCENARIO_BRAIN_PORT || 4173);
const HOST = "127.0.0.1";
const logs = createRingLogger(300);
function log(level, message, details = {}) { const entry = logs.add(level, message, details); console.log(JSON.stringify(entry)); }
const MAX_JSON = 2 * 1024 * 1024;
const MAX_UPLOAD = 150 * 1024 * 1024;
const MIME = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".svg":"image/svg+xml", ".png":"image/png", ".gif":"image/gif", ".mp4":"video/mp4", ".webm":"video/webm", ".json":"application/json; charset=utf-8" };

await Promise.all([mkdir(UPLOADS,{recursive:true}),mkdir(OUTPUTS,{recursive:true})]);

function json(res, status, value) {
  const body=JSON.stringify(value);
  res.writeHead(status,{"content-type":"application/json; charset=utf-8","content-length":Buffer.byteLength(body),"cache-control":"no-store"});
  res.end(body);
}
function safeWorkspacePath(value) {
  if(typeof value!=="string" || !value.trim()) throw new Error("A workspace file is required.");
  const target=resolve(WORK,value);
  if(target!==WORK && !target.startsWith(WORK+sep)) throw new Error("File path must stay inside the Scenario Brain workspace.");
  return target;
}
async function bodyJson(req) {
  let data="";
  for await (const chunk of req) { data+=chunk; if(Buffer.byteLength(data)>MAX_JSON) throw new Error("Request is too large."); }
  try { return JSON.parse(data||"{}"); } catch { throw new Error("Invalid JSON request."); }
}
function runCli(args, timeout=15*60*1000, allowFailure=false) {
  return new Promise((resolvePromise,reject)=>{
    const child=spawn(process.execPath,["src/cli.js",...args],{cwd:ROOT,windowsHide:true,env:process.env});
    let stdout="",stderr="",stderrPending="",settled=false;
    const timer=setTimeout(()=>{child.kill("SIGTERM");finish(new Error("The operation timed out. Check OpenBone and Ollama, then try again."));},timeout);
    const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolvePromise(result);};
    const consumeTraceLine=line=>{
      const marker="SCENARIO_BRAIN_MCP_TRACE ";
      const index=line.indexOf(marker);
      if(index<0) return;
      try {
        const trace=JSON.parse(line.slice(index+marker.length));
        log(trace.ok?"success":"error","OpenBone MCP tool "+trace.tool,{tool:trace.tool,durationMs:trace.durationMs,ok:trace.ok,error:trace.error});
      } catch {}
    };
    child.stdout.on("data",chunk=>{stdout+=chunk.toString();if(stdout.length>2_000_000)stdout=stdout.slice(-2_000_000);});
    child.stderr.on("data",chunk=>{
      const text=chunk.toString();stderr+=text;if(stderr.length>2_000_000)stderr=stderr.slice(-2_000_000);
      stderrPending+=text;
      const lines=stderrPending.split(/\r?\n/);stderrPending=lines.pop()||"";
      for(const line of lines)consumeTraceLine(line);
    });
    child.on("error",error=>finish(error));
    child.on("close",code=>{
      if(stderrPending)consumeTraceLine(stderrPending);
      finish(code===0||allowFailure?null:new Error((stderr||stdout||"Scenario Brain command failed.").trim()),{stdout,stderr,code});
    });
  });
}
function safeId(value) { return String(value||"character").toLowerCase().replace(/[^a-z0-9_-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,48)||"character"; }
async function saveScenario(text) {
  if(typeof text!=="string" || !text.trim()) throw new Error("Write a scenario first.");
  const path=join(WORK,"scenario-"+randomUUID()+".txt");
  await writeFile(path,text,"utf8");
  return path;
}
async function ensureWorkspaceFile(path) {
  const workspaceRoot=await realpath(WORK);
  const actualPath=await realpath(path);
  if(actualPath!==workspaceRoot && !actualPath.startsWith(workspaceRoot+sep)) throw new Error("Workspace symlinks cannot access files outside the Scenario Brain workspace.");
  const info=await stat(actualPath);
  if(!info.isFile()) throw new Error("Selected workspace item is not a file.");
  return actualPath;
}
async function handleApi(req,res,url) {
  if(req.method==="GET" && url.pathname==="/api/logs") return json(res,200,{logs:logs.list(Number(url.searchParams.get("since")||0))});
  if(req.method==="GET" && url.pathname==="/api/files") {
    const entries=[];
    for (const folder of [UPLOADS,OUTPUTS]) {
      for (const name of await readdir(folder)) {
        const path=join(folder,name);
        const info=await stat(path);
        if(info.isFile()) entries.push({name,path:path.slice(WORK.length+1).split(sep).join("/"),size:info.size});
      }
    }
    return json(res,200,{files:entries.sort((a,b)=>a.name.localeCompare(b.name))});
  }
  if(req.method==="GET" && url.pathname==="/api/status") {
    let ollama=false;
    try { const response=await fetch("http://127.0.0.1:11434/api/tags",{signal:AbortSignal.timeout(900)}); ollama=response.ok; } catch {}
    const ffmpeg=spawnSync("ffmpeg",["-version"],{stdio:"ignore",windowsHide:true}).status===0;
    return json(res,200,{ok:true,node:process.version,ollama,ffmpeg,openbone:"available-on-demand",workspace:".scenario-brain-workspace",host:HOST,port:PORT});
  }
  if(req.method==="POST" && url.pathname==="/api/upload") {
    const name=decodeURIComponent(url.searchParams.get("name")||"upload.obone");
    const extension=extname(name).toLowerCase();
    if(![".obone",".txt",".json",".wav",".mp3",".ogg",".png",".jpg",".jpeg",".webp"].includes(extension)) return json(res,415,{error:"This file type is not supported."});
    const safeName=basename(name).replace(/[^a-zA-Z0-9._-]/g,"-").slice(0,100)||"upload"+extension;
    const target=join(UPLOADS,Date.now()+"-"+randomUUID().slice(0,8)+"-"+safeName);
    let size=0; const chunks=[];
    for await(const chunk of req){size+=chunk.length;if(size>MAX_UPLOAD)return json(res,413,{error:"File exceeds the 150 MB upload limit."});chunks.push(chunk);}
    if(!size)return json(res,400,{error:"The uploaded file is empty."});
    await writeFile(target,Buffer.concat(chunks));
    return json(res,200,{ok:true,path:target.slice(WORK.length+1).split(sep).join("/"),name:safeName,size});
  }
  if(req.method!=="POST") return json(res,404,{error:"API route not found."});
  const input=await bodyJson(req);
  if(req.method==="POST" && url.pathname==="/api/character") {
    const prompt=String(input.prompt||"").trim(), name=String(input.name||"").trim();
    if(!prompt && !name) throw new Error("Enter a character description or name.");
    const id=safeId(name||prompt.slice(0,35));
    const output=join(OUTPUTS,id+"-"+Date.now()+".obone");
    const args=["character","create","--out",output];
    if(prompt)args.push("--prompt",prompt,"--model",String(input.model||"qwen2.5:3b"));
    else args.push("--name",name);
    const result=await runCli(args);
    let report;
    try { report=JSON.parse(result.stdout); }
    catch { throw new Error("Character creation returned an unreadable OpenBone report: "+String(result.stdout||"").slice(0,500)); }
    const workspaceFile=absolute=>absolute?absolute.slice(WORK.length+1).split(sep).join("/"):null;
    const files=[];
    for(const path of [report.project,report.preview,...Object.values(report.outfitPreviews||{}),...Object.values(report.expressionPreviews||{})].filter(Boolean)) {
      const info=existsSync(path)?await stat(path):null;
      files.push({path:workspaceFile(path),name:basename(path),size:info?.size??0});
    }
    return json(res,200,{ok:true,output:workspaceFile(report.project),preview:workspaceFile(report.preview),files,report,log:result.stdout});
  }
  if(req.method==="POST" && url.pathname==="/api/plan") {
    const scenario=await saveScenario(input.scenario);
    const out=join(OUTPUTS,basename(scenario,".txt")+".plan.json");
    const args=input.ai?["interpret",scenario,"--out",out,"--model",String(input.model||"qwen2.5:3b")]:[scenario,"--out",out];
    const result=await runCli(args);
    const plan=JSON.parse(await readFile(out,"utf8"));
    return json(res,200,{ok:true,plan,output:out.slice(WORK.length+1).split(sep).join("/"),log:result.stdout});
  }
  if(req.method==="POST" && url.pathname==="/api/motion-catalog") {
    const project=await ensureWorkspaceFile(safeWorkspacePath(input.project));
    const document=JSON.parse(await readFile(project,"utf8"));
    return json(res,200,{ok:true,report:inspectNativeMotionCatalog(document)});
  }
  if(req.method==="POST" && url.pathname==="/api/inspect") {
    const project=await ensureWorkspaceFile(safeWorkspacePath(input.project));
    const result=await runCli(["inspect",project]);
    return json(res,200,{ok:true,report:JSON.parse(result.stdout)});
  }
  if(req.method==="POST" && url.pathname==="/api/refine-meshes") {
    const project=await ensureWorkspaceFile(safeWorkspacePath(input.project));
    if(!Array.isArray(input.meshes) || !input.meshes.length) throw new Error("Provide at least one confirmed mesh mapping.");
    const output=join(OUTPUTS,"character-refined-"+Date.now()+"-"+randomUUID().slice(0,6)+".obone");
    const args=["character","mesh","--project",project,"--out",output];
    for(const mesh of input.meshes) {
      if(!mesh || typeof mesh.slot!=="string" || typeof mesh.attachment!=="string" || !Array.isArray(mesh.bones) || !mesh.bones.length || mesh.bones.some(b=>typeof b!=="string" || !b.trim())) throw new Error("Each mapping needs slot, attachment and one or more exact bone names.");
      args.push("--mesh",mesh.slot+"="+mesh.attachment,"--bones",mesh.slot+"="+mesh.bones.join(","));
      if(mesh.skin) args.push("--skin",mesh.slot+"="+String(mesh.skin));
    }
    const result=await runCli(args);
    const report=JSON.parse(result.stdout),info=await stat(output);
    const previewPath=report.preview;
    const preview=previewPath && existsSync(previewPath) ? {name:basename(previewPath),path:previewPath.slice(WORK.length+1).split(sep).join("/"),size:(await stat(previewPath)).size} : null;
    return json(res,200,{ok:true,result:report,file:{name:basename(output),path:output.slice(WORK.length+1).split(sep).join("/"),size:info.size},preview});
  }
  if(req.method==="POST" && url.pathname==="/api/map-suggestions") {
    const project=await ensureWorkspaceFile(safeWorkspacePath(input.project));
    const result=await runCli(["character","map","--project",project]);
    return json(res,200,{ok:true,report:JSON.parse(result.stdout)});
  }
  if(req.method==="POST" && url.pathname==="/api/prepare-image") {
    const source=await ensureWorkspaceFile(safeWorkspacePath(input.image));
    if(![".png",".jpg",".jpeg",".webp"].includes(extname(source).toLowerCase())) throw new Error("Choose a PNG, JPG or WebP source image.");
    const output=join(OUTPUTS,"character-art-"+Date.now()+"-"+randomUUID().slice(0,6)+".png");
    const args=["character","prepare-image","--input",source,"--out",output];
    if(input.keyColor)args.push("--key-color",String(input.keyColor));
    if(input.trim!==false)args.push("--trim");
    if(input.keepLargest)args.push("--keep-largest");
    const result=await runCli(args);
    const report=JSON.parse(result.stdout);
    const info=await stat(output);
    return json(res,200,{ok:true,result:report,file:{name:basename(output),path:output.slice(WORK.length+1).split(sep).join("/"),size:info.size}});
  }
  if(req.method==="POST" && url.pathname==="/api/retarget-motion") {
    const target=await ensureWorkspaceFile(safeWorkspacePath(input.project));
    const source=await ensureWorkspaceFile(safeWorkspacePath(input.source));
    if(resolve(target)===resolve(source))throw new Error("پروژهٔ هدف و منبع حرکت باید دو فایل متفاوت باشند.");
    const stamp=Date.now()+"-"+randomUUID().slice(0,6);
    const output=join(OUTPUTS,basename(target,extname(target))+"-retargeted-"+stamp+".obone");
    const preview=join(OUTPUTS,basename(target,extname(target))+"-retarget-preview-"+stamp+".gif");
    const args=["character","retarget","--project",target,"--source",source,"--out",output,"--preview",preview];
    if(input.animations!==undefined && input.animations!==null && input.animations!=="") {
      const animations=Array.isArray(input.animations)?input.animations:String(input.animations).split(",").map(name=>name.trim()).filter(Boolean);
      if(!animations.length || animations.some(name=>typeof name!=="string"||!name.trim()))throw new Error("نام کلیپ‌های حرکتی نامعتبر است.");
      args.push("--animations",animations.join(","));
    }
    if(input.onConflict!==undefined)args.push("--on-conflict",String(input.onConflict));
    if(input.scale!==undefined)args.push("--scale",String(input.scale));
    let mappingPath=null;
    if(input.mapping!==undefined && input.mapping!==null && input.mapping!=="") {
      let mapping;
      try { mapping=typeof input.mapping==="string"?JSON.parse(input.mapping):input.mapping; }
      catch { throw new Error("نگاشت استخوان‌ها باید JSON معتبر باشد."); }
      if(!mapping||typeof mapping!=="object"||Array.isArray(mapping))throw new Error("نگاشت استخوان‌ها باید یک شیء JSON باشد.");
      mappingPath=join(OUTPUTS,"retarget-mapping-"+stamp+".json");
      await writeFile(mappingPath,JSON.stringify(mapping,null,2),"utf8");
      args.push("--map",mappingPath);
    }
    try {
      const result=await runCli(args,30*60*1000);
      const report=JSON.parse(result.stdout);
      const outputInfo=await stat(output);
      const relative=path=>resolve(path).startsWith(WORK+sep)?resolve(path).slice(WORK.length+1).split(sep).join("/"):null;
      let previewFile=null;
      try { const info=await stat(preview); previewFile={name:basename(preview),path:relative(preview),size:info.size}; } catch {}
      return json(res,200,{ok:true,result:report,file:{name:basename(output),path:relative(output),size:outputInfo.size},preview:previewFile});
    } finally {
      if(mappingPath)await unlink(mappingPath).catch(()=>{});
    }
  }
  if(req.method==="POST" && url.pathname==="/api/rig") {
    const project=await ensureWorkspaceFile(safeWorkspacePath(input.project));
    const args=["character","rig","--project",project];
    if(input.dryRun)args.push("--dry-run");
    const result=await runCli(args);
    return json(res,200,{ok:true,result:JSON.parse(result.stdout)});
  }
  if(req.method==="POST" && (url.pathname==="/api/prepare" || url.pathname==="/api/build")) {
    const project=await ensureWorkspaceFile(safeWorkspacePath(input.project));
    const scenario=await saveScenario(input.scenario);
    const mode=url.pathname.endsWith("prepare")?"prepare":input.segmented?"render-segments":"build";
    const args=[mode,scenario,"--project",project];
    const reportPath=join(OUTPUTS,"preparation-"+Date.now()+".json");
    if(mode==="prepare")args.push("--out",reportPath);
    if(input.ai)args.push("--ollama","--model",String(input.model||"qwen2.5:3b"));
    if(input.autoCharacters)args.push("--auto-characters","--character-dir",join(OUTPUTS,"characters"));
    if((mode==="build"||mode==="render-segments") && input.motionDonor) {
      if(!input.autoCharacters)throw new Error("برای انتقال خودکار حرکت، ساخت خودکار کاراکترها را فعال کن.");
      const donor=await ensureWorkspaceFile(safeWorkspacePath(input.motionDonor));
      args.push("--motion-donor",donor);
    }
    if((mode==="build"||mode==="render-segments") && input.motionAnimations!==undefined && input.motionAnimations!==null && input.motionAnimations!=="") {
      if(!input.motionDonor)throw new Error("انتخاب کلیپ‌ها به پروژهٔ منبع حرکت نیاز دارد.");
      const names=Array.isArray(input.motionAnimations)?input.motionAnimations:String(input.motionAnimations).split(",").map(name=>name.trim()).filter(Boolean);
      if(!names.length || names.some(name=>typeof name!=="string"||!name.trim()))throw new Error("نام کلیپ‌های حرکتی نامعتبر است.");
      args.push("--motion-animations",names.join(","));
    }
    if((mode==="build"||mode==="render-segments") && input.characterViewMode!==undefined) {
      if(!["front","profile"].includes(input.characterViewMode))throw new Error("نمای کاراکتر باید front یا profile باشد.");
      args.push("--character-view-mode",input.characterViewMode);
    }
    if(mode==="build" || mode==="render-segments") {
      const suppliedProjects=input.characterProjects;
      if(suppliedProjects!==undefined && (!suppliedProjects || typeof suppliedProjects!=="object" || Array.isArray(suppliedProjects))) {
        throw new Error("نگاشت فایل کاراکترها باید یک شیء JSON باشد.");
      }
      if(suppliedProjects) {
        for(const [characterId,rawPath] of Object.entries(suppliedProjects)) {
          if(!/^[\\p{L}\\p{N}_-]+$/u.test(characterId) || typeof rawPath!=="string" || !rawPath.trim()) {
            throw new Error("هر کاراکتر باید شناسه و مسیر فایل معتبر داشته باشد.");
          }
          const character=await ensureWorkspaceFile(safeWorkspacePath(rawPath.trim()));
          args.push("--character",characterId+"="+character);
        }
      } else if(input.character) {
        // Backward compatibility for clients using the original single-rig field.
        const character=await ensureWorkspaceFile(safeWorkspacePath(input.character));
        args.push("--character",safeId(input.characterId||"hero")+"="+character);
      }
    }
    if(input.exportVideo && mode==="build")args.push("--export","mp4");
    if(input.exportVideo && mode==="build")args.push("--export-path",join(OUTPUTS,"story-"+Date.now()+".mp4"));
    if(mode==="render-segments") {
      const outDir=join(OUTPUTS,"story-segments-"+Date.now()+"-"+randomUUID().slice(0,6));
      args.push("--out-dir",outDir,"--export-path",join(OUTPUTS,"story-"+Date.now()+".mp4"));
      args.push("--max-seconds","20","--max-beats","12");
    }
    if(mode==="build" || mode==="render-segments") {
      const parseObject=(value,label)=>{if(value==null||value==="")return {};let parsed;try{parsed=typeof value==="string"?JSON.parse(value):value;}catch{throw new Error(label+" باید JSON معتبر باشد.");}if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error(label+" باید یک شیء JSON باشد.");return parsed;};
      const dialogueAudio=parseObject(input.dialogueAudio,"نگاشت صدای دیالوگ");
      for(const [beatId,rawPath] of Object.entries(dialogueAudio)) {
        if(!/^[\p{L}\p{N}_-]+$/u.test(beatId)||typeof rawPath!=="string"||!rawPath.trim())throw new Error("هر صدای دیالوگ باید شناسهٔ بیت و مسیر فایل معتبر داشته باشد.");
        const audio=await ensureWorkspaceFile(safeWorkspacePath(rawPath.trim()));
        args.push("--dialogue-audio",beatId+"="+audio);
      }
      const mouthSlots=parseObject(input.mouthSlots,"نگاشت جایگاه دهان");
      for(const [characterId,slot] of Object.entries(mouthSlots)) {
        if(!/^[\p{L}\p{N}_-]+$/u.test(characterId)||typeof slot!=="string"||!slot.trim())throw new Error("نگاشت جایگاه دهان نامعتبر است.");
        args.push("--mouth-slot",characterId+"="+slot.trim());
      }
      const mouthMappings=parseObject(input.mouthMappings,"نگاشت شکل‌های دهان");
      const shapes=["rest","closed","small","open","wide","round"];
      for(const [characterId,mapping] of Object.entries(mouthMappings)) {
        if(!/^[\p{L}\p{N}_-]+$/u.test(characterId)||!mapping||typeof mapping!=="object"||Array.isArray(mapping))throw new Error("نگاشت شکل‌های دهان نامعتبر است.");
        for(const [shape,attachment] of Object.entries(mapping)) {
          if(!shapes.includes(shape)||typeof attachment!=="string"||!attachment.trim())throw new Error("نام شکل یا attachment دهان نامعتبر است.");
          args.push("--mouth-shape",characterId+"="+shape+"="+attachment.trim());
        }
      }
    }
    const result=await runCli(args,30*60*1000,mode==="prepare");
    let data=null;
    if(mode==="prepare" && existsSync(reportPath)) data=JSON.parse(await readFile(reportPath,"utf8"));
    if(mode==="build" || mode==="render-segments") {
      try { data=JSON.parse(result.stdout); } catch {}
    }
    const workspaceRelative=path=>path && resolve(path).startsWith(WORK+sep)?resolve(path).slice(WORK.length+1).split(sep).join("/"):null;
    if(data && mode==="build") {
      data.previewWorkspacePath=workspaceRelative(data.previewPath);
      data.exportWorkspacePath=workspaceRelative(data.exportPath);
    }
    if(data && mode==="render-segments") {
      data.finalVideoWorkspacePath=workspaceRelative(data.finalVideoPath);
      data.manifestWorkspacePath=workspaceRelative(data.manifestPath);
    }
    return json(res,200,{ok:true,mode,log:result.stdout,data});
  }
  return json(res,404,{error:"API route not found."});
}
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,"http://127.0.0.1");
  const started=Date.now();
  const requestId=randomUUID().slice(0,8);
  try {
    if(url.pathname.startsWith("/api/")) {
      log("info", "API request started", {requestId,method:req.method,path:url.pathname});
      await handleApi(req,res,url);
      const statusCode=res.statusCode||200;
      log(statusCode>=400?"error":"success",statusCode>=400?"API request returned an error":"API request completed",{requestId,method:req.method,path:url.pathname,statusCode,durationMs:Date.now()-started});
      return;
    }
    if(url.pathname.startsWith("/workspace/") && (req.method==="GET" || req.method==="HEAD")) {
      const relative=decodeURIComponent(url.pathname.slice("/workspace/".length));
      const target=await ensureWorkspaceFile(safeWorkspacePath(relative));
      const data=await readFile(target);
      res.writeHead(200,{"content-type":MIME[extname(target).toLowerCase()]||"application/octet-stream","cache-control":"no-store"});
      return req.method==="HEAD"?res.end():res.end(data);
    }
    if(req.method!=="GET" && req.method!=="HEAD"){res.writeHead(405);return res.end("Method not allowed");}
    const requested=url.pathname==="/"?"index.html":decodeURIComponent(url.pathname.slice(1));
    const target=resolve(WEB,requested);
    if(target!==WEB && !target.startsWith(WEB+sep)){res.writeHead(403);return res.end("Forbidden");}
    const data=await readFile(target);
    res.writeHead(200,{"content-type":MIME[extname(target).toLowerCase()]||"application/octet-stream","cache-control":"no-cache"});
    return req.method==="HEAD"?res.end():res.end(data);
  } catch(error) {
    log("error", error.message||"Request failed.", {requestId,method:req.method,path:url.pathname,durationMs:Date.now()-started});
    if(!res.headersSent) return json(res,400,{error:error.message||"Request failed."});
    res.destroy();
  }
});
server.listen(PORT,HOST,()=>log("success","Studio server listening",{url:"http://"+HOST+":"+PORT,node:process.version}));
