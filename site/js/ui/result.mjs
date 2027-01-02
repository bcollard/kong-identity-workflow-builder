/** @import { TabId } from "../types.d.ts" */
import { WHO } from "../data.mjs";
import { S } from "../state.mjs";
import { STEPS } from "../steps.mjs";
import { complete, label } from "../wizard.mjs";
import { allowWhen, derive } from "../derive.mjs";
import { labMatch } from "../lab.mjs";
import { buildSeq, buildSeqEnroll, hasEnrollView } from "../sequence.mjs";
import { genDeclarative } from "../gen/declarative.mjs";
import { genApi } from "../gen/konnect-api.mjs";
import { genKongctlIdentity } from "../gen/kongctl-identity.mjs";
import { genTf } from "../gen/terraform.mjs";
import { highlight } from "../highlight.mjs";
import { e2eStatus } from "../results.mjs";
import { applyPlan, outputTabs } from "../plan.mjs";
import { scenarioId } from "../scenario-id.mjs";
import { BASE, all, esc } from "./page.mjs";
import { moveBy, showSequence, stop, togglePlay } from "./diagram.mjs";

let /** @type {TabId} */ tab="decl", seqView="steady";   // seqView: steady | enroll (Token Vault first call)
export function renderResult(){
  const r=document.getElementById("result");
  if(!complete()){r.hidden=true;return}
  r.hidden=false; const d=derive(S); const ENR=hasEnrollView(d); if(!ENR) seqView="steady";
  const pickSeq=()=>seqView==="enroll"?buildSeqEnroll(S,d):buildSeq(S,d);
  const lab=labMatch(S);
  const CFG={decl:genDeclarative(S,d),kid:genKongctlIdentity(S,d),api:genApi(S,d),tf:genTf(S,d)};
  const tabs=outputTabs(S,CFG);
  const PLAN=applyPlan(S,d,CFG,tabs);
  const E2E=e2eStatus(S,CFG);
  const TABNAME={decl:d.ai?(S.deploy==="konnect"?"kongctl · gateway":"deck ai sync"):"decK",kid:"kongctl · identity",api:"Konnect API",tf:"Terraform"};
  const ROLE={required:"required",recommended:"recommended",choice:"either",partial:"partial"};
  if(!tabs.includes(tab)) tab="decl";
  const summary=[
    ["Product",`${S.product==="ai"?`AI Gateway ${S.version}`:S.product==="ai1"?`Kong Gateway ${S.version} + AI plugins (AI Gateway 1.x)`:`Kong Gateway ${S.version}`} · ${S.deploy==="konnect"?"Konnect":"self-managed"}`],
    ["Caller",`${WHO[S.caller].label}s${d.aiAny?" → "+d.tgt.kind+"s":d.portal?" → API package "+d.tgt.pkg:""}`],
    ["Credential",S.cred==="apikey"?(d.portal?"Portal-issued API keys":"API keys"):`${S.cred==="oidc"?"OIDC login":d.portal?"OAuth client credentials via DCR":"OAuth client credentials"} · ${d.idp.label}`],
    ["Identity record",S.record==="claims"?`Token claims (virtual credential ${d.credClaim})`:S.record==="principals"?`Kong Identity principals${S.provision==="jit"?" (created on first call, from the token)":S.provision==="pipeline"?" (provisioned by your pipeline)":""}`:S.record==="portalapp"?"Portal application (auto-created principal)":"Consumers"],
    ["Auth",d.portal?`ace + application auth strategy (${S.cred==="cc"?"OIDC with DCR":"key-auth"})`:d.ai?`AuthStrategy ${d.auth.plugin}${d.pr?" + principals":""}`:`${d.auth.plugin}${d.pr?" (principals)":""}`],
    ["Access",STEPS.find(s=>s.id==="access").options(S).find(o=>o.v===S.access)?.label||"–"],
    ...(d.actor?[["Acting agent",`${d.actor.name}, from ${d.actor.claim?`the ${d.actor.claim} claim`:"the act chain"}${allowWhen(S,d)?" · must be approved":" · identified, not checked"}`]]:[]),
    ...(d.vault?[["Upstream auth",`Token Vault · ${d.vault.mode==="user"?"each caller's":"shared"} ${d.vault.label} credential (provider ${d.vault.name})`]]:[]),
    ["Plans",S.plans.map(v=>label(STEPS.find(s=>s.id==="plans"),v)).join(", ")]];
  r.innerHTML=`
   <div class="res-head"><h2>Your identity workflow</h2><div class="res-tags">${E2E&&E2E.current?`<a class="badge ${E2E.failed?"draft":"ok"}" href="#e2e">${E2E.failed?`End-to-end test: ${E2E.failed} of ${E2E.passed+E2E.failed} checks failed`:`Tested end to end · ${E2E.date.slice(0,10)} · ${E2E.passed}/${E2E.passed} checks`}</a>`
       :E2E?`<a class="badge draft" href="#e2e">Tested with an earlier version of this output (${E2E.builder}, ${E2E.date.slice(0,10)})</a>`
       :lab?`<span class="badge draft" title="The lab ran its own configuration for this identity flow; this generated file wasn't applied">Identity flow lab-tested · ${lab} · this file not applied</span>`
       :`<span class="badge draft">Generated draft · not tested end to end</span>`}
     <span class="share"><code id="sid" title="Scenario ID: the answers plus the version that generated this page">${scenarioId(S)}</code><button class="btn" id="bshare">Copy link</button></span></div></div>
   <div class="panel stage">${ENR?`<div class="seqview" role="group" aria-label="Sequence to show">${[["steady","Steady state"],["enroll","First call (enrollment)"]].map(([v,l])=>`<button class="btn" data-view="${v}" aria-pressed="${seqView===v}">${l}</button>`).join("")}</div>`:""}<div class="diagram" id="diagram"></div>
       <div class="caption" aria-live="polite"><span class="stepno" id="sn"></span><div><h4 id="sh"></h4><p id="sp"></p></div></div>
       <div class="ctl"><button class="btn primary" id="bp">Play</button><button class="btn" id="bprev">Previous</button><button class="btn" id="bnext">Next</button></div>
     <details class="inspector fold"><summary><h3>Request context after this step</h3></summary><dl class="kv" id="kv"></dl></details>
   </div>
   <div class="grid2">
     <div class="panel"><h3>Summary</h3><div class="tablebox"><table><tbody>${summary.map(([k,v])=>`<tr><th scope="row">${k}</th><td>${esc(v)}</td></tr>`).join("")}</tbody></table></div></div>
     <div class="panel"><h3>Consumer Groups to create</h3>${d.groups.length?`<div class="tablebox"><table><thead><tr><th>Group</th><th>Kind</th><th>Owner</th><th>Carries</th><th>Members from</th></tr></thead><tbody>${d.groups.map(g=>`<tr><td><code>${g.name}</code></td><td><span class="kind ${g.kind}">${g.kind==="sub"?"sub-CG":g.kind==="tier"?"tier-CG":"BU-CG"}</span></td><td>${g.owner}</td><td>${esc(g.carries)}</td><td>${esc(g.memb)}</td></tr>`).join("")}</tbody></table></div>`:`<p class="empty">None. Access and plans are handled without Consumer Groups.</p>`}
       ${d.pr&&Object.keys(d.meta).length?`<h3>Principal metadata</h3><pre class="code">${esc(JSON.stringify(d.meta,null,2))}</pre>`:""}</div>
     <div class="panel"><h3>Analytics</h3>${d.an.length?`<div class="tablebox"><table><thead><tr><th>Tool</th><th>Where</th><th>Dimensions</th></tr></thead><tbody>${d.an.map(a=>`<tr><td>${a.tool}</td><td>${esc(a.where)}</td><td>${esc(a.dims)}</td></tr>`).join("")}</tbody></table></div>`:`<p class="empty">No analytics selected.</p>`}</div>
     <details class="panel full fold"><summary><h3>Watch out (${d.warns.length+d.notes.length})</h3></summary><ul class="plain warns">${[...d.warns,...d.notes].map(w=>`<li><span>${esc(w)}</span></li>`).join("")||"<li><span>Nothing specific.</span></li>"}</ul></details>
     ${E2E?`<div class="panel full" id="e2e"><h3>End-to-end test</h3>
       <p class="muted" style="margin:0">${E2E.current?"These generated files were applied and checked":"An earlier version of these files was applied and checked"} on ${esc(E2E.date.slice(0,10))} with builder ${esc(E2E.builder)}: ${esc(E2E.environment)}. The generated file was ${E2E.raw_generated_file==="accepted"?"accepted as generated":"rejected as generated"}; changes made to run it:</p>
       <ul class="plain">${E2E.changes.map(c=>`<li><span><b>${esc(c.kind)}</b> · ${esc(c.what)}</span></li>`).join("")}</ul>
       <div class="tablebox"><table><thead><tr><th>Step</th><th>Check</th><th>Expected</th><th>Got</th><th></th></tr></thead><tbody>${E2E.checks.map(c=>`<tr><td>${esc(c.step)}</td><td>${esc(c.check)}</td><td><code>${esc(c.expected)}</code></td><td><code>${esc(c.actual)}</code></td><td>${c.pass?"✓":"✗"}</td></tr>`).join("")}</tbody></table></div></div>`:""}
   </div>
   <div class="panel"><div class="howto" id="howto"><h3>How to apply</h3><ol>${PLAN.map(st=>`<li class="step"><b>${esc(st.title)}</b>${st.items.map((it,i)=>`${i?`<span class="or">${it.role==="choice"||it.role==="partial"?"or":"and"}</span>`:""}<span class="it"><button class="tablink" data-goto="${it.tab}">${esc(TABNAME[it.tab])}</button><span class="role ${it.role}">${ROLE[it.role]}</span><span>${esc(it.text)}</span></span>`).join("")}${st.note?`<div class="note">${esc(st.note)}</div>`:""}</li>`).join("")}</ol></div>
     <div class="tabs" role="tablist">
       <button role="tab" data-t="decl">${TABNAME.decl}</button>
       ${tabs.includes("kid")?`<button role="tab" data-t="kid">${TABNAME.kid}</button>`:""}${tabs.includes("api")?`<button role="tab" data-t="api">Konnect API</button>`:""}${tabs.includes("tf")?`<button role="tab" data-t="tf">Terraform</button>`:""}</div>
     <div class="codewrap"><button class="btn copy" id="bcopy">Copy</button><pre class="code" id="code"></pre></div></div>`;
  showSequence(pickSeq());
  all(r,"[data-view]").forEach(b=>b.onclick=()=>{ if(seqView===b.dataset.view) return;
    stop(); seqView=b.dataset.view;
    all(r,"[data-view]").forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.view===seqView)));
    showSequence(pickSeq()); });
  document.getElementById("bp").onclick=togglePlay;
  document.getElementById("bprev").onclick=()=>moveBy(-1);
  document.getElementById("bnext").onclick=()=>moveBy(1);
  const showTab=(/** @type {TabId} */ t)=>{tab=t;all(r,"[data-t]").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.t===t)));document.getElementById("code").innerHTML=highlight(CFG[t].text,CFG[t].lang)};
  all(r,"[data-t]").forEach(b=>b.onclick=()=>showTab(/** @type {TabId} */(b.dataset.t))); showTab(tab);
  all(r,"[data-goto]").forEach(b=>b.onclick=()=>{showTab(/** @type {TabId} */(b.dataset.goto));document.getElementById("code").scrollIntoView({block:"nearest"})});
  const req=new Set(PLAN.flatMap(st=>st.items.filter(i=>i.role==="required").map(i=>i.tab)));
  all(r,"[data-t]").forEach(b=>{if(req.has(/** @type {TabId} */(b.dataset.t))&&tabs.length>1)b.insertAdjacentHTML("beforeend",' <span class="role required">required</span>')});
  document.getElementById("bshare").onclick=e=>{const btn=/** @type {HTMLElement} */(e.target), url=location.origin+BASE+"s/"+scenarioId(S);
    navigator.clipboard.writeText(url).then(()=>{btn.textContent="Link copied";setTimeout(()=>btn.textContent="Copy link",1400)}).catch(()=>{})};
  document.getElementById("bcopy").onclick=e=>{const btn=/** @type {HTMLElement} */(e.target), txt=document.getElementById("code").textContent;
    navigator.clipboard.writeText(txt).then(()=>{btn.textContent="Copied";setTimeout(()=>btn.textContent="Copy",1400)}).catch(()=>{const sel=getSelection(),rg=document.createRange();rg.selectNodeContents(document.getElementById("code"));sel.removeAllRanges();sel.addRange(rg)})};
}
