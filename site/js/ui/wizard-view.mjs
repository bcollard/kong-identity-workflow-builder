import { S, answers } from "../state.mjs";
import { STEPS } from "../steps.mjs";
import { answered, complete, label, missing, prune, visibleSteps } from "../wizard.mjs";
import { esc, page } from "./page.mjs";
import { render } from "./render.mjs";

/* ---------- render wizard ---------- */
export function renderStepper(){
  const vs=visibleSteps(); const el=document.getElementById("stepper"); el.innerHTML="";
  let open=true;
  vs.forEach((st,i)=>{
    const b=document.createElement("button");
    const done=answered(st); if(st.id===page.cur) b.setAttribute("aria-current","step");
    if(!open && st.id!==page.cur) b.disabled=true;
    b.className=done?"done":"";
    const val=st.multi?answers[st.id].map((/** @type {string} */ v)=>label(st,v)).join(", "):(answers[st.id]?label(st,answers[st.id]):"");
    b.innerHTML=`<span class="dot">${done?"✓":st.optional?"+":i+1}</span><span><span class="t">${st.title}</span><span class="v">${esc(val)||(st.optional?"Optional":"&nbsp;")}</span></span>`;
    b.onclick=()=>{page.cur=st.id;render()};
    el.appendChild(b); if(!done&&!st.optional) open=false;
  });
}
export function renderQuestion(){
  const st=STEPS.find(s=>s.id===page.cur), q=document.getElementById("question");
  const opts=st.options(S), vs=visibleSteps(), idx=vs.findIndex(s=>s.id===page.cur);
  // A multi-choice step with at most one enabled option besides "none" has nothing to combine: show it as single-choice.
  const multi=st.multi&&opts.filter(o=>!o.disabled&&o.v!=="none").length>1;
  const nextLabel=idx<vs.length-1?"Next":complete()?"View the workflow":"Build the workflow";
  const hint=st.optional&&complete()?"Optional. Your workflow is ready below. Select tools to add them to it."
    :multi?`${st.optional?"Optional. ":""}Select all that apply, then ${nextLabel}.`:"";
  q.innerHTML=`<div><span class="eyebrow">${st.optional?"Optional step":`Step ${idx+1} of ${vs.filter(s=>!s.optional).length}`}</span><h2>${st.ask}</h2></div>
    ${st.help?`<p class="help">${st.help(S)}</p>`:""}
    ${hint?`<p class="hint">${hint}</p>`:""}
    <div class="opts${multi?" multi":""}" role="${multi?"group":"radiogroup"}" aria-label="${st.title}"></div>
    <div class="nav"><button class="btn" id="b-back" ${idx===0?"disabled":""}>Back</button><span class="sp"></span>
      <button class="btn primary" id="b-next" ${st.optional||answered(st)?"":"disabled"}>${nextLabel}${multi&&answers[st.id].length&&!answers[st.id].includes("none")?` · ${answers[st.id].length} selected`:""}</button></div>`;
  const box=q.querySelector(".opts");
  opts.forEach(o=>{
    const sel=st.multi?answers[st.id].includes(o.v):answers[st.id]===o.v;
    const b=document.createElement("button"); b.className="opt"; b.setAttribute("aria-pressed",String(sel));
    if(o.disabled) b.setAttribute("aria-disabled","true");
    const tag=o.tag?`<span class="tag ${o.tag}">${o.tagText}</span>`:"";
    b.innerHTML=`<span class="l">${esc(o.label)} ${tag}</span><span class="s">${o.s||""}</span>${o.ex?`<span class="ex">${esc(o.ex)}</span>`:""}${o.disabled?`<span class="why">${esc(o.disabled)}</span>`:o.why?`<span class="why">${esc(o.why)}</span>`:""}`;
    b.onclick=()=>{ if(o.disabled) return;
      if(st.multi&&!multi) answers[st.id]=[o.v];
      else if(st.multi){ let a=answers[st.id]; if(o.v==="none") a=a.includes("none")?[]:["none"]; else { a=a.filter((/** @type {string} */ x)=>x!=="none"); a=a.includes(o.v)?a.filter((/** @type {string} */ x)=>x!==o.v):[...a,o.v]; } answers[st.id]=a; }
      else answers[st.id]=o.v;
      prune(); render();
      const done = !multi || (o.v==="none" && answers[st.id].includes("none"));   // "No plan" excludes every other choice: nothing left to pick
      if(done){ const n=vs[idx+1]; if(n&&STEPS.find(s=>s.id===n.id)) { page.cur=visibleSteps()[visibleSteps().findIndex(s=>s.id===st.id)+1]?.id||page.cur; render(); } }
    };
    box.appendChild(b);
  });
  document.getElementById("b-back").onclick=()=>{page.cur=vs[idx-1].id;render()};
  document.getElementById("b-next").onclick=()=>{ if(idx<vs.length-1){page.cur=vs[idx+1].id;render()} else {const miss=missing();if(miss){page.cur=miss.id;render();return}render();document.getElementById("result").scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"})} };
}
