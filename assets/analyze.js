// TacLog — recording analysis (runs entirely in the browser; only small cropped images go to the AI)
(function(){
const {$,h}=TL;
const MAPS=window.TACLOG_MAPS;
const mapName=id=>(MAPS.find(m=>m[0]===id)||[id,id])[1];
const fmt=s=>{s=Math.max(0,Math.round(s));const hh=Math.floor(s/3600),m=Math.floor(s%3600/60),ss=s%60;return(hh?hh+":"+String(m).padStart(2,"0"):m)+":"+String(ss).padStart(2,"0")};
const mmss=s=>Math.floor(s/60)+":"+String(Math.round(s%60)).padStart(2,"0");
const sideJa=s=>s==="attack"?"アタック":s==="defense"?"ディフェンス":"?";
const LIM={images:{maxCount:6}};
const toB64=b=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(",")[1]);r.onerror=rej;r.readAsDataURL(b)});
function parseJSON(t){t=String(t||"").trim();try{return JSON.parse(t)}catch(e){}const f=t.match(/```(?:json)?\s*([\s\S]*?)```/);if(f){try{return JSON.parse(f[1])}catch(e){}}const i=Math.min(...["{","["].map(c=>{const k=t.indexOf(c);return k<0?1e9:k})),j=Math.max(t.lastIndexOf("}"),t.lastIndexOf("]"));if(i<j){try{return JSON.parse(t.slice(i,j+1))}catch(e){}}throw{code:"invalid_json"}}
let AI_ERR=null,AI_FAILS=[],LAST_SAMPLES=[];   // the last failed AI read (shown when nothing could be read)
const SAMPLE={json:async(prompt,o)=>{if(o.signal&&o.signal.aborted)throw{code:"cancelled"};const images=await Promise.all((o.images||[]).map(toB64));
  // a busy / failed AI call is tried again (3 s, 10 s, 25 s): one failed call used to leave the map, the player or kill names unknown
  let last=null;
  for(const wait of [0,3000,10000,25000]){
    if(wait){if(o.signal&&o.signal.aborted)throw{code:"cancelled"};await new Promise(r=>setTimeout(r,wait))}
    try{const r=await TL.api("/api/vision",{prompt,images,teamId:APP.team.id,task:(POVMODE?"pov":"")+(o.task||""),fast:o.modelTier==="fast"});return parseJSON(r.text)}
    catch(e){if(o.signal&&o.signal.aborted)throw{code:"cancelled"};last={code:e.code||"upstream_error",message:e.message};AI_ERR={status:e.status,message:e.message,at:Date.now()};if(AI_FAILS.length<200)AI_FAILS.push({task:o.task||"",status:e.status||null,msg:String(e.message||"").slice(0,120),wait});
      if(e.code==="monthly_map_limit"||e.status===401||e.status===403||e.status===400)break}}
  throw last}};
/* ---------- video + crop ---------- */
const video=document.createElement("video");video.muted=true;video.playsInline=true;video.preload="auto";
let duration=0,fileName="";
function crop(){const W=video.videoWidth,H=video.videoHeight,w=W*$("cw").value/100,hgt=H*$("ch").value/100;return{sx:(W-w)/2,sy:H*$("ct").value/100,sw:w,sh:hgt}}
function seek(t){return new Promise((res,rej)=>{const on=()=>{video.removeEventListener("seeked",on);video.removeEventListener("error",er);if(video.requestVideoFrameCallback){let ok=false;const fin=()=>{if(!ok){ok=true;res()}};video.requestVideoFrameCallback(fin);setTimeout(fin,40)}else res()};const er=()=>{video.removeEventListener("seeked",on);rej(new Error("seek"))};video.addEventListener("seeked",on);video.addEventListener("error",er);video.currentTime=Math.min(Math.max(0,t),Math.max(0,duration-0.1))})}
async function drawPreview(){
  if(!duration)return;const t=duration*$("pv").value/100;await seek(t);
  const f=$("frameCv"),fx=f.getContext("2d");f.width=640;f.height=Math.round(640*video.videoHeight/video.videoWidth)||360;
  fx.drawImage(video,0,0,f.width,f.height);const c=crop(),k=f.width/video.videoWidth;
  fx.strokeStyle="#F2B33D";fx.lineWidth=3;fx.strokeRect(c.sx*k,c.sy*k,c.sw*k,c.sh*k);
  const tc=$("tileCv"),tx=tc.getContext("2d");tc.width=300;tc.height=Math.round(300*c.sh/c.sw);tx.drawImage(video,c.sx,c.sy,c.sw,c.sh,0,0,tc.width,tc.height);
  $("pvV").textContent=fmt(t);
}
function syncLabels(){$("cwV").textContent=$("cw").value+"%";$("chV").textContent=$("ch").value+"%";$("ctV").textContent=$("ct").value+"%";estimate()}
let pvTimer;["cw","ch","ct","pv"].forEach(id=>$(id).addEventListener("input",()=>{syncLabels();clearTimeout(pvTimer);pvTimer=setTimeout(drawPreview,120)}));
const TILE_W=300,LABEL_W=46,COLS=4,ROWS=13,PER_IMG=COLS*ROWS;
// Fixed: every 4 seconds. The PC checks every frame for free; the AI reads about the same few frames per round whatever the interval,
// so a short interval costs (almost) nothing extra and makes plant times and round starts more precise (about ±2 s).
const IV=4;
function plan(){const iv=IV;const n=duration?Math.floor((duration-3)/iv):0;const imgs=Math.ceil(n/PER_IMG);const per=LIM&&LIM.images?Math.min(LIM.images.maxCount,6):6;return{iv,n,imgs,calls:Math.ceil(imgs/per),per}}
function estimate(){if(!duration){$("estimate").textContent="";return}const p=plan();$("estimate").textContent="動画 "+fmt(duration)+" ・ "+p.n+"か所(4秒ごと)をこのパソコンで確認し、AIには要所だけ読ませます。";}
const BAD_FILE="この動画は読み込めませんでした。MP4形式で試してください(OBSの「録画の再多重化」でMP4にできます)。";
let curUrl=null,curFile=null;
function loadFile(f){return new Promise((resolve,reject)=>{
  fileName=f.name;curFile=f;$("fileInfo").textContent="読み込み中…";$("go").disabled=true;duration=0;dzState("load","動画を開いています…(大きい録画は数十秒かかることがあります)");
  if(curUrl)URL.revokeObjectURL(curUrl);curUrl=URL.createObjectURL(f);video.src=curUrl;
  video.onloadedmetadata=async()=>{duration=video.duration;if(!isFinite(duration)||!video.videoWidth){$("fileInfo").textContent=BAD_FILE;reject(new Error(BAD_FILE));return}
    $("fileInfo").textContent=f.name+" ・ "+fmt(duration)+" ・ "+video.videoWidth+"×"+video.videoHeight;syncLabels();dzState("load","最初の画面を準備しています…");await drawPreview();dzState("done","✓ 読み込み完了 ・ "+fmt(duration)+" ・ "+video.videoWidth+"×"+video.videoHeight);$("go").disabled=false;resolve()};
  video.onerror=()=>{$("fileInfo").textContent=BAD_FILE;dzState("bad",BAD_FILE);reject(new Error(BAD_FILE))};
})}
$("file").addEventListener("change",()=>{const f=$("file").files[0];if(f)dzPick(f)});
// the state line + moving bar inside the drop area while the recording opens (so it never looks frozen)
function dzState(kind,text){const z=$("dropzone");if(!z)return;let b=z.querySelector(".dz-prog");if(!b){b=h("div",{class:"dz-prog"},h("div",{class:"dz-bar"},h("i")),h("span",{class:"dz-txt"}));z.append(b)}
  b.dataset.k=kind;b.querySelector(".dz-txt").textContent=text}
// drag & drop a recording onto the drop area (or anywhere on the analysis screen)
function dzPick(f){const z=$("dropzone");if(z){z.classList.add("has");z.querySelector(".dz-big").textContent=f.name;z.querySelector(".dz-small").textContent="別の録画にするときは、もう一度ドロップかクリック"}loadFile(f).catch(()=>{})}
(()=>{const z=$("dropzone");if(!z)return;const area=z.closest("section")&&z.closest("section").parentElement||z;let depth=0;
  const isFile=e=>e.dataTransfer&&[...(e.dataTransfer.types||[])].includes("Files");
  area.addEventListener("dragenter",e=>{if(!isFile(e))return;e.preventDefault();depth++;z.classList.add("over")});
  area.addEventListener("dragover",e=>{if(!isFile(e))return;e.preventDefault();e.dataTransfer.dropEffect="copy"});
  area.addEventListener("dragleave",e=>{if(!isFile(e))return;if(--depth<=0){depth=0;z.classList.remove("over")}});
  area.addEventListener("drop",e=>{if(!isFile(e))return;e.preventDefault();depth=0;z.classList.remove("over");
    const f=[...e.dataTransfer.files].find(x=>/^video\//.test(x.type)||/\.(mp4|mkv|mov|webm|avi|m4v)$/i.test(x.name));
    if(!f){alert("動画ファイル(MP4など)をドロップしてください。");return}dzPick(f)});
  // a file dropped outside the area must not open in the browser and leave TacLog
  window.addEventListener("dragover",e=>{if(isFile(e))e.preventDefault()});window.addEventListener("drop",e=>{if(isFile(e))e.preventDefault()})})();

/* ---------- analysis ---------- */
let ctl=null,lastResult=null,POVMODE=false,lastCompsBy=null;
function prog(p,text){$("progBox").hidden=false;$("progBar").style.width=Math.round(p*100)+"%";$("progText").textContent=text}
async function buildImage(times,startIdx){
  const c=crop(),th=Math.round(TILE_W*c.sh/c.sw),cellW=LABEL_W+TILE_W;
  const cv=document.createElement("canvas");cv.width=COLS*cellW;cv.height=Math.ceil(times.length/COLS)*th;const x=cv.getContext("2d");
  x.fillStyle="#000";x.fillRect(0,0,cv.width,cv.height);x.font="bold 16px monospace";x.textBaseline="middle";
  for(let i=0;i<times.length;i++){
    if(ctl.signal.aborted)throw{code:"cancelled"};
    await seek(times[i]);const col=i%COLS,row=Math.floor(i/COLS),ox=col*cellW,oy=row*th;
    x.fillStyle="#F2B33D";x.fillRect(ox,oy,LABEL_W-4,th-2);x.fillStyle="#000";x.fillText(String(startIdx+i),ox+4,oy+th/2);
    x.drawImage(video,c.sx,c.sy,c.sw,c.sh,ox+LABEL_W,oy,TILE_W,th-2);
  }
  return await new Promise(r=>cv.toBlob(r,"image/jpeg",0.88));
}
function parseTile(s){const m=String(s||"").trim().match(/^(\d{1,2}|\?)\s*-\s*(\d{1,2}|\?)\s*\|\s*(\d{1,2}:\d{2}|\d{1,2}\.\d{1,2}|S|E|-)$/i);if(!m)return{L:null,R:null,x:null};
  const L=m[1]==="?"?null:Number(m[1]),R=m[2]==="?"?null:Number(m[2]);let x=null;if(/^s$/i.test(m[3]))x="S";else if(/^e$/i.test(m[3])||m[3].includes("."))x="E";else if(m[3]!=="-"){const[a,b]=m[3].split(":");x=Number(a)*60+Number(b)}return{L,R,x}}
async function readTiles(blobs,from,to){
  const prompt="You are reading a VALORANT match video. The images contain tiles cut from the TOP-CENTER of the game screen (team scores and the round timer), sampled at regular intervals. Each tile has a yellow number label on its left. Go through tiles "+from+" to "+to+" in number order ("+(to-from+1)+" tiles total, left-to-right then top-to-bottom, across all images in order) and output one string per tile in this exact format:\n"
   +"'<left score>-<right score>|<state>'\n<state> = the remaining round time as m:ss if a timer is visible; S if the spike (bomb) icon is shown instead of the timer; E if the timer shows seconds with decimals such as 28.11 (the short phase right after a round ends); - if this is not the in-game HUD or it is unreadable. Use ? for a score you cannot read (e.g. '?-?|-').\n"
   +"Reply with only JSON: {\"tiles\":[\"3-2|1:24\",\"3-2|S\",\"?-?|-\"]} containing exactly "+(to-from+1)+" strings.";
  const r=await SAMPLE.json(prompt,{images:blobs,signal:ctl.signal,modelTier:"fast",task:"tiles"});
  const arr=r&&Array.isArray(r.tiles)?r.tiles:[];return arr;
}
const AGENTS=["Astra","Breach","Brimstone","Chamber","Clove","Cypher","Deadlock","Fade","Gekko","Harbor","Hush","Iso","Jett","KAY/O","Killjoy","Miks","Neon","Omen","Phoenix","Raze","Reyna","Sage","Skye","Sova","Tejo","Veto","Viper","Vyse","Waylay","Yoru"];
const agentOf=n=>{const k=String(n||"").toLowerCase().replace(/[^a-z]/g,"");return AGENTS.find(a=>a.toLowerCase().replace(/[^a-z]/g,"")===k)||null};
// Team compositions per map: the portrait bar from 3 moments inside rounds (everyone alive), enlarged, each read separately, then a vote.
// Names must be real agents; a name seen only once out of three is dropped.
// Look-alike portraits at small size (Viper/Vyse, Killjoy/Fade, ...): each portrait is cut out on its own and enlarged,
// the AI gets short descriptions of the look-alikes, 3 moments are voted.
const COMPS_BY_AI=false;
const LOOK="Look-alikes, check carefully (the teal/red background is only the team colour, not part of the agent): Viper = dark hair, a BLACK mask covering nose and mouth; Vyse = WHITE/silver hair, pale, purple-violet metallic; Fade = dark hair with a grey-white streak, bare face, no mask. Chamber = slicked-back hair, GLASSES, moustache, white-gold suit; Clove = short pink/purple hair, butterfly motif; Hush (new duelist, Oct 2026) = LONG light pink/lavender hair, young woman; Cypher = face hidden under a hat and white mask; Miks (controller, 2026) = young man, headphones, music theme. Killjoy = YELLOW jacket, beanie, round glasses; Sage = black hair with blue streak, white-teal outfit. Omen = hooded, faceless, glowing eyes; Harbor = beard, turquoise water bracer. Reyna = purple glowing eyes; Neon = blue hair in two pigtails. Brimstone = grey beard, bald, beret; Deadlock = blonde short hair, white-grey armor.";
async function readCompsFor(segs){
  if(!COMPS_BY_AI)return segs.map(()=>({left:[],right:[]}));   // comps by image matching + the person, never guessed
  const W=video.videoWidth,H=video.videoHeight,out=[],sl=SLOTS||defaultSlots();
  const colsX=sl.cols.map(c=>SX0+c/SW*(SX1-SX0)),half=0.0165*(sl.k||1);
  for(const rs of segs){
    const pick=[0.2,0.5,0.8].map(f=>rs[Math.min(rs.length-1,Math.floor(rs.length*f))]).filter(Boolean);
    if(!pick.length){out.push({left:[],right:[]});continue}
    const P=110,gap=8,cv=document.createElement("canvas");cv.width=10*(P+gap)+60;cv.height=pick.length*(P+24);const x=cv.getContext("2d");x.fillStyle="#000";x.fillRect(0,0,cv.width,cv.height);x.font="bold 14px monospace";x.fillStyle="#F2B33D";
    for(let i=0;i<pick.length;i++){if(ctl.signal.aborted)throw{code:"cancelled"};const r=pick[i];await seek(Math.min(duration-0.5,(r.st??r.start+45)+4));
      const oy=i*(P+24);x.fillStyle="#F2B33D";x.fillText("S"+(i+1),4,oy+P/2);
      colsX.forEach((cx,k)=>{const ox=50+k*(P+gap)+(k>=5?20:0);x.drawImage(video,W*(cx-half),H*SY0,W*half*2,H*(SY1-SY0),ox,oy,P,P);x.fillStyle=k<5?"#3ED8C3":"#FF4655";x.fillText((k<5?"L":"R")+(k%5+1),ox+2,oy+P+14)})}
    const blob=await new Promise(r=>cv.toBlob(r,"image/jpeg",0.92));
    try{const r=await SAMPLE.json("The image shows enlarged agent portraits from the top bar of a VALORANT match, from 3 moments (rows S1..S3) of the SAME match. L1..L5 = the recording team, R1..R5 = the enemy team (the order can differ between rows). Identify every portrait. Use only these names: "+AGENTS.join(", ")+". "+LOOK+" Use \"?\" if unsure. Reply only JSON: {\"rows\":[{\"left\":[\"Jett\",\"?\",\"Sova\",\"Omen\",\"Killjoy\"],\"right\":[...]}]}",{images:[blob],signal:ctl.signal,modelTier:"default",task:"comps"});
      const st=Array.isArray(r.rows)?r.rows:[];const vote=side=>{const c={};st.forEach(x=>[...new Set((x[side]||[]).map(agentOf).filter(Boolean))].forEach(a=>c[a]=(c[a]||0)+1));
        const need=st.length>=2?2:1;return Object.entries(c).filter(([,n])=>n>=need).sort((a,b)=>b[1]-a[1]).map(([a])=>a).slice(0,5)};
      out.push({left:vote("left"),right:vote("right")});
    }catch(e){if(e&&e.code==="cancelled")throw e;out.push({left:[],right:[]})}
  }
  return out;
}
async function readComps(){
  const W=video.videoWidth,H=video.videoHeight,strip=document.createElement("canvas");strip.width=1400;const sh=Math.round(1400*(H*0.11)/W);strip.height=sh*3;const x=strip.getContext("2d");
  const ts=[0.15,0.45,0.75];for(let i=0;i<3;i++){await seek(duration*ts[i]);x.drawImage(video,0,0,W,H*0.11,0,i*sh,1400,sh)}
  const blob=await new Promise(r=>strip.toBlob(r,"image/jpeg",0.9));
  try{const r=await SAMPLE.json("These are three strips from the top of a VALORANT match screen. The top bar shows agent portraits: the player's team on the LEFT of the score and the enemy team on the RIGHT. Identify the agents (English agent names). Reply only JSON: {\"left\":[\"Jett\"],\"right\":[\"Sova\"]} with up to 5 names each; leave a list empty if you are not sure.",{images:[blob],signal:ctl.signal,modelTier:"default",task:"comps"});
    return{left:(r.left||[]).map(String).slice(0,5),right:(r.right||[]).map(String).slice(0,5)}}catch(e){if(e&&e.code==="cancelled")throw e;return{left:[],right:[]}}
}

function firstBuy(r,samples){const it=samples.filter(x=>x.t>=r.start&&typeof x.x==="number");return it.length?it[0].t:r.start+2}
async function gridOf(cells,cw,chh,cols,draw){const cv=document.createElement("canvas");const rows=Math.ceil(cells.length/cols);cv.width=cols*cw;cv.height=rows*chh;const x=cv.getContext("2d");x.fillStyle="#000";x.fillRect(0,0,cv.width,cv.height);x.font="bold 18px monospace";x.textBaseline="top";
  for(let i=0;i<cells.length;i++){if(ctl.signal.aborted)throw{code:"cancelled"};if(!cells[i].loc)await seek(cells[i].t);const ox=(i%cols)*cw,oy=Math.floor(i/cols)*chh;draw(x,ox,oy,cells[i]);x.fillStyle="#F2B33D";x.fillRect(ox,oy,34,24);x.fillStyle="#000";x.fillText(String(i+1),ox+4,oy+3)}
  return await new Promise(r=>cv.toBlob(r,"image/jpeg",0.88))}
async function readSides(cands){
  if(!cands.length)return[];const W=video.videoWidth,H=video.videoHeight;
  const blob=await gridOf(cands,700,60,2,(x,ox,oy)=>x.drawImage(video,0,0,W*0.3,H*0.05,ox+36,oy,664,58));
  try{const r=await SAMPLE.json("Each numbered strip is the top-left corner of a VALORANT screen, where the current location name is shown (e.g. 'Attacker Side Spawn', 'Defender Side Spawn', 'A Site', or Japanese equivalents like アタッカー側スポーン / ディフェンダー側スポーン). For strips 1 to "+cands.length+" in order, output 'attack' if it says attacker side spawn, 'defense' if defender side spawn, otherwise '-'. Reply only JSON: {\"sides\":[\"defense\",\"-\"]}",{images:[blob],signal:ctl.signal,modelTier:"fast",task:"sides"});return Array.isArray(r.sides)?r.sides:[]}catch(e){if(e&&e.code==="cancelled")throw e;return[]}
}
async function readSites(cells){
  const out=[];if(!cells.length)return out;const W=video.videoWidth,H=video.videoHeight;
  for(let i=0;i<cells.length;i+=20){const part=cells.slice(i,i+20);
    const blob=await gridOf(part,260,270,5,(x,ox,oy)=>x.drawImage(video,0,0,W*0.22,H*0.42,ox,oy,260,268));
    try{const r=await SAMPLE.json("Each numbered cell is the top-left of a VALORANT screen shortly after the spike was planted: the minimap (with site letters A, B, maybe C, and a spike/bomb marker) and the current location name above it (e.g. 'B Site'). For cells 1 to "+part.length+" in order, output the site letter where the spike was planted ('A','B' or 'C'), or '-' if you cannot tell. Reply only JSON: {\"sites\":[\"B\",\"-\"]}",{images:[blob],signal:ctl.signal,modelTier:"default",task:"sites"});
      const arr=Array.isArray(r.sites)?r.sites:[];part.forEach((c,k)=>out.push(/^[ABC]$/.test(String(arr[k]))?String(arr[k]):null))}catch(e){if(e&&e.code==="cancelled")throw e;part.forEach(()=>out.push(null))}}
  return out;
}

function roundStartOf(r,samples,next,prev){
  if(r._restart!=null)return r._restart;
  // Every timer reading also shows the score, and the score during a round is always (round number - 1) in total:
  // a reading belongs to THIS round only when its own score adds up to n-1. This keeps a short neighbour round from lending its barrier drop.
  const lo=prev!=null?prev+20:r.start-150,hi=next!=null?next+110:r.start+200;
  const it=samples.filter(x=>x.t>=lo&&x.t<hi&&typeof x.x==="number"&&x.x>30&&x.x<=100&&x.oL!=null&&x.oR!=null&&x.oL+x.oR+1===r.n&&x.oL+"-"+x.oR===r.score);
  if(!it.length)return null;
  const cl=[];it.map(x=>x.t-(100-x.x)).forEach(e=>{const c=cl.find(c=>Math.abs(c.v-e)<=5);if(c){c.n++;c.v=(c.v*(c.n-1)+e)/c.n}else cl.push({v:e,n:1})});
  // the barrier drop most readings agree on (pistol rounds: a 0:45 buy timer read as the round timer gives a lone early cluster). Ties: the earliest.
  cl.sort((a,b)=>b.n-a.n||a.v-b.v);
  return cl[0].v;
}
// Custom games: a round can be restarted (someone died by mistake before it started) or ended by force. A restarted round stays under
// the same score but runs longer: read the timer more often in long rounds and keep the LAST barrier drop as its start.
// A round that ended within ~20 s after the barrier with nobody dead and no plant was ended by force: marked void (left out of the numbers).
async function findRestarts(segs){
  const cells=[];
  segs.forEach(rs=>rs.forEach((r,ri)=>{const nx=rs[ri+1];if(!nx||r.start==null||nx.start==null)return;const len=nx.start-r.start;
    if(len<150)return;for(let t=r.start+10;t<nx.start-4;t+=12)cells.push({r,t})}));
  if(!cells.length)return;
  prog(0.95,"やり直したラウンドがないか確認しています…");
  const res=await readTimes(cells.map(c=>Math.min(duration-0.5,c.t)));
  const by=new Map();cells.forEach((c,k)=>{const x=parseTile(res[k]);if(typeof x.x==="number"&&x.x>30&&x.x<=100&&x.L!=null&&x.R!=null&&x.L+"-"+x.R===c.r.score){(by.get(c.r)||by.set(c.r,[]).get(c.r)).push(c.t-(100-x.x))}});
  by.forEach((est,r)=>{est.sort((a,b)=>a-b);const cl=[];est.forEach(e=>{const c=cl.find(c=>Math.abs(c.v-e)<=5);if(c){c.n++;c.v=(c.v+e)/2}else cl.push({v:e,n:1})});
    const good=cl.filter(c=>c.n>=2);if(good.length>=2&&good[good.length-1].n>=3&&good[good.length-1].v-good[0].v<130){r._restart=good[good.length-1].v;r.restarted=true}});
}
function markVoid(segs){
  segs.forEach(rs=>rs.forEach((r,ri)=>{const nx=rs[ri+1];if(!nx)return;
    if(r._st==null&&r.st==null)return;   // start not known: do not guess (a late-noticed score change also makes a round look short)
    const st=r._st??r.st;
    const alv=Array.isArray(r.alv)?r.alv:null;if(!alv)return;const deaths=alv.length>1;
    if(nx.start-st<20&&!deaths&&!r.planted){r.void=true}}));
}
// First kill without AI: each agent portrait in the top bar loses its detail when that player dies.
// Measure the texture of the 10 portrait boxes and find the first moment either side drops below 5 alive.
// The top bar (agent portraits) is read as one strip; each column gets a "detail" score. A dead player's portrait turns grey and flat.
// Portrait positions and the alive/dead line are calibrated per video (resolution, stretched 4:3, HUD differences), falling back to 1080p defaults.
const SX0=0.08,SX1=0.92,SY0=0.004,SY1=0.072,SW=700,SH=44;
const stripCv=document.createElement("canvas");stripCv.width=SW;stripCv.height=SH;const stripX=stripCv.getContext("2d",{willReadFrequently:true});
const DEF_L=[0.2427,0.277,0.310,0.3458,0.3797],DEF_R=[0.6208,0.6557,0.6896,0.7234,0.7573];
const toCol=f=>Math.round((f-SX0)/(SX1-SX0)*SW);
let SLOTS=null; // {cols:[10 column centers], hw, thr:[10]}
function profile(){
  const W=video.videoWidth,H=video.videoHeight;
  stripX.drawImage(video,W*SX0,H*SY0,W*(SX1-SX0),H*(SY1-SY0),0,0,SW,SH);
  const d=stripX.getImageData(0,0,SW,SH).data,lum=new Float32Array(SW*SH),out=new Float32Array(SW);
  for(let i=0;i<lum.length;i++)lum[i]=(d[i*4]+d[i*4+1]+d[i*4+2])/3;
  for(let y=0;y<SH-1;y++)for(let x=0;x<SW-1;x++){const i=y*SW+x;out[x]+=Math.abs(lum[i+1]-lum[i])+Math.abs(lum[i+SW]-lum[i])}
  for(let x=0;x<SW;x++)out[x]/=SH;return out;
}
const slotVal=(p,c,hw)=>{let s=0,n=0;for(let x=Math.max(0,c-hw);x<=Math.min(SW-1,c+hw);x++){s+=p[x];n++}return n?s/n:0};
function defaultSlots(){return{cols:DEF_L.concat(DEF_R).map(toCol),hw:7,thr:null}}
function withThr(sl,A,E){
  const all=A.concat(E);
  // alive/dead line per slot: halfway between "everyone alive" and the lowest values seen at round ends
  let thr=sl.cols.map(c=>{const av=A.map(p=>slotVal(p,c,sl.hw)).sort((a,b)=>a-b),ev=all.map(p=>slotVal(p,c,sl.hw)).sort((a,b)=>a-b);
    if(!av.length)return null;const hi=av[Math.floor(av.length/2)],lo=ev[Math.floor(ev.length*0.1)];return hi-lo>hi*0.18?(hi+lo)/2:null});
  const known=thr.filter(x=>x!=null);const fb=known.length?known.reduce((a,b)=>a+b)/known.length:null;
  return{...sl,thr:thr.map(x=>x!=null?x:fb)};
}
// how well a slot layout works: share of "everyone alive" frames read as 5v5, and of round-end frames with someone dead
function score(sl,A,E){if(!sl.thr||sl.thr[0]==null)return 0;const cnt=p=>{const r=[0,0];sl.cols.forEach((c,i)=>{if(slotVal(p,c,sl.hw)>sl.thr[i])r[i<5?0:1]++});return r};
  const a=A.filter(p=>{const r=cnt(p);return r[0]===5&&r[1]===5}).length/Math.max(1,A.length),e=E.filter(p=>{const r=cnt(p);return r[0]<5||r[1]<5}).length/Math.max(1,E.length);return a*0.7+e*0.3}
async function calibrate(aliveTimes,endTimes){
  const P=async ts=>{const out=[];for(const t of ts){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t);out.push(profile())}return out};
  const A=await P(aliveTimes),E=await P(endTimes);
  let best=withThr(defaultSlots(),A,E),bs=score(best,A,E);
  if(bs<0.9&&A.length>=3&&E.length>=3){  // the usual 1080p layout does not fit well (other resolution / stretched 4:3 / HUD scale): try wider and narrower layouts
    for(let k=0.8;k<=1.6;k+=0.025){
      const fr=DEF_L.concat(DEF_R).map(f=>0.5+(f-0.5)*k);if(fr[0]<SX0+0.005||fr[9]>SX1-0.005)continue;
      const c=withThr({cols:fr.map(toCol),hw:Math.max(4,Math.round(7*k)),k,auto:true},A,E),cs=score(c,A,E);
      if(cs>bs+0.02){best=c;bs=cs}
    }
  }
  best.score=bs;SLOTS=best;return best;
}
function aliveNow(){
  const sl=SLOTS||defaultSlots(),p=profile(),r=[0,0];
  sl.cols.forEach((c,i)=>{const v=slotVal(p,c,sl.hw),thr=sl.thr&&sl.thr[i]!=null?sl.thr[i]:null;if(thr==null?false:v>thr)r[i<5?0:1]++});
  return r;
}
// A flash over the top bar (abilities, explosions) can make a portrait look grey for a moment. Look 3 times over half a second
// and take the middle value for each team, so a passing flash does not count as a death.
async function aliveSteady(t){
  const a=[];for(const d of [0,0.25,0.5]){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t+d);a.push(aliveNow())}
  const mid=k=>a.map(x=>x[k]).sort((x,y)=>x-y)[1];return[mid(0),mid(1)];
}
// Rounds whose timer was not read in the first pass: read it again a few times where the round should be starting (cheap),
// so every round gets its exact barrier drop.
async function findStarts(segs,samples){
  const cells=[];
  segs.forEach(rs=>rs.forEach((r,ri)=>{const nx=rs[ri+1],pv=rs[ri-1];if(r.start==null||r._restart!=null)return;
    if(roundStartOf(r,samples,nx?nx.start:null,pv?pv.start:null)!=null)return;
    // look from shortly after the previous round began up to a while after the next score change (the change itself may be placed early or late)
    const from=Math.max(pv?pv.start+25:r.start-60,r.start-90),to=nx?Math.min(nx.start+90,r.start+220):r.start+130;
    for(let t=from;t<=to;t+=5){if(t>0&&t<duration-0.5)cells.push({r,t})}}));
  if(!cells.length)return;
  prog(0.95,"ラウンドの始まりを確認しています…");
  const res=await readTimes(cells.map(c=>c.t));
  const by=new Map();cells.forEach((c,k)=>{const x=parseTile(res[k]);if(typeof x.x==="number"&&x.x>30&&x.x<=100&&x.L!=null&&x.R!=null&&x.L+"-"+x.R===c.r.score)(by.get(c.r)||by.set(c.r,[]).get(c.r)).push(c.t-(100-x.x))});
  by.forEach((est,r)=>{const cl=[];est.forEach(e=>{const c=cl.find(c=>Math.abs(c.v-e)<=5);if(c){c.n++;c.v=(c.v*(c.n-1)+e)/c.n}else cl.push({v:e,n:1})});
    cl.sort((a,b)=>b.n-a.n||a.v-b.v);if(cl[0].n>=2||cl.length===1)r._restart=cl[0].v});
  // still missing: look between the neighbours' barrier drops (they are known exactly by now)
  const near=[];
  segs.forEach(rs=>{const sv=rs.map((r,ri)=>r._restart!=null?r._restart:roundStartOf(r,samples,rs[ri+1]?rs[ri+1].start:null,rs[ri-1]?rs[ri-1].start:null));
    rs.forEach((r,ri)=>{if(sv[ri]!=null)return;const a=ri>0?sv[ri-1]:null,b=ri<rs.length-1?sv[ri+1]:null;if(a==null&&b==null)return;
      const from=a!=null?a+45:b-260,to=b!=null?b-28:a+260;for(let t=Math.max(0,from);t<=to&&t<duration-0.5;t+=4)near.push({r,t})})});
  if(near.length){const res2=await readTimes(near.map(c=>c.t));const by2=new Map();
    near.forEach((c,k)=>{const x=parseTile(res2[k]);if(typeof x.x==="number"&&x.x>30&&x.x<=100&&x.L!=null&&x.R!=null&&x.L+"-"+x.R===c.r.score)(by2.get(c.r)||by2.set(c.r,[]).get(c.r)).push(c.t-(100-x.x))});
    by2.forEach((est,r)=>{const cl=[];est.forEach(e=>{const c=cl.find(c=>Math.abs(c.v-e)<=5);if(c){c.n++;c.v=(c.v*(c.n-1)+e)/c.n}else cl.push({v:e,n:1})});
      cl.sort((a,b)=>b.n-a.n||a.v-b.v);if(cl[0].n>=2)r._restart=cl[0].v})}
  // still missing, with both neighbours known: between "previous barrier + 100 s" (its round timer is over by then) and
  // "next barrier - 30 s" (its buy phase), any round timer on screen can only be this round's. Read every 2 s there.
  // The score is only used to throw out a reading that clearly belongs elsewhere (total must be round number - 1).
  const far=[];
  segs.forEach(rs=>{const sv=rs.map((r,ri)=>r._restart!=null?r._restart:roundStartOf(r,samples,rs[ri+1]?rs[ri+1].start:null,rs[ri-1]?rs[ri-1].start:null));
    rs.forEach((r,ri)=>{if(sv[ri]!=null||ri===0||ri===rs.length-1)return;const a=sv[ri-1],b=sv[ri+1];if(a==null||b==null||b-a<140)return;
      for(let t=a+100;t<=b-30&&t<duration-0.5;t+=2)far.push({r,t,a,b})})});
  if(far.length){prog(0.95,"見つからなかったラウンドの始まりを探しています…");const res3=await readTimes(far.map(c=>c.t));const by3=new Map();
    far.forEach((c,k)=>{const x=parseTile(res3[k]);if(typeof x.x!=="number"||x.x<=30||x.x>100)return;if(x.L!=null&&x.R!=null&&x.L+x.R+1!==c.r.n)return;
      const v=c.t-(100-x.x);if(v>c.a+37&&v<c.b-60)(by3.get(c.r)||by3.set(c.r,[]).get(c.r)).push(v)});
    by3.forEach((est,r)=>{const cl=[];est.forEach(e=>{const c=cl.find(c=>Math.abs(c.v-e)<=5);if(c){c.n++;c.v=(c.v*(c.n-1)+e)/c.n}else cl.push({v:e,n:1})});
      cl.sort((a,b)=>b.n-a.n||a.v-b.v);if(cl[0].n>=2&&(!cl[1]||cl[0].n>cl[1].n)){r._restart=cl[0].v;r._stHow="between"}})}
  // safety net: two rounds of a map can never share a barrier drop. If they do, the start is unknown for both (no guessing).
  segs.forEach(rs=>{const st=rs.map((r,ri)=>({r,v:r._restart!=null?r._restart:roundStartOf(r,samples,rs[ri+1]?rs[ri+1].start:null,rs[ri-1]?rs[ri-1].start:null)}));
    for(let i=1;i<st.length;i++){const a=st[i-1],b=st[i];if(a.v!=null&&b.v!=null&&b.v-a.v<25){a.r._noStart=true;b.r._noStart=true}}});
}
// ---------- kill feed (top right), read from the pixels ----------
// Each kill is one line: the killer part is teal (recording team) or red (enemy), the victim part the other colour.
// Lines stack downwards (newest at the bottom) and disappear from the top after a few seconds.
const FD={x:0.68,y:0.035,w:0.32,h:0.22},FW=614,FH=238;
const feedCv=document.createElement("canvas");feedCv.width=FW;feedCv.height=FH;const feedX=feedCv.getContext("2d",{willReadFrequently:true});
function feedNow(){
  const W=video.videoWidth,H=video.videoHeight;feedX.drawImage(video,W*FD.x,H*FD.y,W*FD.w,H*FD.h,0,0,FW,FH);
  const d=feedX.getImageData(0,0,FW,FH).data,T=new Uint8Array(FW*FH),Rd=new Uint8Array(FW*FH),tc=new Uint16Array(FH),rc=new Uint16Array(FH);
  for(let y=0;y<FH;y++)for(let x=0;x<FW;x++){const i=y*FW+x,r=d[i*4],g=d[i*4+1],b=d[i*4+2];
    if(g>r+35&&b>r+15&&g>95){T[i]=1;tc[y]++}else if(r>110&&r>g+60&&r>b+50){Rd[i]=1;rc[y]++}}
  const rows=[];let y=0;
  while(y<FH){
    if(tc[y]>=FW*0.08&&rc[y]>=FW*0.08){const y0b=y;while(y<FH&&tc[y]>=FW*0.05&&rc[y]>=FW*0.05)y++;
      // two lines touching (no gap between them) are one tall band: cut it into lines of the normal height (~39 px apart)
      const parts=Math.max(1,Math.round((y-y0b)/39));
      for(let q=0;q<parts;q++){const y0=Math.round(y0b+(y-y0b)*q/parts),y1=Math.round(y0b+(y-y0b)*(q+1)/parts),n=y1-y0;
      if(n>=26){   // a whole line (a line sliding in or out is thinner: seen at the next look)
        let st=0,sr=0,ct=0,cr=0;const colT=new Uint8Array(FW),colR=new Uint8Array(FW);
        for(let x=0;x<FW;x++){let a=0,b=0;for(let yy=y0;yy<y1;yy++){a+=T[yy*FW+x];b+=Rd[yy*FW+x]}
          if(a>=n*0.5){st+=x;ct++;colT[x]=1}if(b>=n*0.5){sr+=x;cr++;colR[x]=1}}
        // Read the line from its right end: the victim part is the right-most block of one colour (it reaches the right part of
        // the feed), the killer part is the block of the other colour just left of it. Colour elsewhere on screen (sky, smoke,
        // a red wall) is ignored, and a line always sits below the top-bar faces (y >= 45 of 238).
        if(y0>=45){
          const blocks=(col,c)=>{const out=[];let s0=-1,last=-1;for(let x=0;x<FW;x++){if(col[x]){if(s0<0)s0=x;else if(x-last>12){out.push({c,a:s0,b:last});s0=x}last=x}}if(s0>=0)out.push({c,a:s0,b:last});return out.filter(k=>k.b-k.a>=6)};
          // pieces of one colour separated by white name text or icons belong together when no other colour lies between them
          const raw=blocks(colT,"T").concat(blocks(colR,"R")).sort((p,q)=>p.a-q.a),m=[];
          raw.forEach(k=>{const l=m[m.length-1];if(l&&l.c===k.c&&k.a-l.b<=90)l.b=Math.max(l.b,k.b);else m.push({...k})});
          const all=m.filter(k=>k.b-k.a>=40).sort((p,q)=>q.b-p.b);
          // victim block + the other colour right before it = one line. If colour from the background makes a longer chain
          // (red | teal | red), prefer the pair whose victim part stops before the screen edge (a line ends with the victim's face).
          const pairs=[];all.forEach(v=>{if(v.b<FW*0.55)return;const k=all.find(k=>k.c!==v.c&&k.b<=v.a+20&&k.b>=v.a-20);if(k)pairs.push({v,k})});
          const pick=pairs.find(p=>p.v.b<FW-5)||pairs[0];
          if(pick)rows.push({y0,y1,team:pick.k.c==="T"?"us":"them",split:pick.v.a})
        }
      }}
    }else y++;
  }
  return rows;
}
// new lines = what is left after the old ones that are still there (the oldest may have gone from the top)
function feedNew(P,C){const same=(a,b)=>a.team===b.team&&Math.abs(a.split-b.split)<=6;
  // longest common run in order (old lines keep their order; one line missed in either look is skipped)
  const m=P.length,n=C.length,D=Array.from({length:m+1},()=>new Array(n+1).fill(0));
  for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--)D[i][j]=same(P[i],C[j])?D[i+1][j+1]+1:Math.max(D[i+1][j],D[i][j+1]);
  let i=0,j=0,last=-1;while(i<m&&j<n){if(same(P[i],C[j])){last=j;i++;j++}else if(D[i+1][j]>=D[i][j+1])i++;else j++}
  return C.slice(last+1)}
