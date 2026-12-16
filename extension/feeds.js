(() => {
  "use strict";
  const limit = 6_000_000;
  const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,58}[a-z0-9])$/;
  function validate(data) {
    const age = Date.now() - Date.parse(data?.generatedAt);
    if (data?.version !== 1 || typeof data.generatedAt !== "string" ||
        !Number.isFinite(age) || age < -900000 || age > 86400000) throw Error("data");
    for (const key of ["phishing", "disposable"]) {
      const list = data[key];
      if (!Array.isArray(list) || list.length > 250000 || list.length < (key === "phishing" ? 10000 : 1000) ||
          !list.every(d => typeof d === "string" && d.length <= 253 && domain.test(d))) throw Error("lista");
    }
    return {version:1, generatedAt:data.generatedAt, phishing:data.phishing, disposable:data.disposable};
  }
  // Only the optional build grants a host permission, for one exact host.
  const pattern=globalThis.chrome?.runtime?.getManifest()?.host_permissions?.[0] || "";
  const endpoint=/^https:\/\/[a-z0-9.-]+\/\*$/.test(pattern) ? pattern.slice(0,-1)+"v1/feeds.json" : "";
  async function download() {
    if (!endpoint) throw Error("sem servidor");
    const res = await fetch(endpoint, {
      credentials:"omit", redirect:"error", cache:"no-store", referrerPolicy:"no-referrer",
      signal:AbortSignal.timeout(20000)
    });
    if (res.status !== 200 || !/^application\/json\b/i.test(res.headers.get("content-type"))) throw Error("resposta");
    const reader = res.body.getReader(), decoder = new TextDecoder("utf-8",{fatal:true});
    let bytes=0, text="";
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) { await reader.cancel(); throw Error("tamanho"); }
      text += decoder.decode(value,{stream:true});
    }
    return validate(JSON.parse(text + decoder.decode()));
  }
  globalThis.RemetenteFeeds = {validate, download, enabled:!!endpoint};
})();
