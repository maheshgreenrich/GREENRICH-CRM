/* Operates on visible record lists. Authority, edits and approval remain in the modules. */
window.OneDesk=function OneDesk(floor){
 const q=(s,p=document)=>p.querySelector(s), all=(s,p=document)=>Array.from(p.querySelectorAll(s));
 const el=(tag,cls='',text='')=>{let n=document.createElement(tag);n.className=cls;n.textContent=text;return n};
 const btn=(label,run,cls='one-button')=>{let b=el('button',cls,label);b.type='button';b.onclick=run;return b};
 const tone=s=>/cancel|short|overdue|low stock|reject|blocked/i.test(s)?'bad':/wait|pending|partial|approve$|approval|draft|due|rfq/i.test(s)?'warn':/done|received|approved|delivered|complete|available|paid|ready/i.test(s)?'ok':'info';
 const words=n=>(n?.innerText||n?.textContent||'').trim();
 function stage(name,count,note,active,run,color){
  const b=btn('',run,'one-stage');b.dataset.tone=color||tone(name);b.setAttribute('aria-pressed',String(active));
  b.append(el('span','',name),el('strong','',Number(count).toLocaleString('en-IN')),el('small','',note));return b
 }
 function csv(name,rows){
  const cell=x=>{let s=String(x??'');if(/^\s*[=+@-]/.test(s)&&!/^[-+]?[\d.,]+$/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
  const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  let a=el('a');a.download=name+'.csv';a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000)
 }
 function sheet(label,name,fields,actions=[],logs=[]){
  q('dialog.one-sheet')?.close();
  const d=el('dialog','one-sheet'),h=el('header'),title=el('div'),body=el('div','one-body'),dl=el('dl'),buttons=el('div','one-actions');
  d.setAttribute('aria-label',name);title.append(el('small','one-dim',label),el('h2','',name));h.append(title,btn('Close ×',()=>d.close()));
  fields.forEach(([k,v])=>{if(!k)return;const row=el('div');row.append(el('dt','',k),el('dd','',String(v??'—')||'—'));dl.append(row)});
  actions.forEach(([s,run],i)=>buttons.append(btn(s,()=>{d.close();run()},i?'one-button':'one-button one-action')));
  body.append(dl,buttons);
  if(logs.length){body.append(el('h3','','Activity'));logs.forEach(([m,t])=>{let p=el('p');p.append(el('div','',m),el('small','one-dim',t));body.append(p)})}
  d.append(h,body);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.onclick=e=>{if(e.target===d&&e.clientX<d.getBoundingClientRect().left)d.close()};d.showModal();
  return body
 }
 function keyboard(n,fn){
  n.tabIndex=0;n.addEventListener('keydown',e=>{if(e.target===n&&['Enter',' '].includes(e.key)){e.preventDefault();fn()}})
 }
 function paint(root){
  all('.b:not([data-tone]),.gr-order-approval-tag:not([data-tone]),.gr-order-stat:not([data-tone])',root).forEach(n=>n.dataset.tone=tone(words(n)));
  all('table',root).forEach(t=>{
   const heads=Array.from(t.rows[0]?.cells||[]);
   heads.forEach((h,i)=>{
    if(!/^(total|amount|cost|balance|sales price|value|price|taxable|tax |shipping charge)/i.test(words(h)))return;
    for(const row of t.rows)row.cells[i]?.classList.add('one-amount')
   })
  })
 }
 function inventory(ctx){
  const {I,keys,company,low,net,filter,set,open,history,scope}=ctx;
  const view=q('#v'),bar=q('.pb',view);if(!bar)return;
  const strip=el('section','one-strip');
  for(const [id,s,test,note,color] of [['','All products',()=>true,'Inventory catalogue','info'],['low','Low stock',low,'Below minimum','bad'],['sl','Saleable',c=>I[c].sl,'Sales enabled','ok'],['pu','Purchasable',c=>I[c].pu,'Purchase enabled','warn']]){
   strip.append(stage(s,scope.filter(test).length,note,id===filter,()=>set(id),color))
  }
  bar.before(strip);
  const searchBox=q('.sr',bar);if(searchBox)for(const node of [...searchBox.childNodes])if(node.nodeType===3&&node.textContent.includes('🔍'))node.remove();
  const money=x=>Number(x||0).toLocaleString('en-IN',{style:'currency',currency:'INR'});
  const exportList=()=>csv('Products',[['Reference','Product','Company','Type','On hand','Forecast','Unit','Sales price INR','Cost INR'],...keys.map(c=>{let x=I[c];return [c,x.n,company(c),x.t,x.tk===false?'':x.s,x.tk===false?'':net(c),x.u,x.sp||0,x.cs||0]})]);
  bar.insertBefore(btn('↓ Export CSV',exportList),q('.vt',bar));
  const input=q('input',bar);input.placeholder='Search product or code';input.setAttribute('aria-label','Search products');
  let timer;input.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!input.isConnected||input!==document.activeElement)return;
   const pos=input.selectionStart;input.onchange();const next=q('#v .pb input');if(next){next.focus({preventScroll:true});next.setSelectionRange(pos,pos)}},230)};
  all('.vt button',bar).forEach((n,i)=>{n.title=i?'List view':'Grid view';n.setAttribute('aria-label',n.title)});
  const count=q(':scope > .mu',bar);if(count)count.textContent=keys.length+' items';
  function preview(c){let x=I[c];sheet('Inventory  /  '+c,x.n,[['Company',company(c)],['Material type',x.t],['On hand',x.tk===false?'Untracked':x.s+' '+x.u],['Forecast',x.tk===false?'—':net(c)+' '+x.u],['Minimum',x.mn||0],['Sales price',money(x.sp)],['Cost',money(x.cs)],['Sales',x.sl?'Enabled':'Disabled'],['Purchase',x.pu?'Enabled':'Disabled'],['HSN',x.hsn],['GST',x.gst!=null?x.gst+'%':'—']],[['Open product',()=>open(c,'gen')],...(x.tk===false?[]:[['Forecast',()=>open(c,'fc')],['Stock moves',()=>open(c,'mv')]])],history(c))}
  all('.kc',view).forEach((n,i)=>{
   const c=keys[i],x=I[c],head=el('div','one-line'),flag=el('span','one-flag',x.tk===false?'Untracked':low(c)?'Low stock':x.s>0?'In stock':'Out of stock');
   flag.dataset.tone=x.tk===false?'neutral':low(c)?'bad':x.s>0?'ok':'warn';head.append(el('span','one-dim',c),flag);
   const name=el('div','one-product');name.append(q('img',n)||el('span','one-code',x.t),el('span','',x.n));
   const foot=el('div','one-line one-foot');foot.append(el('b','',money(x.sp)),el('span','one-dim',x.tk===false?'Untracked':x.s+' '+x.u+' on hand'));
   n.replaceChildren(head,name,el('div','one-dim',company(c)),foot);n.setAttribute('role','button');n.onclick=()=>preview(c);keyboard(n,()=>preview(c))
  });
  all('.w tr:has(td)',view).forEach((n,i)=>{if(!keys[i])return;const fn=()=>preview(keys[i]);n.onclick=e=>{if(!e.target.closest('[onclick].l,button'))fn()};keyboard(n,fn);n.style.cursor='pointer'});
  if(!keys.length){let p=el('div','one-empty','No products match these filters. ');p.append(btn('Clear filters',()=>set('',true)));bar.after(p)}
 }
 const textCell=td=>{const copy=td.cloneNode(true);all('button,script,style,[hidden],.one-avatar',copy).forEach(n=>n.remove());all('select',copy).forEach((n,i)=>n.replaceWith(all('select',td)[i]?.selectedOptions[0]?.text||''));all('br,small,div',copy).forEach(n=>n.before(' '));return copy.textContent.trim().replace(/\s+/g,' ')};
 function list(t,ctx,tools=true){
  if(!t||(t.dataset.oneList&&t.querySelector('td')===t.oneFirst)||!t.rows[0]?.querySelector('th'))return;
  const heads=Array.from(t.rows[0].cells,words),rows=Array.from(t.rows).filter(r=>r.cells.length>1&&r.cells[0].tagName==='TD');
  if(!rows.length)return;
  t.dataset.oneList='1';t.oneFirst=t.querySelector('td');t.classList.add('one-rows');
  const data=rows.map(r=>Array.from(r.cells,textCell));
  const status=heads.findIndex(x=>/^(status|stage|state|priority|approval status)$/i.test(x));
  const name=ctx?.name||words(q('#title'))||'Records';
  const statusOf=i=>status<0?'':words(q('.b,.one-flag,.gr-order-approval-tag',rows[i].cells[status]||rows[i]))||data[i][status]||'';
  rows.forEach((r,i)=>{
   const show=()=>{
    const actions=all('.l[onclick],button:not(:disabled),a[href]',r).filter(b=>b.getClientRects().length&&words(b)).map(b=>[b.matches('.l')?'Open '+words(b):words(b),()=>{if(b.isConnected)b.click()}]);
    const first=data[i].find(Boolean)||name;
    const body=sheet(name,first,heads.map((h,j)=>[h,data[i][j]]).filter(([k,v])=>v&&!/^(actions?|next step)$/i.test(k)),actions,ctx?.history?.(first)||[]);
    all('select:not(:disabled)',r).forEach(source=>{const label=el('label','',heads[source.closest('td').cellIndex]+' '),s=source.cloneNode(true);s.removeAttribute('id');s.removeAttribute('onchange');s.value=source.value;
     s.onchange=()=>{if(source.isConnected){body.closest('dialog').close();source.value=s.value;source.dispatchEvent(new Event('change',{bubbles:true}))}};label.append(s);body.append(label)})
   };
   r.addEventListener('click',e=>{if(!e.target.closest('input,button,select,a,textarea,[onclick],label,summary')&&!window.getSelection()?.toString())show()});keyboard(r,show)
  });
  if(!tools)return;
  const panel=el('section','one-list-tools'),bar=el('div','one-controls'),strip=el('div','one-strip'),chips=el('div','one-controls'),empty=el('div','one-empty','No matches. Clear a filter or try another search.');
  const field=el('input');field.type='search';field.placeholder='Search '+name.toLowerCase()+'…';field.setAttribute('aria-label',field.placeholder);
  const select=el('select'),col=heads.findIndex(x=>/^(vendor|source|company|location|vendor \/ mode|product|type|mo|category|channel|priority)$/i.test(x));
  const stages=Array.from(new Set(rows.map((_,i)=>statusOf(i)).filter(Boolean)));
  let active='',filtered=[];const count=el('small','one-dim');
  bar.append(field);
  if(col>=0){select.setAttribute('aria-label',heads[col]);select.add(new Option('All · '+heads[col],''));Array.from(new Set(data.map(a=>a[col]))).filter(Boolean).sort().forEach(v=>select.add(new Option(v,v)));bar.append(select)}
  function draw(){
   const needle=field.value.trim().toLowerCase(),matches=data.map((a,i)=>i).filter(i=>(!select.value||select.value===data[i][col])&&data[i].join(' ').toLowerCase().includes(needle));
   filtered=matches.filter(i=>!active||statusOf(i)===active);const visible=new Set(filtered);
   rows.forEach((r,i)=>r.toggleAttribute('data-one-hide',!visible.has(i)));
   count.textContent=filtered.length+' of '+rows.length;empty.hidden=!!filtered.length;
   strip.replaceChildren();chips.replaceChildren();
   if(stages.length&&stages.length<=10)for(const s of ['',...stages]){
    const n=matches.filter(i=>!s||statusOf(i)===s).length;
    strip.append(stage(s||'All records',n,!s?'Current selection':Math.round(100*n/(matches.length||1))+'% of selection',s===active,()=>{active=s===active?'':s;draw()}))
   }
   for(const [v,fn] of [[active,()=>active=''],[field.value,()=>field.value=''],[select.value,()=>select.value='']])if(v)chips.append(btn(v+' ×',()=>{fn();draw()},'one-button one-chip'))
  }
  field.oninput=select.onchange=draw;bar.append(count,btn('↓ Export CSV',()=>csv(name,[heads,...filtered.map(i=>data[i])])));
  panel.append(strip,bar,chips,empty);const host=t.closest('.w,.table-wrap')||t;host.before(panel);draw()
 }
 function decorate(ctx){
  const root=q('#v');if(!root)return;paint(root);
  all('.k.cl',root).forEach(n=>{n.setAttribute('role','button');keyboard(n,()=>n.click())});
  if(ctx.catalog)inventory(ctx);
  else if(ctx.isList)all(':scope > .w > table',root).forEach(t=>list(t,ctx))
 }
 if(floor){document.body.classList.add('one-floor');return decorate}
 window.OneUI={stage,btn,el,sheet,csv,tone,list};
 const app=q('#app');if(!app)return;
 const scope=q('#headerCompanySelect'),nav=q('#nav');
 if(scope&&nav){const label=el('label','one-org');label.append(el('span','','Workspace'),scope);nav.before(label);q('.gr-header-company-picker')?.remove()}
 const groups={dashboard:'Overview',crm:'Overview',attendance:'Overview',users:'Administration',roles:'Administration',leads:'Sales & CRM',customers:'Sales & CRM',tasks:'Sales & CRM',orders:'Sales & CRM',quotations:'Sales & CRM',dispatch:'Operations',stock:'Operations',manufacturing:'Operations',purchase:'Operations',service:'Operations',marketing:'Engagement',accounts:'Finance',settings:'Workspace'};
 function navigation(){
  if(!nav||q('.one-group',nav))return;
  const order=Object.keys(groups).sort((a,b)=>['Overview','Sales & CRM','Operations','Engagement','Finance','Administration','Workspace'].indexOf(groups[a])-['Overview','Sales & CRM','Operations','Engagement','Finance','Administration','Workspace'].indexOf(groups[b]));
  for(const key of order){const item=q('button[data-page="'+key+'"]',nav);if(item)nav.append(item)}
  let prev='';for(const b of all('button[data-page]',nav)){let g=groups[b.dataset.page];if(g&&g!==prev)b.before(el('div','one-group',g));prev=g;b.append(el('small','one-count'))}
 }
 function leads(content){
  const board=q('.gl-board',content);
  if(!board||board.dataset.one)return;
  board.dataset.one='1';
  const cols=all('.gl-column',board),tabs=el('div','one-controls one-lead-tabs');
  if(!cols.length)return;
  const total=all('.gl-card',board).length;
  const activate=index=>{
   cols.forEach((col,i)=>{col.toggleAttribute('data-one-hide',index!==-1&&index!==i);col.classList.toggle('one-lane',i===index)});
   all('button',tabs).forEach((b,i)=>b.setAttribute('aria-pressed',String(index===i-1)))
  };
  tabs.append(btn('All leads · '+total,()=>activate(-1)));
  cols.forEach((col,i)=>{
   let count=all('.gl-card',col).length;
   const tab=btn(col.dataset.stage+' · '+count,()=>activate(i));tabs.append(tab);
   if(!count)q('.gl-list',col)?.append(el('div','one-empty','No leads at this stage'));
   for(const card of all('.gl-card',col)){
    card.addEventListener('click',e=>{
     if(e.target.closest('button,a,input,select,summary,[onclick]')||window.getSelection()?.toString())return;
     const name=words(q('.gl-name-link',card)),data=all('.gl-card-line',card).map(r=>[words(r.firstElementChild),words(r.lastElementChild)]);
     const actions=all('button[data-gl-action]',card).filter(b=>!b.disabled&&b.getClientRects().length).map(b=>[b.classList.contains('gl-name-link')?'Open profile':b.title||b.getAttribute('aria-label')||words(b),()=>b.click()]).filter(a=>a[0]);
     sheet('Leads  /  '+col.dataset.stage,name,data,actions)
    })
   }
  });
  board.before(tabs);activate(-1)
 }
 function filterPills(content){
  const form=q('.page.active .gr-order-filters,.page.active .gr-dispatch-filters',content);
  if(!form)return;
  const fields=all('input,select',form).filter(n=>!n.disabled&&n.value&&n.value!=='all'&&n.type!=='hidden'&&(!n.id.endsWith('-period')||n.value!=='month'));
  const key=JSON.stringify(fields.map(n=>[n.id,n.value]));
  if(form.dataset.onePills===key)return;
  form.dataset.onePills=key;
  const box=el('div','one-controls one-pills');
  for(const f of fields){
   const caption=f.selectedOptions?.[0]?.text||f.value;
   box.append(btn(caption+' ×',()=>{
    f.value=f.tagName==='SELECT'?(f.id.endsWith('-period')?'month':'all'):'';
    f.dispatchEvent(new Event(f.oninput?'input':'change',{bubbles:true}))
   },'one-button one-chip'))
  }
  if(form.nextElementSibling?.classList.contains('one-pills'))form.nextElementSibling.remove();
  if(fields.length)form.after(box)
 }
 function sync(){
  navigation();const content=q('#content');if(!content)return;
  paint(content);leads(content);filterPills(content);
  const active=q('#nav button.active .one-count');
  const total=q('.page.active #sales-table,.page.active #dispatch-table',content);
  if(active&&total){const value=String(all('tr',total).filter(r=>r.cells.length>1).length);if(active.textContent!==value)active.textContent=value}
  all('.gr-contact-table table,.gl-follow-table,.page.active #tasks-table,.page.active #customers-table',content).forEach(n=>{
   const t=n.closest('table');if(t?.offsetWidth&&!t.closest('dialog'))list(t,null,false)
  });
  all('#sales-table [data-order-cell="customer"],#dispatch-table tr td:nth-child(3)',content).forEach(cell=>{
   if(q('.one-avatar',cell))return;
   const name=words(q('button,strong',cell));if(!name)return;
   const avatar=el('span','one-avatar',name.split(/\s+/).slice(0,2).map(s=>s.charAt(0)).join('').toUpperCase());avatar.setAttribute('aria-hidden','true');cell.prepend(avatar)
  });
  all('.page.active #dispatch-table tr',content).forEach(r=>{if(r.dataset.oneRow||r.cells.length<2)return;r.dataset.oneRow='1';const open=()=>{const t=r.closest('table');const h=Array.from(t.rows[0].cells,words);sheet('Dispatch',words(q('strong',r)),Array.from(r.cells,(c,i)=>[h[i],textCell(c)]).slice(0,-1),all('button:not(:disabled)',r).filter(b=>words(b)&&!b.matches('[aria-haspopup]')).map(b=>[words(b),()=>b.click()]))};keyboard(r,open);r.style.cursor='pointer';r.addEventListener('click',e=>{if(!e.target.closest('button,a,input,select,summary,[role=menu],details'))open()})});
  all('.page.active #orders-status-report .gr-order-stat,.page.active #dispatch-metrics .gr-order-stat',content).forEach((n,i)=>{
   if(n.dataset.oneBound)return;n.dataset.oneBound='1';const key=n.closest('#dispatch-metrics')?null:['all','approval','approved','sent','today',null,'void'][i];if(!key&&!n.closest('#dispatch-metrics'))return;
   const run=()=>{if(key)q('[data-sales-status="'+key+'"]',content)?.click();else{const s=q('#dispatch-status-filter',content);s.value=s.value===words(q('span',n))?'all':words(q('span',n));s.dispatchEvent(new Event('change',{bubbles:true}))}};
   n.setAttribute('role','button');keyboard(n,run);n.onclick=run
  });
 }
 let queued=false;
 new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;sync()})}}).observe(app,{childList:true,subtree:true});sync()
};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>window.OneDesk(false));else window.OneDesk(false);