// best matching of the faces now in the top bar to the faces at the start of the round (one face per player); returns who is gone
function faceAssign(F,T,cand,slots){
  let best=-1e9,bestGone=null,second=-1e9;const perm=(rest,i,used,sum)=>{
    if(i===slots.length){const gone=cand.filter(c=>!used.includes(c)),key=gone.join(",");
      if(sum>best){if(bestGone&&bestGone.join(",")!==key)second=Math.max(second,best);best=sum;bestGone=gone}else if(bestGone&&key!==bestGone.join(","))second=Math.max(second,sum);return}
    for(const c of rest)perm(rest.filter(x=>x!==c),i+1,used.concat(c),sum+dotv(F[slots[i]],T[c]))};
  perm(cand,0,[],0);return{gone:bestGone||[],margin:second>-1e9?best-second:9};
}
async function readFeed(segs,jobs){
  let done=0;
  for(const j of jobs){
    prog(0.95,"キルログを読み取っています… ("+(++done)+"/"+jobs.length+"ラウンド)");
    const r=segs[j.si][j.ri],base=r._st!=null?r._st:j.st,from=Math.max(0,base-12);   // first look in the buy phase (nobody can die yet), so even a kill right at the barrier counts
    const end=Math.min(r._next!=null?r._next-1:base+145,base+145,duration-0.3);
    let P=null,T=null;const kills=[],alive={us:[0,1,2,3,4],them:[5,6,7,8,9]};
    const faces=()=>[...Array(10).keys()].map(i=>nv(slotVec(i)));
    // a line stays on screen for several seconds, so a look every 2 s never misses one
    let dead={us:0,them:0};
    for(let t=from;t<=end;t+=2){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t);const C=feedNow();
      if(P===null){P=C;T=faces();continue}   // first look (buy phase): old lines belong to the previous round; everyone's face is in the top bar
      const nw=feedNew(P,C);
      // the line appeared since the last look: find the moment to 0.5 s (two looks back: 1 s, then 0.5 s)
      if(nw.length){let at=t;const seen=async b=>{await seek(b);return feedNew(P,feedNow()).length>=nw.length};
        if(await seen(t-1)){at=t-1;if(await seen(t-1.5))at=t-1.5}else if(await seen(t-0.5))at=t-0.5;
        await seek(t);const F=faces();
        const add=nw.map(x=>({t:Math.round((at-base)*4)/4,team:x.team,at,y0:x.y0,y1:x.y1,frame:t,row:C.indexOf(x),vicSlot:null}));
        // who died: the dead player's face leaves the top bar and the others close up toward the middle.
        // Match the remaining faces with this round's own faces from the buy phase: the face that is missing is the victim.
        for(const vt of ["us","them"]){const ls=add.filter(k=>(k.team==="us"?"them":"us")===vt);if(!ls.length)continue;
          const cand=alive[vt],left=cand.length-ls.length;if(left<0)continue;
          const slots=vt==="us"?[...Array(left).keys()].map(q=>4-q):[...Array(left).keys()].map(q=>5+q);
          const res=faceAssign(F,T,cand,slots);alive[vt]=cand.filter(c=>!res.gone.includes(c));
          if(ls.length===1&&res.gone.length===1&&res.margin>=0.08)ls[0].vicSlot=res.gone[0];
          else if(res.margin>=0.08)ls.forEach(k=>k.vicSet=res.gone)}
        add.forEach(k=>{kills.push(k);dead[k.team==="us"?"them":"us"]++})}
      P=C;
      // one team wiped out: the round is over. The count alone can be one too high (a line seen twice is only removed later),
      // so also check the top bar: the wiped team's last face (next to the score) must be gone.
      if(dead.us>=5||dead.them>=5){const side=dead.us>=5?"us":"them",slot=side==="us"?4:5,F=faces(),own=side==="us"?[0,1,2,3,4]:[5,6,7,8,9];
        if(Math.max(...own.map(c=>dotv(F[slot],T[c])))<0.45)break}
    }
    // deaths per team from the kill feed (killer teal = an enemy died)
    const alv=[[0,5,5]];let u=5,e=5;
    kills.forEach(k=>{if(k.team==="us")e=Math.max(0,e-1);else u=Math.max(0,u-1);alv.push([Math.max(0,Math.round(k.t)),u,e])});
    r._feed={kills,alv,base,est:j.est};
    const f=kills[0];r.fk=f?f.team:null;r.fkT=f?f.frame:null;r._fkRow=f?{y0:f.y0,y1:f.y1}:null;r.fkFrom="feed";
  }
}
async function readFirstKills(segs,samples){
  const jobs=[];
  // exact barrier drops first (all rounds), then each round ends where the next one's buy phase begins at the latest
  segs.forEach(rs=>rs.forEach((r,ri)=>{if(r._noStart)return;const st=roundStartOf(r,samples,rs[ri+1]?rs[ri+1].start:null,rs[ri-1]?rs[ri-1].start:null);if(st!=null)r._st=st}));
  segs.forEach(rs=>rs.forEach((r,ri)=>{const nx=rs[ri+1];r._next=!nx?null:nx._st!=null?nx._st-30:nx.start!=null?nx.start+25:null}));
  segs.forEach((rs,si)=>rs.forEach((r,ri)=>{const next=r._next;if(r._noStart)return;let st=r._st!=null?r._st:null;
    // no timer was read for this round: the first kill can still be found from an estimated start (score change + end of round + buy phase).
    // Only for the first kill; ability / ult numbers keep using the exact barrier time, so the buy phase is never counted there.
    if(st==null&&r.start!=null)st=r.start+(r.n===1||r.n===13?45:37);
    if(st==null)return;
    jobs.push({si,ri,st,est:r._st==null,end:Math.min(st+75,r.plantAt!=null?r.plantAt+40:Infinity,next??Infinity,duration-0.3)})}));
  if(!jobs.length)return;
  prog(0.95,"ファーストキルの読み取りを準備しています…");
  const aliveT=jobs.slice(0,14).map(j=>j.st+3),endT=samples.filter(x=>x.x==="E").map(x=>x.t).slice(0,14);
  if(endT.length<3)jobs.slice(0,14).forEach(j=>endT.push(Math.max(j.st+3,j.end-2)));
  await calibrate(aliveT,endT);
  // 1) the kill feed: every kill is a coloured line (green = killer on the recording team, red = enemy), newest at the bottom.
  //    Read on this PC from the pixels (no AI): the first line of the round is the first kill, in the right order even for trades.
  await readFeed(segs,jobs);
  // 2) a map where the kill feed showed nothing at all (e.g. colour-blind mode changes the colours): fall back to the portraits
  const feedMaps=new Set(jobs.filter(j=>segs[j.si][j.ri]._feed&&segs[j.si][j.ri]._feed.kills.length).map(j=>j.si));
  const portraitJobs=jobs.filter(j=>!feedMaps.has(j.si));
  let done=0;
  for(const j of portraitJobs){
    prog(0.95,"ファーストキルを読み取っています… ("+(++done)+"/"+jobs.length+"ラウンド)");
    // Only a few frames per round: confirm everyone is alive at the start, then jump (binary search) to the moment the first player dies, then skip to the next round.
    let ok=null,fk=null,fkT=null;const memo={};
    const at=async(t)=>{if(memo[t])return memo[t];if(ctl.signal.aborted)throw{code:"cancelled"};return memo[t]=await aliveSteady(t)};
    const dead=async(t)=>{const a=await at(t);if(a[0]===0&&a[1]===0)return false;return a[0]<5||a[1]<5};   // 0v0 = no portraits on screen, not a death
    const tries=j.est?[2,8,14,-6,20,26,-12,32,38,44]:[2,5,0,8,11,14,17,20];   // an estimated start can be further off
    for(const d of tries){const t=Math.ceil(j.st+d);if(t>j.end||t<0)continue;const a=await at(t);if(a[0]===5&&a[1]===5){ok=t;break}} // round start can be a few seconds off
    // never saw 5v5 (portraits hard to read at that moment): nobody can die before the barrier drops, so start from there anyway,
    // but only trust a death that is still there 1-2 seconds later
    let strict=false;if(ok==null&&!j.est){ok=Math.ceil(j.st);strict=true}
    if(ok!=null){
      // find any moment with someone dead (near the end of the round first; step back in case the next round already started)
      let hi=null;
      for(let t=Math.floor(j.end);t>ok;t-=8){if(await dead(t)&&await dead(t-1>ok?t-1:t)){hi=t;break}}
      if(hi!=null){
        let lo=ok;                                   // lo: everyone alive, hi: someone dead
        while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(await dead(mid)&&(!strict||await dead(mid+2)))hi=mid;else lo=mid}
        if(hi+1<=j.end&&!(await dead(hi+1))){/* flicker: keep the result anyway, it is the best guess */}
        const a=await at(hi);fk=a[0]<5&&a[1]<5?"tie":a[1]<5?"us":"them";fkT=hi;
        // both teams lost someone within the same second (a trade): look every 0.1 s to see whose portrait went grey first
        if(fk==="tie"){let first=null;for(let k=1;k<=10&&!first;k++){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(hi-1+k*0.1);const b=aliveNow();
          if(b[1]<5&&b[0]===5)first="us";else if(b[0]<5&&b[1]===5)first="them"}
          if(first){fk=first;fkT=hi}}
      }
    }
    const r=segs[j.si][j.ri];r.fk=fk;r.fkT=fkT;
  }
  await settleTies(segs);
  try{await libComps(segs,lastCompsBy||[])}catch(e){if(e&&e.code==="cancelled")throw e}
  await askComps(segs,lastCompsBy||[]);
  const named=await readFeedNames(segs);
  // rounds without the kill feed (fallback maps): the old one-picture reader
  if(!named||segs.some(rs=>rs.some(r=>!r._feed&&r.fkT!=null))){segs.forEach(rs=>rs.forEach(r=>{if(r._feed)r.fkT=null}));await readFirstKillers(segs)}
  segs.forEach(rs=>rs.forEach(r=>{delete r.fkT}));
}

