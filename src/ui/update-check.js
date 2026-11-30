import {runWhenIdle} from '../data/idle.js';

const UPDATE_MESSAGE='Đã có phiên bản GymBro mới';

export function watchForUpdates({interval=5*60*1000}={}){
  if(typeof document==='undefined'||location.protocol==='file'||!navigator.serviceWorker)return;
  const serviceWorker=navigator.serviceWorker;
  let registration,installing,banner,reloadTimer;
  let controller=serviceWorker.controller,checking=false,updated=false,reloaded=false;
  let last=-Infinity,dismissedAt=-Infinity;

  const status=document.createElement('div');
  status.className='sr-only';
  status.setAttribute('role','status');
  document.body.append(status);

  const reload=()=>{
    if(reloaded)return;
    reloaded=true;
    clearTimeout(reloadTimer);
    location.reload();
  };
  const requestReload=()=>{
    if(reloaded||reloadTimer!==undefined)return;
    const waiting=registration?.waiting;
    if(!waiting){
      reload();
      return;
    }
    reloadTimer=setTimeout(reload,3000);
    try{
      waiting.postMessage({type:'SKIP_WAITING'});
    }catch{
      // The worker may have changed state. Keep the reload fallback armed.
    }
  };
  const notify=()=>{
    if(banner||reloaded||Date.now()-dismissedAt<interval)return;
    banner=show(requestReload,()=>{
      if(reloadTimer!==undefined)return;
      banner.remove();
      banner=undefined;
      status.textContent='';
      dismissedAt=Date.now();
    });
    status.textContent=UPDATE_MESSAGE;
  };
  const notifyIfReady=()=>{
    if(updated||(registration?.active&&registration.waiting))notify();
  };
  const watchInstalling=()=>{
    const worker=registration.installing;
    if(!worker||worker===installing)return;
    installing=worker;
    const replacing=Boolean(registration.active);
    worker.addEventListener('statechange',()=>{
      if(worker.state==='installed'&&serviceWorker.controller)notify();
      if(worker.state==='activated'&&replacing&&!serviceWorker.controller){
        updated=true;
        notify();
      }
    });
  };

  serviceWorker.addEventListener('controllerchange',()=>{
    const previous=controller;
    controller=serviceWorker.controller;
    if(!previous||!controller||previous===controller)return;
    if(reloadTimer!==undefined){
      reload();
    }else{
      updated=true;
      dismissedAt=-Infinity;
      notify();
    }
  });

  const check=async(force=false)=>{
    if(banner||checking||reloaded||document.visibilityState!=='visible')return;
    notifyIfReady();
    if(banner||(!force&&Date.now()-last<interval))return;
    checking=true;
    try{
      if(!registration){
        registration=await serviceWorker.getRegistration();
        registration?.addEventListener('updatefound',watchInstalling);
        if(registration)watchInstalling();
      }
      notifyIfReady();
      if(!banner&&registration){
        last=Date.now();
        await registration.update();
        notifyIfReady();
      }
    }catch{}finally{checking=false;}
  };
  const probe=()=>void check();
  document.addEventListener('visibilitychange',probe);
  window.addEventListener('focus',()=>void check(true));
  window.addEventListener('online',()=>void check(true));
  setInterval(probe,interval);
  runWhenIdle(probe,{timeout:2000,fallbackDelay:1000});
}

function show(onReload,onDismiss){
  const bar=document.createElement('div');
  bar.className='update-banner';

  const label=document.createElement('span');
  label.textContent=UPDATE_MESSAGE;
  label.setAttribute('aria-hidden','true');

  const reload=document.createElement('button');
  reload.type='button';
  reload.className='button primary small';
  reload.textContent='Tải lại';
  reload.onclick=()=>{
    reload.disabled=true;
    later.disabled=true;
    onReload();
  };

  const later=document.createElement('button');
  later.type='button';
  later.className='button small';
  later.textContent='Để sau';
  later.onclick=onDismiss;

  bar.append(label,reload,later);
  document.body.append(bar);
  return bar;
}
