(() => {
  "use strict";
  const origin = "https://mail.google.com";
  const limit = 1024 * 1024;
  const memo = new Map();
  const waiting = [];
  let active = 0;

  // The original belongs to the account and message in this row, never the
  // thread from location.hash or a URL supplied by the email.
  function candidates(pathname, ids, ik) {
    const path = pathname.match(/^\/mail\/(?:u\/\d+\/)?$/);
    if (!path) return [];
    const result=[];
    function add(field, id) {
      const u = new URL(path[0], origin);
      u.searchParams.set("view","om");
      u.searchParams.set(field,id);
      if (/^[0-9a-f]{6,16}$/i.test(ik || "")) u.searchParams.set("ik",ik);
      result.push(u.href);
    }
    const perm=(ids.messageId||"").replace(/^#/,"");
    const legacy=ids.legacyMessageId || "";
    const decimal=/^msg-f:(\d{1,20})$/.exec(perm);
    if (/^[a-f0-9]{8,20}$/i.test(legacy)) add("th",legacy);
    if (/^msg-(?:f|a|b|c|d|e|s|r):[a-z0-9_-]{1,128}$/i.test(perm)) add("permmsgid",perm);
    if (decimal && !result.some(s=>s.includes("&th="))) add("th",BigInt(decimal[1]).toString(16));
    return result;
  }

  // Read only the per-tab Gmail identifier needed by some versions of Show
  // original. Never execute page script or search through message HTML.
  function accountKey(doc) {
    for (const el of doc.querySelectorAll('a[href*="ik="]')) {
      if (el.closest(".adn,.a3s,.ii.gt")) continue;
      try {
        const link = new URL(el.href);
        if (link.origin!==origin || !link.pathname.startsWith("/mail/")) continue;
        const key = link.searchParams.get("ik");
        if (/^[a-f0-9]{6,16}$/i.test(key || "")) return key;
      } catch {}
    }
    for (const script of doc.querySelectorAll("script:not([src])")) {
      if (script.closest(".adn,.a3s,.ii.gt")) continue;
      const source=script.textContent;
      const pos=/\bGLOBALS\s*=\s*\[/.exec(source);
      if (!pos) continue;
      const first=pos.index+pos[0].length;
      let quoted=false, depth=0, column=0;
      for (let i=first;i<Math.min(first+65536,source.length);i++) {
        const ch=source[i];
        if (quoted && ch==="\\") { i++; continue; }
        if (ch==='"') quoted=!quoted;
        if (quoted) continue;
        if ("[{".includes(ch)) depth++;
        if ("]}".includes(ch) && --depth<0) break;
        if (!depth && ch==="," && ++column===9) {
          const item=/^\s*"([a-f0-9]{6,16})"/i.exec(source.slice(i+1,i+50));
          if (item) return item[1];
          break;
        }
      }
    }
    return "";
  }

  // Decode text without ever passing the response to a DOM/HTML parser.
  // Loading untrusted images or activating markup in a message is unnecessary.
  function entities(value) {
    const named={amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" "};
    return value.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-fA-F]{1,6});/g,(_,key)=>{
      if (key[0]!=="#") return named[key];
      const n=key[1]==="x"?parseInt(key.slice(2),16):Number(key.slice(1));
      return n<=0x10ffff?String.fromCodePoint(n):"�";
    });
  }
  async function read(response) {
    if (response.status!==200 || !response.body) return null;
    const mime=(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
    const html=mime==="text/html";
    if (!html && !["text/plain","message/rfc822"].includes(mime)) return null;
    const reader=response.body.getReader(), decoder=new TextDecoder();
    let data="", size=0, start=html?-1:0;
    try {
      while(size<limit) {
        const {value,done}=await reader.read();
        if (done) break;
        const bytes=value.subarray(0,limit-size);
        size+=bytes.length;
        data+=decoder.decode(bytes,{stream:true});
        if (start<0) {
          const marker=/<(?:pre|textarea)\b[^>]{0,2048}\braw_message_text\b[^>]{0,2048}>/i.exec(data);
          if (!marker) continue;
          start=marker.index+marker[0].length;
        }
        const raw=data.slice(start);
        const block=(html ? raw.replace(/&#(?:0*13|x0*d);/gi,"\r").replace(/&#(?:0*10|x0*a);/gi,"\n") : raw)
          .replace(/^(?:\r?\n)?/,"");
        const boundary=/\r?\n\r?\n|<\/(?:pre|textarea)>/i.exec(block);
        if (!boundary) continue;
        const headers=block.slice(0,boundary.index);
        if (html && headers.includes("<")) return null;
        return RemetenteGmail.parseHeaders(html ? entities(headers) : headers);
      }
    } finally { reader.cancel().catch(()=>{}); }
    return null;
  }

  async function load(urls, from, connected) {
    for (const url of urls) {
      if (!connected()) return null;
      const response=await fetch(url,{
        mode:"same-origin", credentials:"same-origin", redirect:"error", cache:"no-store",
        referrerPolicy:"no-referrer", signal:AbortSignal.timeout(7500)
      });
      if (!response.ok) {
        await response.body?.cancel().catch(()=>{});
        if ([400,404].includes(response.status)) continue;
        return null;
      }
      const parsed=await read(response);
      if (!parsed?.from) continue;
      if (parsed.from.toLowerCase()!==from.toLowerCase()) return null;
      return {auth:parsed.auth,replyTo:parsed.replyTo,recipientDomain:parsed.recipientDomain};
    }
    return null;
  }

  // Two concurrent requests per tab, even when expanding a long conversation.
  function pump() {
    while(active<2 && waiting.length) {
      const {task,resolve}=waiting.shift();
      active++;
      task().catch(()=>null).then(resolve).finally(()=>{active--; pump();});
    }
  }
  let key;
  function lookup(anchor,from) {
    if (location.origin!==origin) return Promise.resolve(null);
    const row=anchor.closest("div.adn");
    if (!row) return Promise.resolve(null);
    const {messageId,legacyMessageId}=row.dataset;
    const path=location.pathname;
    const cacheKey=JSON.stringify([path,messageId,legacyMessageId,from]);
    if (memo.has(cacheKey)) return memo.get(cacheKey);
    const connected=()=>row.isConnected && row.dataset.messageId===messageId &&
      row.dataset.legacyMessageId===legacyMessageId && location.pathname===path;
    const promise=new Promise(resolve=>{
      waiting.push({resolve,task:async()=>{
        if (!key) key=accountKey(document);
        return load(candidates(path,{messageId,legacyMessageId},key),from,connected);
      }});
      pump();
    });
    memo.set(cacheKey,promise);
    promise.then(res=>{
      if (!res) memo.delete(cacheKey);
      while(memo.size>150) memo.delete(memo.keys().next().value);
    });
    return promise;
  }
  globalThis.RemetenteOriginal=Object.freeze({lookup,candidates,read,accountKey});
})();
