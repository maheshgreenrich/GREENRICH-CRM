'use strict';
/* GreenRich ONE: Sales order filters, approval handoff and cloud Dispatch.
 * Sales remain local to browser; approved dispatch snapshots sync via Supabase. No Attendance code.
 */
(()=>{
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const text=x=>String(x??'').trim();
 const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(n)||0);
 const num=n=>new Intl.NumberFormat('en-IN').format(Number(n)||0);
 const date=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
 const safeUrl=url=>{try{const u=new URL(url);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}};
 const dataColumns=[
  ['date','Date'],['order','Order ID'],['company','Company'],['customer','Customer'],
  ['product','Product'],['channel','Channel'],['qty','Qty'],['status','Approval status'],
  ['taxable','Taxable ₹'],['tax','Tax ₹'],['shipping','Shipping ₹'],['total','Total ₹'],
  ['invoice','Invoice'],['actions','Actions']
 ];
 const defaults=['order','customer','status','product','qty','date','company','channel','total','actions'];
 let root=null,db=null,adapter=null,allowed=[],canApprove=false,canDispatch=false,dispatchRows=[],serviceLinks=[],loading=null,request=0,selectedDispatch=null,salesViewStatus='all';
 const q=id=>root?.querySelector(id);
 const actionMessage=msg=>adapter?.toast?.(msg);
 const validCompany=id=>allowed.includes(id);
 // Availability is a live projection. Historical order snapshots are never a stock source.
 let stockMap=new Map(),stockVersion=0,stockTimer,stockFingerprint='',stockFailed=false;
 const inventorySale=s=>String(s.product_id||'').startsWith('inventory:');
 function withAvailability(s){
  if(!inventorySale(s)||isVoided(s))return s;
  const row=stockMap.get(orderKey(s));
  if(dispatchFor(s)||s.approval_status==='Approved'||row?.dispatch)
   return {...s,stock_shortage:0,stock_status:'Reserved',approval_status:'Approved'};
  const error=stockFailed?'Stock check failed. Retrying…':!row||row.product_id!==s.product_id||Number(row.qty)!==Number(s.qty)?
   (stockFingerprint?'Order changed. Checking stock…':'Checking stock…'):row.different_company?'Inventory company differs from order company':
   row.stock==null?'Inventory item unavailable':null;
  if(error)return {...s,stockCheck:error,stock_status:'Unverified',stock_allocated_qty:0,stock_shortage:null};
  const allocated=Number(row.allocated),short=Math.max(0,Number(s.qty)-allocated);
  return {...s,stock_allocated_qty:allocated,stock_shortage:short,stock_status:short?'Low Stock':'Available',on_hand:Number(row.stock)};
 }
 async function syncAvailability(){
  const version=++stockVersion;
  try{
   const results=await Promise.all(allowed.map(async company=>{
    const {data,error}=await db.rpc('gr_sales_inventory_availability',{p_company:company});
    if(error||!Array.isArray(data))throw Error('Inventory unavailable');
    return data.map(r=>[company+'|'+r.id,r]);
   }));
   if(version!==stockVersion)return false;
   const fingerprint=JSON.stringify(results);
   const changed=stockFailed||stockFingerprint!==fingerprint;
   stockMap=new Map(results.flat());stockFailed=false;stockFingerprint=fingerprint;
   if(changed)renderSales();
   return true;
  }catch{
   if(version===stockVersion&&!stockFailed){stockFailed=true;stockMap.clear();renderSales()}
   return false;
  }
 }
 function watchInventory(){
  if(!root?.isConnected||!q('#sales.active')||document.hidden)return;
  if(adapter.getSales().some(inventorySale))void syncAvailability();
 }
 function renderWithInventory(){
  renderSales();watchInventory();
 }
 const getRows=()=>adapter.getSales().filter(s=>validCompany(s._companyId||s.company_id)).map(s=>withAvailability({...s,_companyId:s._companyId||s.company_id}));
 const customer=s=>{
  const current=adapter.getCustomers().find(c=>c.id===s.customer_id);
  return s.customer_snapshot?{...current,...s.customer_snapshot}:current;
 };
 const customerName=s=>customer(s)?.name||s.customer_name||'Customer not linked';
 const productName=s=>s.product_name||adapter.productName(s);
 const channelName=s=>s.channel_name||adapter.channelName(s);
 const companyName=s=>adapter.companyLabel(s._companyId);
 const orderKey=s=>(s._companyId||s.company_id)+'|'+s.id;
 const dispatchFor=s=>dispatchRows.find(d=>d.company_id===s._companyId&&d.source_sale_id===s.id);
 const serviceFor=order=>serviceLinks.find(x=>x.dispatch_id===order.id);
 const approvalStatus=s=>isVoided(s)?s.status:s.stockCheck?s.stockCheck:stockBlocked(s)?'Low Stock Alert':dispatchFor(s)?.status==='Pending'?'Pending dispatch':dispatchFor(s)?.status||s.approval_status||'Pending verification';
 const stockShortage=s=>Math.max(0,Number(s.stock_shortage)||0);
 const stockBlocked=s=>Boolean(s.stockCheck)||stockShortage(s)>0;
 const filterPeriod=(period,from,to,day)=>{
  if(period==='all')return true;
  if(period==='custom')return (!from||day>=from)&&(!to||day<=to);
  if(period==='today')return day===date();
  if(period==='month')return String(day).slice(0,7)===date().slice(0,7);
  const now=new Date(),start=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  if(period==='week')start.setDate(start.getDate()-((start.getDay()+6)%7));
  else if(period==='last30'||['7','30','60','90'].includes(period))start.setDate(start.getDate()-(period==='last30'?30:Number(period))+1);
  const stamp=[start.getFullYear(),String(start.getMonth()+1).padStart(2,'0'),String(start.getDate()).padStart(2,'0')].join('-');
  return day>=stamp&&day<=date();
 };
 function fill(id,label,values,keep=true){
  const select=q(id);if(!select)return;
  const chosen=keep?select.value:'all';
  select.replaceChildren();
  const first=document.createElement('option');first.value='all';first.textContent=label;select.append(first);
  for(const [value,name] of values){const opt=document.createElement('option');opt.value=value;opt.textContent=name;select.append(opt)}
  select.value=[...select.options].some(o=>o.value===chosen)?chosen:'all';
 }
 function updateChoices(){
  const company=q('#orders-company')?.value||'all';
  fill('#orders-company','All assigned companies',allowed.map(id=>[id,adapter.companyLabel(id)]));
  if(allowed.length===1){q('#orders-company').value=allowed[0];q('#orders-company').disabled=true}
  const scoped=getRows().filter(s=>company==='all'||s._companyId===company);
  const channels=new Set(scoped.map(channelName));
  fill('#sales-channel-filter','All channels',[...channels].filter(Boolean).sort().map(c=>[c,c]));
  const products=new Map();
  scoped.forEach(s=>{const key=s._companyId+'|'+(s.product_id||s.product_name||s.id);products.set(key,[key,productName(s)+' · '+companyName(s)])});
  fill('#orders-product','All products',[...products.values()].sort((a,b)=>a[1].localeCompare(b[1])));
 }
 function filteredSales(){
  const company=q('#orders-company')?.value||'all',channel=q('#sales-channel-filter')?.value||'all',product=q('#orders-product')?.value||'all';
  const term=text(q('#sales-search')?.value).toLowerCase(),period=q('#orders-period')?.value||'month';
  const from=q('#orders-from')?.value||'',to=q('#orders-to')?.value||'';
  return getRows().filter(s=>{
   if(!filterPeriod(period,from,to,s.date||''))return false;
   if(company!=='all'&&s._companyId!==company)return false;
   if(channel!=='all'&&channelName(s)!==channel)return false;
   if(product!=='all'&&s._companyId+'|'+(s.product_id||s.product_name||s.id)!==product)return false;
   if(!term)return true;
   const c=customer(s)||{},record=dispatchFor(s)||{};
   return [s.internal_order_id,s.order_id,s.salesperson_name,s.customer_source,s.customer_gstin,...(s.customer_snapshot?.tag_names||[]),s.invoice_number,s.date,companyName(s),
    customerName(s),c.mobile,c.mobile2,c.email,c.gstin,c.address1,c.city,c.state,
    productName(s),s.sku,channelName(s),s.status,approvalStatus(s),
    record.courier_name,record.tracking_number,record.order_id,s.notes]
    .some(value=>String(value??'').toLowerCase().includes(term));
  }).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
 }
 const orderId=s=>s.internal_order_id||s.order_id||'Legacy order';
 const isVoided=s=>['cancelled','canceled','returned'].includes(String(s.status||s.approval_status||'').trim().toLowerCase());
 const report=rows=>{
  const orderIds=new Set(rows.map(orderKey)),approved=rows.filter(s=>!isVoided(s)&&(!!dispatchFor(s)||s.approval_status==='Approved'));
  const pending=rows.filter(s=>!dispatchFor(s)&&s.approval_status!=='Approved'&&!isVoided(s));
  const cancelled=rows.filter(s=>isVoided(s));
  const todaySales=rows.filter(s=>s.date===date()&&!isVoided(s));
  const total=rows.filter(s=>!isVoided(s)).reduce((sum,s)=>sum+(Number(s.total)||0),0);
  const metrics=[
   ['Total orders',orderIds.size,'In selected filters'],
   ['Awaiting approval',pending.length,'Need verification'],
   ['Approved orders',approved.length,'Passed to Dispatch'],
   ['Dispatched',rows.filter(s=>['Shipped','Delivered'].includes(approvalStatus(s))).length,'Handed to courier'],
   ["Today's orders",todaySales.length,'Matching current filters'],
   ['Sales value',money(total),'Active orders only'],
   ['Cancelled / returned',cancelled.length,'Not eligible for approval']
  ];
  q('#orders-status-report').innerHTML=metrics.map(([label,value,note])=>
   '<div class="gr-order-stat"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong><small>'+esc(note)+'</small></div>').join('');
  return {orderIds,approved,pending,cancelled,total};
 };
 const getSelectedColumns=()=>{
  let selected;
  try{selected=JSON.parse(localStorage.getItem('greenrich-sales-columns-v1')||'null')}catch{}
  return Array.isArray(selected)?dataColumns.filter(([id])=>selected.includes(id)).map(([id])=>id):defaults.slice();
 };
 function saveColumns(columns){localStorage.setItem('greenrich-sales-columns-v1',JSON.stringify(columns))}
 function renderColumns(){
  const host=q('#orders-columns-choices');if(!host)return;
  const selected=getSelectedColumns();
  host.innerHTML=dataColumns.map(([key,label])=>'<label><input type="checkbox" data-column="'+esc(key)+'" '+(selected.includes(key)?'checked':'')+'><span>'+esc(label)+'</span></label>').join('');
 }
 const cell=(s,key)=>{
  const c=customer(s),status=approvalStatus(s);
  switch(key){
   case 'date':return esc(s.date);
   case 'order':return '<strong>'+esc(orderId(s))+'</strong><small>'+esc(s.order_id&&s.internal_order_id?'Platform: '+s.order_id:'')+'</small>';
   case 'company':return esc(companyName(s));
   case 'customer':return '<button class="gr-order-customer" data-customer-history="'+esc(s.customer_id||'')+'" data-customer-sale="'+esc(s.id)+'" type="button">'+esc(customerName(s))+'</button><small>'+esc(c?.mobile||'')+'</small>';
   case 'product':return '<strong>'+esc(productName(s))+'</strong><small>'+esc(s.sku||'')+'</small>';
   case 'channel':return '<span class="pill">'+esc(channelName(s))+'</span>';
   case 'qty':return num(s.qty);
   case 'status':return s.stockCheck?'<span class="gr-order-muted">'+esc(s.stockCheck)+'</span>':isVoided(s)?'<span class="gr-order-approval-tag" data-state="'+esc(s.status)+'">'+esc(s.status)+'</span>':stockBlocked(s)?
    '<span role="alert" style="display:inline-block;background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;border-radius:20px;padding:6px 12px;font-weight:800">⚠ Low Stock Alert</span>'+
    '<small style="display:block;color:#b91c1c;font-weight:700;margin-top:5px">Required: '+num(s.qty)+' · Allocated: '+num(Math.max(0,Number(s.stock_allocated_qty)||0))+' · Balance needed: '+num(stockShortage(s))+' units</small>':
    '<span class="gr-order-approval-tag" data-state="'+esc(status)+'">'+esc(status)+'</span>'+
    (!dispatchFor(s)&&s.stock_status==='Available'?'<small style="display:block;color:#15803d;font-weight:700">✓ Stock Available'+(s.on_hand!=null?' · On hand '+num(s.on_hand)+' · Allocated '+num(s.stock_allocated_qty):'')+'</small>':'');
   case 'taxable':return money(s.taxable);
   case 'tax':return money(s.tax_amount);
   case 'shipping':return money(s.shipping_charge);
   case 'total':return '<strong>'+money(s.total)+'</strong>';
   case 'invoice':return adapter.invoiceAction(s);
   case 'actions':{
    const cloud=dispatchFor(s),blocked=isVoided(s);
    const approve=canApprove&&!cloud&&!s.approval_status&&!blocked&&!stockBlocked(s)?
     '<button class="gr-order-approve" type="button" data-approve-order="'+esc(s.id)+'" data-approve-company="'+esc(s._companyId)+'">Approve</button>':
     (cloud?'<span class="gr-order-approved">✓ Sent to dispatch</span>':
      (s.stockCheck?'<span class="gr-order-muted">'+esc(s.stockCheck)+'</span>':blocked?'<span class="gr-order-muted">Not approvable</span>':stockBlocked(s)?'<span class="gr-order-muted">⚠ Low Stock — approval unavailable</span>':'<span class="gr-order-muted">'+esc(status)+'</span>'));
    return '<div class="gr-order-actions">'+window.GreenRichActionMenu.wrap(approve+adapter.rawActions('sales',s.id)+adapter.invoiceAction(s))+'</div>';
   }
   default:return '—';
  }
 };
 let selectedSales=()=>true;
 function renderSales(){
  if(!root?.isConnected||!q('#sales-table')||!q('#orders-table-head')||!q('#sales-count')||!q('#orders-filter-summary'))return;
  updateChoices();
  const sales=filteredSales(),stats=report(sales),cols=getSelectedColumns();
  const categories=[
   ['all','All Orders',()=>true],
   ['approval','Needs Approval',v=>!isVoided(v)&&!dispatchFor(v)&&v.approval_status!=='Approved'],
   ['processing','Processing',v=>/processing|approved|pending dispatch|packed|shipped/i.test(approvalStatus(v))],
   ['approved','Approved',v=>!isVoided(v)&&(!!dispatchFor(v)||v.approval_status==='Approved')],
   ['sent','Dispatched',v=>['Shipped','Delivered'].includes(approvalStatus(v))],
   ['today','Today',v=>v.date===date()&&!isVoided(v)],
   ['void','Cancelled / returned',isVoided],
   ['partial','Partially Fulfilled',v=>/partial/i.test(approvalStatus(v))],
   ['overdue','Overdue',v=>/overdue/i.test(approvalStatus(v))],
   ['completed','Completed',v=>/delivered|completed|fulfilled/i.test(approvalStatus(v))]
  ];
  const nav=q('#gr-sales-status-tabs');
  if(nav)nav.innerHTML=categories.map(([id,label,predicate])=>{
   const count=new Set(sales.filter(predicate).map(v=>v.internal_order_id||orderKey(v))).size;
   return '<button type="button" data-sales-status="'+id+'" aria-current="'+(salesViewStatus===id?'page':'false')+'" class="'+(salesViewStatus===id?'active':'')+'">'+esc(label)+' <span class="gr-enterprise-tab-count">'+num(count)+'</span></button>';
  }).join('');
  const activeView=categories.find(x=>x[0]===salesViewStatus)||categories[0];
  selectedSales=activeView[2];
  const visibleSales=sales.filter(activeView[2]);
  const cards=q('#orders-status-report').children;
  ['all','approval','approved','sent','today',null,'void'].forEach((k,i)=>{if(k&&cards[i])cards[i].setAttribute('aria-pressed',String(k===salesViewStatus))});
  q('#orders-table-head').innerHTML='<tr>'+cols.map(key=>'<th scope="col">'+esc(dataColumns.find(c=>c[0]===key)?.[1]||key)+'</th>').join('')+'</tr>';
  q('#sales-table').innerHTML=visibleSales.length?visibleSales.map(s=>'<tr tabindex="0" role="button" aria-label="View order '+esc(orderId(s))+' details" data-sales-inspect="'+esc(s.id)+'" data-sales-inspect-company="'+esc(s._companyId)+'">'+cols.map(key=>'<td data-order-cell="'+esc(key)+'">'+cell(s,key)+'</td>').join('')+'</tr>').join(''):
   '<tr><td colspan="'+cols.length+'" class="empty">No orders match these filters. Try changing the dates, company or search.</td></tr>';
  q('#sales-count').textContent=num(new Set(visibleSales.map(v=>v.internal_order_id||orderKey(v))).size)+' orders shown · '+num(visibleSales.length)+' sale lines · '+money(visibleSales.filter(v=>!isVoided(v)).reduce((t,v)=>t+(Number(v.total)||0),0));
  q('#orders-filter-summary').textContent='Showing '+num(sales.length)+' records · '+esc(q('#orders-period')?.selectedOptions[0]?.textContent||'All time')+' · '+esc(q('#orders-company')?.selectedOptions[0]?.textContent||'All companies');
 }
 async function refreshDispatch(){
  if(!db)throw Error('Signed-in access is required');
  const seq=++request;
  const [read,linked]=await Promise.all([
   db.from('gr_dispatch_orders').select('*').in('company_id',allowed).order('approved_at',{ascending:false}).limit(1500),
   db.from('gr_dispatch_service_followups').select('dispatch_id,company_id,needs_service,visit_id,assigned_to,due_at').in('company_id',allowed).limit(1500)
  ]);
  if(read.error)throw Error('Unable to read shared dispatch: '+read.error.message);
  if(linked.error)throw Error('Unable to read dispatch follow-ups: '+linked.error.message);
  if(seq===request){dispatchRows=read.data||[];serviceLinks=linked.data||[];renderSales();renderDispatch()}
  return dispatchRows;
 }
 const delayedRefresh=async()=>{if(loading)return loading;loading=refreshDispatch();try{return await loading}finally{loading=null}};
 function renderDispatch(){
  if(!root?.isConnected||!q('#dispatch-table')||!q('#dispatch-metrics')||!q('#dispatch-count'))return;
  const term=text(q('#dispatch-search')?.value).toLowerCase(),status=q('#dispatch-status-filter')?.value||'all',company=q('#dispatch-company-filter')?.value||'all';
  const period=q('#dispatch-period')?.value||'all',from=q('#dispatch-from')?.value||'',to=q('#dispatch-to')?.value||'';
  const source=q('#dispatch-source-filter')?.value||'all',channel=q('#dispatch-channel-filter')?.value||'all',product=q('#dispatch-product-filter')?.value||'all';
  const cust=text(q('#dispatch-customer-filter')?.value).toLowerCase(),tag=text(q('#dispatch-tag-filter')?.value).toLowerCase(),employee=text(q('#dispatch-employee-filter')?.value).toLowerCase();
  const min=text(q('#dispatch-min-amount')?.value),max=text(q('#dispatch-max-amount')?.value);
  fill('#dispatch-source-filter','All sources',[...new Set(dispatchRows.map(r=>text(r.source)).filter(Boolean))].sort().map(v=>[v,v]));
  fill('#dispatch-channel-filter','All channels',[...new Set(dispatchRows.map(r=>text(r.channel)).filter(Boolean))].sort().map(v=>[v,v]));
  fill('#dispatch-product-filter','All products',[...new Set(dispatchRows.map(r=>text(r.product_name)).filter(Boolean))].sort().map(v=>[v,v]));
  const scoped=dispatchRows.filter(r=>{
   if(!allowed.includes(r.company_id)||(company!=='all'&&r.company_id!==company))return false;
   if(!filterPeriod(period,from,to,String(r.order_date||r.approved_at||'').slice(0,10)))return false;
   if(source!=='all'&&text(r.source)!==source)return false;
   if(channel!=='all'&&text(r.channel)!==channel)return false;
   if(product!=='all'&&text(r.product_name)!==product)return false;
   if(min!==''&&Number(r.order_total)<Number(min))return false;
   if(max!==''&&Number(r.order_total)>Number(max))return false;
   if(cust&&![r.customer_name,r.customer_mobile,r.customer_email].some(v=>String(v??'').toLowerCase().includes(cust)))return false;
   if(tag&&!String(r.tags||r.customer_tags||r.lead_tags||'').toLowerCase().includes(tag))return false;
   if(employee&&!String(r.employee_name||r.owner_name||r.assigned_to||'').toLowerCase().includes(employee))return false;
   return !term||[r.order_id,r.platform_order_id,r.company_id,r.customer_name,r.customer_mobile,r.customer_email,r.product_name,r.sku,r.courier_name,r.tracking_number,r.invoice_number].some(v=>String(v??'').toLowerCase().includes(term));
  });
  const list=scoped.filter(r=>status==='all'||r.status===status||(status==='Pending'&&r.status==='Approved'));
  const count=k=>scoped.filter(r=>r.status===k).length;
  q('#dispatch-metrics').innerHTML=[['Pending',count('Pending')+count('Approved')],['Packed',count('Packed')],['Shipped',count('Shipped')],['Delivered',count('Delivered')]].map(([label,value])=>'<div class="gr-order-stat"><span>'+label+'</span><strong>'+num(value)+'</strong></div>').join('');
  for(const card of q('#dispatch-metrics').children)card.setAttribute('aria-pressed',String(card.firstElementChild.textContent===status));
  const tools=q('.gr-dispatch-heading');
  if(window.OneUI&&tools){
   let exp=q('#one-dispatch-export');
   if(!exp){exp=window.OneUI.btn('↓ Export CSV',()=>{});exp.id='one-dispatch-export';tools.append(exp)}
   exp.onclick=()=>window.OneUI.csv('Dispatch',[['Order','Date','Company','Customer','SKU','Product','Quantity','Total INR','Status','Courier','Tracking'],...list.map(r=>[r.order_id,r.order_date,adapter.companyLabel(r.company_id),r.customer_name,r.sku,r.product_name,r.quantity,r.order_total,r.status,r.courier_name,r.tracking_number])])
  }
  q('#dispatch-table').innerHTML=list.length?list.map(r=>'<tr>'+
   '<td><strong>'+esc(r.order_id)+'</strong><small>'+esc(r.order_date)+'</small></td>'+
   '<td>'+esc(adapter.companyLabel(r.company_id))+'</td>'+
   '<td><strong>'+esc(r.customer_name||'—')+'</strong><small>'+esc(r.customer_mobile||r.customer_email||'')+'</small></td>'+
   '<td>'+esc(r.product_name||'—')+'<small>'+num(r.quantity)+' units · '+money(r.order_total)+'</small></td>'+
   '<td>'+esc(new Date(r.approved_at).toLocaleDateString('en-IN'))+'</td>'+
   '<td><span class="gr-order-approval-tag" data-state="'+esc(r.status)+'">'+esc(r.status)+'</span></td>'+
   '<td>'+esc(r.courier_name||'Not assigned')+'<small>'+esc(r.tracking_number||'No tracking yet')+'</small></td>'+
   '<td><div class="gr-order-actions">'+window.GreenRichActionMenu.wrap('<button class="btn soft" type="button" data-packing-slip="'+esc(r.id)+'">Packing Slip PDF</button>'+'<button type="button" class="btn soft" data-dispatch-details="'+esc(r.id)+'">Details</button>'+
   (canDispatch&&r.status!=='Delivered'&&r.status!=='Cancelled'?'<button class="gr-order-approve" type="button" data-dispatch-edit="'+esc(r.id)+'">Update Status</button>':'')+(canDispatch&&r.status!=='Cancelled'?'<button type="button" class="btn soft" data-dispatch-cancel="'+esc(r.id)+'">Cancel Dispatch</button>':'')+(canDispatch&&r.status==='Cancelled'?'<button type="button" class="btn soft" data-dispatch-delete="'+esc(r.id)+'">Delete Dispatch</button>':'')+   (serviceFor(r)?.needs_service?'<button class="btn soft" type="button" data-open-service>Service Visit</button>':'')
   )+'</div></td></tr>').join(''):'<tr><td class="empty" colspan="8">No dispatch orders match these filters.</td></tr>';
  q('#dispatch-count').textContent=num(list.length)+' dispatch orders · shared with authorized operations employees';
 }
 function showCustomer(id,sourceSaleId){
  if(adapter?.showCustomerProfile){adapter.showCustomerProfile(id,sourceSaleId);return}
  const c=adapter.getCustomers().find(item=>item.id===id);
  const source=getRows().find(s=>s.id===sourceSaleId);
  const name=c?.name||source?.customer_name||'Customer details';
  const relevant=getRows().filter(s=>id?s.customer_id===id:
   !!source&&s.customer_name===source.customer_name);
  const tracked=dispatchRows.filter(d=>id?d.customer_id===id:!!source&&d.customer_name===source.customer_name);
  const unique=new Set(relevant.map(orderKey));
  const units=relevant.reduce((sum,s)=>sum+(Number(s.qty)||0),0),revenue=relevant.reduce((sum,s)=>sum+(Number(s.total)||0),0);
  const quotations=adapter.getLeads().filter(l=>String(l.stage||'').toLowerCase()==='quotation' &&
   [l.contact,l.title].some(t=>String(t||'').toLowerCase().includes(name.toLowerCase())));
  q('#gr-customer-history-title').textContent=name+' · Customer profile';
  const info=key=>esc(c?.[key]||'Not recorded');
  q('#gr-customer-history-content').innerHTML=
   '<div class="gr-customer-profile-grid"><div><span>Phone numbers</span><strong>'+info('mobile')+'</strong><small>'+info('mobile2')+'</small></div>'+
   '<div><span>Email</span><strong>'+info('email')+'</strong></div>'+
   '<div><span>Address</span><strong>'+esc([c?.address1,c?.address2,c?.city,c?.state,c?.pincode].filter(Boolean).join(', ')||'Not recorded')+'</strong></div>'+
   '<div><span>GSTIN / Tags</span><strong>'+info('gstin')+'</strong><small>'+esc((c?.tag_ids||[]).map(tag=>adapter.getTags().find(t=>t.id===tag)?.name).filter(Boolean).join(', ')||'—')+'</small></div></div>'+
   '<div class="gr-order-status-metrics"><div class="gr-order-stat"><span>Orders in this browser</span><strong>'+num(unique.size)+'</strong></div><div class="gr-order-stat"><span>Units ordered</span><strong>'+num(units)+'</strong></div><div class="gr-order-stat"><span>Total sales</span><strong>'+money(revenue)+'</strong></div><div class="gr-order-stat"><span>Quote-stage leads</span><strong>'+num(quotations.length)+'</strong></div></div>'+
   '<h3>Order history</h3><div class="gr-profile-timeline">'+(relevant.length?relevant.map(s=>'<div><strong>'+esc(orderId(s))+' · '+esc(s.date)+'</strong><span>'+esc(productName(s))+' · '+num(s.qty)+' units · '+money(s.total)+'</span><small>'+esc(companyName(s))+' · '+esc(approvalStatus(s))+'</small></div>').join(''):'<p>No local order history available for this customer.</p>')+'</div>'+
   '<h3>Courier tracking history</h3><div class="gr-profile-timeline">'+(tracked.length?tracked.map(r=>'<div><strong>'+esc(r.order_id)+' · '+esc(r.status)+'</strong><span>'+esc(r.courier_name||'Courier not assigned')+' · '+esc(r.tracking_number||'Tracking pending')+'</span>'+((safeUrl(r.tracking_url))?'<a rel="noopener noreferrer" target="_blank" href="'+esc(safeUrl(r.tracking_url))+'">Open courier tracking</a>':'')+'</div>').join(''):'<p>No approved dispatch/tracking records linked to this customer.</p>')+'</div>'+
   '<h3>Previous quotations / leads</h3><div class="gr-profile-timeline">'+(quotations.length?quotations.map(l=>'<div><strong>'+esc(l.title||'Quotation enquiry')+'</strong><span>Value: '+money(l.value)+' · '+esc(l.followup||'No follow-up date')+'</span></div>').join(''):'<p>No quotation-stage enquiries found. A separate quotation document archive is not yet available.</p>')+'</div>'+
   '<p class="gr-ops-disclaimer">Customer contacts are shared. Sales order history above is limited to sales saved in this browser; dispatch tracking is shared with authorized users.</p>';
  q('#gr-customer-history-dialog').showModal();
 }
 async function approveOrder(id,companyId,button){
  if(!canApprove)return actionMessage('Your role does not have Approve permission');
  if(!validCompany(companyId))return actionMessage('Company access denied');
  let sale=getRows().find(s=>s.id===id&&s._companyId===companyId);
  if(!sale)return actionMessage('Sale not found in this browser');
  if(['Cancelled','Returned'].includes(sale.status))return actionMessage('Cancelled or returned orders cannot be approved');
  if(dispatchFor(sale))return actionMessage('Order already approved');
  if(sale.stockCheck)return actionMessage(sale.stockCheck);
  if(stockBlocked(sale))return actionMessage('Approval blocked: Low Stock. Replenish inventory before approving this order.');
  const c=customer(sale);
  if(!window.confirm('Approve order '+orderId(sale)+' and send it to the shared Dispatch queue?'))return;
  button.disabled=true;
  if(inventorySale(sale)){
   const checked=await syncAvailability();
   sale=getRows().find(s=>s.id===id&&s._companyId===companyId);
   if(!checked||!sale||stockBlocked(sale)||sale.approval_status==='Approved'||dispatchFor(sale)||isVoided(sale)){
    button.disabled=false;
    return actionMessage('Approval stopped. Check the current order status and stock.');
   }
  }
  const detail={company_id:companyId,source_sale_id:sale.id,order_id:orderId(sale),platform_order_id:sale.order_id||null,
   order_date:sale.date,channel:channelName(sale),customer_id:sale.customer_id||null,
   customer_name:customerName(sale),customer_mobile:c?.mobile||null,customer_email:c?.email||null,
   shipping_address:sale.ship_to_address||[c?.address1,c?.address2,c?.city,c?.state,c?.pincode].filter(Boolean).join(', '),
   product_name:productName(sale),sku:sale.sku||null,quantity:Number(sale.qty)||0,
   order_total:Number(sale.total)||0,invoice_number:sale.invoice_number||null,
   source_snapshot:{sale:JSON.parse(JSON.stringify(sale)),customer:c?{name:c.name,email:c.email,mobile:c.mobile,address1:c.address1,city:c.city,state:c.state,pincode:c.pincode}:null}
  };
  try{
   const result=await db.from('gr_dispatch_orders').insert(detail).select('*').single();
   if(result.error)throw Error(result.error.code==='23505'?'Already approved in Dispatch':result.error.message);
   const saved=adapter.saveApproved(companyId,id,result.data);
   if(!saved)actionMessage('Approved in the shared Dispatch queue, but local browser state could not be saved.');
   else actionMessage('Approved and moved to Dispatch');
   await delayedRefresh();
  }catch(error){actionMessage('Approval failed: '+error.message);watchInventory()}
  finally{button.disabled=false}
 }
 async function openPacking(id){
  const order=dispatchRows.find(x=>x.id===id);
  if(!order)return actionMessage('Dispatch order not found');
  if(!window.GreenRichDocuments?.packingHtml||!window.GreenRichInvoices?.savePaper)
   return actionMessage('Packing Slip PDF module has not loaded. Refresh CRM.');
  root.querySelector('#gr-packing-dialog')?.remove();
  const modal=document.createElement('dialog');modal.id='gr-packing-dialog';modal.className='gr-packing-dialog';
  modal.innerHTML='<div class="gr-packing-tools"><div><h2>Packing Slip · '+esc(order.order_id)+'</h2><p>Customer: '+esc(order.customer_name||'—')+'</p></div>'+
   '<div class="gr-packing-actions"><button type="button" class="btn soft" data-pack-close>Close</button>'+
   (canDispatch?'<button type="button" class="btn soft" data-pack-save>Save packing details</button>':'')+
   '<button type="button" class="btn primary" data-pack-download disabled>Download PDF</button></div></div>'+
   '<section class="gr-packing-fields"><h3>Order packing details</h3><p>Fill these details for this dispatch order; they are included in the PDF.</p>'+
   '<form id="gr-pack-form" class="gr-packing-edit-grid">'+
   '<label>Number of cartons <input name="cartons" type="number" min="1" max="99999" required></label>'+
   '<label>Gross weight (kg) <input name="weight" type="number" min="0" max="100000" step="0.001" placeholder="Optional"></label>'+
   '<label>Package dimensions <input name="dimensions" maxlength="200" placeholder="e.g. 60 × 40 × 40 cm"></label>'+
   '<label>Packed by <input name="packedBy" maxlength="160" placeholder="Employee name"></label>'+
   '<label>Packing date <input name="date" type="date" required></label>'+
   '<label class="wide">Handling instructions <textarea name="instructions" maxlength="2000" rows="2" placeholder="Handle with care / Keep upright"></textarea></label>'+
   '</form><p id="gr-packing-status" role="status"></p></section>'+
   '<div class="gr-packing-preview"><div id="gr-packing-document">Preparing packing slip…</div></div>';
  root.append(modal);modal.addEventListener('close',()=>modal.remove());
  modal.querySelector('[data-pack-close]').onclick=()=>modal.close();
  modal.showModal();
  try{
   const [_,sellerLoad,details]=await Promise.all([
    window.GreenRichDocuments.load(db,[order.company_id]),
    window.GreenRichInvoices.load(db),
    db.from('gr_dispatch_packing_details').select('*').eq('dispatch_id',id).maybeSingle()
   ]);
   if(details.error)throw Error('Cannot read packing details: '+details.error.message);
   if(!modal.isConnected)return;
   const seller=window.GreenRichInvoices.currentProfile(order.company_id),
    form=modal.querySelector('#gr-pack-form'),status=modal.querySelector('#gr-packing-status'),
    download=modal.querySelector('[data-pack-download]');
   const saved=details.data||{};
   form.elements.namedItem('cartons').value=saved.carton_count||1;
   form.elements.namedItem('weight').value=saved.gross_weight_kg??'';
   form.elements.namedItem('dimensions').value=saved.package_dimensions||'';
   form.elements.namedItem('packedBy').value=saved.packed_by||'';
   form.elements.namedItem('date').value=saved.packing_date||date();
   form.elements.namedItem('instructions').value=saved.handling_instructions||'';
   for(const input of form.querySelectorAll('input,textarea'))input.readOnly=!canDispatch;
   let dirty=false;
   function payload(){
    const a=new FormData(form),cartons=Number(a.get('cartons')),weight=String(a.get('weight')||'').trim();
    if(!Number.isInteger(cartons)||cartons<1||cartons>99999)throw Error('Enter a valid carton count.');
    if(weight&&(!Number.isFinite(Number(weight))||Number(weight)<0||Number(weight)>100000))throw Error('Invalid gross weight.');
    if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(a.get('date')||'')))throw Error('Choose a packing date.');
    return {
     carton_count:cartons,gross_weight_kg:weight?Number(weight):null,
     package_dimensions:String(a.get('dimensions')||''),packed_by:String(a.get('packedBy')||''),
     packing_date:String(a.get('date')),handling_instructions:String(a.get('instructions')||'')
    };
   }
   function preview(){
    try{
     const values=payload();
     modal.querySelector('#gr-packing-document').innerHTML=window.GreenRichDocuments.packingHtml({...order,...values},seller);
     download.disabled=false;status.textContent=dirty?'Preview updated. Save to keep these packing details.':'Packing Slip ready for PDF.';
    }catch(error){download.disabled=true;status.textContent=error.message}
   }
   async function persist(){
    const values=payload();
    const res=await db.rpc('gr_dispatch_save_packing',{
     p_dispatch:id,p_cartons:values.carton_count,p_weight:values.gross_weight_kg,
     p_dimensions:values.package_dimensions,p_packed_by:values.packed_by,
     p_packing_date:values.packing_date,p_instructions:values.handling_instructions
    });
    if(res.error)throw Error(res.error.message);
    dirty=false;status.textContent='Packing details saved to this dispatch order.';
    return values;
   }
   form.addEventListener('input',()=>{dirty=true;preview()});
   form.addEventListener('change',()=>{dirty=true;preview()});
   modal.querySelector('[data-pack-save]')?.addEventListener('click',async event=>{
    const button=event.currentTarget;button.disabled=true;
    try{await persist();actionMessage('Packing details saved')}
    catch(error){status.textContent='Save failed: '+error.message;actionMessage(error.message)}
    finally{button.disabled=false}
   });
   download.onclick=async event=>{
    const button=event.currentTarget;button.disabled=true;
    try{
     if(canDispatch&&dirty)await persist();
     await window.GreenRichInvoices.savePaper(modal.querySelector('#gr-packing-paper'),'Packing-Slip-'+order.order_id);
     actionMessage('Packing Slip PDF downloaded');
    }catch(error){status.textContent='PDF error: '+error.message;actionMessage(error.message)}
    finally{button.disabled=false}
   };
   preview();
  }catch(error){
   modal.querySelector('#gr-packing-document').textContent='Packing slip unavailable: '+error.message;
   actionMessage(error.message);
  }
 }
 function updateServiceFields(){
  const form=q('#gr-dispatch-editor-form'),panel=q('#gr-dispatch-service-panel'),extra=q('#gr-dispatch-service-extra');
  if(!form||!panel||!extra)return;
  const delivery=form.elements.namedItem('status')?.value==='Delivered';
  const required=delivery&&form.elements.namedItem('service_followup')?.value==='yes';
  panel.hidden=!delivery;
  extra.hidden=!required;
  for(const name of ['service_assignee','service_due']){
   const input=form.elements.namedItem(name);if(input)input.required=required;
  }
 }
 async function loadServicePeople(company){
  const select=q('#gr-dispatch-service-person');if(!select)return;
  select.innerHTML='<option value="">Loading available employees…</option>';
  const response=await db.rpc('gr_field_followup_directory',{p_company:company});
  if(response.error){select.innerHTML='<option value="">Unable to load employees</option>';throw Error(response.error.message)}
  const persons=(response.data||[]).filter(p=>p.id&&p.full_name).sort((a,b)=>a.full_name.localeCompare(b.full_name));
  select.innerHTML='<option value="">Select service employee</option>'+persons.map(p=>
   '<option value="'+esc(p.id)+'">'+esc(p.full_name)+'</option>').join('');
  if(!persons.length)actionMessage('No active employee found for this company. Check Admin user access.');
 }
 async function openDispatch(id,readonly=false){
  const order=dispatchRows.find(item=>item.id===id);
  if(!order)return actionMessage('Dispatch record not found; refresh first');
  selectedDispatch=id;
  const linked=serviceFor(order),locked=!canDispatch||order.status==='Delivered'||order.status==='Cancelled';
  q('#gr-dispatch-editor-title').textContent=(locked?'Dispatch details · ':'Update dispatch · ')+order.order_id;
  q('#gr-dispatch-editor-info').innerHTML='<p><strong>'+esc(order.customer_name||'Customer')+'</strong> · '+esc(order.product_name)+' · '+num(order.quantity)+' units</p><p>'+esc(adapter.companyLabel(order.company_id))+' · '+money(order.order_total)+' · '+esc(order.shipping_address||'Shipping address not recorded')+'</p>'+
   '<p>Approved: '+esc(new Date(order.approved_at).toLocaleString('en-IN'))+'</p>'+
   (linked?'<p><b>Service decision:</b> '+(linked.needs_service?'Service follow-up assigned':'No service follow-up needed')+
     (linked.due_at?' · '+esc(new Date(linked.due_at).toLocaleString('en-IN')):'')+'</p>':'');
  const form=q('#gr-dispatch-editor-form');
  for(const field of ['status','courier_name','tracking_number','tracking_url','dispatch_note']){
   const element=form.elements.namedItem(field);
   if(element){element.value=order[field]|| (field==='status'?'Pending':'');element.disabled=locked}
  }
  form.elements.namedItem('service_followup').value=linked?.needs_service?'yes':'no';
  form.elements.namedItem('service_followup').disabled=locked;
  form.elements.namedItem('service_due').value='';
  form.elements.namedItem('service_notes').value='';
  const person=form.elements.namedItem('service_assignee');
  person.innerHTML='<option value="">Select service employee</option>';
  person.disabled=locked;
  const button=form.querySelector('button[type="submit"]');button.hidden=locked;
  updateServiceFields();
  q('#gr-dispatch-editor').showModal();
  if(!locked){
   try{await loadServicePeople(order.company_id)}catch(error){actionMessage('Service employee list: '+error.message)}
   updateServiceFields();
  }
 }
 async function saveDispatch(event){
  event.preventDefault();if(!canDispatch)return actionMessage('Your role cannot update Dispatch');
  const current=dispatchRows.find(r=>r.id===selectedDispatch);
  if(!current)return actionMessage('Dispatch order missing');
  if(['Delivered','Cancelled'].includes(current.status))return actionMessage('Delivered or cancelled orders are locked. Open Details to review.');
  const form=event.currentTarget,values=Object.fromEntries(new FormData(form).entries());
  for(const key of Object.keys(values))values[key]=text(values[key]);
  if(!['Pending','Packed','Shipped','Delivered'].includes(values.status))return actionMessage('Invalid stage');
  const sequence=['Pending','Packed','Shipped','Delivered'];
  if(sequence.indexOf(values.status)<sequence.indexOf(current.status))return actionMessage('Cannot move a dispatched order backward');
  if(values.status==='Delivered'&&current.status!=='Shipped')return actionMessage('Mark the order Shipped before Delivered');
  if(['Shipped','Delivered'].includes(values.status)&&(!values.courier_name||!values.tracking_number))
   return actionMessage('Courier and tracking number are required to ship');
  if(values.tracking_url&&!safeUrl(values.tracking_url))return actionMessage('Use a valid http/https tracking URL');
  const serviceRequired=values.status==='Delivered'&&values.service_followup==='yes';
  if(serviceRequired&&(!values.service_assignee||!values.service_due))return actionMessage('Choose a service person and follow-up date');
  const button=form.querySelector('button[type="submit"]');button.disabled=true;
  try{
   if(values.status==='Delivered'){
    const date=serviceRequired?new Date(values.service_due):null;
    if(serviceRequired&&(!Number.isFinite(date.getTime())||date.getTime()<Date.now()-60000))
     throw Error('Choose a valid future date for service follow-up');
    const done=await db.rpc('gr_dispatch_deliver_with_service',{
     p_dispatch:selectedDispatch,p_courier:values.courier_name,p_tracking:values.tracking_number,
     p_url:values.tracking_url||null,p_note:values.dispatch_note||null,p_service:serviceRequired,
     p_assignee:serviceRequired?values.service_assignee:null,
     p_due:serviceRequired?date.toISOString():null,p_service_note:serviceRequired?values.service_notes||'':''
    });
    if(done.error)throw Error(done.error.message);
    q('#gr-dispatch-editor').close();await delayedRefresh();
    actionMessage(serviceRequired?'Delivered. Service visit created and assigned to employee.':'Delivered. No service follow-up required.');
    if(serviceRequired)window.GreenRichShell?.openPage?.('service');
    return;
   }
   const payload={status:values.status,courier_name:values.courier_name||null,tracking_number:values.tracking_number||null,
    tracking_url:values.tracking_url||null,dispatch_note:values.dispatch_note||null,updated_at:new Date().toISOString()};
   if(values.status==='Shipped'&&!current.dispatched_at)payload.dispatched_at=new Date().toISOString();
   const response=await db.from('gr_dispatch_orders').update(payload).eq('id',selectedDispatch).eq('status',current.status).select('*').single();
   if(response.error)throw Error(response.error.message);
   q('#gr-dispatch-editor').close();await delayedRefresh();actionMessage('Dispatch updated: '+values.status);
  }catch(error){actionMessage('Dispatch update failed: '+error.message)}
  finally{button.disabled=false}
 }
 async function changeDispatchRecord(id,remove=false){
  if(!canDispatch)return actionMessage('Dispatch management permission required');
  const order=dispatchRows.find(r=>r.id===id);
  if(!order||!validCompany(order.company_id))return actionMessage('Dispatch record not available');
  if(remove&&order.status!=='Cancelled')return actionMessage('Cancel dispatch before deleting it');
  if(!remove&&order.status==='Cancelled')return actionMessage('Dispatch is already cancelled');
  if(remove&&serviceFor(order))return actionMessage('Dispatch has linked service records. Resolve those records before deletion');
  if(remove&&order.invoice_number&&!window.confirm('Invoice '+order.invoice_number+' is linked to this cancelled dispatch. Deleting dispatch does NOT delete or void that invoice. Keep invoice records for accounts and statutory audit. Continue deleting dispatch only?'))return;
  const message=remove?'Permanently delete cancelled dispatch '+order.order_id+'? The linked invoice, if any, will be retained. This cannot be undone.':('Cancel dispatch '+order.order_id+'?'+(order.invoice_number?' Invoice '+order.invoice_number+' will be retained and MUST be voided separately in Accounts; cancellation here does not void an issued invoice.':'')+' The original Sales Order will remain in the system.');
  if(!window.confirm(message))return;
  try{
   const query=remove?db.from('gr_dispatch_orders').delete():db.from('gr_dispatch_orders').update({status:'Cancelled',updated_at:new Date().toISOString()});
   const response=await query.eq('id',id).eq('company_id',order.company_id).eq('status',order.status).select('id');
   if(response.error)throw Error(response.error.message);
   if(!response.data?.length)throw Error('No record changed. Refresh and check permissions.');
   await delayedRefresh();
   actionMessage(remove?'Cancelled dispatch deleted':'Dispatch cancelled');
  }catch(error){actionMessage('Dispatch operation failed: '+error.message)}
 }
 function exportFiltered(){
  const cols=dataColumns.filter(([id])=>getSelectedColumns().includes(id));
  const rows=filteredSales().filter(selectedSales);
  const heads=['Order date','Order ID','Platform order ID','Company','Customer','Email','Mobile','Product','Channel','Quantity','Approval','Sales status','Taxable','GST','Shipping','Total','Invoice'];
  const values=rows.map(s=>{const c=customer(s);return [s.date,orderId(s),s.order_id||'',companyName(s),customerName(s),c?.email||'',c?.mobile||'',productName(s),channelName(s),s.qty,approvalStatus(s),s.status,s.taxable,s.tax_amount,s.shipping_charge,s.total,s.invoice_number||'']});
  const csv=[heads,...values].map(row=>row.map(value=>{let v=String(value??'');if(/^[\s]*[=+@\-\t]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'}).join(',')).join('\r\n');
  const link=document.createElement('a'),blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'});
  link.href=URL.createObjectURL(blob);link.download='greenrich-filtered-orders-'+date()+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
  actionMessage('Exported '+rows.length+' filtered orders');
 }
 function inspectSalesOrder(id,company){
  const sale=getRows().find(s=>s.id===id&&s._companyId===company);
  if(!sale){actionMessage('Sales order is no longer available. Use manual Refresh to check current records.');return}
  const bill=customer(sale)||{};
  const sourceId=sale.internal_order_id||orderKey(sale);
  const lines=getRows().filter(s=>s._companyId===company&&(s.internal_order_id||orderKey(s))===sourceId);
  const totals=lines.reduce((sum,s)=>({taxable:sum.taxable+(Number(s.taxable)||0),tax:sum.tax+(Number(s.tax_amount)||0)+(Number(s.shipping_tax_amount)||0),
   shipping:sum.shipping+(Number(s.shipping_charge)||0),total:sum.total+(Number(s.total)||0)}),{taxable:0,tax:0,shipping:0,total:0});
  let dialog=root.querySelector('#gr-enterprise-order-dialog');
  if(!dialog){dialog=document.createElement('dialog');dialog.id='gr-enterprise-order-dialog';dialog.className='gr-enterprise-order-dialog';root.append(dialog)}
  dialog.innerHTML='<div class="gr-enterprise-order-detail"><header><div><small>SALES ORDERS / RECORD DETAILS</small><h2>'+esc(orderId(sale))+'</h2><p>'+esc(customerName(sale))+' · '+esc(companyName(sale))+'</p></div><button type="button" data-sales-close aria-label="Close order details">✕</button></header>'+
   '<div class="gr-enterprise-detail-grid">'+[
    ['Customer',customerName(sale)],['Order date',sale.date||'—'],['Order status',approvalStatus(sale)],
    ['Channel',channelName(sale)],['Company',companyName(sale)],['Marketplace / Manual ID',sale.order_id||'—'],
    ['Reference by',sale.salesperson_name||sale.salesperson_id||'—'],['Invoice',sale.invoice_number||'—'],['Customer type',bill.type||'—'],
    ['GSTIN',bill.gstin||'—'],['Mobile',[bill.mobile,bill.mobile2].filter(Boolean).join(' / ')||'—'],['Email',bill.email||'—'],
    ['Billing address',[bill.address1,bill.address2,bill.city,bill.state,bill.pincode].filter(Boolean).join(', ')||'—'],
    ['Source',bill.source||'—'],['Customer tags',(bill.tag_names||adapter.getTags().filter(t=>bill.tag_ids?.includes(t.id)).map(t=>t.name)).join(', ')||'—'],
    ['Payment terms',sale.payment_terms||'—'],['Ship to',[sale.ship_to_name,sale.ship_to_address,sale.ship_to_state,sale.ship_to_phone].filter(Boolean).join(', ')||'Billing address'],
    ['Courier',sale.dispatched_through||'—'],['Shipping GST',money(sale.shipping_tax_amount||0)],['Order notes',sale.notes||'—']
   ].map(([name,value])=>'<div><small>'+esc(name)+'</small><strong>'+esc(value)+'</strong></div>').join('')+'</div>'+
   '<h3>Order line items</h3><div class="gr-enterprise-detail-table"><table><thead><tr><th>Product / SKU</th><th>Qty</th><th>Taxable</th><th>GST</th><th>Total</th></tr></thead><tbody>'+
   lines.map(s=>'<tr><td><strong>'+esc(productName(s))+'</strong><small>'+esc([s.sku,'HSN '+(s.hsn||'—'),money(s.unit_price)+' per unit','GST '+num(s.tax_rate||0)+'%'].filter(Boolean).join(' · '))+'</small></td><td>'+num(s.qty)+'</td><td>'+money(s.taxable)+'</td><td>'+money(s.tax_amount)+'</td><td>'+money(s.total)+'</td></tr>').join('')+
   '</tbody></table></div><div class="gr-enterprise-detail-totals"><div>Taxable <strong>'+money(totals.taxable)+'</strong></div><div>GST <strong>'+money(totals.tax)+'</strong></div><div>Shipping <strong>'+money(totals.shipping)+'</strong></div><div class="total">Grand Total <strong>'+money(totals.total)+'</strong></div></div>'+
   '<footer><button type="button" class="btn soft" data-sales-close>Close</button></footer></div>';
  if(canApprove&&!dispatchFor(sale)&&!sale.approval_status&&!isVoided(sale)&&!stockBlocked(sale)){
   const approve=document.createElement('button');approve.type='button';approve.className='btn primary';approve.textContent='Approve & send to Dispatch';
   approve.onclick=()=>{dialog.close();void approveOrder(id,company,approve)};
   dialog.querySelector('footer').prepend(approve);
  }
  dialog.querySelectorAll('[data-sales-close]').forEach(b=>b.onclick=()=>dialog.close());
  if(!dialog.open)dialog.showModal();
 }
 function connect(){
  const salesTabs=q('#gr-sales-status-tabs');
  if(salesTabs)salesTabs.onclick=e=>{const b=e.target.closest('[data-sales-status]');if(!b)return;salesViewStatus=b.dataset.salesStatus;renderSales()};
  const density=q('.gr-enterprise-density');
  if(density)density.onclick=e=>{const b=e.target.closest('[data-sales-density]');if(!b)return;
   const mode=b.dataset.salesDensity;root.classList.toggle('gr-enterprise-comfortable',mode==='comfortable');
   density.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  };
  q('#orders-columns-choices').addEventListener('change',e=>{
   const input=e.target.closest('[data-column]');if(!input)return;
   const keys=[...q('#orders-columns-choices').querySelectorAll('[data-column]:checked')].map(x=>x.dataset.column);
   if(!keys.length){input.checked=true;return actionMessage('At least one column must stay visible')}
   saveColumns(keys);renderSales();
  });
  q('#orders-columns-toggle').onclick=()=>{
   const panel=q('#orders-columns-panel');panel.hidden=!panel.hidden;
   q('#orders-columns-toggle').setAttribute('aria-expanded',String(!panel.hidden));
  };
  q('#orders-columns-default').onclick=()=>{saveColumns(defaults);renderColumns();renderSales()};
  q('#orders-reset').onclick=()=>{
   q('#orders-period').value='month';q('#orders-company').value='all';q('#orders-product').value='all';q('#sales-channel-filter').value='all';
   q('#orders-from').value='';q('#orders-to').value='';q('#sales-search').value='';renderSales();
  };
  ['orders-period','orders-company','sales-channel-filter','orders-product'].forEach(id=>q('#'+id).onchange=renderSales);
  ['orders-from','orders-to'].forEach(id=>q('#'+id).onchange=()=>{
   if(q('#orders-from').value||q('#orders-to').value)q('#orders-period').value='custom';renderSales();
  });
  ['dispatch-period','dispatch-status-filter','dispatch-company-filter','dispatch-source-filter','dispatch-channel-filter','dispatch-product-filter'].forEach(id=>{const el=q('#'+id);if(el)el.onchange=renderDispatch});
  ['dispatch-from','dispatch-to'].forEach(id=>{const el=q('#'+id);if(el)el.onchange=()=>{q('#dispatch-period').value='custom';renderDispatch()}});
  ['dispatch-search','dispatch-customer-filter','dispatch-tag-filter','dispatch-employee-filter','dispatch-min-amount','dispatch-max-amount'].forEach(id=>{const el=q('#'+id);if(el)el.oninput=renderDispatch});
  q('#dispatch-clear-filters').onclick=()=>{['dispatch-period','dispatch-status-filter','dispatch-company-filter','dispatch-source-filter','dispatch-channel-filter','dispatch-product-filter'].forEach(id=>q('#'+id).value='all');['dispatch-from','dispatch-to','dispatch-search','dispatch-customer-filter','dispatch-tag-filter','dispatch-employee-filter','dispatch-min-amount','dispatch-max-amount'].forEach(id=>q('#'+id).value='');renderDispatch()};
  q('#sales-search').oninput=renderSales;
  q('#orders-export').onclick=exportFiltered;
  q('#orders-scroll-left').onclick=()=>q('#orders-horizontal-scroll').scrollBy({left:-440,behavior:'smooth'});
  q('#orders-scroll-right').onclick=()=>q('#orders-horizontal-scroll').scrollBy({left:440,behavior:'smooth'});
  q('#dispatch-refresh').onclick=()=>void delayedRefresh().catch(e=>actionMessage(e.message));
  q('#dispatch-status-filter').onchange=renderDispatch;q('#dispatch-company-filter').onchange=renderDispatch;
  q('#dispatch-search').oninput=renderDispatch;
  q('#gr-customer-history-close').onclick=()=>q('#gr-customer-history-dialog').close();
  q('#gr-dispatch-editor-close').onclick=()=>q('#gr-dispatch-editor').close();
  q('#gr-dispatch-editor-form').onsubmit=saveDispatch;
  q('#gr-dispatch-stage').onchange=updateServiceFields;
  q('#gr-dispatch-service-choice').onchange=updateServiceFields;
  root.addEventListener('click',event=>{
   const approve=event.target.closest('[data-approve-order]');
   if(approve&&root.contains(approve)){void approveOrder(approve.dataset.approveOrder,approve.dataset.approveCompany,approve);return}
   const customerButton=event.target.closest('[data-customer-history]');
   if(customerButton&&root.contains(customerButton)){showCustomer(customerButton.dataset.customerHistory,customerButton.dataset.customerSale);return}
   const packing=event.target.closest('[data-packing-slip]');
   if(packing&&root.contains(packing)){void openPacking(packing.dataset.packingSlip);return}
   const service=event.target.closest('[data-open-service]');
   if(service&&root.contains(service)){window.GreenRichShell?.openPage?.('service');return}
   const cancel=event.target.closest('[data-dispatch-cancel]');if(cancel&&root.contains(cancel)){void changeDispatchRecord(cancel.dataset.dispatchCancel);return}
   const del=event.target.closest('[data-dispatch-delete]');if(del&&root.contains(del)){void changeDispatchRecord(del.dataset.dispatchDelete,true);return}
   const edit=event.target.closest('[data-dispatch-edit]');
   if(edit&&root.contains(edit)){openDispatch(edit.dataset.dispatchEdit);return}
   const details=event.target.closest('[data-dispatch-details]');
   if(details&&root.contains(details)){openDispatch(details.dataset.dispatchDetails,true);return}
   const orderRow=event.target.closest('tr[data-sales-inspect]');
   if(orderRow&&root.contains(orderRow)&&!event.target.closest('button,a,input,select,textarea,[role="menuitem"]'))inspectSalesOrder(orderRow.dataset.salesInspect,orderRow.dataset.salesInspectCompany);
  });
  q('#sales-table').addEventListener('keydown',event=>{if(event.key!=='Enter'&&event.key!==' ')return;
   if(event.target.matches('tr[data-sales-inspect]')){event.preventDefault();inspectSalesOrder(event.target.dataset.salesInspect,event.target.dataset.salesInspectCompany)}
  });
 }
 async function mount(container,{client,companies,approve,dispatch,source}){
  root=container;db=client;adapter=source;allowed=[...new Set(companies||[])];canApprove=Boolean(approve);canDispatch=Boolean(dispatch);
  if(!root||!db||!allowed.length)throw Error('Sales operations requires company access and a signed-in session');
  fill('#dispatch-company-filter','All assigned companies',allowed.map(id=>[id,adapter.companyLabel(id)]),false);
  ++stockVersion;stockMap.clear();stockFingerprint='';stockFailed=false;
  clearInterval(stockTimer);
  document.removeEventListener('visibilitychange',watchInventory);
  document.addEventListener('visibilitychange',watchInventory);
  stockTimer=setInterval(watchInventory,15000);
  renderColumns();connect();watchInventory();
  try{await delayedRefresh()}catch(error){actionMessage(error.message);renderSales();renderDispatch()}
 }
 window.GreenRichSalesOps={mount,renderSales:renderWithInventory,renderDispatch,getDispatchRows:()=>dispatchRows.slice(),refresh:delayedRefresh,filterPeriod,isApproved:(companyId,id)=>dispatchRows.some(r=>r.company_id===companyId&&r.source_sale_id===id)};
})();
