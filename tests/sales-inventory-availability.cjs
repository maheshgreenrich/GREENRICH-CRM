const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const company='enviro-solutions',sale={id:'a',company_id:company,status:'Pending',qty:1,product_id:'inventory:FG-001',sku:'FG-001',stock_shortage:1,inventory_product:{stock:0},product_name:'Bin',channel_name:'Store'};
let row={id:sale.id,product_id:sale.product_id,qty:1,stock:0,allocated:0},sent=[],approved=0;
const ctx={window:{confirm:()=>true},company,source:{getSales:()=>[sale],getCustomers:()=>[],saveApproved(){approved++;return true}},
 client:{rpc:async(name,args)=>{assert.equal(name,'gr_sales_inventory_availability');assert.equal(args.p_company,company);return {data:row?[row]:null}},
 from(name){assert.equal(name,'gr_dispatch_orders');return {insert(d){sent.push(d);return this},select(){return this},single:async()=>({data:{}})}}}};
vm.runInNewContext(fs.readFileSync('greenrich-sales-ops.js','utf8').replace('await delayedRefresh();\n  }catch(error){actionMessage(\'Approval failed','\n  }catch(error){actionMessage(\'Approval failed')
.replace('window.GreenRichSalesOps={','adapter=source;allowed=[company];canApprove=true;db=client;window.api={syncAvailability,getRows,approveOrder};window.GreenRichSalesOps={'),ctx);
(async()=>{
 const {syncAvailability,getRows,approveOrder}=ctx.window.api;
 const read=()=>getRows()[0],approve=()=>approveOrder('a',company,{});
 await syncAvailability();assert.equal(read().stock_shortage,1);
 row={...row,stock:1,allocated:1,different_company:true};
 await syncAvailability();assert.match(read().stockCheck,/company/);await approve();
 row.different_company=false;await syncAvailability();assert.equal(read().stock_shortage,0);
 assert.equal(sale.inventory_product.stock,0);assert.equal(sent.length,0);
 row.allocated=0;await approve();assert.equal(sent.length,0);
 row.allocated=1;await syncAvailability();await approve();assert.equal(sent.length,1);
 assert.equal(approved,1);assert.equal(sent[0].source_snapshot.sale.stock_allocated_qty,1);
 row=null;await syncAvailability();assert.match(read().stockCheck,/failed/);
 console.log('Live stock and manual Dispatch approval passed');
})().catch(e=>{console.error(e);process.exitCode=1});
