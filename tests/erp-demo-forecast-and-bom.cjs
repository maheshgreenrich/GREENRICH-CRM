'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const reportScript=fs.readFileSync('greenrich-inventory-reports.js','utf8');
const inventoryScript=fs.readFileSync('greenrich-inventory.js','utf8');
const html=fs.readFileSync('secure.html','utf8');
new vm.Script(reportScript,{filename:'greenrich-inventory-reports.js'});
new vm.Script(inventoryScript,{filename:'greenrich-inventory.js'});
const context={window:{}};
vm.runInNewContext(reportScript,context);
vm.runInNewContext(inventoryScript,context);
const reports=context.window.GreenRichInventoryReports;
const inventory=context.window.GreenRichInventory;
assert(reports&&typeof reports.forecast==='function');
const item={company_id:'grow-india',id:'item-1',code:'GRCOM2000L',name:'Composter MGB100 2000 L',unit:'nos',stage:'FG',aggregate:10,
 material:{sku_aliases:['FG-001'],cost:100,lead_time:10,track_inventory:true}};
const source={
 bom:[{company_id:'grow-india',payload:{parent_code:'FG-001',revision:'R1',child_code:'SFG-001'}}],
 pos:[
  {id:'p1',company_id:'grow-india',number:'PO-1',status:'Partly Received',created_at:'2026-12-10',payload:{lines:[{code:'FG-001',quantity:7,received:2}],delivery_date:'2026-12-15',vendor:{name:'Test Vendor'}}},
  {id:'p2',company_id:'grow-india',number:'PO-Draft',status:'Draft',payload:{lines:[{code:'FG-001',quantity:300,received:0}]}}
 ],
 receipts:[{id:'g1',company_id:'grow-india',kind:'receipt',number:'GRN-1',status:'Posted',payload:{lines:[{material_id:'FG-001',quantity:2}],po_id:'p1'}}],
 mos:[{id:'m1',company_id:'grow-india',mo_number:1,status:'Confirmed',created_at:'2026-12-11',payload:{product_code:'FG-001',quantity:4}}],
 sales:[{company_id:'grow-india',record_id:'s1',payload:{sku:'GRCOM2000L',qty:3,status:'Pending',date:'2026-12-10'}},
   {company_id:'grow-india',record_id:'s2',payload:{sku:'GRCOM2000L',qty:99,status:'Cancelled'}}],
 dispatch:[],
 movements:[{id:'c1',company_id:'grow-india',item_id:'item-1',item_kind:'FG',item_code:'GRCOM2000L',action:'verified_count',quantity:10,posted_at:'2026-12-10'},
   {id:'t1',company_id:'grow-india',item_id:'item-1',item_kind:'FG',item_code:'GRCOM2000L',action:'transfer',quantity:2,posted_at:'2026-12-11'}],
 productionEvents:[{id:'e1',company_id:'grow-india',material_id:'FG-001',movement:'PO_RECEIPT',quantity:2,reference:'GRN-1',created_at:'2026-12-09'}],
 jobWork:[]
};
const stats=reports.totals(item,source,{min:5,max:40,sold:0});
assert.equal(stats.onHand,10,'PO/SO/MO cannot mutate physical stock');
assert.equal(stats.incoming,9,'Pending PO 5 + confirmed MO 4');
assert.equal(stats.outgoing,3,'Open SO only');
assert.equal(stats.forecast,16,'10 + 9 - 3 = 16');
assert.equal(stats.physicalIn,2,'Past receipt counted in ledger but not future forecast');
assert.equal(stats.transferCount,1,'A transfer is not a new receipt');
assert.equal(stats.moveCount,3,'Production event + verified count + transfer');
const events=reports.build(item,source).events;
assert.equal(events.some(x=>x.ref==='PO-Draft'),false);
assert.equal(events.some(x=>x.ref==='PO-1'),true);
const output=reports.forecast(item,source,stats,{mode:'bar',cumulative:false});
assert(output.includes('Forecasted Report')&&output.includes('Forecasted Inventory'));
assert(output.includes('data-inv-report-mode="line"')&&output.includes('data-inv-chart-cumulative'));
assert(output.includes('data-inv-doc-kind="po"'));
assert(output.includes('PO-1')&&!output.includes('PO-Draft'));
const line=reports.forecast(item,source,stats,{mode:'line',cumulative:true});
assert(line.includes('<path'), 'Line chart must draw an SVG path');
assert(output.includes('<rect'), 'Bar chart must draw SVG rectangles');
const detail=reports.document(item,source,{kind:'po',id:'p1'});
assert(detail.includes('Test Vendor')&&detail.includes('PO-1'));
const smart=inventory.renderProductStatus({...item,saleable:true,purchasable:true},stats);
assert(smart.includes('<button')&&smart.includes('data-inv-status="stock"')&&smart.includes('data-inv-status="bom"'));
assert(inventoryScript.includes("data-inv-bom-overview")&&inventoryScript.includes("data-inv-bom-tab"));
assert(inventoryScript.includes("data-inv-bom-qty")&&inventoryScript.includes("status:'Draft',needs_review:true"));
assert(inventoryScript.includes('gr_production_events'));
assert(inventoryScript.includes('gr_manufacturing_orders'));
assert(html.indexOf('greenrich-inventory-reports.js?')<html.indexOf('greenrich-inventory.js?'));
// Screenshot regression: no pending PO/SO, only a physical count and 1 On Hand.
// The chart must render both types, without falsely treating the count as receipt.
const empty={sales:[],dispatch:[],pos:[],mos:[],receipts:[],jobWork:[],productionEvents:[],movements:[
 {id:'physical-count',company_id:'grow-india',item_kind:'FG',item_id:'item-1',item_code:'GRCOM2000L',
  action:'verified_count',quantity:2,posted_at:'2026-11-16T10:30:00Z'}
]};
const screenshotItem={...item,aggregate:1};
const screenshotStats=reports.totals(screenshotItem,empty,{});
assert.equal(screenshotStats.onHand,1);
assert.equal(screenshotStats.forecast,1);
assert.equal(screenshotStats.physicalIn,0,'Verified count is not incoming quantity');
const screenshotBars=reports.forecast(screenshotItem,empty,screenshotStats,{mode:'bar',cumulative:false});
const screenshotLines=reports.forecast(screenshotItem,empty,screenshotStats,{mode:'line',cumulative:true});
assert(screenshotBars.includes('<svg')&&!screenshotBars.includes('Try to add some incoming'));
assert(screenshotBars.includes('Physical stock count: 2 nos'));
assert(screenshotBars.includes('Stock count 2 nos'),'The history table must label counts without plus sign');
assert(screenshotBars.includes('aria-label="Bar Chart"')&&screenshotBars.includes('aria-label="Line Chart"'));
assert(screenshotLines.includes('Indicative running balance'));
assert(screenshotBars.includes('Received / In (Posted)')&&screenshotBars.includes('Sold (Completed Orders)'));
assert(!screenshotBars.includes('Expected Incoming</small><strong>2 nos'), 'Physical count cannot become expected incoming');
// Actual posted inbound, outbound and completed sold are graphed separately,
// while future confirmed orders remain planned and do not change physical stock.
const posted={
 ...empty,
 productionEvents:[
  {id:'receipt',company_id:'grow-india',material_id:'FG-001',quantity:6,movement:'PO_RECEIPT',reference:'GRN-2',created_at:'2026-11-24'},
  {id:'issue',company_id:'grow-india',material_id:'FG-001',quantity:-2,movement:'JOB_ISSUE',reference:'JOB-2',created_at:'2026-11-25'}],
 sales:[{company_id:'grow-india',record_id:'sale-done',payload:{sku:'GRCOM2000L',qty:3,status:'Completed',date:'2026-11-27'}}],
 pos:[{company_id:'grow-india',id:'po-new',number:'PO-NEW',status:'Approved',created_at:'2026-12-01',payload:{delivery_date:'2026-12-15',lines:[{code:'GRCOM2000L',quantity:5,received:0}]}}]
};
const overview=reports.chartData(screenshotItem,posted);
assert(overview.some(x=>x.actualIn===6),'Posted GRN should be drawn above zero');
assert(overview.some(x=>x.actualOut===2),'Issued material should be drawn below zero');
assert(overview.some(x=>x.sold===3),'Completed sale should be drawn below zero');
assert(overview.some(x=>x.plannedIn===5),'Pending purchase should be drawn as expected incoming');
const postedStats=reports.totals(screenshotItem,posted,{});
assert.equal(postedStats.onHand,1,'Chart data must not mutate on hand');
assert.equal(postedStats.incoming,5,'Only pending incoming belongs in forward forecast');
assert.equal(postedStats.forecast,6);
const actualBars=reports.forecast(screenshotItem,posted,postedStats,{mode:'bar',cumulative:false});
const actualLines=reports.forecast(screenshotItem,posted,postedStats,{mode:'line',cumulative:true});
assert(actualBars.includes('Actual In')&&actualBars.includes('Actual Out')&&actualBars.includes('Sold'));
assert(actualBars.includes('Expected In')&&actualBars.includes('Expected Out'));
assert(actualLines.includes('stroke-dasharray="7 4"'), 'Expected series must be dashed in line mode');
console.log('PASS: empty-state screenshot scenario produces both graphs, real posted In/Out/Sold and planned quantities have separate series.');

console.log('PASS: BOM-linked product forecast, real PO/MO/SO events, no double count, bar/line chart, document click, physical movement safety.');
