import test from "node:test";
import assert from "node:assert/strict";
import "../extension/gmail.js";

const { parseHeaders } = globalThis.RemetenteGmail;

test("lê cabeçalhos originais, linhas dobradas e resultados informados pelo Gmail", () => {
  const header = [
    "Delivered-To: eu@Exemplo.org",
    "To: lista@example.net",
    "From: =?UTF-8?Q?Jo=C3=A3o?= =?UTF-8?B?IFNpbHZh?=",
    " <joao@example.com>",
    "Reply-To: Respostas <respostas@example.com>",
    "Authentication-Results: mx.google.com;",
    "\tdkim=pass header.d=example.com;",
    " spf=softfail (remetente externo) smtp.mailfrom=example.com;",
    " dmarc=fail (p=REJECT) header.from=example.com",
    "Subject: conteúdo privado",
    "",
    "texto privado https://example.net/",
    "From: outro@example.com",
  ].join("\r\n");
  assert.deepEqual(parseHeaders(header), {
    from: "joao@example.com", name: "João Silva", replyTo: "respostas@example.com",
    recipientDomain: "exemplo.org", links: [],
    auth: { spf: "softfail", dkim: "pass", dmarc: "fail" },
  });
});

test("lê apenas o campo From e permite resultados indisponíveis", () => {
  const plain = parseHeaders("From: Ana <ana+lista@example.org>\nTo: Ana <a@EXAMPLE.NET>\n");
  assert.equal(plain.from, "ana+lista@example.org");
  assert.equal(plain.recipientDomain, "example.net");
  assert.deepEqual(plain.auth, { spf: "", dkim: "", dmarc: "" });
  assert.equal(plain.replyTo, "");
  assert.equal(parseHeaders('From: "Ana, Maria" <ana@example.org>').name, "Ana, Maria");
  assert.equal(parseHeaders('From: =?iso-8859-1?Q?Jos=E9?= <a@example.org>').name, "José");
});

test("não aceita domínio parecido, cabeçalhos tardios, ARC ou o corpo como resultado do Gmail", () => {
  for (const bad of [
    "Authentication-Results: mx.google.com.example.org; spf=pass",
    "Authentication-Results: outro.com; spf=pass\nAuthentication-Results: mx.google.com; spf=pass",
    "ARC-Authentication-Results: i=1; mx.google.com; spf=pass",
    "\nAuthentication-Results: mx.google.com; spf=pass",
  ]) assert.equal(parseHeaders("From: a@example.org\n" + bad).auth.spf, "");
});

test("interpreta comentários aninhados e propriedades entre aspas sem inventar resultados", () => {
  const header = [
    "From: a@example.org",
    'Authentication-Results: mx.google.com; spf=fail (note (x); dmarc=pass) reason="; dkim=pass";',
    "Authentication-Results: mx.google.com; spf=pass",
  ].join("\n");
  assert.deepEqual(parseHeaders(header).auth, { spf: "fail", dkim: "", dmarc: "" });
});

test("recusa entradas inválidas, remetentes ambíguos e cabeçalho grande", () => {
  for (const input of [
    null, undefined, 23, "", "texto\nFrom: a@example.org",
    "From: a@example.org, b@example.org", "From: a@example.org\nFrom: b@example.org",
    "From: Ana <a@example.org>, Bob <b@example.org>",
    "From: =?utf-8?Q?a=40example.org?=",
    "From: a@example.org\nX-Long: " + "x".repeat(262144),
  ]) assert.equal(parseHeaders(input).from, "");
  const largeBody = "From: a@example.org\n\n" + "x".repeat(300000);
  assert.equal(parseHeaders(largeBody).from, "a@example.org");
});
