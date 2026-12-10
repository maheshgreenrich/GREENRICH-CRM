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

 function forecastSeries(item,sources,detail,options={}){
  const records=detail||build(item,sources);
  const current=date(new Date()),start=new Date(current+'T00:00:00Z');
  const daysBetween=day=>{const d=new Date((day||current)+'T00:00:00Z');return Number.isFinite(+d)?Math.max(0,Math.round((d-start)/86400000)):0};
  const farthest=Math.max(0,...records.events.map(e=>daysBetween(e.date)));
  const span=Math.max(45,Math.min(730,farthest+21));
  const group=options.group||'day',stepDays=group==='month'?30:group==='week'?7:Math.max(1,Math.ceil(span/110));
  const steps=group==='month'?Math.max(3,Math.ceil(span/28)+1):Math.max(4,Math.ceil(span/stepDays));
  const bins=Array.from({length:steps+1},(_,i)=>{
   const dt=group==='month'&&i>0?
    new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+i,0)):
    new Date(start.getTime()+i*stepDays*86400000);
   return {date:dt.toISOString().slice(0,10),incoming:0,outgoing:0,net:0,stock:null,
    sources:[],interval:i,baseline:i===0};
  });
  records.events.forEach(e=>{
   // Overdue orders belong to the next forecast bucket. Monthly aggregation
   // follows true calendar-month boundaries, not arbitrary 30-day periods.
   const due=new Date((e.date||current)+'T00:00:00Z');
   const months=Number.isFinite(+due)?(due.getUTCFullYear()-start.getUTCFullYear())*12+
    due.getUTCMonth()-start.getUTCMonth():0;
   const idx=Math.min(steps,Math.max(1,group==='month'?months+1:Math.ceil(daysBetween(e.date)/stepDays)));
   const b=bins[idx];b.sources.push({kind:e.kind,ref:e.ref,qty:e.qty,date:e.date});
   if(e.qty>0)b.incoming=n(b.incoming+e.qty);
   else b.outgoing=n(b.outgoing+Math.abs(e.qty));
  });
  let balance=num(item.aggregate);
  bins.forEach(b=>{
   b.net=n(b.incoming-b.outgoing);
   if(balance!==null)balance=n(balance+b.net);
   b.stock=balance;
  });
  return {bins,stepDays,group,from:current,to:bins[bins.length-1].date,aggregated:stepDays>1,
   incoming:n(bins.reduce((sum,b)=>sum+b.incoming,0)),
   outgoing:n(bins.reduce((sum,b)=>sum+b.outgoing,0)),
   onHand:num(item.aggregate),forecast:balance};
 }
 function graph(item,sources,detail,onHand,mode,cumulative,unit,opts={}){
  const report=forecastSeries(item,sources,detail,opts),data=(opts.sort==='desc'?[...report.bins].reverse():report.bins);
  const kind=['area','line','bar','pie'].includes(mode)?mode:'area';
  const measure=['forecast','incoming','outgoing','net','onhand'].includes(opts.measure)?opts.measure:'forecast';
  const label={forecast:'Forecasted Stock',incoming:'Incoming',outgoing:'Outgoing',net:'Net Movement',onhand:'On Hand'};
  const colors={forecast:'#307dd6',incoming:'#17836e',outgoing:'#c77832',net:'#4768bb',onhand:'#64748b'};
  const show=val=>format(val)+' '+(unit||'nos');
  const amount=b=>measure==='forecast'?(cumulative?(b.stock===null?null:n(b.stock-(report.onHand||0))):b.stock):
   measure==='onhand'?report.onHand:measure==='incoming'?b.incoming:measure==='outgoing'?b.outgoing:b.net;
  const values=[];
  let accumulated=0;
  data.forEach(b=>{
   if(measure==='incoming'||measure==='outgoing'||measure==='net'){
    if(cumulative) {
     // Descending view is still calculated in chronological order.
     accumulated=0;
     values.push(report.bins.slice(0,b.interval+1).reduce((sum,x)=>sum+
      (measure==='incoming'?x.incoming:measure==='outgoing'?x.outgoing:x.net),0));
    }else values.push(amount(b));
   }else values.push(amount(b));
  });
  const sectionTitle=kind==='pie'?'Stock Composition':opts.stacked&&kind==='bar'?'Incoming vs Outgoing':measure==='forecast'&&cumulative?'Cumulative stock change':label[measure];
  const legend='<div class="gr-ir-odoo-legend"><span><i style="background:'+colors.forecast+'"></i> Forecast stock</span>'+
    '<span><i style="background:'+colors.incoming+'"></i> Incoming (PO / MO)</span>'+
    '<span><i style="background:'+colors.outgoing+'"></i> Outgoing (SO / demand)</span></div>';
  if(kind==='pie'){
   const segments=[{title:'On Hand',val:Math.max(0,report.onHand||0),color:'#307dd6'},
    {title:'Incoming',val:report.incoming,color:colors.incoming},
    {title:'Outgoing',val:report.outgoing,color:colors.outgoing}].filter(v=>v.val>0);
   const sum=segments.reduce((total,x)=>total+x.val,0);
   const radius=105,circumference=2*Math.PI*radius;
   let offset=0;
   const arcs=segments.map(x=>{
    const length=x.val/sum*circumference,now=offset;offset+=length;
    return '<circle cx="255" cy="165" r="'+radius+'" fill="none" stroke="'+x.color+'" stroke-width="46"'+
      ' stroke-dasharray="'+length.toFixed(4)+' '+circumference.toFixed(4)+'" stroke-dashoffset="'+(-now).toFixed(4)+'">'+
      '<title>'+esc(x.title+': '+show(x.val))+'</title></circle>';
   }).join('');
   const keyLegend=segments.map(x=>'<div class="gr-ir-odoo-pie-legend-row">'+
    '<i style="background:'+x.color+'"></i><span>'+esc(x.title)+'</span><strong>'+esc(show(x.val))+'</strong></div>').join('');
   return '<div class="gr-ir-odoo-visual"><div class="gr-ir-odoo-chart-caption"><strong>Stock Composition</strong>'+
    '<span>Compare quantities, not percentages of net stock.</span></div>'+
    '<div class="gr-ir-odoo-pie-layout"><svg role="img" aria-label="On Hand Incoming and Outgoing donut chart" viewBox="0 0 510 330">'+
    '<g transform="rotate(-90 255 165)">'+(arcs||'<circle cx="255" cy="165" r="105" fill="none" stroke="#e7ecf4" stroke-width="46"/>')+'</g>'+
    '<text x="255" y="153" text-anchor="middle" fill="#64748b" font-size="14">Forecasted</text>'+
    '<text x="255" y="184" text-anchor="middle" fill="#194bdf" font-size="29" font-weight="750">'+esc(format(report.forecast))+'</text></svg>'+
    '<div class="gr-ir-odoo-pie-legend">'+keyLegend+
    '<p>Pie slices show quantity magnitudes. Outgoing is deducted when calculating Forecasted.</p></div></div></div>';
  }
  const W=1100,H=385,L=76,R=32,T=40,B=73,plotW=W-L-R,plotH=H-T-B;
  const rawMin=kind==='bar'&&opts.stacked?
    Math.min(0,...data.map(x=>-x.outgoing)):Math.min(0,...values.filter(v=>v!==null));
  const rawMax=kind==='bar'&&opts.stacked?
    Math.max(0,...data.map(x=>x.incoming)):Math.max(0,...values.filter(v=>v!==null));
  const desired=Math.max(1,(rawMax-rawMin)/5),exp=Math.pow(10,Math.floor(Math.log10(desired)));
  const scaled=desired/exp,nice=(scaled<=1?1:scaled<=2?2:scaled<=5?5:10)*exp;
  const step=/^(nos|units?|pcs?|pieces?|sets?)$/i.test(String(unit||'').trim())?Math.max(1,Math.ceil(nice)):nice;
  const max=Math.max(step,Math.ceil((rawMax+step*.05)/step)*step),min=rawMin<0?Math.floor((rawMin-step*.05)/step)*step:0;
  const range=max-min;
  const y=v=>T+(max-v)/range*plotH;
  const x=i=>L+(data.length===1?.5:i/(data.length-1))*plotW;
  const maxTicks=7,divisions=Math.min(maxTicks,Math.max(1,Math.round(range/step)));
  const ticks=Array.from({length:divisions+1},(_,i)=>{
   const v=min+(range/divisions)*i,px=y(v);
   return '<line x1="'+L+'" y1="'+px+'" x2="'+(W-R)+'" y2="'+px+'" stroke="#e5ebf2"/>'+
    '<text x="'+(L-14)+'" y="'+(px+4)+'" font-size="12" fill="#65758b" text-anchor="end">'+esc(format(v))+'</text>';
  }).join('');
  const chosen=Math.max(1,Math.ceil(data.length/11));
  const labels=data.map((d,i)=>(i%chosen===0||i===data.length-1)?
    '<text x="'+x(i)+'" y="'+(H-34)+'" font-size="11" fill="#63748b" text-anchor="middle">'+esc(d.date.slice(5))+'</text>':'').join('');
  const xAxis='<line x1="'+L+'" y1="'+(H-B)+'" x2="'+(W-R)+'" y2="'+(H-B)+'" stroke="#cbd5e1"/>';
  const tooltip=(b,val)=>esc(b.date+' · '+sectionTitle+': '+show(val));
  let art='';
  const barWidth=Math.max(2,Math.min(34,plotW/data.length*.72));
  if(kind==='bar'){
   const zeroY=y(0);
   if(opts.stacked){
    art=data.map((b,i)=>{
     const center=x(i),positive=b.incoming,negative=b.outgoing;
     const v1='<rect x="'+(center-barWidth/2)+'" y="'+y(positive)+'" width="'+barWidth+'" height="'+Math.max(0,zeroY-y(positive))+
      '" rx="2" fill="'+colors.incoming+'"><title>'+esc(b.date+' · Incoming: '+show(positive))+'</title></rect>';
     const v2='<rect x="'+(center-barWidth/2)+'" y="'+zeroY+'" width="'+barWidth+'" height="'+Math.max(0,y(-negative)-zeroY)+
      '" rx="2" fill="'+colors.outgoing+'"><title>'+esc(b.date+' · Outgoing: '+show(negative))+'</title></rect>';
     return v1+v2;
    }).join('');
   }else{
    art=data.map((b,i)=>{
     const val=values[i];if(val===null||val===0)return '';
     const top=Math.min(y(val),zeroY),height=Math.max(3,Math.abs(y(val)-zeroY));
     return '<rect x="'+(x(i)-barWidth/2)+'" y="'+top+'" width="'+barWidth+'" height="'+height+
      '" fill="'+colors[measure]+'" rx="3"><title>'+tooltip(b,val)+'</title></rect>';
    }).join('');
   }
  }else{
   const points=data.map((d,i)=>({x:x(i),y:values[i]===null?null:y(values[i]),v:values[i],date:d.date}));
   const usable=points.filter(p=>p.y!==null);
   if(usable.length){
    const path=usable.map((p,i)=>{
     if(!i)return 'M'+p.x.toFixed(2)+' '+p.y.toFixed(2);
     return kind==='area'?
      ' L'+p.x.toFixed(2)+' '+usable[i-1].y.toFixed(2)+' L'+p.x.toFixed(2)+' '+p.y.toFixed(2):
      ' L'+p.x.toFixed(2)+' '+p.y.toFixed(2);
    }).join('');
    const base=y(min<=0&&max>=0?0:min),last=usable[usable.length-1],first=usable[0];
    const fill='<defs><linearGradient id="gr-fc-area" x1="0" y1="0" x2="0" y2="1">'+
     '<stop offset="0%" stop-color="#5baaf0" stop-opacity=".65"/>'+
     '<stop offset="100%" stop-color="#e7f5ff" stop-opacity=".22"/></linearGradient></defs>';
    const area=path+' L'+last.x.toFixed(2)+' '+base.toFixed(2)+' L'+first.x.toFixed(2)+' '+base.toFixed(2)+' Z';
    art=(kind==='area'?fill+'<path d="'+area+'" fill="url(#gr-fc-area)" stroke="none"/>':'')+
     '<path d="'+path+'" fill="none" stroke="'+colors[measure]+'" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>'+
     usable.filter((_,i)=>i%Math.max(1,Math.ceil(usable.length/25))===0||i===usable.length-1).map(p=>
     '<circle cx="'+p.x+'" cy="'+p.y+'" r="3.8" fill="#fff" stroke="'+colors[measure]+'" stroke-width="2">'+
     '<title>'+esc(p.date+' · '+sectionTitle+': '+show(p.v))+'</title></circle>').join('');
   }
  }
  const noMovement=report.incoming===0&&report.outgoing===0;
  const advisory='<p class="gr-ir-odoo-advisory">'+(noMovement?'No open incoming or outgoing orders. Forecast is flat at the current stock level.':
   'Stock changes by the expected PO / MO / SO dates. Select a point or bar to see the quantity.')+
   (report.aggregated?' Grouping: '+(report.group==='day'&&report.stepDays>1?report.stepDays+' days':report.group)+'.':'')+'</p>';
  return '<div class="gr-ir-odoo-visual"><div class="gr-ir-odoo-chart-caption"><strong>'+esc(sectionTitle)+'</strong>'+
   '<span>'+esc(report.from)+' to '+esc(report.to)+(cumulative?' · Cumulative':'')+'</span></div>'+
   '<svg class="gr-ir-odoo-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(sectionTitle+' by date, '+kind+' chart')+'" preserveAspectRatio="xMidYMid meet">'+
   ticks+xAxis+art+labels+
   '<text x="'+(L+12)+'" y="22" font-size="12" fill="#64748b">Quantity ('+esc(unit||'nos')+')</text></svg>'+
   (opts.stacked&&kind==='bar'?legend:'<div class="gr-ir-odoo-legend"><span><i style="background:'+colors[measure]+'"></i>'+esc(sectionTitle)+'</span></div>')+
   advisory+'</div>';
 }
 function forecast(item,sources,metrics,ui){
  const d=build(item,sources),hand=metrics.onHand,unit=item.unit||'nos';
  const incoming=metrics.incoming,outgoing=metrics.outgoing,forecasted=metrics.forecast;
  const val=num(item.material?.cost??item.material?.cost_price);
  const lead=num(item.material?.lead_time??item.material?.delivery_time);
  const actions='<div class="gr-ir-actions gr-ir-forecast-actions">'+btn('Replenish',item.purchasable?'purchase':'manufacturing',false)+
   btn('Manufacturing Forecast','manufacturing',false)+btn('Update Quantity','stock',false)+'</div>';
  const eq='<div class="gr-ir-odoo-equation">'+
   '<div><strong>'+esc(format(hand))+'</strong><small>On Hand</small></div><b>+</b>'+
   '<div><strong>'+esc(format(incoming))+'</strong><small>Incoming</small></div><b>−</b>'+
   '<div><strong>'+esc(format(outgoing))+'</strong><small>Outgoing</small></div><b>=</b>'+
   '<div class="gr-ir-odoo-forecast"><strong>'+esc(format(forecasted))+' '+esc(unit)+'</strong><small>Forecasted</small></div></div>';
  const head='<div class="gr-ir-odoo-head"><div><h2>'+esc(item.name)+'</h2>'+
   '<p><b>Value On Hand:</b> '+(hand===null||val===null?'—':'₹ '+format(hand*val))+'</p></div>'+eq+'</div>';
  const mode=['bar','line','area','pie'].includes(ui.mode)?ui.mode:'area';
  const btnMode=(id,label,icon)=>'<button type="button" data-inv-report-mode="'+id+'" class="gr-ir-odoo-icon-btn'+
   (mode===id?' active':'')+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" aria-pressed="'+(mode===id?'true':'false')+'">'+icon+'</button>';
  const toolbar='<div class="gr-ir-odoo-toolbar">'+
   '<label class="gr-ir-odoo-measures-label">Measures <select data-inv-chart-measure aria-label="Measures" title="Choose quantity to graph">'+
   [['forecast','Forecasted Stock'],['incoming','Incoming'],['outgoing','Outgoing'],['net','Net Movement'],['onhand','On Hand']].map(([k,label])=>
    '<option value="'+k+'"'+((ui.measure||'forecast')===k?' selected':'')+'>'+label+'</option>').join('')+
   '</select></label>'+
   '<div class="gr-ir-odoo-charttypes" role="group" aria-label="Graph types">'+
   btnMode('bar','Bar Chart','▥')+btnMode('line','Line Chart','⌁')+btnMode('area','Area Chart','▰')+
   btnMode('pie','Pie Chart','◕')+'</div>'+
   '<label class="gr-ir-odoo-toggle" title="Show incoming and outgoing bars from the same date">'+
    '<input type="checkbox" data-inv-chart-stacked'+(ui.stacked?' checked':'')+'> Stacked</label>'+
   '<label class="gr-ir-odoo-toggle" title="Show running movement totals instead of period totals">'+
    '<input type="checkbox" data-inv-chart-cumulative'+(ui.cumulative?' checked':'')+'> Cumulative</label>'+
   '<label class="gr-ir-odoo-group-label">Group <select data-inv-chart-group aria-label="Group dates">'+
    [['day','Day'],['week','Week'],['month','Month']].map(([k,label])=>
    '<option value="'+k+'"'+((ui.group||'day')===k?' selected':'')+'>'+label+'</option>').join('')+
   '</select></label>'+
   '<button type="button" class="gr-ir-odoo-icon-btn" data-inv-chart-sort aria-label="Sort dates" title="Reverse date order">↕</button>'+
   '<button type="button" class="gr-ir-odoo-download" data-inv-chart-export>↓ Export CSV</button>'+
   '</div>';
  const rows=plannedSchedule(item,sources,d,hand).map(e=>{
   const inText=e.qty>0?'<strong class="gr-ir-positive">+'+format(e.qty)+' '+esc(unit)+'</strong>':'—';
   const outText=e.qty<0?'<strong class="gr-ir-negative">−'+format(Math.abs(e.qty))+' '+esc(unit)+'</strong>':'—';
   return row([esc(e.date||'Not scheduled'),doclink(e)+'<small>'+esc(e.event)+'</small>',inText,outText,
    '<strong class="'+(e.balance!==null&&e.balance<0?'gr-ir-flow-shortage':'')+'">'+format(e.balance)+' '+esc(unit)+'</strong>',
    esc(e.state||'Open')]);
  });
  const orders='<div class="gr-ir-forecast-orders"><h3>Incoming and outgoing order details</h3>'+
   '<p>Click a Purchase Order, Manufacturing Order or Sales Order reference to inspect the transaction.</p>'+
   table(['Expected Date','Document / Reference','Incoming (+)','Outgoing (−)','Balance After','Status'],rows,
    'No pending PO, MO or SO movements for this product.')+'</div>';
  const history=d.moves.slice(0,300).map(e=>{
   const isCount=e.bucket==='count',isTransfer=e.bucket==='transfer';
   const value=isCount?'Physical count '+format(e.qty):
    isTransfer?'Transfer '+format(e.qty):(e.qty>0?'+':'')+format(e.qty);
   return row([esc(e.date||'—'),esc(e.ref),esc(e.detail),esc(value)+' '+esc(unit),esc(e.state)]);
  });
  return '<section class="gr-ir-page gr-ir-forecast-v4">'+crumb(item,'Forecasted Report')+actions+head+toolbar+
   '<div class="gr-ir-odoo-graph">'+graph(item,sources,d,hand,mode,ui.cumulative,unit,{
    measure:ui.measure,group:ui.group,stacked:ui.stacked,sort:ui.sort})+'</div>'+
   orders+(history.length?'<details class="gr-ir-forecast-history"><summary>Past stock movements and physical counts ('+
    history.length+')</summary><p>Historical receipts, transfers and physical counts are not counted again as upcoming stock.</p>'+
    table(['Date','Reference','Movement','Quantity','State'],history)+'</details>':'')+
   (!d.salesAvailable||!d.dispatchAvailable?'<p class="gr-ir-muted">Sales or Dispatch data is incomplete; Outgoing and Forecasted may not represent all open orders.</p>':'')+
   (!d.mosAvailable?'<p class="gr-ir-muted">Manufacturing order data unavailable; confirmed MO incoming may be missing.</p>':'')+
   '<p class="gr-ir-muted">Forecasted = On Hand + Incoming − Outgoing. On Hand remains unchanged until posted warehouse transactions.</p></section>';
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
 window.GreenRichInventoryReports={build,chartData,plannedSchedule,forecastSeries,graph,totals,forecast,movements,records,document};
})();