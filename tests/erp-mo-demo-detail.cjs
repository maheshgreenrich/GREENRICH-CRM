'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const renderSrc=fs.readFileSync('greenrich-manufacturing-mo-reference.js','utf8');
const manufacturing=fs.readFileSync('greenrich-manufacturing.js','utf8');
const shell=fs.readFileSync('secure.html','utf8');
const css=fs.readFileSync('greenrich-manufacturing-mo-reference.css','utf8');
new vm.Script(renderSrc,{filename:'greenrich-manufacturing-mo-reference.js'});
new vm.Script(manufacturing,{filename:'greenrich-manufacturing.js'});
const ctx={window:{}};
vm.runInNewContext(renderSrc,ctx);
const api=ctx.window.GreenRichMOReference;
assert.equal(typeof api.plan,'function');
assert.equal(typeof api.render,'function');
const mo={id:'MO-1',mo_number:1,company_id:'grow-india',status:'Draft',
 created_at:'2026-12-10T09:00:00Z',
 payload:{product_code:'GRCOM2000L',product_name:'Composter 2000 L',quantity:1,
  bom_revision:'Draft 0',uom:'nos',source:'Buffer stock'}};
const materials=[
 {company_id:'grow-india',record_id:'SFG-001',payload:{code:'SFG-001',name:'Hinge assembly',type:'SFG',uom:'nos',operation:'Welding'}},
 {company_id:'grow-india',record_id:'IM-001',payload:{code:'IM-001',name:'Hinge plate',type:'IM',uom:'nos',operation:'Laser cutting',preferred_vendor:'Sivaji Enterprises'}},
 {company_id:'grow-india',record_id:'RM-001',payload:{code:'RM-001',name:'Steel sheet',type:'RM',uom:'kg'}},
 {company_id:'grow-india',record_id:'FG-001',payload:{code:'FG-001',name:'Composter MGB100',type:'FG',uom:'nos',operation:'Assembly'}},
 {company_id:'other-company',record_id:'RM-001',payload:{code:'RM-001',name:'Wrong company',type:'RM',uom:'kg'}}
];
const products=[{company_id:'grow-india',code:'GRCOM2000L',sku_aliases:['FG-001'],name:'Composter MGB100'}];
const boms=[
 ['FG-001','SFG-001',2,'nos'],
 ['SFG-001','IM-001',2,'nos'],
 ['IM-001','RM-001',0.05,'kg']
].map(([parent_code,child_code,qty,uom],i)=>({
 company_id:'grow-india',record_id:'B'+i,payload:{parent_code,child_code,qty,uom,revision:'Draft 0'}
}));
const balances=[{company_id:'grow-india',material_id:'RM-001',quantity:0.1}];
const data={products,materials,boms,balances,work:[],users:[],activities:[],editOpen:false};
const plan=api.plan(mo,data);
assert.equal(plan.tasks.length,3,'Root FG and two subordinate operations');
assert.equal(plan.rows.length,3,'All RM/IM/SFG component levels appear');
assert.equal(plan.rows.find(x=>x.code==='IM-001').qty,4);
assert.equal(plan.rows.find(x=>x.code==='RM-001').qty,0.2,'Leaf steel totals across nested BOM');
assert.equal(plan.balance(plan.rows.find(x=>x.code==='RM-001')),0.1,'Use actual scoped production ledger');
const html=api.render(mo,data);
for(const field of ['Components','Work Orders','Product','Quantity','Source','Created','To Consume','Available',
 'Vendor / Mode','Activity','Sivaji Enterprises','Short 0.1','Planned WO','Awaiting MO approval',
 'Made in this MO','Edit MO Details']){
 assert(html.includes(field),'Missing expected demo MO page element: '+field);
}
assert(!html.includes('data-mfg-work-from-mo'),'Pending draft WOs should NOT navigate to nonexistent records');
const routingHtml=api.render(mo,{...data,canEdit:true,routes:{'IM-001':'Sivaji Enterprises'},
 vendors:[{company_id:'grow-india',payload:{name:'Sivaji Enterprises',status:'Draft'}},
 {company_id:'other-company',payload:{name:'Foreign Vendor',status:'Approved'}}]});
