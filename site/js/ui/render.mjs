import { S } from "../state.mjs";
import { complete, visibleSteps } from "../wizard.mjs";
import { scenarioId } from "../scenario-id.mjs";
import { BASE, page, save } from "./page.mjs";
import { renderQuestion, renderStepper } from "./wizard-view.mjs";
import { renderBlueprint } from "./blueprint.mjs";
import { renderResult } from "./result.mjs";

export function render(){
  if(!visibleSteps().some(s=>s.id===page.cur)) page.cur=visibleSteps()[0].id;
  renderStepper(); renderQuestion(); renderBlueprint(); renderResult(); save();
  const want=complete()?BASE+"s/"+scenarioId(S):BASE; // the address bar always holds the shareable link
  if(location.pathname!==want) try{history.replaceState(null,"",want+location.search)}catch(e){}
}
