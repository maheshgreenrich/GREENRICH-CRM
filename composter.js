/* Keep the supplied application in its own document, without CRM session access. */
(() => {
  const table = 'gr_composter_workspace';
  const key = 'merp4';
  const routes=['stock','manufacturing','orders','purchase','dispatch'];
  let lastCompany;
  function bootstrap() {
    const store = Object.create(null);
    let queued = false, reset = false;
    function sync() {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        parent.postMessage({type:'production-save', store, reset}, '*');
      });
    }
    window.productionStore = {
      getItem: k => store[k] ?? null,
      setItem(k,v) {
        if (store[k] === v) return;
        store[k] = v;
        sync();
      },
      removeItem(k) { delete store[k]; sync(); },
      restart() { reset = true; sync(); }
    };
    window.addEventListener('message', function start(e) {
      if (e.source !== parent || e.data?.type !== 'production-load') return;
      window.removeEventListener('message', start);
      Object.assign(store,e.data.store);
      window.productionContext=e.data.context;
      const script = document.createElement('script');
      script.textContent = document.querySelector('#production-source').textContent;
      document.body.append(script);
    });
  }
  window.mountComposter = async function(host,ctx,legacy) {
    let current=routes.includes(ctx.entry)?ctx.entry:'manufacturing';
    const bar = document.createElement('div'), status = document.createElement('span');
    bar.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:6px 0;font-size:13px';
    const button = (label,fn) => {
      const b = document.createElement('button');
      b.style.cssText='border:1px solid #214edc;color:#214edc;background:white;padding:7px 12px;border-radius:7px;font-weight:600;cursor:pointer';
      b.type='button'; b.textContent=label; b.onclick=fn; bar.append(b);
      return b;
    };
    const companies=ctx.companies.map(id=>({id,name:ctx.companyName(id)}));
    const id=ctx.scope==='all'?(ctx.companies.includes(lastCompany)?lastCompany:ctx.companies[0]):ctx.scope;
    if(!ctx.companies.includes(id)){host.textContent='No active company available';return}
    lastCompany=id;
    const context={companies,workspace:id,name:ctx.name||'',role:ctx.role||''};
    const frame=document.createElement('iframe');
    frame.title='Greenrich ONE';
    frame.sandbox='allow-scripts allow-modals allow-downloads';
    frame.style.cssText='width:100%;height:calc(100dvh - 115px);min-height:540px;border:0;display:block;background:white';
    bar.style.display='none';
    bar.setAttribute('role','alert');
    status.style.cssText='color:black;margin-left:auto';bar.append(status);
    host.replaceChildren(bar,frame);
    let pending=false, failed=false;
    function unloading(e){if(pending||failed){e.preventDefault();e.returnValue=''}}
    function dispose(){
      observer.disconnect();
      window.removeEventListener('message', receive);
      window.removeEventListener('beforeunload', unloading);
    }
    const observer=new MutationObserver(()=>{if(!frame.isConnected)dispose()});
    observer.observe(document.body,{childList:true,subtree:true});
    window.addEventListener('beforeunload',unloading);
    let revision=0, next=null, previous='', restart=false;
    function fail(error){
      failed=true;
      bar.style.display='flex';
      frame.inert=true;
      status.textContent='Not saved · '+error.message;
      status.style.color='#000';
      button('Download recovery copy',()=>{
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([previous],{type:'application/json'}));
        a.download='composter-recovery.json';a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      });
    }
    async function flush(){
      if(pending||failed)return;
      pending=true;
      bar.style.display='flex';status.textContent='Saving…';
      try{
        while(next){
          const snapshot=next; next=null;
          const q=ctx.db.from(table);
          const write=revision?q.update({snapshot}).eq('company_id',id).eq('revision',revision)
            :q.insert({company_id:id,snapshot});
          const {data,error}=await write.select('revision').maybeSingle();
          if(error||!data)throw new Error(error?.message||'Another user saved first. Download your copy and reopen.');
          revision=data.revision;
        }
        status.textContent='Saved';
        const savedRevision=revision;
        setTimeout(()=>{if(!failed&&!pending&&revision===savedRevision)bar.style.display='none'},2500);
        if(restart&&frame.isConnected){dispose();window.mountComposter(host,{...ctx,entry:current},legacy)}
      }catch(error){fail(error)}
      finally{pending=false}
    }
    let request=0;
    async function demand(){
      const version=++request;
      try{
        const groups=await Promise.all(companies.map(async co=>{
          const {data,error}=await ctx.db.rpc('gr_inventory_demand',{p_company:co.id});
          if(error||!Array.isArray(data))throw Error('Sales orders unavailable');
          return data;
        }));
        if(request!==version)return;
        context.demand=groups.flat();context.demandError=false;
      }catch{if(request===version)context.demandError=true}
    }
    function receive(e){
      if(!frame.isConnected||e.source!==frame.contentWindow||failed)return;
      if(e.data?.type==='refresh-demand'){
        void demand().then(()=>{
          if(frame.isConnected)frame.contentWindow.postMessage({type:'inventory-demand',rows:context.demand,error:context.demandError},'*');
        });
        return;
      }
      if(e.data?.type==='production-orders'&&current==='orders'){
        if(!pending){dispose();legacy()}
        return;
      }
      if(e.data?.type==='production-route'){
        const target=e.data.route;
        if(routes.includes(target)&&target!==current&&ctx.navigate?.(target))current=target;
        return;
      }
      if(e.data?.type!=='production-save')return;
      const value=e.data.store;
      if(!value||typeof value!=='object')return;
      const json=JSON.stringify(value,Object.keys(value).sort());
      if(json===previous&&!e.data.reset)return;
      previous=json;next=value;restart ||= e.data.reset;void flush();
    }
    try{
      status.textContent='Loading Composter Production…';
      const [response,{data,error}]=await Promise.all([
        fetch('./composter-production.txt?v=20261215-material-code-v1&overview=20261216-archive4'),
        ctx.db.from(table).select('revision,snapshot').eq('company_id',id).maybeSingle()
      ]);
      if(error)throw error;
      await demand();
      if(current==='orders'){
        context.orders=[];
        try{
          for(let offset=0;;offset+=500){
            const rows=await ctx.db.from('gr_crm_records').select('record_id,payload').eq('company_id',id)
              .eq('kind','sales').order('record_id').range(offset,offset+499);
            if(rows.error)throw rows.error;
            for(const {record_id,payload:s} of rows.data||[]){
              if(!s||s.status!=='Pending'||!s.internal_order_id||!(Number(s.qty)>0))continue;
              context.orders.push({id:record_id,number:s.internal_order_id,cu:s.customer_name||'',
                sku:s.sku||'',product:s.product_name||'',d:s.date,q:Number(s.qty)});
            }
            if((rows.data||[]).length<500)break;
          }
        }catch{context.orders=[];context.ordersUnavailable=true}
      }
      let source=await response.text();
      // Keep sandbox isolation. Share only the static stylesheet and rendering function.
      if(window.OneDesk){
        const sheet=document.getElementById('one-design')?.sheet;
        const css=Array.from(sheet?.cssRules||[],rule=>rule.cssText).join('\n');
        source=source.replace('</style>',()=>'</style><style>'+css+'</style>')
          .replace('<script>',()=>'<script>window.renderDesk=('+window.OneDesk.toString()+')(true);\n');
      }
      if(!response.ok||!source.includes('const APPS='))throw Error('Production file unavailable');
      if(!frame.isConnected)return;
      revision=data?.revision||0;
      const store=data?.snapshot||{};
      if(store[key])JSON.parse(store[key]);
      previous=JSON.stringify(store,Object.keys(store).sort());
      window.addEventListener('message',receive);
      frame.onload=()=>{
        frame.onload=null;
        status.textContent='';
        frame.contentWindow.postMessage({type:'production-load',store,context},'*');
      };
      frame.srcdoc=source.replace('enterModule("manufacturing");','enterModule("'+current+'");').replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; form-action 'none'; base-uri 'none'">`)
        .replaceAll('localStorage','productionStore').replaceAll('location.reload()','productionStore.restart()')
        .replace('<script>',()=>`<script>(${bootstrap})()<\/script><script type="text/plain" id="production-source">`);
    }catch(error){bar.style.display='flex';status.textContent='Cannot load production · '+error.message}
  };
})();
