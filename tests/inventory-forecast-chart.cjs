const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements={},store={};
const ctx=vm.createContext({console,assert,scrollTo(){},document:{querySelector:s=>elements[s]??={style:{},classList:{add(){},remove(){}},focus(){}}},setTimeout(){},clearTimeout(){},productionStore:{getItem:k=>store[k],setItem:(k,v)=>store[k]=v}});
const src=fs.readFileSync('composter-production.txt','utf8').split('<script>')[1].split('</script>')[0].replaceAll('localStorage','productionStore');
ctx.window=ctx;
vm.runInContext(src,ctx);
vm.runInContext(`
const baseline=20000;
const sample=[{due:fcDate(baseline+2),q:5},{due:fcDate(baseline+2),q:-15},{q:88,st:'Done'}];
const projected=projection(176,sample,baseline);
assert.equal(projected[0].balance,176);
assert.equal(projected[2].balance,176);
assert.equal(projected[3].incoming,5);assert.equal(projected[3].outgoing,15);
assert.equal(projected.at(-1).balance,166);
assert.equal(projection(0,[{due:fcDate(baseline-2),q:-1}],baseline)[1].balance,-1);
assert.equal(projection(0,[{due:fcDate(baseline+125),q:5}],baseline,30).at(-1).balance,0);
assert.equal(projection(0,[{due:fcDate(baseline+125),q:5}],baseline).at(-1).balance,5);
assert.equal(fm,"area");
for(const n of [0,-1,0.001,176,10300]){
 const html=forecastChart("FG-001",projection(n,[],baseline));
 assert(!/NaN|Infinity/.test(html));
 assert(html.includes('fill-opacity=".50"'));
 assert(html.includes("rotate(-49)"));
}
for(const mode of ["area","line","columns","bar"]){
 fm=mode;const report=fcPage("FG-001");
 assert(report.includes("<svg"));assert(!report.includes("NaN"));
}
`,ctx);
console.log("Daily cumulative forecast, time ranges, negative balances and chart modes passed");
