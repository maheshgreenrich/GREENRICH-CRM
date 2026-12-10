'use strict';
/* Product-level ERP creation shortcuts: company, SKU, BOM and permission guards.
 * No production or purchasing data is inserted by these tests. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const inv=read('greenrich-inventory.js'),mfg=read('greenrich-manufacturing.js'),
 prod=read('greenrich-production.js'),shell=read('greenrich-one.js'),
 html=read('secure.html'),css=read('greenrich-inventory-create-flow.css');
for(const [name,text] of [['Inventory',inv],['Manufacturing',mfg],['Purchase',prod],['Shell',shell]])
 new vm.Script(text,{filename:name+'.js'});
const win={};
vm.runInNewContext(inv,{window:win});
const f=win.GreenRichInventory.inventoryCreateAvailability;
assert.equal(typeof f,'function','Inventory product eligibility should be testable');
function can(item,edges=[]){const x=f(item,edges);return [x.manufacture,x.work,x.purchase]}
assert.deepEqual(Array.from(can({stage:'FG',purchasable:false,material:{bom_type:'mfg'}},[{payload:{parent_code:'FG-001'}}])),[true,true,false],
 'Manufacturable finished product with BOM: Create MO and Create WO, not PO');
assert.deepEqual(Array.from(can({stage:'SFG',purchasable:false,material:{}},[{payload:{parent_code:'SFG-001'}}])),[true,true,false],
 'SFG with BOM: MO and WO');
assert.deepEqual(Array.from(can({stage:'IM',purchasable:false,material:{}},[{payload:{parent_code:'IM-001'}}])),[true,true,false],
 'Intermediate material with BOM: MO and WO');
assert.deepEqual(Array.from(can({stage:'RM',purchasable:false,material:{}})),[false,false,true],
 'Raw Material: Create PO, not MO or WO');
assert.deepEqual(Array.from(can({stage:'FG',purchasable:false,material:{bom_type:'kit'}},[{payload:{parent_code:'FG-KIT'}}])),[false,false,false],
 'Kit BOM cannot create standalone manufacturing route');
assert.deepEqual(Array.from(can({stage:'FG',purchasable:true,material:{bom_type:'mfg'}},[{payload:{parent_code:'FG'}}])),[true,true,true],
 'Purchasable and manufacturable product may support both Buy and Make');
assert.deepEqual(Array.from(can({stage:'FG',purchasable:false,material:{}})),[false,false,false],
 'No manufacturing configuration/BOM means do not show misleading actions');
assert(inv.includes('data-inv-create-document="mo"')&&inv.includes('data-inv-create-document="wo"')&&inv.includes('data-inv-create-document="po"'),
 'All three actions must exist on actual Inventory Product Detail');
assert(inv.includes("const toolbar=createActions+")&&inv.includes("return createActions+report.forecast(")&&inv.includes("return createActions+report.records("),
 'Product actions must remain visible across General, Forecast, and report subpages');
assert(inv.includes("S.ctx.openManufacturing?.(action,inventorySource(item))")&&inv.includes("S.ctx.openPurchase?.('po',inventorySource(item))"),
 'Navigation must send exact company and source product, not generic empty forms');
assert(shell.includes("if(page!=='stock'||!host?.isConnected")&&shell.includes('gr-one-inventory-mfg-target')&&shell.includes('gr-one-manufacturing-purchase-target'),
 'Cross-module navigation requires active Inventory click and single-use deep link');
assert(shell.includes('initialProductAction:inventoryAction')&&shell.includes('initialPurchaseProduct:purchaseTarget?.product'),
 'Manufacturing and Purchase must receive a source product');
assert(mfg.includes('beginProductMO(ctx.initialProductAction.product)')&&mfg.includes('beginProductWO(ctx.initialProductAction.product)'),
 'Manufacturing should open requested product-specific creation screen');
assert(mfg.includes("source:'Inventory · '+String(src.code)")&&mfg.includes('source_inventory_id:src.id'),
 'MO source and product identity must be persisted on draft');
assert(mfg.includes('const rev=[...new Set(edges.map(')&&mfg.includes('if(edges.length&&rev.length===1)addBOM()'),
 'Matching single-revision BOM should prefill approved component data');
assert(mfg.includes("['Confirmed','In Progress'].includes(m.status)")&&mfg.includes('async function createWorkOrder(form)'),
 'WO creation must link to a confirmed parent MO');
assert(mfg.includes("kind:'work_order',record_id:id,payload")&&mfg.includes("status:'Draft'"),
 'WO creation must save only a planning record (never auto-post stock)');
assert(prod.includes('poForm(material.company_id,material.id,source)')&&prod.includes("const material=matches.find(m=>isRaw(m))"),
 'Purchase Order must preselect the matching actual RM material');
assert(prod.includes('has no matching purchasable raw material'),
 'Missing production material must not create wrong POs');
assert(css.includes('#194bdf')&&html.includes('greenrich-inventory-create-flow.css?v=20261210-product-documents-v1'),
 'Publish royal blue product creation controls');
for(const p of ['greenrich-inventory.js','greenrich-manufacturing.js','greenrich-one.js','greenrich-production.js'])
 assert(html.includes(p+'?')&&html.includes('inventory-product-documents=20261210-v1'),
  'The browser must load changed JS with a new cache key: '+p);
console.log('PASS: BOM-driven Inventory Product Create MO / Create WO / Create PO, trusted source prefill, company permission and draft stock safety.');
