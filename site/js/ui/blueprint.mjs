import { S } from "../state.mjs";
import { derive } from "../derive.mjs";
import { esc } from "./page.mjs";

export function renderBlueprint(){
  const el=document.getElementById("blueprint");
  if(!S.product){el.innerHTML=`<h3>Live blueprint</h3><p class="muted" style="margin:0;color:var(--muted)">Your answers build the blueprint here: identity record, groups to create, plugins and warnings.</p>`;return}
  const d=derive(S);
  const nCG=d.groups.length;
  el.innerHTML=`<h3>Live blueprint</h3>
   <div class="kpis">
     <div class="kpi ${nCG?"warn":"good"}"><b>${nCG}</b><span>Consumer Groups to create</span></div>
     <div class="kpi ${S.record==="consumers"?"warn":"good"}"><b>${S.record==="consumers"?"Yes":S.record?"0":"–"}</b><span>${d.ai?"AI Consumers":"Consumers"}</span></div>
     <div class="kpi"><b>${d.pr?"Yes":d.portal&&S.record==="portalapp"?"Auto":S.record?"No":"–"}</b><span>KI principals</span></div>
     <div class="kpi"><b>${d.ai?(S.cred?"Yes":"–"):"n/a"}</b><span>${d.ai?"Auth strategy":"Auth strategy (2.x only)"}</span></div>
   </div>
   ${nCG?`<div><h3>Groups</h3><ul class="plain">${d.groups.map(g=>`<li><span><code>${g.name}</code> · ${g.owner}</span></li>`).join("")}</ul></div>`:""}
   ${Object.keys(d.meta).length&&d.pr?`<div><h3>Principal metadata</h3><pre class="code" style="max-height:none;padding:8px">${esc(JSON.stringify(d.meta,null,1))}</pre></div>`:""}
   ${d.warns.length?`<details class="fold"><summary><h3>Watch out (${d.warns.length})</h3></summary><ul class="plain warns">${d.warns.slice(0,4).map(w=>`<li><span>${esc(w)}</span></li>`).join("")}</ul></details>`:""}`;
}
