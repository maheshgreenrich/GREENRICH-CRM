'use strict';
/* Greenrich ONE Manufacturing: order planning workspace.
 * A confirmed MO is a planning document only: no stock postings or auto-generated WOs.
 * Existing Inventory and production stock remain owned by their existing services.
 */
(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const number=v=>Number(v||0),fmt=v=>number(v).toLocaleString('en-IN',{maximumFractionDigits:4});
 const nowLocal=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};
 const sections=['overview','orders','work','quality','vendors'],tabs=['components','workorders','byproducts','misc'];
 const title={overview:'Overview',purchase:'Purchase',orders:'Manufacturing Orders',work:'Work Orders',quality:'Quality',vendors:'Vendors'};
 const SUBS={purchase:[['pr','Requisitions'],['po','Purchase Orders'],['grn','Receipts (GRN)']],work:[['wo','Work Orders'],['jw','Job Work']],quality:[['ncr','Rejections (NCR)'],['scrap','Scrap']]};
 const UOMS=['nos','set','pair','box','roll','sheet','kg','g','ton','mtr','ft','ltr'];
 const tabTitle={components:'Components',workorders:'Work Orders',byproducts:'By-Products',misc:'Miscellaneous'};
 const labelCo=id=>S.ctx?.companyName?.(id)||id;
 const norm=x=>String(x??'').trim().toLowerCase();
 const openSale=r=>!!r?.payload?.status&&!['cancelled','canceled','delivered','completed','fulfilled','closed','deleted','rejected'].includes(norm(r.payload.status));
 const saleRef=r=>String(r.payload?.internal_order_id||r.payload?.order_id||r.record_id);
 function saleOptions(){
  const current=S.draft?.source_sale_id||'',company=S.selected?.company_id||S.company;
  return '<option value="">Internal / stock manufacturing</option>'+
    (S.sales||[]).filter(r=>S.ctx.companies.includes(r.company_id)&&(!S.selected||r.company_id===company)&&(openSale(r)||r.record_id===current)).map(r=>{
     const p=r.payload||{},selected=r.record_id===current&&r.company_id===company;
     return '<option value="'+esc(r.company_id+'|'+r.record_id)+'"'+(selected?' selected':'')+'>'+esc('SO '+saleRef(r)+' · '+(p.customer_name||'Customer')+' · '+(p.product_name||p.sku||'Product')+' × '+(p.qty||0))+'</option>';
    }).join('');
 }
 const ref=row=>'WH/MO/'+String(row?.mo_number??0).padStart(5,'0');
 const blank=()=>({product_code:'',product_name:'',quantity:'1',uom:'nos',scheduled_at:nowLocal(),responsible:'',source:'',source_sale_id:'',bom_revision:'',components:[],workorders:[],byproducts:[],notes:'',activities:[]});
 const state=()=>({host:null,ctx:null,section:'overview',screen:'list',selected:null,draft:null,company:'',search:'',statusFilter:'all',tab:'components',composer:'',note:'',loading:false,busy:false,problem:'',rows:[],products:[],materials:[],boms:[],work:[],users:[],sales:[],scrapEntries:[],selectedWork:null,purchaseDetail:null,selectedVendor:null,selectedScrap:null,refreshTimer:null,persistenceReady:false,startNewPurchaseOrder:false,sub:{purchase:'po',work:'wo',quality:'scrap'},docs:[],vendors:[],requisitions:[],qc:[],dispatch:null,prodBalances:null,overviewPartial:[],engineeringOpen:false,moEditOpen:false,moActivities:[]});
 const S=state();
 const access=(action='view')=>S.ctx?.can?.('stock',action)===true;
 const inScope=id=>S.company==='all'||id===S.company;
 const byCompany=items=>items.filter(x=>inScope(x.company_id));
 const notice=(message,error=false)=>{S.problem=(error?'Error: ':'')+message;draw()};
 function productOptions(company,current,isParent=false){
  // A new MO can select any product from the user's permitted companies.
  // Once the parent is selected, material lines always belong to that order's company.
  const acrossCompanies=isParent&&!S.selected;
  const all=S.products.filter(p=>S.ctx.companies.includes(p.company_id));
  const arr=acrossCompanies?all:all.filter(p=>p.company_id===company);
  const label=p=>p.name+' · '+p.code+' ['+(p.stage||'FG')+' · '+(p.uom||'nos')+']'+
    (S.ctx.companies.length>1?' · '+labelCo(p.company_id):'');
  const list=arr.map(p=>{
   const value=acrossCompanies?p.company_id+'|'+p.code:p.code;
   const selected=p.code===current&&p.company_id===company;
   return '<option value="'+esc(value)+'"'+(selected?' selected':'')+'>'+esc(label(p))+'</option>';
  }).join('');
  const missing=current&&!arr.some(p=>p.code===current&&p.company_id===company);
  const fallback=missing?'<option selected value="'+esc(acrossCompanies?company+'|'+current:current)+'">'+esc(current+' (current record)')+'</option>':'';
  return '<option value="">Product to build…</option>'+fallback+list;
 }
 function employeeOptions(id,name){
  const selected=S.users.find(u=>u.id===id)||S.users.find(u=>u.full_name===name||u.username===name);
  const chosen=selected?.id||'';
  return '<option value="">Select CRM user…</option>'+S.users.map(u=>
    '<option value="'+esc(u.id)+'"'+(u.id===chosen?' selected':'')+'>'+
     esc(u.full_name||u.username||'Employee')+
     (u.username&&u.full_name&&u.username!==u.full_name?' ('+esc(u.username)+')':'')+
    '</option>').join('');
 }
 const input=(key,label,type='text',extra='')=>'<label class="gr-mfg-field"><span>'+label+'</span><input data-mo-field="'+key+'" type="'+type+'" value="'+esc(S.draft?.[key]??'')+'" '+extra+'></label>';
 const textArea=(key,label)=>'<label class="gr-mfg-field"><span>'+label+'</span><textarea rows="4" data-mo-field="'+key+'">'+esc(S.draft?.[key]??'')+'</textarea></label>';
 const selectOpts=(opts,current)=>opts.map(([v,label])=>'<option value="'+esc(v)+'"'+(String(v)===String(current)?' selected':'')+'>'+esc(label)+'</option>').join('');
 function topNav(){
  return '<nav class="gr-mfg-topnav" aria-label="Manufacturing Operations">'+
  (S.ctx?.workspace==='purchase'?[['purchase','Purchase Orders']]:sections.map(key=>[key,title[key]])).map(([key,label])=>'<button type="button" data-mfg-section="'+key+'" class="'+(S.section===key?'active':'')+'">'+esc(label)+'</button>').join('')+'</nav>';
 }
 function subNav(){
  const v=SUBS[S.section];if(!v)return '';
  return '<nav class="gr-mfg-detail-tabs" aria-label="'+esc(title[S.section])+' submenus">'+v.map(([key,label])=>
   '<button type="button" data-mfg-sub="'+key+'" class="'+(S.sub[S.section]===key?'active':'')+'">'+esc(label)+'</button>').join('')+'</nav>';
 }
 function heading(label,desc){
  return '<header class="gr-mfg-heading"><div><span>GREENRICH ONE · MANUFACTURING</span><h2>'+esc(label)+'</h2>'+(desc?'<p>'+esc(desc)+'</p>':'')+'</div></header>';
 }
 const pill=(status)=>'<span class="gr-mfg-pill gr-mfg-'+String(status||'Draft').toLowerCase().replaceAll(' ','-')+'">'+esc(status||'Draft')+'</span>';
 function moDisplayStatus(mo){
  if(mo.status==='Draft')return 'Draft';
  if(mo.status==='Cancelled')return mo.payload?.review_result==='Rejected'?'Rejected':'Cancelled';
  if(mo.status!=='Confirmed')return mo.status;
  const ws=S.work.filter(w=>w.company_id===mo.company_id&&w.payload?.mo_id===mo.id);
  if(ws.length&&ws.every(w=>['Done','Completed'].includes(w.payload?.status)))return 'Completed';
  if(ws.some(w=>['In Progress','At Vendor','Done','Completed'].includes(w.payload?.status)))return 'In Production';
  return 'Approved';
 }
 function ordersList(){
  const rows=byCompany(S.rows).filter(x=>(S.statusFilter==='all'||moDisplayStatus(x)===S.statusFilter)&&
    (!S.search||[ref(x),x.payload.product_name,x.payload.product_code,x.payload.source].join(' ').toLowerCase().includes(S.search.toLowerCase())));
  const all=byCompany(S.rows),totalQty=all.reduce((v,r)=>v+(Number(r.payload?.quantity)||0),0);
  const metrics=[['All Orders',all.length],['Draft',all.filter(r=>r.status==='Draft').length],['Approved',all.filter(r=>moDisplayStatus(r)==='Approved').length],['In Production',all.filter(r=>moDisplayStatus(r)==='In Production').length],['Completed',all.filter(r=>moDisplayStatus(r)==='Completed').length]];
  return '<div class="gr-enterprise-kpis">'+metrics.map(([name,value])=>'<article class="gr-enterprise-kpi"><small>'+esc(name)+'</small><strong>'+esc(value)+'</strong></article>').join('')+'<article class="gr-enterprise-kpi"><small>Planned Quantity</small><strong>'+esc(fmt(totalQty))+'</strong></article></div>'+
   '<nav class="gr-enterprise-status-tabs" aria-label="Manufacturing order status">'+[['all','All Orders'],['Draft','Draft'],['Approved','Approved'],['In Production','In Production'],['Completed','Completed'],['Rejected','Rejected'],['Cancelled','Cancelled']].map(([id,label])=>'<button type="button" data-mfg-status-tab="'+id+'" class="'+(S.statusFilter===id?'active':'')+'" aria-current="'+(S.statusFilter===id?'page':'false')+'">'+label+' <span class="gr-enterprise-tab-count">'+(id==='all'?all.length:all.filter(r=>moDisplayStatus(r)===id).length)+'</span></button>').join('')+'</nav>'+
   '<div class="gr-mfg-toolbar"><div class="gr-mfg-toolbar-start"><h3>Manufacturing Orders</h3></div>'+
  '<div class="gr-mfg-toolbar-end"><input data-mfg-search aria-label="Search manufacturing orders" placeholder="Search reference, product, source…" value="'+esc(S.search)+'">'+
  '<select data-mfg-status aria-label="Filter by state">'+selectOpts([['all','All states'],['Draft','Draft'],['Approved','Approved'],['In Production','In Production'],['Completed','Completed'],['Rejected','Rejected'],['Cancelled','Cancelled']],S.statusFilter)+'</select>'+
  '<span class="gr-mfg-count">'+rows.length+' / '+byCompany(S.rows).length+'</span>'+
  '<button type="button" class="gr-mfg-primary" data-mfg-new'+(access('create')?'':' disabled')+'>+ Create Manufacturing Order</button></div></div>'+
  '<div class="gr-mfg-tablewrap"><table class="gr-mfg-table"><thead><tr><th>Reference</th><th>Start</th><th>Product</th><th>Next Activity</th><th>Source</th><th>Component Status</th><th class="numeric">Quantity</th><th>State</th></tr></thead><tbody>'+
  (rows.length?rows.map(row=>{const d=row.payload||{},count=Array.isArray(d.components)?d.components.length:0;
  return '<tr data-mfg-open="'+row.id+'"><td><button class="gr-mfg-link" data-mfg-open="'+row.id+'">'+esc(ref(row))+'</button></td><td>'+esc(d.scheduled_at?new Date(d.scheduled_at).toLocaleDateString('en-IN'):'—')+'</td><td><b>'+esc(d.product_name||'—')+'</b><small>'+esc(d.product_code||'')+'</small></td>'+
   '<td><span class="gr-mfg-muted">'+esc(row.status==='Draft'?'Superior approval':moDisplayStatus(row)==='Approved'?'Start linked Work Orders':moDisplayStatus(row)==='In Production'?'Finish / QC / Receipt':'—')+'</span></td><td>'+esc(d.source||'—')+'</td><td><span class="'+(count?'gr-mfg-ready':'gr-mfg-muted')+'">'+(count?count+' components (not stock-checked)':'Not configured')+'</span></td>'+
   '<td class="numeric">'+esc(fmt(d.quantity))+' '+esc(d.uom||'nos')+'</td><td>'+pill(moDisplayStatus(row))+'</td></tr>'}).join(''):'<tr><td colspan="8" class="gr-mfg-empty">No manufacturing orders found. Select New to create a draft.</td></tr>')+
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
     '<td><select data-mfg-line="'+type+'" data-line-index="'+i+'" data-line-prop="uom">'+selectOpts([...UOMS.map(u=>[u,u])],l.uom||'nos')+'</select></td>'+
     '<td><input value="'+esc(l.note||'')+'" data-mfg-line="'+type+'" data-line-index="'+i+'" data-line-prop="note"></td>'+
     '<td><button type="button" class="gr-mfg-mini" data-mfg-remove="'+type+'" data-line-index="'+i+'" aria-label="Remove line">×</button></td></tr>').join(''):
     '<tr><td colspan="5" class="gr-mfg-empty">No '+(type==='components'?'components':'by-products')+' added.</td></tr>')+
   '</tbody></table></div><div class="gr-mfg-linebuttons"><button type="button" data-mfg-add="'+type+'">+ Add a line</button>'+(type==='components'?'<button type="button" data-mfg-catalog>Catalog</button>':'')+
   (type==='components'?'<button type="button" data-mfg-bom-components>Load validated BOM lines</button>':'')+'</div>';
  }

  return '';
 }
  function moWorkOrders(){
  const mo=S.selected,rows=mo?S.work.filter(w=>w.company_id===mo.company_id&&w.payload?.mo_id===mo.id):[];
  const title='<h3>Linked Work Orders</h3>';
  if(!mo)return title+'<p class="gr-mfg-muted">Save the MO as Draft first. Work Orders are planned from validated BOM levels after superior approval.</p>';
  if(mo.status==='Draft')return title+'<p class="gr-mfg-muted">Awaiting supervisor approval. After approval, the system creates the FG / SFG / IM Work Orders for this MO automatically.</p>';
  if(!rows.length)return title+'<p class="gr-mfg-muted">No linked Work Orders found. Report this MO for workflow reconciliation; do not create an unrelated WO.</p>';
  return title+'<p class="gr-mfg-muted">Each operation belongs to '+esc(ref(mo))+'. Work Orders run in dependency order after material checks.</p>'+
   '<div class="gr-mfg-tablewrap"><table class="gr-mfg-table"><thead><tr><th>Work Order</th><th>Product</th><th>Operation</th><th>Vendor / Work Centre</th><th>Qty</th><th>Level</th><th>Status</th></tr></thead><tbody>'+
   rows.slice().sort((a,b)=>Number(b.payload?.level||0)-Number(a.payload?.level||0)).map(w=>{
    const p=w.payload||{};
    return '<tr data-mfg-work-from-mo="'+esc(w.record_id)+'"><td><button type="button" class="gr-mfg-link" data-mfg-work-from-mo="'+esc(w.record_id)+'">'+esc(p.work_number||w.record_id)+'</button></td>'+
     '<td>'+esc(p.product_code||'—')+'</td><td>'+esc(p.operation||'Production')+'</td>'+
     '<td>'+esc(p.vendor||p.work_center||'In-house')+'</td><td>'+esc(fmt(p.quantity))+' '+esc(p.uom||'nos')+'</td><td>'+esc(p.level??0)+'</td><td>'+pill(p.status||'Pending')+'</td></tr>';
   }).join('')+'</tbody></table></div>';
 }
 function orderTabs(){
  const content=S.tab==='workorders'?moWorkOrders():
   S.tab==='misc'?'<div class="gr-mfg-grid">'+textArea('notes','Internal Notes')+input('source','Source (SO / reference)')+'</div>'+
    '<p class="gr-mfg-hint">MO is submitted for approval as a draft. No material is issued until authorised WO processing.</p>'
   :renderLines(S.tab);
  const visible=(S.selected&&S.selected.status!=='Draft'&&S.tab!=='workorders')
   ?content.replace(/<(input|select|textarea)\b/g,'<$1 disabled')
   :content;
  return '<nav class="gr-mfg-detail-tabs" role="tablist" aria-label="Manufacturing Order details">'+tabs.map(t=>
   '<button role="tab" type="button" data-mfg-tab="'+t+'" class="'+(S.tab===t?'active':'')+'" aria-selected="'+(S.tab===t)+'">'+esc(tabTitle[t])+'</button>').join('')+'</nav>'+
   '<section class="gr-mfg-tab-body">'+visible+'</section>';
 }
  function steps(status){
  const stages=['Draft','Approved','In Production','Completed'];
  const st=status==='Confirmed'?'Approved':status;
  const ix=Math.max(0,stages.indexOf(st));
  return '<div class="gr-mfg-stepper" aria-label="Manufacturing status">'+stages.map((step,i)=>
   '<span class="'+(st===step?'active':i<ix?'complete':'')+'">'+step+'</span>').join('')+'</div>';
 }
 function engineeringTree(){
  const d=S.draft||{},co=S.selected?.company_id||S.company;
  const revision=d.bom_revision||'Draft 0';
  const product=S.products.find(p=>p.company_id===co&&norm(p.code)===norm(d.product_code));
  const keys=[d.product_code,...(product?.sku_aliases||[])].filter(Boolean).map(norm);
  const all=S.boms.filter(x=>x.company_id===co&&
    (x.payload?.revision||'Draft 0')===revision);
  const root=keys.find(k=>all.some(x=>norm(x.payload?.parent_code)===k));
  const rows=[],visited=new Set(),problems=[];
  function walk(parent,depth,trail){
   if(depth>=12){problems.push('BOM depth limit exceeded at '+parent);return}
   for(const b of all.filter(x=>norm(x.payload?.parent_code)===norm(parent))
    .sort((a,b)=>String(a.payload?.child_code).localeCompare(String(b.payload?.child_code)))){
    const id=String(b.record_id);
    if(!visited.has(id)){rows.push({record:b,depth});visited.add(id)}
    const child=norm(b.payload?.child_code);
    if(trail.includes(child)){problems.push('Cycle at '+b.payload?.child_code);continue}
    walk(child,depth+1,[...trail,child]);
   }
  }
  if(root)walk(root,0,[root]);
  else problems.push('No BOM revision '+revision+' is linked to '+(d.product_code||'this product'));
  return {root,revision,rows,problems,pending:rows.filter(x=>x.record.payload?.needs_review===true||
    norm(x.record.payload?.status)!=='validated').length};
 }
 function engineeringPanel(review,canRelease){
  if(!S.engineeringOpen||!S.selected||S.selected.status!=='Draft')return '';
  const ready=review?.rows.length&&!review.problems.length;
  const lines=review.rows.map(({record,depth})=>{
    const p=record.payload||{},needs=p.needs_review||norm(p.status)!=='validated';
    const material=S.products.find(x=>x.company_id===record.company_id&&
      norm(x.code)===norm(p.child_code));
    return '<tr><td style="padding-left:'+(12+Math.min(depth,10)*18)+'px">'+esc(p.parent_code)+' → <b>'+esc(p.child_code)+'</b></td>'+
     '<td>'+esc(material?.name||'—')+'</td><td>'+esc(p.qty)+' '+esc(p.uom||'')+'</td>'+
     '<td>'+esc(p.revision||'Draft 0')+'</td><td>'+
     '<span class="'+(needs?'gr-mfg-muted':'gr-mfg-ready')+'">'+(needs?'Review pending':'Released')+'</span></td></tr>';
  });
  return '<section class="gr-mfg-engineering-review" aria-label="Engineering BOM review">'+
   '<div class="gr-mfg-engineering-head"><div><h3>Engineering BOM Review · '+esc(review.root||S.draft?.product_code)+'</h3>'+
   '<p class="gr-mfg-muted">Check all FG → SFG → IM → RM quantities, unit of measure, material identity and revision. This technical release is separate from MO approval and does not post stock.</p></div>'+
   '<button type="button" class="gr-mfg-outline" data-mfg-engineering-close>Close Review</button></div>'+
   '<div class="gr-mfg-engineering-stats"><strong>'+review.rows.length+'</strong> BOM connections · <strong>'+review.pending+'</strong> pending · Revision '+esc(review.revision)+'</div>'+
   (review.problems.length?'<div class="gr-mfg-alert" role="alert">'+esc(review.problems.join('; '))+'</div>':'')+
   '<div class="gr-mfg-tablewrap"><table class="gr-mfg-table"><thead><tr><th>Parent → Component</th><th>Material</th><th>Qty per parent / UOM</th><th>Revision</th><th>Engineering status</th></tr></thead><tbody>'+
   (lines.join('')||'<tr><td colspan="5">No BOM lines found</td></tr>')+
   '</tbody></table></div>'+
   (canRelease&&ready&&review.pending?'<form data-mfg-bom-engineering class="gr-mfg-engineering-form">'+
     '<label class="gr-mfg-field"><span>Engineering verification note (required)</span>'+
     '<textarea rows="2" name="engineering_note" minlength="12" required placeholder="Record which drawing, specification or approved BOM source was checked"></textarea></label>'+
     '<label class="gr-mfg-engineering-attest"><input type="checkbox" name="attested" value="yes" required> I have personally verified all '+review.rows.length+' displayed BOM connections, quantities, units and hierarchy against approved engineering specifications.</label>'+
     '<button type="submit" class="gr-mfg-primary">Release '+review.pending+' Pending BOM Connections</button>'+
     '</form>':review.pending?'<p class="gr-mfg-muted">Engineering release requires an authorised Stock Approver. The MO creator cannot self-review unless Admin.</p>':
       '<p class="gr-mfg-ready">All BOM lines are released. Close this review and select Approve MO.</p>')+
   '</section>';
 }
 function orderDetail(){
  const d=S.draft||blank(),existing=!!S.selected,stage=S.selected?.status||'Draft',readOnly=stage!=='Draft'||!access(existing?'edit':'create');
  const company=S.selected?.company_id||S.company;
  const choices=byCompany(S.products).filter(x=>x.company_id===company);
  const selectedProduct=S.products.find(x=>x.company_id===company&&x.code===d.product_code);
  const bomCodes=[d.product_code,...(selectedProduct?.sku_aliases||[])].map(norm);
  const boms=byCompany(S.boms).filter(x=>x.company_id===company&&bomCodes.includes(norm(x.payload?.parent_code)));
  const revisions=[...new Set(boms.map(x=>x.payload?.revision||'Draft 0'))];
  const linked=existing?S.work.filter(w=>w.company_id===company&&w.payload?.mo_id===S.selected.id):[];
  const derivedStage=stage==='Confirmed'?
    linked.length&&linked.every(w=>['Done','Completed'].includes(w.payload?.status))?'Completed':
    linked.some(w=>['In Progress','At Vendor','Done','Completed'].includes(w.payload?.status))?'In Production':'Approved':stage;
  const isAdmin=S.ctx.role==='Admin';
  const canReview=existing&&stage==='Draft'&&S.ctx.can('stock','approve')&&(isAdmin||S.selected.created_by!==S.ctx.userId);
  const eng=existing&&stage==='Draft'?engineeringTree():null;
  const statusInfo=stage==='Cancelled'?(d.review_result==='Rejected'?' · Rejected':' · Cancelled'):'';
  const creator=S.users.find(u=>u.id===S.selected?.created_by||u.id===d.created_by);
  const createdBy=creator?.full_name||creator?.username||d.created_by_name||S.selected?.created_by||d.created_by||'Not recorded';
  return '<div class="gr-mfg-detail-header"><div class="gr-mfg-document-nav">'+
    '<button type="button" class="gr-mfg-primary" data-mfg-new'+(access('create')?'':' disabled')+'>New</button>'+
    '<div class="gr-mfg-breadcrumb"><span>Manufacturing Orders</span><strong>'+esc(existing?ref(S.selected):'New')+'</strong></div>'+
    '<button class="gr-mfg-close" type="button" data-mfg-back aria-label="Back to Manufacturing Orders">×</button></div>'+
    (existing?'<button type="button" class="gr-mfg-outline" data-mfg-audit>◷ Activities</button>':'')+'<button type="button" class="gr-mfg-outline" data-mfg-back>☰ Overview</button></div>'+
   '<div class="gr-mfg-statusrow"><div class="gr-mfg-save-actions">'+
   (stage==='Draft'?
     '<button type="button" class="gr-mfg-outline" data-mfg-save'+(readOnly?' disabled':'')+'>'+(existing?'Save Draft':'Create MO · Save Draft')+'</button>'+
     (existing&&eng?.rows.length?'<button type="button" class="gr-mfg-outline" data-mfg-engineering-toggle>'+((eng.pending||0)>0?'Review BOM ('+eng.pending+' pending)':'BOM Released')+'</button>':'')+
     (canReview?'<button type="button" class="gr-mfg-primary" data-mfg-review="approve">Approve MO</button><button type="button" class="gr-mfg-outline" data-mfg-review="reject">Reject</button>':
      existing?'<span class="gr-mfg-muted">Awaiting superior approval</span>':'')+
     (existing&&access('edit')?'<button type="button" class="gr-mfg-outline" data-mfg-cancel>Cancel</button>':'')
    :'<span>'+pill(derivedStage)+'</span>')+
   '</div>'+steps(derivedStage)+'<small>'+esc(statusInfo)+'</small></div>'+
   (eng?engineeringPanel(eng,canReview):'')+
   (existing&&window.GreenRichMOReference?window.GreenRichMOReference.render(S.selected,{
     products:S.products,materials:S.materials,boms:S.boms,balances:S.prodBalances,
     work:S.work,users:S.users,activities:S.moActivities,editOpen:S.moEditOpen,
     routes:S.draft?.work_routes||{},vendors:S.vendors,
     canEdit:S.selected.status==='Draft'&&access('edit')
   }):'')+
   (!existing||S.moEditOpen?'<div class="gr-mfg-detail-grid gr-mfg-mo-editor"><div class="gr-mfg-document">'+
   '<header class="gr-mfg-document-title"><span class="gr-mfg-star">☆</span><h2>'+esc(existing?ref(S.selected):'New')+'</h2></header>'+ (existing?'<p class="gr-mfg-muted">Created on: '+esc(S.selected.created_at?new Date(S.selected.created_at).toLocaleString('en-IN'):'Not recorded')+' · Created by: '+esc(createdBy)+
      (d.approved_by?' · Approved by: '+esc(S.users.find(u=>u.id===d.approved_by)?.full_name||S.users.find(u=>u.id===d.approved_by)?.username||d.approved_by)+
        ' · Approved on: '+esc(d.approved_at?new Date(d.approved_at).toLocaleString('en-IN'):'Not recorded'):'')+
      '</p>':'')+
   (eng?.pending?'<p class="gr-mfg-hint" role="alert">Engineering approval pending on '+eng.pending+' BOM connections. Select Review BOM, verify each quantity and unit, and release the BOM before approving this MO.</p>':'')+
   '<div class="gr-mfg-grid">'+
   '<label class="gr-mfg-field"><span>Source Sales Order</span><select data-mo-field="source_sale_id"'+(readOnly?' disabled':'')+'>'+saleOptions()+'</select><small>Live CRM source · select an SO to fill product and quantity.</small></label>'+
   '<label class="gr-mfg-field"><span>Product <sup>*</sup></span><select data-mo-field="product_code"'+(readOnly?' disabled':'')+'>'+productOptions(company,d.product_code,true)+'</select></label>'+
   input('scheduled_at','Scheduled Date','datetime-local',(readOnly?'disabled':''))+
   '<label class="gr-mfg-field"><span>Bill of Material</span><select data-mo-field="bom_revision"'+(readOnly?' disabled':'')+'>'+selectOpts([['','Select BOM revision…'],...revisions.map(x=>[x,x])],d.bom_revision)+'</select></label>'+
   '<label class="gr-mfg-field"><span>Responsible</span><select data-mo-field="responsible_id" aria-label="Responsible CRM user"'+(readOnly?' disabled':'')+'>'+employeeOptions(d.responsible_id,d.responsible)+'</select></label>'+
   input('quantity','Quantity to Produce','number','min="0.000001" step="any" required '+(readOnly?'disabled':''))+
   '<label class="gr-mfg-field"><span>UOM</span><select data-mo-field="uom"'+(readOnly?' disabled':'')+'>'+selectOpts([...UOMS.map(u=>[u,u])],d.uom||'nos')+'</select></label>'+
   '</div>'+
   '<div class="gr-mfg-info">Source: '+esc(d.source||'Not linked')+' · '+(boms.some(b=>b.payload?.needs_review)?'BOM mapping needs verification':'BOM lines: '+boms.length)+'</div>'+
   '<div class="gr-mfg-edit-zone">'+orderTabs()+'</div>'+
   '</div></div>':'');
 }
 // Resolve a single Inventory product within its legal company; SKU aliases
 // only bridge verified product/BOM mappings, never merge two masters.
 function matchInventorySource(src){
  if(!src||!S.ctx.companies.includes(src.company)||!src.code)return null;
  const direct=S.products.filter(p=>p.company_id===src.company&&norm(p.code)===norm(src.code));
  const aliases=Array.isArray(src.aliases)?src.aliases:[];
  const matched=S.products.filter(p=>p.company_id===src.company&&aliases.some(a=>norm(a)===norm(p.code)));
  const candidates=[...direct,...matched.filter(p=>!direct.includes(p))];
  const countBOM=p=>S.boms.filter(b=>b.company_id===p.company_id&&
   [p.code,...(p.sku_aliases||[])].some(code=>norm(code)===norm(b.payload?.parent_code))).length;
  return candidates.sort((a,b)=>countBOM(b)-countBOM(a))[0]||null;
 }
 function beginProductMO(src){
  const p=matchInventorySource(src);
  if(!p||p.stage==='RM')throw Error('This Inventory product is not configured for Manufacturing. Open its Material and BOM settings.');
  if(!access('create'))throw Error('Manufacturing Create permission is required.');
  S.company=src.company;S.section='orders';S.screen='detail';S.selected=null;S.selectedWork=null;
  S.tab='components';S.problem='';
  S.draft={...blank(),product_code:p.code,product_name:p.name,uom:p.uom||'nos',
   quantity:String(Number(src.quantity)>0?src.quantity:1),
   source:'Inventory · '+String(src.code),source_inventory_id:src.id||'',source_inventory_origin:src.origin||'',
   responsible:S.ctx.userName||'',responsible_id:S.ctx.userId||''};
  const edges=S.boms.filter(b=>b.company_id===p.company_id&&
   [p.code,...(p.sku_aliases||[])].some(code=>norm(code)===norm(b.payload?.parent_code)));
  const rev=[...new Set(edges.map(e=>e.payload?.revision||'Draft 0'))];
  if(edges.length&&rev.length===1)addBOM();
  else if(edges.length&&rev.length>1)S.problem='Select the BOM revision, then use Load BOM Components.';
  else S.problem='No BOM components are mapped to this product. Configure and validate a Bill of Materials before confirming production.';
 }
 function workReadiness(record){
  const p=record.payload||{},co=record.company_id,mo=S.rows.find(x=>x.id===p.mo_id&&x.company_id===co);
  const components=Array.isArray(p.components)?p.components:[];
  const linked=S.work.filter(w=>w.company_id===co&&w.payload?.mo_id===p.mo_id&&w.record_id!==record.record_id);
  const checks=components.map(c=>{
   const code=String(c.code||c.product_code||''),required=Number(c.quantity??c.qty??0);
   const upstream=linked.filter(w=>norm(w.payload?.product_code)===norm(code)||norm(w.payload?.bom_code)===norm(code));
   const waiting=upstream.filter(w=>!['Done','Completed'].includes(w.payload?.status));
   const item=S.materials.find(r=>r.company_id===co&&
    (norm(r.record_id)===norm(code)||norm(r.payload?.code)===norm(code)));
   const bal=item?S.prodBalances?.find(b=>b.company_id===co&&b.material_id===item.record_id):null;
   const available=bal?Number(bal.quantity):null;
   const stage=item?.payload?.material_type||item?.payload?.type||'Unknown';
   const shortage=available===null?null:Math.max(0,required-available);
   return {code,required,stage,available,shortage,waiting,unit:c.uom||item?.payload?.uom||'nos',materialId:item?.record_id};
  });
  const approved=mo?.status==='Confirmed',dependencies=checks.flatMap(c=>c.waiting),
   unknown=checks.filter(c=>c.available===null&&c.waiting.length===0),
   short=checks.filter(c=>c.shortage>0&&c.waiting.length===0);
  let stage,next;
  if(!mo){stage='Unlinked / legacy Work Order';next='This record has no approved parent MO. Do not post stock until the original source is reconciled.'}
  else if(mo.status==='Cancelled'){stage='Blocked';next='Parent MO was cancelled. Work must not start.'}
  else if(!approved){stage='Awaiting approval';next='The Production Manager or authorised superior must approve '+ref(mo)+' before work can start.'}
  else if(['Done','Completed'].includes(p.status)){stage='Completed';next='The Work Order is completed. Review its production receipt and Quality records.'}
  else if(p.status==='In Progress'){stage='In Production';next='Record the completed quantity, QC checks and scrap in the authorised production posting flow.'}
  else if(p.status==='At Vendor'){stage='At Vendor';next='Receive finished goods against the job-work challan; record material used, scrap and vendor balance.'}
  else if(dependencies.length){stage='Waiting for sub-assemblies';next='Complete '+[...new Set(dependencies.map(w=>w.payload?.work_number||w.record_id))].join(', ')+' first.'}
  else if(short.length||unknown.length){stage='Waiting for materials';next='Reconcile missing physical balances and raise approved purchase requisitions for actual raw-material shortages.'}
  else{stage='Ready for controlled issue';next='All components show available in the production ledger. Issue stock only through an authorised manufacturing/Job Work transaction.'}
  return {stage,next,checks,short,unknown,mo,approved};
 }
 function workDetail(){
  const record=byCompany(S.work).find(x=>x.record_id===S.selectedWork);
  if(!record)return '<div class="gr-mfg-empty">Work Order not found in this company.</div>';
  const p=record.payload||{},reference=p.work_order_no||p.work_order_ref||p.work_number||record.record_id;
  const author=S.users.find(u=>u.id===(p.created_by||record.created_by));
  const result=workReadiness(record);
  const fields=[['Created On',p.created_at||record.created_at||'Not recorded'],
   ['Created By',author?.full_name||author?.username||p.created_by_name||p.created_by||record.created_by||'Not recorded'],
   ['Product',p.product_name||p.product_code||p.material_code||'—'],
   ['Operation',p.operation||'—'],['BOM Revision',p.bom_revision||'—'],
   ['Quantity',(p.quantity??p.planned_qty??p.qty??'—')+' '+(p.uom||'nos')],
   ['Work Centre / Vendor',p.vendor||p.work_center||p.routing?.vendor||p.routing?.work_center||'—'],
   ['Route',p.route==='sub'?'Subcontracting':p.route==='kit'?'Kit':'In-house / Manufacture'],
   ['Responsible',p.responsible||p.operator||'—'],
   ['Scheduled Date',p.scheduled_date||p.scheduled_at||'—'],
   ['Work Order Status',p.status||'Pending'],['Readiness',result.stage],
   ['Manufacturing Order',result.mo?ref(result.mo):p.mo_ref||'No linked MO'],
   ['BOM Level',p.level??'—']];
  return '<div class="gr-mfg-detail-header"><div class="gr-mfg-document-nav"><button type="button" class="gr-mfg-outline" data-mfg-work-back>‹ '+(S.workParentMo?'Manufacturing Order':'Work Orders')+'</button><strong>'+esc(reference)+'</strong></div>'+
   '<button type="button" class="gr-mfg-outline" data-mfg-work-audit>◷ Activities</button></div>'+
   '<h2>'+esc(reference)+'</h2><div class="gr-mfg-work-detail">'+fields.map(([k,v])=>'<div class="gr-mfg-work-detail-field"><span>'+esc(k)+'</span><strong>'+esc(v)+'</strong></div>').join('')+'</div>'+
   '<div class="gr-mfg-hint" role="status"><b>Next Step: '+esc(result.stage)+'</b><p>'+esc(result.next)+'</p>'+
     (result.approved&&result.short.some(x=>x.stage==='RM')&&S.ctx.can('purchase','create')?
      '<button type="button" class="gr-mfg-outline" data-mfg-open-purchase-pr>Open Requisitions for Raw Material Shortages</button>':'')+
     (result.mo?'<button type="button" class="gr-mfg-outline" data-mfg-linked-parent>View Parent MO</button>':'')+
   '</div>'+
   '<h3>Component Readiness · Production Ledger</h3>'+
   '<p class="gr-mfg-muted">Authoritative production ledger balances are separate from verified physical warehouse counts; unknown amounts are not treated as zero. No stock is issued from this read-only readiness panel.</p>'+
   rowsHtml(['Component','Type','To Consume','Available','Shortage','Dependency','Purchase Request'],result.checks.map(c=>{
    const existing=S.requisitions.find(r=>r.company_id===record.company_id&&r.payload?.source_work_order_id===record.record_id&&norm(r.payload?.material_code)===norm(c.code)&&!['cancelled','rejected'].includes(norm(r.payload?.status)));
    const permitted=result.approved&&c.stage==='RM'&&c.materialId&&c.shortage>0&&!c.waiting.length&&S.ctx.can('purchase','create');
    const button=existing?'<button type="button" class="gr-mfg-link" data-mfg-purchase-open="pr" data-mfg-record-id="'+esc(existing.record_id)+'" data-mfg-record-company="'+esc(existing.company_id)+'">'+esc(existing.payload?.order_ref||'View PR')+'</button>':
     permitted?'<button type="button" class="gr-mfg-outline" data-mfg-shortage-pr="'+esc(c.code)+'" data-mfg-shortage-wo="'+esc(record.record_id)+'" data-mfg-shortage-company="'+esc(record.company_id)+'">Create PO Request</button>':
     c.shortage===null?'Reconcile stock':c.waiting.length?'Await upstream WO':c.shortage<=0?'Not required':'Permission or approval required';
    return [esc(c.code),esc(c.stage),esc(fmt(c.required)+' '+c.unit),esc(c.available===null?'Not reconciled':fmt(c.available)+' '+c.unit),c.shortage===null?'—':esc(fmt(c.shortage)+' '+c.unit),esc(c.waiting.map(w=>w.payload?.work_number||w.record_id).join(', ')||'—'),button];
   }),
    'No BOM components recorded.')+
   '<p class="gr-mfg-muted">Existing Job Work, Production and QC services control physical stock movements; WO completion is not inferred from a planning click.</p>';
 }
 function workList(){
  const allWork=byCompany(S.work);
  const workView=S.workStatusFilter||'all';
  const statusMatch=(x,mode)=>mode==='all'||(mode==='pending'?/draft|pending|confirm/i.test(x.payload?.status||'Draft'):mode==='progress'?/progress|started/i.test(x.payload?.status||''):mode==='complete'?/done|complete/i.test(x.payload?.status||''):false);
  const list=allWork.filter(x=>statusMatch(x,workView));
  const workMetrics=[['All Work Orders',allWork.length],['In Progress',allWork.filter(r=>/progress|started/i.test(r.payload?.status||'')).length],['Completed',allWork.filter(r=>/done|complete/i.test(r.payload?.status||'')).length],['Pending',allWork.filter(r=>/draft|pending|confirm/i.test(r.payload?.status||'Draft')).length]];
  return '<div class="gr-enterprise-kpis">'+workMetrics.map(([name,value])=>'<article class="gr-enterprise-kpi"><small>'+esc(name)+'</small><strong>'+esc(value)+'</strong></article>').join('')+'</div>'+
   '<nav class="gr-enterprise-status-tabs" aria-label="Work order status">'+[['all','All Work Orders'],['pending','Pending'],['progress','In Progress'],['complete','Completed']].map(([id,label])=>'<button type="button" data-mfg-work-status-tab="'+id+'" class="'+(workView===id?'active':'')+'" aria-current="'+(workView===id?'page':'false')+'">'+label+' <span class="gr-enterprise-tab-count">'+allWork.filter(x=>statusMatch(x,id)).length+'</span></button>').join('')+'</nav>'+
   '<div class="gr-mfg-toolbar"><div><h3>Work Orders</h3><p class="gr-mfg-muted">Linked production operations (existing records)</p></div></div>'+
   '<div class="gr-mfg-tablewrap"><table class="gr-mfg-table"><thead><tr><th>Reference</th><th>Operation</th><th>Product</th><th>Work Centre / Vendor</th><th>Quantity</th><th>Status</th></tr></thead><tbody>'+
  (list.length?list.map(r=>{const p=r.payload||{};return '<tr data-mfg-work-open="'+esc(r.record_id)+'"><td><button type="button" class="gr-mfg-link" data-mfg-work-open="'+esc(r.record_id)+'">'+esc(p.work_order_no||p.work_order_ref||p.work_number||r.record_id)+'</button></td><td>'+esc(p.operation||'—')+'</td><td>'+esc(p.product_code||p.material_code||'—')+'</td><td>'+esc(p.vendor||p.work_center||p.routing?.vendor||p.routing?.work_center||'—')+'</td><td>'+esc(p.quantity??p.planned_qty??p.qty??'—')+' '+esc(p.uom||'nos')+'</td><td>'+pill(p.status||'Draft')+'</td></tr>'}).join(''):
   '<tr><td colspan="6" class="gr-mfg-empty">No Work Orders recorded. This section is ready for the next manufacturing workflow instructions.</td></tr>')+
   '</tbody></table></div>';
 }
 function scrapList(){
  const records=(S.scrapEntries||[]).filter(x=>inScope(x));
  const h='<div class="gr-mfg-toolbar"><div><h3>Scrap & Wastage</h3><p class="gr-mfg-muted">Live production ledger · read-only. No physical stock adjustments here.</p></div></div>';
  if(S.selectedScrap!==null){const x=records[S.selectedScrap];if(!x)return '<button type="button" data-mfg-scrap-back>← Scrap</button><p>Record no longer available.</p>';return '<button type="button" class="gr-mfg-outline" data-mfg-scrap-back>← Scrap & Wastage</button><h2>'+esc(x.reference||x.movement||'Scrap entry')+'</h2><div class="gr-mfg-work-detail">'+[['Date',x.created_at],['Material ID',x.material_id],['Product ID',x.product_id],['Reference',x.reference],['Movement',x.movement],['Quantity',x.quantity],['Company',labelCo(x.company_id)]].map(([key,value])=>'<div class="gr-mfg-work-detail-field"><span>'+esc(key)+'</span><strong>'+esc(value??'—')+'</strong></div>').join('')+'</div>'}
  if(S.scrapEntries===null)return h+'<div class="gr-mfg-empty">Production ledger not accessible for this user.</div>';
  return h+'<div class="gr-mfg-tablewrap"><table class="gr-mfg-table"><thead><tr><th>Date</th><th>Material / Product</th><th>Reference</th><th>Movement</th><th>Quantity</th></tr></thead><tbody>'+
   (records.length?records.map((x,i)=>'<tr><td>'+ '<button type="button" class="gr-mfg-link" data-mfg-scrap-open="'+i+'">'+esc(x.created_at?new Date(x.created_at).toLocaleDateString('en-IN'):'—')+'</button></td><td>'+esc(x.material_id||x.product_id||'—')+'</td><td>'+esc(x.reference||'—')+'</td><td>'+esc(x.movement||'—')+'</td><td>'+fmt(x.quantity)+'</td></tr>').join(''):'<tr><td colspan="5" class="gr-mfg-empty">No recorded scrap or wastage.</td></tr>')+'</tbody></table></div>';
 }
 function rowsHtml(head,rows,empty){
  return '<div class="gr-mfg-tablewrap"><table class="gr-mfg-table"><thead><tr>'+head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
   (rows.length?rows.map(c=>'<tr>'+c.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+head.length+'" class="gr-mfg-empty">'+esc(empty||'No records found')+'</td></tr>')+'</tbody></table></div>';
 }
 // Manufacturing dashboard uses existing live company-scoped business records.
 // A source that is inaccessible is unknown (—), never silently zero.
 const actionable=v=>/draft|pending|needs[\s_-]*approval|awaiting[\s_-]*approval|to[\s_-]*approve/i.test(norm(v));
 const finalStatus=v=>/^(received|completed|done|delivered|cancelled|canceled|void|closed|rejected|returned|finished)$/i.test(norm(v));
 const overdueDate=d=>{if(!d)return false;const v=String(d).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(v)&&v<nowLocal().slice(0,10)};
 function overviewMetrics(data){
  const within=arr=>(arr||[]).filter(x=>data.company==='all'||x.company_id===data.company);
  const docs=within(data.docs),pos=docs.filter(x=>x.kind==='po'),jobs=docs.filter(x=>x.kind==='job'),
   mo=within(data.rows),wo=within(data.work),pr=within(data.requisitions),qc=within(data.qc);
  const openPo=d=>!finalStatus(d.status)&&!/^(cancelled|canceled|void|rejected)$/i.test(norm(d.status));
  const waitingPo=d=>openPo(d)&&!actionable(d.status)&&(/partly[\s_-]*received|approved|sent|awaiting[\s_-]*receipt/i.test(norm(d.status))||
   (d.payload?.lines||[]).some(l=>Number(l.quantity||l.qty||0)>Number(l.received||l.received_qty||0)));
  const atVendor=d=>/at[\s_-]*vendor|sent[\s_-]*to[\s_-]*vendor|issued[\s_-]*to[\s_-]*vendor/i.test(norm(d.status));
  const moShort=r=>r.payload?.material_shortage===true||r.payload?.shortage===true||
   /material[\s_-]*shortage|waiting[\s_-]*for[\s_-]*material/i.test(norm(r.payload?.component_status));
  const woShort=r=>r.payload?.material_shortage===true||r.payload?.shortage===true||
   /waiting[\s_-]*for[\s_-]*material|material[\s_-]*shortage/i.test(norm(r.payload?.status));
  const low=within(data.products).filter(p=>p.minStock!==null&&p.minStock>0&&p.available!==null&&p.available<p.minStock).length;
  const missingDocs=(data.overviewPartial||[]).includes('PO / GRN');
  const missingProductionBalances=(data.overviewPartial||[]).includes('Production balances');
  const openDispatch=data.dispatch===null?null:within(data.dispatch).filter(d=>!finalStatus(d.status)).length;
  const materialShort=mo.filter(r=>!finalStatus(r.status)&&moShort(r)).length+
   wo.filter(r=>!finalStatus(r.payload?.status)&&woShort(r)).length;
  return [
   ['POs to approve',missingDocs?null:pos.filter(d=>actionable(d.status)).length,'purchase','po','Purchase Orders awaiting approval'],
   ['Awaiting GRN',missingDocs?null:pos.filter(waitingPo).length,'purchase','po','Purchase Orders awaiting goods receipt'],
   ['MOs to approve',mo.filter(d=>actionable(d.status)).length,'orders','','Draft or pending Manufacturing Orders'],
   ['WOs waiting for material',wo.filter(woShort).length,'work','wo','Work Orders explicitly flagged for material shortage'],
   ['Jobs at vendors',missingDocs?null:jobs.filter(atVendor).length,'work','jw','Active jobs issued to vendors'],
   ['Overdue returns',missingDocs?null:jobs.filter(d=>atVendor(d)&&overdueDate(d.payload?.due_on||d.payload?.return_due||d.payload?.expected_return)).length,'work','jw','Vendor jobs past the planned return date'],
   ['PRs to approve',pr.filter(d=>actionable(d.payload?.status)).length,'purchase','pr','Purchase Requisitions awaiting approval'],
   ['Inspection pending',qc.filter(d=>actionable(d.payload?.status)||/pending[\s_-]*inspection|inspection[\s_-]*pending/i.test(norm(d.payload?.status))).length,'quality','ncr','Quality records awaiting inspection'],
   ['Overdue POs',missingDocs?null:pos.filter(d=>openPo(d)&&!actionable(d.status)&&overdueDate(d.payload?.delivery_date||d.payload?.due_date||d.payload?.expected_date)).length,'purchase','po','Open Purchase Orders past their delivery date'],
   ['Dispatches open',openDispatch,'dispatch','','Not yet delivered or cancelled dispatch records'],
   ['Low stock alerts',missingProductionBalances?null:low,'inventory','','Items below configured minimum stock, where balances are known'],
   ['Material shortages',materialShort,'work','wo','Manufacturing and Work Orders explicitly flagged as short of material']
  ];
 }
 function overviewView(){
  const metrics=overviewMetrics(S);
  const card=([label,count,section,sub,explain])=>
   '<button type="button" class="gr-mfg-overview-card'+(count===null?' gr-mfg-overview-unavailable':'')+
   (typeof count==='number'&&count>0?' gr-mfg-overview-has-items':'')+'" data-mfg-overview="'+esc(section)+'"'+
   (sub?' data-mfg-overview-sub="'+esc(sub)+'"':'')+
   ' title="'+esc(explain)+'" aria-label="'+esc(label+': '+(count===null?'Data not available':fmt(count))+'. Open related records')+'">'+
   '<small>'+esc(label)+'</small><strong>'+esc(count===null?'—':fmt(count))+'</strong>'+
   '<span class="gr-mfg-overview-arrow" aria-hidden="true">›</span></button>';
  return '<section class="gr-mfg-overview-page" aria-label="Manufacturing overview dashboard">'+
   '<div class="gr-mfg-overview-head"><div><h3>Manufacturing Overview</h3>'+
   '<p>Live operational summary across manufacturing, purchase, job work, quality and dispatch.</p></div>'+
   '<span class="gr-mfg-overview-scope">'+esc(S.company==='all'?'All assigned companies':labelCo(S.company))+'</span></div>'+
   '<div class="gr-mfg-overview-metrics">'+metrics.map(card).join('')+'</div>'+
   '<div class="gr-mfg-overview-actions">'+
   '<button type="button" class="gr-mfg-primary" data-mfg-overview-new-po'+(S.ctx.can('purchase','create')?'':' disabled')+'>+ New PO</button>'+
   '<button type="button" class="gr-mfg-outline" data-mfg-overview-products>Products</button>'+
   '<button type="button" class="gr-mfg-outline" data-mfg-overview-new-mo'+(access('create')?'':' disabled')+'>+ New MO</button></div>'+
   (S.overviewPartial.length?'<p class="gr-mfg-overview-source-note">Some sources are not accessible: '+esc(S.overviewPartial.join(', '))+'. Their totals may be incomplete or unavailable.</p>':'')+
   '<p class="gr-mfg-overview-source-note">Counts reflect live records and available stock sources only. Low stock uses configured minimum levels; material shortages count explicitly flagged orders. Click a card to inspect records.</p>'+
   '</section>';
 }
 function purchaseView(){
  if(S.purchaseDetail)return purchaseRecordDetail();
  const v=S.sub.purchase;
  if(v==='po')return '<div data-mfg-production-tab="purchase_order">Loading live Purchase Orders…</div>';
  if(v==='pr'){
   const raw=S.products.filter(x=>inScope(x.company_id)&&x.stage==='RM');
   const form=S.ctx.can('purchase','create')?'<form data-mfg-pr-create class="gr-mfg-pr-form"><h4>New Requisition</h4><div class="gr-mfg-pr-fields">'+
    '<label>Raw material <select name="item" required><option value="">Select material…</option>'+raw.map(p=>'<option value="'+esc(p.company_id+'|'+p.code)+'">'+esc(p.code+' · '+p.name+' ('+p.uom+')')+'</option>').join('')+'</select></label>'+
    '<label>Quantity <input type="number" name="quantity" step="any" min="0.000001" required></label>'+
    '<label>Required date <input type="date" name="needed_by"></label>'+
    '<label>Source / SO reference <input name="source" placeholder="SO or MRP"></label>'+
    '<label>Reason <input name="reason" placeholder="Material shortage"></label>'+
    '<button class="gr-mfg-primary" type="submit">Create Requisition</button></div></form>':'';
   return '<h3>Requisitions</h3>'+form+
    rowsHtml(['Reference','Material','Quantity','UOM','Source','Needed by','Status'],byCompany(S.requisitions).map(r=>{
     const p=r.payload||{};return ['<button type="button" class="gr-mfg-link" data-mfg-purchase-open="pr" data-mfg-record-id="'+esc(r.record_id)+'" data-mfg-record-company="'+esc(r.company_id)+'">'+esc(p.order_ref||r.record_id)+'</button>',esc(p.material_code||p.product_code||'—'),esc(p.quantity??'—'),esc(p.uom||'—'),esc(p.source||'—'),esc(p.needed_by||'—'),pill(p.status||'Draft')];
    }),'No purchase requisitions recorded.');
  }
  return '<h3>Receipts (GRN)</h3>'+rowsHtml(['GRN','PO reference','Received','Lines','Status'],byCompany(S.docs).filter(d=>d.kind==='receipt').map(d=>{
   const p=d.payload||{};return ['<button type="button" class="gr-mfg-link" data-mfg-purchase-open="grn" data-mfg-record-id="'+esc(d.id)+'" data-mfg-record-company="'+esc(d.company_id)+'">'+esc(d.number||'—')+'</button>',esc(p.po_number||'—'),esc(d.created_at?new Date(d.created_at).toLocaleDateString('en-IN'):'—'),esc((p.lines||[]).length),pill(d.status)];
  }),'No GRN records. Open Purchase Orders to receive approved supplies.');
 }
 function purchaseRecordDetail(){
  const selection=S.purchaseDetail;
  const record=selection?.kind==='pr'?S.requisitions.find(x=>x.record_id===selection.id&&x.company_id===selection.company):
    S.docs.find(x=>x.id===selection.id&&x.company_id===selection.company&&x.kind==='receipt');
  if(!record)return '<p class="gr-mfg-empty">This purchase record is unavailable.</p><button type="button" data-mfg-purchase-back>← Back</button>';
  const p=record.payload||{},isPr=selection.kind==='pr',id=isPr?record.record_id:record.id;
  const reference=isPr?(p.order_ref||id):(record.number||id);
  const actor=p.created_by_name||p.created_by||record.created_by_name||record.created_by||'Not recorded';
  const created=p.created_at||record.created_at;
  const fields=isPr?[
   ['Material',p.material_code||p.product_code],['Quantity',(p.quantity??'—')+' '+(p.uom||'')],
   ['Source',p.source],['MO',p.source_mo_id],['WO',p.source_work_order_id],['Preferred Vendor',p.preferred_vendor||'Not configured'],['Needed By',p.needed_by],['Reason',p.reason],['Status',p.status||'Draft']
  ]:[
   ['Purchase Order',p.po_number||p.po_reference],['Vendor',p.vendor?.name||p.vendor_name],
   ['Received At',p.received_at||created],['Status',record.status],['Lines',Array.isArray(p.lines)?p.lines.length:'—']
  ];
  return '<div class="gr-mfg-detail-header"><button type="button" class="gr-mfg-outline" data-mfg-purchase-back>← '+(isPr?'Requisitions':'Receipts (GRN)')+'</button>'+
   '<button type="button" class="gr-mfg-outline" data-mfg-purchase-audit>◷ Activities</button></div>'+
   '<h2>'+esc(reference)+'</h2><div class="gr-mfg-work-detail">'+
   [['Company',labelCo(record.company_id)],['Created On',created?new Date(created).toLocaleString('en-IN'):'Not recorded'],['Created By',actor],...fields]
    .map(([label,value])=>'<div class="gr-mfg-work-detail-field"><span>'+esc(label)+'</span><strong>'+esc(value??'—')+'</strong></div>').join('')+'</div>'+
   (!isPr&&Array.isArray(p.lines)?'<h3>Received Items</h3>'+rowsHtml(['Material','Quantity','Unit'],p.lines.map(l=>[esc(l.code||l.material_code||l.product_code||'—'),esc(l.quantity??l.qty??'—'),esc(l.uom||'—')])):'');
 }
 function qualityView(){
  return S.sub.quality==='scrap'?scrapList():'<div data-mfg-production-tab="quality">Loading live Quality Check…</div>';
 }
 function vendorsView(){
  if(S.selectedVendor){const record=byCompany(S.vendors).find(v=>v.record_id===S.selectedVendor.id&&v.company_id===S.selectedVendor.company);if(!record)return '<button type="button" data-mfg-vendor-back>← Vendors</button><p>Vendor unavailable.</p>';const p=record.payload||{};return '<button type="button" class="gr-mfg-outline" data-mfg-vendor-back>← Vendors</button><h2>'+esc(p.name||record.record_id)+'</h2><div class="gr-mfg-work-detail">'+[['Company',labelCo(record.company_id)],['Role',p.category||p.source],['Contact',p.contact_person],['Phone',p.phone||p.mobile],['Email',p.email],['Address',p.address],['Created On',p.created_at||record.created_at],['Created By',p.created_by_name||p.created_by],['Notes',p.notes]].map(([key,value])=>'<div class="gr-mfg-work-detail-field"><span>'+esc(key)+'</span><strong>'+esc(value??'Not recorded')+'</strong></div>').join('')+'</div>'}
  const jobs=byCompany(S.docs).filter(d=>d.kind==='job'&&!['completed','closed','cancelled'].includes(norm(d.status)));
  return '<h3>Vendors</h3>'+rowsHtml(['Vendor','Company','Role','Open jobs','Material balance','Notes'],byCompany(S.vendors).map(v=>{
   const p=v.payload||{},name=p.name||v.record_id,matching=jobs.filter(j=>norm(j.payload?.vendor?.name)===norm(name));
   return ['<button type="button" class="gr-mfg-link" data-mfg-vendor-open="'+esc(v.record_id)+'" data-mfg-record-company="'+esc(v.company_id)+'">'+esc(name)+'</button>',esc(labelCo(v.company_id)),esc(p.category||p.source||'Vendor'),fmt(matching.length),
    esc(matching.map(j=>fmt(j.payload?.remaining||0)+' '+(j.payload?.material?.uom||'')).join(', ')||'—'),esc(p.notes||'—')];
  }),'No vendors recorded in Vendor Master.');
 }
 const detailStorageKey=()=>`gr-one-mfg-view:${S.ctx?.userId||'anonymous'}:${S.ctx?.workspace||'manufacturing'}:${S.ctx?.scope||S.company}`;
 function saveDetailLocation(){
  if(!S.persistenceReady||S.loading||!S.host?.isConnected)return;
  try{sessionStorage.setItem(detailStorageKey(),JSON.stringify({
   section:S.section,sub:S.sub,moId:S.screen==='detail'?S.selected?.id:null,
   workId:S.selectedWork||null,purchaseDetail:S.purchaseDetail||null,
   vendor:S.selectedVendor||null
  }))}catch{}
 }
 function restoreDetailLocation(){
  let saved;try{saved=JSON.parse(sessionStorage.getItem(detailStorageKey())||'null')}catch{return}
  if(!saved||typeof saved!=='object')return;
  if(S.ctx.workspace==='purchase')S.section='purchase';
  else if(sections.includes(saved.section))S.section=saved.section;
  if(saved.sub&&typeof saved.sub==='object'){
   for(const key of Object.keys(S.sub))if((SUBS[key]||[]).some(x=>x[0]===saved.sub[key]))S.sub[key]=saved.sub[key];
  }
  const mo=S.rows.find(x=>x.id===saved.moId&&inScope(x.company_id));
  if(S.section==='orders'&&mo){S.selected=mo;S.screen='detail';S.draft={...blank(),...(mo.payload||{})}}
  const work=S.work.find(x=>x.record_id===saved.workId&&inScope(x.company_id));
  if(S.section==='work'&&work)S.selectedWork=work.record_id;
  const pd=saved.purchaseDetail;
  if(S.section==='purchase'&&pd&&S.ctx.companies.includes(pd.company)&&
   (pd.kind==='pr'?S.requisitions.some(x=>x.record_id===pd.id&&x.company_id===pd.company):S.docs.some(x=>x.id===pd.id&&x.company_id===pd.company&&x.kind==='receipt')))S.purchaseDetail=pd;
  const v=saved.vendor;
  if(S.section==='vendors'&&v&&S.vendors.some(x=>x.record_id===v.id&&x.company_id===v.company&&inScope(x.company_id)))S.selectedVendor=v;
 }
 function draw(){
  if(!S.host)return;
  saveDetailLocation();
  S.host.innerHTML='<section class="gr-mfg">'+heading(S.ctx?.workspace==='purchase'?'Purchase Orders':'Manufacturing',S.ctx?.workspace==='purchase'?'Requisitions · Purchase Orders · Receipts (GRN)':'Overview · Manufacturing Orders · Work Orders · Quality · Vendors')+
   topNav()+subNav()+(S.problem?'<div role="alert" class="gr-mfg-alert">'+esc(S.problem)+'</div>':'')+
   (S.loading?'<div class="gr-mfg-loading">Loading manufacturing data…</div>':
    S.section==='overview'?overviewView():S.section==='purchase'?purchaseView():
    S.section==='orders'?(S.screen==='detail'?orderDetail():ordersList()):
    S.section==='work'?(S.sub.work==='jw'?'<div data-mfg-production-tab="job_work">Loading Job Work…</div>':S.selectedWork?workDetail():workList()):
    S.section==='quality'?qualityView():vendorsView())+'</section>';
  const live=S.host.querySelector('[data-mfg-production-tab]');
  if(live&&window.GreenRichProduction){
   const autoCreate=S.persistenceReady&&S.startNewPurchaseOrder&&live.dataset.mfgProductionTab==='purchase_order';
   if(autoCreate)S.startNewPurchaseOrder=false;
   void window.GreenRichProduction.render({root:live,db:S.ctx.db,tab:live.dataset.mfgProductionTab,
    scope:S.company,companies:S.ctx.companies,companyName:S.ctx.companyName,role:S.ctx.role||'Employee',
    autoCreate,initialProduct:autoCreate?S.ctx.initialPurchaseProduct||null:null,
    can:(module,action='view')=>S.ctx.can(module,action)})
     .catch(err=>{if(live.isConnected)live.textContent='Could not load authorized production records: '+err.message});
  }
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
 async function loadAllRows(makeQuery,pageSize=500){
  const rows=[];
  // Pagination ensures the product list is not silently cut at a default limit.
  for(let start=0;start<100000;start+=pageSize){
   const {data,error}=await makeQuery().range(start,start+pageSize-1);
   if(error)throw Error(error.message);
   rows.push(...(data||[]));
   if(!data||data.length<pageSize)break;
  }
  return rows;
 }
 async function load(){
  S.loading=true;S.problem='';draw();
  try{
   const db=S.ctx.db,cos=S.ctx.companies;
   const [mo,prodRows,opsRows,profiles]=await Promise.all([
    db.from('gr_manufacturing_orders').select('*').in('company_id',cos).order('created_at',{ascending:false}).limit(500),
    loadAllRows(()=>db.from('gr_crm_records').select('company_id,record_id,payload').eq('kind','products').in('company_id',cos)),
    loadAllRows(()=>db.from('gr_ops_records').select('company_id,kind,record_id,payload').in('company_id',cos).in('kind',['material','bom','work_order','vendor','requisition','qc'])),
    db.from('gr_profiles').select('id,full_name,username,active,company_ids').eq('active',true).limit(1000)
   ]);
   if(mo.error)throw Error('Manufacturing Orders: '+mo.error.message);
   const [sr,er,dr,dispatchResult,balanceResult,activityResult]=await Promise.allSettled([
    loadAllRows(()=>db.from('gr_crm_records').select('company_id,record_id,payload').eq('kind','sales').in('company_id',cos)),
    Promise.resolve().then(()=>db.from('gr_production_events').select('company_id,material_id,product_id,movement,quantity,reference,created_at').in('company_id',cos).in('movement',['WASTAGE','SCRAP','REJECTED']).order('created_at',{ascending:false}).limit(300)),
    loadAllRows(()=>db.from('gr_production_documents').select('id,company_id,kind,number,status,payload,created_at,updated_at').in('company_id',cos)),
    loadAllRows(()=>db.from('gr_dispatch_orders').select('id,company_id,status').in('company_id',cos)),
    loadAllRows(()=>db.from('gr_production_balances').select('company_id,material_id,quantity').in('company_id',cos)),
    Promise.resolve().then(()=>db.from('gr_erp_activity')
      .select('company_id,entity_id,action,field_name,actor_id,occurred_at')
      .eq('entity_table','gr_manufacturing_orders').in('company_id',cos)
      .order('occurred_at',{ascending:false}).limit(400))
   ]);
   S.sales=sr.status==='fulfilled'?sr.value:null;
   S.docs=dr.status==='fulfilled'?dr.value:[];
   S.dispatch=dispatchResult.status==='fulfilled'?dispatchResult.value:null;
   S.prodBalances=balanceResult.status==='fulfilled'?balanceResult.value:null;
   S.moActivities=activityResult.status==='fulfilled'&&!activityResult.value.error?activityResult.value.data||[]:[];
   S.overviewPartial=[...(dr.status==='fulfilled'?[]:['PO / GRN']),
    ...(dispatchResult.status==='fulfilled'?[]:['Dispatch']),
    ...(balanceResult.status==='fulfilled'?[]:['Production balances']),
    ...(er.status==='fulfilled'&&!er.value.error?[]:['Scrap / Wastage'])];
   S.scrapEntries=er.status==='fulfilled'&&!er.value.error?er.value.data||[]:null;
   S.rows=mo.data||[];
   S.materials=opsRows.filter(x=>x.kind==='material');
   S.boms=opsRows.filter(x=>x.kind==='bom');
   S.work=opsRows.filter(x=>x.kind==='work_order');S.vendors=opsRows.filter(x=>x.kind==='vendor');S.requisitions=opsRows.filter(x=>x.kind==='requisition');S.qc=opsRows.filter(x=>x.kind==='qc');
   const users=profiles.error?(S.ctx.users||[]):(profiles.data||[]);
   S.users=users.filter(u=>u.active!==false&&u.id).sort((a,b)=>
     String(a.full_name||a.username||'').localeCompare(String(b.full_name||b.username||'')));
   const byKey=new Map();
   prodRows.forEach(r=>{
     const p=r.payload||{},code=String(p.sku||p.code||r.record_id).trim();
     if(!code)return;
     byKey.set(r.company_id+'|'+code.toLowerCase(),{
       company_id:r.company_id,id:r.record_id,code,name:p.name||code,stage:p.material_type||'FG',uom:p.uom||'nos',sku_aliases:Array.isArray(p.sku_aliases)?p.sku_aliases:[],
       available:p.stock!==undefined&&p.stock!==null&&p.stock!==''&&Number.isFinite(Number(p.stock))?Number(p.stock):null,
       minStock:p.min_stock!==undefined&&p.min_stock!==null&&p.min_stock!==''&&Number.isFinite(Number(p.min_stock))?Number(p.min_stock):null
     });
   });
   S.materials.forEach(r=>{
     const p=r.payload||{},code=String(p.code||r.record_id).trim();
     if(!code)return;
     const key=r.company_id+'|'+code.toLowerCase();
     if(!byKey.has(key))byKey.set(key,{
       company_id:r.company_id,id:r.record_id,code,name:p.name||code,uom:p.uom||'nos',
       stage:(p.material_type||p.type||'RM')==='RW'?'RM':(p.material_type||p.type||'RM'),
       available:S.prodBalances?.find(b=>b.company_id===r.company_id&&b.material_id===r.record_id)?.quantity??null,
       minStock:p.min_stock!==undefined&&p.min_stock!==null&&p.min_stock!==''&&Number.isFinite(Number(p.min_stock))?Number(p.min_stock):null
     });
   });
   S.products=[...byKey.values()].sort((a,b)=>a.name.localeCompare(b.name));
   if(S.selected)S.selected=S.rows.find(x=>x.id===S.selected.id)||null;
  }catch(error){S.problem=error.message}finally{S.loading=false;draw()}
 }
 function chooseSale(raw){
  if(!raw){S.draft.source_sale_id='';S.draft.source='';draw();return}
  const sep=raw.indexOf('|'),company=raw.slice(0,sep),id=raw.slice(sep+1);
  const row=(S.sales||[]).find(r=>r.company_id===company&&r.record_id===id),p=row?.payload||{};
  if(!row||!S.ctx.companies.includes(company)||!openSale(row))throw Error('Sales Order unavailable or not open');
  if(S.selected&&S.selected.company_id!==company)throw Error('Manufacturing company cannot change');
  const product=S.products.find(x=>x.company_id===company&&(norm(x.code)===norm(p.sku||p.product_code)||(p.product_id&&x.id===p.product_id)));
  if(!product)throw Error('Selected Sales Order product not found in Inventory');
  if(S.draft.product_code!==product.code){S.draft.components=[];S.draft.workorders=[];S.draft.byproducts=[];S.draft.bom_revision='';S.draft.bom_needs_review=false}
  S.company=company;S.draft.source_sale_id=id;S.draft.source='SO '+saleRef(row);
  S.draft.product_code=product.code;S.draft.product_name=product.name;S.draft.uom=product.uom||'nos';S.draft.quantity=String(p.qty||1);draw();
 }
 function readField(el){
  if(!S.draft)return;
  const field=el.dataset.moField;
  if(field){
   if(field==='source_sale_id'){chooseSale(el.value);return}
    if(field==='product_code'){
    const raw=String(el.value||'');
    let company=S.selected?.company_id||S.company,code=raw;
    if(!S.selected&&raw.includes('|')){
     const separator=raw.indexOf('|');
     const requestedCompany=raw.slice(0,separator);
     if(!S.ctx.companies.includes(requestedCompany))throw Error('No permission for selected product company');
     company=requestedCompany;
     code=raw.slice(separator+1);
    }
    if(!S.selected&&company!==S.company){
     // Clear unsaved component selections when switching legal company.
     S.draft.components=[];S.draft.byproducts=[];S.draft.workorders=[];
    }
    S.company=company;
    if(S.draft.source_sale_id){S.draft.source_sale_id='';S.draft.source=''}
     S.draft.product_code=code;
    const product=S.products.find(x=>x.company_id===company&&x.code===code);
     S.draft.product_name=product?.name||code;S.draft.uom=product?.uom||'nos';
    S.draft.bom_revision='';S.draft.bom_needs_review=false;
    draw();
   }else if(field==='responsible_id'){
    const assignee=S.users.find(u=>u.id===el.value);
    S.draft.responsible_id=assignee?.id||'';
    S.draft.responsible=assignee?.full_name||assignee?.username||'';
   }else S.draft[field]=el.value;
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
   // Unverified demo mappings may be inspected and saved as a Draft plan only.
   // Engineering release is required before confirming any plan built from them.
   if(status!=='Draft')throw Error('Approval and cancellation must use the server-side review workflow.');
   if(S.draft.source_sale_id){
    const sale=(S.sales||[]).find(r=>r.company_id===(S.selected?.company_id||S.company)&&r.record_id===S.draft.source_sale_id);
    if(!sale||!openSale(sale))throw Error('Linked Sales Order was cancelled or completed. Refresh before saving.');
    if(norm(sale.payload?.sku)&&norm(sale.payload.sku)!==norm(S.draft.product_code))throw Error('Manufacturing product SKU does not match linked Sales Order');
   }
   const company=S.selected?.company_id||S.company;
   if(company==='all'||!S.ctx.companies.includes(company))throw Error('Choose a single company before creating an order');
   if(!access(S.selected?'edit':'create'))throw Error('Manufacturing edit permission required');

   S.busy=true;
   const payload={...S.draft,quantity:Number(S.draft.quantity),components:S.draft.components.filter(x=>x.code),byproducts:S.draft.byproducts.filter(x=>x.code)};
   let response;
   if(S.selected){
    response=await S.ctx.db.from('gr_manufacturing_orders')
     .update({payload,status,updated_at:new Date().toISOString()})
     .eq('id',S.selected.id).eq('company_id',company)
     .eq('updated_at',S.selected.updated_at).select('*').maybeSingle();
   }else{
    // MO number is generated by the database identity column.
    // All new orders start Draft; only superior review may confirm and create WOs.
    response=await S.ctx.db.from('gr_manufacturing_orders')
     .insert({company_id:company,status:'Draft',payload}).select('*').single();
   }
   const {data,error}=response;
   if(error)throw Error(error.message);
   if(!data)throw Error('This Manufacturing Order was changed elsewhere. Reload and try again.');
   S.selected=data;S.draft={...blank(),...data.payload};
   S.screen='detail';S.moEditOpen=false;S.problem='';
   await load();
   S.problem='';draw();
  }catch(err){S.problem=err.message;draw()}finally{S.busy=false}
 }
 async function releaseEngineeringBom(form){
  const mo=S.selected;
  if(!mo||mo.status!=='Draft'||S.busy||!S.ctx.can('stock','approve'))
   throw Error('Engineering review requires an authorised supervisor on a saved Draft MO');
  if(mo.created_by===S.ctx.userId&&S.ctx.role!=='Admin')
   throw Error('A separate Engineering reviewer is required for this MO');
  const f=new FormData(form),note=String(f.get('engineering_note')||'').trim();
  if(note.length<12||f.get('attested')!=='yes')
   throw Error('Verify every displayed BOM line and enter an engineering review note of at least 12 characters');
  const review=engineeringTree();
  if(!review.rows.length||review.problems.length)throw Error('Missing or invalid BOM hierarchy: '+review.problems.join('; '));
  const reviewed=review.rows.map(({record:r})=>({
   id:r.record_id,parent:r.payload.parent_code,child:r.payload.child_code,
   qty:Number(r.payload.qty),uom:r.payload.uom,revision:r.payload.revision||'Draft 0'
  }));
  if(!window.confirm('Engineering RELEASE for '+ref(mo)+': confirm you physically verified all '+reviewed.length+' BOM lines, including '+review.pending+' pending connections. This is an auditable technical approval, not MO approval.'))return;
  S.busy=true;
  try{
   const {data,error}=await S.ctx.db.rpc('gr_mfg_release_bom',{
    p_company:mo.company_id,p_mo:mo.id,
    p_reviewed_lines:reviewed,p_note:note,p_attested:true
   });
   if(error)throw Error(error.message);
   await load();
   S.selected=S.rows.find(x=>x.id===mo.id)||null;
   S.draft={...blank(),...(S.selected?.payload||{})};
   S.section='orders';S.screen='detail';S.engineeringOpen=false;
   S.problem=(data?.released_lines||0)+' BOM connections released after Engineering review. Now use Approve MO for superior production approval.';
   draw();
  }catch(err){S.problem=err.message;draw()}
  finally{S.busy=false}
 }
 async function reviewMO(decision){
  const mo=S.selected;
  if(!mo||mo.status!=='Draft'||S.busy||!S.ctx.can('stock','approve'))
   return notice('Only an authorised superior can review an existing Draft MO.',true);
  if(mo.created_by===S.ctx.userId&&S.ctx.role!=='Admin')
   return notice('The creator cannot approve their own Manufacturing Order.',true);
  const prompt=decision==='approve'?
   'Approve '+ref(mo)+'? The server will verify every BOM level and create its linked Work Orders atomically. No stock is posted.':
   'Reject '+ref(mo)+'? This will cancel the Draft without creating Work Orders.';
  if(!window.confirm(prompt))return;
  S.busy=true;
  try{
   const {data,error}=await S.ctx.db.rpc('gr_mfg_review',{
    p_company:mo.company_id,p_mo:mo.id,p_decision:decision
   });
   if(error)throw Error(error.message);
   await load();
   S.selected=S.rows.find(x=>x.id===mo.id)||null;
   S.draft={...blank(),...(S.selected?.payload||{})};
   S.section='orders';S.screen='detail';S.tab='workorders';
   S.problem=decision==='approve'?
    'MO approved. '+fmt(data?.work_orders||0)+' linked Work Orders created from the validated BOM. No stock has been changed.':
    'Draft MO rejected by superior.';
   draw();
  }catch(err){S.problem=err.message;draw()}
  finally{S.busy=false}
 }
 async function cancel(){
  if(!S.selected||S.selected.status!=='Draft'||!access('edit'))return;
  if(!window.confirm('Cancel this Draft Manufacturing Order?'))return;
  S.busy=true;
  try{
   const mo=S.selected;
   const {data,error}=await S.ctx.db.from('gr_manufacturing_orders')
    .update({status:'Cancelled',updated_at:new Date().toISOString()})
    .eq('company_id',mo.company_id).eq('id',mo.id).eq('status','Draft')
    .eq('updated_at',mo.updated_at).select('*').maybeSingle();
   if(error)throw Error(error.message);
   if(!data)throw Error('MO changed elsewhere. Reload.');
   await load();S.selected=S.rows.find(x=>x.id===mo.id)||null;
   S.draft={...blank(),...(S.selected?.payload||{})};draw();
  }catch(err){S.problem=err.message;draw()}
  finally{S.busy=false}
 }
 function addBOM(){
  const d=S.draft,co=S.selected?.company_id||S.company;
  const selectedProduct=S.products.find(x=>x.company_id===co&&x.code===d.product_code);
  const refs=[d.product_code,...(selectedProduct?.sku_aliases||[])].map(norm);
  const candidates=S.boms.filter(r=>r.company_id===co&&refs.includes(norm(r.payload?.parent_code))&&
   (d.bom_revision===''||r.payload?.revision===d.bom_revision));
  if(!candidates.length){notice('No BOM is mapped to this exact product SKU. Set up its BOM in Inventory first.',true);return}
  const revisions=[...new Set(candidates.map(r=>r.payload?.revision||'Draft 0'))];
  if(!d.bom_revision&&revisions.length>1){notice('Select a single BOM revision before loading its components.',true);return}
  const approved=candidates.every(r=>r.payload?.status==='Validated'&&!r.payload?.needs_review);
  S.draft.components=candidates.map(r=>({
   code:r.payload.child_code,qty:r.payload.qty,uom:r.payload.uom||'nos',note:r.payload.notes||''
  }));
  S.draft.bom_revision=d.bom_revision||revisions[0];
  S.draft.bom_needs_review=!approved;
  S.problem=approved?'':'BOM components loaded for DRAFT PLANNING only. Engineering review is required before MO confirmation.';
  draw();
 }
  async function createShortageRequisition(workId,company,code){
  if(S.busy)throw Error('Request in progress');
  if(!S.ctx.can('purchase','create')||!S.ctx.companies.includes(company))throw Error('Purchase access denied');
  const wo=S.work.find(x=>x.company_id===company&&x.record_id===workId);
  if(!wo)throw Error('Work Order not found');
  const ready=workReadiness(wo);
  if(!ready.approved)throw Error('Manufacturing Order must be approved');
  const c=ready.checks.find(x=>norm(x.code)===norm(code)&&x.stage==='RM'&&!x.waiting.length);
  if(!c||!c.materialId||c.shortage===null||c.shortage<=0)throw Error('No reconciled material shortage');
  const previous=S.requisitions.find(x=>x.company_id===company&&x.payload?.source_work_order_id===workId&&norm(x.payload?.material_code)===norm(code)&&!['cancelled','rejected'].includes(norm(x.payload?.status)));
  if(previous){S.section='purchase';S.sub.purchase='pr';S.purchaseDetail={kind:'pr',id:previous.record_id,company};draw();return;}
  const material=S.materials.find(x=>x.company_id===company&&x.record_id===c.materialId)?.payload||{};
  const vendor=material.preferred_vendor||material.preferred_vendor_name||material.purchase_vendor||material.supplier||material.vendor_name||'';
  const id=uuid(),reference='PR-'+new Date().toISOString().replace(/[^0-9]/g,'').slice(0,14)+'-'+id.slice(0,4).toUpperCase();
  const payload={id,order_ref:reference,material_code:c.code,material_id:c.materialId,quantity:c.shortage,uom:c.unit,
   source:ref(ready.mo)+' / '+(wo.payload?.work_number||workId),source_mo_id:ready.mo.id,source_work_order_id:workId,
   preferred_vendor:String(vendor),needed_by:ready.mo.payload?.scheduled_at?.slice(0,10)||'',
   reason:'Raw material shortage',status:'Draft',quotes:[],created_at:new Date().toISOString(),
   created_by:S.ctx.userId||'',created_by_name:S.ctx.userName||''};
  S.busy=true;
  try{
   const {error}=await S.ctx.db.from('gr_ops_records').insert({company_id:company,kind:'requisition',record_id:id,payload});
   if(error)throw Error(error.message);
   await load();S.section='purchase';S.sub.purchase='pr';S.purchaseDetail={kind:'pr',id,company};draw();
  }finally{S.busy=false;}
 }
 async function createPR(form){
  if(S.busy)return;
  if(!S.ctx.can('purchase','create'))throw Error('Purchase permission required');
  const f=new FormData(form),raw=String(f.get('item')||''),sep=raw.indexOf('|'),
   co=raw.slice(0,sep),code=raw.slice(sep+1),qty=Number(f.get('quantity'));
  const item=S.products.find(x=>x.company_id===co&&x.code===code&&x.stage==='RM');
  if(!item||!S.ctx.companies.includes(co))throw Error('Select an authorized raw material');
  if(!Number.isFinite(qty)||qty<=0)throw Error('Enter positive quantity');
  const id=crypto.randomUUID();
  const number='PR-'+new Date().toISOString().replace(/[^0-9]/g,'').slice(0,14)+'-'+id.slice(0,4).toUpperCase();
  const payload={id,order_ref:number,material_code:code,quantity:qty,uom:item.uom,
   source:String(f.get('source')||'').trim(),needed_by:String(f.get('needed_by')||''),reason:String(f.get('reason')||'').trim(),status:'Draft',quotes:[]};
  S.busy=true;
  try{
   const {error}=await S.ctx.db.from('gr_ops_records').insert({company_id:co,kind:'requisition',record_id:id,payload});
   if(error)throw Error(error.message);
   await load();S.section='purchase';S.sub.purchase='pr';draw();
  }finally{S.busy=false}
 }
 async function mount(host,ctx){
  if(S.refreshTimer&&typeof window.clearInterval==='function')window.clearInterval(S.refreshTimer);
  S.refreshTimer=null;
  S.host=host;S.ctx=ctx;S.persistenceReady=false;S.startNewPurchaseOrder=ctx.startNewPurchaseOrder===true;S.section=ctx.workspace==='purchase'?'purchase':'overview';S.screen='list';S.selected=null;S.draft=null;S.tab='components';
  S.purchaseDetail=null;S.selectedVendor=null;S.selectedScrap=null;S.company=ctx.scope==='all'?'all':ctx.companies.includes(ctx.scope)?ctx.scope:ctx.companies[0];S.selectedWork=null;
  S.problem='';S.search='';S.statusFilter='all';
  host.addEventListener('input',e=>{
   if(e.target.matches('[data-mfg-search]')){S.search=e.target.value;const field=e.target;const pos=field.selectionStart;draw();const next=host.querySelector('[data-mfg-search]');if(next){next.focus();next.setSelectionRange(pos,pos)}return}
   if(e.target.matches('[data-mo-field],[data-mfg-line]'))readField(e.target);
  });
  host.addEventListener('change',e=>{
   const el=e.target;
   if(el.matches('[data-mfg-status]')){S.statusFilter=el.value;draw()}
   else if(el.matches('[data-mfg-route]')){
    const mo=S.selected,code=String(el.dataset.mfgRoute||'').trim(),vendor=String(el.value||'').trim();
    if(!mo||mo.status!=='Draft'||!access('edit')||!code||!vendor)return;
    const plans=window.GreenRichMOReference?.plan(mo,{
      products:S.products,materials:S.materials,boms:S.boms,balances:S.prodBalances
    })?.tasks||[];
    if(!plans.some(x=>norm(x.code)===norm(code)))return notice('This Work Order is not in the current MO BOM plan.',true);
    S.draft.work_routes={...(S.draft.work_routes||{}),[code]:vendor};
    el.title='Routing changed. Click Save Draft to store it before approval.';
   }
   else if(el.matches('[data-mo-field],[data-mfg-line]'))readField(el);
  });
  host.addEventListener('submit',e=>{
   if(e.target.matches('[data-mfg-pr-create]')){e.preventDefault();void createPR(e.target).catch(err=>notice(err.message,true))}
   if(e.target.matches('[data-mfg-bom-engineering]')){e.preventDefault();void releaseEngineeringBom(e.target).catch(err=>notice(err.message,true))}

  });
  host.addEventListener('click',e=>{
   const b=e.target.closest('button,[data-mfg-open],tr[data-mfg-open],tr[data-mfg-work-open],tr[data-mfg-work-from-mo]');
   if(!b||b.disabled)return;
   if(b.hasAttribute('data-mfg-mo-edit')){S.moEditOpen=!S.moEditOpen;draw();return}
   if(b.hasAttribute('data-mfg-engineering-toggle')){S.engineeringOpen=!S.engineeringOpen;draw();return}
   if(b.hasAttribute('data-mfg-engineering-close')){S.engineeringOpen=false;draw();return}
   if(b.dataset.mfgStatusTab){S.statusFilter=b.dataset.mfgStatusTab;draw();return}
   if(b.dataset.mfgWorkStatusTab){S.workStatusFilter=b.dataset.mfgWorkStatusTab;draw();return}
   const section=b.dataset.mfgSection;
   if(section&&(sections.includes(section)||(S.ctx.workspace==='purchase'&&section==='purchase'))){if(window.GreenRichProduction?.leave&&!window.GreenRichProduction.leave())return;S.section=section;S.screen='list';S.selected=null;S.selectedWork=null;S.purchaseDetail=null;S.selectedVendor=null;S.selectedScrap=null;S.draft=null;S.problem='';draw();return}
   if(b.dataset.mfgSub){if((SUBS[S.section]||[]).some(x=>x[0]===b.dataset.mfgSub)){if(window.GreenRichProduction?.leave&&!window.GreenRichProduction.leave())return;S.sub[S.section]=b.dataset.mfgSub;S.selectedWork=null;S.purchaseDetail=null;S.selectedVendor=null;S.selectedScrap=null;draw()}return}
   if(b.hasAttribute('data-mfg-overview-new-po')){S.ctx.openPurchase?.('po',true);return}
   if(b.hasAttribute('data-mfg-overview-products')){S.ctx.openInventory?.();return}
   if(b.dataset.mfgOverview){
    if(b.dataset.mfgOverview==='purchase'&&S.ctx.workspace!=='purchase'){
     S.ctx.openPurchase?.(b.dataset.mfgOverviewSub||'po');return;
    }
    if(b.dataset.mfgOverview==='inventory'){S.ctx.openInventory?.();return}
    if(b.dataset.mfgOverview==='dispatch'){S.ctx.openDispatch?.();return}
    if(!sections.includes(b.dataset.mfgOverview))return;
    if(window.GreenRichProduction?.leave&&!window.GreenRichProduction.leave())return;
    S.section=b.dataset.mfgOverview;S.screen='list';S.selected=null;S.selectedWork=null;
    S.purchaseDetail=null;S.selectedVendor=null;S.selectedScrap=null;
    if(b.dataset.mfgOverviewSub&&S.sub[S.section])S.sub[S.section]=b.dataset.mfgOverviewSub;
    draw();return
   }
   if(b.hasAttribute('data-mfg-vendor-back')){S.selectedVendor=null;draw();return}
   if(b.dataset.mfgVendorOpen){const x=S.vendors.find(v=>v.record_id===b.dataset.mfgVendorOpen&&v.company_id===b.dataset.mfgRecordCompany&&inScope(v.company_id));if(x){S.selectedVendor={id:x.record_id,company:x.company_id};draw()}return}
   if(b.hasAttribute('data-mfg-scrap-back')){S.selectedScrap=null;draw();return}
   if(b.dataset.mfgScrapOpen!==undefined){const i=Number(b.dataset.mfgScrapOpen);if(Number.isInteger(i)&&i>=0&&i<byCompany(S.scrapEntries||[]).length){S.selectedScrap=i;draw()}return}
   if(b.hasAttribute('data-mfg-purchase-back')){S.purchaseDetail=null;draw();return}
   if(b.dataset.mfgPurchaseOpen){const record=b.dataset.mfgPurchaseOpen==='pr'?S.requisitions.find(x=>x.record_id===b.dataset.mfgRecordId&&x.company_id===b.dataset.mfgRecordCompany):S.docs.find(x=>x.kind==='receipt'&&x.id===b.dataset.mfgRecordId&&x.company_id===b.dataset.mfgRecordCompany);if(record){S.section='purchase';S.sub.purchase=b.dataset.mfgPurchaseOpen==='pr'?'pr':'grn';S.purchaseDetail={kind:b.dataset.mfgPurchaseOpen,id:b.dataset.mfgRecordId,company:b.dataset.mfgRecordCompany};draw()}return}
   if(b.hasAttribute('data-mfg-purchase-audit')){const d=S.purchaseDetail;if(d)window.GreenRichERPActivity?.open({companyId:d.company,entityTable:d.kind==='pr'?'gr_ops_records':'gr_production_documents',recordType:d.kind==='pr'?'requisition':'receipt',entityId:d.id,recordLabel:d.id});return}
   if(b.dataset.mfgWorkFromMo){const w=S.work.find(x=>x.record_id===b.dataset.mfgWorkFromMo&&inScope(x.company_id)&&x.payload?.mo_id===S.selected?.id);
    if(w){S.workParentMo=S.selected?.id;S.selectedWork=w.record_id;S.section='work';S.sub.work='wo';draw()}return}
   if(b.dataset.mfgWorkOpen){const w=S.work.find(x=>x.record_id===b.dataset.mfgWorkOpen&&inScope(x.company_id));if(w){S.workParentMo=null;S.selectedWork=w.record_id;draw()}return}
   if(b.dataset.mfgShortagePr){void createShortageRequisition(b.dataset.mfgShortageWo,b.dataset.mfgShortageCompany,b.dataset.mfgShortagePr).catch(e=>notice(e.message,true));return}
    if(b.hasAttribute('data-mfg-open-purchase-pr')){S.ctx.openPurchase?.('pr',false);return}
   if(b.hasAttribute('data-mfg-linked-parent')){const w=S.work.find(x=>x.record_id===S.selectedWork);
    const parent=S.rows.find(x=>x.id===w?.payload?.mo_id&&x.company_id===w.company_id);
    if(parent){S.section='orders';S.selected=parent;S.screen='detail';S.draft={...blank(),...(parent.payload||{})};S.tab='workorders';S.selectedWork=null;S.workParentMo=null;draw()}return}
   if(b.hasAttribute('data-mfg-work-back')){S.selectedWork=null;
     const parent=S.rows.find(x=>x.id===S.workParentMo&&inScope(x.company_id));
     S.workParentMo=null;
     if(parent){S.section='orders';S.selected=parent;S.screen='detail';S.draft={...blank(),...(parent.payload||{})};S.tab='workorders'}
     draw();return}
   if(b.hasAttribute('data-mfg-work-audit')){const w=S.work.find(x=>x.record_id===S.selectedWork&&inScope(x.company_id));if(w)window.GreenRichERPActivity?.open({companyId:w.company_id,entityTable:'gr_ops_records',recordType:'work_order',entityId:w.record_id,recordLabel:w.payload?.work_order_no||w.payload?.work_order_ref||w.record_id});return}
   if(b.hasAttribute('data-mfg-audit')){if(S.selected)window.GreenRichERPActivity?.open({companyId:S.selected.company_id,entityTable:'gr_manufacturing_orders',entityId:S.selected.id,recordLabel:ref(S.selected)});return}
   if(b.hasAttribute('data-mfg-new')||b.hasAttribute('data-mfg-overview-new-mo')){
    S.section='orders';S.screen='detail';S.selected=null;S.tab='components';S.draft=blank();S.draft.responsible=S.ctx.userName||'';S.draft.responsible_id=S.ctx.userId||'';S.problem='';
    draw();return}
   if(b.hasAttribute('data-mfg-open')){
    S.selected=S.rows.find(x=>x.id===b.dataset.mfgOpen)||null;
    if(S.selected){S.draft={...blank(),...(S.selected.payload||{})};S.tab='components';S.screen='detail';S.engineeringOpen=false;S.moEditOpen=false;S.problem='';draw()}return}
   if(b.hasAttribute('data-mfg-back')){S.screen='list';S.selected=null;S.draft=null;S.company=S.ctx.scope==='all'?'all':S.company;S.problem='';draw();return}
   if(b.hasAttribute('data-mfg-save')){void persist('Draft');return}
   if(b.dataset.mfgReview){void reviewMO(b.dataset.mfgReview);return}
   if(b.hasAttribute('data-mfg-cancel')){void cancel();return}
   if(b.dataset.mfgTab&&tabs.includes(b.dataset.mfgTab)){S.tab=b.dataset.mfgTab;draw();return}
   if((b.dataset.mfgAdd||b.dataset.mfgRemove||b.hasAttribute('data-mfg-bom-components')||b.hasAttribute('data-mfg-catalog'))&&S.selected?.status!=='Draft'&&S.selected)return;
   if(b.hasAttribute('data-mfg-catalog')){S.draft.components.push({code:'',qty:'',uom:'nos',note:''});draw();Array.from(host.querySelectorAll('[data-mfg-line="components"][data-line-prop="code"]')).at(-1)?.focus();return}
   if(b.dataset.mfgAdd&&['components','byproducts'].includes(b.dataset.mfgAdd)){
    S.draft[b.dataset.mfgAdd].push({code:'',qty:'',uom:'nos',note:''});
    draw();return}
   if(b.dataset.mfgRemove&&S.draft[b.dataset.mfgRemove]){S.draft[b.dataset.mfgRemove].splice(Number(b.dataset.lineIndex),1);draw();return}
   if(b.hasAttribute('data-mfg-bom-components')){addBOM();return}
  });
  await load();
  restoreDetailLocation();
  if(ctx.workspace==='manufacturing'&&ctx.initialProductAction?.product){
   try{
    if(ctx.initialProductAction.action==='mo')beginProductMO(ctx.initialProductAction.product);

   }catch(error){S.section='orders';S.problem=error.message}
  }
  if(ctx.workspace==='purchase'&&['pr','po','grn'].includes(ctx.initialPurchaseTab||'')){
   S.section='purchase';S.sub.purchase=ctx.initialPurchaseTab;S.purchaseDetail=null;
  }
  S.persistenceReady=true;draw();
  // Deliberately no polling: a Purchase Order or Work Order detail is never reset to its list.
  // Explicit user actions and manual reloads are the only refresh triggers.

 }
 window.GreenRichManufacturing={mount,validateDraft,overviewMetrics,formatReference:ref,sections:[...sections],tabs:[...tabs]};
})();
