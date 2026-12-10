'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const reportScript=fs.readFileSync('greenrich-inventory-reports.js','utf8');
const inventoryScript=fs.readFileSync('greenrich-inventory.js','utf8');
const html=fs.readFileSync('secure.html','utf8');
const css=fs.readFileSync('greenrich-inventory-forecast-v4.css','utf8');
new vm.Script(reportScript,{filename:'greenrich-inventory-reports.js'});
new vm.Script(inventoryScript,{filename:'greenrich-inventory.js'});
const context={window:{}};
vm.runInNewContext(reportScript,context);
vm.runInNewContext(inventoryScript,context);
const reports=context.window.GreenRichInventoryReports;
const inventory=context.window.GreenRichInventory;
assert(typeof reports.forecast==='function'&&typeof reports.forecastSeries==='function');
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const item={company_id:'grow-india',id:'fg-item',code:'GRCOM2000L',name:'Composter MGB100 2000L',
 unit:'nos',stage:'FG',aggregate:176,material:{sku_aliases:['FG-001'],cost:4500,track_inventory:true}};
const source={
 pos:[
  {id:'po1',number:'PO-8855',company_id:'grow-india',status:'Approved',created_at:day(0),
   payload:{delivery_date:day(5),vendor:{name:'Test Vendor'},
    lines:[{code:'FG-001',quantity:5,received:0}]}},
  {id:'draft',number:'PO-DRAFT',company_id:'grow-india',status:'Draft',
   payload:{lines:[{code:'FG-001',quantity:999}]}}
 ],
 sales:[
  {company_id:'grow-india',record_id:'so1',payload:{sku:'GRCOM2000L',qty:15,
   status:'Confirmed',order_id:'SO-8855',date:day(10)}}
 ],
 dispatch:[],mos:[],receipts:[],jobWork:[],
 movements:[{id:'c1',company_id:'grow-india',item_id:'fg-item',item_kind:'FG',item_code:'GRCOM2000L',
  action:'verified_count',quantity:2,posted_at:day(-1)}],
 productionEvents:[]
};
const stats=reports.totals(item,source,{});
assert.equal(stats.onHand,176);
assert.equal(stats.incoming,5);
assert.equal(stats.outgoing,15);
assert.equal(stats.forecast,166,'176 + 5 - 15 = 166');
assert.equal(stats.physicalIn,0,'Physical count cannot become incoming stock');
const rows=reports.forecastSeries(item,source);
assert.equal(rows.forecast,166);
assert(rows.bins.some(x=>x.incoming===5&&x.stock===181));
assert(rows.bins.some(x=>x.outgoing===15&&x.stock===166));
assert(!rows.bins.some(x=>x.incoming===999),'Draft PO cannot inflate forecast');
assert.equal(reports.forecastSeries(item,source,null,{group:'week'}).forecast,166);
assert.equal(reports.forecastSeries(item,source,null,{group:'month'}).forecast,166);
const output=reports.forecast(item,source,stats,{mode:'area',measure:'forecast',group:'day'});
assert(output.includes('Forecasted Report')&&output.includes('gr-ir-forecast-v4'));
assert(output.includes('On Hand')&&output.includes('Incoming')&&output.includes('Outgoing')&&output.includes('Forecasted'));
assert(output.includes('>176</strong>')&&output.includes('>5</strong>')&&output.includes('>15</strong>')&&output.includes('>166 nos</strong>'));
assert(output.includes('Value On Hand')&&output.includes('Incoming and outgoing order details'));
assert(output.includes('data-inv-report-mode="area"')&&output.includes('data-inv-report-mode="line"')&&
 output.includes('data-inv-report-mode="bar"')&&output.includes('data-inv-report-mode="pie"'));
assert(output.includes('data-inv-chart-measure')&&output.includes('data-inv-chart-group')&&
 output.includes('data-inv-chart-stacked')&&output.includes('data-inv-chart-cumulative')&&
 output.includes('data-inv-chart-sort')&&output.includes('data-inv-chart-export'));
