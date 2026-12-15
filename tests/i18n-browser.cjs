const assert=require("node:assert/strict");
const {chromium}=require(process.env.DVS_PLAYWRIGHT_PATH||"C:/Users/Jones/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
(async()=>{
  const browser=await chromium.launch({executablePath:"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",headless:true});
  const context=await browser.newContext();
  const page=await context.newPage();
  await page.goto("http://127.0.0.1:43173/create",{waitUntil:"networkidle"});
  const selector=page.locator("select.language-selector");
  for(const locale of ["pt-BR","es-ES","fr-FR","en-US"]){
    await selector.selectOption(locale);
    assert.equal(await page.locator("html").getAttribute("lang"),locale);
    assert.equal(new URL(page.url()).pathname,"/create");
    assert.equal(await page.evaluate(()=>localStorage.getItem("dvs.interfaceLocale")),locale);
  }
  await page.reload({waitUntil:"networkidle"});
  assert.equal(await selector.inputValue(),"en-US");
  await page.locator(".wizard-actions .button-primary").click();
  const topic=page.locator(".wizard-card input").first();
  await topic.fill("Unsaved localization test");
  await selector.selectOption("es-ES");
  assert.equal(await topic.inputValue(),"Unsaved localization test");
  assert.equal(new URL(page.url()).pathname,"/create");
  await page.goto("http://127.0.0.1:43173/visuals",{waitUntil:"networkidle"});
  await selector.selectOption("fr-FR");
  assert.ok((await page.locator(".visual-tabs").innerText()).includes("Bibliothèque"));
  await browser.close();
  console.log("Locale switching, route, browser persistence and studio tabs validated.");
})().catch(error=>{console.error(error);process.exitCode=1});
