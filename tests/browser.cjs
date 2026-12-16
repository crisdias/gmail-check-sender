"use strict";

// Run directly with Node. Playwright uses a disposable profile and an offline
// fixture. No real Google session, browser profile or web page is involved.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");

const withFeeds = process.argv.includes("--with-feeds");
const extension = path.resolve(__dirname, withFeeds ? "../build-local" : "../extension");
const feedUrl = "https://listas.example/v1/feeds.json";
const url = "https://mail.google.com/mail/u/0/";
const fixture = `<!doctype html><meta charset="utf-8">
<script>window.GLOBALS=[0,1,2,3,4,5,6,7,8,"abcde12345"];</script>
<style>body {padding: 32px; font: 16px sans-serif} h3 {display:inline-block} .adn {margin-bottom:100px}</style>
<div class="adn" data-message-id="#msg-f:1834000000000000001">
  <h3 class="iw"><span class="gD" email="aviso@netflix.com.exemplo.test" name="Netflix">Netflix</span></h3>
  <div class="a3s">
    <a href="https://cobranca.example.test/fatura?chave=segredo">netflix.com</a>
    <a href="https://cobranca.example.test/outra">cobranca.example.test</a>
    <a href="https://google.com/url?q=https%3A%2F%2Foutra.example%2Fp">Ver conta</a>
    <div class="adn" data-message-id="#msg-f:1834000000000000005">
      <h3 class="iw"><span class="gD" email="nao@confiar.test">Imitação</span></h3>
      <div class="a3s">Falso cabeçalho dentro de uma mensagem</div>
    </div>
  </div>
</div>
<div class="adn" data-legacy-message-id="197abbb012345678">
  <h3 class="iw"><span class="gD" email="ana@example.org" name="Ana">Ana</span></h3>
  <div class="ii gt"><a href="https://example.org/">example.org</a></div>
</div>`;

// Inspect the real closed shadow roots without modifying the extension.
async function badges(cdp) {
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  const found = [];
  function visit(node) {
    if (node.nodeName === "SPAN" && node.attributes.includes("data-remetente")) {
      const shadow = node.shadowRoots?.[0];
      if (!shadow) return;
      assert.equal(shadow.shadowRootType, "closed");
      const queue = [shadow];
      for (const child of queue) {
        if (child.nodeName === "BUTTON") {
          found.push(child.nodeId);
          break;
        }
        queue.push(...(child.children || []));
      }
    }
    for (const child of node.children || []) visit(child);
  }
  visit(root);
  return Promise.all(found.map(async nodeId => {
    const { object } = await cdp.send("DOM.resolveNode", { nodeId });
    try {
      const { result } = await cdp.send("Runtime.callFunctionOn", {
        objectId: object.objectId,
        returnByValue: true,
        functionDeclaration: function () {
          const rect = this.getBoundingClientRect();
          const panel = this.getRootNode().querySelector('dialog,[role="dialog"]');
          return {
            label: this.innerText.trim() || this.getAttribute("aria-label"),
            x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
            details: panel?.getClientRects().length ? panel.innerText : "",
          };
        }.toString(),
      });
      return result.value;
    } finally {
      await cdp.send("Runtime.releaseObject", { objectId: object.objectId });
    }
  }));
}

async function waitForBadges(cdp, condition) {
  let states;
  for (let attempt = 0; attempt < 60; attempt++) {
    states = await badges(cdp);
    if (condition(states)) return states;
    await pause(100);
  }
  assert.fail("Estado dos indicadores no Gmail simulado: " + JSON.stringify(states));
}

