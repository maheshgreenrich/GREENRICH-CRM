'use strict';
/* Greenrich ONE — server-backed Activities for all authorized business pages.
 * No client-side "user name" or editable audit history; the database trigger records auth.uid().
 */
(()=>{
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const names={name:'Product name',sku:'SKU',code:'Product code',material_type:'Material type',material_text:'Material identifier',uom:'Unit of measure',price:'Sales price',sp:'Sales price',stock:'On hand',tax:'GST / Sales tax',gst:'GST',hsn:'HSN code',cost:'Cost',cs:'Cost',min_stock:'Minimum quantity',reorder_level:'Minimum quantity',reorder_qty:'Reorder quantity',lead_time:'Lead time',status:'Status',quantity:'Quantity',qty:'Quantity',source:'Source',supplier:'Supplier',preferred_vendor:'Vendor',purchase_price:'Purchase price',saleable:'Can be sold',purchasable:'Can be purchased',track_inventory:'Track inventory',bill_control:'Vendor bill policy',components:'Components',workorders:'Work orders',byproducts:'By-products',notes:'Notes',image_url:'Product image',__record__:'Record'};
 let ctx=null,active=null,records=[],offset=0,canMore=false,users={},filter='',search='',busy=false,openNow=false,requestEpoch=0;
 const isPage=page=>page==='stock'?'Inventory':page==='manufacturing'?'Manufacturing':['sales','orders','dispatch','crm'].includes(page)?'Sales':page==='purchase'?'Purchase':'';
 const group=r=>{
  const t=r.entity_table,kind=r.record_type;
  if(t==='gr_crm_records')return kind==='products'?'Inventory':kind==='sales'?'Sales':'CRM';
  if(t==='gr_ops_records')return ['material','bom'].includes(kind)?'Inventory':['vendor','requisition'].includes(kind)?'Purchase':'Manufacturing';
  if(t==='gr_production_documents')return ['po','receipt'].includes(kind)?'Purchase':'Manufacturing';
  if(t.startsWith('gr_inventory_')||t==='gr_production_balances')return 'Inventory';
  if(t==='gr_manufacturing_orders'||t==='gr_production_events')return 'Manufacturing';
  if(t==='gr_dispatch_orders')return 'Sales';
  return t.includes('quotation')?'Sales':'CRM';
 };
 const display=x=>{
  if(x===null||x===undefined)return '—';
  if(typeof x==='string')return x||'—';
  if(typeof x==='boolean'||typeof x==='number')return String(x);
  const v=JSON.stringify(x);return v.length>170?v.slice(0,167)+'…':v;
 };
 const readableTime=t=>{try{return new Date(t).toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})}catch{return t||'—'}};
 function root(){return document.getElementById('gr-activity-panel')}
 function install(args){
  ctx=args;
  // Activities belong to the selected record, never a global module feed.
  document.getElementById('gr-global-activity')?.remove();
  if(openNow)close();
  if(root())return;
  const overlay=document.createElement('div');overlay.id='gr-activity-panel';overlay.hidden=true;
  overlay.innerHTML='<div class="gr-activity-scrim" data-close></div><aside class="gr-activity-drawer" role="dialog" aria-modal="true" aria-label="Record Activities">'+
    '<div class="gr-activity-header"><div><small>GREENRICH ONE</small><h2>Activities</h2><p data-record-title>Selected record history</p></div><button type="button" data-close aria-label="Close Activities">×</button></div>'+
    '<div class="gr-activity-status" role="status"></div><div class="gr-activity-feed"></div>'+
    '<button type="button" class="gr-activity-more" data-more hidden>Load older changes</button></aside>';
  overlay.addEventListener('click',e=>{if(e.target.closest('[data-close]'))close();if(e.target.closest('[data-more]'))void load(false)});
  document.body.append(overlay);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&openNow)close()});
 }
 function close(){++requestEpoch;const r=root();if(r)r.hidden=true;openNow=false;active=null}
 async function open(opts={}){
  if(!ctx?.db)return;
  const companyId=String(opts.companyId||'');
  const entityTable=String(opts.entityTable||'');
  const entityId=String(opts.entityId??'');
  // Never fall back to all modules or all products when a record is absent.
  if(!companyId||!(ctx.companies||[]).includes(companyId)||!/^gr_[a-z0-9_]+$/.test(entityTable)||!entityId)return;
  const request=++requestEpoch;
  active={companyId,entityTable,recordType:opts.recordType||null,entityId};
  offset=0;canMore=true;records=[];users={};filter='';search='';
  const r=root();if(!r)return;
  r.hidden=false;openNow=true;
  r.querySelector('[data-record-title]').textContent=String(opts.recordLabel||entityId)+' · This record only';
  await load(true,request);
 }
 async function load(replace,epoch=requestEpoch){
  if(!ctx?.db||!active||epoch!==requestEpoch)return;
  const scope={...active},fromOffset=offset;
  const r=root();if(!r)return;
  busy=true;r.querySelector('.gr-activity-status').textContent='Loading saved changes…';
  try{
   const companies=(ctx.companies||[]).filter(Boolean);
   if(!companies.length)throw Error('No authorized company selected');
   let q=ctx.db.from('gr_erp_activity')
    .select('id,company_id,entity_table,record_type,entity_id,field_name,action,old_value,new_value,actor_id,occurred_at')
    .eq('company_id',scope.companyId).eq('entity_table',scope.entityTable).eq('entity_id',scope.entityId)
    .order('occurred_at',{ascending:false}).range(fromOffset,fromOffset+99);
   if(scope.recordType!==null&&scope.recordType!==undefined)q=q.eq('record_type',scope.recordType);
   const {data,error}=await q;
   if(epoch!==requestEpoch)return;
   if(error)throw Error(error.message);
   if(replace)records=[];
   records.push(...(data||[]));
   canMore=(data||[]).length===100;offset+=data?.length||0;
   const missing=[...new Set(records.map(x=>x.actor_id).filter(x=>x&&!users[x]))];
   if(missing.length){
    const profiles=await ctx.db.from('gr_profiles').select('id,full_name,username').in('id',missing);
    if(epoch!==requestEpoch)return;
    for(const p of profiles.data||[])users[p.id]=p.full_name||p.username||'Employee';
   }
   draw();
  }catch(e){if(epoch===requestEpoch)r.querySelector('.gr-activity-status').textContent='Could not load activities: '+e.message}
  finally{if(epoch===requestEpoch)busy=false}
 }
 function draw(){
  const r=root();if(!r)return;
  const list=records;
  r.querySelector('.gr-activity-status').textContent='Record '+active.entityId+' · '+list.length+' saved changes'+(canMore?' · older available':'');
  r.querySelector('.gr-activity-feed').innerHTML=list.map(x=>{
   const actor=x.actor_id?(users[x.actor_id]||'Employee '+x.actor_id.slice(0,8)):'System / service';
   const subject=x.entity_id||x.record_type||x.entity_table;
   const what=x.action==='INSERT'?'Created':x.action==='DELETE'?'Deleted':'Updated';
   const label=names[x.field_name]||x.field_name.replaceAll('_',' ');
   return '<article class="gr-activity-entry"><span class="gr-activity-avatar">'+esc(actor.charAt(0).toUpperCase())+'</span><div><div class="gr-activity-line"><strong>'+esc(actor)+'</strong><time datetime="'+esc(x.occurred_at)+'">'+esc(readableTime(x.occurred_at))+'</time></div>'+
    '<div class="gr-activity-context">'+esc(group(x))+' · '+esc(subject)+' · '+esc(what)+'</div>'+
    '<div class="gr-activity-change">'+esc(label)+(x.field_name!=='__record__'?' : <span class="gr-activity-previous">'+esc(display(x.old_value))+'</span> → <b>'+esc(display(x.new_value))+'</b>':'')+'</div></div></article>';
  }).join('')||'<p class="gr-activity-empty">No changes recorded for this record yet.</p>';
  r.querySelector('[data-more]').hidden=!canMore;
 }
 window.GreenRichERPActivity={install,open,close,moduleForPage:isPage};
})();
