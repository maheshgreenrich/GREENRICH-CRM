const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements={},store={};
const ctx=vm.createContext({console,assert,document:{querySelector:s=>elements[s]??={style:{},classList:{add(){},remove(){}},focus(){}}},setTimeout(){},clearTimeout(){},productionStore:{getItem:k=>store[k],setItem:(k,v)=>store[k]=v}});
const src=fs.readFileSync('composter-production.txt','utf8').split('<script>')[1].split('</script>')[0].replaceAll('localStorage','productionStore');
ctx.window=ctx;
vm.runInContext(src,ctx);
vm.runInContext(`
for (const [a,[name,tabs]] of Object.entries(APPS)) for(const [t] of tabs){app=a;tab=t;R();assert($('#v').innerHTML.length)}
app='mfg';tab='mo';newMO("FG-001",1);MD.ok([1,"Buffer stock"]);MD=null;R();
assert(S.mo[0].st==='Draft');moAct(1,'Approved');assert(S.mo[0].st==='Approved');assert(S.wo.length>0);dWO(1);
genPO();console.log('Generated',S.wo.length,S.pr.length);
const req=S.pr[0];prAct(1,"Approved");prAdd(1);MD.ok(['Vendor',50,7,4]);prSel(1,0);MD.ok(['Price']);MD=null;prPO(1);assert.equal(S.po[0].st,'RFQ');
for(const state of ['To Approve','Approved','Issued'])poAct(1,state);
grnNew(1);MD.ok(['DC',req.q,0]);if(S.grn[0].st==='QC pending'){grnQC(1);MD.ok([req.q,0])}
MD=null;R();assert.equal(S.po[0].st,'Received');assert.equal(S.grn[0].st,'Accepted');console.log('PASS');
`,ctx)
