const {chromium}=require(process.env.DVS_PLAYWRIGHT_PATH||"C:/Users/Jones/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
(async()=>{
  const dir=path.join(os.tmpdir(),"dvs-i18n-visual-review");fs.mkdirSync(dir,{recursive:true});
  const browser=await chromium.launch({executablePath:"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",headless:true});
  const screens=["/","/create","/projects","/projects/i18n-review-fixture","/queue","/scripts","/audio","/visuals","/visual-prompts","/timeline","/subtitles","/youtube","/templates","/providers","/configuration","/projects/missing-review-fixture"];
  const records=[];
  for(const locale of ["en-US","pt-BR","es-ES","fr-FR"]){
    const context=await browser.newContext({locale,viewport:{width:1440,height:900}});
    await context.addInitScript(l=>localStorage.setItem("dvs.interfaceLocale",l),locale);
    const page=await context.newPage();
    for(const route of screens){
      await page.goto("http://127.0.0.1:43173"+route,{waitUntil:"networkidle"});
      const name=locale+"-"+(route.slice(1)||"dashboard").replaceAll("/","-")+".png";
      await page.screenshot({path:path.join(dir,name)});
      records.push({locale,route,name,lang:await page.locator("html").getAttribute("lang")});
    }
    await context.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(dir,"index.html"),"<!doctype html><meta charset=utf-8><title>Localization review</title>"+records.map(r=>`<section><h2>${r.locale} ${r.route} (${r.lang})</h2><a href="${r.name}"><img width="640" src="${r.name}"></a></section>`).join(""));
  console.log(dir,records.length);
})().catch(e=>{console.error(e);process.exitCode=1});
