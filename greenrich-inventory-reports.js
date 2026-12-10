(function(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const key=v=>String(v??'').trim().toLowerCase();
 const num=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
 const n=v=>Math.round(Number(v||0)*1000)/1000;
 const format=v=>v===null||v===undefined?'—':n(v).toLocaleString('en-IN',{maximumFractionDigits:3});
 const date=v=>{const d=new Date(v||'');return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):''};
 const today=()=>new Date().toISOString().slice(0,10);
 const codes=i=>[i.code,...(Array.isArray(i.material?.sku_aliases)?i.material.sku_aliases:[])].map(key);
 const matches=(item,p)=>{
  if(!p||typeof p!=='object')return false;
  const id=p.material_id??p.product_id??p.item_id;
  if(id!==undefined&&id!==null&&String(id)===String(item.id))return true;
  const code=p.sku??p.code??p.product_code??p.material_code??p.output_product_code??p.output_material_code;
  return code!==undefined&&code!==null&&codes(item).includes(key(code));
 };
 const matchRecord=(item,row)=>row&&row.company_id===item.company_id&&matches(item,row.payload||row);
 const cancelled=s=>['cancelled','canceled','rejected','void','deleted','draft'].includes(key(s));
 const finished=s=>['received','closed','completed','done','delivered','finished','dispatched'].includes(key(s));
 const label=(k,x)=>k==='po'?'Purchase Order':k==='grn'?'Goods Receipt':k==='so'?'Sales Order':k==='mo'?'Manufacturing Order':k==='dispatch'?'Dispatch':k==='work'?'Work Order':k==='job'?'Job Work':k==='stock_move'?'Stock Movement':'Production Entry';
 function build(item,sources){
  const events=[],moves=[],unit=item.unit||'nos',s=sources||{};
  const push=(o)=>{if(!Number.isFinite(o.qty)||!o.qty)return;events.push(o)};
  const pos=(s.pos||[]).filter(r=>r.company_id===item.company_id);
  pos.forEach(d=>{
   if(cancelled(d.status)||finished(d.status))return;
   (d.payload?.lines||[]).forEach(l=>{
    if(!matches(item,l))return;
    const remaining=n(Math.max(0,Number(l.quantity||0)-Number(l.received||0)));
    if(!remaining)return;
    push({kind:'po',id:d.id,ref:d.number||'PO',event:'Purchase expected',qty:remaining,date:date(d.payload?.delivery_date||d.created_at),state:d.status||'Pending',usedBy:d.payload?.vendor?.name||'',origin:'planned'});
   });
  });
  (s.mos||[]).forEach(m=>{
   if(m.company_id!==item.company_id||cancelled(m.status)||finished(m.status))return;
   if(matches(item,{product_code:m.payload?.product_code,product_id:m.payload?.product_id})){
    const qty=Math.max(0,Number(m.payload?.quantity||0)-Number(m.payload?.quantity_done||m.payload?.qty_done||0));
    if(qty>0)push({kind:'mo',id:m.id,ref:'MO-'+String(m.mo_number||m.id).slice(0,15),event:'Manufacturing expected',qty:n(qty),date:date(m.payload?.scheduled_at||m.created_at),state:m.status,usedBy:m.payload?.source||'',origin:'planned'});
   }
   if(['confirmed','in progress','in_progress'].includes(key(m.status))){
    (m.payload?.components||[]).forEach(l=>{
     if(!matches(item,{product_code:l.code,material_id:l.material_id}))return;
     const qty=Math.max(0,Number(l.qty||0))*Math.max(1,Number(m.payload?.quantity||1));
     if(qty>0)push({kind:'mo',id:m.id,ref:'MO-'+String(m.mo_number||m.id).slice(0,15),event:'Needed by manufacturing',qty:-n(qty),date:date(m.payload?.scheduled_at||m.created_at),state:m.status,usedBy:m.payload?.product_name||m.payload?.product_code||'',origin:'planned'});
    });
   }
  });
  const salesAvailable=Array.isArray(s.sales),dispatchAvailable=Array.isArray(s.dispatch);
  const openDs=(s.dispatch||[]).filter(d=>d.company_id===item.company_id&&matches(item,d)&&!cancelled(d.status)&&!finished(d.status));
  const dispatchSaleIds=new Set(openDs.map(x=>String(x.source_sale_id||'')).filter(Boolean));
  if(salesAvailable) (s.sales||[]).filter(r=>matchRecord(item,r)).forEach(r=>{
   const p=r.payload||{},st=key(p.status);
   if(['pending','approved','confirmed','processing','ready to dispatch','partially dispatched','partly dispatched'].includes(st)&&!dispatchSaleIds.has(String(r.record_id))){
    push({kind:'so',id:r.record_id,ref:String(p.order_id||'SO-'+String(r.record_id).slice(0,8)),event:'Sales order outgoing',qty:-n(Math.max(0,Number(p.qty||0))),date:date(p.delivery_date||p.date||p.order_date),state:p.status,usedBy:p.customer_name||p.channel_name||'',origin:'planned'});
   }
  });
  openDs.forEach(r=>push({kind:'dispatch',id:r.id,ref:r.order_id||r.platform_order_id||'Dispatch-'+String(r.id).slice(0,8),event:'Reserved for dispatch',qty:-n(Math.max(0,Number(r.quantity||0))),date:date(r.order_date||r.updated_at),state:r.status,usedBy:r.customer_name||'',origin:'planned'}));
  const demand=num(item.material?.forecast_demand??item.material?.forecast_qty);
  if(demand!==null&&demand>0){
   const d=new Date();d.setDate(d.getDate()+30);
   push({kind:'forecast',id:'forecast',ref:'Forecast demand',event:'Planned consumption (30 days)',qty:-demand,date:d.toISOString().slice(0,10),state:'Forecast',usedBy:'Demand forecast',origin:'planned'});
  }
  (s.productionEvents||[]).forEach(e=>{
   if(e.company_id!==item.company_id||!(String(e.material_id||'')===String(item.id)||codes(item).includes(key(e.material_id))||String(e.product_id||'')===String(item.id)||codes(item).includes(key(e.product_id))))return;
   const q=num(e.quantity);if(q===null||q===0)return;
   const type=key(e.movement);
   moves.push({kind:'production_event',id:e.id,ref:e.reference||e.movement,detail:e.movement,qty:q,date:date(e.created_at),time:e.created_at,state:'Posted',by:e.actor||'',location:'Production ledger',bucket:q>0?'in':'out'});
  });
  (s.movements||[]).forEach(m=>{
   if(m.company_id!==item.company_id||!((String(m.item_id)===String(item.id)&&m.item_kind===(item.stockKind||item.stage))||codes(item).includes(key(m.item_code))))return;
   const q=num(m.quantity);if(q===null)return;
   const kind=key(m.action);
   // A verified physical COUNT is a balance, not an inbound receipt. A location
   // transfer changes two locations, but never changes consolidated on-hand.
   const transfer=kind==='transfer';
   moves.push({kind:'stock_move',id:m.id,ref:m.reference||m.action,detail:m.action,qty:q,date:date(m.posted_at),time:m.posted_at,state:transfer?'Transferred':kind==='verified_count'?'Physical count':'Posted',by:m.actor||'',location:(m.from_location||'Stores')+' → '+(m.to_location||'Stores'),bucket:transfer?'transfer':kind==='verified_count'?'count':q>=0?'in':'out'});
  });
  events.sort((a,b)=>(a.date||'').localeCompare(b.date||'')||String(a.ref).localeCompare(String(b.ref)));
  moves.sort((a,b)=>String(b.time||'').localeCompare(String(a.time||'')));
  return {events,moves,unit,salesAvailable,dispatchAvailable,mosAvailable:Array.isArray(s.mos)};
 }
 function totals(item,sources,old){
  const d=build(item,sources),e=d.events;
  const inc=n(e.filter(x=>x.qty>0).reduce((a,x)=>a+x.qty,0));
  const out=d.salesAvailable&&d.dispatchAvailable?n(-e.filter(x=>x.qty<0).reduce((a,x)=>a+x.qty,0)):null;
  const hand=num(item.aggregate),forecast=hand===null||out===null?null:n(hand+inc-out);
  const physicalIn=n(d.moves.filter(x=>x.bucket==='in').reduce((a,x)=>a+Math.max(0,x.qty),0));
  const physicalOut=n(-d.moves.filter(x=>x.bucket==='out').reduce((a,x)=>a+Math.min(0,x.qty),0));
  return {...old,onHand:hand,incoming:inc,outgoing:out,forecast,physicalIn,physicalOut,transferCount:d.moves.filter(x=>x.bucket==='transfer').length,moveCount:d.moves.length};
 }
 function crumb(item,name){
  return '<nav class="gr-ir-crumb" aria-label="Breadcrumb"><button type="button" data-inv-report-back>Products / '+esc(item.name)+'</button><span>/ '+esc(name)+'</span></nav>';
 }
 const btn=(name,action,disabled)=>'<button type="button" class="gr-ir-btn '+(action==='primary'?'gr-ir-primary':'')+'" data-inv-report-action="'+esc(action)+'"'+(disabled?' disabled':'')+'>'+esc(name)+'</button>';
 function kv(name,value,sub){return '<div class="gr-ir-summary-stat"><span>'+esc(name)+'</span><strong>'+esc(value)+'</strong>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</div>'}
 function tab(label,active,kind){return '<button type="button" class="'+(active?'on':'')+'" data-inv-report-mode="'+esc(kind)+'">'+esc(label)+'</button>'}
 function table(heads,rows,empty){
  return '<div class="gr-ir-table-scroll"><table><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+ (rows.join('')||'<tr><td colspan="'+heads.length+'" class="gr-ir-muted">'+esc(empty||'Nothing to show for this product.')+'</td></tr>')+'</tbody></table></div>';
 }
 const cell=(x)=>'<td>'+x+'</td>';
 const row=(cells,props)=>'<tr'+(props?' '+props:'')+'>'+cells.map(cell).join('')+'</tr>';
 const doclink=e=>['forecast','stock_move','production_event'].includes(e.kind)?esc(e.ref):'<button type="button" class="gr-ir-doc-link" data-inv-doc-kind="'+esc(e.kind)+'" data-inv-doc-id="'+esc(e.id)+'">'+esc(e.ref)+'</button>';
 function chartData(item,sources,detail){
  const d=detail||build(item,sources),days=new Map();
  const empty=k=>({date:k,actualIn:0,actualOut:0,sold:0,plannedIn:0,plannedOut:0,counts:[],hasOnHand:false,records:[]});
  const entry=k=>{const day=k||today();if(!days.has(day))days.set(day,empty(day));return days.get(day)};
  d.events.forEach(e=>{
   const bucket=entry(e.date);
   if(e.qty>0)bucket.plannedIn=n(bucket.plannedIn+e.qty);
   else bucket.plannedOut=n(bucket.plannedOut+Math.abs(e.qty));
   bucket.records.push({ref:e.ref,kind:e.kind,qty:e.qty});
  });
  const postedKeys=new Map();
  d.moves.forEach(e=>{
   // A GRN recorded in both production and warehouse ledgers must not double
   // the chart. Only deduplicate cross-ledger exact matches, never two
   // independent entries within the same ledger.
   if((e.bucket==='in'||e.bucket==='out')&&e.ref){
    const moveKey=[e.date,key(e.ref),n(e.qty)].join('|');
    const origin=e.kind;
    const prev=postedKeys.get(moveKey);
    if(prev&&prev!==origin)return;
    if(!prev)postedKeys.set(moveKey,origin);
   }
   const bucket=entry(e.date);
   if(e.bucket==='count'){
    bucket.counts.push({qty:e.qty,ref:e.ref});
   }else if(e.bucket==='in')bucket.actualIn=n(bucket.actualIn+Math.max(0,e.qty));
   else if(e.bucket==='out')bucket.actualOut=n(bucket.actualOut+Math.max(0,-e.qty));
  });
  // A CRM sale and its delivered dispatch are the same order. Mark it as
  // sold once, and do not duplicate a confirmed physical issue carrying that
  // order's reference in the warehouse/production ledger.
  const completed=(sources.sales||[]).filter(r=>matchRecord(item,r)&&finished(r.payload?.status));
  const delivered=(sources.dispatch||[]).filter(r=>r.company_id===item.company_id&&matches(item,r)&&finished(r.status));
  const saleIds=new Set(completed.map(r=>String(r.record_id)));
  const sales=completed.map(r=>({quantity:Number(r.payload?.qty||0),when:date(r.payload?.date||r.payload?.order_date||r.updated_at),
    ref:String(r.payload?.order_id||r.record_id),ids:[r.record_id,r.payload?.order_id,r.payload?.invoice_number].filter(Boolean)}));
  delivered.filter(r=>!r.source_sale_id||!saleIds.has(String(r.source_sale_id))).forEach(r=>sales.push({
   quantity:Number(r.quantity||0),when:date(r.delivered_at||r.dispatched_at||r.order_date),
   ref:String(r.order_id||r.id),ids:[r.id,r.order_id,r.invoice_number].filter(Boolean)
  }));
  sales.forEach(sale=>{
   if(!Number.isFinite(sale.quantity)||sale.quantity<=0)return;
   const alreadyPosted=d.moves.some(m=>m.bucket==='out'&&sale.ids.some(id=>key(m.ref)===key(id)));
   if(!alreadyPosted)entry(sale.when).sold=n(entry(sale.when).sold+sale.quantity);
  });
  const current=entry(today());current.hasOnHand=true;
  return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
 }
 function plannedSchedule(item,sources,detail,onHand){
  const d=detail||build(item,sources);
  let remaining=onHand===undefined?num(item.aggregate):onHand;
  return d.events.slice().sort((a,b)=>(a.date||'').localeCompare(b.date||'')||String(a.ref).localeCompare(String(b.ref))).map(event=>{
   if(remaining!==null)remaining=n(remaining+event.qty);
   return {...event,balance:remaining};
  });
 }
 function graph(item,sources,detail,onHand,mode,cumulative,unit){
  const entries=detail||build(item,sources),planned=entries.events;
  const incoming=n(planned.filter(e=>e.qty>0).reduce((sum,e)=>sum+e.qty,0));
  const outgoing=entries.salesAvailable&&entries.dispatchAvailable?
   n(-planned.filter(e=>e.qty<0).reduce((sum,e)=>sum+e.qty,0)):null;
  const forecast=onHand===null||outgoing===null?null:n(onHand+incoming-outgoing);
  const u=unit||'nos';
  const levels=[{id:'hand',label:'On Hand',value:onHand,display:format(onHand),desc:'Available stock now',sign:''},
   {id:'incoming',label:'Incoming',value:incoming,display:'+'+format(incoming),desc:'PO / confirmed production',sign:'+'},
   {id:'outgoing',label:'Outgoing',value:outgoing,display:outgoing===null?'—':'−'+format(outgoing),desc:'Sales / planned demand',sign:'−'},
   {id:'forecast',label:'Forecasted',value:forecast,display:format(forecast),desc:'Expected after open orders',sign:'='}];
  const max=Math.max(1,...levels.map(x=>Math.abs(x.value||0)));
  const unknown=levels.some(x=>x.value===null);
  const flowCards=levels.map((v,i)=>{
   const fill=v.value===null?0:Math.abs(v.value)/max*100;
   const h=v.value===0||v.value===null?0:Math.max(7,Math.round(fill));
   return '<div class="gr-ir-flow-stage gr-ir-flow-'+v.id+'">'+
    '<div class="gr-ir-flow-caption">'+esc(v.label)+'</div>'+
    '<div class="gr-ir-flow-quantity">'+esc(v.display)+' <small>'+esc(u)+'</small></div>'+
    '<div class="gr-ir-flow-bar-area"><div class="gr-ir-flow-bar-track">'+
    (h?'<div class="gr-ir-flow-bar-fill" style="height:'+h+'%"></div>':
      '<span class="gr-ir-flow-zero">'+(v.value===null?'Unknown':'0')+'</span>')+
    '</div></div>'+
    '<div class="gr-ir-flow-description">'+esc(v.desc)+'</div></div>'+
    (i<3?'<span class="gr-ir-flow-operator" aria-hidden="true">'+['+','−','='][i]+'</span>':'');
  }).join('');
  const calculation='<div class="gr-ir-flow-formula" role="status">'+
   '<span>'+esc(format(onHand))+'</span> <b>+</b> <span>'+esc(format(incoming))+'</span> <b>−</b> <span>'+esc(format(outgoing))+'</span> <b>=</b> '+
   '<strong class="'+(forecast!==null&&forecast<0?'gr-ir-flow-shortage':'')+'">'+esc(format(forecast))+' '+esc(u)+'</strong></div>';
  const status=forecast!==null&&forecast<0?
   '<p class="gr-ir-flow-alert" role="alert">Stock shortage: '+esc(format(Math.abs(forecast)))+' '+esc(u)+' more are required for the open orders.</p>':
   unknown?'<p class="gr-ir-flow-alert" role="status">One or more stock sources are unavailable. Forecast cannot be confirmed.</p>':
   '<p class="gr-ir-flow-note">This is expected stock after pending purchase, manufacturing and outgoing orders. Physical counts are not extra incoming stock.</p>';
  const schedule=plannedSchedule(item,sources,entries,onHand);
  const first='<div class="gr-ir-plan-point gr-ir-plan-start">'+
   '<div class="gr-ir-plan-date">Today</div><div class="gr-ir-plan-details"><strong>Current stock</strong><small>Stock available now</small></div>'+
   '<div class="gr-ir-plan-change">On Hand</div><div class="gr-ir-plan-balance">'+esc(format(onHand))+' '+esc(u)+'</div></div>';
  const steps=schedule.slice(0,12).map(ev=>{
   const isIncoming=ev.qty>0,amount=(isIncoming?'+':'−')+format(Math.abs(ev.qty));
   const link=['po','so','mo','dispatch','job'].includes(ev.kind)?
    '<button type="button" class="gr-ir-doc-link" data-inv-doc-kind="'+esc(ev.kind)+'" data-inv-doc-id="'+esc(ev.id)+'">'+esc(ev.ref)+'</button>':esc(ev.ref);
   return '<div class="gr-ir-plan-point '+(isIncoming?'gr-ir-plan-in':'gr-ir-plan-out')+'">'+
    '<div class="gr-ir-plan-date">'+esc(ev.date||'Date pending')+'</div>'+
    '<div class="gr-ir-plan-details"><strong>'+link+'</strong><small>'+esc(ev.event)+'</small></div>'+
    '<div class="gr-ir-plan-change">'+amount+' '+esc(u)+'</div>'+
    '<div class="gr-ir-plan-balance '+(ev.balance!==null&&ev.balance<0?'gr-ir-flow-shortage':'')+'">'+esc(format(ev.balance))+' '+esc(u)+'</div></div>';
  }).join('');
  if(mode==='line'){
   return '<section class="gr-ir-stock-visual gr-ir-timeline-visual" aria-label="Date-wise stock forecast">'+
    '<div class="gr-ir-flow-heading"><h3>When will stock come in or go out?</h3>'+
    '<p>Start with On Hand. Each Purchase or Sales Order changes the expected balance.</p></div>'+
    '<div class="gr-ir-plan-labels"><span>Date</span><span>Document / Order</span><span>Stock change</span><span>Expected balance</span></div>'+
    '<div class="gr-ir-plan-list">'+first+steps+'</div>'+
    (!schedule.length?'<p class="gr-ir-empty-schedule">No open incoming or outgoing orders for this product.</p>':'')+
    (schedule.length>12?'<p class="gr-ir-flow-note">Showing the first 12 scheduled movements. The full order list is below.</p>':'')+
    '<div class="gr-ir-timeline-total">Expected stock after all open orders: <strong>'+esc(format(forecast))+' '+esc(u)+'</strong></div>'+
    status+'</section>';
  }
  return '<section class="gr-ir-stock-visual gr-ir-flow-visual" aria-label="Four-step stock forecast">'+
   '<div class="gr-ir-flow-heading"><h3>Stock at a glance</h3><p>How much is here, coming in, going out, and left after open orders?</p></div>'+
   '<div class="gr-ir-flow-grid">'+flowCards+'</div>'+
   calculation+status+
   '<p class="gr-ir-flow-help">Want to see the PO and SO dates? Select <strong>Order Timeline</strong> above. Order numbers are clickable in the table below.</p></section>';
 }
 function forecast(item,sources,metrics,ui){
  const d=build(item,sources),hand=metrics.onHand,unit=item.unit||'nos';
  const forecasted=metrics.forecast,lead=num(item.material?.lead_time??item.material?.delivery_time);
  const val=num(item.material?.cost??item.material?.cost_price);
  const short=Math.max(1,Number(metrics.min||0)-Number(forecasted||0),Number(item.material?.reorder_qty||0));
  const actions='<div class="gr-ir-actions">'+btn('Replenish',item.purchasable?'purchase':'manufacturing',false)+
   btn('Manufacturing Forecast','manufacturing',false)+btn('Update Quantity','stock',false)+'</div>';
  const head='<div class="gr-ir-forecast-header gr-ir-forecast-heading-v3"><div><h2>'+esc(item.name)+'</h2>'+
   '<p>Value On Hand: '+(hand===null||val===null?'Not available':'₹ '+format(hand*val))+'</p></div>'+
   (lead===null?'':'<p class="gr-ir-lead">Replenishment lead time: <b>'+format(lead)+' days</b></p>')+'</div>';
  const mode=ui.mode==='line'?'line':'bar';
  const controls='<div class="gr-ir-forecast-modebar"><span>Stock forecast view</span>'+
   '<div class="gr-ir-forecast-modebuttons" role="group" aria-label="Choose stock forecast view">'+
   '<button type="button" data-inv-report-mode="bar" aria-pressed="'+(mode==='bar')+'" class="'+(mode==='bar'?'active':'')+'">▥ Stock Overview</button>'+
   '<button type="button" data-inv-report-mode="line" aria-pressed="'+(mode==='line')+'" class="'+(mode==='line'?'active':'')+'">≡ Order Timeline</button></div></div>';
  const schedule=plannedSchedule(item,sources,d,hand);
  const scheduleRows=schedule.map(e=>{
   const amount=e.qty>0?'<strong class="gr-ir-positive">+'+format(e.qty)+' '+esc(unit)+'</strong>':'—';
   const demand=e.qty<0?'<strong class="gr-ir-negative">−'+format(Math.abs(e.qty))+' '+esc(unit)+'</strong>':'—';
   return row([esc(e.date||'Not scheduled'),doclink(e)+'<small>'+esc(e.event)+'</small>',amount,demand,
    '<strong class="'+(e.balance!==null&&e.balance<0?'gr-ir-flow-shortage':'')+'">'+format(e.balance)+' '+esc(unit)+'</strong>',
    esc(e.state||'Open')]);
  });
  const orders='<div class="gr-ir-forecast-orders"><h3>Incoming and outgoing order details</h3>'+
   '<p>Each line updates the projected stock in date order. Click a PO, SO or MO reference to inspect it.</p>'+
   table(['Expected date','Order / Reference','Incoming (+)','Outgoing (−)','Forecast after','Status'],scheduleRows,'No pending incoming or outgoing orders for this product.')+'</div>';
  const moves=d.moves.slice(0,300).map(m=>{
   const count=m.bucket==='count',transfer=m.bucket==='transfer',value=count?'Physical count: '+format(m.qty):
    transfer?'Location transfer: '+format(m.qty):(m.qty>0?'+':'')+format(m.qty);
   return row([esc(m.date||'—'),esc(m.ref||m.detail),esc(m.detail||'Posted movement'),
    esc(value)+' '+esc(unit),esc(m.state||'Posted')]);
  });
  const history=moves.length?'<details class="gr-ir-forecast-history"><summary>Past stock movements and physical counts ('+moves.length+')</summary>'+
   '<p>These are already reflected in current On Hand where applicable. They are not added again as future incoming or outgoing.</p>'+
   table(['Date','Reference','Type','Quantity / Count','Status'],moves,'No posted history.')+'</details>':'';
  return '<section class="gr-ir-page gr-ir-forecast-v3">'+crumb(item,'Forecasted Report')+actions+head+controls+
   '<div class="gr-ir-chart gr-ir-chart-v3">'+graph(item,sources,d,hand,mode,ui.cumulative,unit)+'</div>'+
   orders+history+
   (!d.salesAvailable||!d.dispatchAvailable?'<p class="gr-ir-muted">Sales or Dispatch data is not fully available. Outgoing and Forecasted may be unknown.</p>':'')+
   (!d.mosAvailable?'<p class="gr-ir-muted">Manufacturing planning data is not accessible; expected MO receipts may be missing.</p>':'')+
   '<p class="gr-ir-muted">Forecast = On Hand + Incoming − Outgoing. Only confirmed and open operations belong in the forecast; posting a PO or SO never changes On Hand directly. Suggested replenishment: '+
   format(short)+' '+esc(unit)+'.</p></section>';
 }
 function movements(item,sources,metrics){
  const d=build(item,sources);
  return '<section class="gr-ir-page">'+crumb(item,'Stock Moves · In / Out')+'<h2>Stock Moves · '+esc(item.name)+'</h2>'+ '<div class="gr-ir-actions"><button type="button" class="gr-ir-btn" data-inv-report-nav="vendor-routing">Vendor / Job Work Routing</button></div>'+
   '<div class="gr-ir-summary">'+kv('In',format(metrics.physicalIn),item.unit)+kv('Out',format(metrics.physicalOut),item.unit)+kv('Transfers',format(metrics.transferCount),'Location transfers')+kv('Audit entries',format(metrics.moveCount),'Physical and production ledgers')+'</div>'+
   '<p class="gr-ir-muted">Includes posted production movements and verified warehouse records. Physical counts are balances, not new receipts. Transfers between warehouses are not added to consolidated On Hand.</p>'+
   table(['Date','Document / Reference','Movement','Quantity','Location','State'],d.moves.map(x=>row([esc(x.date||'—'),doclink(x),esc(x.detail),'<b class="'+(x.qty<0?'gr-ir-negative':'gr-ir-positive')+'">'+(x.qty>0?'+':'')+format(x.qty)+' '+esc(item.unit)+'</b>',esc(x.location||'—'),esc(x.state)])), 'No posted stock movements for this product.')+'</section>';
 }
 function records(item,sources,metrics,mode){
  const d=build(item,sources),events=d.events;
  let heads=[],rr=[],title='',foot='';
  if(mode==='sales'){
   title='Sales Orders · '+item.name;heads=['Order','Date','Customer / Channel','Quantity','Status','Direction'];
   rr=(sources.sales||[]).filter(x=>matchRecord(item,x)).map(r=>{const p=r.payload||{};return row([doclink({kind:'so',id:r.record_id,ref:p.order_id||'SO-'+String(r.record_id).slice(0,8)}),esc(date(p.date||p.order_date)||'—'),esc(p.customer_name||p.channel_name||'—'),format(p.qty)+' '+esc(item.unit),esc(p.status||'—'),finished(p.status)?'Sold':'Open / planned'])});
   rr.push(...(sources.dispatch||[]).filter(x=>x.company_id===item.company_id&&matches(item,x)).map(x=>row([doclink({kind:'dispatch',id:x.id,ref:x.order_id||'Dispatch-'+String(x.id).slice(0,8)}),esc(date(x.order_date)||'—'),esc(x.customer_name||'—'),format(x.quantity)+' '+esc(item.unit),esc(x.status), 'Dispatch'])));
   foot='Sales: '+format(metrics.sold)+' sold · '+format(metrics.outgoing)+' outgoing.';
  }else if(mode==='purchases'){
   title='Purchase Orders & Receipts · '+item.name;heads=['Reference','Date','Vendor','Quantity','Received','Status'];
   rr=(sources.pos||[]).filter(x=>x.company_id===item.company_id).flatMap(d=>(d.payload?.lines||[]).filter(l=>matches(item,l)).map(l=>row([
    doclink({kind:'po',id:d.id,ref:d.number||'PO'}),esc(date(d.created_at)),esc(d.payload?.vendor?.name||'—'),format(l.quantity)+' '+esc(item.unit),format(l.received||0)+' '+esc(item.unit),esc(d.status)
   ])));
   rr.push(...(sources.receipts||[]).filter(x=>x.company_id===item.company_id).flatMap(d=>(d.payload?.lines||[]).filter(l=>matches(item,l)).map(l=>row([doclink({kind:'grn',id:d.id,ref:d.number||'GRN'}),esc(date(d.created_at)),esc(d.payload?.vendor?.name||d.payload?.po_number||'—'),format(l.quantity)+' '+esc(item.unit),format(l.quantity)+' '+esc(item.unit),esc(d.status)]))));
   foot='Open purchase incoming: '+format(d.events.filter(x=>x.kind==='po').reduce((a,x)=>a+x.qty,0))+' '+item.unit+'.';
  }else if(mode==='reorder'){
   title='Reordering Rules · '+item.name;heads=['Product','On Hand','Forecasted','Minimum','Maximum','Reorder quantity'];
   const m=item.material||{};rr=[row([esc(item.name)+'<small>'+esc(item.code)+'</small>',format(metrics.onHand),format(metrics.forecast),format(metrics.min),format(metrics.max),format(m.reorder_qty??'Not configured')])];
   foot='A shortage may suggest a Purchase Requisition or Manufacturing Order. This report does not create either automatically.';
  }else if(mode==='vendor'){
   title='Routes & Stock at Vendors · '+item.name;heads=['Job / Challan','Vendor','Issued','Used','Scrap','Remaining','Status'];
   rr=(sources.jobWork||[]).filter(d=>d.company_id===item.company_id&&(matches(item,d.payload?.material||{})||matches(item,{material_id:d.payload?.material_id}))).map(d=>{const p=d.payload||{};return row([doclink({kind:'job',id:d.id,ref:d.number||'Job work'}),esc(p.vendor?.name||'—'),format(p.issued),format(p.used),format(p.waste),format(p.remaining),esc(d.status)])});
   foot='Material issued to vendors must be reconciled through the Job Work workflow. No vendor balance is added to warehouse stock automatically.';
  }
  return '<section class="gr-ir-page">'+crumb(item,title)+'<h2>'+esc(title)+'</h2>'+
   '<div class="gr-ir-summary">'+kv('On Hand',format(metrics.onHand),item.unit)+kv('Incoming',format(metrics.incoming),item.unit)+kv('Outgoing',format(metrics.outgoing),item.unit)+kv('Forecasted',format(metrics.forecast),item.unit)+'</div>'+
   table(heads,rr,'No matching live records for this product.')+'<p class="gr-ir-muted">'+esc(foot)+'</p></section>';
 }
 function document(item,sources,doc){
  const kind=doc?.kind,id=String(doc?.id||'');
  let r=null;
  if(kind==='po'||kind==='grn'||kind==='job')r=(kind==='po'?sources.pos:kind==='grn'?sources.receipts:sources.jobWork||[]).find(x=>String(x.id)===id&&x.company_id===item.company_id);
  if(kind==='so')r=(sources.sales||[]).find(x=>String(x.record_id)===id&&x.company_id===item.company_id);
  if(kind==='dispatch')r=(sources.dispatch||[]).find(x=>String(x.id)===id&&x.company_id===item.company_id);
  if(kind==='mo')r=(sources.mos||[]).find(x=>String(x.id)===id&&x.company_id===item.company_id);
  if(kind==='production_event')r=(sources.productionEvents||[]).find(x=>String(x.id)===id&&x.company_id===item.company_id);
  if(kind==='stock_move')r=(sources.movements||[]).find(x=>String(x.id)===id&&x.company_id===item.company_id);
  if(!r)return '<section class="gr-ir-page">'+crumb(item,'Document')+'<h2>Document unavailable</h2><p>Record may no longer be accessible.</p></section>';
  const p=r.payload||r,number=r.number||p.order_id||p.mo_number||r.reference||id,created=r.created_at||p.date||p.order_date||r.posted_at;
  const fields=[['Reference',number],['Document type',label(kind,r)],['Company',r.company_id],['Date',date(created)||'Not recorded'],['Status',r.status||p.status||'Posted']];
  if(p.vendor?.name)fields.push(['Vendor',p.vendor.name]);
  if(p.customer_name)fields.push(['Customer',p.customer_name]);
  if(p.delivery_date)fields.push(['Expected delivery',p.delivery_date]);
  if(p.created_by_name)fields.push(['Created by',p.created_by_name]);
  else if(r.created_by)fields.push(['Created by ID',r.created_by]);
  if(kind==='job')fields.push(['Issued',p.issued||0],['Used',p.used||0],['Scrap',p.waste||0],['Remaining',p.remaining||0]);
  if(kind==='dispatch')fields.push(['Courier',r.courier_name||'—'],['Tracking',r.tracking_number||'—']);
  if(kind==='mo')fields.push(['Product',p.product_name||p.product_code||'—'],['Quantity',p.quantity||'—']);
  let lines=[];
  if(Array.isArray(p.lines))lines=p.lines.map(l=>row([esc(l.code||l.name||l.material_id||l.product_code||'—'),format(l.quantity),esc(l.uom||'—'),format(l.received??0)]));
  return '<section class="gr-ir-page"><nav class="gr-ir-crumb"><button type="button" data-inv-document-back>← Product report</button><span>/ '+esc(label(kind,r))+'</span></nav><h2>'+esc(label(kind,r))+' · '+esc(number)+'</h2>'+
   '<div class="gr-ir-document-kv">'+fields.map(x=>'<div><small>'+esc(x[0])+'</small><b>'+esc(x[1])+'</b></div>').join('')+'</div>'+
   (lines.length?'<h3>Document items</h3>'+table(['Item','Quantity','UoM','Received'],lines,''):'')+
   '<p class="gr-ir-muted">Read-only record view from Greenrich ONE. Posting, approval and stock changes remain in the authorised operational module.</p></section>';
 }
 window.GreenRichInventoryReports={build,chartData,plannedSchedule,graph,totals,forecast,movements,records,document};
})();