// ---------- who got each kill: player NAMES are text (easy to read), agent faces are not ----------
// Every kill-feed line of the map is read once (name + agent on both sides). A player keeps the same agent all map, so each
// name collects many votes for its agent; the clear winner (one agent per player, only agents of that team) decides.
// A single misread face can no longer leave a round unknown or wrong.
let TRAIN_NAMES=[];
function normName(n){return String(n||"").replace(/^[^|｜]{0,8}[|｜]\s*/,"").replace(/[\s.…]+$/g,"").replace(/\s+/g,"").toLowerCase().slice(0,24)}
function nameSim(a,b){if(!a||!b)return 0;if(a===b)return 1;const m=a.length,n=b.length;if(Math.min(m,n)>=4&&(a.startsWith(b)||b.startsWith(a)))return 0.9;
  const d=Array.from({length:m+1},(_,i)=>i);for(let j=1;j<=n;j++){let pv=d[0];d[0]=j;for(let i=1;i<=m;i++){const t=d[i];d[i]=Math.min(d[i]+1,d[i-1]+1,pv+(a[i-1]===b[j-1]?0:1));pv=t}}return 1-d[m]/Math.max(m,n)}
async function readFeedNames(segs){
  const W=video.videoWidth,H=video.videoHeight,cells=[];
  segs.forEach((rs,si)=>rs.forEach((r,ri)=>{if(r._feed)r._feed.kills.forEach((k,ki)=>cells.push({si,ri,ki,k,t:Math.min(duration-0.2,k.frame)}))}));
  if(!cells.length)return false;
  const CW=700,CH=52,DW=660;
  // the answer is keyed by strip number, so one skipped strip can no longer shift every answer after it
  const readBatch=async(part)=>{
    const blob=await gridOf(part,CW,CH,2,(x,ox,oy,c)=>{const k=c.k,y0=H*(FD.y+Math.max(0,k.y0-3)/FH*FD.h),hh=H*((k.y1-k.y0+6)/FH*FD.h);
      x.drawImage(video,W*FD.x,y0,W*FD.w,hh,ox+38,oy+2,DW,Math.min(CH-4,Math.round(DW*hh/(W*FD.w))))});
    const cs=(lastCompsBy&&lastCompsBy[part[0].si])||{left:[],right:[]};
    const want=part.map((c,k)=>(k+1)+":"+(c.k.team==="us"?"green":"red")).join(", ");
    try{const r=await SAMPLE.json("Each numbered strip is ONE kill feed line of VALORANT: killer agent portrait, killer PLAYER NAME, weapon, victim PLAYER NAME, victim agent portrait. Killer colour per strip: "+want+" (green = killer on the player's team, red = enemy). "+
      (cs.left.length&&cs.right.length?"Agents in the match: green team = "+cs.left.join(", ")+"; red team = "+cs.right.join(", ")+". ":"")+LOOK+
      " For EVERY strip number 1-"+part.length+" give \"killerName>killerAgent>victimName>victimAgent\". Copy the player names exactly as written (any script). Use ? only for a part you cannot read. Reply only JSON keyed by strip number: {\"1\":\"...\",\"2\":\"...\"}",{images:[blob],signal:ctl.signal,modelTier:"default",task:"feednames"});
      part.forEach((c,k)=>{const raw=r&&(r[String(k+1)]!=null?r[String(k+1)]:Array.isArray(r.k)?r.k[k]:null);if(raw==null)return;
        const f=String(raw).split(">").map(x=>String(x||"").trim());c.kn=normName(f[0]);c.ka=agentOf(f[1]);c.vn=normName(f[2]);c.va=agentOf(f[3])});
    }catch(e){if(e&&e.code==="cancelled")throw e}
  };
  for(let i=0;i<cells.length;i+=20){
    prog(0.96,"キルログの名前を読み取っています… ("+Math.min(cells.length,i+20)+"/"+cells.length+")");
    await readBatch(cells.slice(i,i+20));
  }
  // lines that came back unread (no killer name): read again in small groups
  const again=cells.filter(c=>!c.kn||c.kn==="?");
  for(let i=0;i<again.length;i+=6){prog(0.965,"読めなかった行を読み直しています… ("+Math.min(again.length,i+6)+"/"+again.length+")");await readBatch(again.slice(i,i+6))}
  // per map and team: merge spellings of the same name, then vote name -> agent
  segs.forEach((rs,si)=>{
    const cs=(lastCompsBy&&lastCompsBy[si])||{left:[],right:[]};
    const teams={us:[],them:[]};   // [{name, votes:{agent:n}, n}]
    const add=(team,name,agent)=>{if(!name||name==="?")return null;const L=teams[team];let e=L.find(x=>nameSim(x.name,name)>=0.75);if(!e){e={name,votes:{},n:0};L.push(e)}e.n++;
      const ok=team==="us"?cs.left:cs.right;if(agent&&(!ok.length||ok.includes(agent)))e.votes[agent]=(e.votes[agent]||0)+1;return e};
    const mine=cells.filter(c=>c.si===si);
    const slotAgent=i=>i==null?null:(i<5?cs.left[i]:cs.right[i-5])||null;
    mine.forEach(c=>{const kt=c.k.team,vt=kt==="us"?"them":"us";c.ke=add(kt,c.kn,c.ka);c.ve=add(vt,c.vn,c.va);
      c.vs=slotAgent(c.k.vicSlot);if(c.vs&&c.ve){c.ve.votes[c.vs]=(c.ve.votes[c.vs]||0)+3}});
    for(const team of ["us","them"]){
      // one agent per player and one player per agent: strongest votes first
      const pairs=[];teams[team].forEach(e=>Object.entries(e.votes).forEach(([a,v])=>pairs.push({e,a,v,share:v/Math.max(1,Object.values(e.votes).reduce((x,y)=>x+y,0))})));
      pairs.sort((a,b)=>b.v-a.v||b.share-a.share);const usedA=new Set();
      pairs.forEach(p=>{if(p.e.agent||usedA.has(p.a))return;if(p.v>=2&&p.share>=0.5||p.v>=1&&p.share===1&&p.e.n<=2){p.e.agent=p.a;usedA.add(p.a)}});
      // names seen often enough to be real players (one-off misspellings are left out)
      const real=teams[team].filter(e=>e.n>=2),ok=(team==="us"?cs.left:cs.right).filter(Boolean);
      // still undecided: the strongest remaining vote among free agents
      real.filter(e=>!e.agent).sort((a,b)=>b.n-a.n).forEach(e=>{const o=Object.entries(e.votes).filter(([a])=>!usedA.has(a)).sort((a,b)=>b[1]-a[1]);
        if(o.length&&(!o[1]||o[0][1]>o[1][1])){e.agent=o[0][0];usedA.add(o[0][0])}});
      // exactly one player and one agent left over: they belong together
      const freeE=real.filter(e=>!e.agent),freeA=ok.filter(a=>!usedA.has(a));
      if(freeE.length===1&&freeA.length===1&&real.length===ok.length){freeE[0].agent=freeA[0];usedA.add(freeA[0])}
      // four players of the team already known: the one agent left belongs to the remaining player (the most frequent unknown name
      // that is not just a misspelling of a known one), e.g. someone who got kills but never died this map
      else{const decided=teams[team].filter(e=>e.agent),fa=ok.filter(a=>!usedA.has(a));
        if(fa.length===1&&new Set(decided.map(e=>e.agent)).size===ok.length-1){
          const rest=teams[team].filter(e=>!e.agent&&!decided.some(d=>nameSim(d.name,e.name)>=0.6)).sort((a,b)=>b.n-a.n);
          if(rest.length&&(rest.length===1||rest[0].n>rest[1].n)){rest[0].agent=fa[0];usedA.add(fa[0])}}}
      // a misspelt copy of a decided name follows it
      teams[team].filter(e=>!e.agent).forEach(e=>{const m=real.filter(x=>x.agent).sort((a,b)=>nameSim(b.name,e.name)-nameSim(a.name,e.name))[0];if(m&&nameSim(m.name,e.name)>=0.6)e.agent=m.agent});
      TRAIN_NAMES[si]=TRAIN_NAMES[si]||{};TRAIN_NAMES[si][team]=teams[team].map(e=>({name:e.name,n:e.n,votes:e.votes,agent:e.agent||null}));
    }
    mine.forEach(c=>{const r=rs[c.ri],kill=r._feed.kills[c.ki];kill.by=c.ke&&c.ke.agent||null;kill.vic=(c.ve&&c.ve.agent)||c.vs||null;kill.vKey=c.ve?(c.k.team==="us"?"them":"us")+":"+c.ve.name:null;kill.read=[c.kn,c.ka,c.vn,c.va].map(x=>x||"?").join(">")});
    // the victim's player name is checked against the whole map (dozens of votes), so it decides who died; the face check is
    // only used when the name could not be read (a face match can go wrong when the recording player dies and the view changes).
    // A player dies once per round: the same victim name again in the same round is the same line counted twice -> dropped,
    // and the alive counts are rebuilt from the cleaned list.
    rs.forEach(r=>{if(!r._feed)return;const seen=new Set();
      r._feed.kills=r._feed.kills.filter(k=>{if(!k.vKey)return true;if(seen.has(k.vKey))return false;seen.add(k.vKey);return true});
      const alv=[[0,5,5]];let u=5,e=5;r._feed.kills.forEach(k=>{if(k.team==="us")e=Math.max(0,e-1);else u=Math.max(0,u-1);alv.push([Math.max(0,Math.round(k.t)),u,e])});r._feed.alv=alv});
    rs.forEach(r=>{if(!r._feed)return;const f=r._feed.kills[0];if(!f)return;r.fkBy=f.by||null;r.fkVictim=f.vic||null});
  });
  return true;
}
async function readFirstKillers(segs){
  // Only the name of whoever got the first kill. Which team got it is already known from the portraits (free), so the AI is told which colour to look for
  // and answers with just a name per cell (short answers = cheaper).
  const W=video.videoWidth,H=video.videoHeight,cells=[];
  segs.forEach((rs,si)=>rs.forEach((r,ri)=>{if(r.fkT!=null)cells.push({si,ri,t:Math.min(duration-0.2,r.fkT)})}));
  const BAD=/^(unknown|unk|\?+|-+|不明|none|n\/a)$/i;
  for(let i=0;i<cells.length;i+=16){
    const part=cells.slice(i,i+16);
    const blob=await gridOf(part,440,176,2,(x,ox,oy,c)=>{const r0=segs[c.si][c.ri],rw=r0._fkRow;
      if(rw){const y0=H*(FD.y+Math.max(0,rw.y0-3)/FH*FD.h),hh=H*((rw.y1-rw.y0+6)/FH*FD.h);x.drawImage(video,W*FD.x,y0,W*FD.w,hh,ox+36,oy+50,404,Math.round(404*hh/(W*FD.w)))}
      else x.drawImage(video,W*0.66,H*0.035,W*0.34,H*0.17,ox+36,oy,404,174)});
    const want=part.map((c,k)=>{const f=segs[c.si][c.ri].fk;return (k+1)+":"+(f==="us"?"green":f==="them"?"red":"any")}).join(", ");
    try{const r=await SAMPLE.json("Each numbered cell shows the kill feed line of the first kill of a round (top-right of a VALORANT screen): killer agent portrait and name on the LEFT, weapon, victim name and agent portrait on the RIGHT. Green/teal killer part = killer on the player's team, red = enemy team. Colour of each cell's killer: "+want+". Identify both AGENTS from the portraits. "+(()=>{const cs=(lastCompsBy&&lastCompsBy[0])||{left:[],right:[]};return cs.left.length&&cs.right.length?"Only these agents are in the match: player's team (green) = "+cs.left.join(", ")+"; enemy team (red) = "+cs.right.join(", ")+". The killer is from the team of its colour, the victim from the other team. ":"Use only these agent names: "+AGENTS.join(", ")+". "})()+LOOK+" Reply only JSON with one string per cell in order: {\"k\":[\"Jett>Sova|g\",\"-\"]} = killer agent > victim agent, then |g for green or |r for red. Use \"-\" if unreadable, and ? for one unreadable side.",{images:[blob],signal:ctl.signal,modelTier:"default",task:"killers"});
      const arr=Array.isArray(r.k)?r.k:[];
      part.forEach((c,k)=>{const r0=segs[c.si][c.ri],raw=String(arr[k]||"").trim(),m=raw.match(/^(.*?)\|\s*([gr])\s*$/i),body=(m?m[1]:raw).trim();
        const [kn0,vn0]=body.split(">").map(x=>String(x||"").trim().slice(0,30));
        // only agents of this match (both teams); anything else is a misread and stays unknown
        const cs=(lastCompsBy&&lastCompsBy[c.si])||{left:[],right:[]},inMatch=cs.left.concat(cs.right);
        const own=r0.fk==="us"?cs.left:r0.fk==="them"?cs.right:inMatch,opp=r0.fk==="us"?cs.right:r0.fk==="them"?cs.left:inMatch;
        const fixIn=(n,list)=>{const a=agentOf(n);if(!a)return null;return !list.length||list.includes(a)?a:null},fix=n=>fixIn(n,inMatch);
        r0._fkByRaw=agentOf(kn0);r0._fkVicRaw=agentOf(vn0);
        const kn=fixIn(kn0,own),vn=fixIn(vn0,opp);
        if(kn)r0.fkBy=kn;
        if(vn)r0.fkVictim=vn;
        if(r0.fk==="tie"&&m)r0.fk=m[2].toLowerCase()==="g"?"us":"them"});
    }catch(e){if(e&&e.code==="cancelled")throw e}
  }
  segs.forEach(rs=>rs.forEach(r=>{delete r.fkT}));
}

function flip(s){return s==="attack"?"defense":"attack"}
function startFrom(n,side){return n<=12?side:n<=24?flip(side):((n-25)%2===0?side:flip(side))}
// Attack/defence from the small icon at the inner end of each team's top bar: ring = attacker, spiky = defender.
// Compared by the outline of the coloured shape (32x32) with templates learned from labelled frames; no AI.
const SIDE_A="4N/f3t/d3NzZ2tzZ1dbU09PT2N3c2Nra2dra29jW2dzo3tLR0dHR0M7O0c7LzcvJyMrP09LOzs/Oz8/R09LR0+fg2djZ2dnX1dfa1dPU09DR09jb2dfW1dfY2Nna2tre4OPj4uHg39zc4eTg3t/e29vc3uLh293d3+Lg397f4OPg29nY2NnY2NjY3N/c2tra3N/g4d7c29vb3NrZ3N3g6N/a1tbW2NjX2Nzf4N/e29nc4ubp4NjW1dXW1dTX3N/m4NvY19fZ2trb3ePj4ePi4uHh4OTk3dvY2NnZ2tvg5Ojy6+jo6evr6urw+Pz59/r8/v4CAO/m5uXl5ubo6+/y9DIsKCkpKywrKykoKzM1NC0mHhsdHRsZGRkbHB4iIyIjU0xKS0tOTk1NSFFnbm5kVUc3JxokJycmJicoKCkoKy4TDQoLDg8PDxAcPllfamtiUjspCQYFAwICBAYGBQQEB97Z19na293d4fYaKi06RUpCPDMM5djW1dXW19fX1dbb3dnV2dvd4eb4EigbAgMLDhEjQTIC5uLj29jX2Nvb2t7f2tzc3ePwBRAeIRAGCxINDAskQSkM8Nzi4eDc2dXW3ODX2dfe7v4SEx0uLjpTZWBVOjA1MCMI6OHd1t3Vz9PY4NnV3O3+DxojNklETWBpbW9dSj85PCIA7N/U2tXOz9Xi2Nzs/QkVIjRIQy4uKycqRE1JPz1DOhcA7dfX1c7N0uTZ7QAGDBspQUIlDRAJ9fkXLTIyMz1ALRAC5djTz9HR49/7CwcMHC8/NBL8BREaGBkWIyYnMzsxHhL439PS0dTi6QUMBAscL0E7HBULLFRAEwUnOysuLycfIQfs1dLR2eTzDAv+BxosSkYzOy83RDgzJkFQPTAkGBYmEPbZ0NLa6/YMCPkAFilKR0g0UEE5JEc4SkBKNBwHBCAX+9vT09rk7w0TERQZJj1RTEE6Vn9qRyRFak8vJCYpKhTz2NXV1+Lc8wcSFxsdISMiJiYmLiAVIUNHLiMmKygO+d/R0tLa4Nnm9QYUHyUnIhUTGQ0JDR4yOS8lKSwlEfnm19DQ1Nng2dzrABEeKS8yLCUxLScrPEM7NC4xLx0H7trT0dHQ1d7V0tvvCBciKjM7PkpQTUpJPjY5Li0fC/Tg09HR0NHU3dPQ1NvwCBQbJjQ7RE5ORzkqMjooGQny39TU0NDR0dbb1NLT1N30BgoYHRwkKykoIR8zMhgC8+DR0dTP0NDQ2dzV0tPV2OHz/w4TBv4DCQ4THjQjAe3f1dDR0s7Oz9Pf5d3Y19na2uTwABcJ9wANHCMmJgvv4dXT09PU09TV3O3r5ePk5OXi5u3/FBYIDRorMSkeAO3h3Nvc3t3d3d7k9Q==",SIDE_D="4uPh4OHh4ODe3d3a2trZ2NjZ3OHg4OHi4uHh5OTe3N3l4Nvb29zb2tnZ2tjX2NfW1tba3NrY2NnZ2dne497c3eni3N3e397c3N3f3Nra2djY2t3g4N/f4ODg3+Pl4ePo5ujn5+bl4+Li5ujl5OXk4+Pj5OXl5OXo6Ofk5eXl6e7n4+Hh4eHh4ODh4+Pg3uDg4+Xl4+Dg4OHh4eDg4eLp8uPd29zd3d7e3+Lk5OTj4N/h5Ofl4N3c3Nzd3N3f4Obt497c3N3d3dze4OXl5OPi4+Lj4+Pi3d3d3d3f3+Dg5u3y7+7t7u7t7Ozx9/r4+Pj5+/z/+/Dq6evr6+rr7Ovw9x4aGRscHBsaGRgbHCElJiQeFhIVFBMTExQTEhMUEhQaPDg5Ozs7OTk5NjtMUVFHOzIlGA8SFBMREhEQEBERFBsODAwNDQwMDQ8aM0dLTlBKOSsgBgD//fv7/Pz9/v3/BuXh4eHh4OLj6PkTFxYlMDY1LSMH6uDe3dzd3d3f3+Ts5OLh5Obk5Ov4DBUM+fb5/gsfMyIC6ufm4N/f3uLh5e7p4uTn5ejxAwoQD/b09fbw8/kVLxoK8ODm4uPj4d/l8Ofg4+Tl8P0ICgMCDBkuRD0iBgIZIhYH7ePj4OXf2uPu4+Hh5Oz9BQkSFCAzQlJjZVU2GhMlKBMC7uTf4d7a4evk3+Pt+AYFEB8ySVVRSkNOYF1LLCQwKQ8B7d7e3dre6Obg7PsDBQkeMUxlYTsaAxc8XG5RKSgxJA0A6N7c2t7l5+b4CAf/ESpDYGhEEPHx9RE2a245IiYpGQ365d3c4Obp7gELAfwUM1NlSSMI/P7y/xlSdUwgGBwgGAXx397e5+z2Bgn9+hU7WVgzGhEGAgAHCEpwVSMQChUiC/vi3d7n8foIBvf1GjxUSzgTCgH6+wUCSWZTJAv9AxwRAOXc3uTq8QsPBggXLkpaSRsBAQT/AQ9KdFgjFBomIxH5497e4ubk9gYLDRMaLlFjQQnx7O4JOG96RxsaIyAM++bd3Nzj5+Pq9wUNExwhNlJkRyAKGkJqf1spHyIdCfrs4Nzb3uLn4uHt/wwWGR8jMkhWUUZKW19LMSElJBED8ePf3tzc3+bi4OXyABAWGBUSHj1RWFJELBQVICITB/Xl397d3Nzf5OLi4ePvAg4PEgoKFSg0LxsEECgdEAT25d7g3dzc3eDm4uPh4ObzAwkSEgH9AQgHBgomMBIA9efe3uHc3t3c4+fj4uPk5Oj3BA0TCfzy8PwOIDciBfPo4d/f3t3e3d/o5+bm5+nm5Or1BxYPAgEGEx4mKxf46N/f4ODh4eHg5O/t7O3v8u/r7PEAFRsSFh4iJygnD/fq5OXl5ujn5+bo8g==";
const sideT=s=>{const b=atob(s),v=new Float32Array(b.length);let n=0;for(let i=0;i<b.length;i++){let x=b.charCodeAt(i);if(x>127)x-=256;v[i]=x;n+=x*x}n=Math.sqrt(n)||1;for(let i=0;i<v.length;i++)v[i]/=n;return v};
let SIDE_T=null;const icCv=document.createElement("canvas");icCv.width=icCv.height=32;const icX=icCv.getContext("2d",{willReadFrequently:true});
function iconVec(fx){const W=video.videoWidth,H=video.videoHeight,N=32;icX.drawImage(video,W*fx,H*0.01326,W*0.028125,H*0.05,0,0,N,N);
  const d=icX.getImageData(0,0,N,N).data,s=new Float32Array(N*N);for(let k=0;k<N*N;k++){const r=d[k*4],g=d[k*4+1],b=d[k*4+2];s[k]=Math.max(r,g,b)-Math.min(r,g,b)}
  const v=new Float32Array(N*N);let m=0;
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){const at=(yy,xx)=>s[yy*N+xx];
    const gx=x===0?at(y,1)-at(y,0):x===N-1?at(y,N-1)-at(y,N-2):(at(y,x+1)-at(y,x-1))/2,gy=y===0?at(1,x)-at(0,x):y===N-1?at(N-1,x)-at(N-2,x):(at(y+1,x)-at(y-1,x))/2;
    v[y*N+x]=Math.hypot(gx,gy);m+=v[y*N+x]}
  m/=N*N;let n=0;for(let k=0;k<v.length;k++){v[k]-=m;n+=v[k]*v[k]}n=Math.sqrt(n)||1;for(let k=0;k<v.length;k++)v[k]/=n;return v}
// >0: the left (own) team is attacking at this moment
function sideNow(){if(!SIDE_T)SIDE_T={A:sideT(SIDE_A),D:sideT(SIDE_D)};const dot=(a,b)=>{let t=0;for(let k=0;k<a.length;k++)t+=a[k]*b[k];return t};
  const l=iconVec(0.20396),r=iconVec(0.77167);return dot(l,SIDE_T.A)-dot(l,SIDE_T.D)+dot(r,SIDE_T.D)-dot(r,SIDE_T.A)}
