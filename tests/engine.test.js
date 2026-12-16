import { test } from "node:test";
import assert from "node:assert/strict";
import "../extension/engine.js";

import "../extension/view.js";
const { verdict } = globalThis.RemetenteView;
const { analyze } = globalThis.RemetenteEngine;
const from = "contato@noticias.example";
const scan = (overrides, feeds, history) => analyze({ from, ...overrides }, feeds, history);
const checkLink = (href, text = "", feeds) => scan({ links: [{ href, text }] }, feeds);

test("a ausência de alertas não certifica a identidade nem pressupõe autenticação", () => {
  assert.deepEqual(scan({}), { level: "neutral", findings: [], domain: "noticias.example", domainAuthenticated: false, linkReports: [] });
  assert.equal(scan({ from: "?" }).level, "caution");
  assert.equal(scan({ from: "teste@dominio.example/outra" }).domain, "");
  assert.equal(scan({ from: "A@DOMINIO.EXAMPLE." }).domain, "dominio.example");
});

test("falhas relatadas e ausência de dados têm resultados distintos", () => {
  assert.equal(scan({ auth: { spf: "pass", dkim: "", dmarc: "none" } }).level, "neutral");
  const result = scan({ auth: { spf: "softfail", dmarc: "FAIL" } });
  assert.equal(result.level, "caution");
  assert.match(result.findings[0].detail, /DMARC, SPF/);
});

test("destino da resposta e endereço descartável", () => {
  assert.equal(scan({ replyTo: "atendimento@NOTICIAS.example" }).level, "neutral");
  const result = scan({ replyTo: "oi@temporario.example" }, { disposable: ["temporario.example"] });
  assert.equal(result.findings.length, 2);
  assert.equal(result.level, "caution");
  assert.equal(scan({ replyTo: "oi@x.risco.example" }, { phishing: ["risco.example"] }).level, "danger");
});

test("domínios de risco têm limites de rótulo, mesmo sob subdomínios", () => {
  const feeds = { phishing: ["perigo.example"] };
  assert.equal(scan({ from: "x@a.b.perigo.example" }, feeds).level, "danger");
  assert.equal(scan({ from: "x@semperigo.example" }, feeds).level, "neutral");
  assert.equal(scan({ from: "x@perigo.example.outra.example" }, feeds).level, "neutral");
  assert.equal(scan({ from: "x@perigo.example" }, { phishing: [] }).level, "neutral");
});

test("o índice é reaproveitado entre mensagens e substituído com a base", () => {
  let reads = 0;
  const feeds = { get phishing() { reads++; return ["noticias.example"]; } };
  assert.equal(scan({}, feeds).level, "danger");
  assert.equal(scan({}, feeds).level, "danger");
  assert.equal(reads, 1);
  assert.equal(scan({}, { phishing: [] }).level, "neutral");
});

test("sinais de imitação de marcas e do domínio do destinatário", () => {
  assert.equal(scan({ name: "Netflix", from: "x@mail.netflix.com" }).level, "neutral");
  assert.equal(scan({ name: "Netflix" }).level, "caution");
  assert.equal(scan({ from: "a@netflíx.com" }).level, "danger");
  assert.equal(scan({ from: "a@раypal.com" }).level, "danger"); // Cyrillic first letters
  assert.equal(scan({ from: "a@google.com.outra.example" }).level, "danger");
  assert.equal(scan({ from: "a@g00gle.com" }).level, "danger");
  assert.equal(scan({ from: "a@minhaempresа.example", recipientDomain: "minhaempresa.example" }).level, "danger");
  assert.equal(scan({ from: "a@café.example" }).level, "caution");
  assert.equal(scan({ name: "nome\u202einvertido" }).level, "caution");
  assert.equal(scan({ name: "outro@loja.example" }).level, "caution");
});

test("um nome salvo pode ter vários endereços e nenhum suprime outros alertas", () => {
  const history = [{ name: "Clara Santos", from: "outra@loja.example" }, { name: "Clara Santos", from }];
  assert.equal(scan({ name: " CLARA  Santos " }, {}, history).level, "neutral");
  assert.equal(scan({ name: "Clara Santos", from: "x@outro.example" }, {}, history).level, "caution");
  assert.equal(scan({ name: "Clara Santos" }, { phishing: ["noticias.example"] }, history).level, "danger");
});

test("links mascarados, credenciais, rótulos comuns e URLs que não são web", () => {
  assert.equal(checkLink("https://www.loja.example", "loja.example").level, "neutral");
  assert.equal(checkLink("https://site.example", "Clique aqui").level, "neutral");
  assert.equal(checkLink("https://site.example/?pedido=123", "https://outra.example/preco").level, "caution");
  assert.equal(checkLink("https://loja.example@outro.example/").level, "danger");
  assert.equal(checkLink("mailto:abc@example.org", "Outro endereço").level, "neutral");
  assert.equal(checkLink("https://[").level, "neutral");
  assert.equal(checkLink("https://netflíx.com").level, "danger");
  assert.equal(checkLink("https://xn--caf-dma.example").level, "caution");
});

