'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const reportScript=fs.readFileSync('greenrich-inventory-reports.js','utf8');
const inventoryScript=fs.readFileSync('greenrich-inventory.js','utf8');
const html=fs.readFileSync('secure.html','utf8');
const css=fs.readFileSync('greenrich-inventory-forecast-v3.css','utf8');
new vm.Script(reportScript,{filename:'greenrich-inventory-reports.js'});
new vm.Script(inventoryScript,{filename:'greenrich-inventory.js'});
const sandbox={window:{}};
vm.runInNewContext(reportScript,sandbox);
vm.runInNewContext(inventoryScript,sandbox);
const reports=sandbox.window.GreenRichInventoryReports;
const inventory=sandbox.window.GreenRichInventory;
assert(reports&&typeof reports.forecast==='function'&&typeof reports.plannedSchedule==='function');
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
 sales:[{company_id:'grow-india',record_id:'s1',payload:{sku:'GRCOM2000L',qty:3,status:'Pending',date:'2026-12-12',order_id:'SO-1'}},
   {company_id:'grow-india',record_id:'s2',payload:{sku:'GRCOM2000L',qty:99,status:'Cancelled'}}],
 dispatch:[],
 movements:[{id:'c1',company_id:'grow-india',item_id:'item-1',item_kind:'FG',item_code:'GRCOM2000L',action:'verified_count',quantity:10,posted_at:'2026-12-10'},
   {id:'t1',company_id:'grow-india',item_id:'item-1',item_kind:'FG',item_code:'GRCOM2000L',action:'transfer',quantity:2,posted_at:'2026-12-11'}],
 productionEvents:[{id:'e1',company_id:'grow-india',material_id:'FG-001',movement:'PO_RECEIPT',quantity:2,reference:'GRN-1',created_at:'2026-12-09'}],
 jobWork:[]
};
const stats=reports.totals(item,source,{min:5,max:40,sold:0});
assert.equal(stats.onHand,10,'Orders cannot mutate physical stock');
assert.equal(stats.incoming,9,'PO pending balance 5 + MO expected 4');
assert.equal(stats.outgoing,3,'Only open Sales Order 3');
assert.equal(stats.forecast,16,'10 + 9 - 3 = 16');
assert.equal(stats.physicalIn,2,'Already-posted receipt is ledger history, not future incoming');
assert.equal(stats.transferCount,1,'Location transfer is not an incoming receipt');
const events=reports.build(item,source).events;
assert.equal(events.some(x=>x.ref==='PO-Draft'),false,'Draft PO cannot inflate expected stock');
assert.equal(events.some(x=>x.ref==='PO-1'),true);
const overview=reports.forecast(item,source,stats,{mode:'bar',cumulative:false});
const timeline=reports.forecast(item,source,stats,{mode:'line',cumulative:true});
assert(overview.includes('Forecasted Report')&&overview.includes('Stock at a glance'));
assert(overview.includes('gr-ir-flow-formula')&&overview.includes('<span>10</span> <b>+</b> <span>9</span> <b>−</b> <span>3</span> <b>=</b> <strong class="">16 nos</strong>'),
 'Must show human-readable stock equation with correct numbers');
