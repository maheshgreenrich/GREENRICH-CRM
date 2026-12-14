const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements={},store={};
const ctx=vm.createContext({console,assert,scrollTo(){},document:{querySelector:s=>elements[s]??={style:{},classList:{add(){},remove(){}},focus(){}}},setTimeout(){},clearTimeout(){},productionStore:{getItem:k=>store[k],setItem:(k,v)=>store[k]=v}});
const src=fs.readFileSync('composter-production.txt','utf8').split('<script>')[1].split('</script>')[0].replaceAll('localStorage','productionStore');
ctx.window=ctx;
ctx.productionContext={name:"Operator One",role:"Admin",workspace:"A",companies:[]};
vm.runInContext(src,ctx);
vm.runInContext(
'enterModule("manufacturing");tab="mo";createMO("FG-001",1,"Buffer stock");curMO=1;R();moAct(1,"Approved");\n'+
'const w=S.wo.find(w=>w.mo==1&&blk(w).rm.length);assert(w);\n'+
'const [k,q]=blk(w).rm[0],v=O[k].v||vl().find(v=>v!=="In-house");\n'+
'assert($("#v").innerHTML.includes("Create PO"));newWOPO(w.id,k);assert(MD);\n'+
'const count=S.po.length;assert(!MD.ok([q,v,dIn(7),10]));MD=null;R();const p=S.po.at(-1);\n'+
'assert(S.po.length===count+1&&p.l[0].wo===w.id&&p.l[0].mo===w.mo);assert(tab==="mo"&&curMO===1);\n'+
'assert($("#v").innerHTML.includes("PO-"+p.id)&&$("#v").innerHTML.includes("RFQ draft"));\n'+
'assert(woPORemaining(w,k).remaining===0);assert(!woPurchaseCell(w,k).includes("newWOPO("));newWOPO(w.id,k);assert(!MD&&S.po.length===count+1);\n'+
'poAct(p.id,"To Approve");assert($("#v").innerHTML.includes("awaiting approval"));poAct(p.id,"Approved");assert($("#v").innerHTML.includes("awaiting issue"));poAct(p.id,"Issued");assert($("#v").innerHTML.includes("awaiting receipt"));\n'+
'p.st="Partial";p.l[0].r=q/2;I[k].s+=q/2;R();assert(woPORemaining(w,k).remaining<=0.001);\n'+
'p.st="Received";p.l[0].r=q;I[k].s+=q/2;R();assert(woPurchaseCell(w,k,false).includes("PO received"));\n'+
'assert(JSON.parse(productionStore.getItem("merp4")).S.po.at(-1).l[0].wo===w.id);\n'+
'I[k].s=0;p.st="Cancelled";R();assert(woPORemaining(w,k).remaining>0);\n'+
'S.po.push({id:S.n.po++,st:"RFQ",v,l:[{c:k,q,r:0}]});R();const old=S.po.at(-1);assert(woPurchaseCell(w,k).includes("Existing unlinked PO"));linkWOPO(w.id,k,old.id,0);assert(MD);assert(!MD.ok([]));MD=null;R();assert(old.l[0].wo===w.id);assert(!woPurchaseCell(w,k).includes("newWOPO("));\n'
,ctx);
console.log('Manufacturing purchase tracking, duplicate prevention, legacy linkage and persistence passed');
