"use strict";
if (typeof importScripts === "function") importScripts("feeds.js", "engine.js");
const local = chrome.storage.local;
local.setAccessLevel?.({accessLevel:"TRUSTED_CONTEXTS"});
let loaded, update;
function getData() {
  return loaded ??= local.get(RemetenteFeeds.enabled ? ["feeds","contacts","failed"] : ["contacts"]).then(x=>({contacts:[], ...x}));
}
function summary({feeds,failed}) {
  return {enabled:RemetenteFeeds.enabled, failed:!!failed, generatedAt:feeds?.generatedAt || null,
    count: (feeds?.phishing.length || 0) + (feeds?.disposable.length || 0)};
}
function refresh() {
  if (!update) update = (async () => {
    const state = await getData();
    try {
      const feeds = await RemetenteFeeds.download();
      if (Date.parse(state.feeds?.generatedAt) > Date.parse(feeds.generatedAt)) throw Error("data");
      await local.set({feeds,failed:false});
      Object.assign(state,{feeds,failed:false});
    } catch {
      state.failed = true;
      await local.set({failed:true});
    }
    return summary(state);
  })().finally(()=>{ update=null; });
  return update;
}
async function schedule() {
  await chrome.alarms.create("listas",{periodInMinutes:240});
  const state=await getData();
  if (state.failed || !state.feeds || Date.now()-Date.parse(state.feeds.generatedAt)>=14400000) await refresh();
}
if (RemetenteFeeds.enabled) {
  chrome.runtime.onInstalled.addListener(schedule);
  chrome.runtime.onStartup.addListener(schedule);
  chrome.alarms.onAlarm.addListener(a=>{ if(a.name==="listas") return refresh(); });
}

async function handle(req, sender) {
  const popup = sender.url === chrome.runtime.getURL("popup.html");
  if (sender.id !== chrome.runtime.id || (!popup && !sender.url?.startsWith("https://mail.google.com/mail/"))) return null;
  const state=await getData();
  if (req.type==="analyze") {
    const result = RemetenteEngine.analyze(req.message,state.feeds,state.contacts);
    return {...result, status:summary(state)};
  }
  if (!popup) return null;
  if (req.type==="refresh" && RemetenteFeeds.enabled) return refresh();
  if (req.type==="status") return {...summary(state),contacts:state.contacts};
  if (req.type==="contacts") {
    if (!Array.isArray(req.contacts) || req.contacts.length > 500 || !req.contacts.every(c=>
      typeof c.name==="string" && c.name.length<=256 && c.name.trim() &&
      typeof c.from==="string" && c.from.length<=254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.from))) return null;
    const contacts=req.contacts.map(({name,from})=>({name,from}));
    await local.set({contacts});
    state.contacts=contacts;
    return true;
  }
}
chrome.runtime.onMessage.addListener((req,sender,reply)=>{
  handle(req,sender).then(reply,()=>reply(null));
  return true;
});
