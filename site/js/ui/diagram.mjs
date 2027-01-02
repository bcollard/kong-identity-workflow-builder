/** @import { ContextChange, Sequence } from "../types.d.ts" */
import { esc } from "./page.mjs";

/* ---------- result rendering ---------- */
/** @type {Sequence} */
let seq=null, step=0, /** @type {ReturnType<typeof setInterval>} */ timer=null, playing=false;
const NS="http://www.w3.org/2000/svg";
/** @param {string} tag @param {Record<string, string | number>} attrs @param {Element} [parent] */
export function sv(tag,attrs,parent){const e=document.createElementNS(NS,tag);for(const k in attrs)e.setAttribute(k,String(attrs[k]));parent&&parent.appendChild(e);return e}
const COL=120,PADL=10,Y0=100,DY=38;
/** @type {(id: string) => number} */
const lx=id=>PADL+seq.lanes.findIndex(l=>l.id===id)*COL+COL/2;
function drawSeq(){
  const n=seq.lanes.length, W=PADL*2+n*COL, H=Y0+seq.steps.length*DY+14, box=document.getElementById("diagram");
  box.innerHTML=""; const svg=sv("svg",{viewBox:`0 0 ${W} ${H}`,role:"img","aria-label":"Sequence diagram"},box);
  svg.style.minWidth=Math.max(680,W*.8)+"px";
  const defs=sv("defs",{},svg);
  for(const id of ["ah","aha"]){const m=sv("marker",{id,viewBox:"0 0 10 10",refX:9,refY:5,markerWidth:7,markerHeight:7,orient:"auto-start-reverse"},defs);sv("path",{d:"M0,0 L10,5 L0,10 z"},m)}
  const pl=seq.lanes.map((l,i)=>/** @type {const} */([l,i])).filter(([l])=>l.kind==="plugin");
  if(pl.length){const x1=PADL+pl[0][1]*COL+4,x2=PADL+(pl[pl.length-1][1]+1)*COL-4;sv("rect",{x:x1,y:8,width:x2-x1,height:H-14,rx:8,class:"band"},svg);const t=sv("text",{x:x1+10,y:22,class:"bandl"},svg);t.textContent=seq.band}
  seq.lanes.forEach((l,i)=>{const cx=PADL+i*COL+COL/2;sv("line",{x1:cx,y1:74,x2:cx,y2:H-6,class:"lane"},svg);
    const g=sv("g",{class:"hd "+l.kind},svg);sv("rect",{x:cx-COL/2+7,y:32,width:COL-14,height:40,rx:l.kind==="plugin"||l.kind==="idp"||l.kind==="store"?20:6},g);
    const a=sv("text",{x:cx,y:49,"text-anchor":"middle",class:"l1"},g);a.textContent=l.label;const b=sv("text",{x:cx,y:63,"text-anchor":"middle",class:"l2"},g);b.textContent=l.sub});
  seq.steps.forEach((s,i)=>{const y=Y0+i*DY,g=sv("g",{class:"msg",id:"m"+i},svg),xa=lx(s.f),xb=lx(s.t);
    if(s.f===s.t){sv("path",{d:`M${xa},${y-7} h20 v14 h-18`,"marker-end":"url(#ah)"},g);const right=seq.lanes.findIndex(l=>l.id===s.f)<n-3;const t=sv("text",{x:right?xa+28:xa-8,y:y+4,"text-anchor":right?"start":"end"},g);t.textContent=s.l}
    else{sv("line",{x1:xa,y1:y,x2:xb+(xb>xa?-3:3),y2:y,"marker-end":"url(#ah)"},g);if(s.l){const t=sv("text",{x:(xa+xb)/2,y:y-6,"text-anchor":"middle"},g);t.textContent=s.l}}});
  sv("circle",{r:6,cx:-20,cy:-20,class:"packet",id:"pk"},svg);
}
/** @type {[keyof ContextChange, string][]} */
const ROWS=[["claims","Token claims"],["credential","ctx.authenticated_credential"],["principal","ctx.authenticated_principal"],["consumer","Consumer"],["groups","Consumer Groups on the request"],["decision","Policy decisions"],["analytics","Recorded usage"]];
/** @param {number} i @param {boolean} [anim] */
function moveTo(i,anim){
  step=Math.max(0,Math.min(seq.steps.length-1,i));
  seq.steps.forEach((s,k)=>{const g=document.getElementById("m"+k);if(!g)return;g.setAttribute("class","msg "+(k<step?"past":k===step?"current":"future"));g.querySelectorAll("[marker-end]").forEach(p=>p.setAttribute("marker-end",k===step?"url(#aha)":"url(#ah)"))});
  const s=seq.steps[step];
  document.getElementById("sn").textContent=`${step+1} / ${seq.steps.length}`;
  document.getElementById("sh").textContent=s.h; document.getElementById("sp").textContent=s.p||s.l||"";
  /** @type {ContextChange} */ const acc={}; const ch=new Set(); seq.steps.slice(0,step+1).forEach((x,k)=>{if(x.set)for(const key of /** @type {(keyof ContextChange)[]} */(Object.keys(x.set))){acc[key]=x.set[key];if(k===step)ch.add(key)}});
  const kv=document.getElementById("kv"); kv.innerHTML="";
  for(const [k,lab] of ROWS){const v=k==="consumer"&&!acc.consumer?"none":acc[k];const div=document.createElement("div");if(ch.has(k))div.className="changed";
    div.innerHTML=`<dt>${lab}</dt><dd class="${v===undefined?"none":""}">${v===undefined?"—":esc(v)}</dd>`;kv.appendChild(div)}
  const pk=document.getElementById("pk"), put=(/** @type {number} */ x,/** @type {number} */ y)=>{pk.setAttribute("cx",String(x));pk.setAttribute("cy",String(y))}, hide=()=>pk.setAttribute("cx","-20");
  if(!anim||matchMedia("(prefers-reduced-motion: reduce)").matches){hide();return}
  const y=Y0+step*DY,xa=lx(s.f),xb=lx(s.t),t0=performance.now();
  const f=(/** @type {number} */ now)=>{const t=Math.min(1,(now-t0)/700),e=t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;
    if(s.f!==s.t){put(xa+(xb-xa)*e,y)}else{const d=e*52;put(d<20?xa+d:d<34?xa+20:xa+20-(d-34), d<20?y-7:d<34?y-7+(d-20):y+7)}
    if(t<1)requestAnimationFrame(f);else setTimeout(hide,300)};
  requestAnimationFrame(f);
}
function play(){stop();playing=true;document.getElementById("bp").textContent="Pause";moveTo(0,true);timer=setInterval(()=>{if(step>=seq.steps.length-1){stop();return}moveTo(step+1,true)},2100)}
export function stop(){playing=false;if(timer)clearInterval(timer);timer=null;const b=document.getElementById("bp");if(b)b.textContent="Play"}
/** Draw a sequence and stop on its last step.
 *  @param {Sequence} s */
export function showSequence(s){ seq=s; drawSeq(); moveTo(seq.steps.length-1,false); }
/** @param {number} n */
export function moveBy(n){ stop(); moveTo(step+n,true); }
export function togglePlay(){ playing?stop():play(); }
export const hasSequence = () => !!seq;
