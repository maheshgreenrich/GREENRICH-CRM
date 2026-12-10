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
 function graph(events,onHand,mode,cumulative,unit){
  const open=events.filter(e=>e.origin==='planned'),groups=new Map();
  open.forEach(e=>groups.set(e.date||today(),n((groups.get(e.date||today())||0)+e.qty)));
  const points=[...groups].sort((a,b)=>a[0].localeCompare(b[0]));
  if(!points.length)return '<div class="gr-ir-empty-chart">Try to add some incoming or outgoing transfers.</div>';
  let running=onHand===null?0:onHand;
  const vals=points.map(([d,q])=>[d,cumulative?(running=n(running+q)):q]);
  const W=920,H=230,left=64,right=38,top=21,bottom=44;
  const all=vals.map(p=>p[1]);if(cumulative&&onHand!==null)all.push(onHand);
  const lo=Math.min(0,...all),hi=Math.max(0,...all),range=hi-lo||1;
  const X=i=>left+(i+.5)*(W-left-right)/vals.length;
  const Y=v=>top+(hi-v)/range*(H-top-bottom);
  const tick=[0,.25,.5,.75,1].map(f=>{const v=lo+(hi-lo)*f,y=Y(v);return '<line x1="'+left+'" y1="'+y+'" x2="'+(W-right)+'" y2="'+y+'" stroke="#e8eaf0"/><text x="'+(left-10)+'" y="'+(y+4)+'" text-anchor="end" fill="#64748b" font-size="11">'+format(v)+'</text>'}).join('');
  const labels=vals.map(([d],i)=>'<text x="'+X(i)+'" y="'+(H-12)+'" font-size="11" text-anchor="middle" fill="#64748b">'+esc(d.slice(5))+'</text>').join('');
  let strokes='';
  if(mode==='line'){
   const path=vals.map((p,i)=>(i?'L':'M')+X(i)+' '+Y(p[1])).join(' ');
   strokes='<path d="'+path+'" fill="none" stroke="#714b67" stroke-width="3"/>'+vals.map((p,i)=>'<circle cx="'+X(i)+'" cy="'+Y(p[1])+'" r="5" fill="#714b67"><title>'+esc(p[0]+': '+format(p[1])+' '+unit)+'</title></circle>').join('');
  }else{
   const width=Math.max(9,Math.min(72,(W-left-right)/vals.length*.6));
   strokes=vals.map((p,i)=>{const y=Y(p[1]),zero=Y(0),height=Math.max(2,Math.abs(zero-y));
    return '<rect x="'+(X(i)-width/2)+'" y="'+Math.min(y,zero)+'" width="'+width+'" height="'+height+'" rx="3" fill="'+(p[1]<0?'#bf6a45':'#247a60')+'"><title>'+esc(p[0]+': '+format(p[1])+' '+unit)+'</title></rect>';
   }).join('');
  }
  return '<svg class="gr-ir-chart-svg" role="img" aria-label="Forecast quantities over time" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="xMidYMid meet">'+tick+'<line x1="'+left+'" y1="'+Y(0)+'" x2="'+(W-right)+'" y2="'+Y(0)+'" stroke="#b4bbc7" stroke-width="1.5"/>'+strokes+labels+'</svg>';
 }
 function forecast(item,sources,metrics,ui){
  const d=build(item,sources),e=d.events,hand=metrics.onHand,known=metrics.forecast!==null;
  const unit=esc(item.unit||'nos');
  const incoming=metrics.incoming,outgoing=metrics.outgoing,forecasted=metrics.forecast;
  const val=num(item.material?.cost??item.material?.cost_price);
  const lead=num(item.material?.lead_time??item.material?.delivery_time);
  const short=Math.max(1,Number(metrics.min||0)-Number(forecasted||0),Number(item.material?.reorder_qty||0));
  const actions='<div class="gr-ir-actions">'+btn('Replenish',item.purchasable?'purchase':'manufacturing',false)+btn('Manufacturing Forecast','manufacturing',false)+btn('Update Quantity','stock',false)+'</div>';
  const eq='<div class="gr-ir-eq">'+kv('On Hand',format(hand),unit)+'<span>+</span>'+kv('Incoming',format(incoming),unit)+'<span>−</span>'+kv('Outgoing',format(outgoing),unit)+'<span>=</span>'+kv('Forecasted',format(forecasted),unit)+'</div>';
  const head='<div class="gr-ir-forecast-header"><div><h2>'+esc(item.name)+'</h2><p><b>Value On Hand:</b> '+(hand===null||val===null?'—':'₹ '+format(hand*val))+'</p></div><div>'+eq+'<p class="gr-ir-lead">Time to replenish: <b>'+(lead===null?'Not configured':format(lead)+' days')+'</b></p></div></div>';
  const control='<div class="gr-ir-chart-tools"><label>Quantity <select aria-label="Forecast graph unit"><option>'+unit+'</option></select></label><div><label class="gr-ir-check"><input data-inv-chart-cumulative type="checkbox"'+(ui.cumulative?' checked':'')+'> Cumulative</label><span class="gr-ir-switch">'+tab('▮▮',ui.mode==='bar','bar')+tab('📈',ui.mode==='line','line')+'</span></div></div>';
  const overview='<div class="gr-ir-timeline-head"><strong>AVAILABLE</strong><strong>QUANTITY</strong><strong>USED BY</strong><strong>DELIVERY DATE</strong><strong>STATE</strong></div>';
  const rows=[row(['<b>Free Stock</b>',format(hand)+' '+unit,'','','']),row(['<b>Forecasted Inventory</b>','<b>'+format(forecasted)+' '+unit+'</b>','','',''],'class="gr-ir-highlight"')];
  const timeline=e.map(x=>row([doclink(x)+'<small>'+esc(x.event)+'</small>','<b class="'+(x.qty>0?'gr-ir-positive':'gr-ir-negative')+'">'+(x.qty>0?'+':'')+format(x.qty)+' '+unit+'</b>',esc(x.usedBy||'—'),esc(x.date||'—'),esc(x.state||'Open')]));
  // Historical receipts, consumption and warehouse counts belong in the
  // transaction timeline, not in future incoming/outgoing forecast quantities.
  const history=d.moves.slice(0,300).map(x=>{
   const receipt=(sources.receipts||[]).find(r=>r.company_id===item.company_id&&r.number===x.ref);
   const ref=receipt?doclink({kind:'grn',id:receipt.id,ref:receipt.number}):doclink(x);
   return row([ref+'<small>'+esc(x.detail||'Stock entry')+'</small>','<b class="'+(x.qty>=0?'gr-ir-positive':'gr-ir-negative')+'">'+(x.qty>0?'+':'')+format(x.qty)+' '+unit+'</b>',esc(x.by||x.location||'—'),esc(x.date||'—'),'Done · '+esc(x.state)]);
  });
  const completed=(sources.sales||[]).filter(r=>matchRecord(item,r)&&finished(r.payload?.status)).map(r=>{
   const p=r.payload||{};
   return row([doclink({kind:'so',id:r.record_id,ref:p.order_id||'SO-'+String(r.record_id).slice(0,8)})+'<small>Completed sale (CRM)</small>',
    '<b class="gr-ir-negative">-'+format(p.qty)+' '+unit+'</b>',esc(p.customer_name||p.channel_name||'—'),esc(date(p.date||p.order_date)||'—'),esc(p.status||'Completed')]);
  });
  return '<section class="gr-ir-page">'+crumb(item,'Forecasted Report')+actions+head+
    '<div class="gr-ir-chart-tools">'+control.replace(/^<div class="gr-ir-chart-tools">|<\/div>$/g,'')+'</div>'+
    '<div class="gr-ir-chart">'+(known?graph(e,hand,ui.mode,ui.cumulative,item.unit):'<p class="gr-ir-muted">Forecast cannot be calculated because the current stock or sales visibility is unavailable.</p>')+'</div>'+
    table(['Available','Quantity','Used By','Delivery Date','State'],rows.concat(timeline,history,completed),'')+
    (!d.salesAvailable||!d.dispatchAvailable?'<p class="gr-ir-muted">Some Sales or Dispatch records are not accessible. Outgoing and Forecasted remain unknown until those records are available.</p>':'')+
    (!d.mosAvailable?'<p class="gr-ir-muted">Manufacturing planning records are not accessible; confirmed MO incoming may be missing from this forecast.</p>':'')+
    '<p class="gr-ir-muted">Open orders form the forecast. Posted stock movements and completed sales below are historical records, not added to future incoming/outgoing.</p>'+
    '<p class="gr-ir-muted">Current stock is read from the product source of record; no PO, SO or MO changes the physical On Hand value. Suggested replenishment: '+format(short)+' '+unit+'.</p></section>';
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
 window.GreenRichInventoryReports={build,totals,forecast,movements,records,document};
})();