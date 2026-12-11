const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements={},store={};
const ctx=vm.createContext({console,assert,scrollTo(){},document:{querySelector:s=>elements[s]??={style:{},classList:{add(){},remove(){}},focus(){}}},setTimeout(){},clearTimeout(){},productionStore:{getItem:k=>store[k],setItem:(k,v)=>store[k]=v}});
const src=fs.readFileSync('composter-production.txt','utf8').split('<script>')[1].split('</script>')[0].replaceAll('localStorage','productionStore');
ctx.window=ctx;
vm.runInContext(src,ctx);
vm.runInContext(`
for (const [a,[name,tabs]] of Object.entries(APPS)) for(const [t] of tabs){app=a;tab=t;R();assert($('#v').innerHTML.length)}
for(const [route,expected] of Object.entries({
 stock:['inv','bom','mvl'],manufacturing:['dash','mo','wo2','qa'],
 orders:['sales'],purchase:['buy','ven'],dispatch:['dp']
})){
 enterModule(route);
 assert.equal(app,route);
 assert.deepEqual(APPS[route][1].map(x=>x[0]),expected);
 assert(!$('#top').innerHTML.includes('app='));
}
enterModule('manufacturing');
assert(!$('#v').innerHTML.includes('POs to approve'));
assert($('#v').innerHTML.includes('MOs to approve'));
tab='mo';newMO("FG-001",1);MD.ok([1,"Buffer stock"]);MD=null;R();
assert(S.mo[0].st==='Draft');moAct(1,'Approved');assert(S.mo[0].st==='Approved');assert(S.wo.length>0);dWO(1);
genPO();console.log('Generated',S.wo.length,S.pr.length);
const req=S.pr[0];prAct(1,"Approved");prAdd(1);MD.ok(['Vendor',50,7,4]);prSel(1,0);MD.ok(['Price']);MD=null;prPO(1);assert.equal(S.po[0].st,'RFQ');
for(const state of ['To Approve','Approved','Issued'])poAct(1,state);
grnNew(1);MD.ok(['DC',req.q,0]);if(S.grn[0].st==='QC pending'){grnQC(1);MD.ok([req.q,0])}
MD=null;R();assert.equal(S.po[0].st,'Received');assert.equal(S.grn[0].st,'Accepted');openD('pr',1);assert.equal(app,'purchase');assert.equal(SUB.buy,'pr');
openD('po',1);assert.equal(app,'purchase');assert.equal(SUB.buy,'po');
openD('grn',1);assert.equal(app,'purchase');assert.equal(SUB.buy,'grn');
openD('wo',1);assert.equal(app,'manufacturing');assert.equal(SUB.wo2,'wo');
go("FG-001");assert.equal(app,'stock');
console.log('PASS');
`,ctx)
