'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync('greenrich-manufacturing.js','utf8');
const shell=fs.readFileSync('greenrich-one.js','utf8');
const production=fs.readFileSync('greenrich-production.js','utf8');
const html=fs.readFileSync('secure.html','utf8');
const css=fs.readFileSync('greenrich-manufacturing-overview.css','utf8');
new vm.Script(js,{filename:'greenrich-manufacturing.js'});
new vm.Script(shell,{filename:'greenrich-one.js'});
new vm.Script(production,{filename:'greenrich-production.js'});
const win={};
vm.runInNewContext(js,{window:win});
const api=win.GreenRichManufacturing;
assert(api,'Manufacturing should export module');
assert.deepEqual(Array.from(api.sections),['overview','orders','work','quality','vendors'],
 'Purchase must stay separate in Purchase Orders sidebar');
assert(js.includes("S.section=ctx.workspace==='purchase'?'purchase':'overview'"),
 'Overview must be first screen when Manufacturing is opened fresh');
const input={
 company:'grow-india',
 docs:[
  {company_id:'grow-india',kind:'po',status:'Draft',payload:{delivery_date:'2000-01-01',lines:[{quantity:1,received:0}]}},
  {company_id:'grow-india',kind:'po',status:'Approved',payload:{delivery_date:'2000-01-01',lines:[{quantity:8,received:2}]}},
  {company_id:'grow-india',kind:'po',status:'Partly Received',payload:{delivery_date:'2099-03-01',lines:[{quantity:6,received:4}]}},
  {company_id:'grow-india',kind:'job',status:'At vendor',payload:{due_on:'2000-01-01',remaining:2}},
  {company_id:'grow-india',kind:'job',status:'Completed',payload:{due_on:'2000-01-01'}},
  {company_id:'another-company',kind:'po',status:'Draft',payload:{delivery_date:'2000-01-01'}}
 ],
 rows:[
  {company_id:'grow-india',status:'Draft',payload:{}},
  {company_id:'grow-india',status:'Confirmed',payload:{material_shortage:true}},
  {company_id:'another-company',status:'Draft',payload:{}}
 ],
 work:[
  {company_id:'grow-india',payload:{status:'Waiting for material'}},
  {company_id:'grow-india',payload:{status:'Finished'}},
 ],
 requisitions:[{company_id:'grow-india',payload:{status:'Draft'}}],
 qc:[{company_id:'grow-india',payload:{status:'Pending'}}],
 dispatch:[{company_id:'grow-india',status:'Packing'},
   {company_id:'grow-india',status:'Delivered'},
   {company_id:'another-company',status:'Packing'}],
 products:[{company_id:'grow-india',available:4,minStock:10},
   {company_id:'grow-india',available:15,minStock:10},
   {company_id:'grow-india',available:null,minStock:10}],
};
const m=api.overviewMetrics(input);
assert.equal(m.length,12,'Demo screenshot has exactly 12 indicators');
assert.deepEqual(Array.from(m.map(r=>r[0])),[
 'POs to approve','Awaiting GRN','MOs to approve','WOs waiting for material',
 'Jobs at vendors','Overdue returns','PRs to approve','Inspection pending',
 'Overdue POs','Dispatches open','Low stock alerts','Material shortages']);
assert.deepEqual(Array.from(m.map(r=>r[1])),[1,2,1,1,1,1,1,1,1,1,1,2],
 'All twelve cards must count only real, accessible, company-scoped records');
const hidden=api.overviewMetrics({...input,dispatch:null});
assert.equal(hidden[9][1],null,'If Dispatch is not readable do not invent zero');
assert.equal(m[0][2],'purchase');
assert.equal(m[6][3],'pr','PR card should open separate requisitions submenu');
assert.equal(m[5][3],'jw','Vendor return should open Job Work');
assert.equal(m[10][2],'inventory','Low stock should lead to Inventory');
assert(js.includes('data-mfg-overview-new-po')&&js.includes('data-mfg-overview-products')&&js.includes('data-mfg-overview-new-mo'),
 'Quick actions in dashboard should be functional');
assert(js.includes("S.ctx.openPurchase?.('po',true)")&&js.includes('S.ctx.openInventory?.()')&&js.includes('S.ctx.openDispatch?.()'),
 'KPI clicks should navigate to actual live modules');
assert(shell.includes('startNewPurchaseOrder:purchaseTarget?.create===true')&&shell.includes('openInventory:()=>'),
 'Navigation must be routed through Greenrich ONE only on user clicks');
assert(production.includes("options.autoCreate&&tab==='purchase_order'"),
 'New PO must directly open the creation form in the Purchase Orders module');
assert(css.includes('grid-template-columns:repeat(10,minmax(0,1fr))')&&css.includes('#194bdf'),
 'Demo-style compact ten-first-row KPI grid with fixed Royal Blue theme');
assert(html.includes('greenrich-manufacturing-overview.css?'),
 'Overview stylesheet must be loaded on the live ERP page');
console.log('PASS: Manufacturing Overview displays 12 real KPIs, live source restrictions, Royal Blue responsive cards and actionable navigation.');
