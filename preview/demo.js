const styles=new CSSStyleSheet();
styles.replaceSync(RemetenteView.linkStyle);
document.adoptedStyleSheets=[...document.adoptedStyleSheets,styles];
const samples=[
 {name:"Netflix",from:"fatura@netflix.com.exemplo.test",subject:"Atualize sua forma de pagamento",
  body:"O pagamento da assinatura não foi concluído. Acesse o endereço abaixo para atualizar seus dados.",
  links:[{text:"netflix.com",href:"https://pagamento.example/conta"}]},
 {name:"Lia Torres",from:"lia@novo.example",subject:"Alteração dos dados bancários",
  body:"Oi! Para o pagamento deste mês, use a conta que vou enviar por aqui. Você consegue confirmar ainda hoje?",
  links:[]},
 {name:"Lia Torres",from:"lia@estudio.example",subject:"Reunião de sexta",
  body:"Oi! Deixei a nova versão da pauta na pasta do projeto. A gente se fala às dez.",links:[]}
];
const buttons=[...document.querySelectorAll("button")];
function show(i) {
 const msg=samples[i];
 buttons.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
 for(const key of ["from","subject","name","body"]) document.getElementById(key).textContent=msg[key];
 document.getElementById("from").textContent="<"+msg.from+">";
 document.getElementById("fakeLink").textContent=msg.links[0]?.text || "";
 const r=RemetenteEngine.analyze(msg,{},[samples[2]]);
 const root=document.getElementById("result");
 const label=document.getElementById("verdict");
 label.className="verdict "+r.level;
 label.textContent=["Sem alerta","1 alerta"][r.findings.length] || r.findings.length+" alertas";
 const lines=r.findings.map(f=>f.detail);
 if (i===1) lines[0]="O endereço confirmado de Lia Torres é lia@estudio.example. Este e-mail veio de lia@novo.example.";
 if (!lines.length) lines.push("O endereço coincide com o contato que você confirmou. Isso não garante quem enviou a mensagem.");
 root.replaceChildren(...lines.map(text=>{const p=document.createElement("p"); p.textContent=text; return p;}));
 RemetenteView.renderLinks(root,r.linkReports);
 document.getElementById("analysis").open=true;
}
buttons.forEach((b,i)=>b.onclick=()=>show(i));
show(0);
