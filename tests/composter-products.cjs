const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('composter-production.txt','utf8');
const script=html.split('<script>')[1].split('</script>')[0].replaceAll('localStorage','productionStore');
const storage={};
const photo='data:image/webp;base64,QUJD';
function open(){
 const elements={};
 const context=vm.createContext({
  assert,console,scrollTo(){},setTimeout(){},clearTimeout(){},
  productionContext:{workspace:'A',companies:[{id:'A',name:'Alpha'},{id:'B',name:'Beta'}],name:'Test user',role:'Admin'},
  productionStore:{getItem:k=>storage[k],setItem:(k,v)=>storage[k]=v},
  createImageBitmap:async()=>({width:960,height:480,close(){}}),
  document:{addEventListener(){},querySelector:s=>elements[s]??={style:{},classList:{add(){},remove(){}},focus(){}},
   createElement:()=>({getContext:()=>({drawImage(){},fillRect(){}}),toDataURL(){assert.equal(this.width,480);assert.equal(this.height,240);return photo}})}
 });
 context.window=context;
 vm.runInContext(script,context);
 return code=>vm.runInContext(code,context);
}
(async()=>{
 let run=open();
 run(`enterModule("stock");assert(!/your name|Role|Undo|Redo|Test tools|Backup|Restore/.test($("#top").innerHTML));
 go("SFG-001");
 const detail=$("#v").innerHTML;
 assert(detail.includes("inventory-detail"));
 assert(detail.indexOf("product-intro")<detail.indexOf("product-identity"));
 assert(detail.indexOf("Product company")<detail.indexOf("Product image"));
 assert(detail.indexOf("Product activity")>detail.indexOf("INTERNAL NOTES"));
 assert.equal(detail.split(">Products</span>").length,2);
 for(const target of ["fc","bomlist","inv","mv"])assert(detail.includes("pt='"+target+"'"));
 for(const section of ["gen","inv"]){
  pt=section;R();const page=$("#v").innerHTML;
  assert(page.includes("Product activity"));
  assert(!/logNote|Log note|Stock and sales|Sales orders ·|Refresh orders|Forecasted Report/.test(page));
 }
 setP("mn",13);setP("mn",17);
 const updated=$("#v").innerHTML;
 assert(updated.includes("Minimum qty</b></td><td>13</td><td><strong>17</strong>"));
 assert(updated.includes("Test user · Admin"));assert(updated.includes(" IST"));
 const count=AUD.length;setP("mn",17);R();assert.equal(AUD.length,count);
 adj("SFG-001");$("#m0").value="2";mOk();
 assert($("#v").innerHTML.includes("On hand (stores)"));
 assert($("#v").innerHTML.includes("Adjust stock · SFG-001"));
 setP("nt","first <tag>");setP("nt","second → value");
 assert(productActivity(cur).includes("first &lt;tag&gt;"));
 assert(!productActivity(cur).includes("<tag>"));
 go("FG-001");assert($("#v").innerHTML.includes("Product image"));assert($("#v").innerHTML.includes("Beta"));
 assert(!productActivity(cur).includes("second → value"));
 assignCompany("B");assert(productActivity(cur).includes("Alpha</td><td><strong>Beta"));assert.equal(companyOf(I["RM-001"]),"A");`);
 await run('uploadPhoto({files:[{type:"image/jpeg",size:1000}]},false)');
 run=open();
 run(`assert(productActivity("SFG-001").includes("second → value"));
 assert(productActivity("FG-001").includes("Product image"));
 assert(!productActivity("FG-001").includes("base64"));`);
 assert.equal(run('I["FG-001"].photo'),photo);
 run(`assert.equal(companyOf(I["FG-001"]),"B");enterModule("stock");
 companyFilter="B";vw="ls";R();assert($("#v").innerHTML.includes("FG-001"));assert(!$("#v").innerHTML.includes("RM-001"));
 vw="kb";R();assert($("#v").innerHTML.includes("product-thumb"));newProd();assert($("#v").innerHTML.includes("product-create"));assert(!$("#v").innerHTML.includes("class='dlg'"));assert(!MD);assert($("#v").innerHTML.includes('id="draft-save" class="p" type="button" onclick="submitProduct(this.form)"'));for(const key of ["sales","purch"])assert($("#v").innerHTML.includes('data-key="'+key+'" hidden'));assert($("#v").innerHTML.includes("draft-code"));assert($("#v").innerHTML.includes("Product activity"))`);
 await run('uploadPhoto({files:[{type:"image/png",size:2000}]},true)');
 const id=run('createProductRecord({productName:"Test",material:"RM",unit:"nos",custom:"",sp:5,company:"B",code:"9215"});cur');
 run=open();
 run(`assert(productActivity("SFG-001").includes("second → value"));
 assert(productActivity("FG-001").includes("Product image"));
 assert(!productActivity("FG-001").includes("base64"));`);
 assert.equal(run('I["'+id+'"].photo'),photo);
 assert.equal(run('I["'+id+'"].companyId'),'B');
 const activity=run('productActivity("RM-9215")');
 for(const label of ['Reference','Product created','Sales price','Company','Product image'])assert(activity.includes(label));
 assert(!activity.includes('base64'));
 run('go("RM-9215");setP("sp",17)');
 assert(open()('AUD.some(e=>e.ks.includes("RM-9215")&&e.change?.field==="Sales price"&&e.change.before==="5"&&e.change.after==="17")'));
 run('go("FG-001");removePhoto(false)');
 assert.equal(open()('I["FG-001"].photo'),undefined);
 assert.equal(open()('I["'+id+'"].photo'),photo);
 await assert.rejects(run('encodePhoto({type:"text/plain"})'));

 run=open();
 run(`enterModule("stock");crmContext.demand=[{sku:"FG-103",workspace:"A",done:false,q:1}];
 const baseline=JSON.stringify([B,S.mv,S.so,S.mo,S.po,I["FG-101"].s,I["FG-103"].s]);
 const prior=I["FG-103"].sl;
 deleteInventoryProduct("FG-103");assert(MD.note.includes("Open sales orders"));assert(activeInventory("FG-103"));mOk();
 assert(!deskProducts.includes("FG-103"));
 restoreInventoryProduct();$("#m0").value="FG-103";mOk();assert.equal(I["FG-103"].sl,prior);
 deleteInventoryProduct("FG-101");assert(MD.note.includes("bill(s) of materials"));mOk();
 assert(!activeInventory("FG-101"));assert(activeInventory("FG-103"));
 confirmInventoryRemoval(deskProducts,true);$("#m0").value="DELETE";mOk();assert(deskProducts.length>0);
 $("#m0").value="DELETE "+deskProducts.length;mOk();assert.equal(deskProducts.length,0);
 assert.equal(JSON.stringify([B,S.mv,S.so,S.mo,S.po,I["FG-101"].s,I["FG-103"].s]),baseline);`);
 run=open();run(`enterModule("stock");assert.equal(deskProducts.length,0);assert(!$("#v").innerHTML.includes("Deleted products ("));restoreInventoryProduct();$("#m0").value="FG-101";mOk();assert.deepEqual([...deskProducts],["FG-101"]);
 crmContext.role="Employee";deleteInventoryProduct("FG-101");assert(activeInventory("FG-101"));assert(!MD);`);
 console.log('Product creation, company, image handling and reload passed');
})().catch(e=>{console.error(e);process.exitCode=1});
