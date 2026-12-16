(() => {
  "use strict";
  const {el,render,verdict}=RemetenteView;
  const style = new CSSStyleSheet();
  style.replaceSync(`
    :host{all:initial;display:inline-block;vertical-align:middle;margin-inline-start:7px;color-scheme:light}
    *{box-sizing:border-box}
    button,dialog{font:14px/1.45 Arial,sans-serif;color:#202124}
    button{cursor:pointer;border:0;padding:2px 4px;background:transparent;color:#185abc}
    button:hover{text-decoration:underline}
    button:focus-visible{outline:2px solid #185abc}
    .chip{font-size:12px;white-space:nowrap}
    .chip::after{content:' ▾'}
    .neutral{color:#5f6368}
    .caution{color:#854905;font-weight:bold}
    .danger{color:#b3261e;font-weight:bold}
    @media(prefers-color-scheme:dark){.chip{background:#fff;border-radius:3px}}
    dialog{width:min(425px,94vw);max-height:85vh;overflow:auto;padding:16px 20px;border:1px solid #dadce0;box-shadow:0 4px 16px #20212426;background:#fff;border-radius:6px;overflow-wrap:anywhere}
    dialog::backdrop{background:#20212430}
    header{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}
    .verdict{font-size:15px;font-weight:bold}
    .address{display:block;margin:3px 0 14px}
    .finding{margin:10px 0}
    p{margin:3px 0;color:#34383d;font-weight:400}
    .meta{font-size:13px;color:#5f6368;margin-top:8px}
    ${RemetenteView.linkStyle}
  `);
  RemetenteGmail.start((message,anchor)=>{
    const shadow=anchor.attachShadow({mode:"closed"});
    shadow.adoptedStyleSheets=[style];
    const chip=el("button","Analisando…","chip");
    chip.type="button";
    const dialog=el("dialog");
    dialog.setAttribute("aria-label","Análise do remetente");
    const header=el("header"), close=el("button","Fechar"), body=el("div");
    close.type="button";
    header.append(el("strong","Remetente"),close);
    dialog.append(header,body);
    shadow.append(chip,dialog);
    for(const type of ["click","mousedown","keydown","keyup","pointerdown"]) {
      shadow.addEventListener(type,e=>e.stopPropagation());
    }
    close.onclick=()=>dialog.close();
    dialog.onclick=e=>{ if(e.target===dialog) dialog.close(); };
    let revision=0, pending=false, state="loading";
    async function analyze() {
      const current=++revision;
      let result;
      try { result=await chrome.runtime.sendMessage({type:"analyze",message}); } catch {}
      if (!anchor.isConnected || current!==revision) return;
      chip.className="chip "+(result?.level||"");
      chip.textContent=verdict(result,state,true);
      chip.setAttribute("aria-label","Remetente · "+chip.textContent);
      render(body,message,result,state);
      if (state==="error") {
        const retry=el("button","Tentar novamente");
        retry.type="button";
        retry.onclick=checkOriginal;
        body.append(retry);
      }
    }
    async function checkOriginal() {
      if (pending) return;
      pending=true;
      state="loading";
      analyze();
      const details=await RemetenteOriginal.lookup(anchor,message.from).catch(()=>null);
      if (!anchor.isConnected) return;
      pending=false;
      state=details?"read":"error";
      if (details) Object.assign(message,details);
      analyze();
    }
    chip.onclick=()=>{ if (!dialog.open) { dialog.showModal(); analyze(); } };
    checkOriginal();
    return ()=>{ if(dialog.open) dialog.close(); };
  });
})();