assert.equal((overview.match(/class="gr-ir-flow-stage /g)||[]).length,4,'Exactly four inventory quantities');
assert(overview.includes('On Hand')&&overview.includes('Incoming')&&overview.includes('Outgoing')&&overview.includes('Forecasted'));
assert(overview.includes('data-inv-report-mode="bar"')&&overview.includes('data-inv-report-mode="line"'));
assert(overview.includes('Stock Overview')&&overview.includes('Order Timeline'));
assert(!overview.includes('gr-ir-chart-svg')&&!overview.includes('1.625'),'Never show meaningless fractional graph axes');
assert(overview.includes('data-inv-doc-kind="po"')&&overview.includes('data-inv-doc-kind="so"'));
assert(overview.includes('PO-1')&&overview.includes('SO-1')&&!overview.includes('PO-Draft'));
assert(overview.includes('Incoming and outgoing order details'),'Detailed per-order table is mandatory');
assert(timeline.includes('When will stock come in or go out?'));
assert(timeline.includes('Expected balance')&&timeline.includes('PO-1')&&timeline.includes('SO-1'));
const schedule=reports.plannedSchedule(item,source);
assert.equal(schedule[schedule.length-1].balance,16);
assert.equal(schedule.some(s=>s.kind==='po'&&s.qty===5),true);
const detail=reports.document(item,source,{kind:'po',id:'p1'});
assert(detail.includes('Test Vendor')&&detail.includes('PO-1'));
const smart=inventory.renderProductStatus({...item,saleable:true,purchasable:true},stats);
assert(smart.includes('<button')&&smart.includes('data-inv-status="stock"')&&smart.includes('data-inv-status="bom"'));
assert(inventoryScript.includes('data-inv-bom-overview')&&inventoryScript.includes('data-inv-bom-tab'));
assert(inventoryScript.includes('data-inv-bom-qty')&&inventoryScript.includes("status:'Draft',needs_review:true"));
assert(inventoryScript.includes('gr_production_events')&&inventoryScript.includes('gr_manufacturing_orders'));
// Exact user screenshot: On Hand=1, historical Physical Count=2, no open PO.
// Physical count must not appear in incoming or in the forecast bridge.
const empty={sales:[],dispatch:[],pos:[],mos:[],receipts:[],jobWork:[],productionEvents:[],
 movements:[{id:'physical-count',company_id:'grow-india',item_kind:'FG',item_id:'item-1',
  item_code:'GRCOM2000L',action:'verified_count',quantity:2,posted_at:'2026-11-16T10:30:00Z'}]};
const screenshotItem={...item,aggregate:1};
const screenshotStats=reports.totals(screenshotItem,empty,{});
assert.equal(screenshotStats.onHand,1);
assert.equal(screenshotStats.forecast,1);
assert.equal(screenshotStats.physicalIn,0);
const screenshotOverview=reports.forecast(screenshotItem,empty,screenshotStats,{mode:'bar'});
const screenshotTimeline=reports.forecast(screenshotItem,empty,screenshotStats,{mode:'line'});
assert(screenshotOverview.includes('<span>1</span> <b>+</b> <span>0</span> <b>−</b> <span>0</span>'));
assert(screenshotOverview.includes('Past stock movements and physical counts (1)'));
assert(screenshotOverview.includes('Physical count: 2 nos'));
assert(!screenshotOverview.includes('Incoming above zero'),'Old confusing graph must be gone');
assert(screenshotTimeline.includes('No open incoming or outgoing orders'));
assert(screenshotTimeline.includes('1 nos'));
// Screenshot with an expected SO: 1 On Hand - 1 Outgoing => 0 Forecast.
const oneOutgoing={...empty,sales:[{company_id:'grow-india',record_id:'so1',
 payload:{sku:'GRCOM2000L',qty:1,status:'Approved',date:'2026-12-10',order_id:'SO-1'}}]};
const oneStats=reports.totals(screenshotItem,oneOutgoing,{});
assert.equal(oneStats.forecast,0,'One sold/outgoing order reduces forecast to zero');
const oneOverview=reports.forecast(screenshotItem,oneOutgoing,oneStats,{mode:'bar'});
assert(oneOverview.includes('<span>1</span> <b>+</b> <span>0</span> <b>−</b> <span>1</span> <b>=</b>'));
assert(oneOverview.includes('SO-1'),'Outstanding order is visible in detail table');
// In 3-stage case: Incoming PO +5, Outgoing SO -3 -> 12.
const simple={...empty,pos:[{company_id:'grow-india',id:'po12',number:'PO-12',status:'Approved',created_at:'2026-12-10',
 payload:{delivery_date:'2026-12-14',lines:[{code:'FG-001',quantity:5}]}}],
 sales:[{company_id:'grow-india',record_id:'so12',payload:{sku:'GRCOM2000L',qty:3,status:'Confirmed',date:'2026-12-16',order_id:'SO-12'}}]};
const sampleItem={...item,aggregate:10};
const example=reports.totals(sampleItem,simple,{});
assert.equal(example.forecast,12);
const exampleSchedule=reports.plannedSchedule(sampleItem,simple);
assert.deepEqual(Array.from(exampleSchedule.map(x=>x.balance)),[15,12]);
assert(css.includes('gr-ir-flow-grid')&&css.includes('gr-ir-plan-point'),'Visual CSS must exist');
assert(html.includes('greenrich-inventory-forecast-v3.css?'),'White/royal-blue forecast layout must load');
assert(html.indexOf('greenrich-inventory-reports.js?')<html.indexOf('greenrich-inventory.js?'));
console.log('PASS: four visible forecast quantities, human equation, PO/SO schedule, stock-count safety, both views and existing BOM drilldowns.');
