import ts from "typescript";
import {readFileSync,readdirSync} from "node:fs";
for(const file of readdirSync("src/ui").filter(f=>f.endsWith(".tsx"))){
  const source=readFileSync("src/ui/"+file,"utf8"),tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  function visit(node){
    if(ts.isCallExpression(node)&&node.expression.getText(tree)==="t"){
      let p=node.parent;while(p&&!ts.isFunctionLike(p))p=p.parent;
      if(!p)console.log(file+":"+(tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1)+" "+node.getText(tree));
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);
}
