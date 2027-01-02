import { S, answers, blankAnswers } from "./state.mjs";
import { STEPS } from "./steps.mjs";
import { missing, prune } from "./wizard.mjs";
import { ID_STEPS, MULTI_STEPS, legacyState, openScenario } from "./scenario-id.mjs";
import { notice, page } from "./ui/page.mjs";
import { hasSequence, moveBy, stop } from "./ui/diagram.mjs";
import { render } from "./ui/render.mjs";
import { config } from "./config.mjs";

// The page: read what the server stamped in, wire the buttons, open the shared link or start empty.
Object.assign(config, JSON.parse(document.getElementById("app-config").textContent));
document.getElementById("b-reset").onclick=()=>{stop();Object.assign(S,blankAnswers());page.cur="product";try{localStorage.removeItem("iwb")}catch(e){};notice("");render()};
document.getElementById("b-sample").onclick=()=>{stop();Object.assign(S,{product:"ai",deploy:"konnect",version:"2.4",caller:"agents",target:"a2a",cred:"cc",idp:"ki",record:"principals",access:"subcg",plans:["none"],analytics:["konnect","agentan"]});page.cur="analytics";render();document.getElementById("result").scrollIntoView()};
document.addEventListener("keydown",e=>{if(!hasSequence()||document.getElementById("result").hidden)return;if(/** @type {Element} */(e.target).closest("button,input"))return;if(e.key==="ArrowRight")moveBy(1);if(e.key==="ArrowLeft")moveBy(-1);});
(function consent(){ // Google Consent Mode: denied by default (see <head>), updated on the visitor's choice
  let choice=null; try{choice=localStorage.getItem("iwb-consent")}catch(e){}
  const box=document.getElementById("consent"); box.hidden=!!choice;
  const set=(/** @type {"granted" | "denied"} */ v)=>{try{localStorage.setItem("iwb-consent",v)}catch(e){}; if(typeof window.gtag==="function") window.gtag("consent","update",{analytics_storage:v}); box.hidden=true};
  document.getElementById("c-accept").onclick=()=>set("granted");
  document.getElementById("c-decline").onclick=()=>set("denied");
})();
document.getElementById("appver").textContent=config.version==="dev"?"development build":"v"+config.version;
const shared=/\/s\/([^/]+)\/?$/.exec(location.pathname);
if(shared){ // a shared link wins over what this browser remembered
  const r=openScenario(decodeURIComponent(shared[1]));
  page.cur=missing()?.id||"analytics";
  notice(r.dropped||r.unknown?r.message:`Can't open ${shared[1]}: ${r.message}`, r.ok); // no dropped/unknown: the ID itself was rejected
} else {
  // the home page starts empty; answers this browser remembered are one click away
  let st=null; try{st=JSON.parse(localStorage.getItem("iwb")||"null")}catch(e){}
  if(st&&st.S&&st.S.product){
    const n=document.getElementById("notice"); n.hidden=false; n.className="notice info";
    n.textContent="This browser remembers answers from a previous visit.";
    const b=document.createElement("button"); b.className="btn"; b.id="b-resume"; b.textContent="Resume where you left off";
    b.onclick=()=>{ // copy known answers only; prune() then drops values the wizard doesn't offer
      for(const k of ID_STEPS) if(k in st.S) answers[k]=MULTI_STEPS.has(k)?(Array.isArray(st.S[k])?st.S[k].filter(v=>typeof v==="string"):[]):(typeof st.S[k]==="string"?st.S[k]:null);
      legacyState(S);page.cur=STEPS.some(x=>x.id===st.cur)?st.cur:"product";prune();notice("");render()}; n.appendChild(b);
  }
}
render();
