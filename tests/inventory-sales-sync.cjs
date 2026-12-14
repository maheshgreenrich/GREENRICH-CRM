const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements={},store={};
const ctx=vm.createContext({console,assert,scrollTo(){},document:{querySelector:s=>elements[s]??={style:{},classList:{add(){},remove(){}},focus(){}}},setTimeout(){},clearTimeout(){},productionStore:{getItem:k=>store[k],setItem:(k,v)=>store[k]=v}});
const src=fs.readFileSync('composter-production.txt','utf8').split('<script>')[1].split('</script>')[0].replaceAll('localStorage','productionStore');
ctx.window=ctx;
const order={id:'a1',sku:'FG-001',company:'enviro-solutions',d:'2026-12-14',q:1,number:'GRE-ES-000001',by:'Administrator',created:'2026-12-14T05:41:01Z',state:'Pending'};
ctx.productionContext={workspace:order.company,companies:[{id:order.company,name:'Enviro'}],demand:[order,{...order,company:'grow-india',q:99}]};
vm.runInContext(src,ctx);
vm.runInContext(`
const code='FG-001',item=I[code],so=crmContext.demand[0];
item.s=0;item.fc=0;item.sl=false;go(code);
assert.equal(flow(code).so,1);assert.equal(net(code),-1);
for(const section of ['gen','sales','inv','purch']){
 item.sl=true;item.pu=true;pt=section;R();
 assert(!/GRE-ES-000001|Stock and sales|Sales orders ·|Refresh orders|Forecasted Report|Log note|<svg/.test(itemPage()));
 assert(itemPage().includes('Product activity'));
}
pt='fc';R();assert(itemPage().includes('GRE-ES-000001'));assert(itemPage().includes('<svg'));
assert(!itemPage().includes('Product activity'));
item.sl=false;
const report=fcPage(code);
for(const expected of ['Administrator','11:11','GRE-ES-000001','-1 nos','SO quantity','<svg'])assert(report.includes(expected),expected);
assert.equal(item.s,0);
S.so.push({crmId:so.id,c:code,q:1,id:1,st:'Open'});
assert.equal(flow(code).so,1);assert.equal(fcEv(code).length,1);
item.s=20;S.po.push({l:[{c:code,q:12,r:2}],st:'Approved',d:so.d,due:so.d});
so.q=10;assert.equal(net(code),20);assert.equal(item.s,20);
assert(fcPage(code).includes('20 nos'));
so.done=true;assert.equal(net(code),30);assert.equal(flow(code).so,0);
crmContext.demand=[];assert.equal(productOrders(code).length,0);
S.so.push({id:2,c:code,q:4,st:'Open'});assert.equal(net(code),26);
assert.equal(JSON.parse(productionStore.getItem('merp4')).S.so.length,0);
`,ctx);
console.log('Sales demand, company scope, linked planning, partial receipts and closed orders passed');
