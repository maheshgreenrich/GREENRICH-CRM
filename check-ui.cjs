const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
let frame;
const w={addEventListener(){},removeEventListener(){}};
const doc={readyState:'loading',addEventListener(){},getElementById(){return {sheet:{cssRules:[{cssText:'/*desk*/'}]}}},createElement(){return {isConnected:true,style:{},setAttribute(){},append(){}}}};
const ctx={window:w,document:doc,MutationObserver:class{observe(){}},fetch:async()=>({ok:true,text:async()=>fs.readFileSync('composter-production.txt','utf8')})};
vm.runInNewContext(fs.readFileSync('one-workspace.js','utf8'),ctx);
vm.runInNewContext(fs.readFileSync('composter.js','utf8'),ctx);
(async()=>{
 const db={from:()=>({select(){return this},eq(){return this},maybeSingle:()=>({data:null})}),rpc:async()=>({data:[]})};
 await w.mountComposter({replaceChildren(b,f){frame=f}},{db,companies:['a'],scope:'a',entry:'stock',companyName:()=>''},()=>{});
 assert(frame.srcdoc.includes('/*desk*/'));
 const parts=[...frame.srcdoc.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
 assert.equal(parts.length,2);
 new vm.Script(parts[1][1]);assert(parts[1][1].includes('window.renderDesk=(function OneDesk'));
 console.log('Shared styles, inventory and embedded runtime OK')
})();
