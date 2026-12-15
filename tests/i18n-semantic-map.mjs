import {localizedInterfaceStrings} from "../src/ui/ui-translations.ts";
import {dynamicStrings} from "../src/ui/ui-dynamic-translations.ts";
import {noticeStrings} from "../src/ui/ui-notices.ts";
const namespaces={"audio-preview":"audio","batch-import-dialog":"queue","configuration-center":"settings","configuration-registry-manager":"templates","creative-studio":"scripts","main":"common","production-wizard":"projectCreation","project-studio-links":"projects","script-template-archive-panel":"templates","structured-registry-form":"validation","timeline-studio":"timeline","visual-prompt-history":"prompts","visual-studio":"visuals","youtube-studio":"youtube"};
const result={},used=new Set();
for(const [key,row] of Object.entries({...localizedInterfaceStrings,...dynamicStrings,...noticeStrings}).sort(([a],[b])=>a.localeCompare(b))){
  const prefix=key.split(".")[0],namespace=namespaces[prefix]??prefix;
  const words=row["en-US"].normalize("NFD").replace(/\p{M}/gu,"").match(/[a-zA-Z0-9]+/gu)??[];
  const stop=new Set(["the","a","an","to","of","and","for","in","is","are","your","with","this","can","it"]);
  const parts=words.filter(w=>!stop.has(w.toLowerCase())).slice(0,5).map(w=>w.toLowerCase());
  const slug=parts.map((w,i)=>i?w[0].toUpperCase()+w.slice(1):w).join("")||"label";
  const base=namespace+"."+slug;let next=base,n=2;while(used.has(next))next=base+n++;
  used.add(next);result[key]=next;
}
console.log(JSON.stringify(result));