async function iconSides(segs,samples){const votes=segs.map(()=>({attack:0,defense:0}));
  for(let si=0;si<segs.length;si++)for(const r of segs[si]){await seek(Math.min(duration-0.5,firstBuy(r,samples)+3));const j=sideNow();if(Math.abs(j)<0.02)continue;votes[si][startFrom(r.n,j>0?"attack":"defense")]++}
  return votes.map(v=>{const n=v.attack+v.defense,top=Math.max(v.attack,v.defense);return n>=3&&top>=n*0.8?(v.attack>v.defense?"attack":"defense"):null})}
function sideOf(n,start){const sw=start==="attack"?"defense":"attack";return n<=12?start:n<=24?sw:((n-25)%2===0?start:sw)}
function buildRounds(samples,start){
  // stabilise scores
  let cur=null;const valid=i=>samples[i].L!=null&&samples[i].R!=null;
  const sparse=samples.some(x=>x.ai!=null);   // scores already cleaned up from a few AI readings: no need to wait for a second look
  const confirm=i=>{if(sparse)return true;for(let j=i+1;j<Math.min(samples.length,i+4);j++){if(valid(j))return samples[j].L===samples[i].L&&samples[j].R===samples[i].R}return true};
  const steady=i=>{let n=0;for(let j=i;j<samples.length&&n<4;j++){if(!valid(j))continue;if(samples[j].L!==samples[i].L||samples[j].R!==samples[i].R)return false;n++}return n>=3};
  let seg=0;
  samples.forEach((s,i)=>{
    if(valid(i)){
      if(!cur){if(confirm(i))cur={L:s.L,R:s.R,seg}}
      else{const d=(s.L+s.R)-(cur.L+cur.R);
        if(d===1&&((s.L===cur.L+1&&s.R===cur.R)||(s.R===cur.R+1&&s.L===cur.L))&&confirm(i))cur={L:s.L,R:s.R,seg};
        else if(s.L+s.R===0&&cur.L+cur.R>=3&&confirm(i)){seg++;cur={L:0,R:0,seg}}
        else if(d>1&&d<=4&&s.L>=cur.L&&s.R>=cur.R&&steady(i))cur={L:s.L,R:s.R,seg};}  // a round or two were not seen: carry on instead of getting stuck
    }
    s.score=cur;
  });
  // group
  const groups=[];let g=null;
  samples.forEach(s=>{if(!s.score)return;if(!g||g.score!==s.score){g={score:s.score,items:[]};groups.push(g)}g.items.push(s)});
  const segs={};
  groups.forEach((gr,i)=>{
    const n=gr.score.L+gr.score.R+1,next=groups[i+1]&&groups[i+1].score.seg===gr.score.seg?groups[i+1].score:null;
    let win=null;if(next)win=next.L>gr.score.L;
    let plant=null,plantAt=null;
    for(let k=0;k<gr.items.length;k++){if(gr.items[k].x==="S"){let p=null;for(let j=k-1;j>=0;j--){if(typeof gr.items[j].x==="number"){p=gr.items[j];break}}
      if(p){plant=Math.max(0,Math.round(p.x-(gr.items[k].t-p.t)/2));plantAt=Math.round((p.t+gr.items[k].t)/2)}else plantAt=gr.items[k].t;break}}
    const r={n,side:sideOf(n,start),win,score:gr.score.L+"-"+gr.score.R,planted:plantAt!=null,plant,start:Math.round(gr.items[0].t),plantAt};
    (segs[gr.score.seg]=segs[gr.score.seg]||[]).push(r);
  });
  return Object.values(segs).map(rs=>{const m=new Map();rs.forEach(r=>{if(!m.has(r.n)||m.get(r.n).win==null)m.set(r.n,r)});return[...m.values()].sort((a,b)=>a.n-b.n)});
}
// Cheap check before the real analysis. Streams often start with ~10 minutes of lobby or switch to other screens (desktop, Discord, BRB),
// so look at 16 frames spread over the whole video and call it VALORANT if ANY of them is VALORANT. Only when a second, different set of
// 16 frames also has no VALORANT at all is the video skipped. Each check is one small image (well under 1 yen).
async function sheetAt(ts){
  const cv=document.createElement("canvas");cv.width=960;cv.height=540;const x=cv.getContext("2d");x.font="bold 16px monospace";x.textBaseline="top";
  for(let i=0;i<ts.length;i++){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(duration*ts[i]);const ox=(i%4)*240,oy=Math.floor(i/4)*135;x.drawImage(video,ox,oy,240,135);x.fillStyle="#F2B33D";x.fillRect(ox,oy,24,20);x.fillStyle="#000";x.fillText(String(i+1),ox+3,oy+2)}
  return await new Promise(r=>cv.toBlob(r,"image/jpeg",0.72));
}
async function askValorant(blob){
  const r=await SAMPLE.json("These are 16 numbered frames taken at different times from ONE stream recording. Streamers often show the lobby for a long time, or switch to other screens (desktop, Discord, a 'be right back' screen, another app) for a while. Question: does ANY of the 16 frames show VALORANT (the Riot Games tactical shooter)? Count all of these as VALORANT: in-match gameplay (score and round timer at top center, minimap at top left), the VALORANT lobby/main menu, agent select, loading screen, the scoreboard or end-of-match screen. If even one frame is VALORANT, or you are not sure, answer true. Answer false only if you are confident that none of the frames is VALORANT. Reply only JSON: {\"valorant\":true,\"frames\":[numbers of VALORANT frames]} or {\"valorant\":false,\"what\":\"what the video shows, short, in Japanese\"}",{images:[blob],signal:ctl.signal,task:"check",modelTier:"fast"});
  return r&&r.valorant===false?{ok:false,what:String(r.what||"").slice(0,40)}:{ok:true};
}
async function isValorant(){
  try{
    const A=[],B=[];for(let i=0;i<16;i++){A.push(0.03+i*0.06);B.push(0.06+i*0.06)}   // 3%..93% and 6%..96%
    const first=await askValorant(await sheetAt(A));if(first.ok)return first;
    prog(0,"念のため、ほかの場面ももう一度確認しています…");
    const second=await askValorant(await sheetAt(B.map(t=>Math.min(t,0.98))));return second.ok?second:{ok:false,what:second.what||first.what};
  }catch(e){if(e&&e.code==="cancelled")throw e;if(e&&["not_granted","sampling_disabled","rate_limited","images_unavailable"].includes(e.code))throw e;return{ok:true}}
}
// Which map: a few minimap + location-name crops per map segment, one small AI call per segment.
// Which map, and which agent the streamer (the player whose screen this is) plays: one small AI call per map segment.
// The map comes from minimap crops; the agent from the bottom-centre HUD (ability icons), which is visible even when names are hidden.
let COACH={};   // per map segment: recorded by a coach / spectator (no personal numbers)
// The last round of a map has no "next score" to compare with, so its result is read from the screens right after it:
// the round banner (WON / LOST) or the end screen (VICTORY / DEFEAT, final score). One small cheap request per map.
async function readFinals(segs){
  const W=video.videoWidth,H=video.videoHeight;
  for(let si=0;si<segs.length;si++){
    const rs=segs[si],r=rs[rs.length-1];if(!r||r.win!=null)continue;
    const nextStart=segs[si+1]&&segs[si+1][0]?segs[si+1][0].start:duration;
    const cells=[];for(let t=r.start+15;t<Math.min(nextStart,r.start+200,duration-0.3);t+=6)cells.push({t});
    if(!cells.length)continue;
    try{
      const blob=await gridOf(cells.slice(0,32),320,180,4,(x,ox,oy)=>x.drawImage(video,0,0,W,H,ox,oy,320,180));
      const res=await SAMPLE.json("Numbered frames, in time order, from the end of the LAST round of a VALORANT map (round "+r.n+", score before it "+r.score+" = recording team-enemy). Find how this round ended for the recording player's team: a round banner 'WON'/'LOST' (or 勝利/敗北), the match end screen 'VICTORY'/'DEFEAT' (or 勝利/敗北), or the final score at the top. Reply only JSON: {\"result\":\"win\"|\"loss\"|\"-\",\"final\":\"15-9\"}",{images:[blob],signal:ctl.signal,modelTier:"fast",task:"final"});
      const fm=String(res&&res.final||"").match(/(\d{1,2})\s*-\s*(\d{1,2})/),[a,b]=String(r.score).split("-").map(Number);
      if(fm&&+fm[1]+ +fm[2]===a+b+1)r.win=+fm[1]===a+1;            // the final score decides (one more round than before)
      else if(res&&res.result==="win")r.win=true;else if(res&&res.result==="loss")r.win=false;
    }catch(e){if(e&&e.code==="cancelled")throw e}
  }
}
async function readMaps(segs,compsBy){
  const keys=(window.TACLOG_MAPS||[]).map(m=>m[0]);const W=video.videoWidth,H=video.videoHeight,maps=[],me=[];
  for(const rs of segs){
    if(!rs.length){maps.push(null);me.push(null);continue}
    const pick=[Math.floor(rs.length*0.25),Math.floor(rs.length*0.5),Math.floor(rs.length*0.75)].map(i=>rs[Math.min(i,rs.length-1)]);
    const cells=pick.map(r=>({t:Math.min(duration-0.2,r._st!=null?r._st+4:r.start+35)}));   // right after the round starts: the streamer is alive, so the HUD is their own
    try{
      const mapBlob=await gridOf(cells,260,270,3,(x,ox,oy)=>x.drawImage(video,0,0,W*0.22,H*0.42,ox,oy,260,268));
      const hudBlob=await gridOf(cells,560,120,1,(x,ox,oy)=>x.drawImage(video,W*0.28,H*0.86,W*0.44,H*0.14,ox+36,oy,524,118));
      const own=((compsBy&&compsBy[maps.length])||{}).left||[];
      const r=await SAMPLE.json("Image 1: numbered cells showing the top-left of a VALORANT screen during a round (minimap and location name such as 'A Site'). Image 2: the bottom-centre HUD of the same moments (health and the ability icons of the player being shown). All cells are from the SAME map. 1) Which map? Judge mainly from the location names in the text (e.g. 'A Lamps', 'B Hall', 'Hookah' = bind; 'A Rafters', 'Mid Catwalk' = ascent), since the minimap may be rotated, zoomed or centred on the player. Choose one of: "+keys.join(", ")+" (or \"-\"). 2) For EACH cell of image 2: which agent's abilities are shown (English agent name or \"-\"), and is it a spectator/coach view (a 'SPECTATING'/観戦中 label, an observer layout, or no ability HUD)? A recording by a coach who keeps watching teammates shows different agents in different cells."+(own.length>=4?" The player's team plays exactly these agents: "+own.join(", ")+" - the agent shown must be one of them (compare the ability icons carefully).":"")+" Reply only JSON: {\"map\":\"ascent\",\"me\":[\"Jett\",\"Jett\",\"Jett\"],\"spec\":[false,false,false]}",{images:[mapBlob,hudBlob],signal:ctl.signal,modelTier:"default",task:"map"});
      const m=String(r&&r.map||"").toLowerCase().trim();maps.push(keys.includes(m)?m:null);
      // the player's own agent only if every look shows the same agent in their own view; a coach / spectator recording has none
      const ag=(Array.isArray(r&&r.me)?r.me:[r&&r.me]).map(a=>String(a||"").trim().slice(0,20)).filter(a=>a&&a!=="-"&&!/unknown/i.test(a)&&(own.length<4||own.some(o=>agentKey(o)===agentKey(a))));
      // spectating while nobody has died yet (5v5) = a coach / spectator recording (a player only spectates after dying)
      const full=[];for(const c of cells){await seek(c.t);const a=aliveNow();full.push(a[0]===5&&a[1]===5)}
      const specs=Array.isArray(r&&r.spec)?r.spec:[];
      const spec=specs.some((x,k)=>x===true&&full[k]);
      const same=ag.length>=2&&ag.every(a=>agentKey(a)===agentKey(ag[0]));
      me.push(!spec&&same?ag[0]:null);if(spec||(ag.length>=2&&!same))COACH[maps.length-1]=true;
    }catch(e){if(e&&e.code==="cancelled")throw e;maps.push(null);me.push(null)}
  }
  // the map from the location names the game writes top-left (A Drop, A Rubble... exist only on Lotus): every map's callouts are
  // known, so this works the first time a map is seen too, and it wins over the AI's look at the minimap
  if(window.TLKit)for(let si=0;si<segs.length;si++){const rs=segs[si].filter(r=>r._st!=null);if(!rs.length)continue;
    const cells=[];rs.filter((_,k)=>k%Math.max(1,Math.floor(rs.length/8))===0).slice(0,8).forEach(r=>[6,18].forEach(d=>cells.push({t:Math.min(duration-0.2,r._st+d)})));
    try{const blob=await gridOf(cells,330,52,3,(x,ox,oy)=>x.drawImage(video,W*0.03,H*0.004,W*0.16,H*0.036,ox+34,oy+2,296,48));
      const r=await SAMPLE.json("Each numbered cell is the top-left corner of a VALORANT screen, where the game shows the name of the player's current location (e.g. 'A Main', 'Mid Courtyard', 'Defender Side Spawn'). Ignore any 'Client FPS' text. Copy the location name exactly as written for each cell (English or Japanese as shown), or \"-\" if there is none. Reply only JSON: {\"p\":[\"A Main\",\"-\"]}",{images:[blob],signal:ctl.signal,modelTier:"fast",task:"map"});
      const names=(Array.isArray(r&&r.p)?r.p:[]).map(v=>String(v||"").trim()).filter(v=>v&&v!=="-");
      const g=TLKit.guessMap(names);if(g&&g.hits>=2&&g.hits>g.second){if(maps[si]!==g.map)console.info("map by location names:",g.map,"(AI said",maps[si],")");maps[si]=g.map}
    }catch(e){if(e&&e.code==="cancelled")throw e}}
  return{maps,me};
}
const agentKey=s=>String(s||"").toLowerCase().replace(/[^a-z]/g,"");
// Personal first kill / first death of the streamer, from the kill feed agents and the streamer's agent
// When did the streamer die in each round? (for survival rate / time alive)
// 1) one frame just before each round ends: own view or spectating a teammate (dead)?  2) for rounds where they died, narrow it down with
// 2 more looks (all rounds of a level in one AI call), 3) snap to the moment a portrait of the streamer's team turned grey (free, on this PC).
async function readMyDeaths(segs,me){
  const W=video.videoWidth,H=video.videoHeight,jobs=[];
  segs.forEach((rs,si)=>{if(!me[si])return;rs.forEach((r,ri)=>{if(r._st==null)return;
    const end=Math.min(r._next!=null?r._next-1:(r.plantAt!=null?r.plantAt+44:r._st+99),r._st+145,duration-0.3);
    if(end>r._st+6)jobs.push({si,ri,r,lo:r._st+2,hi:end,agent:me[si]})})});
  if(!jobs.length)return;
  const ask=async(list)=>{   // list of {t,agent} -> "A" alive / "D" spectating or dead / null
    const out=[];
    for(let i=0;i<list.length;i+=16){
      const part=list.slice(i,i+16);
      const blob=await gridOf(part,300,180,4,(x,ox,oy)=>x.drawImage(video,W*0.2,H*0.5,W*0.6,H*0.5,ox+34,oy,266,178));
      try{const r=await SAMPLE.json("Each numbered cell is the lower half of a VALORANT screen. For each cell, is this the player's OWN first-person view while alive, or is the player DEAD (spectating a teammate: a 'Spectating'/観戦中 label or another player's name at the bottom, a different agent's abilities, a death recap or kill cam)? The player's own agent for each cell: "+part.map((c,k)=>(k+1)+":"+c.agent).join(", ")+". Reply only JSON with one letter per cell in order: {\"s\":[\"A\",\"D\",\"?\"]} (A = alive own view, D = dead/spectating, ? = cannot tell or not in a round).",{images:[blob],signal:ctl.signal,modelTier:"fast",task:"deaths"});
        const arr=Array.isArray(r.s)?r.s:[];part.forEach((_,k)=>{const v=String(arr[k]||"").toUpperCase();out.push(v==="A"||v==="D"?v:null)})}
      catch(e){if(e&&e.code==="cancelled")throw e;part.forEach(()=>out.push(null))}
    }
    return out;
  };
  prog(0.985,"配信者の生存を確認しています…");
  const endS=await ask(jobs.map(j=>({t:j.hi,agent:j.agent})));
  const died=[];
  jobs.forEach((j,k)=>{if(endS[k]==="A"){j.r.myDead=false;j.r.myDeathT=null}else if(endS[k]==="D")died.push(j)});
  for(let level=0;level<2&&died.length;level++){
    const mids=died.map(j=>Math.round((j.lo+j.hi)/2));
    const s=await ask(died.map((j,k)=>({t:mids[k],agent:j.agent})));
    died.forEach((j,k)=>{if(s[k]==="A")j.lo=mids[k];else if(s[k]==="D")j.hi=mids[k]});
  }
  for(const j of died){   // the death itself is when one of the streamer's team portraits turns grey, a little before the spectating view starts
    let prev=null,best=null;
    for(let t=Math.max(j.r._st+1,Math.floor(j.lo)-2);t<=Math.ceil(j.hi);t++){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t);const a=aliveNow()[0];if(prev!=null&&a<prev)best=t;prev=a}
    const at=best!=null?best:j.hi-2;
    j.r.myDead=true;j.r.myDeathT=Math.max(0,Math.round(at-j.r._st));
  }
}
// Abilities and ult from the player's OWN HUD (bottom centre), free on this PC. Only from the barrier drop (combat phase) until the player
// dies or the round ends: the buy phase is never counted.
//  - charge bar under each slot: teal = still has it, grey = used up. The X (ult) bar is teal while the ult is ready.
//  - an ability taken out (held, not the gun) shows a small framed mouse hint above its slot, and the ammo counter disappears.
// Positions are measured on 1080p and scale with the height (x from the screen centre; stretched 4:3 is found automatically).
const KIT_DX=[-170,-58,55,168],KIT_MID=[-226,-114,0,112,224],KX0=-260,KX1=400,KY0=860,KY1=1060,KSTEP=2;
const kitCv=document.createElement("canvas");kitCv.width=KX1-KX0;kitCv.height=KY1-KY0;const kitX=kitCv.getContext("2d",{willReadFrequently:true});
let KIT_KX=1;
function kitNow(kx){
  const W=video.videoWidth,H=video.videoHeight,s=H/1080,cw=KX1-KX0,chh=KY1-KY0;
  kitX.drawImage(video,W/2+KX0*s*kx,KY0*s,cw*s*kx,chh*s,0,0,cw,chh);
  const d=kitX.getImageData(0,0,cw,chh).data;
  const frac=(x0,x1,y0,y1,f)=>{let n=0,k=0;for(let y=y0-KY0;y<y1-KY0;y++)for(let x=x0-KX0;x<x1-KX0;x++){const i=(y*cw+x)*4;n++;if(f(d[i],d[i+1],d[i+2]))k++}return n?k/n:0};
  const white=(r,g,b)=>{const mn=Math.min(r,g,b),mx=Math.max(r,g,b);return mn>200&&mx-mn<40};
  const teal=(r,g,b)=>g>150&&b>120&&r<140&&g-r>60;
  const grey=(r,g,b)=>{const mn=Math.min(r,g,b),mx=Math.max(r,g,b);return mn>110&&mx-mn<30};
  const bars=KIT_DX.map(dx=>{const t=frac(dx-30,dx+30,1043,1049,teal);if(t>0.4)return 1;return frac(dx-30,dx+30,1043,1049,grey)>0.4?0:null});
  const bg=Math.max(...KIT_MID.map(dx=>frac(dx-15,dx+15,872,946,white)));
  const ok=bars.every(b=>b!=null)&&bg<0.5;     // menus, the map, the desktop: no HUD
  let held=null;
  if(ok&&bg<0.01&&frac(310,385,1008,1046,white)<0.1){
    const hint=KIT_DX.map(dx=>frac(dx-22,dx+22,872,946,white)),o=hint.map((v,i)=>[v,i]).sort((a,b)=>b[0]-a[0]);
    if(o[0][0]>0.025&&o[0][0]<0.3&&o[1][0]<0.6*o[0][0])held=o[0][1];
  }
  return{ok,bars,held};
}
// One pass over every round from the barrier drop to the round end (free, on this PC), every 2 seconds:
//  - how many players are alive on each side (portraits) -> man-advantage situations, clutches, small fights (r.alv)
//  - while the recording player is alive: their own ability HUD -> hold time, skills left, ult (r.kit)
// Then, for every death in the round (any player, either team), the AI looks at the minimap just before/after (a new X marker appears
// where the player died) and at the kill feed: who killed whom, and where. So one recording gives every fight of the team (r.fights).
// To name the place, a reference sheet is built from this same video: the minimap with the recording player's own icon, labelled with the
// location name the game shows above the minimap at that moment (read as text). Same map, same minimap orientation as the fights.
const MM={x:0.008,y:0.035,w:0.205,h:0.345};   // minimap area (top-left), fraction of the screen
const drawMM=(x,ox,oy,s)=>{const W=video.videoWidth,H=video.videoHeight;x.drawImage(video,W*MM.x,H*MM.y,W*MM.w,H*MM.h,ox,oy,s,Math.round(s*H*MM.h/(W*MM.w)))};
const mmCv=document.createElement("canvas"),mmX=mmCv.getContext("2d",{willReadFrequently:true});
function mmPixels(s,mh){mmCv.width=s;mmCv.height=mh;drawMM(mmX,0,0,s);return mmX.getImageData(0,0,s,mh).data}
// new death markers: pixels with the X colours (blue = our team, red = enemy) that were not there 2 seconds ago -> up to 2 spots
function newMarks(A,B,s,mh,C,tol=2){   // A: 2 s before, B: now, C: 2 s later (a death marker stays where it is; moving player icons do not)
  const isX=(d,i)=>{const r=d[i],g=d[i+1],b=d[i+2];return(b>170&&r<80&&b-r>110)||(r>165&&r-g>60&&r-b>60)};
  const bins=new Map(),B8=10;
  for(let y=2;y<mh-2;y++)for(let x=2;x<s-2;x++){const i=(y*s+x)*4;if(!isX(B,i))continue;let old=false;
    for(let dy=-tol;dy<=tol&&!old;dy++)for(let dx=-tol;dx<=tol;dx++){const yy=y+dy,xx=x+dx;if(yy<0||yy>=mh||xx<0||xx>=s)continue;if(isX(A,(yy*s+xx)*4)){old=true;break}}
    if(old)continue;if(C){let stay=false;const t2=Math.max(1,tol-1);for(let dy=-t2;dy<=t2&&!stay;dy++)for(let dx=-t2;dx<=t2;dx++){const yy=y+dy,xx=x+dx;if(yy<0||yy>=mh||xx<0||xx>=s)continue;if(isX(C,(yy*s+xx)*4)){stay=true;break}}if(!stay)continue}
    const k=Math.floor(x/B8)+","+Math.floor(y/B8),v=bins.get(k)||{n:0,x:0,y:0};v.n++;v.x+=x;v.y+=y;bins.set(k,v)}
  const top=[...bins.values()].filter(v=>v.n>=4).sort((a,b)=>b.n-a.n),out=[];
  for(const v of top){const c=[v.x/v.n,v.y/v.n];if(out.every(o=>Math.hypot(o[0]-c[0],o[1]-c[1])>18))out.push(c);if(out.length>=2)break}
  return out;
}
// Is the minimap fixed? With "rotate" or "keep player centred" the map turns and moves all the time, so a death marker cannot be placed
// on it reliably. The grey floor of a fixed minimap stays in the same pixels; compare it between moments.
async function mmFixed(times){
  const s=120,mh=Math.round(s*video.videoHeight*MM.h/(video.videoWidth*MM.w)),masks=[];
  for(const t of times.slice(0,10)){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t);const d=mmPixels(s,mh),m=new Uint8Array(s*mh);
    for(let i=0;i<m.length;i++){const r=d[i*4],g=d[i*4+1],b=d[i*4+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);m[i]=mx-mn<18&&mx>100&&mx<215?1:0}masks.push(m)}
  if(masks.length<3)return true;
  const iou=[];for(let k=1;k<masks.length;k++){let a=0,u=0;for(let i=0;i<masks[k].length;i++){const x=masks[k][i],y=masks[k-1][i];if(x&&y)a++;if(x||y)u++}iou.push(u?a/u:1)}
  iou.sort((a,b)=>a-b);return iou[Math.floor(iou.length/2)]>=0.55;
}
// ---------- rotating minimap ----------
// Many players turn the minimap with their view. Each picture is turned back to one orientation (the map at the start of the
// segment): the grey floor of the map is compared at every angle (6° steps, then 1°) and every shift, with a 2-D FFT on this PC.
// Death markers and the reference sheet are then drawn on that turned-back picture, so places can be named as on a fixed minimap.
const AN=64,anCv=document.createElement("canvas"),anX=anCv.getContext("2d",{willReadFrequently:true}),srcCv=document.createElement("canvas"),srcX=srcCv.getContext("2d");
anCv.width=AN;anCv.height=AN;
let MMROT=null;
function fft2(re,im,n,inv){
  const line=(off,st)=>{
    for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){const a=off+i*st,b=off+j*st;let t=re[a];re[a]=re[b];re[b]=t;t=im[a];im[a]=im[b];im[b]=t}}
    for(let len=2;len<=n;len<<=1){const ang=(inv?2:-2)*Math.PI/len,wr=Math.cos(ang),wi=Math.sin(ang),h2=len>>1;
      for(let i=0;i<n;i+=len){let cr=1,ci=0;for(let k=0;k<h2;k++){const a=off+(i+k)*st,b=a+h2*st,xr=re[b]*cr-im[b]*ci,xi=re[b]*ci+im[b]*cr;re[b]=re[a]-xr;im[b]=im[a]-xi;re[a]+=xr;im[a]+=xi;const t=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=t}}}};
  for(let y=0;y<n;y++)line(y*n,1);for(let x=0;x<n;x++)line(x,n);
  if(inv){const k=n*n;for(let i=0;i<k;i++){re[i]/=k;im[i]/=k}}
}
const mmRatio=()=>video.videoHeight*MM.h/(video.videoWidth*MM.w);
function grabMM(){const W=video.videoWidth,H=video.videoHeight;srcCv.width=128;srcCv.height=Math.round(128*mmRatio());srcX.drawImage(video,W*MM.x,H*MM.y,W*MM.w,H*MM.h,0,0,srcCv.width,srcCv.height)}
// the grey floor of the current minimap, turned by deg, as a mean-free AN x AN spectrum
function floorSpec(deg){
  const hh=Math.round(AN*mmRatio());anX.setTransform(1,0,0,1,0,0);anX.fillStyle="#000";anX.fillRect(0,0,AN,AN);
  anX.translate(AN/2,AN/2);anX.rotate(deg*Math.PI/180);anX.drawImage(srcCv,-AN/2,-hh/2,AN,hh);anX.setTransform(1,0,0,1,0,0);
  const d=anX.getImageData(0,0,AN,AN).data,re=new Float64Array(AN*AN),im=new Float64Array(AN*AN);let sum=0;
  for(let i=0;i<AN*AN;i++){const r=d[i*4],g=d[i*4+1],b=d[i*4+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);re[i]=mx-mn<22&&mn>120&&mx<215?1:0;sum+=re[i]}
  const m=sum/(AN*AN);for(let i=0;i<AN*AN;i++)re[i]-=m;fft2(re,im,AN,false);return{re,im};
}
function corr(A,B){
  const n=AN*AN,re=new Float64Array(n),im=new Float64Array(n);
  for(let i=0;i<n;i++){const xr=A.re[i]*B.re[i]+A.im[i]*B.im[i],xi=A.im[i]*B.re[i]-A.re[i]*B.im[i],m=Math.hypot(xr,xi)+1e-9;re[i]=xr/m;im[i]=xi/m}
  fft2(re,im,AN,true);let bi=0;for(let i=1;i<n;i++)if(re[i]>re[bi])bi=i;
  let dy=Math.floor(bi/AN),dx=bi%AN;if(dy>AN/2)dy-=AN;if(dx>AN/2)dx-=AN;return{score:re[bi],dy,dx};
}
// how the current minimap has to be turned and moved to match the reference (null = not sure)
function alignNow(){
  if(!MMROT)return{deg:0,dy:0,dx:0,score:1};
  grabMM();let best={score:-1};
  for(let d=0;d<360;d+=6){const c=corr(MMROT.ref,floorSpec(d));if(c.score>best.score)best={...c,deg:d}}
  const d0=best.deg;for(let d=d0-5;d<=d0+5;d++){if(d===d0)continue;const c=corr(MMROT.ref,floorSpec(d));if(c.score>best.score)best={...c,deg:d}}
  return best.score>=0.08?best:null;
}
// draw the minimap turned back (or plainly when it is fixed); a picture that could not be matched is left black
function drawMMx(x,ox,oy,s){
  if(!MMROT){drawMM(x,ox,oy,s);return true}
  const al=alignNow(),mh=Math.round(s*mmRatio());x.save();x.fillStyle="#000";x.fillRect(ox,oy,s,mh);if(!al){x.restore();return false}
  const W=video.videoWidth,H=video.videoHeight;x.beginPath();x.rect(ox,oy,s,mh);x.clip();
  x.translate(ox+s/2+al.dx*s/AN,oy+mh/2+al.dy*s/AN);x.rotate(al.deg*Math.PI/180);x.drawImage(video,W*MM.x,H*MM.y,W*MM.w,H*MM.h,-s/2,-mh/2,s,mh);x.restore();return true;
}
function mmPixelsX(s,mh){mmCv.width=s;mmCv.height=mh;const ok=drawMMx(mmX,0,0,s);return ok?mmX.getImageData(0,0,s,mh).data:null}
// a rotating minimap: take the reference at the first moment, and use it only if most moments can be matched to it
async function mmRotSetup(times){
  if(!times.length)return false;await seek(times[0]);grabMM();MMROT={ref:floorSpec(0)};
  let ok=0,n=0;for(const t of times.slice(1,9)){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t);n++;if(alignNow())ok++}
  if(!n||ok/n<0.6){MMROT=null;return false}return true;
}
// ---------- places of deaths, from the minimap, without AI ----------
// The AI named a death marker's place wrongly too often (even A for B on a turned minimap). Instead, per map:
//  1) many minimap moments are fitted together into one picture of the whole map (turned and moved; a fixed minimap as it is),
//  2) at moments where the player is alive, the game writes the player's location name, and the player's own icon (yellow)
//     shows where that is on the map picture -> labelled spots,
//  3) a new death marker (X) is put on the same picture and named after the labelled spots right around it.
// Too far from any labelled spot, or the spots around disagree -> "?" (no guessing).
const PN=64,PC=128;
const plCv=document.createElement("canvas");plCv.width=plCv.height=PC;const plX=plCv.getContext("2d",{willReadFrequently:true});
const pmCv=document.createElement("canvas"),pmX=pmCv.getContext("2d",{willReadFrequently:true});
// Places of the fights are switched off for now (decided 12/6: not accurate enough yet). true = read them again.
const PLACES_ON=false;
let PLACEMAPS={};const FWHY=new WeakMap();   // why a fight's place stayed "?" (teaching material only, never saved)
// connected spots of pixels passing test(i) in an s x h picture -> [{n,x,y,w,h}] (x,y = centre)
function spots(d,s,h,test){
  const seen=new Uint8Array(s*h),out=[],st=[];
  for(let p=0;p<s*h;p++){if(seen[p]||!test(p*4))continue;seen[p]=1;st.push(p);let n=0,sx=0,sy=0,x0=1e9,x1=-1,y0=1e9,y1=-1;
    while(st.length){const q=st.pop(),x=q%s,y=(q-x)/s;n++;sx+=x;sy+=y;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=s||yy>=h)continue;const r=yy*s+xx;if(!seen[r]&&test(r*4)){seen[r]=1;st.push(r)}}}
    out.push({n,x:sx/n,y:sy/n,w:x1-x0+1,h:y1-y0+1})}
  return out;
}
// one minimap moment: a small copy (turned later), the death markers and the player's own icon, in fractions of the minimap
function mmMoment(t,withLoc){
  const W=video.videoWidth,H=video.videoHeight,r=mmRatio();
  const cv=document.createElement("canvas");cv.width=128;cv.height=Math.round(128*r);cv.getContext("2d").drawImage(video,W*MM.x,H*MM.y,W*MM.w,H*MM.h,0,0,cv.width,cv.height);
  const s=256,h=Math.round(s*r);pmCv.width=s;pmCv.height=h;pmX.drawImage(video,W*MM.x,H*MM.y,W*MM.w,H*MM.h,0,0,s,h);const d=pmX.getImageData(0,0,s,h).data;
  const blue=i=>{const R=d[i],G=d[i+1],B=d[i+2];return B>140&&B-R>80&&B-G>40},red=i=>{const R=d[i],G=d[i+1],B=d[i+2];return R>95&&R-G>60&&R-B>55&&G<85};
  const xs=[];[["b",blue],["r",red]].forEach(([c,f])=>spots(d,s,h,f).forEach(o=>{if(o.n>=5&&o.w>=4&&o.h>=4&&o.w<=16&&o.h<=16)xs.push({c,u:o.x/s,v:o.y/h})}));
  let own=null;
  if(withLoc){const yl=i=>{const R=d[i],G=d[i+1],B=d[i+2];return R>215&&G>195&&R-B>45&&Math.abs(R-G)<35};
    const c=spots(d,s,h,yl).filter(o=>o.n>=8&&o.w>=6&&o.h>=6&&o.w<=24&&o.h<=24&&Math.max(o.w,o.h)<=1.8*Math.min(o.w,o.h));
    if(c.length===1)own={u:c[0].x/s,v:c[0].y/h}}
  let loc=null;if(withLoc){loc=document.createElement("canvas");loc.width=296;loc.height=48;loc.getContext("2d").drawImage(video,W*0.03,H*0.004,W*0.16,H*0.036,0,0,296,48)}
  return{t,cv,xs,own,loc};
}
function plMask(cv,deg){
  plX.setTransform(1,0,0,1,0,0);plX.fillStyle="#000";plX.fillRect(0,0,PC,PC);plX.translate(PC/2,PC/2);plX.rotate(deg*Math.PI/180);
  const nh=PN*cv.height/cv.width;plX.drawImage(cv,-PN/2,-nh/2,PN,nh);plX.setTransform(1,0,0,1,0,0);
  const d=plX.getImageData(0,0,PC,PC).data,m=new Float64Array(PC*PC);
  for(let i=0;i<PC*PC;i++){const r=d[i*4],g=d[i*4+1],b=d[i*4+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);m[i]=mx-mn<22&&mn>120&&mx<215?1:0}return m;
}
function plSpec(m,cap){const n=PC*PC,re=new Float64Array(n),im=new Float64Array(n);let s=0;for(let i=0;i<n;i++){re[i]=cap?Math.min(m[i],cap)/cap:m[i];s+=re[i]}s/=n;for(let i=0;i<n;i++)re[i]-=s;fft2(re,im,PC,false);return{re,im}}
function plCorr(A,B){
  const n=PC*PC,re=new Float64Array(n),im=new Float64Array(n);
  for(let i=0;i<n;i++){const xr=A.re[i]*B.re[i]+A.im[i]*B.im[i],xi=A.im[i]*B.re[i]-A.re[i]*B.im[i],m=Math.hypot(xr,xi)+1e-9;re[i]=xr/m;im[i]=xi/m}
  fft2(re,im,PC,true);let bi=0;for(let i=1;i<n;i++)if(re[i]>re[bi])bi=i;
  let dy=Math.floor(bi/PC),dx=bi%PC;if(dy>PC/2)dy-=PC;if(dx>PC/2)dx-=PC;return{score:re[bi],dy,dx};
}
// best turn (1°) and shift of a moment onto the map picture; around = a known angle to search near
function plFit(ref,cv,around){
  let best={score:-1};const tryD=d=>{const c=plCorr(ref,plSpec(plMask(cv,d)));if(c.score>best.score)best={...c,deg:d}};
  if(around==null){for(let d=0;d<360;d+=10)tryD(d);const d0=best.deg;for(let d=d0-5;d<=d0+5;d++)if(d!==d0)tryD(d)}
  else{const w=arguments[3]||3;for(let d=around-w;d<=around+w;d++)tryD(d)}
  return best;
}
function plAdd(acc,m,dy,dx){for(let y=0;y<PC;y++){const yy=y+dy;if(yy<0||yy>=PC)continue;for(let x=0;x<PC;x++){const xx=x+dx;if(xx<0||xx>=PC||!m[y*PC+x])continue;acc[yy*PC+xx]+=1}}}
// a point of the minimap (fractions) on the map picture
function plTo(m,u,v){const f=m.fit;if(!f)return null;const x=(u-0.5)*PN,y=(v-0.5)*PN*m.cv.height/m.cv.width,a=f.deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  return{x:x*c-y*s+PC/2+f.dx,y:x*s+y*c+PC/2+f.dy}}
// fit all moments of one map together (a fixed minimap needs no turning)
async function plBuild(ms,fixed){
  if(fixed){ms.forEach(m=>{m.fit={deg:0,dy:0,dx:0,score:1}});return}
  const order=ms.slice().sort((a,b)=>a.t-b.t);if(!order.length)return;
  const acc=new Float64Array(PC*PC);plAdd(acc,plMask(order[0].cv,0),0,0);let ref=plSpec(acc,4),k=0;
  for(let i=0;i<order.length;i++){if(ctl.signal.aborted)throw{code:"cancelled"};const m=order[i];
    if(i%10===0){prog(0.994,"ミニマップから地図を組み立てています…("+i+"/"+order.length+")");await new Promise(r=>setTimeout(r,0))}
    // a moment 2-4 s after a fitted one is turned about the same: look near that angle first
    const pv=order[i-1];let f=pv&&pv.fit0&&pv.fit0.score>=0.15&&m.t-pv.t<=4?plFit(ref,m.cv,pv.fit0.deg,10):null;if(!f||f.score<0.15)f=plFit(ref,m.cv,null);m.fit0=f;if(f.score>=0.12){plAdd(acc,plMask(m.cv,f.deg),f.dy,f.dx);if(++k%8===0)ref=plSpec(acc,4)}}
  ref=plSpec(acc,4);
  for(let i=0;i<order.length;i++){if(ctl.signal.aborted)throw{code:"cancelled"};const m=order[i];
    if(i%10===0){prog(0.995,"ミニマップの向きを合わせています…("+i+"/"+order.length+")");await new Promise(r=>setTimeout(r,0))}
    let f=plFit(ref,m.cv,m.fit0&&m.fit0.score>=0.12?m.fit0.deg:null);if(f.score<0.12&&m.fit0&&m.fit0.score>=0.12)f=plFit(ref,m.cv,null);
    m.fit=f.score>=0.1?f:null;delete m.fit0}
}
// name of a map-picture point from the labelled spots around it
function plName(pts,p){
  if(!p||!pts.length)return null;const near=pts.map(q=>({q,d:Math.hypot(q.x-p.x,q.y-p.y)})).sort((a,b)=>a.d-b.d).slice(0,7).filter(o=>o.d<=9);
  if(!near.length||near[0].d>6)return null;const w={};let tot=0;near.forEach(o=>{const v=1/(1+o.d);w[o.q.key]=(w[o.q.key]||0)+v;tot+=v});
  const top=Object.entries(w).sort((a,b)=>b[1]-a[1])[0];if(top[1]/tot<0.6)return null;return pts.find(q=>q.key===top[0]).name;
}
// the deaths of one map: every kill feed kill gets the place of its new X (blue X = our player died, red X = an enemy).
// A kill left "?" keeps the reason in k._why (kept in the teaching material, to see what to fix next).
function plKills(jobsOfMap,pts){
  const D=(a,b)=>Math.hypot(a.p.x-b.p.x,a.p.y-b.p.y),P=(m,c)=>m.xs.filter(x=>x.c===c).map(x=>({p:plTo(m,x.u,x.v)})).filter(x=>x.p);
  for(const j of jobsOfMap){const F=j.r._feed,ms=j.mm||[];if(!F)continue;
    const groups={};F.kills.forEach(k=>{(groups[k.at]=groups[k.at]||[]).push(k)});
    for(const at of Object.keys(groups).map(Number).sort((a,b)=>a-b)){const g=groups[at];
      const before=ms.filter(m=>m.t<=at-1&&m.t>=at-4&&m.fit).pop(),afters=ms.filter(m=>m.t>=at+0.5&&m.t<=at+3.5&&m.fit);
      if(!before||!afters.length){g.forEach(k=>{k._why=!ms.length?"no_frames":!before?"no_before":"no_after"});continue}
      for(const c of ["r","b"]){const ks=g.filter(k=>(k.team==="us")===(c==="r"));if(!ks.length)continue;
        let done=false,why="no_x";const B=P(before,c);
        for(const af of afters){
          // every kill of this colour between the two moments counts: two quick kills give two new markers
          const need=F.kills.filter(k=>k.at>before.t&&k.at<=af.t&&(k.team==="us")===(c==="r")).length;
          const fr=P(af,c).filter(x=>B.every(y=>D(x,y)>3.5));
          if(!fr.length){why="no_x";continue}if(fr.length!==need){why=fr.length<need?"fewer_x":"more_x";continue}
          const names=fr.map(x=>plName(pts,x.p));if(names.some(n=>!n)){why="no_name";continue}
          if(fr.length===1){ks.forEach(k=>{k._p=names[0];k._xy=fr[0].p})}
          else if(names.every(n=>n===names[0]))ks.forEach(k=>{k._p=names[0]});else{why="mixed";continue}
          done=true;break}
        if(!done)ks.forEach(k=>{k._why=why})}
    }
  }
}
// picture of the fitted map with the labelled spots and the placed deaths (for checking, kept in the teaching material)
async function plPicture(ms,pts,kills){
  const S=4,cv=document.createElement("canvas");cv.width=cv.height=PC*S;const x=cv.getContext("2d");x.fillStyle="#000";x.fillRect(0,0,cv.width,cv.height);
  for(const m of ms.filter(m=>m.fit&&m.loc).slice(0,60)){const f=m.fit;x.save();x.globalAlpha=0.25;x.translate((PC/2+f.dx)*S,(PC/2+f.dy)*S);x.rotate(f.deg*Math.PI/180);
    const nh=PN*m.cv.height/m.cv.width;x.drawImage(m.cv,-PN/2*S,-nh/2*S,PN*S,nh*S);x.restore()}
  const keys=[...new Set(pts.map(p=>p.key))],col=k=>"hsl("+(keys.indexOf(k)*137%360)+",90%,60%)";
  pts.forEach(p=>{x.fillStyle=col(p.key);x.fillRect(p.x*S-2,p.y*S-2,4,4)});
  x.font="bold 11px sans-serif";keys.forEach(k=>{const q=pts.filter(p=>p.key===k),cx=q.reduce((a,p)=>a+p.x,0)/q.length,cy=q.reduce((a,p)=>a+p.y,0)/q.length;x.fillStyle="#fff";x.fillText(q[0].name,cx*S+4,cy*S)});
  kills.forEach(k=>{if(!k._xy)return;x.strokeStyle=k.team==="us"?"#ff4040":"#40a0ff";x.lineWidth=2;const X=k._xy.x*S,Y=k._xy.y*S;x.beginPath();x.moveTo(X-5,Y-5);x.lineTo(X+5,Y+5);x.moveTo(X+5,Y-5);x.lineTo(X-5,Y+5);x.stroke()});
  return await new Promise(r=>cv.toBlob(r,"image/jpeg",0.85));
}
// Small pictures of every round kept on this PC (so the recording itself can be deleted): every 2 seconds from the barrier drop,
// the whole screen (small) + minimap + kill feed, 8 moments per image. Used later when a question needs to look at a round.
let SNAPS={};
const SN={cw:860,ch:216,cols:2,rows:4};
function snapStart(){return{cvs:[],n:0}}
function snapAdd(sn,round,sec){
  try{
    const per=SN.cols*SN.rows,k=sn.n%per;
    if(k===0){const c=document.createElement("canvas");c.width=SN.cols*SN.cw;c.height=SN.rows*SN.ch;const x=c.getContext("2d");x.fillStyle="#000";x.fillRect(0,0,c.width,c.height);sn.cvs.push(c)}
    const c=sn.cvs[sn.cvs.length-1],x=c.getContext("2d"),ox=(k%SN.cols)*SN.cw,oy=Math.floor(k/SN.cols)*SN.ch,W=video.videoWidth,H=video.videoHeight;
    x.drawImage(video,0,0,W,H,ox,oy,384,216);
    const mw=Math.round(216*W*MM.w/(H*MM.h));x.drawImage(video,W*MM.x,H*MM.y,W*MM.w,H*MM.h,ox+384,oy,Math.min(mw,216),216);
    x.drawImage(video,W*0.68,H*0.05,W*0.32,H*0.2,ox+600,oy,260,Math.round(260*H*0.2/(W*0.32)));
    x.fillStyle="#F2B33D";x.fillRect(ox,oy,118,22);x.fillStyle="#000";x.font="bold 15px monospace";x.textBaseline="top";x.fillText("R"+round+" "+Math.floor(sec/60)+":"+String(Math.round(sec%60)).padStart(2,"0"),ox+4,oy+3);
    sn.n++;
  }catch(e){}
}
async function snapEnd(sn){const out=[];for(const c of sn.cvs)out.push(await new Promise(r=>c.toBlob(r,"image/jpeg",0.72)));return out.filter(Boolean)}
async function readKit(segs,me,maps,known,comps){
  const jobs=[];
  segs.forEach((rs,si)=>rs.forEach(r=>{
    // no exact barrier time (timer not read): still follow the alive counts and the fights (for the first kill, man-advantage),
    // from an estimated start, but never the player's own abilities (that would risk counting the buy phase)
    const exact=r._st!=null,base=exact?r._st:(r.start!=null?r.start+(r.n===1||r.n===13?45:37):null);if(base==null)return;
    const end=Math.min(r._next!=null?r._next-1:(r.plantAt!=null?r.plantAt+44:base+99),base+145,duration-0.3);
    // the player's own HUD only while we know they are alive (after death the HUD is a teammate's)
    const stop=!exact||r.myDead==null?null:r.myDead?Math.min(end,base+(r.myDeathT||0)-1):end;
    if(end>base+3)jobs.push({si,r,base,a:exact?base+1:Math.max(0,base-8),end,b:stop!=null&&stop>base+3?stop:null,died:!!r.myDead,me:me[si]});
  }));
  if(!jobs.length)return;
  // which horizontal scale fits the HUD (normal 16:9 or stretched 4:3)
  const probe=jobs.filter(j=>j.b!=null).slice(0,12).map(j=>j.a+4);let best=[-1,1];
  for(const kx of [1,4/3]){let n=0;for(const t of probe){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t);if(kitNow(kx).ok)n++}if(n>best[0])best=[n,kx]}
  const hud=best[0]>=Math.max(2,probe.length*0.3);KIT_KX=best[1];
  const events=[],refs=[];let done=0;
  for(const j of jobs){
    prog(0.99,"ラウンドの流れとスキルを確認しています… ("+(++done)+"/"+jobs.length+"ラウンド)");
    const S=[];
    const snap=snapStart(),kAt=j.r._feed?j.r._feed.kills.map(k=>k.at):[],fresh=PLACES_ON&&!(known&&known[j.si]);j.mm=[];
    for(let t=j.a;t<=j.end;t+=KSTEP){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t);let al=aliveNow();if(al[0]===0&&al[1]===0){const pv=S[S.length-1];al=pv?[pv.us,pv.en]:[5,5]}S.push({t,us:al[0],en:al[1],...(hud&&j.b!=null&&t<=j.b?kitNow(KIT_KX):{ok:false,bars:[],held:null})});snapAdd(snap,j.r.n,t-j.base);
      // minimap moments for the places: every 8 s (the location name + the yellow icon, both of the player being shown, alive or spectated) and around each kill
      const ownT=fresh&&Math.round((t-j.a)/KSTEP)%2===1,nearK=fresh&&kAt.some(a=>t>=a-4&&t<=a+5.5);
      if(ownT||nearK)j.mm.push(mmMoment(t,ownT))}
    try{const blobs=await snapEnd(snap);if(blobs.length)((SNAPS[j.si]=SNAPS[j.si]||{})[j.r.n]=blobs)}catch(e){}
    // An attack win without a plant needs kills: if nobody died in the window, the start was probably wrong - look wider (earlier)
    {const atkWin=(j.r.side==="attack")===(j.r.win===true);
      if(!j.r._feed&&j.r.win!=null&&atkWin&&!j.r.planted&&!S.some(x=>x.us<5||x.en<5)){
        const rs=segs[j.si],ri=rs.indexOf(j.r),pv=rs[ri-1],from=Math.max(pv&&pv.start!=null?pv.start+15:0,j.base-70);
        const extra=[];for(let t=from;t<j.a;t+=KSTEP){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t);const al=aliveNow();extra.push({t,us:al[0],en:al[1],ok:false,bars:[],held:null})}
        if(extra.some(x=>x.us<5||x.en<5)){S.unshift(...extra);j.a=from}
      }}
    j.S=S;
    // alive counts only go down in a round: accept a drop once it is seen twice in a row (or at the last look)
    const alv=[[0,5,5]];let cu=5,ce=5;
    for(let i=0;i<S.length;i++){const nx=S[i+1];
      const u=nx?Math.max(S[i].us,nx.us):S[i].us,e=nx?Math.max(S[i].en,nx.en):S[i].en;
      if(u<cu||e<ce){events.push({j,t:S[i].t,n:(cu-Math.min(cu,u))+(ce-Math.min(ce,e))});cu=Math.min(cu,u);ce=Math.min(ce,e);alv.push([Math.max(0,Math.round(S[i].t-j.base)),cu,ce])}}
    // the kill feed is exact (each kill once, with its team): use it instead of the portraits when it was read
    const dropMine=()=>{for(let q=events.length-1;q>=0;q--)if(events[q].j===j)events.splice(q,1)};
    if(j.r._feed){const F=j.r._feed;dropMine();alv.length=0;F.alv.forEach(x=>alv.push(x));
      const shift=F.base-j.base;if(shift)alv.forEach(x=>{if(x[0]>0)x[0]=Math.max(0,Math.round(x[0]+shift))});
      const g={};F.kills.forEach(k=>{(g[k.at]=g[k.at]||[]).push(k)});Object.keys(g).map(Number).sort((a,b)=>a-b).forEach(t=>events.push({j,t:Math.min(j.end,t+0.5),n:g[t].length}))}
    j.r.alv=alv;j.r.fights=[];
    const kr=known&&known[j.si]?(known[j.si].rounds||[]).find(x=>x.n===j.r.n):null;
    if(kr&&Array.isArray(kr.fights)){j.r.fights=kr.fights.map(f=>({...f}));dropMine()}   // already read from a teammate's recording of the same match
    // a couple of moments per round where the player is alive in their own view: minimap + location name, for the reference sheet
    if(j.b==null||!hud)continue;
    const A=S.filter(x=>x.t<=j.b);
    for(let i=1;i<A.length-1;i++)if(A[i].ok&&A[i].held==null&&A[i-1].held!=null&&A[i-1].held===A[i+1].held)A[i].held=A[i-1].held;   // one missed look in the middle of a hold
    const V=A.filter(x=>x.ok);if(V.length<2)continue;
    const h=[0,0,0,0];let hn=0;V.forEach((x,i)=>{if(x.held!=null){h[x.held]+=KSTEP;if(i===0||V[i-1].held!==x.held)hn++}});
    const maj=(arr,f)=>arr.filter(f).length*2>arr.length;
    const head=V.slice(0,3),tail=V.slice(-2),last=V[V.length-1];
    const us=maj(head,x=>x.bars[3]===1);
    let uu=false;if(us)for(let i=1;i<V.length;i++){if(V[i].bars[3]===0&&(V[i+1]?V[i+1].bars[3]===0:true)){uu=true;break}}
    j.r.kit={al:Math.round(j.b-j.a+1),h,hn,lf:last.bars.slice(0,3),dead:j.died,us,uu,ud:j.died&&maj(tail,x=>x.bars[3]===1),k:null,ku:null};
  }
  const W=video.videoWidth,H=video.videoHeight;
  // 1) location names of the reference moments (cheap text reading), per map
  const refBy={};
  // the same location name looks the same on screen: read each different-looking one once (the bright text pixels compared),
  // and give the others the name read for their look-alike (fewer, cheaper AI reads)
  const all=[];jobs.forEach(j=>(j.mm||[]).forEach(m=>{if(m.loc)all.push({si:j.si,t:m.t,loc:m.loc,m})}));
  const sigOf=cv=>{const w=148,h=24,x=cv.getContext("2d",{willReadFrequently:true});const c=document.createElement("canvas");c.width=w;c.height=h;const cx=c.getContext("2d",{willReadFrequently:true});cx.drawImage(cv,0,0,w,h);
    const d=cx.getImageData(0,0,w,h).data,b=new Uint8Array(w*h);let n=0;for(let i=0;i<w*h;i++){const v=Math.min(d[i*4],d[i*4+1],d[i*4+2]);b[i]=v>190?1:0;n+=b[i]}return{b,n}};
  const uniq=[];
  for(const c of all){const g=sigOf(c.loc);c.sig=g;
    const twin=uniq.find(u=>{if(u.si!==c.si||Math.abs(u.sig.n-g.n)>g.n*0.08+6)return false;let dif=0;for(let i=0;i<g.b.length;i++)dif+=g.b[i]!==u.sig.b[i];return dif<=Math.max(8,0.12*(g.n+u.sig.n)/2)});
    if(twin)(twin.twins=twin.twins||[]).push(c);else uniq.push(c)}
  refs.push(...uniq);
  for(let i=0;i<refs.length;i+=30){
    const part=refs.slice(i,i+30);prog(0.993,"マップの場所の名前を読み取っています…");
    const blob=await gridOf(part,330,52,3,(x,ox,oy,c)=>x.drawImage(c.loc,ox+34,oy+2,296,48));
    try{
      const r=await SAMPLE.json("Each numbered cell is the top-left corner of a VALORANT screen, where the game shows the name of the player's current location (e.g. 'A Main', 'Mid Courtyard', 'Defender Side Spawn'). Ignore any 'Client FPS' text. Copy the location name exactly as written for each cell (English or Japanese as shown), or \"-\" if there is none. Reply only JSON: {\"p\":[\"A Main\",\"-\"]}",{images:[blob],signal:ctl.signal,modelTier:"fast",task:"places"});
      const arr=Array.isArray(r.p)?r.p:[];
      part.forEach((c,k)=>{const v=String(arr[k]||"").trim().slice(0,40);if(!v||v==="-")return;c.m.name=v;(c.twins||[]).forEach(o=>{o.m.name=v});const L=(refBy[c.si]=refBy[c.si]||new Map());const key=v.toLowerCase().replace(/\s+/g,"");if(!L.has(key))L.set(key,{t:c.t,name:v})});
    }catch(e){if(e&&e.code==="cancelled")throw e}
  }
  // the location names the game showed also tell which map it is (more reliable than the minimap shape, e.g. with a rotating minimap)
  if(window.TLKit&&maps)Object.keys(refBy).forEach(si=>{const g=TLKit.guessMap([...refBy[si].values()].map(x=>x.name));if(g&&g.hits>=2&&g.hits>g.second&&maps[si]!==g.map)maps[si]=g.map});
  // 2) places of the deaths from the minimap (no AI): see plBuild / plKills
  const bySi={};jobs.forEach(j=>{(bySi[j.si]=bySi[j.si]||[]).push(j)});PLACEMAPS={};
  for(const si of Object.keys(bySi)){const js=bySi[si],ms=[].concat(...js.map(j=>j.mm||[]));
    if(ms.length>=6){
      const fixed=await mmFixed(ms.filter(m=>m.loc).slice(0,10).map(m=>m.t));
      await plBuild(ms,fixed);
      const pts=[];ms.forEach(m=>{if(m.own&&m.name&&m.fit){const p=plTo(m,m.own.u,m.own.v);if(p)pts.push({...p,name:m.name,key:m.name.toLowerCase().replace(/\s+/g,"")})}});
      plKills(js,pts);
      try{PLACEMAPS[si]=await plPicture(ms,pts,[].concat(...js.map(j=>j.r._feed?j.r._feed.kills:[])))}catch(e){}
    }
    js.forEach(j=>{delete j.mm})}
  // who killed whom: straight from the kill feed reading (player names voted across the whole map, colours read from the pixels),
  // one fight per kill feed line, never more (the old AI fight reader added the same death twice with different places)
  for(const j of jobs){const F=j.r._feed;if(!F||!F.kills.length)continue;if(known&&known[j.si]&&(j.r.fights||[]).length)continue;
    j.r.fights=F.kills.filter(k=>k.by||k.vic).map(k=>{const f={t:Math.max(0,Math.round(k.at-j.base)),k:k.by||"?",v:k.vic||"?",g:k.team==="us",p:k._p||"?"};f._t=k.at;if(k._why)FWHY.set(f,k._why);return f}).sort((x,y)=>x.t-y.t)}
  // the recording player's own fights: the place is the location name the game shows for them (exact, even with a rotating minimap)
  const own=[];
  for(const j of jobs){if(!PLACES_ON||!j.me||j.b==null)continue;const mine=agentKey(j.me);(j.r.fights||[]).forEach(f=>{if(f._t==null)return;
    if(f.g!==false&&agentKey(f.k)===mine&&f._t<=j.b+KSTEP)own.push({f,t:Math.min(f._t,j.b)});
    else if(agentKey(f.v)===mine)own.push({f,t:Math.max(j.a,j.b)})})}
  for(let i=0;i<own.length;i+=30){
    const part=own.slice(i,i+30);prog(0.998,"撃ち合いの場所を確認しています…");
    const blob=await gridOf(part,330,52,3,(x,ox,oy)=>x.drawImage(video,W*0.03,H*0.004,W*0.16,H*0.036,ox+34,oy+2,296,48));
    try{const r=await SAMPLE.json("Each numbered cell is the top-left corner of a VALORANT screen, where the game shows the name of the player's current location (e.g. 'A Main', 'Mid Courtyard'). Ignore any 'Client FPS' or 'Packet Loss' text. Copy the location name exactly as written for each cell, or \"-\" if there is none. Reply only JSON: {\"p\":[\"A Main\",\"-\"]}",{images:[blob],signal:ctl.signal,modelTier:"fast",task:"places"});
      const arr=Array.isArray(r.p)?r.p:[];part.forEach((c,k)=>{const v=String(arr[k]||"").trim().slice(0,40);if(v&&v!=="-")c.f.p=v});
    }catch(e){if(e&&e.code==="cancelled")throw e}
  }
  jobs.forEach(j=>(j.r.fights||[]).forEach(f=>{delete f._t}));
  // the recording player's kills (and kills while their ult was ready) from the fights
  for(const j of jobs){const kt=j.r.kit;if(!kt||!j.me)continue;const mine=agentKey(j.me);
    const ultAt=t=>{let v=null;for(const x of j.S)if(x.ok&&x.t<=j.base+t)v=x.bars[3]===1;return v};
    const ks=(j.r.fights||[]).filter(f=>f.g!==false&&agentKey(f.k)===mine);kt.k=ks.length;kt.ku=ks.filter(f=>ultAt(f.t)).length;
    const d=(j.r.fights||[]).find(f=>agentKey(f.v)===mine);if(d)kt.dp=d.p;kt.kp=ks.map(f=>f.p);
    delete j.S}
  jobs.forEach(j=>{delete j.S});
}
// Last chance for the first kill, after the whole-round pass: the first change of the alive counts (every 2 s) and the first fight
// read from the kill feed. Used only for rounds the quick search could not settle.
// The kill feed names (dozens per map, each with a team colour) are a second witness for who is in the match.
// An agent seen there on one team 2+ times replaces a portrait-read agent that the kill feed never shows on that team.
function reconcileComps(segs,compsBy){
  segs.forEach((rs,si)=>{const cs=compsBy&&compsBy[si];if(!cs)return;const cnt={left:{},right:{}};
    const add=(side,a)=>{if(a&&a!=="?")cnt[side][a]=(cnt[side][a]||0)+1};
    rs.forEach(r=>{(r.fights||[]).forEach(f=>{if(f.g===true){add("left",f.k);add("right",f.v)}else if(f.g===false){add("right",f.k);add("left",f.v)}});
      if(r.fk==="us"){add("left",r._fkByRaw);add("right",r._fkVicRaw)}else if(r.fk==="them"){add("right",r._fkByRaw);add("left",r._fkVicRaw)}});
    for(const side of ["left","right"]){
      const other=side==="left"?"right":"left";let list=(cs[side]||[]).slice();
      const seen=Object.entries(cnt[side]).filter(([a,n])=>n>=2&&!list.includes(a)&&!(cs[other]||[]).includes(a)).sort((a,b)=>b[1]-a[1]).map(([a])=>a);
      // (replacing portrait-read agents with kill feed names made things worse: the kill feed reads are not reliable enough either)
      if(list.length<5)for(const a of seen){if(list.length<5)list.push(a)}
      cs[side]=list.slice(0,5);
    }
    // names are now limited to the corrected composition
    const inMatch=(cs.left||[]).concat(cs.right||[]);
    rs.forEach(r=>{if(!r.fkBy&&r._fkByRaw&&inMatch.includes(r._fkByRaw))r.fkBy=r._fkByRaw;if(!r.fkVictim&&r._fkVicRaw&&inMatch.includes(r._fkVicRaw))r.fkVictim=r._fkVicRaw;
      if(r.fkBy&&!inMatch.includes(r.fkBy))r.fkBy=null;if(r.fkVictim&&!inMatch.includes(r.fkVictim))r.fkVictim=null;
      (r.fights||[]).forEach(f=>{if(f.k!=="?"&&!inMatch.includes(f.k))f.k="?";if(f.v!=="?"&&!inMatch.includes(f.v))f.v="?"});
      delete r._fkByRaw;delete r._fkVicRaw});
  });
}
function fillFirstKills(segs){
  segs.forEach(rs=>rs.forEach(r=>{
    const f=(Array.isArray(r.fights)?r.fights:[]).slice().sort((a,b)=>a.t-b.t)[0];
    if(r.fk==null&&!r._feed){
      const a=Array.isArray(r.alv)?r.alv.find(x=>x[1]<5||x[2]<5):null;
      if(a)r.fk=a[1]<5&&a[2]<5?(f&&f.g!=null?(f.g?"us":"them"):null):a[2]<5?"us":"them";
      else if(f&&f.g!=null)r.fk=f.g?"us":"them";
      if(r.fk!=null)r.fkFrom="timeline";
    }
    if(!r._feed&&r.fk&&f&&(f.g===(r.fk==="us"))){if(!r.fkBy&&f.k&&f.k!=="?")r.fkBy=f.k;if(!r.fkVictim&&f.v&&f.v!=="?")r.fkVictim=f.v}
  }));
  // the first killer is on the team that got the first kill, the victim on the other one: anything else is a misread
  segs.forEach((rs,si)=>{const cs=(lastCompsBy&&lastCompsBy[si])||{left:[],right:[]};if(!cs.left.length||!cs.right.length)return;
    rs.forEach(r=>{if(r.fk!=="us"&&r.fk!=="them")return;const own=r.fk==="us"?cs.left:cs.right,opp=r.fk==="us"?cs.right:cs.left;
      if(r.fkBy&&!own.includes(r.fkBy))r.fkBy=null;if(r.fkVictim&&!opp.includes(r.fkVictim))r.fkVictim=null})});
}

