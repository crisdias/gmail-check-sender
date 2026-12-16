(() => {
  "use strict";

  const MESSAGE = "div.adn[data-message-id],div.adn[data-legacy-message-id]";
  const BODY = ".a3s,.ii.gt";
  const MAX_HEADERS = 256 * 1024;
  const empty = () => ({
    from: "", name: "", replyTo: "", links: [], recipientDomain: "",
    auth: { spf: "", dkim: "", dmarc: "" },
  });

  // Decode only the display name. An encoded word must never supply the mailbox.
  function displayName(value) {
    return value.trim().replace(/^"(.*)"$/, "$1")
      .replace(/\?=[ \t]+(?==\?[^?\s]+\?[bq]\?)/gi, "?=")
      .replace(/=\?([a-z0-9._-]{1,40})\?([bq])\?([^?]{1,1024})\?=/gi,
        (word, charset, coding, data) => {
          try {
            const bytes = coding.toLowerCase() === "b" ? atob(data)
              : data.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi,
                (_, hex) => String.fromCharCode(parseInt(hex, 16)));
            return new TextDecoder(charset, { fatal: true })
              .decode(Uint8Array.from(bytes, ch => ch.charCodeAt(0)));
          } catch {
            return word;
          }
        }).slice(0, 256);
  }

  // One mailbox, conservative syntax. Never pick an arbitrary address out of
  // a list or a display name that looks like an address.
  function mailbox(value) {
    if (!value || value.length > 4096) return null;
    // Quoted display names can include an address in angle brackets.
    value = value.replace(/^"((?:[^"\\]|\\.)*)"(?=\s*<)/, (_,name)=>'"'+name.replace(/[<>]/g,"")+'"');
    const parts = /^([^<>]*)<([^<>]+)>$/.exec(value);
    const email = (parts ? parts[2] : value).trim();
    if (email.length > 254 || !/^[^\s<>(),;:"@\\]+@[a-z0-9.\-\p{L}\p{M}\p{N}]+$/iu.test(email)) return null;
    return { email, name: parts ? displayName(parts[1]) : "" };
  }

  // A semicolon inside a comment or quoted property is not an auth result.
  function authentication(value) {
    const results = empty().auth;
    if (!value || value.length > 16384) return results;
    let depth = 0, quoted = false, plain = "";
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (ch === "\\" && (depth || quoted)) { i++; continue; }
      if (!depth && ch === '"') quoted = !quoted;
      else if (!quoted && ch === "(") depth++;
      else if (!quoted && depth && ch === ")") depth--;
      else if (!depth && !quoted) plain += ch;
    }
    if (depth || quoted) return results;
    const fields = plain.split(";");
    if (fields.shift().trim().toLowerCase() !== "mx.google.com") return results;
    for (const field of fields) {
      const item = /^(spf|dkim|dmarc)\s*=\s*(pass|fail|softfail|neutral|none|temperror|permerror|policy)(?:\s|$)/i.exec(field.trim());
      if (!item) continue;
      const key = item[1].toLowerCase();
      const result = item[2].toLowerCase();
      if (!results[key] || (key === "dkim" && result === "pass")) results[key] = result;
    }
    return results;
  }

  // For both automatic and manually pasted originals. These are reported
  // results, not a fresh cryptographic verification of the message.
  function parseHeaders(text) {
    if (typeof text !== "string") return empty();
    const prefix = text.slice(0, MAX_HEADERS + 4);
    const separator = /\r\n\r\n|\n\n|\r\r/.exec(prefix);
    const end = separator ? separator.index : text.length;
    if (end > MAX_HEADERS) return empty();
    const fields = new Map();
    const wanted = new Set(["from", "reply-to", "delivered-to", "to", "authentication-results"]);
    const block = prefix.slice(0, end).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trimEnd();
    for (const line of block.replace(/\n[ \t]+/g, " ").split("\n")) {
      const colon = line.indexOf(":");
      if (colon < 1 || !/^[!-9;-~]+$/.test(line.slice(0, colon))) return empty();
      const key = line.slice(0, colon).toLowerCase();
      if (!wanted.has(key)) continue;
      if (fields.has(key)) {
        if (key === "from") return empty();
        // Only the receiving system's topmost result is considered.
        continue;
      }
      fields.set(key, line.slice(colon + 1).trim());
    }
    const sender = mailbox(fields.get("from"));
    if (!sender) return empty();
    const recipient = mailbox(fields.get("delivered-to")) || mailbox(fields.get("to"));
    return {
      ...empty(), from: sender.email, name: sender.name,
      replyTo: mailbox(fields.get("reply-to"))?.email || "",
      recipientDomain: recipient?.email.split("@")[1].toLowerCase() || "",
      auth: authentication(fields.get("authentication-results")),
    };
  }

  function linksIn(body) {
    const links = [];
    for (const a of body.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href").trim();
      if (!/^https?:\/\//i.test(href) || href.length > 8192) continue;
      links.push({ href, text: (a.textContent || "").trim().slice(0, 512) });
      if (links.length === 128) break;
    }
    return links;
  }

  function visible(el) {
    return !el.closest('[hidden],[aria-hidden="true"]') && el.getClientRects().length > 0;
  }

  function readMessage(row) {
    // A message can contain arbitrary HTML, including imitation Gmail UI.
    if (row.closest(BODY) || row.parentElement?.closest(MESSAGE)) return null;
    const body = row.querySelector(BODY);
    const sender = row.querySelector("h3.iw span.gD[email]");
    if (!body || !sender || sender.closest(BODY) || sender.closest(MESSAGE) !== row) return null;
    if (!(sender.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING)) return null;
    if (!visible(body) || !visible(sender)) return null;
    const address = mailbox(sender.getAttribute("email"));
    if (!address) return null;
    const name = (sender.getAttribute("name") || sender.textContent || "").trim().slice(0, 256);
    // No guesses from body text or untrusted headers. Gmail's regular message
    // view does not reliably expose Reply-To or Authentication-Results.
    const message = { ...empty(), from: address.email, name, links: linksIn(body) };
    return { message, header: sender.closest("h3.iw") };
  }

  function start(onMessage) {
    const mounted = new Map();
    let timer = null, stopped = false;
    function remove(row) {
      const current = mounted.get(row);
      if (!current) return;
      mounted.delete(row);
      current.anchor.remove();
      if (typeof current.cleanup === "function") current.cleanup();
    }
    function scan() {
      timer = null;
      if (stopped) return;
      const seen = new Set();
      for (const row of document.querySelectorAll(MESSAGE)) {
        const data = readMessage(row);
        if (!data) continue;
        seen.add(row);
        const { message, header } = data;
        const signature = JSON.stringify([row.dataset.messageId, row.dataset.legacyMessageId, message]);
        const prev = mounted.get(row);
        if (prev?.signature === signature && prev.anchor.isConnected && prev.anchor.previousElementSibling === header) continue;
        remove(row);
        const anchor = document.createElement("span");
        anchor.setAttribute("data-remetente", "");
        header.after(anchor);
        const current = { anchor, signature };
        mounted.set(row, current);
        current.cleanup = onMessage(message, anchor);
      }
      for (const row of mounted.keys()) if (!seen.has(row)) remove(row);
    }
    const observer = new MutationObserver(() => {
      if (!stopped && timer === null) timer = setTimeout(scan, 100);
    });
    observer.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true,
      attributeFilter: ["email", "name", "href", "data-message-id", "data-legacy-message-id",
        "hidden", "aria-hidden", "class", "style"],
    });
    scan();
    return () => {
      stopped = true;
      observer.disconnect();
      clearTimeout(timer);
      for (const row of mounted.keys()) remove(row);
    };
  }

  globalThis.RemetenteGmail = Object.freeze({ start, parseHeaders });
})();
