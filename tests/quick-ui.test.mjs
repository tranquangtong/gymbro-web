import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createQuickUI,NAME_SETTLE_MS,ESTIMATE_HELP_KEY,shouldAutoShowHelp,createDemoPlayer} from '../src/ui/quick-ui.js';
import {ADMIN_EMAIL} from '../src/data/firebase.js';

const settle=()=>new Promise(r=>setTimeout(r,NAME_SETTLE_MS+20));
// Exercise the real composer without a browser or a live database.
function composer(t,saved={}){
 const events={},dialogEvents={},values=new Map(),storage=new Map(Object.entries(saved)),toasts=[];
 const dialog={innerHTML:'',open:false,classList:{toggle(){}},setAttribute(){},addEventListener:(name,fn)=>dialogEvents[name]=fn,showModal(){this.open=true;},close(){this.open=false;},querySelector(){return null;},querySelectorAll(){return [];}};
 t.mock.method(globalThis,'setInterval',()=>0);
 const setGlobal=(key,value)=>{const old=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key]);};
 setGlobal('document',{createElement:tag=>tag==='canvas'?{getContext:()=>({fillRect(){},drawImage(){},measureText:()=>({width:10}),fillText(){}}),toDataURL:()=> 'data:image/jpeg;base64,AAAA',toBlob:(cb,type)=>cb(new Blob([new Uint8Array([1,2,3])],{type:type||'image/jpeg'}))}:dialog,body:{append(){}},querySelector:s=>values.get(s)||null,addEventListener:(name,fn)=>events[name]=fn});
 setGlobal('sessionStorage',{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)});
 const state={mode:'firebase',date:'2026-11-01',data:{WebProfile:[]},repo:{ownerUid:'test',uid:'test',loadFoods:async()=>[{id:'banana',name:'Chuối'}]}};
 const ui=createQuickUI({getState:()=>state,writable:()=>true,esc:v=>String(v??''),fmt:v=>String(v??''),icon:()=>'',toast:(message,error=false)=>toasts.push({message,error}),reload:async()=>{},render(){},saveMessage:()=>''});
 return {ui,dialog,values,state,storage,toasts,events,dialogEvents,click:(action,extra={})=>events.click({target:{closest:()=>({dataset:{quick:action,...extra}})},preventDefault(){}})};
}

test('New meal and workout composers default to compact entry, retaining selected date and draft values',async t=>{
 for(const type of ['meals','workouts'])await t.test(type,async t=>{
  const c=composer(t,{['gymbro.quick.firebase:test.'+type]:JSON.stringify({method:'text',text:'',food:'Chuối',amount:2,exercise:'Lat pulldown',kg:40})});
  await c.ui.open(type);
  assert.doesNotMatch(c.dialog.innerHTML,/method-form|method-text|input-tabs/);
  assert.match(c.dialog.innerHTML,/id="quick-date" type="date" value="2026-11-01"/);
  assert.doesNotMatch(c.dialog.innerHTML,/id="quick-text"/);
  assert.match(c.dialog.innerHTML,type==='meals'?/id="compact-food"[^>]*value="Chuối"/:/id="compact-exercise"[^>]*value="Lat pulldown"/);
 });
});

test('Quick compose flushes the latest input and selected unit on close and when backgrounded',async t=>{
 const c=composer(t);
 await c.ui.open('meals');
 const key='gymbro.quick.firebase:test.meals',initialDraft=c.storage.get(key);
 c.values.set('#compact-food',{value:'Món tự nhập'});
 c.values.set('#compact-unit',{value:'tô',dataset:{}});
 c.dialogEvents.input({target:{id:'compact-unit'}});
 assert.equal(c.storage.get(key),initialDraft);
 c.click('close');
 assert.equal(c.dialog.open,false);
 assert.equal(JSON.parse(c.storage.get(key)).unit,'tô');
 await c.ui.open('meals');
 c.values.set('#compact-food',{value:'Món vừa sửa'});
 c.dialogEvents.input({target:{id:'compact-food'}});
 document.hidden=true;
 c.events.visibilitychange();
 assert.equal(JSON.parse(c.storage.get(key)).food,'Món vừa sửa');
});

test('Switching to a read-only account blocks quick actions, late dialogs and draft writes',async t=>{
 const c=composer(t);
 let resolveFoods;
 c.state.repo.loadFoods=()=>new Promise(resolve=>{resolveFoods=resolve;});
 const pending=c.ui.showLibrary();
 c.state.repo={ownerUid:'client',uid:'test',readOnly:true};
 c.ui.reset();
 resolveFoods([{id:'banana',name:'Chuối'}]);
 await pending;
 await c.ui.open('meals');
 await c.ui.showPhotos('meal');
 c.click('estimate-help');
 c.click('new-food');
 c.dialogEvents.change({target:{id:'existing-photo',files:[{}]}});
 assert.equal(c.dialog.open,false);
 assert.equal(c.storage.size,0);
});

test('Quick exercise suggestions resolve spelling variants to one choice with the latest kind',async t=>{
 const c=composer(t);
 c.state.data.WebWorkouts=[
  {exercise:'reverse grip lat pull down',kind:'strength',date:'2026-10-30'},
  {exercise:'Reverse grip lat pulldown',kind:'assisted',date:'2026-10-31'}
 ];
 await c.ui.open('workouts');
 const input={id:'compact-exercise',value:'reverse grip lat pull-down'},suggestions={hidden:true,innerHTML:''};
 c.values.set('#compact-exercise',input);
 c.values.set('#exercise-suggestions',suggestions);
 c.dialogEvents.input({target:input});
 await settle();
 assert.equal(suggestions.hidden,false);
 assert.equal(suggestions.innerHTML.match(/data-exercise=/g)?.length,1);
 assert.match(suggestions.innerHTML,/Reverse grip lat pulldown.*Có trợ lực/);
 c.dialogEvents.change({target:input});
 assert.match(c.dialog.innerHTML,/id="compact-exercise"[^>]*value="Reverse grip lat pulldown"/);
 assert.match(c.dialog.innerHTML,/value="assisted" selected/);
});

test('Unfinished text and explicit text shortcuts remain usable after changing the default',async t=>{
 const c=composer(t,{'gymbro.quick.firebase:test.workouts':JSON.stringify({method:'text',text:'Lat pulldown 40kg 3x12'})});
 await c.ui.open('workouts');
 assert.match(c.dialog.innerHTML,/id="compact-exercise"[^>]*value="Lat pulldown"/);assert.match(c.dialog.innerHTML,/id="compact-kg"[^>]*value="40"/);
 await c.ui.open('meals',{text:'Chuối'});
 assert.match(c.dialog.innerHTML,/id="compact-food"[^>]*value="Chuối"/);assert.doesNotMatch(c.dialog.innerHTML,/id="quick-text"/);
});

