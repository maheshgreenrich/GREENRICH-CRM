'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const activity=fs.readFileSync('greenrich-erp-activity.js','utf8'),
 inventory=fs.readFileSync('greenrich-inventory.js','utf8'),
 manufacturing=fs.readFileSync('greenrich-manufacturing.js','utf8');
for(const [label,source] of [['activity',activity],['inventory',inventory],['manufacturing',manufacturing]])new vm.Script(source,{filename:label});
assert(!activity.includes('data-filter')&&!activity.includes('button.onclick=()=>open({})'),'No global Activities picker');
assert(inventory.includes("['catalog','Products'],['activity','Stock Moves']"));
assert(!inventory.includes("['bom','Bills of Materials']"));
assert(inventory.includes('function productBom(item,edges)'));
assert(inventory.includes("field('Track Inventory',m.track_inventory===false?'No':'Yes')+field('Unit of Measure',item.unit)"));
assert(inventory.includes("if(t==='inventory')body=")&&inventory.includes("<h4>Logistics</h4>'+field('Unit of Measure',item.unit)"));
for(const u of ['nos','set','pair','box','roll','sheet','kg','g','ton','mtr','ft','ltr'])assert(inventory.includes("'"+u+"'"));
assert(manufacturing.includes('data-mfg-work-open')&&manufacturing.includes('data-mfg-work-audit'));
const dom=new JSDOM('<!doctype html><html><body><div class="gr-header-controls"></div></body></html>',{url:'https://greenrich.example/secure.html'});
const calls=[],db={from(table){let q={table,filters:[],select(){return q},eq(key,value){q.filters.push([key,value]);return q},order(){return q},range(){calls.push({table,filters:[...q.filters]});return Promise.resolve({data:[],error:null})}};return q}};
vm.runInNewContext(activity,{window:dom.window,document:dom.window.document,console,Date});
(async()=>{
 const api=dom.window.GreenRichERPActivity;
 api.install({db,companies:['grow-india'],companyId:'grow-india'});
 assert.equal(dom.window.document.getElementById('gr-global-activity'),null);
 await api.open({});
 assert.equal(calls.length,0,'Cannot query unscoped Activity');
 await api.open({companyId:'grow-india',entityTable:'gr_crm_records',recordType:'products',entityId:'product-a',recordLabel:'Product A'});
 assert.equal(calls.length,1);
 assert.deepEqual(JSON.stringify(calls[0].filters),JSON.stringify([['company_id','grow-india'],['entity_table','gr_crm_records'],['entity_id','product-a'],['record_type','products']]));
 assert.equal(dom.window.document.querySelector('[data-filter]'),null,'No dropdown');
 await api.open({companyId:'grow-india',entityTable:'gr_crm_records',recordType:'products',entityId:'product-b',recordLabel:'Product B'});
 assert.equal(calls.length,2);
 assert(calls[1].filters.some(([k,v])=>k==='entity_id'&&v==='product-b'),'Switched to product B only');
 await api.open({companyId:'other-company',entityTable:'gr_crm_records',entityId:'secret'});
 assert.equal(calls.length,2,'Other company is not authorized');
 console.log('PASS: Strict per-record Activity, no global picker, product-specific BOM and product UoM.');
})().catch(e=>{console.error(e);process.exitCode=1});
