/** @import { Answers, Blueprint, Outputs, PlanStep, TabId } from "./types.d.ts" */
import { allowWhen } from "./derive.mjs";

/** "How to apply": which tabs are required, which are alternatives, in which order. Pure; tested.
 *  @param {Answers} s @param {Blueprint} d @param {Outputs} cfg @param {TabId[]} tabs @returns {PlanStep[]} */
export function applyPlan(s,d,cfg,tabs){
  const has=(/** @type {TabId} */ t)=>tabs.includes(t), api=cfg.api.text, /** @type {PlanStep[]} */ steps=[];
  const apiOnly=/↳ API only/.test(api), tfAlt=/↳ or Terraform/.test(api);
  const declName=d.ai?(s.deploy==="konnect"?"kongctl":"deck ai sync"):"decK";
  if(has("api")){
    const kid=has("kid");   // the kongctl script covers everything, API-only calls included
    /** @type {PlanStep["items"]} */
    const items=[{tab:"api",role:apiOnly&&!kid?"required":"choice",text:kid?"The same setup as curl calls.":apiOnly
      ?(d.portal?"Portal applications and registrations, plus the blocks marked \"API only\".":"The blocks marked \"API only\" have no decK, kongctl or Terraform resource.")
      :"Each block names its Terraform equivalent."}];
    if(kid) items.unshift({tab:"kid",role:"recommended",text:`Writes the files and applies them in order${apiOnly?", then makes the calls kongctl has no resource for":""}.`});
    if(has("tf")&&tfAlt) items.push({tab:"tf",role:apiOnly?"partial":"choice",text:apiOnly
      ?"Can replace the blocks marked \"or Terraform\", not the API-only ones.":"Same objects as the API calls."});
    steps.push({title:d.portal?"Dev Portal setup":d.pr?"Identity setup":"Kong Identity setup",items,
      note:[!has("tf")&&tfAlt?"The kong/konnect Terraform provider can also create the blocks marked \"or Terraform\".":"",
            /Catalog → API packages/.test(api)?"API packages are configured in the console (Catalog → API packages).":""].filter(Boolean).join(" ")});
  }
  /** @type {PlanStep["items"]} */
  const gw=[{tab:"decl",role:has("tf")?"recommended":"required",text:"The complete gateway configuration."}];
  if(has("tf")) gw.push({tab:"tf",role:"partial",text:d.ai?"Creates the gateway, auth strategies and groups; model, agent and MCP bodies stay in the kongctl file."
    :"A starting point for the same entities; not every plugin is written out."});
  const aclTest = s.target==="mcp" && s.access && s.access!=="none"
    ? `Before go-live, test the MCP server with an allowed caller, a caller outside the ${s.access==="meta"?"subscription":"group"}, ${d.actor&&allowWhen(s,d)?"an agent without approved: true, ":""}and a caller with ${s.access==="meta"?"no subscriptions in its metadata":s.access==="claimacl"?"an empty groups claim":"no group at all"}. If you add per-tool ACLs, also test a caller allowed only some tools: a denied tool returns an error.` : "";
  steps.push({title:"Gateway configuration",items:gw,
    note:[s.deploy==="self"?`${declName==="kongctl"?"":declName+" needs a database-backed control plane; DB-less nodes take the same file with POST /config."}`
      :"Pick one tool per entity: managing the same entity with decK/kongctl and Terraform makes them overwrite each other.",aclTest].filter(Boolean).join(" ")});
  if(steps.length>1) steps[0].note=[steps[0].note,s.access==="rules"?"Do this first: once the gateway configuration turns on the Access Policy Engine, principals without an allow rule get 403.":"Do this first: the gateway configuration refers to it."].filter(Boolean).join(" ");
  return steps;
}
/* Output tabs: Terraform targets Konnect only; the Konnect API tab only shows when there is something to call. */
/** @param {Answers} s @param {Outputs} cfg @returns {TabId[]} */
export function outputTabs(s,cfg){
  const api=!/Nothing to call/.test(cfg.api.text), /** @type {TabId[]} */ tabs=["decl"];
  if(api&&cfg.kid&&cfg.kid.text) tabs.push("kid");
  if(api) tabs.push("api");
  if(s.deploy==="konnect") tabs.push("tf");
  return tabs;
}
