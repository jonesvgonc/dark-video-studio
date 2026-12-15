import ts from "typescript";
import {readFileSync,readdirSync} from "node:fs";
import {locales,translationResources} from "../src/ui/i18n.ts";
import {localizedInterfaceStrings} from "../src/ui/ui-translations.ts";
import {dynamicStrings} from "../src/ui/ui-dynamic-translations.ts";
import {messageStrings} from "../src/ui/ui-messages.ts";
import {commonStrings} from "../src/ui/ui-common.ts";
import {noticeStrings} from "../src/ui/ui-notices.ts";
import {semanticKeys} from "../src/ui/ui-semantic-keys.ts";
import {productionStrings} from "../src/ui/production-locales.ts";
const resources=translationResources(), errors=[];
const base=Object.keys(resources["en-US"]).sort();
const all={...localizedInterfaceStrings,...dynamicStrings,...noticeStrings,...commonStrings,...messageStrings,...productionStrings,...Object.fromEntries(base.map(key=>[key,Object.fromEntries(locales.map(locale=>[locale,resources[locale][key]]))]))};
const placeholders=value=>[...value.matchAll(/\{(\w+)\}/gu)].map(match=>match[1]).sort().join(",");
const groups=new Map();
for(const [key,values] of Object.entries(all)){
  const group=key.split(".")[0];groups.set(group,(groups.get(group)??0)+1);
  for(const locale of locales){
    const value=values[locale];
    if(typeof value!=="string"||!value.trim())errors.push(locale+": empty "+key);
    else {
      if(placeholders(value)!==placeholders(values["en-US"]))errors.push(locale+": placeholders "+key);
      if(/[\uFFFD\u0000]|Ã[\x80-\xBF]|Â[\x80-\xBF]/u.test(value))errors.push(locale+": encoding "+key);
    }
  }
}
for(const locale of locales)for(const [group,total] of groups)console.log(locale+" "+group+" "+total+"/"+total);
for(const locale of locales){
  const keys=Object.keys(resources[locale]).sort();
  for(const key of base)if(!resources[locale][key]?.trim())errors.push(locale+": missing "+key);
  for(const key of keys)if(!base.includes(key))errors.push(locale+": unexpected "+key);
  console.log(locale+": "+keys.length+"/"+base.length+" shell keys");
}
for(const file of readdirSync("src/ui").filter(f=>f.endsWith(".tsx"))){
  const source=readFileSync("src/ui/"+file,"utf8"),tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  function visit(node){
    if(ts.isCallExpression(node)&&node.expression.getText(tree)==="t"&&node.arguments[0]&&ts.isStringLiteral(node.arguments[0])){
      const key=node.arguments[0].text;
      if(!all[key]&&!semanticKeys[key]&&!key.startsWith("status."))errors.push(file+": missing "+key);
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);
}
for(const [key,values] of Object.entries(localizedInterfaceStrings))for(const locale of locales)
  if(!values[locale]?.trim())errors.push(locale+": missing "+key);
if(errors.length){console.error(errors.slice(0,30).join("\n"));process.exitCode=1;}