async function main() {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, viewport: { width: 1280, height: 900 },
    args: [
      "--disable-extensions-except=" + extension, "--load-extension=" + extension,
      "--disable-background-networking", "--disable-quic",
      "--host-resolver-rules=MAP * ~NOTFOUND",
      "--proxy-server=http://127.0.0.1:1", "--proxy-bypass-list=<-loopback>",
    ],
  });
  const requests = [], errors = [];
  let redirectedOnce=false;
  const first=url+"?view=om&permmsgid=msg-f%3A1834000000000000001&ik=abcde12345";
  const second=url+"?view=om&th=197abbb012345678&ik=abcde12345";
  const third=url+"?view=om&th=198abbb012345678&ik=abcde12345";
  try {
    context.setDefaultTimeout(8000);
    context.on("request", request => {
      if (/^https?:/.test(request.url())) requests.push(request.method() + " " + request.url());
    });
    context.on("weberror", event => errors.push(event.error().message));
    await context.route("**/*", route => {
      const req = route.request();
      if (req.url() === url && req.method() === "GET" && req.isNavigationRequest())
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: fixture });
      if ([first,second,third].includes(req.url())) {
        if (req.url()===third && !redirectedOnce) {
          redirectedOnce=true;
          return route.fulfill({status:302,headers:{location:"https://example.net/"},body:""});
        }
        const suspicious=req.url()===first;
        if (req.url()===third) return route.fulfill({contentType:"text/html",
          body:'<pre class="raw_message_text">From: ana@google.com.exemplo.test&#10;Authentication-Results: mx.google.com; spf=pass&#10;&#10;</pre>'});
        const body=[
          '<img src="https://example.net/tracker"><pre id="raw_message_text">',
          "From: "+(suspicious?"Netflix &lt;aviso@netflix.com.exemplo.test&gt;":"Ana &lt;ana@example.org&gt;"),
          "Subject: ignorar-assunto",
          "Authentication-Results: mx.google.com; spf="+(suspicious?"pass":"fail")+"; dkim=pass;",
          " dmarc="+(suspicious?"fail":"pass"),
          ...(suspicious?["Reply-To: cobranca@outro.test"]:[]),
          "", "ignorar-corpo", "Authentication-Results: mx.google.com; spf=fail", "</pre>"
        ].join("\r\n");
        return route.fulfill({contentType:"text/html",body});
      }
      if (/^(chrome-extension|data|about):/.test(req.url())) return route.continue();
      return route.abort("blockedbyclient");
    });

    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).hostname;
    assert.match(id, /^[a-p]{32}$/);
    assert.equal(await worker.evaluate(() => chrome.runtime.getManifest().manifest_version), 3);
    assert.equal(await worker.evaluate(() => RemetenteFeeds.enabled),withFeeds);
    if (withFeeds) {
      const failed=await worker.evaluate(async()=>{
        for(let i=0;i<100;i++) {
          if ((await chrome.storage.local.get("failed")).failed) return true;
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        return false;
      });
      assert.equal(failed,true);
      for (const r of requests) assert.equal(r,"GET "+feedUrl);
    } else assert.deepEqual(requests,[]);
    const page = await context.newPage();
    page.on("websocket", ws => requests.push("WS " + ws.url()));
    const cdp = await context.newCDPSession(page);

    const start = requests.length;
    await page.goto(url);
    const [danger, neutral] = await waitForBadges(cdp, rows =>
      rows.length === 2 && rows[0].label === "Risco detectado" && rows[1].label === "Domínio autenticado");
    assert.equal(await page.locator("span[data-remetente]").count(), 2);
    assert.equal(await page.locator(".a3s span[data-remetente]").count(), 0);
    assert.ok(await page.locator("[data-remetente]").evaluateAll(nodes =>
      nodes.every(node => !node.shadowRoot && !node.textContent && node.attributes.length === 1)));
    await page.mouse.click(danger.x, danger.y);
    const risk=await waitForBadges(cdp, rows => rows[0]?.details.includes("DMARC fail"));
    assert.match(risk[0].details,/Remetente com domínio parecido/);
    assert.match(risk[0].details,/Resposta para cobranca@outro.test/);
    assert.doesNotMatch(risk[0].details,/ignorar-|cole os cabeçalhos|segredo|fatura\?/);
    for(const text of ["3 links","cobranca.example.test","Link 1 · Mostra netflix.com",
      "Link 2 · Mesmo domínio","Via google.com","outra.example","Lista indisponível","Sem domínio para comparar"])
      assert.ok(risk[0].details.includes(text),risk[0].details);
    if (process.env.CAPTURE) await page.screenshot({path:process.env.CAPTURE+"-gmail.png"});
    await page.keyboard.press("Escape");
    await waitForBadges(cdp, rows => rows.length === 2 && !rows[0].details);
    await page.mouse.click(neutral.x, neutral.y);
    const open = await waitForBadges(cdp, rows => rows[1]?.details.includes("Domínio autenticado"));
    assert.match(open[1].details,/SPF fail · DKIM pass · DMARC pass/);
    assert.doesNotMatch(open[1].details, /Remetente com domínio parecido|Link com outro destino|Falha de autenticação/);
    await page.keyboard.press("Escape");

    // Reuse the second row for a different message, with the old sender name.
    await page.evaluate(() => {
      document.querySelector(".adn").remove();
      const row = document.querySelector(".adn");
      row.dataset.legacyMessageId = "198abbb012345678";
      row.querySelector(".gD").setAttribute("email", "ana@google.com.exemplo.test");
    });
    const [redirected]=await waitForBadges(cdp, rows => rows.length === 1 && rows[0].label === danger.label);
    await page.mouse.click(redirected.x,redirected.y);
    await waitForBadges(cdp, rows=>rows[0]?.details.includes("Tentar novamente"));
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await waitForBadges(cdp, rows=>rows[0]?.details.includes("SPF pass"));
    await page.keyboard.press("Escape");
    await page.evaluate(() => document.querySelector(".adn").hidden = true);
    await page.waitForSelector("[data-remetente]", { state: "detached" });

    const popup = await context.newPage();
    popup.on("websocket", ws => requests.push("WS " + ws.url()));
    await popup.goto("chrome-extension://" + id + "/popup.html");
    await popup.waitForFunction(()=>!document.getElementById("status").innerText.startsWith("Verificando"));
    assert.equal(await popup.locator("#refresh").isVisible(),withFeeds);
    await popup.locator("#headers").fill("From: Ana <ana@example.org>\nAuthentication-Results: mx.google.com; spf=fail; dkim=pass; dmarc=pass");
    await popup.locator("#analyze").click();
    await popup.getByText("Domínio autenticado", {exact:true}).waitFor();
    assert.match(await popup.locator("#result").innerText(), /SPF fail · DKIM pass · DMARC pass/);
    await popup.locator("#headers").fill([
      "From: Ana <ana@example.org>", "Reply-To: outro@outro.test",
      "Authentication-Results: mx.google.com; dmarc=fail",
      "Subject: ignorar-assunto", "", "ignorar-corpo",
    ].join("\r\n"));
    await popup.locator("#analyze").click();
    await popup.waitForFunction(() => document.getElementById("result").innerText.includes("Falha de autenticação"));
    const result = await popup.locator("#result").innerText();
    assert.match(result, /Resposta em outro domínio/);
    assert.doesNotMatch(result, /ignorar-assunto|ignorar-corpo/);
    assert.equal(await popup.locator("#headers").inputValue(), "");
    await popup.getByText("Confirmar contato neste navegador").click();
    await popup.waitForFunction(()=>document.getElementById("count").textContent==="1");
    await popup.locator("#headers").fill("Ana <ana@example.net>");
    await popup.locator("#analyze").click();
    await popup.getByText("Nome conhecido, endereço novo").waitFor();
    await popup.locator("summary").click();
    await popup.getByText("Remover", {exact:true}).click();
    await popup.waitForFunction(()=>document.getElementById("count").textContent==="0");
    assert.deepEqual(await worker.evaluate(()=>chrome.storage.local.get(null)), withFeeds ? {failed:true,contacts:[]} : {contacts:[]});
    await pause(500);
    assert.deepEqual(errors, []);
    assert.deepEqual(requests.slice(start).sort(), [url,first,second,third,third].map(x=>"GET "+x).sort(), "Tráfego inesperado");
    console.log("MV3 · Gmail simulado · troca de mensagem · popup", danger.label, neutral.label);
  } finally {
    console.log("Requisições HTTP(S)/WS observadas (Gmail interceptado)", requests);
    await context.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