// ---------- training material (to teach TacLog's own recognizers) ----------
// Only when "精度向上のための教材を作る" is on in Settings. After the analysis, small crops of the screen (top bar with portraits,
// kill feed, minimap) are cut at known moments and labelled with what the analysis found (alive counts, who killed whom, place).
// Nothing is sent anywhere: a zip is made on this PC for the user to hand over.
let TRAIN=null;
const contribOn=()=>{try{return localStorage.getItem("taclog_contrib")==="1"}catch(e){return false}};
async function cropBlob(sx,sy,sw,sh,maxW){const W=video.videoWidth,H=video.videoHeight,w=Math.min(maxW||sw*W,sw*W),hh=Math.round(w*sh*H/(sw*W));
  const c=document.createElement("canvas");c.width=Math.round(w);c.height=hh;c.getContext("2d").drawImage(video,sx*W,sy*H,sw*W,sh*H,0,0,c.width,hh);
  return await new Promise(r=>c.toBlob(r,"image/jpeg",0.9))}
async function collectTraining(segs,maps,comps,me){
  if(!contribOn())return;
  TRAIN={items:[],meta:{file:fileName,w:video.videoWidth,h:video.videoHeight,maps,comps,me,made:new Date().toISOString(),
    aiFails:AI_FAILS,samples:LAST_SAMPLES.map(x=>({t:Math.round(x.t*10)/10,L:x.L??null,R:x.R??null,x:x.x??null,ai:x.ai||false})).slice(0,3000),
    names:TRAIN_NAMES,feed:segs.map(rs=>rs.map(r=>({n:r.n,score:r.score||null,win:r.win,side:r.side||null,planted:r.planted||null,site:r.site||null,st:r._st!=null?Math.round(r._st):null,how:r._stHow||(r._noStart?"conflict":r._st==null?"none":"timer"),fk:r.fk,fkBy:r.fkBy||null,fkVictim:r.fkVictim||null,kills:r._feed?r._feed.kills.map(k=>({t:k.t,team:k.team,read:k.read||null,by:k.by||null,vic:k.vic||null})):null})))}};
  const all=[];segs.forEach((rs,si)=>rs.forEach(r=>{if(r._st!=null&&Array.isArray(r.alv))all.push({si,r})}));
  let done=0;
  Object.keys(PLACEMAPS).forEach(si=>{if(PLACEMAPS[si])TRAIN.items.push({kind:"placemap",map:+si,label:{map:maps&&maps[si]||null},blob:PLACEMAPS[si]})});
  for(const {si,r} of all){
    prog(0.999,"精度向上の教材を作っています…("+(++done)+"/"+all.length+")");
    const end=Math.min(r._next!=null?r._next-1:r._st+100,r._st+145,duration-0.3);
    const stateAt=t=>{let s=[5,5];for(const [tt,u,e] of r.alv)if(tt<=t)s=[u,e];return s};
    // top bar: every 6 s, labelled with the confirmed alive counts (us, them). Skip the 3 s around a change (not sure which side of it).
    for(let t=r._st+2;t<=end;t+=6){const rel=t-r._st;if(r.alv.some(([tt])=>Math.abs(tt-rel)<3&&tt>0))continue;
      if(ctl.signal.aborted)throw{code:"cancelled"};await seek(t);
      TRAIN.items.push({kind:"topbar",t:Math.round(t*10)/10,map:si,round:r.n,label:{alive:stateAt(rel),score:r.score},blob:await cropBlob(SX0,SY0,SX1-SX0,SY1-SY0)})}
    // kill feed (+ minimap) at each fight read from the kill feed
    for(const f of (r.fights||[])){const t=r._st+f.t+0.5;if(t>=duration-0.3)continue;await seek(t);
      TRAIN.items.push({kind:"killfeed",t:Math.round(t*10)/10,map:si,round:r.n,label:{k:f.k,v:f.v,g:f.g},blob:await cropBlob(0.68,0.035,0.32,0.22)});
      if(PLACES_ON)TRAIN.items.push({kind:"minimap",t:Math.round(t*10)/10,map:si,round:r.n,label:{place:f.p,why:FWHY.get(f)||null,map:maps&&maps[si]||null},blob:await cropBlob(MM.x,MM.y,MM.w,MM.h)});
      // the moment before, for a place left "?" (to see whether the new X was there to find)
      if(PLACES_ON&&f.p==="?"&&t-2>0){await seek(t-2);TRAIN.items.push({kind:"minimap_before",t:Math.round((t-2)*10)/10,map:si,round:r.n,label:{why:FWHY.get(f)||null},blob:await cropBlob(MM.x,MM.y,MM.w,MM.h)})}}
  }
}
async function trainingZip(){
  if(!window.JSZip)await new Promise((res,rej)=>{const s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";s.onload=res;s.onerror=rej;document.head.append(s)});
  const z=new JSZip(),lines=[];
  TRAIN.items.forEach((it,i)=>{const name=it.kind+"/"+String(i).padStart(5,"0")+".jpg";z.file(name,it.blob);lines.push(JSON.stringify({file:name,kind:it.kind,t:it.t,map:it.map,round:it.round,label:it.label}))});
  z.file("labels.jsonl",lines.join("\n"));z.file("meta.json",JSON.stringify(TRAIN.meta,null,1));
  return z.generateAsync({type:"blob",compression:"STORE"});
}
// the operator's own teams: the teaching material goes to the operator automatically (no export, no attaching)
let KZ_SENT=null,KZ_ON=null;
async function kyozaiCheck(){if(KZ_ON)return KZ_ON;try{if(!window.APP||!APP.team)return{on:false};KZ_ON=await TL.api("/api/kyozai",{teamId:APP.team.id,check:true})}catch(e){KZ_ON={on:false,why:"check: "+e.message}}return KZ_ON}
async function kyozaiSend(blob,name){
  KZ_SENT="sending";KZ.redraw&&KZ.redraw();
  try{const b64=await new Promise((ok,ng)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(",")[1]);r.onerror=ng;r.readAsDataURL(blob)});
    const r=await TL.api("/api/kyozai",{teamId:APP.team.id,name,b64});KZ_SENT=r&&r.ok?"sent":"failed"}catch(e){KZ_SENT="failed:"+e.message;console.warn("kyozai",e)}
  KZ.redraw&&KZ.redraw()}