test('Compact workout kind controls preserve cardio, bodyweight and assistance entry',async t=>{
 const c=composer(t);
 for(const kind of ['cardio','bodyweight','assisted']){
  await c.ui.open('workouts',{method:'form',kind});
  assert.match(c.dialog.innerHTML,new RegExp('value="'+kind+'" selected'));
  if(kind==='cardio'){
   assert.match(c.dialog.innerHTML,/id="compact-duration"/);
   assert.doesNotMatch(c.dialog.innerHTML,/id="compact-(count|reps|kg)"/);
  }else{
   assert.match(c.dialog.innerHTML,/id="compact-count"/);
   assert.match(c.dialog.innerHTML,/id="compact-reps"/);
   if(kind==='bodyweight')assert.match(c.dialog.innerHTML,/Kg tạ thêm<input id="compact-kg"[^>]*placeholder="Không có"/);
   else assert.match(c.dialog.innerHTML,/Kg trợ lực<input id="compact-kg"/);
  }
 }
});


test('Exercise chip fills the compact form with the correct kind and date without saving a log',async t=>{
 const c=composer(t);
 c.state.data.WebWorkouts=[{exercise:'Assisted chin up',kind:'assisted',date:'2026-10-31'}];
 await c.ui.open('workouts');
 assert.match(c.dialog.innerHTML,/Bài tập quen/);
 c.values.set('#compact-kg',{value:'80'});
 const [,key]=c.dialog.innerHTML.match(/data-exercise="([^"]+)" title="Assisted chin up ·/);
 c.click('insert-exercise',{exercise:key});
 assert.match(c.dialog.innerHTML,/id="compact-exercise"[^>]*value="Assisted chin up"/);
 assert.match(c.dialog.innerHTML,/value="assisted" selected/);
 assert.match(c.dialog.innerHTML,/id="compact-kg"[^>]*value=""/);
 assert.match(c.dialog.innerHTML,/id="quick-date"[^>]*value="2026-11-01"/);
 assert.equal(c.state.data.WebWorkouts.length,1);
});


test('An existing meal retains a failed camera upload and can retry without taking the photo again',async t=>{
 const c=composer(t),row={id:'m1',food:'Soda chanh',date:'2026-11-01',photo_ids:[],updated_at:'original'};
 c.state.data.WebMeals=[row];let fail=true,uploads=[],saved=[];
 const oldImage=Object.getOwnPropertyDescriptor(globalThis,'Image');
 Object.defineProperty(globalThis,'Image',{configurable:true,writable:true,value:class{naturalWidth=100;naturalHeight=100;async decode(){}}});
 t.after(()=>oldImage?Object.defineProperty(globalThis,'Image',oldImage):delete globalThis.Image);
 c.state.repo.savePhoto=async p=>{uploads.push(p);if(fail)throw Object.assign(Error('Offline'),{code:'unavailable'});};
 c.state.repo.saveMany=async(table,rows)=>{saved.push(...rows);};
 await c.ui.showPhotos('m1');
 c.dialogEvents.change({target:{id:'existing-camera',files:[new File(['jpeg'],'camera.jpg',{type:'image/jpeg'})],value:'camera.jpg'}});
 await new Promise(setImmediate);
 assert.equal(uploads.length,1);assert.equal(saved.length,0);
 assert.match(c.dialog.innerHTML,/Ảnh chờ tải lên/);assert.match(c.dialog.innerHTML,/Thử lại tải ảnh/);
 await c.ui.showPhotos('m1'); // Queue also survives closing/reopening within the tab.
 assert.match(c.dialog.innerHTML,/Thử lại tải ảnh/);
 fail=false;c.click('retry-photos');await new Promise(setImmediate);
 assert.equal(uploads.length,2);assert.equal(uploads[0].id,uploads[1].id);
 assert.equal(saved.length,1);assert.deepEqual(saved[0].photo_ids,[uploads[0].id]);
 assert.doesNotMatch(c.dialog.innerHTML,/Thử lại tải ảnh/);
});


test('Steep walking composer exposes minutes, incline and speed without any input mode tabs',async t=>{
 const c=composer(t);
 await c.ui.open('workouts',{exercise:'steep walking',kind:'cardio',duration:15,incline:8,speed:5});
 for(const id of ['duration','incline','speed'])assert.match(c.dialog.innerHTML,new RegExp('id="compact-'+id+'"'));
 assert.doesNotMatch(c.dialog.innerHTML,/input-tabs|method-text|quick-text/);
});


test('Meal and exercise name suggestions stay inline with no native datalist popup',async t=>{
 const c=composer(t);
 await c.ui.open('meals');
 assert.doesNotMatch(c.dialog.innerHTML,/<datalist| list=/);
 const foodSuggestions={hidden:true,innerHTML:''};
 c.values.set('#food-suggestions',foodSuggestions);c.values.set('#compact-food',{value:'chu'});
 c.dialogEvents.input({target:{id:'compact-food'}});
 await settle();
 assert.equal(foodSuggestions.hidden,false);assert.match(foodSuggestions.innerHTML,/Chuối/);
 c.click('insert-food',{id:'banana'});
 assert.match(c.dialog.innerHTML,/id="compact-food"[^>]*value="Chuối"/);
 c.values.clear();c.state.data.WebWorkouts=[{exercise:'Assisted pull up',kind:'assisted',date:'2026-10-31'}];
 await c.ui.open('workouts');assert.doesNotMatch(c.dialog.innerHTML,/<datalist| list=/);
 const exercises={hidden:true,innerHTML:''};
 c.values.set('#exercise-suggestions',exercises);c.values.set('#compact-exercise',{value:'pull'});
 c.dialogEvents.input({target:{id:'compact-exercise'}});
 await settle();
 assert.equal(exercises.hidden,false);assert.match(exercises.innerHTML,/Assisted pull up/);
 const [,key]=exercises.innerHTML.match(/data-exercise="([^"]+)"><span>Assisted pull up/);
 c.click('insert-exercise',{exercise:key});
 assert.match(c.dialog.innerHTML,/value="assisted" selected/);
 for(const id of ['count','reps','kg'])assert.match(c.dialog.innerHTML,new RegExp('id="compact-'+id+'"'));
});

test('shouldAutoShowHelp checks gymbro.estimateHelpSeen safely across storage states',()=>{
 assert.equal(shouldAutoShowHelp(null),false);
 assert.equal(shouldAutoShowHelp({}),false);
 assert.equal(shouldAutoShowHelp({getItem:()=>null}),true);
 assert.equal(shouldAutoShowHelp({getItem:()=>''}),true);
 assert.equal(shouldAutoShowHelp({getItem:()=>'1'}),false);
 assert.equal(shouldAutoShowHelp({getItem:()=>{throw Error('blocked');}}),false);
});

