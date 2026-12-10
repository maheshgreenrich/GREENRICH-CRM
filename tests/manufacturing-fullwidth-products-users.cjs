'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('greenrich-manufacturing.js','utf8');
const css=fs.readFileSync('greenrich-manufacturing.css','utf8');
const shell=fs.readFileSync('greenrich-one.js','utf8');
const html=fs.readFileSync('secure.html','utf8');
const window={confirm:()=>true};
vm.runInNewContext(src,{window});
const app=window.GreenRichManufacturing;
assert(app?.mount);
assert(!src.includes('gr-mfg-chatter'));
assert(!src.includes('data-mfg-company'));
assert(!src.includes('data-mfg-compose'));
assert(src.includes("p.material_type||p.type||'RM'"));
assert(css.includes('.gr-mfg-detail-grid{display:block!important'));
assert(shell.includes('userId:user.id,'));
assert(shell.includes("else if(page==='manufacturing'||page==='purchase')await manufacturing(c)"));
assert(shell.includes("userName:profile?.full_name||profile?.username||'Employee'"));
assert(!shell.includes("userName:profile?.name||user?.email"));
assert(html.includes('greenrich-manufacturing.js?v=20261209-purchase-sidebar-detail-v3'));
const cos=['grow-india','enviro-solutions'];
const rows={
 gr_manufacturing_orders:[],
 gr_crm_records:[
  {company_id:cos[0],record_id:'fg1',payload:{name:'Greenrich FG Product',sku:'FG001',material_type:'FG'}},
  {company_id:cos[1],record_id:'fg2',payload:{name:'Enviro FG Product',sku:'ENV001',material_type:'FG'}}
 ],
 gr_ops_records:Array.from({length:520},(_,i)=>({
  company_id:cos[0],record_id:'rm'+i,kind:'material',
  payload:{code:'RM'+String(i).padStart(4,'0'),name:'Raw Material '+i,type:'RM'}
 })).concat([
  {company_id:cos[0],record_id:'sfg1',kind:'material',payload:{code:'SFG001',name:'Semi Finished Product',type:'SFG'}},
  {company_id:cos[0],record_id:'im1',kind:'material',payload:{code:'IM001',name:'Intermediate Product',type:'IM'}},
  {company_id:cos[1],record_id:'im2',kind:'material',payload:{code:'ENVIM1',name:'Enviro Component',type:'IM'}}
 ]),
 gr_profiles:Array.from({length:9},(_,i)=>({id:'employee'+i,full_name:'Employee '+i,username:'user'+i,active:true}))
};
const readLog=[];
const db={from(table){
  const query={select(){return this},in(){return this},eq(){return this},order(){return this},
   limit(n){return Promise.resolve({data:rows[table].slice(0,n),error:null})},
   range(a,b){readLog.push([table,a,b]);return Promise.resolve({data:rows[table].slice(a,b+1),error:null})}};
  return query;
 }};
const listeners={};
const host={innerHTML:'',addEventListener:(name,fn)=>listeners[name]=fn,querySelector(){return null},querySelectorAll(){return []}};
const ctx={db,companies:cos,scope:'all',userName:'Employee 0',userId:'employee0',
  users:rows.gr_profiles,companyName:id=>id,can:()=>true};
(async()=>{
 await app.mount(host,ctx);
 assert(host.innerHTML.includes('Manufacturing Orders'));
 const btn=(name)=>({disabled:false,dataset:{},hasAttribute:a=>a===name});
 const click=b=>listeners.click({target:{closest:selector=>selector.includes('[data-mfg-open]')&&selector.includes('tr[data-mfg-work-open]')?b:null}});
 click(btn('data-mfg-new'));
 let form=host.innerHTML;
 assert(form.includes('data-mo-field="responsible_id"'));
 assert(form.includes('Employee 0')&&form.includes('Employee 8'));
 assert(form.includes('value="employee0" selected'));
 assert(!form.includes('name="email"')&&!form.includes('type="email"'));
 assert(!form.includes('Company <select')&&!form.includes('data-mfg-company'));
 assert(!form.includes('Log note')&&!form.includes('Send message')&&!form.includes('Order history'));
 assert(form.includes('Greenrich FG Product')&&form.includes('Enviro FG Product'),'All authorized companies shown for MO product');
 assert(form.includes('Raw Material 519'),'No 500-row truncation');
 assert(form.includes('Semi Finished Product')&&form.includes('Intermediate Product'));
 assert(readLog.some(x=>x[0]==='gr_ops_records'&&x[1]===500),'Second page of products must be loaded');
 const change=(field,value)=>listeners.change({target:{dataset:{moField:field},value,matches:s=>s==='[data-mo-field],[data-mfg-line]'}});
 change('product_code','grow-india|FG001');
 click({disabled:false,dataset:{mfgAdd:'components'},hasAttribute:()=>false});
 form=host.innerHTML;
 assert(form.includes('data-mfg-line="components"'));
 assert(form.includes('Raw Material 519')&&form.includes('Intermediate Product'));
 const componentStart=form.indexOf('data-mfg-line="components"');
 const componentChoices=form.slice(componentStart,form.indexOf('</select>',componentStart));
 assert(!componentChoices.includes('Enviro Component'),'Component list is constrained to the manufacturing company');
 const sel=rows.gr_profiles[8];
 change('responsible_id',sel.id);
 assert(host.innerHTML.includes('value="employee8"')||host.innerHTML.includes('Employee 8'));
 console.log('PASS Manufacturing full width, all product types & paginated records, company-safe component dropdown, 9 named employees.');
})().catch(e=>{console.error(e);process.exitCode=1});
