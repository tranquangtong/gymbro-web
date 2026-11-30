import test from 'node:test';
import assert from 'node:assert/strict';
import {watchForUpdates} from '../src/ui/update-check.js';

const flush=()=>new Promise(resolve=>setImmediate(resolve));

function simulatePage(t,{active={},controller=active,waiting=false}={}){
  const elements=[],messages=[],timers=new Map();
  const worker=new EventTarget(),registration=new EventTarget(),serviceWorker=new EventTarget();
  const document=new EventTarget(),window=new EventTarget();
  let idle,poll,now=0,checks=0,navigations=0;
  worker.postMessage=message=>messages.push(message);
  Object.assign(registration,{
    active,installing:waiting?null:worker,waiting:waiting?worker:null,
    update:async()=>{checks++;},
  });
  Object.assign(serviceWorker,{controller,getRegistration:async()=>registration});
  const define=(key,value)=>{
    const original=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key];});
  };
  const element=()=>({
    children:[],attributes:{},
    setAttribute(key,value){this.attributes[key]=value;},
    append(...children){this.children.push(...children);},
    remove(){elements.splice(elements.indexOf(this),1);},
  });
  Object.assign(document,{
    visibilityState:'visible',createElement:element,
    body:{append:node=>elements.push(node)},
  });
  define('navigator',{serviceWorker});
  define('location',{protocol:'https:',reload:()=>{navigations++;}});
  define('document',document);
  define('window',window);
  define('requestIdleCallback',callback=>{idle=callback;});
  t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'setInterval',callback=>{poll=callback;});
  t.mock.method(globalThis,'setTimeout',(callback,delay)=>{
    const id=Symbol();
    timers.set(id,{callback,delay});
    return id;
  });
  t.mock.method(globalThis,'clearTimeout',id=>timers.delete(id));
  return {
    worker,registration,document,window,messages,timers,
    banner:()=>elements.find(el=>el.className==='update-banner'),
    status:()=>elements.find(el=>el.attributes.role==='status'),
    checks:()=>checks,navigations:()=>navigations,
    control(next=worker){
      serviceWorker.controller=next;
      serviceWorker.dispatchEvent(new Event('controllerchange'));
    },
    runIdle:async()=>{idle();await flush();},
    runPoll:async time=>{now=time;poll();await flush();},
  };
}

test('a waiting worker at startup shows an announced banner with both actions',async t=>{
  const page=simulatePage(t,{waiting:true});
  watchForUpdates();
  assert.equal(page.status().textContent,undefined);
  await page.runIdle();
  const [label,reload,later]=page.banner().children;
  assert.equal(label.textContent,'Đã có phiên bản GymBro mới');
  assert.equal(page.status().textContent,label.textContent);
  assert.deepEqual([reload.textContent,later.textContent],['Tải lại','Để sau']);
  assert.deepEqual([reload.type,later.type],['button','button']);
  assert.equal(page.checks(),0);
});

test('a worker finishing after the startup check shows the banner immediately',async t=>{
  const page=simulatePage(t);
  page.registration.installing=null;
  watchForUpdates();
  await page.runIdle();
  assert.equal(page.checks(),1);
  page.registration.installing=page.worker;
  page.registration.dispatchEvent(new Event('updatefound'));
  assert.equal(page.banner(),undefined);
  page.worker.state='installed';
  page.worker.dispatchEvent(new Event('statechange'));
  assert.ok(page.banner());
  assert.equal(page.checks(),1);
  assert.equal(page.navigations(),0);
});

test('Tải lại posts SKIP_WAITING and reloads once on controllerchange',async t=>{
  const page=simulatePage(t,{waiting:true});
  watchForUpdates();
  await page.runIdle();
  const reload=page.banner().children[1];
  reload.onclick();
  reload.onclick();
  assert.deepEqual(page.messages,[{type:'SKIP_WAITING'}]);
  assert.equal(page.navigations(),0);
  const [{callback,delay}]=page.timers.values();
  assert.equal(delay,3000);
  page.control();
  page.control({});
  callback();
  assert.equal(page.navigations(),1);
  assert.equal(page.timers.size,0);
});

test('Tải lại falls back after three seconds if controllerchange is missing',async t=>{
  const page=simulatePage(t,{waiting:true});
  watchForUpdates();
  await page.runIdle();
  page.banner().children[1].onclick();
  const [{callback,delay}]=page.timers.values();
  assert.equal(delay,3000);
  callback();
  page.control();
  assert.equal(page.navigations(),1);
});

test('Để sau dismisses the banner until the next interval',async t=>{
  const page=simulatePage(t,{waiting:true});
  watchForUpdates({interval:5000});
  await page.runIdle();
  page.banner().children[2].onclick();
  assert.equal(page.banner(),undefined);
  assert.equal(page.status().textContent,'');
  await page.runPoll(4999);
  assert.equal(page.banner(),undefined);
  await page.runPoll(5000);
  assert.ok(page.banner());
});

test('a controller change initiated by another tab offers a manual reload',async t=>{
  const page=simulatePage(t);
  watchForUpdates();
  await page.runIdle();
  page.control();
  assert.equal(page.navigations(),0);
  page.banner().children[1].onclick();
  assert.equal(page.navigations(),1);
  assert.deepEqual(page.messages,[]);
});

test('first installation and first controller stay silent',async t=>{
  const page=simulatePage(t,{active:null});
  watchForUpdates();
  await page.runIdle();
  page.registration.waiting=page.worker;
  page.worker.state='installed';
  page.worker.dispatchEvent(new Event('statechange'));
  assert.equal(page.banner(),undefined);
  page.registration.waiting=null;
  page.registration.active=page.worker;
  page.worker.state='activated';
  page.worker.dispatchEvent(new Event('statechange'));
  page.control();
  assert.equal(page.banner(),undefined);
});

test('an uncontrolled page can offer a reload once a replacement is active',async t=>{
  const page=simulatePage(t,{controller:null});
  watchForUpdates();
  await page.runIdle();
  page.registration.active=page.worker;
  page.worker.state='activated';
  page.worker.dispatchEvent(new Event('statechange'));
  page.banner().children[1].onclick();
  assert.equal(page.navigations(),1);
});

test('focus and going online trigger visible probes between interval checks',async t=>{
  const page=simulatePage(t);
  watchForUpdates();
  await page.runIdle();
  page.window.dispatchEvent(new Event('focus'));
  await flush();
  page.window.dispatchEvent(new Event('online'));
  await flush();
  assert.equal(page.checks(),3);
  page.document.visibilityState='hidden';
  page.window.dispatchEvent(new Event('online'));
  await flush();
  assert.equal(page.checks(),3);
});
