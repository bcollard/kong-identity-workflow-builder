/* ---------- syntax highlighting (no external libraries: the CSP allows none) ----------
   Wraps tokens in spans and never changes the text: the Copy button and the tests read textContent. */
/** @type {Record<string, [cls: string, re: RegExp, guard?: "ws" | "word"][]>} */
const HL_RULES={
  yaml:[["c",/#.*/y,"ws"],["s",/"(?:[^"\\\n]|\\.)*"|'(?:[^'\n]|'')*'/y],["k",/[A-Za-z_][\w.\-]*(?=:(?:\s|$))/y,"word"],
        ["n",/(?:true|false|null)\b|-?\d+(?:\.\d+)?\b/y,"word"],["p",/<[^<>\n]+>/y]],
  hcl:[["c",/#.*|\/\/.*/y],["s",/"(?:[^"\\\n]|\\.)*"/y],["w",/(?:resource|data|terraform|provider|variable|output|locals|module|required_providers)\b/y,"word"],
       ["k",/[A-Za-z_][\w\-]*(?=\s*=[^=])/y,"word"],["n",/(?:true|false|null)\b|-?\d+(?:\.\d+)?\b/y,"word"]],
  bash:[["c",/#.*/y,"ws"],["s",/'[^'\n]*'|"(?:[^"\\\n]|\\.)*"/y],["v",/\$\{?[A-Za-z_]\w*\}?|\$\(/y],
        ["w",/(?:curl|jq|export|echo|if|then|else|fi|for|do|done|cat|head)\b/y,"word"],["f",/--?[A-Za-z][\w-]*/y,"ws"],["p",/<[^<>\n]+>/y]]};
/** @param {string} text @param {string} [lang] */
export function highlight(text,lang){
  const rules=HL_RULES[lang]; const e=(/** @type {string} */ x)=>x.replace(/[&<>]/g,c=>(/** @type {Record<string, string>} */({"&":"&amp;","<":"&lt;",">":"&gt;"})[c]));
  if(!rules) return e(text);
  return text.split("\n").map(line=>{
    let out="",i=0;
    while(i<line.length){
      const prev=i?line[i-1]:" "; let hit=null;
      for(const [cls,re,guard] of rules){
        if(guard==="ws"&&!/\s/.test(prev)) continue;
        if(guard==="word"&&/[\w.\-$]/.test(prev)) continue;
        re.lastIndex=i; const m=re.exec(line); if(m&&m[0].length){hit=[cls==="f"?"v":cls,m[0]];break}
      }
      if(hit){out+=`<span class="${hit[0]}">${e(hit[1])}</span>`;i+=hit[1].length}
      else{out+=e(line[i]);i++}
    }
    return out;
  }).join("\n");
}
