"use strict";
const $=id=>document.getElementById(id);
const {el,render,status:describe}=RemetenteView;
const send=async req=>{try{return await chrome.runtime.sendMessage(req);}catch{return null;}};
let contacts=[], revision=0;
async function save(list) {
  if (!await send({type:"contacts",contacts:list})) {
    $("result").textContent="Não foi possível salvar. O limite é de 500 contatos.";
    return;
  }
  contacts=list;
  showContacts();
  $("result").replaceChildren();
}
function showContacts() {
  $("count").textContent=String(contacts.length);
  $("contacts").replaceChildren();
  for(const c of contacts) {
    const row=el("div",null,"line");
    const remove=el("button","Remover","lite");
    remove.onclick=()=>save(contacts.filter(item=>item!==c));
    row.append(el("bdi",c.name+" · "+c.from),remove);
    $("contacts").append(row);
  }
}
$("inspect").onreset=()=>{revision++;$("result").replaceChildren();};
$("inspect").onsubmit=async e=>{
  e.preventDefault();
  const current=++revision;
  const value=$("headers").value.trim();
  const msg=RemetenteGmail.parseHeaders(/^[\w-]+:/m.test(value) || value.includes("\n") ? value : "From: "+value);
  if(!msg.from) {
    $("result").textContent="Cole um único endereço ou os cabeçalhos originais com o campo From.";
    return;
  }
  $("headers").value="";
  const result=await send({type:"analyze",message:msg});
  if (current!==revision) return;
  render($("result"),msg,result);
  if (!msg.name || !result?.domain || result.level==="danger" ||
      contacts.some(c=>c.name===msg.name && c.from===msg.from)) return;
  const button=el("button","Confirmar contato neste navegador");
  button.onclick=()=>save([...contacts,{name:msg.name,from:msg.from}]);
  $("result").append(el("p",msg.name+" · "+msg.from),button);
};
$("refresh").onclick=async()=>{
  $("refresh").disabled=true;
  $("status").textContent="Baixando as listas completas…";
  $("status").textContent=describe(await send({type:"refresh"}));
  $("refresh").disabled=false;
};
send({type:"status"}).then(s=>{
  $("refresh").hidden=!s?.enabled;
  $("status").textContent=describe(s);
  contacts=s?.contacts || [];
  showContacts();
});
