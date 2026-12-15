import ts from "typescript";
import {readFileSync,readdirSync} from "node:fs";
let count=0;
for(const file of readdirSync("src/ui").filter(f=>f.endsWith(".tsx"))){
  const source=readFileSync("src/ui/"+file,"utf8"),tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  function visit(node){
    if(ts.isJsxAttribute(node)&&["label","title","description","placeholder","aria-label","aria-description","message","eyebrow"].includes(node.name.getText(tree))&&node.initializer){
      const value=ts.isStringLiteral(node.initializer)?node.initializer:ts.isJsxExpression(node.initializer)?node.initializer.expression:undefined;
      if(value&&ts.isStringLiteral(value)&&/[\p{L}]/u.test(value.text)){
        console.log(file+":"+(tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1)+" "+node.name.getText(tree)+" "+value.text);count++;
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);
}
console.log("Literal presentation attributes requiring review: "+count);
