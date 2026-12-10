'use strict';
/* Demo-aligned Manufacturing Order overview.
   Presentation only. Document approvals and actual stock movements stay on the
   existing, role-restricted server services. */
(()=>{
const E=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const N=x=>String(x??'').trim().toLowerCase();
const num=x=>Number(x||0).toLocaleString('en-IN',{maximumFractionDigits:5});
const ref=mo=>'WH/MO/'+String(mo?.mo_number??0).padStart(5,'0');
function plan(mo,context){
 const {products=[],materials=[],boms=[],balances=[]}=context||{};
 const payload=mo?.payload||{},company=mo?.company_id;
 const revision=payload.bom_revision||'Draft 0',rootCodes=[payload.product_code];
 const product=products.find(p=>p.company_id===company&&N(p.code)===N(payload.product_code));
 (product?.sku_aliases||[]).forEach(code=>rootCodes.push(code));
 const edges=boms.filter(b=>b.company_id===company&&N(b.payload?.revision||'Draft 0')===N(revision));
 const first=edges.find(b=>rootCodes.some(code=>N(code)===N(b.payload?.parent_code)));
 const root=first?.payload?.parent_code||payload.product_code;
 const material=code=>materials.find(m=>m.company_id===company&&
   (N(m.payload?.code)===N(code)||N(m.record_id)===N(code)));
 const item=code=>material(code)||products.find(p=>p.company_id===company&&
   (N(p.code)===N(code)||(p.sku_aliases||[]).some(alias=>N(alias)===N(code))));
 const prop=(x,key)=>x?.payload?.[key]??x?.[key];
 const accum=new Map(),jobs=new Map(),issues=[];
 function visit(code,qty,depth,trail){
   const k=N(code);
   if(!code||depth>12){issues.push('Invalid BOM depth / item: '+code);return}
   if(trail.includes(k)){issues.push('Circular BOM: '+code);return}
   const part=item(code),stage=String(prop(part,'type')||prop(part,'material_type')||prop(part,'stage')||'Unknown').toUpperCase();
   const name=prop(part,'name')||code,uom=prop(part,'uom')||'nos';
   const row=accum.get(k)||{code,name,stage,uom,qty:0,depth,item:part};
   row.qty+=qty;row.depth=Math.min(depth,row.depth);accum.set(k,row);
   if(stage!=='RM'){
     const work=jobs.get(k)||{...row,qty:0};
     work.qty+=qty;jobs.set(k,work);
   }
   const children=edges.filter(b=>N(b.payload?.parent_code)===k);
   if(stage!=='RM'&&!children.length)issues.push('No BOM mapping for '+code);
   for(const line of children){
     const child=line.payload?.child_code,q=Number(line.payload?.qty);
     if(!child||!Number.isFinite(q)||q<=0){issues.push('Invalid child/quantity on '+code);continue}
     visit(child,qty*q,depth+1,[...trail,k]);
   }
 }
 const qty=Number(payload.quantity);
 if(Number.isFinite(qty)&&qty>0)visit(root,qty,0,[]);
 else issues.push('Invalid MO quantity');
 if(!first)issues.push('No BOM lines for this product and revision');
 const rows=[...accum.values()].filter(x=>N(x.code)!==N(root))
   .sort((a,b)=>b.depth-a.depth||a.code.localeCompare(b.code));
 const tasks=[...jobs.values()].sort((a,b)=>b.depth-a.depth||a.code.localeCompare(b.code))
   .map(x=>{
     const m=material(x.code),p=m?.payload||{};
     return {...x,operation:p.operation||p.op||'Not configured',
       vendor:String(p.preferred_vendor||p.vendor||'').trim()||'In-house'};
   });
 const balance=x=>{
   const m=material(x.code);
   if(!m||!Array.isArray(balances))return null;
   const b=balances.find(y=>y.company_id===company&&y.material_id===m.record_id);
   return b&&Number.isFinite(Number(b.quantity))?Number(b.quantity):null;
 };
 return {revision,root,rows,tasks,issues,balance};
}
function render(mo,context={}){
 if(!mo)return '';
 const p=mo.payload||{},z=plan(mo,context),linked=(context.work||[])
  .filter(w=>w.company_id===mo.company_id&&w.payload?.mo_id===mo.id);
 const actual=new Map(linked.map(w=>[N(w.payload?.bom_code||w.payload?.product_code),w]));
 const products=context.products||[];
 const product=products.find(x=>x.company_id===mo.company_id&&N(x.code)===N(p.product_code));
 const title=p.product_name||product?.name||p.product_code||'Product not selected';
 const source=p.source|| (p.source_sale_id?'Sales Order':'Buffer stock');
 const created=mo.created_at?new Date(mo.created_at).toLocaleDateString('en-GB'):'Not recorded';
 const cards=[['Product',(p.product_code||'—')+' · '+title],
  ['Quantity',num(p.quantity)+' '+(p.uom||'nos')],['Source',source],['Created',created]];
 const components=z.rows.map(x=>{
  const available=z.balance(x),make=x.stage!=='RM';
  const missing=available===null?null:Math.max(0,x.qty-available);
  const state=make?'<span class="gr-mfg-mo-neutral">Made in this MO</span>':
   available===null?'<span class="gr-mfg-mo-unknown">Stock not reconciled</span>':
   missing>0?'<strong class="gr-mfg-mo-short">Short '+E(num(missing))+'</strong>':
    '<strong class="gr-mfg-mo-good">Available</strong>';
  return '<tr><td><b>'+E(x.code)+'</b> · '+E(x.name)+'</td>'+
   '<td class="gr-mfg-mo-number">'+E(num(x.qty)+' '+x.uom)+'</td>'+
   '<td class="gr-mfg-mo-number">'+E(available===null?'—':num(available)+' '+x.uom)+'</td>'+
   '<td>'+state+'</td></tr>';
 });
 const works=z.tasks.map((task,i)=>{
   const w=actual.get(N(task.code)),d=w?.payload||{};
   const name=w?d.work_number||d.work_order_no||w.record_id:'Planned WO '+(i+1);
   const refLink=w?'<button type="button" class="gr-mfg-link" data-mfg-work-from-mo="'+E(w.record_id)+'">'+E(name)+'</button>':
    '<span class="gr-mfg-mo-projected">'+E(name)+'</span>';
   const stored=(context.routes||{})[task.code]||task.vendor;
   const selected=w?d.vendor||d.work_center||task.vendor:stored;
   const vendors=(context.vendors||[]).filter(v=>v.company_id===mo.company_id&&v.payload?.name);
   const vendorNames=[...new Set(['In-house',...vendors.map(v=>String(v.payload.name).trim()),selected].filter(Boolean))];
   const vendorCell=!w&&mo.status==='Draft'&&context.canEdit?
    '<select aria-label="Vendor / mode for '+E(task.code)+'" data-mfg-route="'+E(task.code)+'" class="gr-mfg-mo-vendor">'+
    vendorNames.map(v=>{
     const known=vendors.find(x=>N(x.payload?.name)===N(v));
     return '<option value="'+E(v)+'"'+(v===selected?' selected':'')+'>'+
       E(v+(known&&known.payload.status!=='Approved'?' (vendor master pending approval)':!known&&v!=='In-house'?' (not in vendor master)':''))+
       '</option>';
    }).join('')+'</select>':E(selected);
   return '<tr><td>'+refLink+'</td><td>'+E(ref(mo))+'</td>'+
    '<td>'+E(w?d.operation||task.operation:task.operation)+'</td>'+
    '<td><b>'+E(task.code)+'</b> · '+E(task.name)+'</td>'+
    '<td class="gr-mfg-mo-number">'+E(num(w?d.quantity:task.qty)+' '+(d.uom||task.uom))+'</td>'+
    '<td>'+vendorCell+'</td>'+
    '<td>'+E(d.scheduled_at||d.delivery_date||'—')+'</td>'+
    '<td><span class="gr-mfg-mo-stage">'+E(w?d.status||'Pending':'Draft')+'</span></td>'+
    '<td>'+E(w?'View Work Order':'Awaiting MO approval')+'</td></tr>';
 });
 const audit=(context.activities||[]).filter(a=>a.company_id===mo.company_id&&a.entity_id===mo.id);
 const activity=a=>{
  const user=(context.users||[]).find(u=>u.id===a.actor_id),person=user?.full_name||user?.username||'User';
  const when=a.occurred_at?new Date(a.occurred_at).toLocaleString('en-IN'):'Date not recorded';
  const what=a.action==='INSERT'?'Created Manufacturing Order':a.action==='UPDATE'?
   'Updated '+(a.field_name==='status'?'MO status':a.field_name||'MO'):(a.action||'Activity');
  return '<li><div class="gr-mfg-mo-activity-avatar">'+E(person.charAt(0).toUpperCase())+'</div>'+
   '<div><b>'+E(person)+'</b><small>'+E(when)+'</small><p>'+E(what)+'</p></div></li>';
 };
 return '<div class="gr-mfg-mo-dashboard">'+
 '<main class="gr-mfg-mo-main">'+
 '<div class="gr-mfg-mo-heading"><div><h2>'+E(ref(mo))+'</h2><p>'+
  E(mo.status==='Draft'?'Draft · '+z.tasks.length+' Work Orders planned':linked.length+' linked Work Orders')+
  '</p></div>'+
  (mo.status==='Draft'?'<button type="button" class="gr-mfg-outline" data-mfg-mo-edit>✎ '+(context.editOpen?'Hide':'Edit')+' MO Details</button>':'')+
 '</div>'+
 '<div class="gr-mfg-mo-summary">'+cards.map(([k,v])=>
  '<article><small>'+E(k)+'</small><strong>'+E(v)+'</strong></article>').join('')+'</div>'+
 '<section class="gr-mfg-mo-components"><header><h3>Components</h3><span>'+z.rows.length+' BOM items · '+E(z.revision)+'</span></header>'+
 '<div class="gr-mfg-mo-table-scroll"><table class="gr-mfg-mo-table"><thead><tr><th>Component</th><th>To Consume</th><th>Available</th><th>Status</th></tr></thead><tbody>'+
 (components.join('')||'<tr><td colspan="4">No BOM components found.</td></tr>')+'</tbody></table></div>'+
 '<p class="gr-mfg-mo-note">Availability is read from production stock records; absent balances are shown as “Stock not reconciled”, not an assumed zero. Subassemblies are planned within this MO.</p></section>'+
 '<section class="gr-mfg-mo-workorders"><header><h3>Work Orders</h3><span>'+
 E(mo.status==='Draft'?z.tasks.length+' planned · pending approval':linked.length+' actual linked Work Orders')+
 '</span></header>'+
 '<div class="gr-mfg-mo-table-scroll"><table class="gr-mfg-mo-table gr-mfg-mo-work-table"><thead>'+
 '<tr><th>Work Order</th><th>MO</th><th>Operation</th><th>Product</th><th>Qty</th><th>Vendor / Mode</th><th>Delivery Date</th><th>Stage</th><th>Next Step</th></tr>'+
 '</thead><tbody>'+(works.join('')||'<tr><td colspan="9">No Work Order steps found.</td></tr>')+'</tbody></table></div>'+
 (mo.status==='Draft'?'<p class="gr-mfg-mo-note">Preview only. Select Vendor / Mode for each planned WO, then click Save Draft to retain routing. WOs are created atomically after Engineering release and authorised MO approval; no stock is posted. Vendor-master approval is separate from MO approval.</p>':'')+
 '</section>'+
 (z.issues.length?'<p class="gr-mfg-mo-warning">'+E([...new Set(z.issues)].join(' · '))+'</p>':'')+
 '</main><aside class="gr-mfg-mo-activity" aria-label="Activity for this Manufacturing Order only">'+
 '<header><h3>Activity</h3><button type="button" class="gr-mfg-outline" data-mfg-audit>Log note</button></header>'+
 '<ul>'+(audit.length?audit.slice(0,15).map(activity).join(''):
 '<li class="gr-mfg-mo-activity-empty">No activity yet for this MO.</li>')+'</ul>'+
 '<button type="button" class="gr-mfg-mo-all-activity" data-mfg-audit>View full activity for '+E(ref(mo))+'</button>'+
 '</aside></div>';
}
window.GreenRichMOReference={render,plan};
})();