assert(routingHtml.includes('data-mfg-route="IM-001"'),'Draft MO must offer vendor dropdown for each projected operation');
assert(routingHtml.includes('Sivaji Enterprises')&&routingHtml.includes('vendor master pending approval'),
 'Vendor choices must show real vendor-master status');
assert(!routingHtml.includes('Foreign Vendor'),'Do not offer vendors from another company');
assert(manufacturing.includes('S.draft.work_routes=')&&manufacturing.includes('data-mfg-route'),
 'Vendor routing must persist with the Manufacturing Order Draft');
const routingMigration=fs.readFileSync('supabase/migrations/20261210_mo_vendor_routing.sql','utf8');
assert(routingMigration.includes("m.payload->'work_routes'->>node.code")&&
 routingMigration.includes("allowed_vendor.company_id=p_company"),
 'Server approval must apply selected routing only from the same company Vendor Master');

const unknown=api.render(mo,{...data,balances:[]});
assert(unknown.includes('Stock not reconciled'),'Unrecorded stock must not silently equal zero');
assert(!unknown.includes('Short 0.2'),'Unrecorded stock must not be presented as shortage');
const approved={...mo,status:'Confirmed'};
const work=[{company_id:'grow-india',record_id:'wo-1',payload:{
 mo_id:mo.id,bom_code:'IM-001',product_code:'IM-001',work_number:'WO-1',
 operation:'Laser cutting',vendor:'Sivaji Enterprises',status:'Pending',quantity:4,uom:'nos'}}];
const activity=[{company_id:'grow-india',entity_id:mo.id,actor_id:'abc',action:'INSERT',
 occurred_at:'2026-12-10T09:01:00Z'},
 {company_id:'grow-india',entity_id:'another-mo',actor_id:'abc',action:'UPDATE',
 occurred_at:'2026-12-10T09:02:00Z'}];
const actualHtml=api.render(approved,{...data,work,activities:activity,
 users:[{id:'abc',full_name:'Operations Admin'}]});
assert(actualHtml.includes('WO-1'));
assert(actualHtml.includes('data-mfg-work-from-mo="wo-1"'),'Approved WO opens exact corresponding record');
assert(actualHtml.includes('Operations Admin'),'Activity is mapped to real actor');
assert(actualHtml.includes('Created Manufacturing Order'));
assert(!actualHtml.includes('Updated MO'),'Activity from other MO must never be shown');
assert(manufacturing.includes('window.GreenRichMOReference.render(S.selected')&&manufacturing.includes('moEditOpen'),
 'The live Manufacturing Detail must use this reference renderer with a reversible edit toggle');
assert(manufacturing.includes("'gr_manufacturing_orders').in('company_id',cos)")===false
  || manufacturing.includes("eq('entity_table','gr_manufacturing_orders')"),
 'Activity must be scoped to Manufacturing Orders');
assert(manufacturing.includes("a.entity_id===mo.id")===false,
 'Current-MO record filter belongs to the dedicated renderer');
assert(css.includes('.gr-mfg-mo-dashboard')&&css.includes('grid-template-columns:repeat(4,minmax(0,1fr))'),
 'Four responsive summary cards must match reference screenshot');
assert(css.includes('.gr-mfg-mo-activity')&&css.includes('position:sticky'),
 'Activity is beside MO detail, not a global dropdown');
assert(shell.indexOf('greenrich-manufacturing-mo-reference.js?')<
 shell.indexOf('greenrich-manufacturing.js?'),'Load reference renderer before Manufacturing workspace');
assert(shell.includes('greenrich-manufacturing-mo-reference.css?'),'Load MO screenshot layout CSS');
console.log('PASS: Reference MO Detail renders 4 summary cards, multilevel BOM, shortage and stock-unknown, draft WO preview, approved WO links and record-scoped Activity and vendor routing.');