async function kyozaiAuto(){try{if(!TRAIN||!TRAIN.items.length)return;KZ_SENT=null;const c=await kyozaiCheck();if(!c||!c.on){KZ.redraw&&KZ.redraw();return}
  await kyozaiSend(await trainingZip(),kyozaiName())}catch(e){KZ_SENT="failed:"+e.message;KZ.redraw&&KZ.redraw()}}
const kyozaiName=()=>"taclog-kyozai-"+String(fileName||"rec").replace(/\.[^.]+$/,"").replace(/[^\w\-]+/g,"_")+".zip";
function downloadBlob(blob,name){const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove()}
async function exportTraining(btn){
  if(!TRAIN||!TRAIN.items.length)return;
  btn.disabled=true;const old=btn.textContent;btn.textContent="まとめています…";
  try{downloadBlob(await trainingZip(),kyozaiName());btn.textContent="書き出しました"}
  catch(e){btn.textContent=old;btn.disabled=false;alert("書き出せませんでした:"+(e&&e.message||e))}
}
// The last 3 training sets are also kept in this browser (TacLog's own storage, never uploaded), so starting another analysis
// before exporting does not lose them. Settings-free: older ones are replaced automatically.
const KZ={async dir(){const r=await navigator.storage.getDirectory();return r.getDirectoryHandle("kyozai",{create:true})},
  async save(){try{if(!navigator.storage||!navigator.storage.getDirectory||!TRAIN||!TRAIN.items.length)return;const blob=await trainingZip(),d=await KZ.dir();
    const f=await d.getFileHandle(Date.now()+"__"+kyozaiName(),{create:true}),w=await f.createWritable();await w.write(blob);await w.close();
    const all=await KZ.list();for(const x of all.slice(3)){try{await d.removeEntry(x.key)}catch(e){}}}catch(e){}},
  async list(){const out=[];try{const d=await KZ.dir();for await(const [key,hd] of d.entries()){const m=key.match(/^(\d+)__(.+)$/);if(m)out.push({key,at:+m[1],name:m[2],hd})}}catch(e){}return out.sort((a,b)=>b.at-a.at)}};
