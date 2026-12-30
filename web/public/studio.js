const $=id=>document.getElementById(id);
const files=[];
let activeScenarioPlan=null;
let activeScenarioSource="";
let toastTimer;
const localLogs=[];
const serverLogs=[];
let serverLogCursor=0;
function clientLog(level,message){localLogs.push({time:new Date().toISOString(),level,message:String(message)});if(localLogs.length>100)localLogs.shift();renderConsole();}
window.addEventListener("error",event=>clientLog("error",event.message));
window.addEventListener("unhandledrejection",event=>clientLog("error","Promise: "+(event.reason?.message||String(event.reason))));
function notify(message,error=false){const el=$("toast");el.textContent=message;el.classList.toggle("error",error);el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),4200);}
function setBusy(button,busy,label){button.disabled=busy;if(busy){button.dataset.old=button.textContent;button.textContent=label||"در حال اجرا...";}else if(button.dataset.old){button.textContent=button.dataset.old;delete button.dataset.old;}}
async function api(path,body){const started=Date.now();clientLog("info","شروع "+path);try{const response=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const data=await response.json().catch(()=>({error:"پاسخ سرور قابل خواندن نیست."}));if(!response.ok||data.error)throw new Error(data.error||"عملیات انجام نشد.");clientLog("success",path+" · "+(Date.now()-started)+"ms");return data;}catch(error){clientLog("error",path+" · "+error.message);throw error;}}
function showResult(id,title,content){const box=$(id);box.classList.remove("hidden");box.innerHTML="<div class='section-head'><h2></h2></div><pre></pre>";box.querySelector("h2").textContent=title;box.querySelector("pre").textContent=typeof content==="string"?content:JSON.stringify(content,null,2);}
function addFile(file){if(!files.some(item=>item.path===file.path))files.push(file);refreshSelectors();renderFiles();}
function refreshSelectors(){
 const projectOptions=files.filter(f=>f.name.toLowerCase().endsWith(".obone")).map(f=>({value:f.path,label:f.name}));
 for(const id of ["selected-project","stage-project"]){const select=$(id),current=select.value;select.innerHTML="";const empty=document.createElement("option");empty.value="";empty.textContent=id==="stage-project"?"انتخاب فایل صحنه":"انتخاب پروژه";select.append(empty);projectOptions.forEach(item=>{const option=document.createElement("option");option.value=item.value;option.textContent=item.label;select.append(option);});if(projectOptions.some(x=>x.value===current))select.value=current;}
 const art=$("character-art-source"),artCurrent=art.value;
 if(art){const images=files.filter(f=>/\.(png|jpe?g|webp)$/iu.test(f.name));art.innerHTML="";const emptyArt=document.createElement("option");emptyArt.value="";emptyArt.textContent=images.length?"انتخاب تصویر":"ابتدا تصویر بارگذاری کن";art.append(emptyArt);images.forEach(item=>{const option=document.createElement("option");option.value=item.path;option.textContent=item.name;art.append(option);});if(images.some(x=>x.path===artCurrent))art.value=artCurrent;}
 if(activeScenarioPlan)renderCharacterRigSelectors(activeScenarioPlan);
}
function workspaceUrl(file){return "/workspace/"+file.path.split("/").map(encodeURIComponent).join("/");}
function previewFile(file){
 const panel=$("file-preview"),body=$("file-preview-body"),title=$("file-preview-title");
 panel.classList.remove("hidden");title.textContent=file.name;body.innerHTML="";
 const url=workspaceUrl(file),ext=file.name.split(".").pop().toLowerCase();
 if(["mp4","webm","gif"].includes(ext)){const media=ext==="gif"?document.createElement("img"):document.createElement("video");media.src=url;media.controls=true;media.autoplay=false;media.className="workspace-preview-media";body.append(media);}
 else if(["png","jpg","jpeg","webp","svg"].includes(ext)){const img=document.createElement("img");img.src=url;img.alt=file.name;img.className="workspace-preview-image";body.append(img);}
 else if(["json","txt"].includes(ext)){const pre=document.createElement("pre");pre.textContent="در حال بارگذاری...";body.append(pre);fetch(url).then(r=>{if(!r.ok)throw new Error("خواندن فایل ممکن نشد");return r.text();}).then(t=>pre.textContent=t.slice(0,200000)).catch(e=>pre.textContent=e.message);}
 else {const link=document.createElement("a");link.href=url;link.target="_blank";link.rel="noopener";link.textContent="بازکردن یا دریافت فایل";body.append(link);}
}
function renderFiles(){const list=$("file-list");list.innerHTML="";if(!files.length){list.innerHTML="<p class='muted'>هنوز فایلی بارگذاری نشده است.</p>";return;}files.forEach(file=>{const row=document.createElement("div");row.className="file-item";const name=document.createElement("button");name.className="ghost";name.textContent=file.name;name.addEventListener("click",()=>previewFile(file));const meta=document.createElement("small");meta.textContent=(file.size/1024/1024).toFixed(2)+" MB · "+file.path;row.append(name,meta);list.append(row);});}
async function upload(file){if(!file)throw new Error("ابتدا یک فایل انتخاب کن.");if(file.size>150*1024*1024)throw new Error("حجم فایل بیشتر از 150 مگابایت است.");const response=await fetch("/api/upload?name="+encodeURIComponent(file.name),{method:"POST",headers:{"content-type":"application/octet-stream"},body:file});const data=await response.json();if(!response.ok||data.error)throw new Error(data.error||"بارگذاری ناموفق بود.");addFile(data);notify("فایل با موفقیت وارد فضای کاری شد.");return data;}
function navigate(view){document.querySelectorAll(".view").forEach(el=>el.classList.toggle("active",el.id==="view-"+view));document.querySelectorAll(".nav").forEach(el=>el.classList.toggle("active",el.dataset.view===view));window.scrollTo({top:0,behavior:"smooth"});}
document.querySelectorAll(".nav").forEach(btn=>btn.addEventListener("click",()=>navigate(btn.dataset.view)));
document.querySelectorAll("[data-go]").forEach(btn=>btn.addEventListener("click",()=>navigate(btn.dataset.go)));
async function refreshStatus(){try{const r=await fetch("/api/status").then(r=>r.json());$("status-dot").className="dot good";$("status-text").textContent="رابط محلی آماده است · "+r.node;$("engine-state").textContent="هنگام اجرای عملیات متصل می‌شود";$("ollama-state").textContent=r.ollama?"متصل":"خاموش";$("ffmpeg-state").textContent=r.ffmpeg?"آماده":"یافت نشد";const list=await fetch("/api/files").then(r=>r.json());list.files.forEach(addFile);}catch{$("status-dot").className="dot bad";$("status-text").textContent="سرور محلی در دسترس نیست";}}
$("create-sample-character").addEventListener("click",async()=>{const button=$("create-sample-character");try{setBusy(button,true,"در حال ساخت شخصیت و پیش‌نمایش‌ها با OpenBone...");const data=await api("/api/character",{name:"Story Hero"});(data.files||[]).forEach(addFile);showResult("character-result","شخصیت آزمایشی ساخته شد",data.report||data.log);if(data.preview){const preview=(data.files||[]).find(file=>file.path===data.preview);if(preview)previewFile(preview);}notify("ساختار شخصیت و پیش‌نمایش‌های تصویری با ابزارهای OpenBone ساخته شدند. برای حرکت، کلیپ بومی یا ویدیوی مرجع وارد کنید.");}catch(e){notify(e.message,true);}finally{setBusy(button,false);}});
$("create-character").addEventListener("click",async()=>{const button=$("create-character");try{const prompt=$("character-prompt").value.trim(),name=$("character-name").value.trim();if(!prompt&&!name)throw new Error("توصیف یا نام کاراکتر را وارد کن.");setBusy(button,true,"در حال ساخت کاراکتر...");const data=await api("/api/character",{prompt,name,model:$("character-model").value.trim()});const file={path:data.output,name:data.output.split("/").pop(),size:0};addFile(file);showResult("character-result","کاراکتر ساخته شد",data.log+"\nفایل: "+data.output);notify("ساخت کاراکتر تمام شد.");}catch(e){notify(e.message,true);}finally{setBusy(button,false);}});
$("plan-scenario").addEventListener("click",async()=>{const button=$("plan-scenario");try{setBusy(button,true,"در حال تحلیل سناریو...");const source=$("scenario-text").value;const data=await api("/api/plan",{scenario:source,ai:$("scenario-ai").checked,model:$("scenario-model").value});activeScenarioPlan=data.plan;activeScenarioSource=source.trim();$("plan-result").classList.remove("hidden");const characterCount=Array.isArray(data.plan?.characters)?data.plan.characters.length:0;const duration=Number.isFinite(Number(data.plan?.duration))?Number(data.plan.duration):null;$("plan-meta").textContent=characterCount+" شخصیت"+(duration===null?"":" · "+duration+" ثانیه");$("plan-json").textContent=JSON.stringify(data.plan,null,2);renderStoryboard(data.plan);renderCharacterRigSelectors(data.plan);notify("طرح سناریو آماده شد؛ حالا برای هر شخصیت ریگ خودش را انتخاب کن.");}catch(e){notify(e.message,true);}finally{setBusy(button,false);}});
$("clear-scenario").addEventListener("click",()=>{$("scenario-text").value="";activeScenarioPlan=null;activeScenarioSource="";$("plan-result").classList.add("hidden");$("character-rig-selectors").innerHTML="<p class='muted'>پس از تحلیل سناریو، انتخاب ریگ هر شخصیت در اینجا نمایش داده می‌شود.</p>";});
$("upload-project").addEventListener("click",async()=>{const button=$("upload-project");try{setBusy(button,true,"در حال بارگذاری...");const data=await upload($("project-upload").files[0]);$("selected-project").value=data.path;$("stage-project").value=data.path;}catch(e){notify(e.message,true);}finally{setBusy(button,false);}});
$("upload-general").addEventListener("click",async()=>{const button=$("upload-general");try{setBusy(button,true,"در حال بارگذاری...");await upload($("general-upload").files[0]);$("general-upload").value="";}catch(e){notify(e.message,true);}finally{setBusy(button,false);}});
$("inspect-project").addEventListener("click",async()=>{const button=$("inspect-project");try{setBusy(button,true,"در حال بررسی...");const data=await api("/api/inspect",{project:$("selected-project").value});renderOpenBoneOverview(data.report);showResult("project-result","گزارش خام بومی MCP",data.report);notify("گزارش واقعی OpenBone دریافت شد.");}catch(e){notify(e.message,true);}finally{setBusy(button,false);}});
function countCollection(value,keys){if(!value||typeof value!=="object")return null;for(const key of keys){const item=value[key];if(Array.isArray(item))return item.length;if(Number.isFinite(item))return item;}return null;}
function renderCharacterRigSelectors(plan){
 const host=$("character-rig-selectors");if(!host)return;
 const previous=Object.fromEntries([...host.querySelectorAll("[data-character-id]")].map(select=>[select.dataset.characterId,select.value]));
 const projects=files.filter(file=>file.name.toLowerCase().endsWith(".obone"));
 host.innerHTML="";
 const characters=Array.isArray(plan?.characters)?plan.characters:[];
 if(!characters.length){host.textContent="شخصیتی در طرح پیدا نشد.";return;}
 const intro=document.createElement("p");intro.className="muted";intro.textContent=characters.length>1?"برای هر شخصیت یک پروژهٔ ریگ‌شدهٔ OpenBone انتخاب کن. ریگ‌ها جداگانه و با ابزار import_data خود OpenBone روی صحنه قرار می‌گیرند.":"در صورت تمایل ریگ شخصیت را انتخاب کن؛ اگر انتخاب نکنی، از ریگ موجود در فایل صحنه استفاده می‌شود.";host.append(intro);
 for(const character of characters){
  const card=document.createElement("div");card.className="character-rig-card";
  const label=document.createElement("label");label.textContent=(character.name||character.id)+" · "+character.id;
  const select=document.createElement("select");select.dataset.characterId=character.id;
  const empty=document.createElement("option");empty.value="";empty.textContent=characters.length>1?"انتخاب فایل ریگ این شخصیت":"استفاده از ریگ داخل صحنه";select.append(empty);
  for(const file of projects){const option=document.createElement("option");option.value=file.path;option.textContent=file.name;select.append(option);}
  if(projects.some(file=>file.path===previous[character.id]))select.value=previous[character.id];
  card.append(label,select);host.append(card);
 }
}
function renderStoryboard(plan){
 const host=$("plan-storyboard");host.innerHTML="";
 const scenes=Array.isArray(plan?.scenes)?plan.scenes:[];
 if(!scenes.length){host.textContent="هیچ صحنه‌ای در طرح وجود ندارد.";return;}
 const total=Math.max(Number(plan.duration)||0,0.001);
 const overview=document.createElement("div");overview.className="storyboard-overview";
 const duration=document.createElement("strong");duration.textContent=(Number(plan.duration)||0).toFixed(2)+" ثانیه";
 const fps=document.createElement("span");fps.textContent=(plan.fps||24)+" FPS";
 const mode=document.createElement("span");mode.textContent=plan.hasOverlaps?"دارای کنش هم‌زمان":"زمان‌بندی پیوسته";
 overview.append(duration,fps,mode);host.append(overview);
 for(const scene of scenes){
  const card=document.createElement("section");card.className="story-scene";
  const head=document.createElement("div");head.className="story-scene-head";
  const title=document.createElement("strong");title.textContent=scene.title||scene.id;
  const meta=document.createElement("small");meta.textContent=Number(scene.start||0).toFixed(2)+"s – "+Number(scene.end||0).toFixed(2)+"s · "+Number(scene.duration||0).toFixed(2)+"s";
  head.append(title,meta);card.append(head);
  const beats=Array.isArray(scene.beats)?scene.beats:[];
  const track=document.createElement("div");track.className="story-track";
  const span=Math.max(Number(scene.duration)||0,0.001);
  for(const beat of beats){
   const lane=document.createElement("div");lane.className="story-beat "+(beat.kind==="dialogue"?"dialogue":"action");
   const left=Math.max(0,Math.min(100,(Number(beat.localStart??(beat.start-scene.start))||0)/span*100));
   const width=Math.max(1,Math.min(100-left,(Number(beat.duration)||0)/span*100));
   lane.style.left=left+"%";lane.style.width=width+"%";
   lane.title=(beat.characterName||beat.characterId)+" · "+(beat.content||"");
   const label=document.createElement("span");label.textContent=(beat.characterName||beat.characterId)+" · "+(beat.content||"");
   lane.append(label);track.append(lane);
  }
  card.append(track);
  const list=document.createElement("div");list.className="story-beat-list";
  for(const beat of beats){
   const row=document.createElement("article");row.className="story-beat-row";
   const top=document.createElement("div");top.className="story-beat-top";
   const who=document.createElement("strong");who.textContent=(beat.characterName||beat.characterId)+" · "+(beat.kind==="dialogue"?"گفتگو":"کنش");
   const time=document.createElement("small");time.textContent=Number(beat.start||0).toFixed(2)+"s · "+Number(beat.duration||0).toFixed(2)+"s";
   top.append(who,time);
   const body=document.createElement("p");body.textContent=beat.content||"";
   const id=document.createElement("code");id.textContent=beat.id||"";
   const copy=document.createElement("button");copy.className="ghost copy-beat-id";copy.type="button";copy.textContent="کپی شناسه";
   copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(beat.id||"");notify("شناسهٔ بیت کپی شد.");}catch{notify("کپی در این مرورگر در دسترس نیست.",true);}});
   row.append(top,body,id,copy);list.append(row);
  }
  card.append(list);host.append(card);
 }
}
function renderNativeJson(id,value){$(id).textContent=typeof value==="string"?value:JSON.stringify(value??"داده‌ای از این بخش برنگشت",null,2);}
function renderOpenBoneOverview(report){$("openbone-overview").classList.remove("hidden");$("openbone-project-path").textContent=report.projectPath||"پروژهٔ انتخاب‌شده";$("openbone-tool-count").textContent=(report.openBoneToolsDiscovered??"—")+" ابزار کشف‌شده در سرور MCP";const summary=report.summary??{},skeleton=report.skeleton??{},animations=report.animations??{},validation=report.validation??{};const bones=countCollection(skeleton,["bones","boneCount","bonesCount"])??countCollection(summary,["bones","boneCount","bonesCount"]);const slots=countCollection(skeleton,["slots","slotCount","slotsCount"])??countCollection(summary,["slots","slotCount","slotsCount"]);const clips=countCollection(animations,["animations","clips","animationCount","clipCount"])??countCollection(summary,["animations","clips","animationCount","clipCount"]);const issues=countCollection(validation,["issues","errors","problems"]);$("metric-bones").textContent=bones??"—";$("metric-slots").textContent=slots??"—";$("metric-clips").textContent=clips??"—";const valid=validation.valid??validation.ok??(issues===0?true:null);$("metric-validation").textContent=valid===true?"سالم":valid===false?"نیازمند بررسی":"گزارش";$("metric-issues").textContent=issues===null?"جزئیات در گزارش زیر":issues+" مورد گزارش‌شده";const structure=report.structure??{};$("metric-attachments").textContent=structure.counts?.attachments??(Array.isArray(structure.attachments)?structure.attachments.length:"—");renderNativeJson("native-structure",structure);renderNativeJson("native-summary",summary);renderNativeJson("native-skeleton",skeleton);renderNativeJson("native-animations",animations);renderNativeJson("native-validation",validation);}
async function rig(dryRun,button){try{setBusy(button,true,dryRun?"در حال پیش‌نمایش ریگ...":"در حال اجرای AutoRig...");const data=await api("/api/rig",{project:$("selected-project").value,dryRun});showResult("project-result",dryRun?"نقشهٔ ریگ":"نتیجهٔ AutoRig",data.result);notify(dryRun?"نقشهٔ ریگ آماده شد.":"عملیات AutoRig تمام شد.");}catch(e){notify(e.message,true);}finally{setBusy(button,false);}}
$("apply-mesh-mapping").addEventListener("click",async e=>{const button=e.currentTarget;try{const project=$("selected-project").value;if(!project)throw new Error("ابتدا یک پروژهٔ .obone انتخاب کن.");let meshes;try{meshes=JSON.parse($("mesh-mapping-json").value);}catch{throw new Error("نگاشت باید JSON معتبر باشد.");}if(!Array.isArray(meshes)||!meshes.length)throw new Error("حداقل یک نگاشت تأییدشده وارد کن.");setBusy(button,true,"در حال اجرای ابزارهای بومی OpenBone...");const data=await api("/api/refine-meshes",{project,meshes});addFile(data.file);if(data.preview)addFile(data.preview);showResult("project-result","نتیجهٔ ریگ و وزن‌دهی بومی",data.result);notify("نسخهٔ جدید ساخته و اعتبارسنجی شد؛ پروژهٔ اصلی حفظ شده است.");}catch(error){notify(error.message,true);}finally{setBusy(button,false);}});
$("suggest-character-map").addEventListener("click",async e=>{const button=e.currentTarget;try{const project=$("selected-project").value;if(!project)throw new Error("ابتدا یک پروژهٔ .obone انتخاب کن.");setBusy(button,true,"در حال تحلیل نام قطعات...");const data=await api("/api/map-suggestions",{project});showResult("project-result","پیشنهادهای نگاشت قطعات (نیازمند تأیید)",data.report.mapping);notify("پیشنهادها آماده شد؛ هیچ تغییری روی پروژه اعمال نشده است.");}catch(error){notify(error.message,true);}finally{setBusy(button,false);}});
$("rig-project").addEventListener("click",e=>rig(false,e.currentTarget));$("rig-dry").addEventListener("click",e=>rig(true,e.currentTarget));
$("prepare-character-art").addEventListener("click",async e=>{const button=e.currentTarget;try{const image=$("character-art-source").value;if(!image)throw new Error("ابتدا تصویر را در بخش فایل‌ها بارگذاری و انتخاب کن.");setBusy(button,true,"در حال پردازش با OpenBone...");const data=await api("/api/prepare-image",{image,keyColor:$("character-key-color").checked?"#00ff00":null,trim:$("character-trim").checked,keepLargest:$("character-keep-largest").checked});addFile(data.file);showResult("project-result","گزارش آماده‌سازی تصویر",data.result);notify("تصویر آماده شد؛ فایل جدید به فهرست اضافه شد.");}catch(error){notify(error.message,true);}finally{setBusy(button,false);}});
async function storyAction(mode,button){try{const scenario=$("scenario-text").value.trim(),project=$("stage-project").value;if(!scenario)throw new Error("ابتدا سناریو را وارد کن.");if(!project)throw new Error("ابتدا فایل صحنه را بارگذاری و انتخاب کن.");setBusy(button,true,mode==="build"?"در حال ساخت انیمیشن...":"در حال آماده‌سازی...");if(!activeScenarioPlan||activeScenarioSource!==scenario){const planned=await api("/api/plan",{scenario,ai:$("scenario-ai").checked,model:$("scenario-model").value});activeScenarioPlan=planned.plan;activeScenarioSource=scenario;$("plan-result").classList.remove("hidden");$("plan-meta").textContent=(planned.plan.characters?.length||0)+" شخصیت · "+(planned.plan.duration||0)+" ثانیه";$("plan-json").textContent=JSON.stringify(planned.plan,null,2);renderStoryboard(planned.plan);renderCharacterRigSelectors(planned.plan);if((planned.plan.characters?.length||0)>1&&!$("auto-characters").checked)throw new Error("سناریو شامل چند شخصیت است؛ برای هر شخصیت فایل ریگ انتخاب کن و دوباره اجرا کن.");}const characterProjects=Object.fromEntries([...document.querySelectorAll("#character-rig-selectors [data-character-id]")].map(select=>[select.dataset.characterId,select.value]).filter(([,path])=>path));if(activeScenarioPlan.characters?.length>1&&!$("auto-characters").checked&&Object.keys(characterProjects).length!==activeScenarioPlan.characters.length)throw new Error("برای هر شخصیت یک فایل .obone انتخاب کن یا ساخت خودکار کاراکترها را فعال کن.");const segmented=mode==="build"&&$("segmented-render").checked;const data=await api("/api/"+mode,{scenario,project,ai:$("scenario-ai").checked,model:$("scenario-model").value,autoCharacters:$("auto-characters").checked,exportVideo:$("export-video").checked,segmented,characterProjects,dialogueAudio:$("dialogue-audio-map").value,mouthSlots:$("mouth-slot-map").value,mouthMappings:$("mouth-shape-map").value});showResult("story-result",mode==="build"?(segmented?"گزارش رندر بخش‌بندی‌شده":"نتیجهٔ ساخت انیمیشن"):"گزارش آماده‌سازی",data.data||data.log||data);if(segmented&&data.data?.finalVideoWorkspacePath){const box=$("story-result");const video=document.createElement("video");video.className="workspace-preview-media";video.controls=true;video.preload="metadata";video.src="/workspace/"+data.data.finalVideoWorkspacePath.split("/").map(encodeURIComponent).join("/");box.insertBefore(video,box.querySelector("pre"));const link=document.createElement("a");link.href=video.src;link.textContent="بازکردن ویدئوی نهایی";link.target="_blank";link.rel="noopener";box.insertBefore(link,box.querySelector("pre"));}const workspace=await fetch("/api/files").then(r=>r.json());(workspace.files||[]).forEach(addFile);notify(mode==="build"?(segmented?"رندر بخش‌بندی‌شده پایان یافت.":"فرایند ساخت پایان یافت."):"آماده‌سازی انجام شد.");}catch(e){notify(e.message,true);}finally{setBusy(button,false);}}
$("prepare-story").addEventListener("click",e=>storyAction("prepare",e.currentTarget));$("build-story").addEventListener("click",e=>storyAction("build",e.currentTarget));
$("refresh-files").addEventListener("click",renderFiles);
function renderConsole(){const box=$("console-log-list");if(!box)return;const entries=[...serverLogs.map(e=>({...e,source:"server"})),...localLogs.map(e=>({...e,source:"browser"}))].sort((a,b)=>String(a.time).localeCompare(String(b.time)));box.innerHTML="";entries.slice(-200).reverse().forEach(entry=>{const row=document.createElement("div");row.className="console-log "+(entry.level||"info");const time=document.createElement("time");time.textContent=new Date(entry.time).toLocaleTimeString();const level=document.createElement("b");level.textContent=(entry.level||"info").toUpperCase();const message=document.createElement("span");message.textContent=entry.message||"";row.append(time,level,message);if(entry.details?.tool){const detail=document.createElement("small");detail.textContent=entry.details.tool+(Number.isFinite(entry.details.durationMs)?" · "+entry.details.durationMs+" ms":"");row.append(detail);$("console-openbone").textContent=entry.level==="error"?"آخرین فراخوانی ناموفق":"ابزارها در حال اجرا";}box.append(row);});$("log-count").textContent=entries.length+" رخداد";}
async function refreshConsole(){try{const [status,logs]=await Promise.all([fetch("/api/status").then(r=>r.json()),fetch("/api/logs?since="+serverLogCursor).then(r=>r.json())]);$("console-node").textContent=status.node;$("console-ollama").textContent=status.ollama?"آماده":"خاموش";$("console-ffmpeg").textContent=status.ffmpeg?"آماده":"یافت نشد";for(const entry of logs.logs||[]){serverLogs.push(entry);serverLogCursor=Math.max(serverLogCursor,Number(entry.id)||0);}if(serverLogs.length>300)serverLogs.splice(0,serverLogs.length-300);renderConsole();}catch(error){clientLog("error",error.message);}}
$("refresh-console").addEventListener("click",refreshConsole);
$("copy-logs").addEventListener("click",async()=>{try{await navigator.clipboard.writeText([...document.querySelectorAll(".console-log")].map(row=>row.innerText).join(String.fromCharCode(10)));notify("گزارش کپی شد.");}catch{notify("کپی در این مرورگر در دسترس نیست.",true);}});
$("clear-logs").addEventListener("click",()=>{localLogs.length=0;serverLogs.length=0;serverLogCursor=0;renderConsole();});
refreshStatus();refreshConsole();setInterval(refreshConsole,4000);
