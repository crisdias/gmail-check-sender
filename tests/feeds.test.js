import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
globalThis.chrome={runtime:{getManifest:()=>({host_permissions:["https://listas.example/*"]})}};
await import("../extension/feeds.js?server");
delete globalThis.chrome;
const {validate,download}=globalThis.RemetenteFeeds;
const valid={
  version:1,generatedAt:new Date().toISOString(),
  phishing:Array.from({length:10000},(_,i)=>i+".example"),
  disposable:Array.from({length:1000},(_,i)=>i+".test"),
};
test("só usa listas completas e recentes",()=>{
  assert.deepEqual(validate({...valid,extra:"ignored"}),valid);
  for(const diff of [{version:2},{generatedAt:"1999-02-01"},{generatedAt:"2099-01-01"},{disposable:[]},
    {phishing:[...valid.phishing,"https://example.org"]},{disposable:[...valid.disposable,".example.org"]}])
    assert.throws(()=>validate({...valid,...diff}));
});
test("destino fixo, sem sessão, sem conteúdo de mensagem e sem seguir redirecionamento",async t=>{
  const f=t.mock.method(globalThis,"fetch",async()=>Response.json(valid));
  assert.deepEqual(await download(),valid);
  const [url,opts]=f.mock.calls[0].arguments;
  assert.equal(url,"https://listas.example/v1/feeds.json");
  assert.deepEqual([opts.credentials,opts.redirect,opts.referrerPolicy,opts.body],["omit","error","no-referrer",undefined]);
  f.mock.mockImplementation(async()=>new Response("x".repeat(6000001),{headers:{"content-type":"application/json"}}));
  await assert.rejects(download(),/tamanho/);
  f.mock.mockImplementation(async()=>new Response("unavailable",{status:503}));
  await assert.rejects(download(),/resposta/);
});
test("manifesto restringe escopo e conexões",()=>{
  const m=JSON.parse(readFileSync(new URL("../extension/manifest.json",import.meta.url)));
  assert.deepEqual(m.permissions,["storage"]);
  assert.equal(m.host_permissions,undefined);
  assert.deepEqual(m.content_scripts.flatMap(c=>c.matches),["https://mail.google.com/mail/*"]);
  assert.equal(m.externally_connectable,undefined);
  assert.ok(m.content_security_policy.extension_pages.includes("connect-src 'none';"));
});
