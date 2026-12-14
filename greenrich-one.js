'use strict';
(()=>{const $=s=>document.querySelector(s);let db=null,user=null,profile=null,roles=[],permissions=[],people=[],page=(['#users','#roles','#settings-users','#settings-roles','#field-location-access','#settings-field-access'].includes(location.hash)?'settings':location.hash==='#live-staff-gps'?'service':(['dashboard','crm','attendance','leads','customers','tasks','orders','quotations','dispatch','stock','manufacturing','marketing','operations','service','purchase','accounts','settings'].includes(location.hash.slice(1))?location.hash.slice(1):'dashboard')),company=null;
let settingsInitialTab=({'#users':'users','#roles':'roles','#settings-users':'users','#settings-roles':'roles','#field-location-access':'fieldaccess','#settings-field-access':'fieldaccess'})[location.hash]||'fieldaccess';
const modules=['dashboard','crm','attendance','users','roles','leads','customers','tasks','orders','quotations','dispatch','stock','manufacturing','marketing','service','purchase','accounts','settings'];
const labels={dashboard:'Dashboard',crm:'Sales & CRM Overview',tasks:'Follow-ups',channels:'Sales Channels',attendance:'Attendance',users:'Users',roles:'Create & Manage Roles',leads:'Leads & CRM',customers:'Customers',sales:'Sales',marketing:'Marketing',orders:'Sales Orders',quotations:'Quotations & PDF',dispatch:'Dispatch',stock:'Inventory',manufacturing:'Manufacturing',service:'Service and Installation',purchase:'Purchase Orders',accounts:'Accounts',settings:'Settings',reports:'Reports'};
const crmMap={crm:'dashboard',leads:'leads',customers:'customers',sales:'sales',tasks:'tasks',orders:'sales',dispatch:'dispatch'};
const crmAccess=()=>({
 dashboard:can('sales')&&can('customers')&&can('leads'),
 sales:can('sales')||can('orders'),
 customers:true,
 leads:can('leads'),
 tasks:can('leads')||can('marketing'),
 products:can('stock'),
 dispatch:can('dispatch')||can('orders')||can('stock'),
 channels:roleName()==='Admin',
 reports:roleName()==='Admin'
});
let pageRenderEpoch=0;
const canOpenPage=m=>['channels','reports','users','roles'].includes(m)?false:m==='settings'?roleName()==='Admin':m==='attendance'||m==='service'||can(m)||(m==='manufacturing'&&can('stock'))||
 (m==='crm'&&crmAccess().dashboard)||
 (m==='customers'&&crmAccess().customers)||
 (m==='orders'&&crmAccess().sales)||
 (m==='quotations'&&(can('sales')||can('orders')))||
 (m==='dispatch'&&crmAccess().dispatch)||
 (m==='tasks'&&crmAccess().tasks)||
 (m==='channels'&&crmAccess().channels);
const act=['view','create','edit','delete','approve','export'];const fmt=d=>new Date(d+'T12:00:00').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'});const today=()=>new Date().toLocaleDateString('en-CA');const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const show=(id)=>['setup','login','app'].forEach(k=>$('#'+k).hidden=k!==id);const toast=(x,type)=>window.GreenRichNotify?.(x,type);const can=(m,a='view')=>profile&&((roleName()==='Admin')||permissions.some(p=>p.role_id===profile.role_id&&p.module===m&&p.action===a&&p.allowed));const roleName=()=>roles.find(r=>r.id===profile?.role_id)?.name||'Employee';
const query=async(t)=>{let {data,error}=await db.from(t).select('*');if(error)throw Error(error.message);return data||[]};
async function start(){const publicConfig=window.GREENRICH_PUBLIC_CONFIG;if(publicConfig?.supabaseUrl&&publicConfig?.publishableKey){localStorage.setItem('gr-supabase-url',publicConfig.supabaseUrl);localStorage.setItem('gr-supabase-key',publicConfig.publishableKey);}const url=localStorage.getItem('gr-supabase-url'),key=localStorage.getItem('gr-supabase-key');if(!url||!key){show('setup');return}if(!window.supabase){show('setup');toast('Authentication library unavailable');return}db=window.supabase.createClient(url,key);let {data}=await db.auth.getSession();if(data.session)await enter();else show('login')}
async function enter(){
 const auth=await db.auth.getUser();
 if(!auth.data.user){show('login');return}
 user=auth.data.user;
 try{
  // Independent authenticated reads run concurrently instead of five sequential requests.
  const [roleRows,profileResult,permissionRows,employeeRows,settingsRows]=await Promise.all([
   query('gr_roles'),
   db.from('gr_profiles').select('*').eq('id',user.id).single(),
   query('gr_role_permissions'),
   query('gr_profiles'),
   query('gr_company_settings')
  ]);
  if(profileResult.error||!profileResult.data?.active)throw Error('No active employee profile. Ask your Admin to set up your profile.');
  profile=profileResult.data;roles=roleRows;permissions=permissionRows;people=employeeRows;company=settingsRows[0]||null;
  await window.GreenRichCompanies.configure({userId:user.id,companyIds:profile.company_ids,db});
  $('#userName').textContent=profile.full_name;$('#userRole').textContent=roleName();configureCompanySelector();
  document.title='GreenRich ONE · '+(company?.company_name||'CRM');
  if(window.GreenRichAttendance?.configure)window.GreenRichAttendance.configure({client:db,user,profile,roles,permissions});
  window.GreenRichWhatsAppWorkflows?.configure?.({
   db,companies:window.GreenRichCompanies.allowed(),selectedCompany:window.GreenRichCompanies.selected(user.id),
   userId:user.id,admin:roleName()==='Admin',notify:toast,permission:act=>can('marketing',act),
   canLeads:can('leads','view'),canCustomers:can('customers','view')
  });
  if(page==='operations'){page='manufacturing';history.replaceState(null,'','#manufacturing')}
  show('app');window.GreenRichFieldGPS?.start(db);window.GreenRichFollowupAlarm?.start({db,userId:user.id,companyIds:window.GreenRichCompanies.allowed(),role:roleName()});window.GreenRichSidebar?.init({userId:user.id});navigation();window.GreenRichBranding?.configure(db);
  // Attendance status is useful but should never block dashboard navigation or first paint.
  void attendanceQuick().catch(e=>{console.warn('Attendance switch could not initialize',e)});
  await render();
 }catch(e){window.GreenRichFieldGPS?.stop();window.GreenRichFollowupAlarm?.stop();document.querySelector('#grFieldTracker')?.remove();await db.auth.signOut();show('login');toast(e.message)}
}
const menuIcons={
 crm:'<path d="M3 3v18h18"/><path d="m7 15 4-4 3 2 5-7"/><circle cx="19" cy="6" r="1"/>',
 tasks:'<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
 channels:'<rect x="2" y="3" width="8" height="8" rx="1"/><rect x="14" y="3" width="8" height="8" rx="1"/><rect x="8" y="15" width="8" height="6" rx="1"/><path d="M6 11v2h12v-2M12 13v2"/>',
 dashboard:'<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
 attendance:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 16l2.2 2.2L16 13"/>',
 users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
 roles:'<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
 leads:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M6 17a3 3 0 0 1 6 0M15 9h4M15 13h4"/>',
 customers:'<path d="M3 21V5l9-3 9 3v16M3 9h18M8 21v-5h8v5"/>',
 sales:'<path d="M3 7h18M6 3v4M18 3v4M5 11h14v10H5zM9 15h6"/>',
 marketing:'<path d="M12 3C6.8 3 2.5 6.9 2.5 11.7c0 1.8.6 3.5 1.6 4.9L3 21l4.8-1.3c1.3.7 2.8 1 4.2 1 5.3 0 9.5-3.8 9.5-8.8S17.2 3 12 3Z"/><path d="M8 8.8c.5 3 3.1 5.6 6.2 6.4l1.8-1.4-2.2-1.2-1.2 1-2.3-2.1.8-1.3-1.5-2Z"/>',
 orders:'<path d="M4 7h16l-1 13H5L4 7ZM8 7a4 4 0 0 1 8 0"/>',
 quotations:'<path d="M5 2h10l5 5v15H5zM14 2v6h6M8 12h9M8 16h9M8 20h6"/>',
 stock:'<path d="m12 2 9 5-9 5-9-5 9-5ZM3 7v10l9 5 9-5V7M12 12v10"/>',
 service:'<path d="M14 6a5 5 0 0 0-6 6l-5 5a2 2 0 0 0 4 4l5-5a5 5 0 0 0 6-6l-3 3-4-4 3-3z"/>',
 manufacturing:'<path d="M3 21V9l6 4V9l6 4V5h6v16H3zM7 17h2M13 17h2M18 17h1"/>',
 operations:'<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7zM11 7h2M7 11v2M17 11v2"/>',
 purchase:'<path d="M3 4h2l2.2 11h11l2.1-8H6M10 20h.01M18 20h.01"/>',
 accounts:'<rect x="2" y="5" width="20" height="16" rx="2"/><path d="M2 10h20M16 15h3"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .8 1.4-2 2-.9-.9a8 8 0 0 1-2.3 1l-.3 1.5h-3l-.3-1.5a8 8 0 0 1-2.3-1l-.9.9-2-2 .8-1.4a8 8 0 0 1-.4-2.5L5 12l1.6-.5a8 8 0 0 1 .4-2.5L6.2 7.6l2-2 .9.9a8 8 0 0 1 2.3-1l.3-1.5h3l.3 1.5a8 8 0 0 1 2.3 1l.9-.9 2 2-.8 1.4a8 8 0 0 1 .4 2.5L21 12l-1.6.5a8 8 0 0 1 0 2.5Z"/>',
 reports:'<path d="M3 3v18h18M7 15l5-5 4 3 5-7"/>'
};
function configureCompanySelector(){
 const select=$('#headerCompanySelect'),manager=window.GreenRichCompanies;if(!select||!manager)return;
 const valid=manager.allowed(),selected=manager.selected(user?.id);
 select.replaceChildren();
 manager.list().filter(c=>valid.includes(c.id)).forEach(c=>{const option=document.createElement('option');option.value=c.id;option.textContent=c.name;select.append(option)});
 if(valid.length===2){const option=document.createElement('option');option.value='all';option.textContent='Both Companies';select.append(option)}
 select.value=selected;
 const label=$('#activeCompanyLabel');if(label)label.textContent=manager.name(user?.id);
 select.disabled=valid.length<=1;
 select.onchange=()=>{
  try{
   manager.choose(select.value,user.id);
   if(label)label.textContent=manager.name(user.id);
   document.title='GreenRich ONE · '+manager.name(user.id);
   if(crmMap[page]||page==='stock'||page==='manufacturing'||page==='purchase'||page==='marketing'||page==='quotations')void render();
   // Attendance is a completed module: changing company never re-renders it.
  }catch(error){toast(error.message);select.value=manager.selected(user.id)}
 };
}
function navigation(){
 const visible=modules.filter(canOpenPage);
 $('#nav').innerHTML=visible.map(m=>'<button type="button" data-page="'+m+'" aria-label="'+esc(labels[m])+'" title="'+esc(labels[m])+'" aria-current="'+(page===m?'page':'false')+'" class="'+(page===m?'active':'')+'"><svg class="gr-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(menuIcons[m]||menuIcons.dashboard)+'</svg><span>'+labels[m]+'</span></button>').join('');
 $('#nav').querySelectorAll('button').forEach(b=>b.onclick=()=>{if(page===b.dataset.page){window.GreenRichSidebar?.collapseMobile();return}page=b.dataset.page;history.replaceState(null,'','#'+page);window.GreenRichSidebar?.collapseMobile();navigation();void render()});
}
async function attendanceQuick(){
 const area=$('#attendanceQuick');
 area.innerHTML='<div class="gr-attendance-switch-wrap"><span class="gr-switch-label">Attendance</span><button id="grAttendanceSwitch" type="button" role="switch" aria-checked="false" aria-label="Loading attendance" disabled><span class="gr-switch-track"><span class="gr-switch-thumb"></span></span><span id="grSwitchAction">Loading</span></button><small id="grClockInfo" aria-live="polite"></small></div>';
 const button=$('#grAttendanceSwitch'),actionText=$('#grSwitchAction'),info=$('#grClockInfo');
 const key=localStorage.getItem('gr-supabase-key'),url=localStorage.getItem('gr-supabase-url');
 if(!key||!url){info.textContent='Not configured';return}
 const session=(await db.auth.getSession()).data.session;
 if(!session){info.textContent='Sign in required';return}
 const headers={Authorization:'Bearer '+session.access_token,apikey:key};
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric'}).formatToParts(new Date());
 const part=t=>parts.find(p=>p.type===t)?.value,day=part('year')+'-'+part('month')+'-'+part('day');
 const api=(url.endsWith('/')?url.slice(0,-1):url)+'/functions/v1/attendance-api';
 const send=async(path,method='GET',body=null)=>{
  // Avoid leaving the attendance button stuck on "Loading" when mobile internet stalls.
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),16000);
  try{
   const r=await fetch(api+path,{method,
    headers:{...headers,...(method==='POST'?{'Content-Type':'application/json'}:{})},
    body:method==='POST'?JSON.stringify(body||{}):undefined,cache:'no-store',signal:controller.signal});
   const payload=await r.json().catch(()=>({}));
   if(!r.ok)throw Error(payload?.error?.message||'Attendance service unavailable');
   return payload.data;
  }catch(error){
   if(error?.name==='AbortError')throw Error('Attendance connection timed out. Tap Retry.');
   throw error;
  }finally{clearTimeout(timeout)}
 };
 try{
  const history=await send('/attendance/me?from='+day+'&to='+day+'&pageSize=1');
  if(!button.isConnected)return;
  const record=history?.items?.[0],checkedIn=!!record?.check_in,checkedOut=!!record?.check_out;
  const canCheckIn=!record,canCheckOut=checkedIn&&!checkedOut;
  const state=checkedOut?'finished':canCheckOut?'in':record?'marked':'out';
  button.dataset.state=state;button.setAttribute('aria-checked',String(canCheckOut||checkedOut));
  button.setAttribute('aria-label',canCheckIn?'Check in for today':canCheckOut?'Check out for today':checkedOut?'Attendance completed for today':'Attendance already marked for today');
  button.disabled=!canCheckIn&&!canCheckOut;
  actionText.textContent=canCheckIn?'Check In':canCheckOut?'Check Out':checkedOut?'Completed':'Marked';
  let gpsHint=' · GPS status unavailable';
  try{gpsHint=(await window.GreenRichFieldGPS.requiresAttendanceGPS(db))?' · GPS required':' · Time only'}
  catch(error){console.warn('Could not verify employee GPS assignment',error.message)}
  if(!button.isConnected)return;
  info.textContent=(checkedOut?'Checked out':canCheckOut?'Checked in':record?'Recorded':'Not checked in')+gpsHint;
  button.title=gpsHint.includes('required')?'GPS location is required for your attendance. Allow browser location access.':'Attendance date and time';
  button.onclick=async()=>{
   if(button.disabled)return;
   const mode=canCheckIn?'in':'out';
   button.disabled=true;button.dataset.state='busy';actionText.textContent='Saving';
   try{
    const gps=await window.GreenRichFieldGPS.attendanceBody(db);
     await send('/attendance/check-'+mode,'POST',gps);
    toast(mode==='in'?'Check-in recorded':'Check-out recorded');
    await attendanceQuick();
    if(page==='attendance')window.GreenRichAttendance?.refreshOwn?.();
   }catch(error){
    toast(error.message);
    await attendanceQuick();
    const note=document.querySelector('#grClockInfo');
    if(note)note.textContent=error.message;
   }
  };
 }catch(error){
  if(!button.isConnected)return;
  info.textContent='Attendance unavailable · tap Retry';
  button.title=error.message;
  button.dataset.state='out';
  button.setAttribute('aria-label','Retry loading attendance status');
  button.disabled=false;
  actionText.textContent='Retry';
  button.onclick=()=>void attendanceQuick();
 }
}
let attendancePeople=[];
function scopeAllows(module,action,id,staff=people){
 if(!can(module,action))return false;
 if(roleName()==='Admin')return true;
 const p=permissions.find(x=>x.role_id===profile.role_id&&x.module===module&&x.action===action);
 return !!p?.allowed&&(id===user.id||p.data_scope==='all'||(p.data_scope==='team'&&staff.some(x=>x.id===id&&x.manager_id===user.id)));
}
async function mark(id,status,date){
 try{
  const r=await db.rpc('gr_attendance_save',{p_user:id,p_date:date,p_status:status,p_remark:''});
  if(r.error)throw Error(r.error.message);
  toast('Attendance saved');await attendanceQuick();await render();
 }catch(e){toast(e.message)}
}
async function removeAttendance(id,date){
 if(!scopeAllows('attendance','delete',id,attendancePeople))return toast('Delete permission denied');
 if(!confirm('Delete this attendance entry?'))return;
 const r=await db.rpc('gr_attendance_remove',{p_user:id,p_date:date});
 if(r.error)return toast(r.error.message);
 toast('Attendance removed');await attendanceQuick();await render();
}
function card(t,v,sub=''){return '<div class="card"><small>'+esc(t)+'</small><strong>'+esc(v)+'</strong><small>'+esc(sub)+'</small></div>'}
function openInventoryWorkspace(target,host,action=null,product=null){
 // Only an explicit click in the active Inventory page may create a deep link.
 if(page!=='stock'||!host?.isConnected||!['purchase','manufacturing'].includes(target)||!canOpenPage(target))return;
 if(navigator.userActivation&&navigator.userActivation.isActive===false)return;
 if(action&&product){
  if(target==='manufacturing'&&action!=='mo')return;
  if(!window.GreenRichCompanies.allowed().includes(product.company))return;
  const destination=target==='purchase'?'gr-one-manufacturing-purchase-target':'gr-one-inventory-mfg-target';
  const value=target==='purchase'?{sub:'po',create:true,product}:{action,product};
  try{sessionStorage.setItem(destination,JSON.stringify(value))}catch{return}
 }
 page=target;history.replaceState(null,'','#'+target);navigation();void render();
}
async function render(){
 const classicMode=arguments[0]===true;
 // Render is NEVER allowed to navigate. Only an explicit user route action can change page.
 // A separate host per render prevents late responses from a previous page replacing the current view.
 const renderEpoch=++pageRenderEpoch;
 const requestedPage=page;
 if(!canOpenPage(requestedPage)){
  const content=$('#content');
  content.replaceChildren();
  const warning=document.createElement('div');
  warning.className='notice';
  warning.textContent='You do not have access to this page. Select another page from the menu.';
  content.append(warning);
  return;
 }
 // The persistent #content element does not tell background dashboard
 // refreshes whether Dashboard is still open. Stop them on page changes.
 if(page!=='dashboard')window.GreenRichDashboardV2?.stop?.();
 $('#title').textContent=labels[requestedPage];
 const content=$('#content');
 window.GreenRichERPActivity?.install({db,companies:window.GreenRichCompanies.allowed(),companyId:window.GreenRichCompanies.selected(user.id),userId:user.id,page:requestedPage});
 const c=document.createElement('div');
 c.className='gr-route-render-host';
 c.dataset.routePage=requestedPage;
 content.replaceChildren(c);
 try{
  const productionRoutes=['manufacturing','stock','purchase','orders','dispatch'];
  const productionAccess=window.mountComposter && productionRoutes.includes(requestedPage) &&
   ['stock','purchase'].every(m=>act.every(a=>can(m,a)));
  const showProduction=()=>{
   const manager=window.GreenRichCompanies;
   const container=document.createElement('div');
   container.className='gr-route-render-host';
   container.dataset.routePage=requestedPage;
   content.replaceChildren(container);
   return window.mountComposter(container,{
    db,companies:manager.allowed(),scope:manager.selected(user.id),entry:requestedPage,
    name:profile?.full_name||profile?.username||"Employee",role:roleName(),
    companyName:id=>manager.list().find(x=>x.id===id)?.name||id,
    navigate:target=>{
     if(!container.isConnected||renderEpoch!==pageRenderEpoch||!productionRoutes.includes(target)||!canOpenPage(target))return false;
     page=target;
     container.dataset.routePage=target;
     history.replaceState(null,'','#'+target);
     navigation();
     $('#title').textContent=labels[target];
     return true;
    }
   },()=>{if(container.isConnected)void render(true)});
  };
  const nativeTarget=productionAccess&&(
    (page==='manufacturing'&&sessionStorage.getItem('gr-one-inventory-mfg-target'))||
    (page==='purchase'&&sessionStorage.getItem('gr-one-manufacturing-purchase-target')));
  if(productionAccess&&!classicMode&&!nativeTarget&&!['orders','dispatch'].includes(requestedPage))return await showProduction();
 if(crmMap[requestedPage]&&crmCache&&crmCache.company===window.GreenRichCompanies?.selected(user?.id)){
  content.replaceChildren(crmCache.host);
  window.GreenRichCRM.switchPage(crmMap[requestedPage]);
  if(productionAccess)addProductionSwitch();
  return;
 }
  function addProductionSwitch(){
   const switcher=document.createElement('button');
   switcher.type='button';switcher.textContent=requestedPage==='orders'?'Production planning':labels[requestedPage]+' · Production';
   switcher.style.cssText='background:#214edc;color:white;border:0;border-radius:7px;padding:8px 14px;font-weight:600;cursor:pointer';
   switcher.onclick=showProduction;
   content.prepend(switcher);
  }
  if(productionAccess)addProductionSwitch();
  if(page==='dashboard')await dashboard(c);
  else if(page==='attendance')await attendance(c);
  else if(page==='settings'){crmCache=null;await settings(c)}
  else if(page==='service')serviceInstallation(c)
  else if(page==='stock'){
   if(!window.GreenRichInventory)throw Error('Inventory module not loaded. Refresh Greenrich ONE.');
   const manager=window.GreenRichCompanies;
   await window.GreenRichInventory.mount(c,{
    db,userId:user.id,companies:manager.allowed(),scope:manager.selected(user.id),
    companyName:id=>manager.list().find(x=>x.id===id)?.name||id,
    can:(module,action='view')=>roleName()==='Admin'||can(module,action),
    openPurchase:(action,product)=>openInventoryWorkspace('purchase',c,action,product),
    openManufacturing:(action,product)=>openInventoryWorkspace('manufacturing',c,action,product)
   });
  }
  else if(page==='manufacturing'||page==='purchase')await manufacturing(c)
  else if(page==='accounts')await window.GreenRichAccounts.mount(c,{db,companyId:window.GreenRichCompanies.selected(user.id)})
  else if(page==='quotations'){
   if(!window.GreenRichQuotations)throw Error('Quotation module not loaded. Refresh the page.');
   const list=window.GreenRichCompanies.list();
   await window.GreenRichQuotations.mount(c,{db,userId:user.id,companies:window.GreenRichCompanies.allowed(),company:window.GreenRichCompanies.selected(user.id),companyNames:Object.fromEntries(list.map(x=>[x.id,x.name])),admin:roleName()==='Admin',canEdit:roleName()==='Admin'||can('sales','create')||can('orders','create'),notify:toast});
  }
   else if(page==='marketing'){
    if(!window.GreenRichWhatsAppWorkflows)throw Error('CRM Marketing module is not loaded. Refresh GreenRich ONE.');
    await window.GreenRichWhatsAppWorkflows.mountMarketing(c,{db,companies:window.GreenRichCompanies.allowed(),
      selectedCompany:window.GreenRichCompanies.selected(user.id),userId:user.id,admin:roleName()==='Admin',
      permission:action=>can('marketing',action),canLeads:can('leads','view'),canCustomers:can('customers','view'),notify:toast});
   }
  else if(crmMap[page])await crmWorkspace(c,crmMap[page]);
  else await placeholder(c)
 }catch(e){if(renderEpoch===pageRenderEpoch&&c.isConnected)c.innerHTML='<div class="notice">'+esc(e.message)+'</div>'}
}
async function dashboard(c){
 if(!window.GreenRichExecutiveDashboard)throw Error('Dashboard not loaded. Refresh GreenRich ONE.');
 await window.GreenRichExecutiveDashboard.mount(c,{db,userId:user.id,
 companyIds:window.GreenRichCompanies.allowed(),selectedCompany:window.GreenRichCompanies.selected(user.id),notify:toast,admin:roleName()==='Admin',role:roleName(),canExport:roleName()==='Admin'||can('dashboard','export'),canModule:module=>can(module)});
}
async function attendance(c){
 if(!window.GreenRichAttendance)throw Error('Attendance module script has not loaded. Refresh GreenRich ONE.');
 await window.GreenRichAttendance.mount(c);
}
let crmCache=null,crmAssetsPromise=null;
const loadCrmAssets=()=>{
 if(crmAssetsPromise)return crmAssetsPromise;
 const load=(url,test)=>test()?Promise.resolve():new Promise((resolve)=>{
  const script=document.createElement('script');script.src=url;script.async=true;
  script.onload=resolve;script.onerror=resolve;document.head.append(script);
 });
 // Load only when CRM opens, leaving login and attendance fast.
 return crmAssetsPromise=Promise.all([
  load('https://cdn.jsdelivr.net/npm/chart.js@4.4.8/dist/chart.umd.min.js',()=>!!window.Chart),
  load('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',()=>!!window.XLSX)
 ]);
};
async function crmWorkspace(container,view,adminTools=false){
 if(adminTools&&roleName()!=='Admin')throw Error('Only Admin can open company administration tools');
 if(!window.GreenRichCRM)throw Error('Sales & CRM module has not loaded. Refresh the page.');
 const access=crmAccess(),allowed=adminTools?['channels','reports']:Object.entries(access).filter(([key,v])=>v&&key!=='channels'&&key!=='reports').map(([key])=>key);
 if(!allowed.includes(view))throw Error('You do not have permission to open this CRM section');
 if(!adminTools){
  const host=document.createElement('div');
  crmCache={host,company:window.GreenRichCompanies?.selected(user?.id)||'grow-india'};
  container.append(host);container=host;
 }
 await window.GreenRichCRM.mount(container,view,allowed,window.GreenRichCompanies?.selected(user?.id)||'grow-india',window.GreenRichCompanies?.name(user?.id)||'GreenRich Grow India Pvt Ltd',adminTools===true,db,roleName()==='Admin',roleName()==='Admin'||can('sales','export')||can('orders','export'),window.GreenRichCompanies.allowed(),roleName()==='Admin'||can('sales','create')||can('sales','edit'),roleName()==='Admin'||can('sales','approve')||can('orders','approve'),roleName()==='Admin'||can('dispatch','edit')||can('stock','edit')||can('orders','edit'),{
 customer:Object.fromEntries(['view','create','edit','delete','export'].map(action=>[action,roleName()==='Admin'||can('customers',action)])),
 lead:Object.fromEntries(['view','create','edit','delete','export'].map(action=>[action,roleName()==='Admin'||can('leads',action)]))
},{userId:user.id,admin:roleName()==='Admin',scope:permissions.find(p=>p.role_id===profile.role_id&&p.module==='leads'&&p.action==='view')?.data_scope||'own'});
 // Draw the CRM immediately. Charts/Excel helpers load without blocking navigation.
 void loadCrmAssets().then(()=>window.GreenRichCRM?.refresh?.()).catch(()=>{});
}
function exportCSV(filename,cols,rows){let csv=[cols,...rows].map(r=>r.map(x=>{let v=String(x??'');if(/^[=+@\-\t\r]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'}).join(',')).join('\r\n');let blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;a.click();URL.revokeObjectURL(a.href)}
async function employeeAction(data){
 const session=(await db.auth.getSession()).data.session;
 if(!session?.access_token)throw Error('Please sign in again');
 const {data:result,error}=await db.functions.invoke('greenrich-admin-users',{body:data,headers:{Authorization:'Bearer '+session.access_token}});
 if(error){
  let details=result?.error||'';
  let status=error.context?.status;
  if(error.context && typeof error.context.clone==='function'){
   try{const payload=await error.context.clone().json();details=payload?.error||payload?.message||details}catch(_){}
  }
  if(!details)details=error.message||'Unknown server error';
  if(/Failed to send a request|Failed to fetch|FunctionsFetchError/i.test(details))details='The employee account service is unreachable. Confirm function deployment and browser network access.';
  if(/non-2xx status code/i.test(details))details='The server rejected this request'+(status?' (HTTP '+status+')':'')+'. Check the employee account service logs.';
  throw Error(details);
 }
 if(result?.error)throw Error(result.error);
 return result;
}
async function users(c){
 if(roleName()!=='Admin')throw Error('Only Admin can manage users');
 const companies=window.GreenRichCompanies.list(),active=companies.filter(c=>c.active!==false);
 const fields=(ids,name)=>'<div class="gr-user-company-field" role="group" aria-label="Employee company access">'+active.map(company=>'<label><input type="checkbox" name="'+esc(name)+'" value="'+esc(company.id)+'" '+(ids.includes(company.id)?'checked':'')+'><span>'+esc(company.name)+'</span></label>').join('')+'</div>';
 c.innerHTML='<div class="panel"><div class="row"><h2>User Management</h2><div class="row"><button class="secondary" type="button" id="openRoleSettings">Manage User Roles</button><button class="blue" type="button" id="newEmployeeButton">+ Create New User</button></div></div>'+
  '<div id="newEmployeePanel" hidden><h3>Create Employee</h3><p>Choose each employee\'s company access separately from their role.</p><form id="employeeForm" class="fields"><label>Username<input name="username" required minlength="3" placeholder="Employee username"></label><label>Email for Login<input name="email" type="email" required></label><label>Password<input name="password" type="password" minlength="10" required></label><label>Assign Role<select name="role">'+roles.map(r=>'<option>'+esc(r.name)+'</option>').join('')+'</select></label><div class="gr-user-company-create"><strong>Company Access (required)</strong>'+fields(active.map(c=>c.id),'companyIds')+'</div><div style="align-self:end"><button class="blue" type="submit">Create Employee</button></div></form></div>'+
  '<p class="notice">Company assignments are set for each employee, independently of their user role. Users assigned to both companies can switch between either company or Both Companies. Customers remain a shared master.</p></div>'+
  '<div class="panel"><div class="row"><h2>Manage Users</h2><span class="pill">'+people.length+' profiles</span></div><div class="tablewrap"><table><thead><tr><th>Name</th><th>Username</th><th>Email</th><th>Role</th><th>Company Access</th><th>Status</th><th>Admin Actions</th></tr></thead><tbody>'+
  people.map(p=>'<tr><td>'+esc(p.full_name)+'</td><td>'+esc(p.username)+'</td><td>'+esc(p.email)+'</td><td>'+esc(roles.find(x=>x.id===p.role_id)?.name)+'</td><td>'+fields(Array.isArray(p.company_ids)?p.company_ids:active.map(c=>c.id),'companyAccess')+
  '<button class="secondary gr-save-companies" type="button" data-emp-companies="'+esc(p.id)+'" '+(p.id===user.id?'disabled title="Your own assignment cannot be changed"':'')+'>Save Access</button></td><td>'+esc(p.active?'Active':'Disabled')+'</td>'+
  '<td class="gr-user-actions"><button class="secondary" data-emp-edit="'+esc(p.id)+'">Edit / Role</button><button class="secondary" data-emp-reset="'+esc(p.id)+'">Set Password</button><button class="secondary" data-emp-toggle="'+esc(p.id)+'" '+(p.id===user.id?'disabled':'')+'>'+(p.active?'Deactivate':'Reactivate')+'</button><button class="gr-delete-user" data-emp-delete="'+esc(p.id)+'" '+(p.id===user.id?'disabled title="You cannot delete your own account"':'')+'>Archive User</button></td></tr>').join('')+
  '</tbody></table></div></div>';
 const roleButton=c.querySelector('#openRoleSettings');if(roleButton)roleButton.onclick=()=>c.closest('#gr-company-admin')?.querySelector('[data-settings-tab="roles"]')?.click();
 const refresh=async()=>{people=await query('gr_profiles');permissions=await query('gr_role_permissions');await users(c)};
 const panel=c.querySelector('#newEmployeePanel');c.querySelector('#newEmployeeButton').onclick=()=>{panel.hidden=!panel.hidden;if(!panel.hidden)panel.querySelector('input').focus()};
 c.querySelector('#employeeForm').onsubmit=async event=>{
  event.preventDefault();const form=event.currentTarget,f=new FormData(form),companyIds=f.getAll('companyIds'),button=form.querySelector('button[type="submit"]');
  if(!companyIds.length)return toast('Select at least one company for the employee');
  button.disabled=true;
  try{const result=await employeeAction({action:'create',password:f.get('password'),name:f.get('username'),username:f.get('username'),email:f.get('email'),role:f.get('role'),companyIds});toast(result.message||'Employee created');await refresh()}
  catch(error){toast(error.message)}finally{button.disabled=false}
 };
 c.querySelectorAll('[data-emp-companies]').forEach(button=>button.onclick=async()=>{
  const p=people.find(x=>x.id===button.dataset.empCompanies);if(!p||p.id===user.id)return;
  const row=button.closest('tr'),companyIds=[...row.querySelectorAll('input[name="companyAccess"]:checked')].map(x=>x.value);
  if(!companyIds.length)return toast('Select at least one company');
  if(!confirm('Update company access for '+p.full_name+'?'))return;
  button.disabled=true;
  try{const out=await employeeAction({action:'edit',userId:p.id,companyIds});toast(out.message||'Company access updated');await refresh()}
  catch(e){toast('Unable to change company access: '+e.message)}finally{button.disabled=false}
 });
 c.querySelectorAll('[data-emp-edit]').forEach(button=>button.onclick=()=>{
  const p=people.find(x=>x.id===button.dataset.empEdit);if(!p)return;
  const overlay=document.createElement('div');
  overlay.className='gr-employee-modal-backdrop';
  overlay.innerHTML='<section class="gr-employee-modal" role="dialog" aria-modal="true" aria-labelledby="grEmployeeModalTitle"><div class="gr-employee-modal-head"><h2 id="grEmployeeModalTitle">Edit Employee</h2><button type="button" class="secondary" data-close aria-label="Close">✕</button></div><p>Update employee information, role and login password. Only Admin can save changes.</p><form class="gr-employee-edit-form"><label>Employee name<input name="name" required minlength="2" value="'+esc(p.full_name||'')+'"></label><label>Username<input name="username" required minlength="3" value="'+esc(p.username||'')+'"></label><label>Login email<input name="email" type="email" required value="'+esc(p.email||'')+'"></label><label>User role<select name="role" required>'+roles.map(role=>'<option value="'+esc(role.name)+'" '+(role.id===p.role_id?'selected':'')+'>'+esc(role.name)+'</option>').join('')+'</select></label><label>New password (optional)<input name="password" type="password" minlength="12" autocomplete="new-password" placeholder="Leave blank to keep current password"></label><label>Confirm new password<input name="confirmPassword" type="password" autocomplete="new-password" placeholder="Repeat new password"></label><div class="gr-employee-modal-actions"><button type="button" class="secondary" data-close>Cancel</button><button type="submit" class="blue">Save Changes</button></div></form></section>';
  document.body.append(overlay);
  const close=()=>overlay.remove();
  overlay.querySelectorAll('[data-close]').forEach(b=>b.onclick=close);
  overlay.addEventListener('click',event=>{if(event.target===overlay)close()});
  overlay.querySelector('form').onsubmit=async event=>{
   event.preventDefault();const form=event.currentTarget,f=new FormData(form),password=String(f.get('password')||''),confirmPassword=String(f.get('confirmPassword')||'');
   if(password!==confirmPassword)return toast('Passwords do not match');
   if(password&&password.length<12)return toast('Password must be at least 12 characters');
   const submit=form.querySelector('[type="submit"]');submit.disabled=true;
   try{const out=await employeeAction({action:'edit',userId:p.id,name:f.get('name'),username:f.get('username'),email:f.get('email'),role:f.get('role'),...(password?{password}:{})});toast(out.message||'Employee updated');close();await refresh()}
   catch(error){toast(error.message)}finally{submit.disabled=false}
  };
  overlay.querySelector('input[name="name"]').focus();
 });
 c.querySelectorAll('[data-emp-reset]').forEach(button=>button.onclick=async()=>{
  const p=people.find(x=>x.id===button.dataset.empReset);if(!p)return;
  const password=prompt('Admin: enter a NEW password (minimum 12 characters) for '+p.username+'. No email will be sent.');
  if(password===null)return;
  if(password.length<12)return toast('Password must contain at least 12 characters');
  const again=prompt('Confirm the new password for '+p.username);
  if(again!==password)return toast('Passwords do not match');
  if(!confirm('Change the login password for '+p.username+' now?'))return;
  button.disabled=true;
  try{const out=await employeeAction({action:'reset',userId:p.id,password});toast(out.message)}catch(e){toast(e.message)}finally{button.disabled=false}
 });
 c.querySelectorAll('[data-emp-toggle]').forEach(button=>button.onclick=async()=>{
  const p=people.find(x=>x.id===button.dataset.empToggle);if(!p||p.id===user.id)return;
  const action=p.active?'disable':'enable';
  if(!confirm((p.active?'Deactivate':'Reactivate')+' '+p.username+'?'))return;
  try{const out=await employeeAction({action,userId:p.id});toast(out.message);await refresh()}catch(e){toast(e.message)}
 });
 c.querySelectorAll('[data-emp-delete]').forEach(button=>button.onclick=()=>{
  const p=people.find(x=>x.id===button.dataset.empDelete);if(!p||p.id===user.id)return;
  const overlay=document.createElement('div');overlay.className='gr-employee-modal-backdrop';
  overlay.innerHTML='<section class="gr-employee-modal" role="dialog" aria-modal="true"><div class="gr-employee-modal-head"><h2>Archive Employee</h2><button class="secondary" type="button" data-close>✕</button></div><p>Disable this employee login and transfer active assignments to your Admin account. Attendance, sales and audit history will remain preserved. This is not permanent deletion.</p><form class="gr-employee-edit-form" style="grid-template-columns:1fr"><label>Type the username to confirm: <strong>'+esc(p.username)+'</strong><input name="confirmation" required autocomplete="off"></label><div class="gr-employee-modal-actions"><button class="secondary" type="button" data-close>Cancel</button><button class="gr-delete-user" type="submit">Archive Employee</button></div></form></section>';
  document.body.append(overlay);const close=()=>overlay.remove();overlay.querySelectorAll('[data-close]').forEach(b=>b.onclick=close);
  overlay.onclick=e=>{if(e.target===overlay)close()};
  overlay.querySelector('form').onsubmit=async e=>{e.preventDefault();if(new FormData(e.currentTarget).get('confirmation')!==p.username)return toast('Username does not match');const submit=e.currentTarget.querySelector('[type="submit"]');submit.disabled=true;try{const out=await employeeAction({action:'delete',userId:p.id});toast(out.message||'Employee archived');close();await refresh()}catch(err){toast(err.message)}finally{submit.disabled=false}};
 });

}
async function permissionPage(c){
 if(roleName()!=='Admin')throw Error('Admin only');
 c.innerHTML='<div class="panel"><div class="row"><h2>Manage User Roles</h2><button class="blue" id="addRole">+ Add New Role</button></div><p>Create custom roles, edit their capabilities, and remove unused custom roles. Built-in roles cannot be deleted.</p><div class="row"><label>Choose role <select id="roleSelect">'+roles.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+'</option>').join('')+'</select></label><button class="secondary" id="deleteRole">Delete Selected Role</button></div><div id="roleFeedback" class="notice" hidden></div></div><div class="panel"><h2>Capabilities & Record Access</h2><p>Each action has its own access scope: Own, Team or All. For Leads & CRM: Own shows assigned leads, Team includes employees reporting to you, and All shows every lead in the assigned company. Give Sales staff View/Create/Edit as needed. Only managers with Team/All Edit access can reassign leads. Every stage movement records a required conversation note. Other unconnected ERP modules may not enforce these scopes yet.</p><div class="tablewrap"><table><thead><tr><th>Module</th>'+act.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody id="permBody"></tbody></table></div></div>';
 const select=$('#roleSelect'),feedback=$('#roleFeedback');
 const note=msg=>{feedback.hidden=false;feedback.textContent=msg;toast(msg)};
 const builtin=new Set(['Admin','Director','Sales','Telecaller','Marketing','Operation','Accounts','Developer']);
 function draw(){
  const selected=select.value,role=roles.find(x=>x.id===selected);$('#deleteRole').disabled=!role||builtin.has(role.name)||people.some(p=>p.role_id===selected);
  $('#permBody').innerHTML=modules.filter(m=>m!=='operations'&&m!=='manufacturing'&&m!=='service').map(m=>'<tr><td>'+esc(labels[m])+'</td>'+act.map(action=>{
   const p=permissions.find(x=>x.role_id===selected&&x.module===m&&x.action===action);
   const locked=role?.name==='Admin';
   return '<td><label style="display:flex;align-items:center;gap:5px"><input type="checkbox" data-module="'+m+'" data-action="'+action+'" '+(p?.allowed?'checked':'')+' '+(locked?'disabled':'')+'> Allow</label><select data-module="'+m+'" data-action="'+action+'" '+(locked?'disabled':'')+'>'+['own','team','all'].map(v=>'<option value="'+v+'" '+((p?.data_scope||'own')===v?'selected':'')+'>'+v+'</option>').join('')+'</select></td>'
  }).join('')+'</tr>').join('');
  $('#permBody').querySelectorAll('input,select').forEach(el=>el.onchange=async()=>{
   const selectedRole=select.value,module=el.dataset.module,action=el.dataset.action;
   const existing=permissions.find(x=>x.role_id===selectedRole&&x.module===module&&x.action===action);
   const values=el.tagName==='SELECT'?{data_scope:el.value}:{allowed:el.checked};
   el.disabled=true;
   const res=await db.from('gr_role_permissions').upsert({role_id:selectedRole,module,action,allowed:existing?.allowed||false,data_scope:existing?.data_scope||'own',...values},{onConflict:'role_id,module,action'}).select().single();
   el.disabled=false;
   if(res.error){note('Could not save: '+res.error.message);draw();return}
   const ix=permissions.findIndex(x=>x.role_id===selectedRole&&x.module===module&&x.action===action);
   if(ix<0)permissions.push(res.data);else permissions[ix]=res.data;
   note('Saved '+labels[module]+' / '+action+': '+(res.data.allowed?'Allowed':'Not allowed')+', '+res.data.data_scope.toUpperCase());
  });
 }
 $('#addRole').onclick=async()=>{
  const raw=prompt('Enter new role name (example: Supervisor)');if(raw===null)return;
  const name=raw.trim();if(name.length<2||name.length>50)return note('Role name must be 2–50 characters');
  if(roles.some(x=>x.name.toLowerCase()===name.toLowerCase()))return note('That role already exists');
  const result=await db.from('gr_roles').insert({name,description:'Custom GreenRich company role'}).select().single();
  if(result.error)return note('Create failed: '+result.error.message);
  roles.push(result.data);select.innerHTML=roles.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+'</option>').join('');select.value=result.data.id;
  note('Role created. All capabilities are disabled until you enable them.');draw();
 };
 $('#deleteRole').onclick=async()=>{
  const r=roles.find(x=>x.id===select.value);if(!r||builtin.has(r.name))return note('Built-in roles cannot be deleted');
  if(people.some(p=>p.role_id===r.id))return note('Move employees to another role before deleting it');
  if(!confirm('Permanently delete custom role '+r.name+' and its permissions?'))return;
  try{const response=await employeeAction({action:'deleteRole',roleId:r.id});roles=roles.filter(x=>x.id!==r.id);permissions=permissions.filter(x=>x.role_id!==r.id);select.innerHTML=roles.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('');note(response.message||'Role deleted');draw()}catch(error){note('Delete failed: '+error.message)}
 };
 select.onchange=draw;draw();
}
async function settings(c){
 if(roleName()!=='Admin')throw Error('Administrator access only');
 if(!window.GreenRichCompanies?.mount)throw Error('Settings module is not loaded. Reload the page.');
 const initialTab=settingsInitialTab;settingsInitialTab='fieldaccess';
 await window.GreenRichCompanies.mount(c,{
  db,user,role:roleName(),notify:toast,initialTab,
  openUsers:host=>users(host),
  openRoles:host=>permissionPage(host),
   openTags:host=>window.GreenRichCustomerTags.mount(host,{db,notify:toast}),
  openFormBuilder:host=>window.GreenRichFormBuilder.mount(host,{client:db,companyIds:window.GreenRichCompanies.allowed(),notify:toast}),
   openFieldAccess:host=>window.GreenRichFieldSettings.mountAccess(host,{db,companies:window.GreenRichCompanies.allowed(),notify:toast}),
   openFieldSettings:host=>window.GreenRichFieldSettings.mountRules(host,{db,companies:window.GreenRichCompanies.allowed(),notify:toast}),
  openInvoiceSettings:host=>window.GreenRichInvoices.settings(host,{db,notify:toast}),
  openDocumentDesigner:host=>window.GreenRichDocuments.settings(host,{db,companies:window.GreenRichCompanies.allowed(),notify:toast}),
  openCRM:(host,view,adminTools)=>crmWorkspace(host,view,adminTools),
   openDashboardAccess:host=>window.GreenRichExecutiveDashboard.preferences(host,{db,people,notify:toast}),
   openBranding:host=>window.GreenRichBranding.mount(host,{client:db,notify:toast}),
   openSources:host=>window.GreenRichSources.mount(host,{db,notify:toast}),
   openSheetIntegrations:host=>window.GreenRichSheetManager.mount(host,{db,companyIds:window.GreenRichCompanies.allowed(),notify:toast}),
    openGmailSettings:host=>window.GreenRichGmailSettings.mount(host,{db,companies:window.GreenRichCompanies.allowed(),companyNames:Object.fromEntries(window.GreenRichCompanies.list().map(c=>[c.id,c.name])),notify:toast}),
   openWhatsAppSettings:host=>window.GreenRichWhatsAppWorkflows.mountSettings(host,{
     db,companies:window.GreenRichCompanies.allowed(),selectedCompany:window.GreenRichCompanies.selected(user.id),
     userId:user.id,admin:true,permission:action=>can('marketing',action),
     canLeads:can('leads','view'),canCustomers:can('customers','view'),notify:toast
    }),
  onCompanyChange:(id,name)=>{
   document.title='GreenRich ONE · '+name;
   configureCompanySelector();
  }
 });
}
function serviceInstallation(c){
 const gpsView=location.hash==='#live-staff-gps';
 c.innerHTML='<iframe id="grFieldTracker" title="Service & Installation Visits" src="./field-tracker.html?embedded=1&build=20261118-customer-visit-map-v1'+(gpsView?'&view=monitor':'')+'" allow="geolocation; camera" style="display:block;width:100%;height:calc(100dvh - 140px);min-height:620px;border:0;border-radius:12px;margin:0"></iframe>';
}

async function manufacturing(c){
 if(!window.GreenRichManufacturing)throw Error('Manufacturing module not loaded. Refresh Greenrich ONE.');
 const manager=window.GreenRichCompanies;
 let purchaseTarget=null,inventoryAction=null;
 if(page==='purchase'){
  try{purchaseTarget=JSON.parse(sessionStorage.getItem('gr-one-manufacturing-purchase-target')||'null');
   sessionStorage.removeItem('gr-one-manufacturing-purchase-target');}catch{}
 }else{
  try{inventoryAction=JSON.parse(sessionStorage.getItem('gr-one-inventory-mfg-target')||'null');
   sessionStorage.removeItem('gr-one-inventory-mfg-target');}catch{}
 }
 await window.GreenRichManufacturing.mount(c,{
  workspace:page==='purchase'?'purchase':'manufacturing',
  initialProductAction:inventoryAction,
  initialPurchaseTab:purchaseTarget?.sub,
  initialPurchaseProduct:purchaseTarget?.product,
  startNewPurchaseOrder:purchaseTarget?.create===true,
  openPurchase:(sub='po',create=false)=>{
   if(page!=='manufacturing'||!c.isConnected||!canOpenPage('purchase'))return;
   try{sessionStorage.setItem('gr-one-manufacturing-purchase-target',JSON.stringify({sub:create?'po':sub,create:!!create}));}catch{}
   page='purchase';history.replaceState(null,'','#purchase');navigation();void render();
  },
  openInventory:()=>{
   if(page!=='manufacturing'||!c.isConnected||!canOpenPage('inventory'))return;
   page='inventory';history.replaceState(null,'','#inventory');navigation();void render();
  },
  openDispatch:()=>{
   if(page!=='manufacturing'||!c.isConnected||!canOpenPage('dispatch'))return;
   page='dispatch';history.replaceState(null,'','#dispatch');navigation();void render(true);
  },
  db,userId:user.id,companies:manager.allowed(),scope:manager.selected(user.id),
  companyName:id=>manager.list().find(x=>x.id===id)?.name||id,
  userName:profile?.full_name||profile?.username||'Employee',
  userId:user.id,role:roleName(),
  users:people.map(p=>({id:p.id,full_name:p.full_name,username:p.username,active:p.active,company_ids:p.company_ids})),
  can:(module,action='view')=>roleName()==='Admin'||can(module,action),
  openSalesOrders:()=>{if(!c.isConnected)return;page='orders';history.replaceState(null,'','#orders');navigation();void render(true)}
 });
}
async function placeholder(c){c.innerHTML='<div class="panel"><h2>'+labels[page]+'</h2><div class="notice">This ERP module is not yet connected to a secured server-side database. Sales & CRM features are available in this same workspace. Connected CRM records are shared across authorized browsers and devices.</div><p>Other connected CRM features are available from the GreenRich ONE sidebar.</p></div>'}
$('#setupForm').onsubmit=e=>{e.preventDefault();localStorage.setItem('gr-supabase-url',$('#url').value.trim());localStorage.setItem('gr-supabase-key',$('#key').value.trim());start()};$('#loginForm').onsubmit=async e=>{e.preventDefault();let r=await db.auth.signInWithPassword({email:$('#email').value,password:$('#password').value});if(r.error)toast(r.error.message);else await enter()};$('#reconnect').onclick=()=>{window.GreenRichDashboardV2?.stop?.();localStorage.removeItem('gr-supabase-url');localStorage.removeItem('gr-supabase-key');show('setup')};$('#logout').onclick=async()=>{window.GreenRichFieldGPS?.stop();window.GreenRichDashboardV2?.stop?.();window.GreenRichFollowupAlarm?.stop();document.querySelector('#grFieldTracker')?.remove();await db.auth.signOut();show('login')};document.addEventListener('click',e=>{const link=e.target.closest('a[href="roles.html"]');if(link){e.preventDefault();page='settings';history.replaceState(null,'','#settings-roles');settingsInitialTab='roles';navigation();void render()}});
// Background tasks must never move the user to another module. Browser navigation
// and direct sidebar clicks remain available independently of this module API.
const isUserNavigation=()=>typeof navigator==='undefined'||!navigator.userActivation||navigator.userActivation.isActive;
window.GreenRichShell={
 openPage:target=>{if(!isUserNavigation()||!canOpenPage(target)||page===target)return;page=target;history.replaceState(null,'','#'+target);navigation();void render()},
 setPageWithoutRemount:target=>{
  // Ignore delayed CRM callbacks and any non-interactive page-switch attempt.
  if(!isUserNavigation()||!crmMap[page]||!crmCache?.host?.isConnected||!crmMap[target]||!canOpenPage(target))return;
  page=target;history.replaceState(null,'','#'+target);navigation();$('#title').textContent=labels[target];
 }
};
$('#hamburger').onclick=()=>window.GreenRichSidebar?.toggle();start().catch(e=>{show('setup');toast(e.message)});
})();