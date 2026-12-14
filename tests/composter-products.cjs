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
  document:{querySelector:s=>elements[s]??={style:{},classList:{add(){},remove(){}},focus(){}},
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
 for(const section of ["gen","inv"]){pt=section;R();assert($("#v").innerHTML.includes("logNote('SFG-001')"))}
 go("FG-001");assert($("#v").innerHTML.includes("Product image"));assert($("#v").innerHTML.includes("Beta"));
 assignCompany("B");assert.equal(companyOf(I["RM-001"]),"A");`);
 await run('uploadPhoto({files:[{type:"image/jpeg",size:1000}]},false)');
 run=open();
 assert.equal(run('I["FG-001"].photo'),photo);
 run(`assert.equal(companyOf(I["FG-001"]),"B");enterModule("stock");
 companyFilter="B";vw="ls";R();assert($("#v").innerHTML.includes("FG-001"));assert(!$("#v").innerHTML.includes("RM-001"));
 vw="kb";R();assert($("#v").innerHTML.includes("product-thumb"));newProd();assert.equal(MD.fields[5][0],"Company")`);
 await run('uploadPhoto({files:[{type:"image/png",size:2000}]},true)');
 const id=run('MD.ok(["Test","RM","nos",5,"","B"]);cur');
 run=open();
 assert.equal(run('I["'+id+'"].photo'),photo);
 assert.equal(run('I["'+id+'"].companyId'),'B');
 run('go("FG-001");removePhoto(false)');
 assert.equal(open()('I["FG-001"].photo'),undefined);
 assert.equal(open()('I["'+id+'"].photo'),photo);
 await assert.rejects(run('encodePhoto({type:"text/plain"})'));
 console.log('Product creation, company, image handling and reload passed');
})().catch(e=>{console.error(e);process.exitCode=1});
