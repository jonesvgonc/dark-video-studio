import ts from "typescript";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";

const dir="src/ui", apply=process.argv.includes("--apply"), changes=[];
const attrs=new Set(["title","placeholder","aria-label","aria-description","alt"]);
const entries=new Map();
for(const file of readdirSync(dir).filter(f=>f.endsWith(".tsx")&&!f.startsWith("i18n"))){
  const path=join(dir,file),source=readFileSync(path,"utf8"),tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),edits=[];
  function add(node,value,start,end,attribute=false){
    const original=value.replace(/\s+/gu," ").trim();
    if(!/[\p{L}]/u.test(original)||/^(?:https?:|\/|[A-Za-z]:\\)/u.test(original))return;
    const key=file.replace(/\.tsx$/u,"")+"."+createHash("sha256").update(original).digest("hex").slice(0,12);
    entries.set(key,{key,original});
    const replacement=attribute?`{t(${JSON.stringify(key)})}`:`${value.match(/^\s*/u)[0]}{t(${JSON.stringify(key)})}${value.match(/\s*$/u)[0]}`;
    edits.push({start,end,replacement});
  }
  function visit(node){
    if(ts.isJsxText(node))add(node,node.text,node.pos,node.end);
    if(ts.isJsxAttribute(node)&&attrs.has(node.name.getText(tree))&&node.initializer&&ts.isStringLiteral(node.initializer))
      add(node,node.initializer.text,node.initializer.getStart(tree),node.initializer.end,true);
    ts.forEachChild(node,visit);
  }
  visit(tree);
  changes.push({file,source,edits});
  if(apply&&edits.length){
    let result=source;for(const e of edits.sort((a,b)=>b.start-a.start))result=result.slice(0,e.start)+e.replacement+result.slice(e.end);
    throw new Error("Use the reviewed localization migration to apply changes");
  }
}
console.log(JSON.stringify(process.argv.includes("--edits")?changes.filter(c=>c.file===process.argv[3]):[...entries.values()]));
