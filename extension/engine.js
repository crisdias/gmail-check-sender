(() => {
  "use strict";

  // The lists are snapshots. Replace the object after an update so each tab
  // needs to build the indexes only once, regardless of thread length.
  const indexes = new WeakMap();
  const emptyFeeds = {};
  function index(feeds) {
    if (!indexes.has(feeds)) {
      const prepare = list => new Set(Array.isArray(list) ? list : []);
      indexes.set(feeds, { phishing: prepare(feeds.phishing), disposable: prepare(feeds.disposable) });
    }
    return indexes.get(feeds);
  }

  const below = (host, zone) => host === zone || host.endsWith("." + zone);
  function listed(host, set) {
    if (!set.size) return null;
    if (/^[0-9.]+$/.test(host)) return set.has(host) ? host : "";
    for (let dot = host.indexOf("."); dot > 0; dot = host.indexOf(".")) {
      if (set.has(host)) return host;
      host = host.slice(dot + 1);
    }
    return "";
  }

  function hostOf(value) {
    if (!value || value.length > 512 || !/^[\p{L}\p{M}\p{N}.-]+$/u.test(value)) return "";
    try {
      const host = new URL("https://" + value).hostname.replace(/\.$/, "");
      if (!host.includes(".") || host.length > 253) return "";
      return host.split(".").every(label => /^[a-z0-9-]{1,63}$/.test(label)
        && !label.startsWith("-") && !label.endsWith("-")) ? host : "";
    } catch { return ""; }
  }

  function address(value) {
    const parts = String(value || "").trim().split("@");
    const host = parts.length === 2 && parts[0] ? hostOf(parts[1]) : "";
    return { host, raw: parts[1] || "", key: host && (parts[0].toLowerCase() + "@" + host) };
  }

  // Targeted visual clues, not an exhaustive list of brands or scripts.
  const brands = new Map([
    ["google", ["google.com", "google.com.br", "youtube.com"]],
    ["netflix", ["netflix.com"]], ["paypal", ["paypal.com", "paypal.com.br"]],
    ["microsoft", ["microsoft.com"]],
    ["nubank", ["nubank.com.br"]], ["itau", ["itau.com.br"]],
    ["banco do brasil", ["bb.com.br"]], ["bradesco", ["bradesco.com.br"]],
    ["mercado livre", ["mercadolivre.com.br", "mercadolibre.com"]],
    ["amazon", ["amazon.com", "amazon.com.br"]], ["apple", ["apple.com"]],
  ]);
  const hidden = /[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/u;
  const similar = { "а":"a","е":"e","і":"i","о":"o","р":"p","с":"c","х":"x","у":"y",
    "ѕ":"s","ј":"j","ӏ":"l","α":"a","ο":"o","ι":"i","0":"o","1":"l" };
  const clean = value => String(value || "").normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
  const visual = value => clean(value).normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "")
    .replace(/[аеіорсхуѕјӏαοι01]/gu, c => similar[c]);

  function imitates(host, raw, protectedDomains) {
    const skeleton = visual(raw).replace(/\.$/, "");
    for (const zone of protectedDomains) {
      if (!zone || below(host, zone)) continue;
      if (below(skeleton, visual(zone)) || ("." + host + ".").includes("." + zone + ".")) return zone;
    }
    return "";
  }

  function web(value) {
    if (typeof value !== "string" || value.length > 8192 || !/^https?:\/\//i.test(value)) return null;
    try { return new URL(value); } catch { return null; }
  }
  const google = new Set(["www.google.com", "google.com", "www.google.com.br", "google.com.br"]);
  const shortened = new Set(["bit.ly","t.co","tinyurl.com","goo.gl","ow.ly","is.gd","buff.ly","lnkd.in","youtu.be","amzn.to","cutt.ly","rebrand.ly","rb.gy"]);
  const googleRedirect = url => google.has(url.hostname) && url.pathname === "/url";
  function destination(href) {
    const via = [];
    let raw = href;
    let url = web(raw);
    for (let i = 0; url && i < 3 && googleRedirect(url) && !url.username && !url.password; i++) {
      const target = ["q", "url"].map(key => url.searchParams.get(key)).find(value => web(value));
      if (!target) break;
      via.push(url.hostname);
      raw = target;
      url = web(raw);
    }
    if (!url) return null;
    // URL.hostname converts Unicode to ASCII. Keep original spelling only for
    // visual comparisons, and only if it resolves to the same canonical host.
    const host = url.hostname.replace(/\.$/, "");
    const original = raw.split(/[/#?]/, 4)[2]?.split("@").pop().split(":")[0];
    const spelling = host.includes("xn--") && hostOf(original) === host ? original : host;
    if (!host) return null;
    return { url, host, spelling, via, unresolved: googleRedirect(url),
      shortened: shortened.has(host.replace(/^www\./, "")), invisible: hidden.test(original) };
  }
  function shownDomain(text) {
    text = String(text || "").trim();
    if (!text || text.length > 512 || /\s/.test(text)) return "";
    const url = web(text) || web("https://" + text);
    if (!url || url.username || url.password) return "";
    return hostOf(url.hostname);
  }

  function analyze(message, feeds = emptyFeeds, history = []) {
    const lists = index(feeds);
    const evidence = new Map();
    function add(id, level, title, detail) {
      if (!evidence.has(id)) evidence.set(id, { level, title, detail });
    }
    const sender = address(message.from);
    const domain = sender.host;
    const name = clean(message.name);
    const reply = address(message.replyTo);
    const known = history.filter(contact => name && clean(contact.name) === name)
      .map(contact => address(contact.from)).filter(contact => contact.host);
    const protectedDomains = new Set([hostOf(message.recipientDomain), ...known.map(c => c.host)]);
    for (const zones of brands.values()) for (const zone of zones) protectedDomains.add(zone);

    function check(host, raw, source) {
      if (!host) return;
      const phishing = listed(host, lists.phishing);
      const international = /(^|\.)xn--/.test(host);
      if (phishing)
        add("list-" + source, "danger", source + " na lista de phishing", "A lista inclui " + host + " ou um domínio acima dele.");
      const target = imitates(host, raw, protectedDomains);
      if (target)
        add("copy-" + source, "danger", source + " com domínio parecido", host + " se parece com " + target + ". Confira a grafia.");
      else if (international)
        add("idn-" + source, "caution", source + " com domínio internacionalizado", "Confira a grafia de " + host + ". Acentos e outros alfabetos também são usados por sites legítimos.");
      return { phishing, resembles: target, international };
    }
    if (!domain) add("invalid", "caution", "Remetente incompleto", "Não foi possível identificar o domínio do endereço.");
    check(domain, sender.raw, "Remetente");
    if (hidden.test(message.name) || hidden.test(message.from))
      add("hidden", "caution", "Caracteres invisíveis", "O nome ou endereço contém caracteres que podem alterar a ordem de leitura.");
    const zones = brands.get(visual(name));
    if (domain && zones && !zones.some(zone => below(domain, zone)))
      add("brand", "caution", "Confira a marca anunciada", "O nome sugere " + zones[0] + ", mas o remetente usa " + domain + ". A lista de domínios conhecidos é parcial.");
    const shown = address(name);
    if (shown.key && shown.key !== sender.key)
      add("name", "caution", "Endereço diferente no nome", "O nome exibido contém outro endereço. Confira o campo De.");
    if (known.length && !known.some(c => c.key === sender.key))
      add("history", "caution", "Nome conhecido, endereço novo", "Você já confirmou esse nome com outro endereço. Confira a mudança por outro canal.");

    if (reply.host && reply.host !== domain) {
      check(reply.host, reply.raw, "Destino da resposta");
      add("reply", "caution", "Resposta em outro domínio", "Ao responder, a mensagem vai para " + reply.host + ". Isso também ocorre em listas e serviços de atendimento.");
    } else if (message.replyTo && !reply.host) {
      add("reply", "caution", "Resposta sem destino claro", "Confira o campo Reply-To antes de responder.");
    }
    for (const host of [domain, reply.host]) {
      if (listed(host, lists.disposable))
        add("temporary", "caution", "Domínio de e-mail descartável", host + " aparece na lista de endereços temporários.");
    }
    const failed = ["dmarc", "dkim", "spf"].filter(key => /^(fail|softfail)$/i.test(message.auth?.[key]));
    // DMARC can pass via either aligned mechanism. Keep individual failures
    // in the technical report, unless both contradict the reported pass.
    const domainAuthenticated = /^pass$/i.test(message.auth?.dmarc) &&
      !(failed.includes("spf") && failed.includes("dkim"));
    if (failed.length && !domainAuthenticated)
      add("auth", "caution", "Falha de autenticação", "O cabeçalho relata falha em " + failed.join(", ").toUpperCase() + ". Encaminhamentos também podem causar falhas.");

    // Return only domains and check results. Never include URL paths,
    // credentials, query parameters or arbitrary text from the message.
    const linkReports = [];
    for (const link of message.links || []) {
      const target = destination(link.href);
      if (!target) {
        linkReports.push({host:"",level:"unavailable"});
        continue;
      }
      const { url, host, spelling, via, unresolved, shortened, invisible } = target;
      const checks = check(host, spelling, "Link");
      const label = shownDomain(link.text);
      const mismatch = !!label && label.replace(/^www\./, "") !== host.replace(/^www\./, "");
      const credentials = !!(url.username || url.password);
      if (credentials)
        add("userinfo", "danger", "Link com credenciais no endereço", "O destino real fica depois do @ e aponta para " + host + ".");
      if (mismatch)
        add("mismatch", "caution", "Link com outro destino", "O texto mostra " + label + " e o link aponta para " + host + ". Pode haver um redirecionamento.");
      if (invisible)
        add("hidden-link", "caution", "Caracteres invisíveis no link", "Confira a grafia do domínio " + host + ".");
      const level = checks.phishing || checks.resembles || credentials ? "danger" :
        mismatch || checks.international || invisible ? "caution" : "neutral";
      linkReports.push({host, level, ...checks, label, mismatch, credentials, via, unresolved, shortened, invisible});
    }
    const severity = { danger: 2, caution: 1, neutral: 0 };
    const findings = [...evidence.values()].sort((a, b) => severity[b.level] - severity[a.level]);
    return { level: findings[0]?.level || "neutral", findings, domain, domainAuthenticated, linkReports };
  }

  globalThis.RemetenteEngine = Object.freeze({ analyze });
})();
