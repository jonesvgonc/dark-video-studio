import ts from "typescript";
import {readFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
const changes=[],entries=new Map();
for(const file of readdirSync("src/ui").filter(f=>f.endsWith(".tsx"))){
  const source=readFileSync("src/ui/"+file,"utf8"),tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),edits=[];
  function eligible(node){
    const parent=node.parent;
    if(ts.isJsxAttribute(parent)&&["label","title","description","placeholder","aria-label","aria-description"].includes(parent.name.getText(tree)))return "attribute";
    if(ts.isJsxExpression(parent)&&!ts.isJsxAttribute(parent.parent))return "expression";
    if(ts.isConditionalExpression(parent)&&(parent.whenTrue===node||parent.whenFalse===node)){
      let p=parent;while(p&&!ts.isJsxExpression(p)&&!ts.isPropertyAssignment(p)&&!ts.isCallExpression(p))p=p.parent;
      if(p&&ts.isJsxExpression(p)&&!ts.isJsxAttribute(p.parent))return "expression";
    }
    if(ts.isPropertyAssignment(parent)&&["label","description","eyebrow"].includes(parent.name.getText(tree).replace(/["']/gu,"")))return "expression";
  }
  function visit(node){
    if(ts.isStringLiteral(node)){
      const kind=eligible(node),value=node.text;
      if(kind&&/[\p{L}]/u.test(value)&&!/[./\\]/u.test(value)&&!/^\w+[-_]/u.test(value)&&value.length<500){
        const key=file.replace(/\.tsx$/u,"")+".dynamic."+createHash("sha256").update(value).digest("hex").slice(0,12);
        entries.set(key,{key,original:value});
        edits.push({start:node.getStart(tree),end:node.end,replacement:kind==="attribute"?`{t(${JSON.stringify(key)})}`:`t(${JSON.stringify(key)})`});
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);changes.push({file,source,edits});
}
console.log(JSON.stringify(process.argv[2]==="--edits"?changes.filter(x=>x.file===process.argv[3]):[...entries.values()]));