test("redirecionamentos conhecidos são lidos sem conexão e sem expor parâmetros", () => {
  const feeds = { phishing: ["risco.example"] };
  const url = "https://risco.example/?abc=conteudoPrivado";
  for (const start of ["https://www.google.com/url?q=", "https://google.com.br/url?url="]) {
    const result = checkLink(start + encodeURIComponent(url), "loja.example", feeds);
    assert.equal(result.level, "danger");
    assert.match(result.findings[0].detail, /risco.example/);
    assert.doesNotMatch(JSON.stringify(result), /conteudoPrivado/);
  }
  assert.equal(checkLink("https://www.google.com/url?q=https%3A%2F%2Floja.example", "loja.example").level, "neutral");
  assert.equal(checkLink("https://www.google.com.outra.example/url?q=https%3A%2F%2Floja.example", "loja.example").level, "danger");
});

test("vários links repetidos geram um alerta por tipo, com o mais grave antes", () => {
  const links = Array(128).fill({ href: "https://perigo.example", text: "site.example" });
  const res = scan({ links, auth: { dmarc: "fail" } }, { phishing: ["perigo.example"] });
  assert.deepEqual(res.findings.map(f => f.level), ["danger", "caution", "caution"]);
});

test("com DMARC aprovado, uma falha isolada permanece nos detalhes", () => {
  for (const auth of [
    {spf:"fail", dkim:"pass", dmarc:"pass"},
    {spf:"softfail", dkim:"pass", dmarc:"PASS"},
    {spf:"pass", dkim:"fail", dmarc:"pass"},
    {spf:"pass", dkim:"pass", dmarc:"pass"}
  ]) {
    const result=scan({auth});
    assert.equal(result.level,"neutral");
    assert.deepEqual(result.findings,[]);
    assert.equal(verdict(result,"read",true),"Domínio autenticado");
    assert.equal(verdict(result,"read"),"Domínio autenticado");
  }
});

test("sem DMARC aprovado ou com falhas contraditórias, não confirma o domínio", () => {
  for (const dmarc of ["", "fail", "none", "temperror", "permerror"]) {
    assert.equal(scan({auth:{spf:"fail",dkim:"pass",dmarc}}).level,"caution");
    assert.equal(scan({auth:{spf:"pass",dkim:"pass",dmarc}}).domainAuthenticated,false);
  }
  const inconsistent=scan({auth:{spf:"fail",dkim:"fail",dmarc:"pass"}});
  assert.equal(inconsistent.level,"caution");
  assert.equal(inconsistent.domainAuthenticated,false);
});

test("DMARC aprovado não oculta links, contatos alterados ou destino da resposta", () => {
  const auth={spf:"fail",dkim:"pass",dmarc:"pass"};
  for (const r of [
    scan({auth,replyTo:"alguem@outra.example"}),
    scan({auth,name:"Ana"},{},[{name:"Ana",from:"ana@anterior.example"}]),
    scan({auth,links:[{href:"https://outra.example",text:"noticias.example"}]})
  ]) {
    assert.equal(verdict(r,"read",true),"Confira os detalhes");
    assert.equal(r.findings.length,1);
    assert.notEqual(r.findings[0].title,"Falha de autenticação");
  }
  const danger=scan({auth,links:[{href:"https://risco.example"}]},{phishing:["risco.example"]});
  assert.equal(verdict(danger,"read"),"Risco detectado");
});

test("cada link mantém os próprios resultados, mesmo com domínio repetido",()=>{
  const links=[
    {href:"https://sub.site.example/p?key=privada",text:"sub.site.example"},
    {href:"https://sub.site.example/privada",text:"loja.example"},
    {href:"https://outra.example",text:"Ver pedido"},
    {href:"https://["}
  ];
  const {linkReports:rows}=scan({links},{phishing:["site.example"]});
  assert.equal(rows.length,4);
  assert.deepEqual(rows.map(r=>r.level),["danger","danger","neutral","unavailable"]);
  assert.equal(rows[0].phishing,"site.example");
  assert.equal(rows[0].mismatch,false);
  assert.equal(rows[1].mismatch,true);
  assert.equal(rows[1].label,"loja.example");
  assert.equal(rows[2].label,"");
  assert.equal(rows[2].phishing,"");
  assert.doesNotMatch(JSON.stringify(rows),/privada|Ver pedido/);
});

test("a ausência da lista e um destino final desconhecido ficam explícitos",()=>{
  const [r]=checkLink("https://www.google.com/url?q=https%3A%2F%2Fbit.ly%2Fprivado","Abrir").linkReports;
  assert.equal(r.phishing,null);
  assert.equal(r.shortened,true);
  assert.deepEqual(r.via,["www.google.com"]);
  assert.equal(r.host,"bit.ly");
  assert.equal(checkLink("https://www.google.com/url?x=1").linkReports[0].unresolved,true);
});

test("o relatório identifica imitações e credenciais sem mostrar usuário ou senha",()=>{
  const [r]=checkLink("https://segredo:senha@netflíx.com:8443/conta","netflix.com").linkReports;
  assert.equal(r.credentials,true);
  assert.equal(r.international,true);
  assert.equal(r.resembles,"netflix.com");
  assert.equal(r.level,"danger");
  assert.doesNotMatch(JSON.stringify(r),/segredo|senha|8443|conta/);
  const hidden=checkLink("https://ex\u200bample.org").linkReports[0];
  assert.equal(hidden.invisible,true);
  assert.equal(hidden.level,"caution");
});
