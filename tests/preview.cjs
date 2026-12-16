const pw = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const assert = require("node:assert/strict");
(async()=>{
for (const [browser,width] of [["chromium",1280],["firefox",390]]) {
 const b=await pw[browser].launch({headless:true});
 try {
  const p=await b.newPage({viewport:{width,height:960}});
  const errors=[];
  p.on("pageerror", e=>errors.push(e.message));
  const base=process.env.PREVIEW_URL||"http://127.0.0.1:8795/";
  await p.route("**/*",r=>r.request().url().startsWith(base)?r.continue():r.abort());
  await p.goto(base);
  if(process.env.CAPTURE) await p.screenshot({path:process.env.CAPTURE+"-"+browser+".png",fullPage:true});
  const levels=["danger","caution","neutral"];
  for(let i=0;i<3;i++) {
    await p.locator("button").nth(i).click();
    assert.equal(await p.locator("#verdict."+levels[i]).count(),1);
    if(i===0) {
      const detail=p.locator(".link-report details");
      assert.match(await detail.innerText(),/pagamento.example/);
      assert.match(await detail.innerText(),/Mostra netflix.com/);
      assert.equal(await detail.locator("dt").count(),6);
      await detail.locator("summary").click();
      assert.equal(await detail.locator("dl").isVisible(),false);
      await detail.locator("summary").click();
      assert.equal(await detail.locator("dl").isVisible(),true);
    } else assert.equal(await p.locator(".link-report").count(),0);
    assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
  }
  assert.deepEqual(errors,[]);
  console.log(browser,width,"OK");
 } finally {await b.close()}
}
})().catch(e=>{console.error(e);process.exitCode=1});