test('Estimate tutorial renders 4 steps without API or token wording and preserves estimate state on back',async t=>{
 const local=new Map();
 const oldLs=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,writable:true,value:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v)}});
 t.after(()=>oldLs?Object.defineProperty(globalThis,'localStorage',oldLs):delete globalThis.localStorage);
 const c=composer(t);
 c.state.data.WebMeals=[{id:'m1',date:'2026-11-01',food:'Phở bò',meal:'lunch'}];
 c.state.repo.load=async()=>c.state.data;
 c.click('estimate-help');
 assert.match(c.dialog.innerHTML,/Cách dùng Ước tính bằng AI/);
 assert.match(c.dialog.innerHTML,/Bấm Tạo prompt/);
 assert.match(c.dialog.innerHTML,/Gửi sang app AI của bạn/);
 assert.match(c.dialog.innerHTML,/Copy câu trả lời của AI/);
 assert.match(c.dialog.innerHTML,/Dán &amp; đọc kết quả/);
 assert.match(c.dialog.innerHTML,/Áp dụng kết quả/);
 assert.match(c.dialog.innerHTML,/Chia sẻ ảnh \+ prompt/);
 assert.match(c.dialog.innerHTML,/Copy ảnh ghép/);
 assert.match(c.dialog.innerHTML,/data-quick="start-estimate"[^>]*>Bắt đầu ước tính/);
 assert.doesNotMatch(c.dialog.innerHTML,/api|token/i);
 c.click('start-estimate');
 await new Promise(setImmediate);
 assert.equal(local.get(ESTIMATE_HELP_KEY),'1');
 assert.match(c.dialog.innerHTML,/Ước tính bữa ăn/);
 assert.match(c.dialog.innerHTML,/data-quick="estimate-help"[^>]*>Xem hướng dẫn/);
 c.click('generate-prompt');
 await new Promise(setImmediate);
 assert.match(c.dialog.innerHTML,/Copy prompt/);
 c.values.set('#estimate-output',{value:'{"r":"keep"}'});
 c.click('estimate-help',{from:'estimate'});
 assert.match(c.dialog.innerHTML,/data-quick="estimate-back"[^>]*>Quay lại/);
 assert.doesNotMatch(c.dialog.innerHTML,/data-quick="start-estimate"/);
 c.click('estimate-back');
 assert.match(c.dialog.innerHTML,/Ước tính bữa ăn/);
 assert.match(c.dialog.innerHTML,/Copy prompt/);
 assert.match(c.dialog.innerHTML,/\{"r":"keep"\}/);
});

test('First estimate-meals open auto-shows tutorial once even if localStorage fails',async t=>{
 const local=new Map();
 const oldLs=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,writable:true,value:{getItem:k=>local.get(k)??null,setItem:()=>{throw Error('quota');}}});
 t.after(()=>oldLs?Object.defineProperty(globalThis,'localStorage',oldLs):delete globalThis.localStorage);
 const c=composer(t);
 c.state.data.WebMeals=[{id:'m1',date:'2026-11-01',food:'Bún chả',meal:'lunch'}];
 await c.ui.openEstimate('meals');
 assert.match(c.dialog.innerHTML,/Cách dùng Ước tính bằng AI/);
 assert.match(c.dialog.innerHTML,/Bắt đầu ước tính/);
 await c.ui.openEstimate('meals');
 assert.match(c.dialog.innerHTML,/Ước tính bữa ăn/);
});

test('A prompt finishing while the tutorial is open does not replace it; back shows the new prompt',async t=>{
 const local=new Map([[ESTIMATE_HELP_KEY,'1']]);
 const oldLs=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,writable:true,value:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v)}});
 t.after(()=>oldLs?Object.defineProperty(globalThis,'localStorage',oldLs):delete globalThis.localStorage);
 const c=composer(t);
 c.state.data.WebMeals=[{id:'m1',date:'2026-11-01',food:'Cơm tấm',meal:'lunch'}];
 let release;c.state.repo.load=()=>new Promise(resolve=>{release=()=>resolve(c.state.data);});
 await c.ui.openEstimate('meals');
 c.click('generate-prompt');// pending: waits on repo.load
 c.click('estimate-help',{from:'estimate'});
 assert.match(c.dialog.innerHTML,/Cách dùng Ước tính bằng AI/);
 release();await new Promise(setImmediate);await new Promise(setImmediate);
 assert.match(c.dialog.innerHTML,/Cách dùng Ước tính bằng AI/);// tutorial still shown
 c.click('estimate-back');
 assert.match(c.dialog.innerHTML,/Ước tính bữa ăn/);assert.match(c.dialog.innerHTML,/Copy prompt/);
});

test('createDemoPlayer sequences scenes, supports pause/goTo/replay/stop, and respects reducedMotion',()=>{
 let nextId=1;const timers=new Map(),scenes=[];let completed=0;
 const setTimer=(fn,ms)=>{const id=nextId++;timers.set(id,{fn,ms});return id;};
 const clearTimer=id=>{timers.delete(id);};
 const fire=id=>{const t=timers.get(id);timers.delete(id);t?.fn();};
 const player=createDemoPlayer({durations:[100,200,300,400],setTimer,clearTimer,now:()=>0,onScene:n=>scenes.push(n),onComplete:()=>{completed+=1;}});
 player.play();
 assert.deepEqual(scenes,[1]);assert.equal(timers.size,1);assert.equal([...timers.values()][0].ms,100);
 fire([...timers.keys()][0]);
 assert.deepEqual(scenes,[1,2]);assert.equal([...timers.values()][0].ms,200);
 player.pause();
 assert.equal(timers.size,0);assert.equal(player.state().playing,false);assert.equal(player.state().scene,2);
 player.play();
 assert.equal(timers.size,1);assert.equal([...timers.values()][0].ms,200);
 player.goTo(4);
 assert.deepEqual(scenes,[1,2,4]);assert.equal(timers.size,1);assert.equal([...timers.values()][0].ms,400);
 fire([...timers.keys()][0]);
 assert.equal(timers.size,0);assert.equal(completed,1);assert.equal(player.state().playing,false);assert.equal(player.state().completed,true);
 player.replay();
 assert.deepEqual(scenes,[1,2,4,1]);assert.equal(timers.size,1);assert.equal(player.state().completed,false);
 player.stop();
 assert.equal(timers.size,0);assert.equal(player.state().playing,false);

 const rmTimers=new Map(),rmScenes=[];
 const rm=createDemoPlayer({reducedMotion:true,setTimer:(fn)=>{rmTimers.set(1,fn);return 1;},clearTimer:id=>rmTimers.delete(id),onScene:n=>rmScenes.push(n)});
 rm.play();
 assert.equal(rmTimers.size,0);assert.equal(rm.state().playing,false);assert.deepEqual(rmScenes,[1]);
 rm.goTo(3);
 assert.equal(rmTimers.size,0);assert.deepEqual(rmScenes,[1,3]);
 rm.replay();
 assert.equal(rmTimers.size,0);assert.deepEqual(rmScenes,[1,3,1]);
});

