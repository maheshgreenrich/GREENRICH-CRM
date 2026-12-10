'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const inventory=fs.readFileSync('greenrich-inventory.js','utf8');
const styles=fs.readFileSync('greenrich-enterprise-reference.css','utf8');
const html=fs.readFileSync('secure.html','utf8');
new vm.Script(inventory,{filename:'greenrich-inventory.js'});
assert(inventory.includes("S.ctx.can('stock','delete')?'<button type=\"button\" class=\"gr-inv-delete-open\""),
 'Delete Inventory button should appear only to authorized users in product detail toolbar');
assert(inventory.includes('data-inv-delete-dialog')&&inventory.includes('data-inv-delete-preview'),
 'Preview modal and accessible confirmation must exist');
assert(inventory.includes('async function showDeleteProduct()'),'Deletion must have server preview');
assert(inventory.includes('async function deleteSelectedProduct()'),'Final deletion must be separate from preview');
assert(inventory.includes('p_delete:false'),'Initial product preview must not delete');
assert(inventory.includes('p_delete:true'),'Final action must explicitly request deletion');
assert((inventory.match(/rpc\('gr_inventory_delete_product'/g)||[]).length===2,
 'Both preview and final confirmation must call server-side guarded RPC');
assert(inventory.includes("S.deleteAllowed=data?.can_delete===true"),
 'Server-confirmed eligibility must govern the delete button');
assert(inventory.includes('String(typed.value).trim().toUpperCase()!==String(item.code).trim().toUpperCase()'),
 'Confirm by typing the exact SKU');
assert(inventory.includes("window.confirm('Permanently delete"),
 'Extra irreversible-action confirmation required');
assert(inventory.includes("if(data?.deleted!==true)throw Error"),
 'Never show success unless PostgreSQL confirms product deleted');
assert(inventory.includes("S.focus=null;S.reportDoc=null;S.detailTab='general';S.tab='catalog'"),
 'After deletion return to Inventory Overview, never a stale product detail');
assert(inventory.includes("await load();layout();draw();notify('Inventory product deleted:"),
 'Overview must re-fetch live records after successful deletion');
assert(!inventory.includes("from('gr_crm_records').delete()")&&!inventory.includes("from('gr_ops_records').delete().eq('kind','material')"),
 'Product deletion cannot bypass atomic guarded server transaction');
assert(styles.includes('.gr-inv-delete-dialog')&&styles.includes('.gr-inv-delete-blocked'),
 'Modal style and dependency warning should be included');
assert(html.includes('&inventory-product-delete=20261210-v1'),
 'Newest delete Inventory script must bypass cached JS');
console.log('PASS Inventory Delete: authorized button, dependency preview, exact SKU and final guarded RPC; detail resets after success.');
