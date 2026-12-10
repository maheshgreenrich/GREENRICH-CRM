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
 function graph(item,sources,detail,onHand,mode,cumulative,unit){
  const rows=chartData(item,sources,detail),hasFlow=rows.some(r=>r.actualIn||r.actualOut||r.sold||r.plannedIn||r.plannedOut);
  const hasCount=rows.some(r=>r.counts.length);
  const view=rows.length>34?rows.slice(-34):rows; // Keep chart readable; full history stays in the report table.
  const W=990,H=290,L=66,R=100,T=35,B=57,plotW=W-L-R,plotH=H-T-B;
  const maxVals=view.flatMap(r=>[r.actualIn,r.plannedIn,-r.actualOut,-r.plannedOut,-r.sold,...r.counts.map(c=>c.qty)]);
  if(onHand!==null)maxVals.push(onHand);
  const lo=Math.min(0,...maxVals),hi=Math.max(0,...maxVals),margin=Math.max(.75,(hi-lo||1)*.15);
  const lower=lo-margin,upper=hi+margin,range=upper-lower;
  const X=i=>L+(i+.5)*plotW/view.length,Y=v=>T+(upper-v)/range*plotH;
  const y0=Y(0),step=plotW/view.length;
  const colors={actualIn:'#15866a',actualOut:'#d77948',sold:'#a34d7b',plannedIn:'#38a6c7',plannedOut:'#d7a051',balance:'#3e5dba',count:'#64748b'};
  const series=[
   ['actualIn','Actual In',colors.actualIn,1],
   ['actualOut','Actual Out',colors.actualOut,-1],
   ['sold','Sold',colors.sold,-1],
   ['plannedIn','Expected In',colors.plannedIn,1],
   ['plannedOut','Expected Out',colors.plannedOut,-1]
  ];
  const grid=[0,.25,.5,.75,1].map(f=>{
   const v=lower+(upper-lower)*f,y=Y(v);
   return '<line x1="'+L+'" y1="'+y+'" x2="'+(W-R)+'" y2="'+y+'" stroke="#e9edf3" stroke-width="1"/>'+
    '<text x="'+(L-12)+'" y="'+(y+4)+'" text-anchor="end" font-size="12" fill="#64748b">'+format(v)+'</text>';
  }).join('');
  const marks=view.map((r,i)=>{
   const selected=i%Math.max(1,Math.ceil(view.length/11))===0||i===view.length-1;
   return selected?'<text x="'+X(i)+'" y="'+(H-19)+'" font-size="11" fill="#64748b" text-anchor="middle">'+esc(r.date.slice(5))+'</text>':'';
  }).join('');
  let bars='',lines='';
  if(mode==='bar'){
   const barW=Math.max(2.3,Math.min(14,step*.135));
   view.forEach((r,i)=>{
    series.forEach(([k,title,color,sign],j)=>{
     const raw=r[k];if(!raw)return;
     const val=raw*sign,x=X(i)+(j-2)*barW*1.04-barW/2,y=Y(val);
     bars+='<rect x="'+x+'" y="'+Math.min(y,y0)+'" width="'+barW+'" height="'+Math.max(2,Math.abs(y-y0))+
      '" rx="2" fill="'+color+'"'+(k.startsWith('planned')?' opacity=".69"':'')+'>'+
      '<title>'+esc(r.date+' · '+title+': '+format(raw)+' '+unit)+'</title></rect>';
    });
   });
  }else{
   series.filter(([k])=>view.some(r=>r[k]>0)).forEach(([k,title,color,sign])=>{
    const coords=view.map((r,i)=>({x:X(i),y:Y(r[k]*sign),v:r[k],date:r.date}));
    const path=coords.map((p,i)=>(i?'L':'M')+p.x.toFixed(2)+' '+p.y.toFixed(2)).join(' ');
    lines+='<path d="'+path+'" stroke="'+color+'" stroke-width="2.5" fill="none" stroke-linejoin="round"'+
      (k.startsWith('planned')?' stroke-dasharray="7 4"':'')+'/>';
    lines+=coords.filter(p=>p.v!==0).map(p=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="5" fill="'+color+'" stroke="#fff" stroke-width="1.5">'+
     '<title>'+esc(p.date+' · '+title+': '+format(p.v)+' '+unit)+'</title></circle>').join('');
   });
  }
  // Physical stock counts are snapshots. They are neutral diamonds, not
  // receipts, sales, or increments to Forecasted stock.
  const snapshots=view.map((r,i)=>r.counts.map(c=>{
   const x=X(i),y=Y(c.qty),size=6;
   return '<path d="M'+x+' '+(y-size)+'L'+(x+size)+' '+y+'L'+x+' '+(y+size)+'L'+(x-size)+' '+y+'Z" fill="'+colors.count+'" stroke="#fff" stroke-width="1.5"><title>'+
    esc(r.date+' · Physical stock count: '+format(c.qty)+' '+unit+' (snapshot, not incoming)')+'</title></path>';
  }).join('')).join('');
  const todayIndex=view.findIndex(r=>r.hasOnHand);
  let stockLine='';
  if(onHand!==null){
   const y=Y(onHand);
   stockLine='<line x1="'+L+'" y1="'+y+'" x2="'+(W-R)+'" y2="'+y+'" stroke="'+colors.balance+'" opacity=".65" stroke-dasharray="5 5"/>'+
    '<text x="'+(W-R+8)+'" y="'+(y+4)+'" font-size="11" fill="'+colors.balance+'">On Hand '+esc(format(onHand))+'</text>';
  }
  if(cumulative&&onHand!==null){
   // Reconstruct an indicative historical balance by reversing posted net
   // flows from the present; start all future steps from today's actual On Hand.
   // Counts are snapshots, not flows. The line does not edit stock totals.
   const before=view.filter(x=>x.date<=today()),previous=before.reduce((sum,x)=>sum+x.actualIn-x.actualOut-x.sold,0);
   let running=n(onHand-previous);
   const vals=view.map((x,i)=>{
    if(x.date<=today())running=n(running+x.actualIn-x.actualOut-x.sold);
    else running=n(running+x.plannedIn-x.plannedOut);
    if(x.hasOnHand)running=onHand;
    return [X(i),running,x.date];
   });
   stockLine+=vals.length?'<path d="'+vals.map(([x,v],i)=>(i?'L':'M')+x.toFixed(2)+' '+Y(v).toFixed(2)).join(' ')+
    '" stroke="'+colors.balance+'" stroke-width="3" fill="none"/>'+vals.map(([x,v,d])=>
    '<circle cx="'+x+'" cy="'+Y(v)+'" r="3.5" fill="'+colors.balance+'"><title>'+esc(d+' · Indicative running balance: '+format(v)+' '+unit)+'</title></circle>').join(''):'';
  }
  const lineZero='<line x1="'+L+'" y1="'+y0+'" x2="'+(W-R)+'" y2="'+y0+'" stroke="#94a3b8" stroke-width="1.5"/>';
  const subtitle=hasFlow?'Incoming above zero · Outgoing and sold below zero':hasCount?'Physical counts recorded · No posted incoming/outgoing in this period':'No recorded movements yet · Showing current on-hand baseline';
  const legend='<div class="gr-ir-graph-legend">'+series.map(([,name,color])=>'<span><i style="background:'+color+'"></i>'+name+'</span>').join('')+
   '<span><i class="gr-ir-count-key"></i>Physical Count</span><span><i class="gr-ir-onhand-key"></i>On Hand</span></div>';
  return '<div class="gr-ir-plot"><p class="gr-ir-plot-hint">'+esc(subtitle)+(rows.length>34?' · Last 34 dates on chart (all transactions shown below)':'')+'</p>'+
   '<svg class="gr-ir-chart-svg" role="img" aria-label="'+esc(mode==='line'?'Incoming and outgoing line graph':'Incoming and outgoing bar graph')+'" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="xMidYMid meet">'+
   grid+lineZero+stockLine+bars+lines+snapshots+marks+'</svg>'+legend+
   (cumulative?'<p class="gr-ir-muted">Running balance is indicative. Past movements reconstruct a trend; the current On Hand remains the source of truth.</p>':'')+'</div>';
 }
 function forecast(item,sources,metrics,ui){
  const d=build(item,sources),e=d.events,hand=metrics.onHand;
  const unit=esc(item.unit||'nos');
  const incoming=metrics.incoming,outgoing=metrics.outgoing,forecasted=metrics.forecast;
  const val=num(item.material?.cost??item.material?.cost_price);
  const lead=num(item.material?.lead_time??item.material?.delivery_time);
  const short=Math.max(1,Number(metrics.min||0)-Number(forecasted||0),Number(item.material?.reorder_qty||0));
  const actions='<div class="gr-ir-actions">'+btn('Replenish',item.purchasable?'purchase':'manufacturing',false)+btn('Manufacturing Forecast','manufacturing',false)+btn('Update Quantity','stock',false)+'</div>';
  const eq='<div class="gr-ir-eq">'+kv('On Hand',format(hand),unit)+'<span>+</span>'+kv('Incoming',format(incoming),unit)+'<span>−</span>'+kv('Outgoing',format(outgoing),unit)+'<span>=</span>'+kv('Forecasted',format(forecasted),unit)+'</div>';
  const head='<div class="gr-ir-forecast-header"><div><h2>'+esc(item.name)+'</h2><p><b>Value On Hand:</b> '+(hand===null||val===null?'—':'₹ '+format(hand*val))+'</p></div><div>'+eq+'<p class="gr-ir-lead">Time to replenish: <b>'+(lead===null?'Not configured':format(lead)+' days')+'</b></p></div></div>';
  const control='<div class="gr-ir-chart-tools"><label>Quantity <select aria-label="Forecast graph unit"><option>'+unit+'</option></select></label><div><label class="gr-ir-check"><input data-inv-chart-cumulative type="checkbox"'+(ui.cumulative?' checked':'')+'> Cumulative</label><span class="gr-ir-switch"><button type="button" title="Bar Chart" aria-label="Bar Chart" data-inv-report-mode="bar" class="'+(ui.mode==='bar'?'on':'')+'">▮▮</button><button type="button" title="Line Chart" aria-label="Line Chart" data-inv-report-mode="line" class="'+(ui.mode==='line'?'on':'')+'">📈</button></span></div></div>';
  const overview='<div class="gr-ir-timeline-head"><strong>AVAILABLE</strong><strong>QUANTITY</strong><strong>USED BY</strong><strong>DELIVERY DATE</strong><strong>STATE</strong></div>';
  const rows=[row(['<b>Free Stock</b>',format(hand)+' '+unit,'','','']),row(['<b>Forecasted Inventory</b>','<b>'+format(forecasted)+' '+unit+'</b>','','',''],'class="gr-ir-highlight"')];
  const timeline=e.map(x=>row([doclink(x)+'<small>'+esc(x.event)+'</small>','<b class="'+(x.qty>0?'gr-ir-positive':'gr-ir-negative')+'">'+(x.qty>0?'+':'')+format(x.qty)+' '+unit+'</b>',esc(x.usedBy||'—'),esc(x.date||'—'),esc(x.state||'Open')]));
  // Historical receipts, consumption and warehouse counts belong in the
  // transaction timeline, not in future incoming/outgoing forecast quantities.
  const history=d.moves.slice(0,300).map(x=>{
   const receipt=(sources.receipts||[]).find(r=>r.company_id===item.company_id&&r.number===x.ref);
   const ref=receipt?doclink({kind:'grn',id:receipt.id,ref:receipt.number}):doclink(x);
   const snapshot=x.bucket==='count'||x.bucket==='transfer';
   const movementLabel=x.bucket==='count'?'Stock count ':x.bucket==='transfer'?'Transfer ':x.qty>0?'+':'';
   const value='<b class="'+(snapshot?'gr-ir-neutral':x.qty>=0?'gr-ir-positive':'gr-ir-negative')+'">'+movementLabel+format(x.qty)+' '+unit+'</b>';
   return row([ref+'<small>'+esc(x.detail||'Stock entry')+'</small>',value,esc(x.by||x.location||'—'),esc(x.date||'—'),'Done · '+esc(x.state)]);
  });
  const completed=(sources.sales||[]).filter(r=>matchRecord(item,r)&&finished(r.payload?.status)).map(r=>{
   const p=r.payload||{};
   return row([doclink({kind:'so',id:r.record_id,ref:p.order_id||'SO-'+String(r.record_id).slice(0,8)})+'<small>Completed sale (CRM)</small>',
    '<b class="gr-ir-negative">-'+format(p.qty)+' '+unit+'</b>',esc(p.customer_name||p.channel_name||'—'),esc(date(p.date||p.order_date)||'—'),esc(p.status||'Completed')]);
  });
  const posted=d.moves.filter(x=>x.bucket==='in'||x.bucket==='out');
  const soldTotal=(sources.sales||[]).filter(r=>matchRecord(item,r)&&finished(r.payload?.status)).reduce((v,r)=>v+Number(r.payload?.qty||0),0);
  const insight='<div class="gr-ir-chart-kpis"><div><small>Received / In (Posted)</small><strong class="gr-ir-positive">+'+format(posted.filter(x=>x.bucket==='in').reduce((v,x)=>v+x.qty,0))+' '+unit+'</strong></div>'+
   '<div><small>Issued / Out (Posted)</small><strong class="gr-ir-negative">-'+format(posted.filter(x=>x.bucket==='out').reduce((v,x)=>v+Math.abs(x.qty),0))+' '+unit+'</strong></div>'+
   '<div><small>Sold (Completed Orders)</small><strong class="gr-ir-negative">'+format(d.salesAvailable?soldTotal:null)+' '+unit+'</strong></div>'+
   '<div><small>Expected Incoming</small><strong>'+format(incoming)+' '+unit+'</strong></div><div><small>Expected Outgoing</small><strong>'+format(outgoing)+' '+unit+'</strong></div></div>';
  return '<section class="gr-ir-page">'+crumb(item,'Forecasted Report')+actions+head+insight+
    '<div class="gr-ir-chart-tools">'+control.replace(/^<div class="gr-ir-chart-tools">|<\/div>$/g,'')+'</div>'+
    '<div class="gr-ir-chart">'+graph(item,sources,d,hand,ui.mode,ui.cumulative,item.unit)+'</div>'+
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
 window.GreenRichInventoryReports={build,chartData,graph,totals,forecast,movements,records,document};
})();