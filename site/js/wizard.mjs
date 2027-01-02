/** @import { Step } from "./types.d.ts" */
import { S, answers } from "./state.mjs";
import { STEPS } from "./steps.mjs";

/* ---------- state helpers ---------- */
export const visibleSteps = ()=>STEPS.filter(st=>!st.visible||st.visible(S));
/** @type {(st: Step) => boolean} */
export const answered = st=>st.multi?answers[st.id].length>0:answers[st.id]!=null;
export const missing = ()=>visibleSteps().find(st=>!st.optional&&!answered(st)); // first required step without an answer
export const complete = ()=>!missing();
/** @param {Step} st @param {string} v */
function optionValid(st,v){const o=st.options(S).find(o=>o.v===v);return o&&!o.disabled}
export function prune(){ // drop answers that became invalid after an upstream change
  for(const st of STEPS){
    if(st.visible&&!st.visible(S)){ answers[st.id]=st.multi?[]:null; continue; }
    if(st.multi) answers[st.id]=answers[st.id].filter((/** @type {string} */ v)=>optionValid(st,v));
    else if(answers[st.id]!=null&&!optionValid(st,answers[st.id])) answers[st.id]=null;
  }
}
/** @type {(st: Step, v: string) => string} */
export const label=(st,v)=>{const o=st.options(S).find(o=>o.v===v);return o?o.label:v};
