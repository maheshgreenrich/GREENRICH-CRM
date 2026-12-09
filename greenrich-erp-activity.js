'use strict';
/* Greenrich ONE — server-backed Activities for all authorized business pages.
 * No client-side "user name" or editable audit history; the database trigger records auth.uid().
 */
(()=>{
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const names={name:'Product name',sku:'SKU',code:'Product code',material_type:'Material type',material_text:'Material identifier',uom:'Unit of measure',price:'Sales price',sp:'Sales price',stock:'On hand',tax:'GST / Sales tax',gst:'GST',hsn:'HSN code',cost:'Cost',cs:'Cost',min_stock:'Minimum quantity',reorder_level:'Minimum quantity',reorder_qty:'Reorder quantity',lead_time:'Lead time',status:'Status',quantity:'Quantity',qty:'Quantity',source:'Source',supplier:'Supplier',preferred_vendor:'Vendor',purchase_price:'Purchase price',saleable:'Can be sold',purchasable:'Can be purchased',track_inventory:'Track inventory',bill_control:'Vendor bill policy',components:'Components',workorders:'Work orders',byproducts:'By-products',notes:'Notes',image_url:'Product image',__record__:'Record'};
 let ctx=null,active=null,records=[],offset=0,canMore=false,users={},filter='',search='',busy=false,openNow=false;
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
  ctx=args;let button=document.getElementById('gr-global-activity');
  if(!button){
   button=document.createElement('button');button.id='gr-global-activity';button.type='button';button.textContent='◷ Activities';
   button.setAttribute('aria-label','Open CRM activity history');
   button.onclick=()=>open({});
   document.querySelector('.gr-header-controls')?.prepend(button);
  }
  if(!root()){
   const overlay=document.createElement('div');overlay.id='gr-activity-panel';overlay.hidden=true;
   overlay.innerHTML='<div class="gr-activity-scrim" data-close></div><aside class="gr-activity-drawer" role="dialog" aria-modal="true" aria-label="Activities">'+
    '<div class="gr-activity-header"><div><small>GREENRICH ONE</small><h2>Activities</h2><p>Who changed what, and when · saved on the server</p></div><button type="button" data-close aria-label="Close activities">×</button></div>'+
    '<div class="gr-activity-toolbar"><select data-filter aria-label="Filter activities by module">'+
     '<option value="">All modules</option><option>Inventory</option><option>Manufacturing</option><option>Purchase</option><option>Sales</option><option>CRM</option></select>'+
     '<input type="search" data-search placeholder="Search user, field, record…" aria-label="Search activities"></div>'+
    '<div class="gr-activity-status" role="status"></div><div class="gr-activity-feed"></div>'+
    '<button type="button" class="gr-activity-more" data-more hidden>Load older activities</button></aside>';
   overlay.addEventListener('click',e=>{if(e.target.closest('[data-close]'))close();if(e.target.closest('[data-more]'))void load(false)});
   overlay.querySelector('[data-filter]').onchange=e=>{filter=e.target.value;draw()};
   overlay.querySelector('[data-search]').oninput=e=>{search=e.target.value.trim().toLowerCase();draw()};
   document.body.append(overlay);
   document.addEventListener('keydown',e=>{if(e.key==='Escape'&&openNow)close()});
  }
 }
 function close(){const r=root();if(r)r.hidden=true;openNow=false}
 async function open(opts={}){
  if(!ctx)return;
  active={companyId:opts.companyId||ctx.companyId||null,entityTable:opts.entityTable||null,recordType:opts.recordType||null,entityId:opts.entityId||null};
  offset=0;canMore=true;records=[];users={};filter=opts.filter||'';search='';
  const r=root();if(!r)return;
  r.hidden=false;openNow=true;
  r.querySelector('[data-filter]').value=filter;
  r.querySelector('[data-search]').value='';
  await load(true);
 }
 async function load(replace){
  if(busy||!ctx?.db)return;
  const r=root();if(!r)return;
  busy=true;r.querySelector('.gr-activity-status').textContent='Loading saved changes…';
  try{
   const companies=(ctx.companies||[]).filter(Boolean);
   if(!companies.length)throw Error('No authorized company selected');
   let q=ctx.db.from('gr_erp_activity')
    .select('id,company_id,entity_table,record_type,entity_id,field_name,action,old_value,new_value,actor_id,occurred_at')
    .in('company_id',active.companyId&&companies.includes(active.companyId)?[active.companyId]:companies)
    .order('occurred_at',{ascending:false}).range(offset,offset+99);
   if(active.entityTable)q=q.eq('entity_table',active.entityTable);
   if(active.recordType!==null&&active.recordType!==undefined)q=q.eq('record_type',active.recordType);
   if(active.entityId)q=q.eq('entity_id',active.entityId);
   const {data,error}=await q;
   if(error)throw Error(error.message);
   if(replace)records=[];
   records.push(...(data||[]));
   canMore=(data||[]).length===100;offset+=data?.length||0;
   const missing=[...new Set(records.map(x=>x.actor_id).filter(x=>x&&!users[x]))];
   if(missing.length){
    const profiles=await ctx.db.from('gr_profiles').select('id,full_name,username').in('id',missing);
    for(const p of profiles.data||[])users[p.id]=p.full_name||p.username||'Employee';
   }
   draw();
  }catch(e){r.querySelector('.gr-activity-status').textContent='Could not load activities: '+e.message}
  finally{busy=false}
 }
 function draw(){
  const r=root();if(!r)return;
  const list=records.filter(x=>(!filter||group(x)===filter)&&(!search||[
    x.entity_id,x.record_type,x.field_name,names[x.field_name],users[x.actor_id]||'',display(x.old_value),display(x.new_value)
   ].join(' ').toLowerCase().includes(search)));
  r.querySelector('.gr-activity-status').textContent=(active?.entityId?'Record history · ':'')+list.length+' visible changes'+(canMore?' · older available':'');
  r.querySelector('.gr-activity-feed').innerHTML=list.map(x=>{
   const actor=x.actor_id?(users[x.actor_id]||'Employee '+x.actor_id.slice(0,8)):'System / service';
   const subject=x.entity_id||x.record_type||x.entity_table;
   const what=x.action==='INSERT'?'Created':x.action==='DELETE'?'Deleted':'Updated';
   const label=names[x.field_name]||x.field_name.replaceAll('_',' ');
   return '<article class="gr-activity-entry"><span class="gr-activity-avatar">'+esc(actor.charAt(0).toUpperCase())+'</span><div><div class="gr-activity-line"><strong>'+esc(actor)+'</strong><time datetime="'+esc(x.occurred_at)+'">'+esc(readableTime(x.occurred_at))+'</time></div>'+
    '<div class="gr-activity-context">'+esc(group(x))+' · '+esc(subject)+' · '+esc(what)+'</div>'+
    '<div class="gr-activity-change">'+esc(label)+(x.field_name!=='__record__'?' : <span class="gr-activity-previous">'+esc(display(x.old_value))+'</span> → <b>'+esc(display(x.new_value))+'</b>':'')+'</div></div></article>';
  }).join('')||'<p class="gr-activity-empty">No matching changes have been recorded yet. Existing historical test-browser edits are not treated as live server changes.</p>';
  r.querySelector('[data-more]').hidden=!canMore;
 }
 window.GreenRichERPActivity={install,open,close,moduleForPage:isPage};
})();