test('Estimate tutorial renders animated demo stage, 4 dots, caption, CTA and collapsed text fallback',t=>{
 const c=composer(t);
 c.click('estimate-help');
 assert.match(c.dialog.innerHTML,/class="demo-stage" data-scene="1"/);
 assert.match(c.dialog.innerHTML,/Phở bò<\/strong><span> · chưa có kcal/);
 assert.match(c.dialog.innerHTML,/Prompt \+ 1 ảnh đã sẵn sàng/);
 assert.match(c.dialog.innerHTML,/Copy prompt/);
 assert.match(c.dialog.innerHTML,/Chia sẻ/);
 assert.match(c.dialog.innerHTML,/Đã copy/);
 assert.match(c.dialog.innerHTML,/App AI của bạn/);
 assert.match(c.dialog.innerHTML,/Ước tính kcal cho các món…/);
 assert.match(c.dialog.innerHTML,/\{"m":\[\[1,510,24,45,26\]\]\}/);
 assert.match(c.dialog.innerHTML,/Dán &amp; đọc kết quả/);
 assert.match(c.dialog.innerHTML,/510 kcal · P24 C45 F26/);
 assert.match(c.dialog.innerHTML,/Áp dụng/);
 assert.match(c.dialog.innerHTML,/Đã cập nhật/);
 assert.match(c.dialog.innerHTML,/class="demo-caption"[^>]*><strong>Bước 1\/4<\/strong>/);
 assert.equal((c.dialog.innerHTML.match(/data-quick="demo-step"/g)||[]).length,4);
 assert.match(c.dialog.innerHTML,/data-quick="demo-toggle"/);
 assert.match(c.dialog.innerHTML,/data-quick="demo-replay"[^>]*>.*Xem lại/);
 assert.match(c.dialog.innerHTML,/<details class="help-text-details"><summary>Xem hướng dẫn dạng chữ<\/summary>/);
 assert.doesNotMatch(c.dialog.innerHTML,/<details class="help-text-details" open/);
 assert.match(c.dialog.innerHTML,/class="form-actions".*data-quick="start-estimate"[^>]*>Bắt đầu ước tính/);
 assert.doesNotMatch(c.dialog.innerHTML,/api|token/i);
});

test('Tutorial demo player advances, highlights CTA, and stops timers on close, navigation, disconnect or reducedMotion',async t=>{
 let nextId=1;const timers=new Map();
 t.mock.method(globalThis,'setTimeout',(fn,ms)=>{const id=nextId++;timers.set(id,{fn,ms});return id;});
 t.mock.method(globalThis,'clearTimeout',id=>{timers.delete(id);});
 const fireNext=()=>{const [id,entry]=[...timers.entries()][0];timers.delete(id);entry.fn();};

 const c=composer(t);
 c.state.data.WebMeals=[{id:'m1',date:'2026-11-01',food:'Phở bò',meal:'lunch'}];
 let stage,caption,dots,toggle,cta;
 const resetDom=()=>{
  stage={dataset:{scene:'1'},isConnected:true,offsetWidth:0,attrs:{},setAttribute(k,v){this.attrs[k]=v;}};
  caption={innerHTML:''};
  dots=[1,2,3,4].map(step=>({dataset:{step:String(step)},attrs:{},classes:new Set(),classList:{toggle(k,on){if(on)this.s.add(k);else this.s.delete(k);},s:null},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}}));
  dots.forEach(d=>{d.classList.s=d.classes;});
  toggle={attrs:{},innerHTML:'',setAttribute(k,v){this.attrs[k]=v;}};
  cta={classes:new Set(),classList:{add(k){cta.classes.add(k);},remove(k){cta.classes.delete(k);}}};
 };
 c.dialog.close=()=>{c.dialog.open=false;c.dialogEvents.close?.();};
 c.dialog.querySelector=sel=>{
  if(!c.dialog.innerHTML.includes('demo-stage'))return null;
  if(sel==='.demo-stage')return stage;
  if(sel==='.demo-caption')return caption;
  if(sel==='.demo-toggle')return toggle;
  if(sel.includes('start-estimate'))return cta;
  return null;
 };
 c.dialog.querySelectorAll=sel=>c.dialog.innerHTML.includes('demo-stage')&&sel==='.demo-dot'?dots:[];

 resetDom();
 c.click('estimate-help');
 assert.equal(timers.size,1);assert.equal(stage.dataset.scene,'1');
 fireNext();assert.equal(stage.dataset.scene,'2');assert.match(caption.innerHTML,/Bước 2\/4/);
 fireNext();assert.equal(stage.dataset.scene,'3');
 fireNext();assert.equal(stage.dataset.scene,'4');assert.equal(dots[3].attrs['aria-current'],'step');
 fireNext();
 assert.equal(timers.size,0);
 assert.equal(cta.classes.has('demo-cta-highlight'),true);

 c.click('demo-replay');
 assert.equal(stage.dataset.scene,'1');assert.equal(cta.classes.has('demo-cta-highlight'),false);assert.equal(timers.size,1);
 c.click('demo-toggle');
 assert.equal(timers.size,0);assert.equal(toggle.attrs['aria-label'],'Phát tiếp');
 c.click('demo-toggle');
 assert.equal(timers.size,1);assert.equal(toggle.attrs['aria-label'],'Tạm dừng');
 c.click('close');
 assert.equal(timers.size,0);

 resetDom();
 c.click('estimate-help');
 assert.equal(timers.size,1);
 await c.ui.open('meals');
 assert.equal(timers.size,0);

 resetDom();
 c.click('estimate-help');
 assert.equal(timers.size,1);
 stage.isConnected=false;
 fireNext();
 assert.equal(timers.size,0);assert.equal(stage.dataset.scene,'1');

 const oldMM=Object.getOwnPropertyDescriptor(globalThis,'matchMedia');
 Object.defineProperty(globalThis,'matchMedia',{configurable:true,writable:true,value:q=>({matches:q==='(prefers-reduced-motion: reduce)'})});
 t.after(()=>oldMM?Object.defineProperty(globalThis,'matchMedia',oldMM):delete globalThis.matchMedia);
 resetDom();
 c.click('estimate-help');
 assert.equal(timers.size,0);assert.equal(stage.dataset.scene,'1');
 c.click('demo-step',{step:'3'});
 assert.equal(timers.size,0);assert.equal(stage.dataset.scene,'3');
});

