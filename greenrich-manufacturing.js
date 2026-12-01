'use strict';
/* Greenrich ONE Manufacturing: order planning workspace.
 * A confirmed MO is a planning document only: no stock postings or auto-generated WOs.
 * Existing Inventory and production stock remain owned by their existing services.
 */
(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const number=v=>Number(v||0),fmt=v=>number(v).toLocaleString('en-IN',{maximumFractionDigits:4});
 const nowLocal=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};
 const sections=['orders','work','scrap'],tabs=['components','workorders','byproducts','misc'];
 const title={orders:'Manufacturing Orders',work:'Work Orders',scrap:'Scrap'};
 const tabTitle={components:'Components',workorders:'Work Orders',byproducts:'By-Products',misc:'Miscellaneous'};
 const labelCo=id=>S.ctx?.companyName?.(id)||id;
 const ref=row=>'WH/MO/'+String(row?.mo_number??0).padStart(5,'0');
 const blank=()=>({product_code:'',product_name:'',quantity:'1',uom:'nos',scheduled_at:nowLocal(),responsible:'',source:'',bom_revision:'',components:[],workorders:[],byproducts:[],notes:'',activities:[]});
 const state=()=>({host:null,ctx:null,section:'orders',screen:'list',selected:null,draft:null,company:'',search:'',statusFilter:'all',tab:'components',composer:'',note:'',loading:false,busy:false,problem:'',rows:[],products:[],materials:[],boms:[],work:[]});
 const S=state();
 const access=(action='view')=>S.ctx?.can?.('stock',action)===true;
 const inScope=id=>S.company==='all'||id===S.company;
 const byCompany=items=>items.filter(x=>inScope(x.company_id));
 const notice=(message,error=false)=>{S.problem=(error?'Error: ':'')+message;draw()};
 function productOptions(company,current){
  const arr=byCompany(S.products).filter(p=>p.company_id===company);
  const list=arr.map(p=>'<option value="'+esc(p.code)+'"'+(p.code===current?' selected':'')+'>'+esc(p.name+' · '+p.code)+'</option>').join('');
  return '<option value="">Product to build…</option>'+(current&&!arr.some(p=>p.code===current)?'<option selected value="'+esc(current)+'">'+esc(current)+'</option>':'')+list;
 }
 const input=(key,label,type='text',extra='')=>'<label class="gr-mfg-field"><span>'+label+'</span><input data-mo-field="'+key+'" type="'+type+'" value="'+esc(S.draft?.[key]??'')+'" '+extra+'></label>';
 const textArea=(key,label)=>'<label class="gr-mfg-field"><span>'+label+'</span><textarea rows="4" data-mo-field="'+key+'">'+esc(S.draft?.[key]??'')+'</textarea></label>';
 const selectOpts=(opts,current)=>opts.map(([v,label])=>'<option value="'+esc(v)+'"'+(String(v)===String(current)?' selected':'')+'>'+esc(label)+'</option>').join('');
 function topNav(){
  return '<nav class="gr-mfg-topnav" aria-label="Manufacturing Operations">'+
  sections.map((key)=>'<button type="button" data-mfg-section="'+key+'" class="'+(S.section===key?'active':'')+'">'+esc(title[key])+'</button>').join('')+
  '</nav>';
 }
 function heading(label,desc){
  return '<header class="gr-mfg-heading"><div><span>GREENRICH ONE · MANUFACTURING</span><h2>'+esc(label)+'</h2>'+(desc?'<p>'+esc(desc)+'</p>':'')+'</div>'+
  '<label>Company <select data-mfg-company>'+selectOpts([...(S.ctx.companies.length>1?[['all','All permitted companies']]:[]),...S.ctx.companies.map(c=>[c,labelCo(c)])],S.company)+'</select></label></header>';
 }
 const pill=(status)=>'<span class="gr-mfg-pill gr-mfg-'+String(status||'Draft').toLowerCase().replaceAll(' ','-')+'">'+esc(status||'Draft')+'</span>';
 function ordersList(){
  const rows=byCompany(S.rows).filter(x=>(S.statusFilter==='all'||x.status===S.statusFilter)&&
    (!S.search||[ref(x),x.payload.product_name,x.payload.product_code,x.payload.source].join(' ').toLowerCase().includes(S.search.toLowerCase())));
  return '<div class="gr-mfg-toolbar"><div class="gr-mfg-toolbar-start"><button type="button" class="gr-mfg-primary" data-mfg-new'+(access('create')?'':' disabled')+'>New</button><h3>Manufacturing Orders</h3></div>'+
  '<div class="gr-mfg-toolbar-end"><input data-mfg-search aria-label="Search manufacturing orders" placeholder="Search reference, product, source…" value="'+esc(S.search)+'">'+
  '<select data-mfg-status aria-label="Filter by state">'+selectOpts([['all','All states'],['Draft','Draft'],['Confirmed','Confirmed'],['Cancelled','Cancelled']],S.statusFilter)+'</select>'+
  '<span class="gr-mfg-count">'+rows.length+' / '+byCompany(S.rows).length+'</span></div></div>'+
  '<div class="gr-mfg-tablewrap"><table class="gr-mfg-table"><thead><tr><th>Reference</th><th>Start</th><th>Product</th><th>Next Activity</th><th>Source</th><th>Component Status</th><th class="numeric">Quantity</th><th>State</th></tr></thead><tbody>'+
  (rows.length?rows.map(row=>{const d=row.payload||{},count=Array.isArray(d.components)?d.components.length:0;
  return '<tr data-mfg-open="'+row.id+'"><td><button class="gr-mfg-link" data-mfg-open="'+row.id+'">'+esc(ref(row))+'</button></td><td>'+esc(d.scheduled_at?new Date(d.scheduled_at).toLocaleDateString('en-IN'):'—')+'</td><td><b>'+esc(d.product_name||'—')+'</b><small>'+esc(d.product_code||'')+'</small></td>'+
   '<td><span class="gr-mfg-muted">—</span></td><td>'+esc(d.source||'—')+'</td><td><span class="'+(count?'gr-mfg-ready':'gr-mfg-muted')+'">'+(count?count+' components (not stock-checked)':'Not configured')+'</span></td>'+
   '<td class="numeric">'+esc(fmt(d.quantity))+' '+esc(d.uom||'nos')+'</td><td>'+pill(row.status)+'</td></tr>'}).join(''):'<tr><td colspan="8" class="gr-mfg-empty">No manufacturing orders found. Select New to create a draft.</td></tr>')+
  '</tbody></table></div>';
 }
 function lineOptions(type,value){
  if(type==='component'||type==='byproduct')return '<select data-mfg-select="code">'+productOptions(S.selected?.company_id||S.company,value)+'</select>';
  return '';
 }
 function renderLines(type){
  const a=S.draft[type]||[];
  if(type==='components'||type==='byproducts'){
   const label=type==='components'?'To Consume':'Expected By-Products';
   return '<div class="gr-mfg-tablewrap"><table class="gr-mfg-table gr-mfg-lines"><thead><tr><th>Product / Component</th><th>'+label+'</th><th>Unit</th><th>Notes</th><th></th></tr></thead><tbody>'+
    (a.length?a.map((l,i)=>'<tr><td><select data-mfg-line="'+type+'" data-line-index="'+i+'" data-line-prop="code">'+productOptions(S.selected?.company_id||S.company,l.code)+'</select></td>'+
     '<td><input type="number" min="0" step="any" value="'+esc(l.qty??'')+'" data-mfg-line="'+type+'" data-line-index="'+i+'" data-line-prop="qty"></td>'+
     '<td><select data-mfg-line="'+type+'" data-line-index="'+i+'" data-line-prop="uom">'+selectOpts([['nos','nos'],['kg','kg'],['g','g'],['ltr','ltr'],['mtr','mtr'],['sets','sets']],l.uom||'nos')+'</select></td>'+
     '<td><input value="'+esc(l.note||'')+'" data-mfg-line="'+type+'" data-line-index="'+i+'" data-line-prop="note"></td>'+
     '<td><button type="button" class="gr-mfg-mini" data-mfg-remove="'+type+'" data-line-index="'+i+'" aria-label="Remove line">×</button></td></tr>').join(''):
     '<tr><td colspan="5" class="gr-mfg-empty">No '+(type==='components'?'components':'by-products')+' added.</td></tr>')+
   '</tbody></table></div><div class="gr-mfg-linebuttons"><button type="button" data-mfg-add="'+type+'">+ Add a line</button>'+(type==='components'?'<button type="button" data-mfg-catalog>Catalog</button>':'')+
   (type==='components'?'<button type="button" data-mfg-bom-components>Load validated BOM lines</button>':'')+'</div>';
  }
  if(type==='workorders')return '<div class="gr-mfg-tablewrap"><table class="gr-mfg-table"><thead><tr><th>Operation</th><th>Work Centre / Vendor</th><th>Planned Hours</th><th>State</th><th></th></tr></thead><tbody>'+
   (a.length?a.map((l,i)=>'<tr><td><input value="'+esc(l.operation||'')+'" data-mfg-line="workorders" data-line-index="'+i+'" data-line-prop="operation" placeholder="Welding / Cutting…"></td>'+
   '<td><input value="'+esc(l.workcenter||'')+'" data-mfg-line="workorders" data-line-index="'+i+'" data-line-prop="workcenter" placeholder="Greenrich / Vendor"></td>'+
   '<td><input type="number" min="0" step="any" value="'+esc(l.hours||'')+'" data-mfg-line="workorders" data-line-index="'+i+'" data-line-prop="hours"></td>'+
   '<td><span class="gr-mfg-muted">Planned</span></td><td><button type="button" class="gr-mfg-mini" data-mfg-remove="workorders" data-line-index="'+i+'">×</button></td></tr>').join(''):
    '<tr><td colspan="5" class="gr-mfg-empty">No planned work-order lines.</td></tr>')+
    '</tbody></table></div><div class="gr-mfg-linebuttons"><button type="button" data-mfg-add="workorders">+ Add a line</button></div>'+
    '<p class="gr-mfg-hint">These are planning lines only. Live Work Orders and stock movements are configured separately.</p>';
  return '';
 }
 function orderTabs(){
  const content=S.tab==='misc'
   ?'<div class="gr-mfg-grid">'+textArea('notes','Internal Notes')+input('source','Source (SO / reference)')+'</div>'+
     '<p class="gr-mfg-hint">Confirming this order saves a planning status; it does not issue materials or complete production.</p>'
   :renderLines(S.tab);
  const visible=(S.selected&&S.selected.status!=='Draft')
   ?content.replace(/<(input|select|textarea)\b/g,'<$1 disabled')
   :content;
  return '<nav class="gr-mfg-detail-tabs" role="tablist" aria-label="Manufacturing Order details">'+tabs.map(t=>
   '<button role="tab" type="button" data-mfg-tab="'+t+'" class="'+(S.tab===t?'active':'')+'" aria-selected="'+(S.tab===t)+'">'+esc(tabTitle[t])+'</button>').join('')+'</nav>'+
   '<section class="gr-mfg-tab-body">'+visible+'</section>';
 }
  function activityPanel(){
  const events=(S.draft.activities||[]).slice().reverse();
  return '<aside class="gr-mfg-chatter"><div class="gr-mfg-chatter-actions">'+
  '<button data-mfg-compose="message">Send message</button><button data-mfg-compose="note">Log note</button><button data-mfg-compose="activity">Activity</button></div>'+
  (S.composer?'<div class="gr-mfg-compose"><label>'+(S.composer==='message'?'Internal message':S.composer==='note'?'Internal note':'Activity reminder')+
   '<textarea rows="3" data-mfg-note placeholder="Enter internal update…">'+esc(S.note)+'</textarea></label>'+
   '<div><button data-mfg-post class="gr-mfg-primary">Save</button><button data-mfg-compose="close">Close</button></div></div>':'')+
  '<div class="gr-mfg-activity-list"><div class="gr-mfg-history-header">Order history</div>'+
  (events.length?events.map(e=>'<article class="gr-mfg-event"><div class="gr-mfg-avatar">GR</div><div><b>'+esc(e.by||'Team')+'</b> <small>'+esc(e.at?new Date(e.at).toLocaleString('en-IN'):'')+'</small><p>'+esc(e.text||'')+'</p></div></article>').join(''):
   '<p class="gr-mfg-muted">Manufacturing Order will show its activity history here.</p>')+'</div></aside>';
 }
 function steps(status){
  return '<div class="gr-mfg-stepper" aria-label="Manufacturing status">'+['Draft','Confirmed','In Progress','Done'].map((step,i)=>
   '<span class="'+(status===step?'active':(['Draft','Confirmed'].indexOf(status)>i?'complete':''))+'">'+step+'</span>').join('')+'</div>';
 }
 function orderDetail(){
  const d=S.draft||blank(),existing=!!S.selected,stage=S.selected?.status||'Draft',readOnly=stage!=='Draft'||!access(existing?'edit':'create');
  const company=S.selected?.company_id||S.company;
  const choices=byCompany(S.products).filter(x=>x.company_id===company);
  const boms=byCompany(S.boms).filter(x=>x.company_id===company&&x.payload?.parent_code===d.product_code);
  const revisions=[...new Set(boms.map(x=>x.payload?.revision||'Draft 0'))];
  const statusInfo=stage==='Cancelled'?' · Cancelled':'';
  return '<div class="gr-mfg-detail-header"><div class="gr-mfg-document-nav">'+
    '<button type="button" class="gr-mfg-primary" data-mfg-new'+(access('create')?'':' disabled')+'>New</button>'+
    '<div class="gr-mfg-breadcrumb"><span>Manufacturing Orders</span><strong>'+esc(existing?ref(S.selected):'New')+'</strong></div>'+
    '<button class="gr-mfg-close" type="button" data-mfg-back aria-label="Back to Manufacturing Orders">×</button></div>'+
    '<button type="button" class="gr-mfg-outline" data-mfg-back>☰ Overview</button></div>'+
   '<div class="gr-mfg-statusrow"><div class="gr-mfg-save-actions">'+
   (stage==='Draft'?'<button type="button" class="gr-mfg-primary" data-mfg-confirm'+(readOnly?' disabled':'')+'>Confirm</button>'+
    '<button type="button" class="gr-mfg-outline" data-mfg-save'+(readOnly?' disabled':'')+'>Save Draft</button>'+
    (existing?'<button type="button" class="gr-mfg-outline" data-mfg-cancel'+(readOnly?' disabled':'')+'>Cancel</button>':''):
    '<span>'+pill(stage)+'</span>')+
   '</div>'+steps(stage)+'<small>'+esc(statusInfo)+'</small></div>'+
   '<div class="gr-mfg-detail-grid"><div class="gr-mfg-document">'+
   '<header class="gr-mfg-document-title"><span class="gr-mfg-star">☆</span><h2>'+esc(existing?ref(S.selected):'New')+'</h2></header>'+
   '<div class="gr-mfg-grid">'+
   '<label class="gr-mfg-field"><span>Product <sup>*</sup></span><select data-mo-field="product_code"'+(readOnly?' disabled':'')+'>'+productOptions(company,d.product_code)+'</select></label>'+
   input('scheduled_at','Scheduled Date','datetime-local',(readOnly?'disabled':''))+
   '<label class="gr-mfg-field"><span>Bill of Material</span><select data-mo-field="bom_revision"'+(readOnly?' disabled':'')+'>'+selectOpts([['','Select BOM revision…'],...revisions.map(x=>[x,x])],d.bom_revision)+'</select></label>'+
   input('responsible','Responsible','text',(readOnly?'disabled':''))+
   input('quantity','Quantity to Produce','number','min="0.000001" step="any" required '+(readOnly?'disabled':''))+
   '<label class="gr-mfg-field"><span>UOM</span><select data-mo-field="uom"'+(readOnly?' disabled':'')+'>'+selectOpts([['nos','nos'],['kg','kg'],['ltr','ltr'],['mtr','mtr'],['sets','sets']],d.uom||'nos')+'</select></label>'+
   '</div>'+
   '<div class="gr-mfg-info">Source: '+esc(d.source||'Not linked')+' · '+(boms.some(b=>b.payload?.needs_review)?'BOM mapping needs verification':'BOM lines: '+boms.length)+'</div>'+
   '<div class="gr-mfg-edit-zone">'+orderTabs()+'</div>'+
   '</div>'+activityPanel()+'</div>';
 }
 function workList(){
  const list=byCompany(S.work);
  return '<div class="gr-mfg-toolbar"><div><h3>Work Orders</h3><p class="gr-mfg-muted">Linked production operations (existing records)</p></div></div>'+
   '<div class="gr-mfg-tablewrap"><table class="gr-mfg-table"><thead><tr><th>Reference</th><th>Operation</th><th>Product</th><th>Work Centre / Vendor</th><th>Quantity</th><th>Status</th></tr></thead><tbody>'+
  (list.length?list.map(r=>{const p=r.payload||{};return '<tr><td>'+esc(p.work_order_no||p.work_order_ref||r.record_id)+'</td><td>'+esc(p.operation||'—')+'</td><td>'+esc(p.product_code||p.material_code||'—')+'</td><td>'+esc(p.vendor||p.work_center||'—')+'</td><td>'+esc(p.quantity||p.qty||'—')+'</td><td>'+pill(p.status||'Draft')+'</td></tr>'}).join(''):
   '<tr><td colspan="6" class="gr-mfg-empty">No Work Orders recorded. This section is ready for the next manufacturing workflow instructions.</td></tr>')+
   '</tbody></table></div>';
 }
 function scrapList(){
  return '<div class="gr-mfg-toolbar"><h3>Scrap</h3></div><div class="gr-mfg-blank">'+
    '<span class="gr-mfg-blank-icon">♻</span><h3>Scrap register</h3>'+
    '<p>The Scrap section has been added. Material consumption, scrap quantity, UOM conversion, vendor job work and approval workflow will be configured next.</p>'+
    '<p>No scrap quantities are recorded or adjusted from this screen yet.</p></div>';
 }
 function draw(){
  if(!S.host)return;
  S.host.innerHTML='<section class="gr-mfg">'+heading(S.section==='orders'?'Manufacturing':'Manufacturing', 'Manufacturing Orders · Work Orders · Scrap')+
  topNav()+(S.problem?'<div role="alert" class="gr-mfg-alert">'+esc(S.problem)+'</div>':'')+
  (S.loading?'<div class="gr-mfg-loading">Loading manufacturing data…</div>':
   S.section==='orders'?(S.screen==='detail'?orderDetail():ordersList()):
   S.section==='work'?workList():scrapList())+'</section>';
 }
 const uuid=()=>typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():String(Date.now());
 function validateDraft(d){
  if(!d.product_code)throw Error('Select a product for this Manufacturing Order');
  if(!Number.isFinite(Number(d.quantity))||Number(d.quantity)<=0)throw Error('Quantity to Produce must be greater than zero');
  if(!d.scheduled_at||Number.isNaN(new Date(d.scheduled_at).getTime()))throw Error('Select a valid Scheduled Date');
  if(d.components.some(x=>x.code&&(!Number.isFinite(Number(x.qty))||Number(x.qty)<=0)))throw Error('Component quantities must be positive');
  if(d.byproducts.some(x=>x.code&&(!Number.isFinite(Number(x.qty))||Number(x.qty)<=0)))throw Error('By-product quantities must be positive');
  return true;
 }
 async function load(){
  S.loading=true;S.problem='';draw();
  try{
   const db=S.ctx.db,cos=S.ctx.companies;
   const [mo,prod,ops]=await Promise.all([
    db.from('gr_manufacturing_orders').select('*').in('company_id',cos).order('created_at',{ascending:false}).limit(500),
    db.from('gr_crm_records').select('company_id,record_id,payload').eq('kind','products').in('company_id',cos).limit(500),
    db.from('gr_ops_records').select('company_id,kind,record_id,payload').in('company_id',cos).in('kind',['material','bom','work_order']).limit(1000)
   ]);
   if(mo.error)throw Error('Manufacturing Orders: '+mo.error.message);
   if(prod.error)throw Error('Product Master: '+prod.error.message);
   if(ops.error)throw Error('Production Master: '+ops.error.message);
   S.rows=mo.data||[];
   S.materials=(ops.data||[]).filter(x=>x.kind==='material');
   S.boms=(ops.data||[]).filter(x=>x.kind==='bom');
   S.work=(ops.data||[]).filter(x=>x.kind==='work_order');
   const byKey=new Map();
   (prod.data||[]).forEach(r=>{const p=r.payload||{},code=p.sku||p.code;
     if(code)byKey.set(r.company_id+'|'+code,{company_id:r.company_id,code,name:p.name||code})});
   S.materials.forEach(r=>{const p=r.payload||{},code=p.code||r.record_id;
     if(!byKey.has(r.company_id+'|'+code))byKey.set(r.company_id+'|'+code,{company_id:r.company_id,code,name:p.name||code})});
   S.products=[...byKey.values()].sort((a,b)=>a.name.localeCompare(b.name));
   if(S.selected){S.selected=S.rows.find(x=>x.id===S.selected.id)||null}
  }catch(error){S.problem=error.message}finally{S.loading=false;draw()}
 }
 function readField(el){
  if(!S.draft)return;
  const field=el.dataset.moField;
  if(field){
   S.draft[field]=el.value;
   if(field==='product_code'){
    S.draft.product_name=S.products.find(x=>x.company_id===(S.selected?.company_id||S.company)&&x.code===el.value)?.name||el.value;
    S.draft.bom_revision='';
    draw();
   }
  }
  const type=el.dataset.mfgLine;
  if(type&&S.draft[type]?.[Number(el.dataset.lineIndex)]){
   S.draft[type][Number(el.dataset.lineIndex)][el.dataset.lineProp]=el.value;
  }
 }
 async function persist(status='Draft'){
  if(!S.draft||S.busy)return;
  try{
   validateDraft(S.draft);
   const company=S.selected?.company_id||S.company;
   if(company==='all'||!S.ctx.companies.includes(company))throw Error('Choose a single company before creating an order');
   if(!access(S.selected?'edit':'create'))throw Error('Manufacturing edit permission required');
   if(status==='Confirmed'&&S.selected?.status!=='Confirmed'&&!window.confirm('Confirm planning for this order? This does not consume stock, create actual Work Orders or record finished production.'))return;
   S.busy=true;
   const payload={...S.draft,quantity:Number(S.draft.quantity),components:S.draft.components.filter(x=>x.code),byproducts:S.draft.byproducts.filter(x=>x.code)};
   let response;
   if(S.selected){
    response=await S.ctx.db.from('gr_manufacturing_orders')
     .update({payload,status,updated_at:new Date().toISOString()})
     .eq('id',S.selected.id).eq('company_id',company)
     .eq('updated_at',S.selected.updated_at).select('*').maybeSingle();
   }else{
    // RLS allows initial creation as Draft only. A newly confirmed order is
    // saved first and then confirmed; no physical stock operation is triggered.
    response=await S.ctx.db.from('gr_manufacturing_orders')
     .insert({company_id:company,status:'Draft',payload}).select('*').single();
    if(response.data){S.selected=response.data;S.draft={...blank(),...response.data.payload}}
    if(!response.error&&response.data&&status==='Confirmed'){
     const confirmResult=await S.ctx.db.from('gr_manufacturing_orders')
      .update({status:'Confirmed',updated_at:new Date().toISOString()})
      .eq('id',response.data.id).eq('company_id',company)
      .eq('updated_at',response.data.updated_at).select('*').maybeSingle();
     if(confirmResult.error||!confirmResult.data)
       throw Error('Draft saved, but confirmation failed. Reopen the order and confirm it: '+
        (confirmResult.error?.message||'the document changed.'));
     response=confirmResult;
    }
   }
   const {data,error}=response;
   if(error)throw Error(error.message);
   if(!data)throw Error('This Manufacturing Order was changed elsewhere. Reload and try again.');
   S.selected=data;S.draft={...blank(),...data.payload};
   S.screen='detail';S.problem='';
   await load();
   S.problem='';draw();
  }catch(err){S.problem=err.message;draw()}finally{S.busy=false}
 }
 async function cancel(){
  if(!S.selected||S.selected.status==='Cancelled'||!access('edit'))return;
  if(!window.confirm('Cancel this Manufacturing Order? No stock entries will be posted.'))return;
  await persist('Cancelled');
 }
 function addBOM(){
  const d=S.draft,co=S.selected?.company_id||S.company;
  const candidates=S.boms.filter(r=>r.company_id===co&&r.payload?.parent_code===d.product_code&&
   (d.bom_revision===''||r.payload?.revision===d.bom_revision));
  const approved=candidates.filter(r=>r.payload?.status==='Validated'&&!r.payload?.needs_review);
  if(!approved.length){notice('No verified BOM lines available for this product. Please validate BOM mapping before loading components.',true);return}
  S.draft.components=approved.map(r=>({code:r.payload.child_code,qty:r.payload.qty,uom:r.payload.uom||'nos',note:r.payload.notes||''}));
  S.problem='';draw();
 }
 async function postActivity(){
  if(!S.draft||!S.note.trim())return;
  const name=S.ctx.userName||'Employee';
  S.draft.activities.push({type:S.composer,by:name,at:new Date().toISOString(),text:S.note.trim()});
  S.composer='';S.note='';
  if(S.selected){
   await persist(S.selected.status);
  }else draw();
 }
 async function mount(host,ctx){
  S.host=host;S.ctx=ctx;S.section='orders';S.screen='list';S.selected=null;S.draft=null;S.tab='components';
  S.company=ctx.companies.includes(ctx.scope)?ctx.scope:ctx.companies[0];
  S.problem='';S.search='';S.statusFilter='all';
  host.addEventListener('input',e=>{
   if(e.target.matches('[data-mfg-search]')){S.search=e.target.value;const field=e.target;const pos=field.selectionStart;draw();const next=host.querySelector('[data-mfg-search]');if(next){next.focus();next.setSelectionRange(pos,pos)}return}
   if(e.target.matches('[data-mfg-note]')){S.note=e.target.value;return}
   if(e.target.matches('[data-mo-field],[data-mfg-line]'))readField(e.target);
  });
  host.addEventListener('change',e=>{
   const el=e.target;
   if(el.matches('[data-mfg-company]')){S.company=el.value;S.screen='list';S.selected=null;S.draft=null;S.problem='';draw()}
   else if(el.matches('[data-mfg-status]')){S.statusFilter=el.value;draw()}
   else if(el.matches('[data-mo-field],[data-mfg-line]'))readField(el);
  });
  host.addEventListener('click',e=>{
   const b=e.target.closest('button,[data-mfg-open]');
   if(!b||b.disabled)return;
   const section=b.dataset.mfgSection;
   if(section&&sections.includes(section)){S.section=section;S.screen='list';S.selected=null;S.draft=null;S.problem='';draw();return}
   if(b.hasAttribute('data-mfg-new')){
    S.section='orders';S.screen='detail';S.selected=null;S.tab='components';S.draft=blank();S.draft.responsible=S.ctx.userName||'';S.problem='';
    if(S.company==='all')S.company=S.ctx.companies[0];
    draw();return}
   if(b.hasAttribute('data-mfg-open')){
    S.selected=S.rows.find(x=>x.id===b.dataset.mfgOpen)||null;
    if(S.selected){S.draft={...blank(),...(S.selected.payload||{})};S.tab='components';S.screen='detail';S.problem='';draw()}return}
   if(b.hasAttribute('data-mfg-back')){S.screen='list';S.selected=null;S.draft=null;S.problem='';draw();return}
   if(b.hasAttribute('data-mfg-save')){void persist('Draft');return}
   if(b.hasAttribute('data-mfg-confirm')){void persist('Confirmed');return}
   if(b.hasAttribute('data-mfg-cancel')){void cancel();return}
   if(b.dataset.mfgTab&&tabs.includes(b.dataset.mfgTab)){S.tab=b.dataset.mfgTab;draw();return}
   if((b.dataset.mfgAdd||b.dataset.mfgRemove||b.hasAttribute('data-mfg-bom-components')||b.hasAttribute('data-mfg-catalog'))&&S.selected?.status!=='Draft'&&S.selected)return;
   if(b.hasAttribute('data-mfg-catalog')){S.draft.components.push({code:'',qty:'',uom:'nos',note:''});draw();Array.from(host.querySelectorAll('[data-mfg-line="components"][data-line-prop="code"]')).at(-1)?.focus();return}
   if(b.dataset.mfgAdd&&['components','byproducts','workorders'].includes(b.dataset.mfgAdd)){
    S.draft[b.dataset.mfgAdd].push(b.dataset.mfgAdd==='workorders'?{operation:'',workcenter:'',hours:''}:{code:'',qty:'',uom:'nos',note:''});
    draw();return}
   if(b.dataset.mfgRemove&&S.draft[b.dataset.mfgRemove]){S.draft[b.dataset.mfgRemove].splice(Number(b.dataset.lineIndex),1);draw();return}
   if(b.hasAttribute('data-mfg-bom-components')){addBOM();return}
   if(b.dataset.mfgCompose){S.composer=b.dataset.mfgCompose==='close'?'':b.dataset.mfgCompose;S.note='';draw();return}
   if(b.hasAttribute('data-mfg-post')){void postActivity();return}
  });
  await load();
 }
 window.GreenRichManufacturing={mount,validateDraft,formatReference:ref,sections:[...sections],tabs:[...tabs]};
})();
