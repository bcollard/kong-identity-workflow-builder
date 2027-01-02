/** @import { StepId } from "../types.d.ts" */
import { S } from "../state.mjs";

/** The page state that isn't an answer: the step on screen.
 *  @type {{ cur: StepId }} */
export const page = { cur: "product" };
export const BASE=(typeof location!=="undefined"?location.pathname:"/").replace(/\/s\/[^/]*\/?$/,"/").replace(/[^/]*$/,""); // e.g. /identity-paths/
export const save=()=>{if(!S.product)return;try{localStorage.setItem("iwb",JSON.stringify({S,cur:page.cur}))}catch(e){}}; // a blank wizard never overwrites what the browser remembered
/** @type {(s: unknown) => string} */
export const esc=s=>String(s).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
/** @param {string} msg @param {boolean} [info] */
export function notice(msg,info){const n=document.getElementById("notice");n.hidden=!msg;n.textContent=msg||"";n.className="notice"+(info?" info":"")}

/** @type {(root: ParentNode, selector: string) => NodeListOf<HTMLElement>} */
export const all=(root,selector)=>root.querySelectorAll(selector);