test('Demo pause keeps the remaining scene time and a step jump plays from that step',()=>{
 let t=0;const timers=[];
 const player=createDemoPlayer({durations:[3000,3000,3000,3000],now:()=>t,setTimer:(fn,ms)=>{const x={fn,ms};timers.push(x);return x;},clearTimer:x=>{const i=timers.indexOf(x);if(i>=0)timers.splice(i,1);}});
 player.play();assert.equal(timers.at(-1).ms,3000);
 t=1000;player.pause();assert.equal(timers.length,0);
 t=9000;player.play();assert.equal(timers.at(-1).ms,2000);// resumes with what was left, not a full scene
 player.pause();player.goTo(3);
 assert.equal(player.state().scene,3);assert.equal(player.state().playing,true);assert.equal(timers.at(-1).ms,3000);
});

test('Typing in the composer debounces sessionStorage writes, flushes on close, and trigger forwards lazy data-quick clicks',async t=>{
 let nextId=1;const timers=new Map(),writes=[];
 t.mock.method(globalThis,'setTimeout',(fn,ms)=>{const id=nextId++;timers.set(id,{fn,ms});return id;});
 t.mock.method(globalThis,'clearTimeout',id=>{timers.delete(id);});
 const c=composer(t);
 const origSetItem=globalThis.sessionStorage.setItem;
 globalThis.sessionStorage.setItem=(k,v)=>{writes.push([k,v]);origSetItem(k,v);};
 c.dialog.close=()=>{c.dialog.open=false;c.dialogEvents.close?.();};
 await c.ui.open('meals');
 writes.length=0;
 const foodSuggestions={hidden:true,innerHTML:''};
 c.values.set('#food-suggestions',foodSuggestions);
 c.values.set('#compact-food',{value:'ch'});
 c.dialogEvents.input({target:{id:'compact-food'}});
 c.values.set('#compact-food',{value:'chu'});
 c.dialogEvents.input({target:{id:'compact-food'}});
 assert.equal(foodSuggestions.hidden,true,'suggestions wait until the iOS keyboard finishes rewriting the word');
 assert.equal(writes.length,0,'rapid typing coalesces sessionStorage writes');
 assert.equal(timers.size,2);
 const run=ms=>{for(const [id,e] of timers)if(e.ms===ms){timers.delete(id);e.fn();}};
 run(NAME_SETTLE_MS);assert.equal(foodSuggestions.hidden,false);assert.equal(writes.length,0);
 run(300);
 assert.equal(writes.length,1);
 assert.match(writes[0][1],/"food":"chu"/);

 c.values.set('#compact-food',{value:'chuối chín'});
 c.dialogEvents.input({target:{id:'compact-food'}});
 assert.equal(writes.length,1);
 c.click('close');
 assert.equal([...timers.values()].filter(e=>e.ms===300||e.ms===NAME_SETTLE_MS).length,0);
 assert.equal(writes.length,2,'closing flushes the latest typed draft immediately');
 assert.match(writes[1][1],/"food":"chuối chín"/);

 // Lazy-load click forwarding: trigger() invokes a [data-quick] element directly.
 await c.ui.trigger({dataset:{quick:'estimate-help'}});
 assert.match(c.dialog.innerHTML,/Cách dùng Ước tính bằng AI/);
 c.click('close');
});

test('eatPage renders Ước tính với Groq only for admin when writable and estimateMealsWithGroq is available',()=>{
 const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 const fnSrc=app.slice(app.indexOf('function eatPage(){'),app.indexOf('\nfunction gymPage(){'));
 const renderEat=({admin=false,readOnly=false,hasGroq=true}={})=>{
  const user=admin?{email:'admin@example.com',emailVerified:true}:{email:'member@example.com',emailVerified:true};
  const repo={s:{auth:{currentUser:user}},...(hasGroq?{estimateMealsWithGroq:async()=>''}:{})};
  const ctx={
   state:{date:'2026-11-01',repo,data:{WebMeals:[],CoachNotes:[]}},
   isReadOnly:()=>readOnly,
   isAdmin:u=>Boolean(u?.email==='admin@example.com'&&u?.emailVerified),
   filtered:()=>[],
   nutrition:()=>({knownKcal:0,kcal:0,knownProtein:0,protein:0,count:0}),
   heading:()=>'',quickDate:()=>'',floatingLogActions:()=>'',
   fmt:v=>String(v??''),macroValue:()=>'—',icon:n=>`<i data-i="${n}"></i>`,
   MEALS:{lunch:'Bữa trưa'},logRow:()=>'',
   renderDayNotesCard:()=>'',notesForDate:()=>[],canEditNote:()=>false,esc:v=>String(v??''),dateLabel:d=>d,card:()=>''
  };
  return runInNewContext(`${fnSrc}\neatPage();`,ctx);
 };
 const adminHtml=renderEat({admin:true,readOnly:false,hasGroq:true});
 assert.match(adminHtml,/data-quick="estimate-meals"[\s\S]*data-quick="estimate-meals-groq"/);
 assert.match(adminHtml,/class="button groq-estimate-button"[^>]*data-quick="estimate-meals-groq"/);
 assert.match(adminHtml,/class="groq-sparkle"/);
 assert.match(adminHtml,/Ước tính với Groq/);
 assert.doesNotMatch(renderEat({admin:false,readOnly:false,hasGroq:true}),/estimate-meals-groq|Ước tính với Groq/);
 assert.doesNotMatch(renderEat({admin:true,readOnly:true,hasGroq:true}),/estimate-meals-groq|Ước tính với Groq/);
 assert.doesNotMatch(renderEat({admin:true,readOnly:false,hasGroq:false}),/estimate-meals-groq|Ước tính với Groq/);
});

