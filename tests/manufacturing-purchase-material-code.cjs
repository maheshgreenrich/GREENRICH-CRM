const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements={},store={};
const ctx=vm.createContext({console,assert,scrollTo(){},document:{querySelector:s=>elements[s]??={style:{},classList:{add(){},remove(){}},focus(){}}},setTimeout(){},clearTimeout(){},productionStore:{getItem:k=>store[k],setItem:(k,v)=>store[k]=v}});
const src=fs.readFileSync('composter-production.txt','utf8').split('<script>')[1].split('</script>')[0].replaceAll('localStorage','productionStore');
ctx.window=ctx;ctx.productionContext={name:"Operator One",role:"Admin",workspace:"A",companies:[]};
vm.runInContext(src,ctx);
vm.runInContext(
'createMO("FG-001",1,"Buffer stock");tab="mo";curMO=1;R();moAct(1,"Approved");\n'+
'const wa=S.wo.find(w=>w.mo==1&&blk(w).rm.some(([k])=>k==="RM-001")),wb=S.wo.find(w=>w.mo==1&&blk(w).rm.some(([k])=>k==="RM-003"));\n'+
'assert(wa&&wb);assert(I["RM-001"].n===I["RM-003"].n);\n'+
'assert(woPurchaseCell(wa,"RM-001").includes("Create PO · RM-001 ·"));assert(woPurchaseCell(wb,"RM-003").includes("Create PO · RM-003 ·"));assert(blk(wb).out.some(x=>x.includes("RM-003")));\n'+
'newWOPO(wb.id,"RM-003");assert(MD.title.includes("RM-003"));const q=woPORemaining(wb,"RM-003").remaining;assert(!MD.ok([q,O["RM-003"].v,dIn(7),10]));MD=null;R();\n'+
'const p=S.po.at(-1);assert(p.l[0].c==="RM-003"&&p.l[0].wo===wb.id);assert(woPurchaseCell(wb,"RM-003").includes("<b>RM-003</b>"));assert(!woPurchaseCell(wb,"RM-003").includes("newWOPO("));assert(woPurchaseCell(wa,"RM-001").includes("Create PO · RM-001 ·"));\n'+
'poAct(p.id,"Approved");assert(woPurchaseCell(wb,"RM-003").includes("PO approved"));tab="po";R();assert($("#v").innerHTML.includes("RM-003 · "+I["RM-003"].n));assert(!$("#v").innerHTML.includes("Raw material requirement"));assert(dPO(p.id).includes("RM-003 ·"));\n',ctx);
console.log('Distinct material codes remain visible across purchase actions and records');
