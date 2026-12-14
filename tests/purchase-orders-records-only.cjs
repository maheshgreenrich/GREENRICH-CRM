const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements={},store={};
const ctx=vm.createContext({console,assert,scrollTo(){},document:{querySelector:s=>elements[s]??={style:{},classList:{add(){},remove(){}},focus(){}}},setTimeout(){},clearTimeout(){},productionStore:{getItem:k=>store[k],setItem:(k,v)=>store[k]=v}});
const src=fs.readFileSync('composter-production.txt','utf8').split('<script>')[1].split('</script>')[0].replaceAll('localStorage','productionStore');
ctx.window=ctx;
ctx.productionContext={name:"Operator One",role:"Admin",workspace:"A",companies:[]};
vm.runInContext(src,ctx);
vm.runInContext(
'createMO("FG-001",1,"Buffer stock");moAct(1,"Approved");\n'+
'const w=S.wo.find(w=>w.mo==1&&blk(w).rm.length);assert(w);\n'+
'const [k,q]=blk(w).rm[0],vendor=O[k].v||vl().find(v=>v!=="In-house");\n'+
'assert(mrp().some(r=>r.short>0));S.po.length=0;tab="po";R();const view=()=>$("#v").innerHTML;\n'+
'assert(!/Raw material requirement|Material shortages|Raise requisitions for shortages|POs to approve|PRs to approve/.test(view()));assert(view().includes("+ New PO"));\n'+
'const records=["RFQ","To Approve","Approved","Issued","Partial","Received"].map(st=>({id:S.n.po++,v:vendor,d:today(),due:dIn(7),st,l:[{c:k,q,r:st==="Received"?q:0,pr:5,ref:"WO-"+w.id}]}));S.po.push(...records);R();\n'+
'assert(records.every(p=>view().includes("PO-"+p.id)));assert(["Send for approval","Approve","Issue to vendor","Create GRN"].every(a=>view().includes(a)));\n'+
'assert(!/Raw material requirement|Material shortages|Raise requisitions for shortages/.test(view()));assert(!view().includes("RM-018 ·"));assert(S.po.length===records.length);\n'+
'SUB.buy="pr";R();assert(view().includes("Requisitions"));SUB.buy="grn";R();assert(view().includes("Receipts (GRN)"));\n'+
'tab="mo";curMO=1;R();assert(view().includes("Components")&&view().includes("Work Orders"));\n',ctx);
console.log('Purchase orders show recorded POs only; purchasing actions and manufacturing planning retained');
