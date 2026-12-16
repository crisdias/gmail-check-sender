import test from "node:test";
import assert from "node:assert/strict";
import "../extension/gmail.js";
import "../extension/original.js";

const {read,candidates,accountKey,lookup}=globalThis.RemetenteOriginal;
const base="https://mail.google.com/mail/u/2/";
const ids={messageId:"#msg-f:1834000000000000001",legacyMessageId:"198faaaa12345678"};
const valid="From: Pessoa <pessoa@example.net>\r\nAuthentication-Results: mx.google.com;\r\n dkim=pass; spf=pass; dmarc=fail\r\n\r\n";
test("preserva o índice da conta e restringe consulta aos identificadores do Gmail",()=>{
  assert.deepEqual(candidates("/mail/u/2/",ids,"123abc4567"),[
    base+"?view=om&th=198faaaa12345678&ik=123abc4567",
    base+"?view=om&permmsgid=msg-f%3A1834000000000000001&ik=123abc4567"
  ]);
  assert.equal(candidates("/mail/u/2/",{messageId:ids.messageId})[1],base+"?view=om&th="+BigInt(ids.messageId.slice(7)).toString(16));
  assert.equal(candidates("/mail/u/2/",{messageId:"#msg-a:r-8842222222"})[0],base+"?view=om&permmsgid=msg-a%3Ar-8842222222");
  assert.deepEqual(candidates("/mail/u/nome/",ids),[]);
  assert.deepEqual(candidates("/mail/u/0/",{messageId:"/?x=y",legacyMessageId:"12345678&view=other"}),[]);
});
test("não extrai identificador de links do corpo ou de outros domínios",()=>{
  const doc={querySelectorAll:s=>s.startsWith("a")?[
    {href:base+"?ik=abcdefffff",closest:()=>true},
    {href:"https://example.net/mail/u/2/?ik=abcdef1234",closest:()=>false}]:
    [{textContent:'GLOBALS = ["a,b",1,[2,2],3,4,5,6,7,8,"aabbcc1122"]',closest:()=>false}]};
  assert.equal(accountKey(doc),"aabbcc1122");
});
test("lê o HTML em partes e encerra o fluxo depois dos cabeçalhos",async()=>{
  let cancelled=false;
  const response=new Response(new ReadableStream({
    start(s){
      for (const chunk of ['<html><pre class="raw_mess','age_text">From: Ana &lt;ana&#64;example.org&gt;\nAuthenti',
        'cation-Results: mx.google.com; dkim=pass; spf=fail\n','\nAuthentication-Results: mx.google.com; dmarc=pass']) s.enqueue(new TextEncoder().encode(chunk));
    },
    cancel(){cancelled=true;}
  }),{headers:{"content-type":"text/html; charset=utf-8"}});
  const result=await read(response);
  assert.equal(result.from,"ana@example.org");
  assert.deepEqual(result.auth,{spf:"fail",dkim:"pass",dmarc:""});
  assert.equal(cancelled,true);
});
test("ignora HTML inesperado e cabeçalho truncado",async()=>{
  const html=body=>new Response(body,{headers:{"Content-Type":"text/html"}});
  assert.equal(await read(html("<pre>"+valid+"</pre>")),null);
  assert.equal(await read(html('<pre id="raw_message_text">From: teste@example.net')),null);
  assert.equal(await read(html('<pre id="raw_message_text"><img src="https://example.org/">\n\n')),null);
  assert.equal((await read(new Response(valid))).auth.dmarc,"fail");
});
test("recusa remetente divergente, permite tentar de novo e guarda só os campos de análise na aba",async t=>{
  globalThis.location=new URL(base);
  globalThis.document={querySelectorAll:()=>[]};
  const row={dataset:ids,isConnected:true};
  const anchor={closest:()=>row};
  let reply=valid;
  const fn=t.mock.method(globalThis,"fetch",async()=>new Response(reply));
  try {
    assert.equal(await lookup(anchor,"outra@example.net"),null);
    reply=valid.replace("pessoa@","outra@");
    const result=await lookup(anchor,"outra@example.net");
    assert.deepEqual(Object.keys(result).sort(),["auth","recipientDomain","replyTo"]);
    assert.equal((await lookup(anchor,"outra@example.net")).auth.dmarc,"fail");
    assert.equal(fn.mock.callCount(),2);
    const [url,opt]=fn.mock.calls[0].arguments;
    assert.equal(url,base+"?view=om&th="+ids.legacyMessageId);
    assert.deepEqual([opt.mode,opt.credentials,opt.cache,opt.redirect,opt.referrerPolicy],["same-origin","same-origin","no-store","error","no-referrer"]);
    globalThis.location=new URL("https://example.net/mail/u/2/");
    assert.equal(await lookup(anchor,"outra@example.net"),null);
  } finally {delete globalThis.location;delete globalThis.document;}
});