async function kyozaiPanel(){
  const host=$("file")&&$("file").closest("div");if(!host||document.getElementById("kzPanel"))return;
  const box=h("div",{id:"kzPanel",class:"small muted",style:"margin-top:6px"});host.after(box);
  const draw=async()=>{const all=await KZ.list(),c=await kyozaiCheck();box.replaceChildren();
    // status of the automatic sending (only the operator's own teams see anything)
    if(c&&c.why!=="not_owner_team"){const msg=c.on?(KZ_SENT==="sending"?"教材を運営に送っています…":KZ_SENT==="sent"?"✓ 教材は運営に自動で送りました(書き出しは不要です)。":KZ_SENT&&KZ_SENT.startsWith("failed")?"✗ 教材の送信に失敗しました: "+KZ_SENT.slice(7):"教材の自動送信: ON(分析が終わると自動で送ります)")
        :c.why==="no_token"?"✗ 教材の自動送信: OFF(Cloudflare に KYOZAI_GITHUB_TOKEN が入っていません)":"✗ 教材の自動送信: OFF("+(c.why||"不明")+")";
      box.append(h("div",{style:"margin-bottom:4px"},msg))}
    if(!all.length)return;
    box.append("保存してある教材(直近"+all.length+"回分): ");
    all.forEach(x=>{const b=h("button",{class:"btn small",type:"button",style:"margin:2px 4px"},new Date(x.at).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})+" の分");
      b.onclick=async()=>{try{downloadBlob(await x.hd.getFile(),x.name)}catch(e){alert("書き出せませんでした")}};box.append(b);
      if(c&&c.on){const s=h("button",{class:"btn small",type:"button",style:"margin:2px 4px 2px 0"},"運営に送る");s.onclick=async()=>{try{await kyozaiSend(await x.hd.getFile(),x.name)}catch(e){}};box.append(s)}})};
  KZ.redraw=draw;draw();
}
setTimeout(()=>kyozaiPanel().catch(()=>{}),1500);
// First kill must be one of the two teams. For rounds still undecided (a trade within the same instant), read the kill feed right
// after it with the better model: the TOP (oldest) entry is the first kill; its colour says which team got it.
async function settleTies(segs){
  const W=video.videoWidth,H=video.videoHeight,cells=[];
  segs.forEach(rs=>rs.forEach(r=>{if(r.fk!=="tie")return;const t=r.fkT!=null?r.fkT:(r._st!=null&&Array.isArray(r.alv)&&r.alv[1]?r._st+r.alv[1][0]:null);if(t==null){r.fk=null;return}cells.push({r,t:Math.min(duration-0.3,t+0.6)})}));
  for(let i=0;i<cells.length;i+=12){
    const part=cells.slice(i,i+12);
    const blob=await gridOf(part,560,200,2,(x,ox,oy)=>x.drawImage(video,W*0.6,H*0.035,W*0.4,H*0.17,ox+36,oy,520,196));
    try{const r=await SAMPLE.json("Each numbered cell is the kill feed (top-right of a VALORANT screen) just after the first two kills of a round happened almost at the same time. The TOP line is the OLDEST kill = the first kill of the round. For each cell, is the top line green/teal (killer on the recording team) or red (killer on the enemy team)? Reply only JSON: {\"c\":[\"g\",\"r\",\"-\"]} (- = cannot see).",{images:[blob],signal:ctl.signal,modelTier:"default",task:"ties"});
      const arr=Array.isArray(r.c)?r.c:[];part.forEach((c,k)=>{const v=String(arr[k]||"").toLowerCase();c.r.fk=v==="g"?"us":v==="r"?"them":null});
    }catch(e){if(e&&e.code==="cancelled")throw e;part.forEach(c=>{c.r.fk=null})}
  }
}
function markMine(segs,me){
  segs.forEach((rs,si)=>{const mine=agentKey(me[si]);rs.forEach(r=>{
    if(!mine||!r.fk||r.fk==="tie"){r.myFk=null;r.myFd=null;return}
    const k=agentKey(r.fkBy),v=agentKey(r.fkVictim);
    r.myFk=r.fk==="us"?(k?k===mine:null):false;
    r.myFd=r.fk==="them"?(v?v===mine:null):false;
  })});
}
let lastErr=null;
// Free check on this PC for one frame: white digits of both scores (to notice a change) and the red spike icon.
const locCv=document.createElement("canvas");locCv.width=200;locCv.height=24;const locX=locCv.getContext("2d",{willReadFrequently:true});
function localSig(){
  const c=crop();locX.drawImage(video,c.sx,c.sy,c.sw,c.sh,0,0,200,24);const d=locX.getImageData(0,0,200,24).data;
  const reg=(x0,x1)=>{const v=[];for(let y=3;y<21;y++)for(let x=Math.round(x0*200);x<Math.round(x1*200);x++){const i=(y*200+x)*4,mx=Math.max(d[i],d[i+1],d[i+2]),mn=Math.min(d[i],d[i+1],d[i+2]);v.push(mn>205&&mx-mn<35?100:0)}return v};
  let red=0,n=0;for(let y=0;y<24;y++)for(let x=76;x<124;x++){const i=(y*200+x)*4;n++;if(d[i]>160&&d[i+1]<80&&d[i+2]<90)red++}
  return{mL:reg(0.13,0.33),mR:reg(0.67,0.87),spike:red/n>0.06};
}
function sigDist(a,b){const f=(x,y)=>{let s=0;for(let i=0;i<x.length;i++)s+=Math.abs(x[i]-y[i]);return s/x.length};return Math.max(f(a.mL,b.mL),f(a.mR,b.mR))}
let lastReads=0;
// Read the score/timer tiles at the given times with the AI (52 tiles per image, up to 6 images per request, 3 requests at once)
async function readTimes(ts){
  const p=plan(),out=new Array(ts.length).fill(null),jobs=[];
  for(let c=0;c<ts.length;c+=PER_IMG*p.per){
    const part=ts.slice(c,c+PER_IMG*p.per),blobs=[];
    for(let i=0;i<part.length;i+=PER_IMG)blobs.push(await buildImage(part.slice(i,i+PER_IMG),i+1));
    const job=readTiles(blobs,1,part.length).catch(e=>{if(e&&e.code==="cancelled")throw e;if(e&&["not_granted","sampling_disabled","rate_limited","images_unavailable"].includes(e.code))throw e;return[]})
      .then(arr=>{part.forEach((_,k)=>out[c+k]=arr[k])});
    job.catch(()=>{});jobs.push(job);
    while(jobs.length-jobs.filter(j=>j.done).length>=3){await Promise.race(jobs.filter(j=>!j.done).map(j=>j.then(()=>{j.done=true},()=>{j.done=true})))}
  }
  await Promise.all(jobs);return out;
}
async function sparseScores(loc,readFn,onProg){
  const samples=[];
  // 2) Split into stretches where the score stays the same
  const segOf=new Array(loc.length).fill(0);let seg=0;
  for(let i=1;i<loc.length;i++){
    const d=sigDist(loc[i],loc[i-1]),nx=loc[i+1]?sigDist(loc[i+1],loc[i]):0;
    if(d>12&&nx<=8)seg++;            // changed, and stays like that
    segOf[i]=seg;
  }
  // 3) Ask the AI only about a few moments
  const reads=new Map();             // index -> parsed tile
  const want=new Set();
  const segIdx={};loc.forEach((x,i)=>{(segIdx[segOf[i]]=segIdx[segOf[i]]||[]).push(i)});
  Object.values(segIdx).forEach(ix=>{
    if(loc[ix[ix.length-1]].t-loc[ix[0]].t<16)return;   // too short to be a round (flicker, other screens)
    const t0=loc[ix[0]].t,t1=loc[ix[ix.length-1]].t;
    for(let t=t0+44;t<=t1;t+=100){let k=ix.find(i=>loc[i].t>=t&&!loc[i].spike);if(k==null)k=ix[Math.floor(ix.length/2)];want.add(k)}
    if(t1-t0<44)want.add(ix[Math.floor(ix.length/2)]);
  });
  for(let i=1;i<loc.length;i++)if(loc[i].spike&&!loc[i-1].spike)want.add(i-1);   // just before the plant: the timer tells when it was planted
  // never leave more than ~90 seconds without any reading (in case the PC check is confused, e.g. bright backgrounds)
  {const all=[...want].sort((x,y)=>x-y);let last=-1e9;for(let i=0;i<loc.length;i++){if(all.includes(i)){last=loc[i].t;continue}if(loc[i].t-last>=90&&!loc[i].spike){want.add(i);last=loc[i].t}}}
  const readNow=async(label)=>{
    const ix=[...want].filter(i=>!reads.has(i)).sort((x,y)=>x-y);want.clear();if(!ix.length)return 0;
    onProg(label+"("+ix.length+"コマ)");
    const res=await readFn(ix.map(i=>loc[i].t));ix.forEach((i,k)=>reads.set(i,parseTile(res[k])));return ix.length;
  };
  await readNow("AIが要所の画面を読み取っています…");
  // 4) Check: a round can only add 1 point. If two readings jump more, or a round has no usable timer, read a little more.
  for(let pass=0;pass<8;pass++){
    const ok=[...reads.entries()].filter(([i,r])=>r.L!=null&&r.R!=null).sort((x,y)=>x[0]-y[0]);
    for(let k=1;k<ok.length;k++){
      const [ia,a]=ok[k-1],[ib,b]=ok[k];if(ib-ia<2)continue;
      const ta=a.L+a.R,tb=b.L+b.R,reset=tb===0&&ta>=3;
      const unfinished=reset&&Math.max(a.L,a.R)<13;                    // new map, but the last one did not reach 13 yet: maybe its last rounds were not read
      const jump=unfinished||(!reset&&(tb-ta>1||b.L<a.L||b.R<a.R));  // rounds skipped (or a new map whose 0-0 was not read yet)
      const missed=!reset&&tb-ta===1&&segOf[ia]===segOf[ib]&&loc[ib].t-loc[ia].t>24;   // a change the PC check did not see: find roughly where
      if(jump||missed){   // read the middle of the widest stretch between ia and ib that has no reading yet (closest to ib first)
        const rr=[];for(let i=ia;i<=ib;i++)if(reads.has(i))rr.push(i);let g=null;
        for(let q=rr.length-1;q>0;q--){if(rr[q]-rr[q-1]>1&&(!g||rr[q]-rr[q-1]>g[1]-g[0]))g=[rr[q-1],rr[q]]}
        if(g){let m=Math.floor((g[0]+g[1])/2);if(loc[m].spike){for(let i=g[0]+1;i<g[1];i++)if(!loc[i].spike){m=i;break}}want.add(m)}
      }
    }
    Object.values(segIdx).forEach(ix=>{
      if(loc[ix[ix.length-1]].t-loc[ix[0]].t<60)return;
      const rs=ix.filter(i=>reads.has(i)),good=rs.some(i=>{const x=reads.get(i).x;return typeof x==="number"&&x>30&&x<=100});
      if(good||!rs.some(i=>reads.get(i).L!=null))return;
      const last=Math.max(...rs),nt=loc[last].t+30,k=ix.find(i=>loc[i].t>=nt&&!loc[i].spike&&!reads.has(i));if(k!=null)want.add(k);
    });
    if(!(await readNow("念のため、もう少し読み取っています…")))break;
  }
  // 5) Give every sample a score. Between two readings with different scores, put the change where it most likely happened:
  //    the timer of the later reading tells when its round started (more reliable), otherwise the biggest change of the score digits on screen.
  const okR=[...reads.entries()].filter(([i,r])=>r.L!=null&&r.R!=null).sort((x,y)=>x[0]-y[0]);
  const sc=new Array(loc.length).fill(null);
  if(okR.length){
    for(let i=okR[0][0];i<loc.length;i++)sc[i]=okR[okR.length-1][1];
    for(let k=0;k<okR.length;k++){
      const [ia,a]=okR[k],nx=okR[k+1];
      if(!nx){for(let i=ia;i<loc.length;i++)sc[i]=a;break}
      const [ib,b]=nx;let cut=ib;                                  // first index that gets the score of b
      if(a.L!==b.L||a.R!==b.R){
        let byTimer=null;
        if(typeof b.x==="number"&&b.x>30&&b.x<=100){const change=loc[ib].t-(100-b.x)-30-5;for(let i=ia+1;i<=ib;i++)if(loc[i].t>=change){byTimer=i;break}}
        if(byTimer!=null)cut=byTimer;
        else{let best=-1;for(let i=ia+1;i<=ib;i++){const d=sigDist(loc[i],loc[i-1]);if(d>best){best=d;cut=i}}}
      }
      for(let i=ia;i<ib;i++)sc[i]=i<cut?a:b;
    }
  }
  loc.forEach((l,i)=>{
    const own=reads.get(i),x=l.spike?"S":own&&own.x!=null?own.x:null;   // the red spike icon seen on this PC wins over an AI reading of the same moment (it can misread the icon as a time)
    samples.push({t:l.t,L:sc[i]?sc[i].L:null,R:sc[i]?sc[i].R:null,x,ai:!!own,oL:own?own.L:null,oR:own?own.R:null});
  });
  return{samples,reads:reads.size};
}
async function firstError(list){for(const x of list){if(!x.fin)continue;try{await x.job}catch(e){return e}}return null}
// ---------- another view of a match the team already analysed ----------
// The score changes seen on this PC (free) are lined up with the saved match's round times (different recordings start at different
// moments, so find the time shift), confirmed with 2 cheap readings of the score, and the saved rounds are reused (results, plants,
// first kills, fights). Only this player's own numbers are read: their agent, when they died, abilities and ult (~2 yen a map).
async function fastPov(loc){
  if(!curFile||!curFile.lastModified)return false;
  const d=new Date(curFile.lastModified),iso=x=>new Date(d.getTime()+x*864e5).toISOString().slice(0,10);
  const {data}=await TL.sb.from("matches").select("id,map,comps,rounds,date").eq("team_id",APP.team.id).eq("game",APP.game||"valorant").gte("date",iso(-1)).lte("date",iso(1));
  const cands=(data||[]).filter(m=>(m.rounds||[]).length>=6&&(m.rounds||[]).every(r=>r.st!=null||r.win==null));
  if(!cands.length)return false;
  const ch=[];for(let i=1;i<loc.length;i++){const dd=sigDist(loc[i],loc[i-1]),nx=loc[i+1]?sigDist(loc[i+1],loc[i]):0;if(dd>12&&nx<=8)ch.push(loc[i].t)}
  if(ch.length<6)return false;
  const found=[];
  for(const m of cands){
    const ts=m.rounds.slice(1).map(r=>r.start);
    const hits=dd=>ts.filter(t=>ch.some(c=>Math.abs(c-(t+dd))<=6)).length;
    let best=null;for(const c of ch)for(const t of ts){const dd=c-t,h=hits(dd);if(!best||h>best.h)best={dd,h}}
    if(!best||best.h<Math.max(5,ts.length*0.6))continue;
    const sh=best.dd,lo=m.rounds[0].start+sh,hi=m.rounds[m.rounds.length-1].start+sh+60;
    if(lo<-30||hi>duration+120)continue;
    found.push({m,sh});
  }
  if(!found.length)return false;
  // the matched maps must cover this recording (otherwise a map nobody else analysed would be lost)
  const covered=ch.filter(c=>found.some(f=>c>=f.m.rounds[0].start+f.sh-20&&c<=f.m.rounds[f.m.rounds.length-1].start+f.sh+120)).length;
  if(covered<ch.length*0.8)return false;
  POVMODE=true;
  // confirm with 2 readings of the score per map
  prog(0.8,"チームのほかの人の分析と照らし合わせています…");
  const checks=[];found.forEach((f,fi)=>{const rs=f.m.rounds;[Math.floor(rs.length*0.3),Math.floor(rs.length*0.7)].forEach(k=>{const r=rs[k];if(r&&r.st!=null)checks.push({fi,r,t:Math.min(duration-0.5,r.st+f.sh+12)})})});
  const reads=await readTimes(checks.map(c=>c.t));
  const bad=new Set();checks.forEach((c,k)=>{const x=parseTile(reads[k]);if(x.L==null||x.R==null)return;const [a,b]=String(c.r.score||"").split("-").map(Number);if(x.L!==a||x.R!==b)bad.add(c.fi)});
  const ok=found.filter((_,fi)=>!bad.has(fi));
  if(!ok.length||ok.length<found.length){POVMODE=false;return false}
  ok.sort((a,b)=>(a.m.rounds[0].start+a.sh)-(b.m.rounds[0].start+b.sh));
  const segs=ok.map(f=>f.m.rounds.map((r,i,rs)=>{const nx=rs[i+1];const o={...r,start:Math.round(r.start+f.sh),plantAt:r.plantAt!=null?Math.round(r.plantAt+f.sh):null,_st:r.st!=null?r.st+f.sh:null,_next:nx?nx.start+f.sh:null};
    delete o.st;delete o.kit;delete o.myFk;delete o.myFd;delete o.myDead;delete o.myDeathT;return o}));
  lastCompsBy=ok.map(f=>f.m.comps&&f.m.comps.left?{left:f.m.comps.left,right:f.m.comps.right||[]}:{left:[],right:[]});
  const maps=ok.map(f=>f.m.map||null),known=ok.map(f=>f.m),comps=ok[0].m.comps&&ok[0].m.comps.left?{left:ok[0].m.comps.left,right:ok[0].m.comps.right||[]}:{left:[],right:[]};
  prog(0.9,"この録画の人の分を読み取っています…");
  const all=segs.flat().filter(r=>r._st!=null);
  await calibrate(all.slice(0,14).map(r=>r._st+3),all.slice(0,14).map(r=>Math.max(r._st+3,(r._next||r._st+100)-3)));
  const mm=await readMaps(segs,lastCompsBy);const me=mm.me;maps.forEach((x,i)=>{if(!x)maps[i]=mm.maps[i]});
  markMine(segs,me);
  await readMyDeaths(segs,me);
  await readKit(segs,me,maps,known,comps);
  segs.forEach(rs=>rs.forEach(r=>{if(r._st!=null)r.st=Math.round(r._st);delete r._st;delete r._next}));
  lastResult={fast:true,coach:COACH,snaps:SNAPS,segs,comps,starts:segs.map(rs=>({side:(rs.find(r=>r.n===1)||{}).side||"attack",auto:true})),maps,me,samples:loc.length,read:loc.length};
  POVMODE=false;prog(1,"完了しました(チームのほかの人の分析と合わせました)");
  return true;
}
async function runAnalysis(){
  if(!duration)return false;
  ctl=new AbortController();$("go").disabled=true;$("stop").hidden=false;$("result").hidden=true;
  const p=plan(),times=[];for(let i=0;i<p.n;i++)times.push(3+i*p.iv);
  const samples=[];LAST_SAMPLES=samples;AI_FAILS=[];lastErr=null;AI_ERR=null;SNAPS={};COACH={};POVMODE=false;lastCompsBy=null;TRAIN_NAMES=[];let limitHit=null;
  try{
    // monthly map limit (Japan time) + bought extra maps. Check before spending anything.
    const LIMIT_MSG=l=>"今月の分析は上限("+l+"マップ分)に達しました。設定画面の「追加マップ」(10マップ500円)を買うと続けて分析できます。来月の1日になると、また分析できます。";
    try{const{data}=await TL.sb.rpc("maps_month",{t:APP.team.id});const d=Array.isArray(data)?data[0]:data;
      if(d&&d.lim!=null&&d.used>=d.lim&&!(d.extra>0)){limitHit=d.lim;if(!(APP.team.plan==="org"||APP.team.pov_option)){lastErr={code:"monthly_map_limit",message:LIMIT_MSG(d.lim)};prog(0,lastErr.message);return false}}}catch(e){}
    prog(0,"VALORANTの動画か確認しています…");
    const g=await isValorant();
    if(!g.ok){lastErr={code:"not_valorant",message:"VALORANTの動画ではないため、読み込みませんでした"+(g.what?"("+g.what+")":"")+"。"};prog(0,lastErr.message);return false}
    // 1) Look at every sample on this PC (free): has the score changed? is the spike icon (red) shown instead of the timer?
    const loc=[];
    for(let i=0;i<times.length;i++){
      if(ctl.signal.aborted)throw{code:"cancelled"};
      if(i%10===0)prog(i/times.length*0.75,"録画を確認しています… "+fmt(times[i])+" / "+fmt(duration));
      await seek(times[i]);loc.push({t:times[i],...localSig()});
    }
    // 2) Another player of the team already analysed this match? Then reuse its rounds (cheap: only this player's own numbers are read).
    try{if(await fastPov(loc))return true}catch(e){if(e&&e.code==="cancelled")throw e;POVMODE=false}
    if(limitHit!=null){lastErr={code:"monthly_map_limit",message:LIMIT_MSG(limitHit)};prog(0,lastErr.message);return false}
    const sp=await sparseScores(loc,readTimes,(m)=>prog(0.8,m));sp.samples.forEach(x=>samples.push(x));
    lastReads=sp.reads;
    if(!buildRounds(samples,"attack").some(rs=>rs.length)){lastErr={code:"no_rounds",message:AI_ERR?"AIの読み取りに失敗したため、ラウンドを見つけられませんでした(エラー: "+(AI_ERR.status||"")+" "+String(AI_ERR.message||"").slice(0,160)+")。":"ラウンドを見つけられませんでした(試合の画面が映っていない録画かもしれません)。"};prog(0,lastErr.message);return false}
    prog(0.93,"エージェント構成を読み取っています…");
    const compsBy=await readCompsFor(buildRounds(samples,"attack"));lastCompsBy=compsBy;const comps=compsBy[0]||{left:[],right:[]};
    let segs=buildRounds(samples,"attack");
    prog(0.95,"攻守を判定しています…");
    const byIcon=await iconSides(segs,samples);
    const cands=[];segs.forEach((rs,si)=>{if(!byIcon[si])rs.filter(r=>r.n<=3||(r.n>=13&&r.n<=15)).forEach(r=>cands.push({si,n:r.n,t:firstBuy(r,samples)}))});
    const sides=cands.length?await readSides(cands.slice(0,12)):[];const votes={};
    cands.slice(0,12).forEach((c,k)=>{const v=sides[k];if(v==="attack"||v==="defense"){const st=startFrom(c.n,v);(votes[c.si]=votes[c.si]||{attack:0,defense:0})[st]++}});
    const starts=segs.map((rs,si)=>{if(byIcon[si])return{side:byIcon[si],auto:true};const v=votes[si];if(v&&v.attack!==v.defense)return{side:v.attack>v.defense?"attack":"defense",auto:true};return{side:$("mSide").value,auto:false}});
    segs=buildRounds(samples,"attack").map((rs,si)=>rs.map(r=>({...r,side:sideOf(r.n,starts[si].side)})));
    prog(0.955,"最後のラウンドの勝敗を確認しています…");
    await readFinals(segs);
    await findRestarts(segs);
    await findStarts(segs,samples);
    prog(0.96,"ファーストキルを読み取っています…");
    await readFirstKills(segs,samples);
    prog(0.97,"設置したサイトを読み取っています…");
    const pc=[];segs.forEach((rs,si)=>rs.forEach((r,ri)=>{if(r.plantAt!=null)pc.push({si,ri,t:Math.min(duration-0.2,r.plantAt+4)})}));
    const sites=await readSites(pc);pc.forEach((c,k)=>{segs[c.si][c.ri].site=sites[k]||null});
    prog(0.99,"マップと、配信者のエージェントを確認しています…");
    const mm=await readMaps(segs,compsBy),maps=mm.maps,me=mm.me;markMine(segs,me);
    await readMyDeaths(segs,me);
    let known=[];try{known=await knownMatches(segs,maps)}catch(e){known=[]}
    await readKit(segs,me,maps,known,comps);
    reconcileComps(segs,compsBy);fillFirstKills(segs);markMine(segs,me);markVoid(segs);
    TRAIN=null;try{await collectTraining(segs,maps,comps,me)}catch(e){if(e&&e.code==="cancelled")throw e}
    KZ.save().then(()=>KZ.redraw&&KZ.redraw()).catch(()=>{});kyozaiAuto();
    segs.forEach(rs=>rs.forEach(r=>{if(r._st!=null)r.st=Math.round(r._st);delete r._st;delete r._next;delete r._feed;delete r._fkRow;delete r._noStart;delete r._stHow}));
    prog(1,"完了しました");
    lastResult={compsBy,coach:COACH,snaps:SNAPS,segs,comps,starts,maps,me,samples:samples.length,read:samples.filter(s=>s.L!=null).length};
    showResult();
    return true;
  }catch(e){
    const msg=e&&e.code==="cancelled"?"止めました。":e&&e.code==="not_granted"?"AIの利用が許可されなかったため、分析できません。":e&&e.code==="rate_limited"?"AIの利用回数の上限に達しました。しばらく待ってからもう一度試してください。":e&&e.code==="images_unavailable"?"この環境では画像をAIに送れないため、分析できません。":"分析中に問題が起きました。もう一度試してください。";
    prog(0,msg);lastErr={code:e&&e.code||"error",message:msg};
    return false;
  }finally{$("go").disabled=false;$("stop").hidden=true}
}
$("go").onclick=()=>runAnalysis();
$("stop").onclick=()=>ctl&&ctl.abort();