test('gymPage renders Ước tính với Groq only for admin when writable and estimateExerciseWithGroq is available',()=>{
 const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 const fnSrc=app.slice(app.indexOf('function gymPage(){'),app.indexOf('\nfunction renderCalDayPanel('));
 const renderGym=({admin=false,emailVerified=true,readOnly=false,hasGroq=true}={})=>{
  const user=admin?{email:'admin@example.com',emailVerified}:{email:'member@example.com',emailVerified};
  const repo={s:{auth:{currentUser:user}},...(hasGroq?{estimateExerciseWithGroq:async()=>({kind:'strength',group:'back',met:5,minutes_per_set:2.5,note:'ok'})}:{})};
  const ctx={
   state:{date:'2026-11-01',repo,data:{WebWorkouts:[],CoachNotes:[]}},
   isReadOnly:()=>readOnly,
   isAdmin:u=>Boolean(u?.email==='admin@example.com'&&u?.emailVerified),
   filtered:()=>[],
   workoutSummary:()=>({sets:0,minutes:0}),
   num:()=>null,
   previousSessionIndex:()=>null,
   heading:()=>'',quickDate:()=>'',floatingLogActions:()=>'',
   fmt:v=>String(v??''),icon:n=>`<i data-i="${n}"></i>`,
   button:(text,action)=>`<button data-action="${action}">${text}</button>`,
   logRow:()=>'',
   renderDayNotesCard:()=>'',notesForDate:()=>[],canEditNote:()=>false,esc:v=>String(v??''),dateLabel:d=>d,card:()=>''
  };
  return runInNewContext(`${fnSrc}\ngymPage();`,ctx);
 };
 const adminHtml=renderGym({admin:true,readOnly:false,hasGroq:true});
 assert.doesNotMatch(adminHtml,/data-quick="estimate-workouts"|Tính \/ cập nhật kcal/);
 assert.match(adminHtml,/class="button groq-estimate-button"[^>]*data-quick="estimate-workouts-groq"/);
 assert.match(adminHtml,/class="groq-sparkle"/);
 assert.match(adminHtml,/Ước tính với Groq/);
 const memberHtml=renderGym({admin:false,readOnly:false,hasGroq:true});
 assert.doesNotMatch(memberHtml,/data-quick="estimate-workouts"|Tính \/ cập nhật kcal/);
 assert.doesNotMatch(memberHtml,/estimate-workouts-groq|Ước tính với Groq/);
 assert.doesNotMatch(renderGym({admin:true,emailVerified:false,readOnly:false,hasGroq:true}),/estimate-workouts-groq|Ước tính với Groq/);
 assert.doesNotMatch(renderGym({admin:true,readOnly:true,hasGroq:true}),/estimate-workouts-groq|Ước tính với Groq/);
 assert.doesNotMatch(renderGym({admin:true,readOnly:false,hasGroq:false}),/estimate-workouts-groq|Ước tính với Groq/);
});

test('Groq meal estimate sends at most one image, previews without saving, and shows errors',async t=>{
 const oldImage=Object.getOwnPropertyDescriptor(globalThis,'Image');
 Object.defineProperty(globalThis,'Image',{configurable:true,writable:true,value:class{naturalWidth=100;naturalHeight=100;async decode(){}}});
 t.after(()=>oldImage?Object.defineProperty(globalThis,'Image',oldImage):delete globalThis.Image);

 const c=composer(t);
 const createElement=document.createElement;
 t.mock.method(document,'createElement',tag=>{
  const element=createElement(tag);
  if(tag==='canvas'){
   let drawn=0;
   const context=element.getContext();
   context.drawImage=()=>{drawn++;};
   element.getContext=()=>context;
   element.toBlob=(callback,type)=>callback(new Blob([String(drawn)],{type}));
  }
  return element;
 });
 let groqCalls=[],saved=0;
 c.state.repo.load=async()=>c.state.data;
 c.state.repo.saveMany=async()=>{saved++;};
 c.state.repo.getPhoto=async id=>({id,meal_id:'m1',data_url:'data:image/jpeg;base64,AAAA',created_at:new Date().toISOString()});

 // 1. No meal needs estimate -> toast, no Groq call.
 c.state.data.WebMeals=[{id:'m0',date:'2026-11-01',meal:'lunch',food:'Phở bò',kcal:500,protein:25,carbs:50,fat:15}];
 c.state.repo.estimateMealsWithGroq=async req=>{groqCalls.push(req);return '';};
 await c.ui.openEstimateWithGroq();
 assert.equal(groqCalls.length,0);
 assert.equal(c.dialog.open,false);
 assert.match(c.toasts.at(-1).message,/Không có món cần ước tính/);

 // 2. Two photos are drawn into one collage, then the result is previewed without saving.
 c.state.data.WebMeals=[{id:'m1',date:'2026-11-01',meal:'lunch',food:'Phở bò',photo_ids:['p1','p2']}];
 let resolveGroq,groqStarted;
 const groqReady=new Promise(resolve=>{groqStarted=resolve;});
 c.state.repo.estimateMealsWithGroq=req=>{groqCalls.push(req);groqStarted();return new Promise(resolve=>{resolveGroq=resolve;});};
 const pending=c.ui.openEstimateWithGroq();
 assert.equal(c.dialog.open,true);
 assert.match(c.dialog.innerHTML,/groq-estimate-status/);
 assert.match(c.dialog.innerHTML,/Đang ước tính bằng Groq/);
 await groqReady;
 assert.equal(groqCalls.length,1);
 assert.deepEqual(groqCalls[0].images,[`data:image/jpeg;base64,${btoa('2')}`]);
 const token=groqCalls[0].prompt.match(/"r":"([^"]+)"/)?.[1];
 assert.ok(token);
 resolveGroq(`Ước tính:\n${JSON.stringify({r:token,m:[[1,520,26,48,22,'1 tô phở bò']]})}`);
 await pending;
 assert.equal(saved,0,'must not save before user taps Áp dụng');
 assert.doesNotMatch(c.dialog.innerHTML,/groq-estimate-status/);
 assert.match(c.dialog.innerHTML,/520 kcal/);
 assert.match(c.dialog.innerHTML,/Áp dụng kết quả/);

 // 3. No photo sends an empty list, one sends the labelled file, and four use the collage.
 c.state.repo.estimateMealsWithGroq=async req=>{
  groqCalls.push(req);
  const r=req.prompt.match(/"r":"([^"]+)"/)?.[1];
  return JSON.stringify({r,m:[[1,520,26,48,22,'1 tô']]});
 };
 for(const photoCount of [0,1,4]){
  groqCalls=[];
  c.state.data.WebMeals[0].photo_ids=Array.from({length:photoCount},(_,i)=>`p${i+1}`);
  await c.ui.openEstimateWithGroq();
  assert.equal(groqCalls.length,1);
  assert.deepEqual(groqCalls[0].images,photoCount?[`data:image/jpeg;base64,${btoa(String(photoCount))}`]:[]);
 }

 // 4. Error from Groq clears loading and reports error message.
 const errBox={textContent:''};
 c.values.set('#quick-error',errBox);
 c.state.repo.estimateMealsWithGroq=async()=>{throw Error('Groq đang giới hạn số lượt ước tính.');};
 await c.ui.openEstimateWithGroq();
 assert.doesNotMatch(c.dialog.innerHTML,/groq-estimate-status/);
 assert.equal(errBox.textContent,'Groq đang giới hạn số lượt ước tính.');
});

