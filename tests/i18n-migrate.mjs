import ts from "typescript";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
const attrs=new Set(["title","placeholder","aria-label","aria-description","alt"]);
const file=process.argv[2];
if(!file)throw new Error("Select one UI file");
const path=join("src/ui",file),source=readFileSync(path,"utf8"),tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),edits=[];
function add(value,start,end,attribute=false){
  const original=value.replace(/\s+/gu," ").trim();
  if(!/[\p{L}]/u.test(original)||/^(?:https?:|\/|[A-Za-z]:\\)/u.test(original))return;
  const key=file.replace(/\.tsx$/u,"")+"."+createHash("sha256").update(original).digest("hex").slice(0,12);
  const replacement=attribute?`{t(${JSON.stringify(key)})}`:`${value.match(/^\s*/u)[0]}{t(${JSON.stringify(key)})}${value.match(/\s*$/u)[0]}`;
  edits.push({start,end,replacement});
}
function visit(node){
  if(ts.isJsxText(node))add(node.text,node.pos,node.end);
  if(ts.isJsxAttribute(node)&&attrs.has(node.name.getText(tree))&&node.initializer&&ts.isStringLiteral(node.initializer))
    add(node.initializer.text,node.initializer.getStart(tree),node.initializer.end,true);
  ts.forEachChild(node,visit);
}
visit(tree);
let result=source;
for(const e of edits.sort((a,b)=>b.start-a.start))result=result.slice(0,e.start)+e.replacement+result.slice(e.end);
if(edits.length)result='import {t} from "./i18n";\n'+result;
// Produce an apply_patch update using only changed lines.
const before=source.split(/\r?\n/u),after=result.split(/\r?\n/u);
const oldLines=new Set(before);
let patch="*** Begin Patch\n*** Update File: E:\\Projects\\VideoStudio\\dark-video-studio\\src\\ui\\"+file+"\n";
for(let i=before.length-1;i>=0;i--){
  if(!after.includes(before[i])){const start=before[i];const matching=after.find(line=>line.includes(file.replace(/\.tsx$/u,"")+".")&&line.length>=start.length/2);
    if(!matching)throw new Error("Cannot match line "+i);
    patch+="@@\n-"+start+"\n+"+matching+"\n";
  }
}
if(edits.length)patch+="@@\n+"+'import {t} from "./i18n";'+"\n "+before[0]+"\n";
console.log(patch+"*** End Patch");
