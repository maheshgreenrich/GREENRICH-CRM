'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('secure.html','utf8');
const css=fs.readFileSync('greenrich-enterprise-reference.css','utf8');
const sales=fs.readFileSync('greenrich-sales-ops.js','utf8');
new vm.Script(sales,{filename:'greenrich-sales-ops.js'});
const start=html.indexOf('<section id="sales"'),end=html.indexOf('<section id="dispatch"',start);
assert(start>=0&&end>start,'Sales Orders markup must exist');
const markup=html.slice(start,end),stack=[];
for(const match of markup.matchAll(/<\/?div\b[^>]*>/g)){
 if(match[0].startsWith('</')){
  assert(stack.length>0,'Unexpected Sales Orders closing div at '+match.index);
  stack.pop();
 }else{
  stack.push(match.index);
 }
}
assert.equal(stack.length,0,'Sales Orders container markup must be balanced');
const workspace=markup.indexOf('class="gr-enterprise-workspace"'),
 status=markup.indexOf('id="gr-sales-status-tabs"'),
 filters=markup.indexOf('class="gr-enterprise-filter-row"'),
 toolbar=markup.indexOf('class="gr-orders-table-head"'),
 density=markup.indexOf('class="gr-enterprise-density"'),
 cols=markup.indexOf('class="gr-order-column-tools"'),
 table=markup.indexOf('id="sales-table"');
assert(workspace>=0&&status>workspace&&filters>status&&toolbar>filters&&cols>toolbar&&density>cols&&table>density,
 'Sales must show KPI → horizontal status tabs → filters → aligned table actions → grid');
assert(markup.includes('data-sales-density="compact"')&&markup.includes('data-sales-density="comfortable"'),'Density buttons retained');
assert(css.includes('Sales Orders alignment repair'),'Scoped Sales alignment styles must load');
assert(/#app\.app #grCrmWorkspace #sales nav#gr-sales-status-tabs\.gr-enterprise-status-tabs\s*\{[^}]*flex-direction:row!important/.test(css),
 'Horizontal order tabs must override legacy vertical CRM nav');
assert(/#app\.app #grCrmWorkspace #sales \.gr-order-filters\s*\{[^}]*display:grid!important/.test(css),
 'Filters must form a responsive grid');
assert(/#app\.app #grCrmWorkspace #sales #orders-status-report\s*\{[^}]*display:grid!important/.test(css),
 'KPI cards must use balanced row/column grid');
assert(html.includes('&sales-order-align=20261210-v1'),'Cache key must load the updated stylesheet');
assert(sales.includes('data-sales-status=')&&sales.includes('dataset.salesDensity'),'Sales UI interactions must remain connected');
console.log('PASS: Sales Orders HTML balanced and KPI/status/filter/density/table alignment correct.');