test('Normal workout estimate dialog has no Groq button even for admin with unknown exercises, and picker uses ExerciseLibrary',async t=>{
 const workout={id:'w1',date:'2026-11-01',exercise:'Farmer carry',kind:'strength',sets_json:JSON.stringify([{weight_kg:20,reps:12}]),duration_min:'',notes:'',updated_at:'2026-11-01T08:00:00Z'};
 const adminUser={email:ADMIN_EMAIL,emailVerified:true};

 const c=composer(t);
 c.state.data.WebWorkouts=[workout];
 c.state.data.ExerciseLibrary=[];
 c.state.repo={ownerUid:'test',uid:'test',readOnly:false,s:{auth:{currentUser:adminUser}},estimateExerciseWithGroq:async()=>({kind:'strength',group:'lower_compound',met:6,minutes_per_set:3,note:'ok'})};
 await c.ui.openEstimate('workouts');
 assert.match(c.dialog.innerHTML,/Tính kcal tập luyện/);
 assert.doesNotMatch(c.dialog.innerHTML,/Bài chưa có trong danh sách|estimate-exercise-groq|groq-estimate-button|Ước tính với Groq/);

 // Custom ExerciseLibrary entry appears in the workout composer picker.
 const pickerC=composer(t);
 pickerC.state.data.WebWorkouts=[];
 pickerC.state.data.ExerciseLibrary=[{id:'ex1',name:'Mini stepper',aliases:[],kind:'cardio',group:'cardio',met:5.5,minutes_per_set:'',source:'groq',source_note:'',updated_at:'2026-11-01T07:00:00Z'}];
 await pickerC.ui.open('workouts');
 assert.match(pickerC.dialog.innerHTML,/Mini stepper/);
});

test('estimate-workouts-groq auto-runs sequentially for unknown exercises only, retries on error, handles known-only days, and saves on Áp dụng without duplicates',async t=>{
 const w1={id:'w1',date:'2026-11-01',exercise:'Farmer carry',kind:'strength',sets_json:JSON.stringify([{weight_kg:20,reps:12},{weight_kg:20,reps:12},{weight_kg:20,reps:12}]),duration_min:'',notes:'cầm tạ đi',updated_at:'2026-11-01T08:00:00Z'};
 const known={id:'w_known',date:'2026-11-01',exercise:'Lat pulldown',kind:'strength',sets_json:JSON.stringify([{weight_kg:40,reps:12}]),duration_min:'',notes:'',updated_at:'2026-11-01T08:01:00Z'};
 const w2={id:'w2',date:'2026-11-01',exercise:'Sled push',kind:'strength',sets_json:JSON.stringify([{weight_kg:50,reps:10}]),duration_min:'',notes:'đẩy xe',updated_at:'2026-11-01T08:02:00Z'};
 const c=composer(t);
 const calls=[],savedExercises=[],savedWorkouts=[],pendingResolvers=[];
 let inFlight=0,maxInFlight=0;
 c.state.data.WebProfile=[{id:'p1',date:'2026-11-01',weight_kg:80,updated_at:'2026-11-01T07:00:00Z'}];
 c.state.data.WebWorkouts=[w1,known,w2];
 c.state.data.ExerciseLibrary=[];
 c.state.repo={
  ownerUid:'test',uid:'test',s:{auth:{currentUser:{email:ADMIN_EMAIL,emailVerified:true}}},
  load:async()=>c.state.data,
  estimateExerciseWithGroq:req=>{
   calls.push(['groq',req]);
   inFlight++;maxInFlight=Math.max(maxInFlight,inFlight);
   return new Promise((resolve,reject)=>{
    pendingResolvers.push({
     resolve:v=>{inFlight--;resolve(v);},
     reject:err=>{inFlight--;reject(err);}
    });
   });
  },
  saveExercise:async entry=>{calls.push(['saveExercise',entry]);savedExercises.push(entry);},
  saveMany:async(table,rows)=>{calls.push(['saveMany',table,rows]);savedWorkouts.push(...rows);}
 };

 // 1. Toolbar trigger auto-runs Groq sequentially for unknown exercises only.
 const pending=c.ui.trigger({dataset:{quick:'estimate-workouts-groq'}});
 assert.equal(c.dialog.open,true);
 assert.equal(calls.length,1,'only first unknown row starts immediately');
 assert.deepEqual(calls[0][1],{name:'Farmer carry',kind:'strength',notes:'cầm tạ đi'});
 assert.match(c.dialog.innerHTML,/Đang ước tính…/);
 assert.doesNotMatch(c.dialog.innerHTML,/data-quick="estimate-exercise-groq"/);
 assert.equal(savedExercises.length,0);
 assert.equal(savedWorkouts.length,0);

 pendingResolvers[0].resolve({kind:'strength',group:'lower_compound',met:6.2,minutes_per_set:3,note:'Bài kéo nặng toàn thân'});
 await new Promise(setImmediate);
 assert.equal(calls.length,2,'second unknown row runs only after first finishes; known row is skipped');
 assert.deepEqual(calls[1][1],{name:'Sled push',kind:'strength',notes:'đẩy xe'});
 assert.equal(maxInFlight,1,'Groq exercise requests must run sequentially');

 pendingResolvers[1].reject(Error('Groq đang giới hạn số lượt ước tính.'));
 await pending;
 assert.equal(savedExercises.length,0,'must not save exercise before Áp dụng');
 assert.equal(savedWorkouts.length,0,'must not save workout before Áp dụng');
 assert.match(c.dialog.innerHTML,/Tạ ngoài/);
 assert.match(c.dialog.innerHTML,/6\.2 MET/);
 assert.match(c.dialog.innerHTML,/3 phút\/set/);
 assert.match(c.dialog.innerHTML,/Bài kéo nặng toàn thân/);
 assert.match(c.dialog.innerHTML,/data-exercise-save="w1" checked/);
 assert.match(c.dialog.innerHTML,/MET theo ước tính riêng \(Groq\)/);
 assert.match(c.dialog.innerHTML,/unknown-exercise-error[^>]*>Groq đang giới hạn số lượt ước tính\./);
 assert.match(c.dialog.innerHTML,/data-quick="estimate-exercise-groq"[^>]*data-id="w2"[^>]*>Thử lại/);
 assert.doesNotMatch(c.dialog.innerHTML,/data-quick="estimate-exercise-groq"[^>]*data-id="w1"/);
 assert.match(c.dialog.innerHTML,/Áp dụng kết quả/);

 // 2. Retry on errored row succeeds and clears the retry button; unchecking skips saveExercise.
 c.state.repo.estimateExerciseWithGroq=async()=>({kind:'strength',group:'lower_compound',met:7,minutes_per_set:2.5,note:'Đẩy nặng'});
 await c.ui.trigger({dataset:{quick:'estimate-exercise-groq',id:'w2'}});
 assert.doesNotMatch(c.dialog.innerHTML,/unknown-exercise-error|Thử lại/);
 assert.match(c.dialog.innerHTML,/7 MET/);
 assert.match(c.dialog.innerHTML,/data-exercise-save="w2" checked/);
 c.dialogEvents.change({target:{dataset:{exerciseSave:'w2'},checked:false}});

 // 3. Apply saves checked ExerciseLibrary entry before saving WebWorkouts.
 await c.ui.trigger({dataset:{quick:'apply-estimate'}});
 assert.equal(savedExercises.length,1);
 assert.equal(savedWorkouts.length,3);
 assert.equal(calls.at(-2)[0],'saveExercise');
 assert.equal(calls.at(-1)[0],'saveMany');
 assert.equal(savedExercises[0].name,'Farmer carry');
 assert.deepEqual(savedExercises[0].aliases,[]);
 assert.equal(savedExercises[0].kind,'strength');
 assert.equal(savedExercises[0].group,'lower_compound');
 assert.equal(savedExercises[0].met,6.2);
 assert.equal(savedExercises[0].minutes_per_set,3);
 assert.equal(savedExercises[0].source,'groq');
 assert.equal(savedExercises[0].source_note,'Bài kéo nặng toàn thân');

 // 4. Duplicate exercise key in ExerciseLibrary is not saved again.
 const wDup={...w1,id:'w3',exercise:'farmer-carry'};
 c.state.data.WebWorkouts=[wDup];
 c.state.data.ExerciseLibrary=[];
 c.state.repo.estimateExerciseWithGroq=async()=>({kind:'strength',group:'lower_compound',met:6.2,minutes_per_set:3,note:'ok'});
 await c.ui.trigger({dataset:{quick:'estimate-workouts-groq'}});
 c.state.data.ExerciseLibrary=[savedExercises[0]];
 await c.ui.trigger({dataset:{quick:'apply-estimate'}});
 assert.equal(savedExercises.length,1,'duplicate key in ExerciseLibrary should not save again');

 // 5. All exercises known -> computes kcal normally without calling Groq and shows short note.
 let groqCount=0;
 c.state.data.WebWorkouts=[known];
 c.state.data.ExerciseLibrary=[];
 c.state.repo.estimateExerciseWithGroq=async()=>{groqCount++;return {kind:'strength',group:'back',met:5,minutes_per_set:2.5,note:'unused'};};
 await c.ui.trigger({dataset:{quick:'estimate-workouts-groq'}});
 assert.equal(groqCount,0);
 assert.match(c.dialog.innerHTML,/Tất cả bài đã có trong danh sách, không cần Groq\./);
 assert.match(c.dialog.innerHTML,/Áp dụng kết quả/);
 assert.doesNotMatch(c.dialog.innerHTML,/estimate-exercise-groq/);
});

