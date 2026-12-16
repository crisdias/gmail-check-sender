(() => {
  "use strict";
  const el = (tag,text,cls) => {
    const n=document.createElement(tag);
    if (text) n.textContent=text;
    if (cls) n.className=cls;
    return n;
  };
  const labels={danger:"Risco detectado",caution:"Confira os detalhes",neutral:"Sem alerta nas verificações"};
  function verdict(result,state,compact=false) {
    if (!result) return "Análise indisponível";
    if (result.level!=="neutral") return labels[result.level];
    if (state==="loading") return "Verificando…";
    if (result.domainAuthenticated) return "Domínio autenticado";
    return compact?"Sem alerta":labels.neutral;
  }
  function status(s) {
    if (s?.enabled===false) return "Regras locais · listas não configuradas";
    if (!s?.count) return "Somente regras locais · listas indisponíveis";
    const age=Date.now()-Date.parse(s.generatedAt);
    const date=new Date(s.generatedAt).toLocaleString("pt-BR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});
    return (age>86400000?"Listas antigas · ":"") + s.count.toLocaleString("pt-BR") + " entradas · " + date +
      (s.failed?" · última tentativa falhou":"");
  }
  const linkStyle=`
    .link-report{margin-top:14px;font:13px/1.45 Arial,sans-serif;color:#3c4043}
    .link-report details{border-top:1px solid #e2e5e9;margin-top:5px}
    .link-report summary{cursor:pointer;padding:6px 0;overflow-wrap:anywhere;width:100%}
    .link-report summary bdi{font-weight:600}
    .link-report dl{display:grid;grid-template-columns:minmax(113px,35%) minmax(0,1fr);margin:0 0 9px 14px;gap:3px 9px}
    .link-report dt{color:#5f6368}
    .link-report dd{margin:0;overflow-wrap:anywhere}
    .link-report .meta{font-size:12px;color:#5f6368}
    .link-report .caution,.link-report .danger{font-weight:600}
  `;
  function checks(r) {
    const redirect = r.shortened ? "Encurtador. Destino final desconhecido" :
      r.unresolved ? "Destino do Google não identificado" :
      r.via.length ? "Destino extraído da URL" : "Nenhum reconhecido";
    return [
      ["Lista de phishing", r.phishing===null ? "Lista indisponível" :
        r.phishing ? "Na lista · "+r.phishing : "Não consta na lista",r.phishing && "danger"],
      ["Texto do link", !r.label ? "Sem domínio para comparar" : r.mismatch ?
        "Mostra "+r.label : "Mesmo domínio", r.mismatch && "caution"],
      ["Imitação de domínio",r.resembles ? "Parece "+r.resembles : "Nenhuma detectada",r.resembles && "danger"],
      ["Caracteres",r.invisible ? "Caracteres invisíveis" : r.international ?
        "Domínio internacionalizado" : "Sem alerta", (r.invisible || r.international) && "caution"],
      ["Credenciais",r.credentials ? "Antes do @ na URL" : "Ausentes na URL",r.credentials && "danger"],
      ["Redirecionamento",(r.via.length ? "Via "+r.via.join(" → ")+" · " : "")+redirect]
    ];
  }
  function renderLinks(root,reports=[],previous=new Map()) {
    if (!reports.length) return;
    const groups=new Map();
    const priority={neutral:0, unavailable:1, caution:2, danger:3};
    reports.forEach((r,i)=>{
      if (!groups.has(r.host)) groups.set(r.host,{level:r.level,items:[]});
      const group=groups.get(r.host);
      if (priority[r.level]>priority[group.level]) group.level=r.level;
      group.items.push({number:i+1, report:r});
    });
    const box=el("section",null,"link-report");
    const count=reports.length;
    box.append(el("strong",count+(count===1?" link":" links")+(count===128?" · limite atingido":"")));
    const order=[...groups].sort((a,b)=>priority[b[1].level]-priority[a[1].level]);
    for (const [host,{level,items}] of order) {
      const detail=el("details"), summary=el("summary");
      const name=el("bdi",host || "Endereço inválido");
      name.dir="ltr";
      const text={danger:"Risco",caution:"Atenção",neutral:"Sem alerta",unavailable:"Não verificado"}[level];
      summary.append(name," · ",el("span",text,level));
      if (items.length>1) summary.append(" · "+items.length+" links");
      detail.append(summary);
      detail.open=previous.get(host) ?? (order.length<=2 || (box.querySelector("details")===null && level!=="neutral"));
      if (!host) {
        detail.append(el("p","Não foi possível identificar o domínio.","meta"));
      } else {
        const dl=el("dl");
        const rows=new Map();
        for (const {number,report} of items) {
          for (const [test,value,color] of checks(report)) {
            if (!rows.has(test)) rows.set(test,new Map());
            const outcomes=rows.get(test);
            if (!outcomes.has(value)) outcomes.set(value,{color,numbers:[]});
            outcomes.get(value).numbers.push(number);
          }
        }
        for (const [test,outcomes] of rows) {
          const dd=el("dd");
          for (const [value,{color,numbers}] of outcomes) {
            const prefix=outcomes.size===1?"":(numbers.length===1?"Link ":"Links ")+numbers.join(", ")+" · ";
            dd.append(el("div",prefix+value,color));
          }
          dl.append(el("dt",test),dd);
        }
        detail.append(dl);
      }
      box.append(detail);
    }
    box.append(el("div","Verificação local dos endereços. Nenhuma página foi aberta.","meta"));
    root.append(box);
  }
  function render(root,msg,result,state) {
    const previous=new Map([...root.querySelectorAll(".link-report details")].map(d=>[d.querySelector("bdi").textContent,d.open]));
    root.replaceChildren();
    if (!result) {
      root.append(el("p","Análise indisponível. Recarregue o Gmail e tente novamente."));
      return;
    }
    const {level,findings}=result;
    const heading=el("div",verdict(result,state),"verdict "+level);
    const address=el("bdi",msg.from,"address");
    address.dir="ltr";
    root.append(heading,address);
    for (const f of findings) {
      const row=el("section",null,"finding "+f.level);
      row.append(el("strong",f.title),el("p",f.detail));
      root.append(row);
    }
    if (!findings.length) root.append(el("p","A análise não confirma a identidade de quem escreveu. Confira pedidos de pagamento por outro canal."));
    if (msg.replyTo) root.append(el("p","Resposta para "+msg.replyTo));
    if (state==="loading") root.append(el("p","Consultando o original no Gmail…","meta"));
    else if (state==="error") root.append(el("p","Não foi possível ler o original no Gmail.","meta"));
    else if (Object.values(msg.auth || {}).some(Boolean)) {
      const report=["spf","dkim","dmarc"].map(k=>k.toUpperCase()+" "+(msg.auth[k]||"—"));
      root.append(el("p",report.join(" · "),"meta"));
    } else if (state==="read") {
      root.append(el("p","O original não traz resultados de autenticação do Gmail.","meta"));
    }
    renderLinks(root,result.linkReports,previous);
    root.append(el("p",status(result.status),"meta"));
  }
  globalThis.RemetenteView={el,verdict,status,render,renderLinks,linkStyle};
})();
