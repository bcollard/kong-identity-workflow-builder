/** @import { Answers } from "./types.d.ts" */

/** @type {() => Answers} */
export const blankAnswers = () => ({product:null,deploy:null,version:null,caller:null,target:null,cred:null,idp:null,record:null,access:null,plans:[],analytics:[],upstream:null,provider:null,provision:null,actor:null});
/** The answers: one object, changed in place by the wizard.
 *  @type {Answers} */
export const S = blankAnswers();
/** The same object, for code that reads or writes the answer of whichever step it is given. @type {Record<string, any>} */
export const answers = S;