test('Opening meal composer updates food library in place after loadFoods resolves so iOS keyboard stays open',async t=>{
 const c=composer(t);
 let resolveFoods,htmlWrites=0;
 const quickFoodsEl={innerHTML:''};
 c.dialog.querySelector=s=>s==='.compose-food-library .quick-foods'?quickFoodsEl:null;
 let rawHtml='';
 Object.defineProperty(c.dialog,'innerHTML',{get:()=>rawHtml,set:v=>{rawHtml=v;htmlWrites++;}});
 c.state.repo.loadFoods=()=>new Promise(resolve=>{resolveFoods=resolve;});
 const pending=c.ui.open('meals');
 assert.equal(htmlWrites,1,'initial drawCompose renders dialog once');
 // User starts typing while loadFoods is still in flight.
 c.values.set('#compact-food',{value:'Ức gà'});
 c.values.set('#compact-unit',{value:'tô',dataset:{key:''},innerHTML:''});
 const sugEl={hidden:true,innerHTML:''};
 c.values.set('#food-suggestions',sugEl);
 c.dialogEvents.input({target:{id:'compact-food'}});
 resolveFoods([{id:'chicken',name:'Ức gà nướng',serving_label:'100 g',serving_g:100}]);
 await pending;
 assert.equal(htmlWrites,1,'async loadFoods must NOT replace dialog.innerHTML and dismiss the iOS keyboard');
 assert.match(quickFoodsEl.innerHTML,/Ức gà nướng/);
 assert.equal(sugEl.hidden,false,'inline suggestions refresh with newly loaded foods');
 assert.match(sugEl.innerHTML,/Ức gà nướng/);
});

test('iOS composing input keeps the suggestion list untouched until compositionend, and skips no-op rewrites',async t=>{
 await settle();// let a debounced render from an earlier test finish first (tests share the global document mock)
 const c=composer(t);
 await c.ui.open('meals');
 let writes=0,html='';
 const foodSuggestions={hidden:true,get innerHTML(){return html;},set innerHTML(v){writes++;html=v;}};
 c.values.set('#food-suggestions',foodSuggestions);c.values.set('#compact-food',{value:'chu'});
 c.dialogEvents.input({target:{id:'compact-food'},isComposing:true});
 assert.equal(writes,0,'no DOM writes while iOS holds an uncommitted word');
 c.dialogEvents.compositionend({target:{id:'compact-food'}});
 assert.equal(writes,0,'not even right after compositionend: the keyboard may still be rewriting the word');
 await settle();
 assert.equal(writes,1);assert.equal(foodSuggestions.hidden,false);assert.match(html,/Chuối/);
 c.dialogEvents.input({target:{id:'compact-food'}});await settle();
 assert.equal(writes,1,'same matches do not rewrite the list next to the focused field');
});

test('iOS bilingual keyboard word rewrite (delete word, insert word) never shows/hides suggestions mid-rewrite',async t=>{
 const c=composer(t);
 await c.ui.open('meals');
 let writes=0,html='',hidden=true;
 const list={get hidden(){return hidden;},set hidden(v){writes++;hidden=v;},get innerHTML(){return html;},set innerHTML(v){writes++;html=v;}};
 c.values.set('#food-suggestions',list);
 // Typing "g" after "chả trun": iOS deletes "trun" one char at a time, then inserts "trung".
 for(const v of ['chả tru','chả tr','chả t','chả ','chả trung']){c.values.set('#compact-food',{value:v});c.dialogEvents.input({target:{id:'compact-food'}});}
 assert.equal(writes,0,'"chả " matches a food for one step, but the list must not flicker while the keyboard rewrites');
 await settle();
 assert.equal(hidden,true,'only the settled word "chả trung" is matched');
});
