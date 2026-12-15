import ts from "typescript";
import {readFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
const changes=[],entries=new Map();
for(const file of readdirSync("src/ui").filter(f=>f.endsWith(".tsx"))){
  const source=readFileSync("src/ui/"+file,"utf8"),tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),edits=[];
  function visit(node){
    if(ts.isCallExpression(node)&&node.arguments[0]&&ts.isStringLiteral(node.arguments[0])){
      const name=node.expression.getText(tree),arg=node.arguments[0],value=arg.text;
      if(/^(?:setNotice|setError|window\.confirm|window\.alert|window\.prompt)$/u.test(name)&&/[\p{L}]/u.test(value)){
        const key="notifications."+createHash("sha256").update(value).digest("hex").slice(0,12);
        entries.set(key,{key,original:value});edits.push({start:arg.getStart(tree),end:arg.end,replacement:`t(${JSON.stringify(key)})`});
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);changes.push({file,source,edits});
}
console.log(JSON.stringify(process.argv[2]==="--edits"?changes.filter(x=>x.file===process.argv[3]):[...entries.values()]));
