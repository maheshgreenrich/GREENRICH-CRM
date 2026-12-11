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
    const pick = document.createElement('select');
    pick.setAttribute('aria-label','Production company');
    const ids = ctx.scope==='all' ? ctx.companies : ctx.companies.filter(id=>id===ctx.scope);
    if(ids.length!==1) pick.add(new Option('Select company',''));
    ids.forEach(id=>pick.add(new Option(ctx.companyName(id),id))); if(ctx.chosen || ids.includes(lastCompany))pick.value=ctx.chosen||lastCompany;
    pick.style.cssText='color:black;background:white;border:1px solid #cfdbfa;border-radius:7px;padding:7px';
    bar.append(pick);
    const classic=button('CRM records',()=>{dispose(); legacy()});
    const frame=document.createElement('iframe');
    frame.title='Greenrich ONE';
    frame.sandbox='allow-scripts allow-modals allow-downloads';
    frame.style.cssText='width:100%;height:calc(100dvh - 155px);min-height:540px;border:0;display:block;background:white';
    button('Full screen',()=>frame.requestFullscreen?.());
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
    pick.onchange=()=>{dispose(); window.mountComposter(host,{...ctx,entry:current,chosen:pick.value},legacy)};
    const id=pick.value;
    lastCompany=id;
    if(!id){status.textContent='Choose a company for Composter Production';return}
    let revision=0, next=null, previous='', restart=false;
    function fail(error){
      failed=true;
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
      pending=pick.disabled=classic.disabled=true;
      status.textContent='Saving…';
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
        if(restart&&frame.isConnected){dispose();window.mountComposter(host,{...ctx,entry:current},legacy)}
      }catch(error){fail(error)}
      finally{pending=pick.disabled=classic.disabled=false}
    }
    function receive(e){
      if(!frame.isConnected||e.source!==frame.contentWindow||failed)return;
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
        fetch('./composter-production.txt?v=20261211-blue-1'),
        ctx.db.from(table).select('revision,snapshot').eq('company_id',id).maybeSingle()
      ]);
      if(error)throw error;
      const source=await response.text();
      if(!response.ok||!source.includes('const APPS='))throw Error('Production file unavailable');
      if(!frame.isConnected)return;
      revision=data?.revision||0;
      const store=data?.snapshot||{};
      if(store[key])JSON.parse(store[key]);
      previous=JSON.stringify(store,Object.keys(store).sort());
      window.addEventListener('message',receive);
      frame.onload=()=>{
        frame.onload=null;
        status.textContent='Shared company records';
        frame.contentWindow.postMessage({type:'production-load',store},'*');
      };
      frame.srcdoc=source.replace('enterModule("manufacturing");','enterModule("'+current+'");').replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; form-action 'none'; base-uri 'none'">`)
        .replaceAll('localStorage','productionStore').replaceAll('location.reload()','productionStore.restart()')
        .replace('<script>',()=>`<script>(${bootstrap})()<\/script><script type="text/plain" id="production-source">`);
    }catch(error){status.textContent='Cannot load production · '+error.message}
  };
})();
