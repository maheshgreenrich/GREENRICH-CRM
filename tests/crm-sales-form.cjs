const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('greenrich-crm-inline.js','utf8');
const section=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const co='grow-india',noop=()=>{};
let db={channels:[],customers:[{id:'c',name:'Original'}],tags:[{id:'t',name:'Customer tag'}],
 products:[{id:'p',company_id:co,inventory:true,name:'Test item',sku:'FG',hsn:'1234',stock:1,tax:18,inclusive:false}],sales:[]};
const values={company_id:co,product_id:'p',channel_id:'manual',date:'2026-12-14',qty:'2',unit_price:'100',shipping_charge:'10',shipping_gst_rate:'5',new_name:'Order buyer',new_type:'Business',new_source:'Referral',new_tag_ids:'t',new_gstin:'abc',customer_id:'c',internal_order_id:'GRE-GI-000001',order_id:'F-123',salesperson_id:'staff'};
let catalog=[];
const context={pipelineConfig:{client:{rpc:async()=>({data:catalog})}},editing:'sales',editId:'',activeCompany:co,permittedCompanies:[co],allowedTabs:[],ownerOf:()=>co,
 $:()=>({dataset:{customerMode:'existing'},selectedOptions:[{textContent:'Seller'}],close:noop}),
 FormData:class{forEach(cb){Object.entries(values).forEach(([k,v])=>cb(v,k))}getAll(k){return [values[k]]}},
 loadCompanyData:()=>db,ensureCRMData:noop,saveCompanyData:(id,copy)=>{context.reconcileOrderStock(copy);db=copy;return true},
 window:{GreenRichInvoices:{nextInvoiceId:()=> 'INV1'},GreenRichCRMCloud:{whenSynced:noop}},
 date:()=>values.date,uid:()=> 'one',safeN:Number,round:n=>Math.round(n*100)/100,render:noop,
 toast:(msg,type)=>{if(type!=='success')throw Error(msg)}};
vm.runInNewContext(section('const getCalc=','\n')+section('const needsShipment=','function saveCompanyData')+
 section('const inventoryProducts=','const editorData=')+section('function adjustStockForSale','\n}')+'}\n'+
 section('function nextOrderId','function channelName')+section('async function saveEditor','async function openSaleInvoice'),context);
(async()=>{
 const save=()=>context.saveEditor({preventDefault:noop});
 vm.runInNewContext('inventoryProducts.set(activeCompany,loadCompanyData().products)',context);
 assert.equal(context.saleProducts(db,'enviro-solutions').length,0);
 catalog=[{...db.products[0],company_id:'enviro-solutions'}];
 await assert.rejects(save(),/no longer marked Sales/);catalog=[];
 await assert.rejects(save(),/no longer marked Sales/);assert.equal(db.sales.length,0);
 catalog=db.products;await save();
 const row=db.sales[0];
 assert.equal(row.total,246.5);assert.equal(row.stock_shortage,1);
 assert.equal(row.customer_snapshot.name,'Order buyer');assert.equal(db.customers[0].name,'Original');
 assert.equal(row.customer_snapshot.tag_names[0],'Customer tag');assert.equal(row.customer_gstin,'ABC');
 assert.equal(row.salesperson_name,'Seller');assert.equal(row.order_id,'F-123');
 context.editId='one';values.internal_order_id='modified';values.order_id='';values.salesperson_id='';
 await save();assert.equal(db.sales[0].internal_order_id,'GRE-GI-000001');assert.equal(db.sales[0].order_id,'');
 assert.equal(db.sales[0].salesperson_name,'');assert.equal(context.peekOrderId(db,'enviro-solutions'),'GRE-ES-000001');
 db.sales[0].status='Cancelled';assert.equal(context.peekOrderId(db,co),'GRE-GI-000002');
 console.log('Sales order save and edit passed');
})().catch(e=>{console.error(e);process.exitCode=1});