function showResult(){
  const R=lastResult,box=$("result");box.hidden=false;box.replaceChildren();
  const rate=R.samples?Math.round(R.read/R.samples*100):0;
  if(!R.segs.length||!R.segs[0].length){box.append(h("div",{class:"status"},"ラウンドを見つけられませんでした(読み取れた画面 "+rate+"%)。試合の画面(上のスコアと残り時間)が映っている録画か確認してください。"));return}
  if(TRAIN&&TRAIN.items.length){const mb=(TRAIN.items.reduce((a,x)=>a+(x.blob?x.blob.size:0),0)/1e6).toFixed(1);const b=h("button",{class:"btn small",type:"button"},"精度向上の教材を書き出す("+TRAIN.items.length+"枚・約"+mb+"MB)");b.onclick=()=>exportTraining(b);box.append(h("div",{class:"row"},b,h("span",{class:"small muted"},"書き出したzipを運営に送ると、読み取りの精度向上に使われます(画面の一部の小さな画像だけで、録画や声は入りません)。")))}
  box.append(h("div",{class:"row"},h("span",{class:"pill win"},"読み取れた画面 "+rate+"%"),h("span",{class:"pill"},R.segs.length>1?R.segs.length+"マップ分":"1マップ"),
    R.comps.left.length?h("span",{class:"pill mute"},"自チーム:"+R.comps.left.join(" / ")):null,R.comps.right.length?h("span",{class:"pill mute"},"相手:"+R.comps.right.join(" / ")):null,
    (()=>{const all=R.segs.flat(),n=all.filter(r=>r.fk!=null).length;return h("span",{class:"pill "+(n>=all.length*0.9?"win":"warn"),title:"ファーストキルがどちらのチームに入ったか判定できたラウンド"},"ファーストキル判定 "+n+"/"+all.length)})(),
    R.coach&&Object.keys(R.coach).length?h("span",{class:"pill warn",title:"観戦している画面なので、チームの数字と撃ち合いだけを記録しました(個人のスキルや生存は、選手本人の録画から取ります)"},"コーチ・観戦視点"):null));
  R.segs.forEach((rs,si)=>{
    const w=rs.filter(r=>r.win===true).length,l=rs.filter(r=>r.win===false).length;
    box.append(h("h3",{style:"margin:6px 0 0;font:700 16px var(--f-display)"},(R.segs.length>1?"マップ"+(si+1)+" ・ ":"")+(R.maps&&R.maps[si]?(((window.TACLOG_MAPS||[]).find(m=>m[0]===R.maps[si])||[0,R.maps[si]])[1])+" ・ ":"")+rs.length+"ラウンド ・ "+w+"勝 "+l+"敗"+(rs.some(r=>r.win==null)?"(最後のラウンドは判定なし)":"")));
    box.append(h("div",{class:"tblbox"},h("table",{class:"tbl"},h("thead",{},h("tr",{},["R","攻守","結果","ファーストキル","設置","サイト","設置時の残り","動画の位置"].map(x=>h("th",{},x)))),
      h("tbody",{},rs.map(r=>h("tr",{},h("td",{class:"num"},r.n),h("td",{},sideJa(r.side)),h("td",{},r.win==null?h("span",{class:"pill mute"},"?"):r.win?h("span",{class:"pill win"},"勝ち"):h("span",{class:"pill loss"},"負け")),
        h("td",{},(r.fk==="us"?"自チーム":r.fk==="them"?"相手":"—")+(r.fkBy?":"+r.fkBy+(r.fkVictim?"→"+r.fkVictim:""):"")+(r.myFk?" ★配信者":"")+(r.myFd?" ✕配信者":"")+(r.myDead===false?" ・配信者生存":r.myDead===true?" ・配信者"+r.myDeathT+"秒で死亡":"")),h("td",{},r.planted?(r.side==="attack"?"自チームが設置":"相手が設置"):"—"),h("td",{},r.site||"—"),h("td",{class:"num"},r.plant!=null?mmss(r.plant):"—"),h("td",{class:"num"},fmt(r.plantAt??r.start))))))));
  });
  if(R.segs.every(rs=>rs.every(r=>!r.fk)))box.append(h("div",{class:"notice"},"この録画ではファーストキルを読み取れませんでした。画面上の顔アイコン(生存状況)の位置がいつもと違う可能性があります。試合中の画面のスクリーンショットを1枚お問い合わせから送ってください。"));
  if(R.segs.length>1)box.append(h("p",{class:"small muted",style:"margin:0"},"途中でスコアが0-0に戻ったので、別のマップとして分けました。"));
  box.append(h("p",{class:"small muted",style:"margin:0"},"マップは録画のミニマップから自動で判定しました。違っていたら、保存後に試合チャンネルで直せます。設置時の残り時間は、読み取り間隔の半分くらいの誤差があります。ファーストキルは生存人数の変化から1秒単位で判定し、その瞬間のキルログから取った人を読んでいます。"+(R.starts&&R.starts.every(x=>x.auto)?" 攻守は画面の表示から自動で判定しました。":" 攻守を自動で判定できなかったマップは、手順2で選んだ「最初の攻守」を使っています。")));
  const cc=compsCheck(R,box);
  const save=h("button",{type:"button",class:"btn primary"},"この結果を保存する");
  save.onclick=async()=>{save.disabled=true;try{
    const sv=await saveLast({date:$("mDate").value,opp:$("mOpp").value.trim(),map:$("mMap").value,yt:$("mYt").value.trim()});
    save.textContent=sv&&sv.merged&&!sv.created?"同じ試合にまとめました(別の視点)":"保存しました";APP.reloadMatches();box.append(h("div",{class:"row"},h("a",{class:"btn",href:"#ask"},"AIに質問する →")))}catch(e){box.append(h("div",{class:"notice"},TL.errText(e)));save.disabled=false}};
  box.append(h("div",{class:"row"},save));cc.bind(save);
}

// Agents are the one thing a picture reader can mix up (Viper/Vyse, Fade/Killjoy...). Show the real portraits from the recording
// next to what was read, so the person confirms or fixes the 10 agents before saving. Names already used in the rounds follow the fix.
// ---------- agent portraits checked by people (shared sample book) ----------
// After analysis the person confirms the 10 agents next to their faces. Those faces (24x24, game art only) are kept as samples,
// and later analyses compare each top-bar face with them: a clear match replaces the AI's guess. The AI is only a fallback.
const PV=24,pvCv=document.createElement("canvas");pvCv.width=PV;pvCv.height=PV;const pvX=pvCv.getContext("2d",{willReadFrequently:true});
function slotBox(i){const W=video.videoWidth,H=video.videoHeight,sl=SLOTS||defaultSlots(),cx=W*(SX0+sl.cols[i]/SW*(SX1-SX0)),half=0.0165*W*(sl.k||1);return{x:cx-half*0.65,y:H*(SY0+0.013),w:half*1.3,h:H*0.048}}
function slotVec(i){const b=slotBox(i);pvX.drawImage(video,b.x,b.y,b.w,b.h,0,0,PV,PV);const d=pvX.getImageData(0,0,PV,PV).data,v=new Uint8Array(PV*PV*3);for(let k=0;k<PV*PV;k++){v[k*3]=d[k*4];v[k*3+1]=d[k*4+1];v[k*3+2]=d[k*4+2]}return v}
const vecB64=v=>btoa(String.fromCharCode.apply(null,v));
const b64Vec=s=>{const b=atob(s),v=new Uint8Array(b.length);for(let i=0;i<b.length;i++)v[i]=b.charCodeAt(i);return v};
function nv(v){const n=v.length;let m=0;for(let i=0;i<n;i++)m+=v[i];m/=n;const o=new Float32Array(n);let q=0;for(let i=0;i<n;i++){o[i]=v[i]-m;q+=o[i]*o[i]}q=Math.sqrt(q)||1;for(let i=0;i<n;i++)o[i]/=q;return o}
const dotv=(a,b)=>{let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i];return s};
// The face book: every confirmed face (24x24) is kept per agent and team side. A face is compared with each agent's average face,
// also with the other team's faces turned left-right (the game mirrors the enemy portraits), sliding a little because the slot
// position is only estimated. Tested: same agent 0.68-0.78, different agents at most 0.39.
let FACE_TM=null;   // average faces of the face book (also used to refuse saving a face that clearly is someone else)
const PVB=32;const pbCv=document.createElement("canvas");pbCv.width=pbCv.height=PVB;const pbX=pbCv.getContext("2d",{willReadFrequently:true});
function slotWins(i){const b=slotBox(i),k=PVB/PV,cx=b.x+b.w/2,cy=b.y+b.h/2;pbX.drawImage(video,cx-b.w*k/2,cy-b.h*k/2,b.w*k,b.h*k,0,0,PVB,PVB);
  const d=pbX.getImageData(0,0,PVB,PVB).data,out=[];
  for(const oy of [0,4,8])for(const ox of [0,2,4,6,8]){const v=new Uint8Array(PV*PV*3);for(let y=0;y<PV;y++)for(let x=0;x<PV;x++){const s=((y+oy)*PVB+(x+ox))*4,t=(y*PV+x)*3;v[t]=d[s];v[t+1]=d[s+1];v[t+2]=d[s+2]}out.push(nv(v))}
  return out}
const mirrorV=v=>{const o=new Float32Array(v.length);for(let y=0;y<PV;y++)for(let x=0;x<PV;x++)for(let c=0;c<3;c++)o[(y*PV+x)*3+c]=v[(y*PV+(PV-1-x))*3+c];return o};
// Faces the image matching could not name: the analysis waits and shows them, the person picks the agent (no guessing).
// Their choice is saved as new samples later, so the same agent is matched by image next time.
async function askComps(segs,compsBy){
  for(let si=0;si<segs.length;si++){
    const c=compsBy[si]||(compsBy[si]={left:[],right:[]});["left","right"].forEach(k=>{c[k]=(c[k]||[]).slice(0,5);while(c[k].length<5)c[k].push("")});
    if(c.left.every(Boolean)&&c.right.every(Boolean))continue;
    const r0=segs[si].find(r=>r._st!=null);if(!r0)continue;
    $("progText").textContent="照合できなかった顔があります。エージェントを選んでください…";
    await seek(Math.min(duration-0.3,r0._st+3));
    const sl=SLOTS||defaultSlots(),W=video.videoWidth,H=video.videoHeight,half=0.0165*W*(sl.k||1);
    const face=i=>{const cv=document.createElement("canvas");cv.width=cv.height=84;cv.style.cssText="width:100%;max-width:84px;aspect-ratio:1;border-radius:6px;background:#111;display:block;margin:0 auto 4px";
      const cx=W*(SX0+sl.cols[i]/SW*(SX1-SX0));cv.getContext("2d").drawImage(video,cx-half,H*SY0,half*2,H*(SY1-SY0),0,0,84,84);return cv};
    await new Promise(done=>{
      const sels={left:[],right:[]},btn=h("button",{class:"btn",type:"button"},"この構成で分析を続ける"),msg=h("p",{class:"small muted",style:"margin:0"});
      const check=()=>{const bad=["left","right"].some(k=>{const v=sels[k].map(s=>s.value);return v.some(x=>!x)||new Set(v).size<5});btn.disabled=bad;msg.textContent=bad?"10人全員を選んでください(同じチームに同じエージェントは選べません)。":""};
      const grid=side=>h("div",{style:"display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px"},[0,1,2,3,4].map(k=>{
        const s=h("select",{class:"input",style:"min-width:0;width:100%;padding:4px 6px;font-size:13px"+(c[side][k]?"":";outline:2px solid var(--accent)")},h("option",{value:""},"—"),AGENTS.map(a=>h("option",{value:a},a)));
        s.value=c[side][k]||"";s.onchange=check;sels[side].push(s);return h("div",{},face(side==="left"?k:k+5),s)}));
      const ov=h("div",{style:"position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.72);display:grid;place-items:center;padding:16px;overflow:auto"},
        h("div",{class:"card",style:"max-width:720px;width:100%;display:grid;gap:10px"},
          h("b",{},(segs.length>1?"マップ"+(si+1)+"の":"")+"エージェント構成を選んでください"),
          h("p",{class:"small muted",style:"margin:0"},"枠が光っている顔は、保存してある見本と照合できませんでした(初めて出てきたエージェントなど)。顔を見て選んでください。選んだ顔は見本として保存され、次からは自動で照合されます。"),
          h("div",{class:"small"},"自チーム"),grid("left"),h("div",{class:"small"},"相手チーム"),grid("right"),msg,btn));
      btn.onclick=()=>{["left","right"].forEach(k=>{c[k]=sels[k].map(s=>s.value)});ov.remove();done()};
      document.body.append(ov);check();
    });
  }
}
async function libComps(segs,compsBy){
  let lib=[];try{const{data}=await TL.sb.from("agent_portraits").select("agent,side,px").order("id",{ascending:false}).limit(4000);lib=(data||[]).filter(x=>AGENTS.includes(x.agent)).map(x=>({agent:x.agent,side:x.side,v:nv(b64Vec(x.px))}))}catch(e){return}
  if(!lib.length)return;
  // one average face per agent and side
  const T={};lib.forEach(L=>{const k=L.agent+"|"+L.side,t=T[k]||(T[k]={agent:L.agent,side:L.side,sum:new Float32Array(L.v.length),n:0});for(let i=0;i<L.v.length;i++)t.sum[i]+=L.v[i];t.n++});
  const tm=Object.values(T).map(t=>({agent:t.agent,side:t.side,v:nv(t.sum),m:null}));tm.forEach(t=>{t.m=mirrorV(t.v)});FACE_TM=tm;
  for(let si=0;si<segs.length;si++){
    const rs=segs[si].filter(r=>r._st!=null).slice(0,6);if(!rs.length)continue;
    const ws=[];for(const r of rs){if(ctl.signal.aborted)throw{code:"cancelled"};await seek(Math.min(duration-0.3,r._st+3));ws.push([...Array(10).keys()].map(i=>slotWins(i)))}
    const cs=compsBy[si]||(compsBy[si]={left:[],right:[]});
    for(const side of ["left","right"]){
      const cand=[];
      for(let k=0;k<5;k++){const i=side==="left"?k:k+5,votes={},top={};let n=0;
        for(const w of ws){const best={};
          for(const t of tm){const ref=t.side===side?t.v:t.m;let sc=-1;for(const x of w[i]){const d=dotv(x,ref);if(d>sc)sc=d}
            if(t.side!==side)sc-=0.03;   // a mirrored face from the other team counts a little less than one of this side
            if(!(t.agent in best)||sc>best[t.agent])best[t.agent]=sc}
          const o=Object.entries(best).sort((a,b)=>b[1]-a[1]);if(!o.length)continue;
          if(o[0][1]>=0.6&&(!o[1]||o[0][1]-o[1][1]>=0.1)){votes[o[0][0]]=(votes[o[0][0]]||0)+1;n++;top[o[0][0]]=Math.max(top[o[0][0]]||0,o[0][1])}}
        const w=Object.entries(votes).sort((a,b)=>b[1]-a[1])[0];
        if(w&&w[1]>=2&&w[1]*2>n)cand.push({k,agent:w[0],s:w[1]+top[w[0]]})}
      // one agent per team: the clearest match keeps it
      cand.sort((a,b)=>b.s-a.s);const used=new Set(),list=(cs[side]||[]).slice(0,5);while(list.length<5)list.push("");
      for(const c of cand){if(used.has(c.agent))continue;used.add(c.agent);const old=list.indexOf(c.agent);if(old>=0&&old!==c.k)list[old]="";list[c.k]=c.agent}
      cs[side]=list;
    }
  }
}
async function savePortraits(R){
  const rows=[];(R.pvecs||[]).forEach((vs,si)=>{const c=(R.compsBy&&R.compsBy[si])||R.comps;if(!vs||!c)return;
    vs.forEach((v,i)=>{const side=i<5?"left":"right",a=(c[side]||[])[i%5];if(!v||!a||!AGENTS.includes(a))return;
      if(FACE_TM){const x=nv(b64Vec(v)),best={};FACE_TM.forEach(t=>{const sc=dotv(x,t.side===side?t.v:t.m)-(t.side===side?0:0.03);if(!(t.agent in best)||sc>best[t.agent])best[t.agent]=sc});
        const o=Object.entries(best).sort((p,q)=>q[1]-p[1]);if(o.length&&o[0][0]!==a&&o[0][1]>=0.65&&o[0][1]-(best[a]??-1)>=0.2){console.warn("face not saved: looks like",o[0][0],"not",a);return}}
      rows.push({agent:a,side,px:v})})});
  if(rows.length)try{const{error}=await TL.sb.from("agent_portraits").insert(rows);if(error)console.warn("agent_portraits",error)}catch(e){}
}
function compsCheck(R,box){
  const checks=[];
  R.segs.forEach((rs,si)=>{
    const c=(R.compsBy&&R.compsBy[si])||R.comps;if(!c)return;
    c.left=(c.left||[]).slice(0,5);c.right=(c.right||[]).slice(0,5);while(c.left.length<5)c.left.push("");while(c.right.length<5)c.right.push("");
    if(R.compsBy)R.compsBy[si]=c;
    const r0=rs.find(r=>r.st!=null);
    // one enlarged portrait above each choice, cut from the top bar right after the barrier drop (everyone alive, so every slot is filled)
    const sl=SLOTS||defaultSlots(),pics=[];
    const pic=()=>{const cv=document.createElement("canvas");cv.width=72;cv.height=72;cv.style.cssText="width:100%;max-width:72px;aspect-ratio:1;border-radius:6px;background:#111;display:block;margin:0 auto 4px";pics.push(cv);return cv};
    if(r0)(async()=>{try{await seek(Math.min(duration-0.3,r0.st+3));const W=video.videoWidth,H=video.videoHeight,half=0.0165*W*(sl.k||1);
      pics.forEach((cv,i)=>{const cx=W*(SX0+sl.cols[i]/SW*(SX1-SX0));cv.getContext("2d").drawImage(video,cx-half,H*SY0,half*2,H*(SY1-SY0),0,0,72,72)});
      (R.pvecs=R.pvecs||[])[si]=[...Array(10).keys()].map(i=>vecB64(slotVec(i)))}catch(e){}})();
    const other=side=>side==="left"?"right":"left";
    const ok=h("span",{class:"pill warn"},"未確認");const st={done:false};checks.push(st);
    const confirm=()=>{st.done=true;ok.textContent="確認済み";ok.className="pill win";gate()};
    const sel=(side,i)=>{const s=h("select",{class:"input",style:"min-width:0;width:100%;padding:4px 6px;font-size:13px"},h("option",{value:""},"—"),AGENTS.map(a=>h("option",{value:a},a)));s.value=c[side][i]||"";
      s.onchange=()=>{const was=c[side][i],now=s.value;c[side][i]=now;
        // rename in this map's rounds, only where the old name cannot belong to the other team
        if(was&&now&&!c[other(side)].includes(was))rs.forEach(r=>{["fkBy","fkVictim"].forEach(k=>{if(r[k]===was)r[k]=now});(r.fights||[]).forEach(f=>{if(f.k===was)f.k=now;if(f.v===was)f.v=now})});
        if(R.me&&R.me[si]===was&&side==="left")R.me[si]=now;confirm()};return s};
    const grid=(side,off)=>h("div",{style:"display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px"},[0,1,2,3,4].map(i=>h("div",{},pic(),sel(side,i))));
    const lg=grid("left"),rg=grid("right");
    const b=h("button",{class:"btn small",type:"button"},"見比べて、合っている");b.onclick=confirm;
    box.append(h("div",{class:"card",style:"padding:10px;display:grid;gap:8px"},
      h("div",{class:"row"},h("b",{},(R.segs.length>1?"マップ"+(si+1)+"の":"")+"エージェント構成"),ok),
      h("div",{class:"small muted"},"顔の画像は録画から切り出したものです。下の名前と見比べて、違うところだけ直してください。似ているエージェント(ヴァイパーとヴァイス、レイズとウェイレイなど)はAIが間違えやすいので、ここで必ず確かめてから保存します。"),
      h("div",{class:"small muted"},"自チーム(画面の左側)"),lg,h("div",{class:"small muted"},"相手(画面の右側)"),rg,h("div",{class:"row"},b)));
  });
  let saveBtn=null;const gate=()=>{if(saveBtn){const all=checks.every(x=>x.done);saveBtn.disabled=!all;saveBtn.title=all?"":"エージェント構成を確認すると保存できます"}};
  return{bind:btn=>{saveBtn=btn;gate()}};
}

// Several players may record the same scrim from their own view. A recording whose rounds match a match already saved
// (same day ±1, same map or unknown, same round results) is attached to it as another point of view instead of a new match,
// so team numbers are counted once and each player's own numbers are kept per view (match_povs).
// A teammate may have analysed the same match already (date of the recording ±1 day, same map, same round results): its fights can be reused.
async function knownMatches(segs,maps){
  if(!curFile||!curFile.lastModified)return[];
  const d=new Date(curFile.lastModified),iso=x=>new Date(d.getTime()+x*864e5).toISOString().slice(0,10);
  const {data}=await TL.sb.from("matches").select("id,map,rounds").eq("team_id",APP.team.id).eq("game",APP.game||"valorant").gte("date",iso(-1)).lte("date",iso(1));
  return segs.map((rs,si)=>(data||[]).find(m=>(!maps[si]||!m.map||m.map===maps[si])&&sameMatch(m.rounds||[],rs)&&(m.rounds||[]).some(r=>Array.isArray(r.fights)&&r.fights.length))||null);
}
const resStr=rs=>rs.map(r=>r.win===true?"W":r.win===false?"L":"?").join("");
function sameMatch(a,b){ // a, b: round lists
  const A=resStr(a),B=resStr(b);if(Math.min(A.length,B.length)<6||Math.abs(A.length-B.length)>2)return false;
  let same=0,cmp=0;for(let i=0;i<Math.min(A.length,B.length);i++){if(A[i]==="?"||B[i]==="?")continue;cmp++;if(A[i]===B[i])same++}
  return cmp>=6&&same/cmp>=0.9;
}
const povRounds=rs=>rs.map(r=>({n:r.n,side:r.side,win:r.win,fk:r.fk??null,fkBy:r.fkBy??null,fkVictim:r.fkVictim??null,myFk:r.myFk??null,myFd:r.myFd??null,myDead:r.myDead??null,myDeathT:r.myDeathT??null,kit:r.kit??null,alv:r.alv??null,fights:r.fights??null}));
async function findSame(date,map,rs,part){
  if(!date)return null;
  const d=new Date(date+"T00:00:00"),iso=x=>new Date(d.getTime()+x*864e5).toISOString().slice(0,10);
  const {data}=await TL.sb.from("matches").select("id,map,rounds,part").eq("team_id",APP.team.id).eq("game",APP.game||"valorant").gte("date",iso(-1)).lte("date",iso(1));
  return (data||[]).find(m=>(!map||!m.map||m.map===map)&&sameMatch(m.rounds||[],rs))||null;
}
async function savePov(matchId,si,R){
  if(R.coach&&R.coach[si])return;   // a coach / spectator view has no player of its own: team numbers only
  const {error}=await TL.sb.from("match_povs").insert({match_id:matchId,team_id:APP.team.id,agent:(R.me&&R.me[si])||"",file:fileName,rounds:povRounds(R.segs[si])});
  if(error&&!/match_povs/.test(error.message||""))throw error;   // before 007_match_povs.sql is run, just skip the per-view data
}
async function keepSnaps(matchId,si,R){try{if(window.TLSnaps&&R.snaps&&R.snaps[si])await TLSnaps.save(matchId,R.snaps[si])}catch(e){}}
async function saveLast(meta){
  const R=lastResult;if(!R||!R.segs.length||!R.segs[0].length)throw new Error("ラウンドを見つけられませんでした。");
  const out={created:0,merged:0};
  for(let si=0;si<R.segs.length;si++){
    const map=(si===0&&meta.map)?meta.map:((R.maps&&R.maps[si])||"");
    let same=null;try{same=await findSame(meta.date,map,R.segs[si],si+1)}catch(e){same=null}
    if(same){await savePov(same.id,si,R);await keepSnaps(same.id,si,R);out.merged++;continue}
    const{data,error}=await TL.sb.rpc("save_match",{t:APP.team.id,m:{date:meta.date||"",opp:meta.opp||"",map,start_side:(R.starts&&R.starts[si]?R.starts[si].side:$("mSide").value),yt:meta.yt||"",file:fileName,part:si+1,comps:(c=>({...c,left:(c.left||[]).filter(Boolean),right:(c.right||[]).filter(Boolean),me:(R.me&&R.me[si])||null}))((R.compsBy&&R.compsBy[si])||R.comps),rounds:R.segs[si]}});
    if(error)throw error;
    if(data){await savePov(data,si,R);await keepSnaps(data,si,R)}
    out.created++;
  }
  await savePortraits(R);
  return out;
}
window.ANALYZER={loadFile,runAnalysis,saveLast,result:()=>lastResult,error:()=>lastErr,stop:()=>ctl&&ctl.abort()};

})();