assert(output.includes('PO-8855')&&output.includes('SO-8855')&&!output.includes('PO-DRAFT'));
assert(output.includes('data-inv-doc-kind="po"')&&output.includes('data-inv-doc-kind="so"'));
assert(output.includes('gr-ir-odoo-svg'),'Default is the full-size actual graph, not tiles');
assert(!output.includes('gr-ir-flow-grid')&&!output.includes('Stock at a glance'),
 'Four-card design has been removed from the forecast report');
const area=reports.graph(item,source,null,176,'area',false,'nos',{measure:'forecast',group:'day'});
const line=reports.graph(item,source,null,176,'line',false,'nos',{measure:'forecast'});
const bar=reports.graph(item,source,null,176,'bar',false,'nos',{measure:'incoming'});
const pie=reports.graph(item,source,null,176,'pie',false,'nos',{measure:'forecast'});
const stacked=reports.graph(item,source,null,176,'bar',false,'nos',{stacked:true});
const cumulative=reports.graph(item,source,null,176,'line',true,'nos',{measure:'incoming'});
assert(area.includes('linearGradient')&&area.includes('Forecasted Stock'));
assert(line.includes('<path')&&!line.includes('linearGradient'));
assert(bar.includes('<rect')&&bar.includes('Incoming'));
assert(pie.includes('donut chart')&&pie.includes('Stock Composition'));
assert(stacked.includes('Incoming vs Outgoing')&&stacked.includes('stroke')&&stacked.includes('<rect'));
assert(cumulative.includes('Cumulative')&&cumulative.includes('<path'));
assert(!area.includes('>1.625</text>'),'Axis never shows arbitrary fractional ticks for pieces');
const noOrder={sales:[],dispatch:[],pos:[],mos:[],receipts:[],movements:source.movements,productionEvents:[]};
const one={...item,aggregate:1};
const oneMetrics=reports.totals(one,noOrder,{});
assert.equal(oneMetrics.forecast,1);
assert.equal(oneMetrics.incoming,0);
assert.equal(oneMetrics.physicalIn,0);
const flat=reports.forecast(one,noOrder,oneMetrics,{mode:'area'});
assert(flat.includes('No open incoming or outgoing orders'));
assert(!flat.includes('>0.2</text>'),'No fractional scale on 1-piece stock axis');
assert(flat.includes('Past stock movements and physical counts (1)'));
const doc=reports.document(item,source,{kind:'po',id:'po1'});
assert(doc.includes('Test Vendor')&&doc.includes('PO-8855'));
const smart=inventory.renderProductStatus({...item,saleable:true,purchasable:true},stats);
assert(smart.includes('data-inv-status="stock"')&&smart.includes('data-inv-status="bom"'));
assert(inventoryScript.includes("graphMode:'area'"));
assert(inventoryScript.includes('S.graphMeasure=e.target.value')&&inventoryScript.includes('S.graphGroup=e.target.value'));
assert(inventoryScript.includes("S.graphStacked=e.target.checked")&&inventoryScript.includes("S.graphSort==='asc'"));
assert(inventoryScript.includes("text/csv;charset=utf-8"),'Export CSV must create a real file');
assert(inventoryScript.includes('data-inv-bom-overview')&&inventoryScript.includes('data-inv-bom-qty'));
assert(css.includes('gr-ir-odoo-toolbar')&&css.includes('gr-ir-odoo-svg'));
assert(html.includes('greenrich-inventory-forecast-v4.css?')&&
 html.indexOf('greenrich-inventory-reports.js?')<html.indexOf('greenrich-inventory.js?'));
console.log('PASS: Odoo-style Area/Line/Bar/Pie graph, Stacked/Cumulative, real PO/SO forecast, dated balances, intact BOM and CSV export.');
