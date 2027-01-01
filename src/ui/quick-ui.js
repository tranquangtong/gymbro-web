import {isWalking,walkingSettings,applyWalkingSettings} from '../core/walking.js';
import {choiceGroup,exerciseChoices,exerciseForm,exerciseGroups,lastLogs,RECENT_GROUP} from './exercise-library.js';
import {classifyExercise} from './dashboard.js';
import {debounce} from './lazy.js';
import {quotaMessage} from '../data/errors.js';
import {isAdmin} from '../data/firebase.js';
import {forgetExpiredPhotos} from '../core/photo-retention.js';
import {purgeLocalPhotoCache} from '../data/local-extras.js';
import {estimateWorkoutBatch,isUnknownExercise,workoutWeight} from '../core/workout-kcal.js';
import {today,dateLabel,uid,active,latestProfile,num,norm,MEALS,KINDS,setsOf,exerciseKey} from '../core/core.js';
import {DEFAULT_FOODS,parseMeals,parseWorkouts,compactWorkout,ensureWorkoutDay,MEAL_UNITS,findFood,validateFood,makeRequest,requestPrompt,parseEstimate,needsMealEstimate} from '../core/quick.js';
import {compressPhoto,copyText,photoFile,downloadFile,labeledPhotoBlob,labeledPhotoFile,canCopyImages,canShareFiles,collageBlob} from '../core/media.js';

export const ESTIMATE_HELP_KEY='gymbro.estimateHelpSeen';
export function shouldAutoShowHelp(storage){if(!storage?.getItem)return false;try{return !storage.getItem(ESTIMATE_HELP_KEY);}catch{return false;}}

export const DEMO_SCENE_DURATIONS=[3000,3000,3400,3600];
export const DEMO_STEPS=[
  {step:1,label:'Tạo prompt',caption:'Bấm Tạo prompt — GymBro soạn sẵn câu hỏi và ảnh món ăn'},
  {step:2,label:'Copy hoặc Chia sẻ',caption:'Copy prompt (hoặc Chia sẻ trên điện thoại)'},
  {step:3,label:'Gửi & copy từ app AI',caption:'Dán vào app AI bạn đang dùng, đợi trả lời rồi copy kết quả'},
  {step:4,label:'Dán & áp dụng',caption:'Dán kết quả, xem trước rồi Áp dụng'}
];

export function createDemoPlayer({
  count=DEMO_STEPS.length,
  durations=DEMO_SCENE_DURATIONS,
  setTimer=(fn,ms)=>setTimeout(fn,ms),
  clearTimer=id=>clearTimeout(id),
  onScene=()=>{},
  onState=()=>{},
  onComplete=()=>{},
  reducedMotion=false,
  now=()=>Date.now()
}={}){
  // remaining: time left in the current scene after a pause, so resuming does not restart the scene clock.
  let scene=1,playing=false,completed=false,started=false,timer=null,startedAt=0,remaining=null;
  const state=()=>({scene,playing,completed,count,reducedMotion});
  const clear=()=>{if(timer!==null){clearTimer(timer);timer=null;}};
  const stepMs=n=>Array.isArray(durations)?(durations[n-1]??durations[0]??3000):durations;
  const schedule=(ms=stepMs(scene))=>{
    clear();
    if(!playing||reducedMotion)return;
    startedAt=now();remaining=ms;
    timer=setTimer(()=>{
      timer=null;remaining=null;
      if(!playing)return;
      if(scene<count){
        scene+=1;
        onScene(scene);
        onState(state());
        schedule();
      }else{
        playing=false;
        completed=true;
        onState(state());
        onComplete();
      }
    },ms);
  };
  const play=()=>{
    if(reducedMotion){
      playing=false;
      if(!started){started=true;onScene(scene);}
      onState(state());
      return state();
    }
    if(completed){
      scene=1;
      completed=false;
      started=true;
      onScene(scene);
    }else if(!started){
      started=true;
      onScene(scene);
    }
    playing=true;
    onState(state());
    schedule(remaining??stepMs(scene));
    return state();
  };
  const pause=()=>{
    if(timer!==null&&remaining!==null)remaining=Math.max(0,remaining-(now()-startedAt));
    clear();
    playing=false;
    onState(state());
    return state();
  };
  const goTo=n=>{
    const next=Math.max(1,Math.min(count,Math.trunc(Number(n)||1)));
    clear();
    scene=next;remaining=null;
    completed=false;
    started=true;
    onScene(scene);
    if(!reducedMotion){playing=true;schedule();}
    onState(state());
    return state();
  };
  const replay=()=>{
    clear();
    scene=1;remaining=null;
    completed=false;
    started=true;
    onScene(scene);
    if(reducedMotion){
      playing=false;
      onState(state());
      return state();
    }
    playing=true;
    onState(state());
    schedule();
    return state();
  };
  const stop=()=>{
    clear();
    playing=false;
    onState(state());
    return state();
  };
  return {play,pause,goTo,replay,stop,state};
}

const PAUSE_SVG='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const PLAY_SVG='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
const CHECK_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
const COPY_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v13h5"/></svg>';
const PHOTO_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-6 6-3-3-4 4"/></svg>';
const CHAT_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>';

export function createQuickUI(env){
  const {getState,esc,fmt,icon,toast,writable,reload,render,saveMessage}=env,$=s=>document.querySelector(s);
  let ctx=null,estimate=null,library=[],drafts=new Map(),pendingPhotoDrafts=new Map(),busy=false,helpSeenInSession=false,demoPlayer=null;
  const readOnly=()=>Boolean(getState().repo?.readOnly);
  const exerciseLib=(data=getState().data)=>Array.isArray(data?.ExerciseLibrary)?data.ExerciseLibrary:[];
  const canGroqExercise=()=>{const repo=getState().repo;return !readOnly()&&isAdmin(repo?.s?.auth?.currentUser)&&typeof repo?.estimateExerciseWithGroq==='function';};
  const dialog=document.createElement('dialog');dialog.id='quick-dialog';dialog.setAttribute('aria-labelledby','quick-title');document.body.append(dialog);
  const prefersReducedMotion=()=>{try{return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;}catch{return false;}};
  function stopDemo(){const p=demoPlayer;demoPlayer=null;p?.stop();}
  const scope=()=>{
    const {mode,repo}=getState();
    const {uid,ownerUid,key}=repo||{};
    return mode+':'+(uid&&uid!==ownerUid?JSON.stringify([uid,ownerUid]):ownerUid||key||'none');
  };
  const error=e=>{const message=quotaMessage(e)||e.message||String(e),target=$('#quick-error');if(target)target.textContent=(e.operation==='photo'?'Tải ảnh: ':'')+message;else toast(message,true);};
  const btn=(text,action,cls='',extra='')=>`<button type="button" class="button ${cls}" data-quick="${action}" ${extra}>${text}</button>`;
  const field=(label,id,value='',type='text',extra='')=>`<label class="field">${label}<input id="${id}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  const select=(label,id,values,value)=>`<label class="field">${label}<select id="${id}">${Object.entries(values).map(([k,v])=>`<option value="${esc(k)}" ${k===value?'selected':''}>${esc(v)}</option>`).join('')}</select></label>`;
  const frame=(title,body,subtitle='',compose=false)=>{
    if(readOnly())return;
    stopDemo();
    const focused=document.activeElement,focusId=focused?.id,selection=typeof focused?.selectionStart==='number'?[focused.selectionStart,focused.selectionEnd]:null,scroll=$('#quick-dialog .quick-content')?.scrollTop||0;
    dialog.classList.toggle('compose-dialog',compose);
    const split=compose?body.lastIndexOf('<div class="form-actions">'):-1,content=split<0?body:body.slice(0,split),footer=split<0?'':body.slice(split);
    dialog.innerHTML=`<div class="dialog-inner"><div class="dialog-header"><div><h2 id="quick-title">${title}</h2>${subtitle?`<p>${subtitle}</p>`:''}</div><button class="close-button" data-quick="close" aria-label="Đóng">${icon('close')}</button></div><div class="quick-content">${content}</div>${footer}<div id="quick-error" class="form-error" role="alert"></div></div>`;
    if(!dialog.open){dialog.showModal();dialog.scrollTop=0;}else{const content=$('#quick-dialog .quick-content');if(content)content.scrollTop=scroll;// Restore focus only to text fields: re-focusing a <select> on iOS reopens its picker (it popped up twice).
      if(focusId&&/^[-a-zA-Z0-9_]+$/.test(focusId)&&focused.matches?.('input,textarea')){const field=$('#'+focusId);field?.focus?.({preventScroll:true});if(selection)try{field?.setSelectionRange?.(...selection);}catch{}}}
  };
  const table=type=>type==='meals'?'WebMeals':'WebWorkouts';
  async function foods(seed=false){const repo=getState().repo;if(!repo)return DEFAULT_FOODS;library=seed?await repo.seedFoods():await repo.loadFoods();if(!library.length&&(getState().mode!=='firebase'||repo.ownerUid===repo.uid))library=await repo.seedFoods();return library.length?library:DEFAULT_FOODS;}
  function scopeGuard(expected){if(scope()!==expected)throw Error('Tài khoản hoặc chế độ đã thay đổi. Đóng và mở lại thao tác.');}
  const draftKey=(type,owner=scope())=>'gymbro.quick.'+owner+'.'+type;
  function syncComposeFields(){if(!ctx||ctx.view!=='compose')return;ctx.text=$('#quick-text')?.value??ctx.text;ctx.date=$('#quick-date')?.value||ctx.date;ctx.meal=$('#quick-meal')?.value||ctx.meal;for(const key of ['food','amount','unit','exercise','count','reps','kg','kind','duration','incline','speed'])ctx[key]=$('#compact-'+key)?.value??ctx[key];ctx.photoTarget=Number($('#photo-target')?.value??ctx.photoTarget??0);drafts.set(ctx.scope+ctx.type,ctx);}
  function persistComposeDraft(){if(readOnly()||!ctx||ctx.view!=='compose')return;try{sessionStorage.setItem(draftKey(ctx.type,ctx.scope),JSON.stringify({text:ctx.text,date:ctx.date,meal:ctx.meal,method:ctx.method,food:ctx.food,amount:ctx.amount,unit:ctx.unit,exercise:ctx.exercise,count:ctx.count,reps:ctx.reps,kg:ctx.kg,kind:ctx.kind,duration:ctx.duration,incline:ctx.incline,speed:ctx.speed}));}catch{}}
  const schedulePersistCompose=debounce(persistComposeDraft,300);
  function rememberCompose(){schedulePersistCompose.cancel();syncComposeFields();persistComposeDraft();}
  function close(){if(busy)return;stopDemo();rememberCompose();schedulePersistEstimate.flush();dialog.close();}
  async function open(type,opts={}){
    if(readOnly()||!writable())return;flushDrafts();const currentScope=scope();let draft={};try{draft=JSON.parse(sessionStorage.getItem(draftKey(type))||'{}');}catch{}
    ctx=drafts.get(currentScope+type)||{view:'compose',type,scope:currentScope,text:'',date:getState().date,meal:'lunch',photos:[],preview:null,amount:1,count:3,reps:12,kg:'',kind:'strength',duration:'',...draft,method:draft.method==='text'&&draft.text?.trim()?'text':'form'};
    const legacyText=opts.text??(ctx.method==='text'?ctx.text:'');
    ctx={...ctx,...opts,method:'form',view:'compose'};
    if(legacyText){
      if(type==='meals')ctx.food=legacyText;
      else try{const rows=parseWorkouts(legacyText,{date:ctx.date}),r=rows[0],sets=setsOf(r);Object.assign(ctx,{exercise:r.exercise,kind:r.kind,kg:sets[0]?.weight_kg??'',count:sets.length||3,reps:sets[0]?.reps||12,duration:r.duration_min,...walkingSettings(r)});if(rows.length>1){ctx.exercise=legacyText;toast('Nháp cũ có nhiều bài. Hãy nhập và lưu từng bài riêng.',true);}}catch{ctx.exercise=legacyText;}
      ctx.preview=null;
    }
    drawCompose();
    if(type==='meals')try{await foods();if(ctx?.view==='compose'&&ctx.scope===currentScope)refreshComposeFoods();}catch(e){error(Error('Chưa tải được thư viện món. '+e.message));}
  }
  function refreshComposeFoods(){
    if(!ctx||ctx.view!=='compose'||ctx.type!=='meals'||!dialog.open)return;
    const known=foodsNow(),list=dialog.querySelector('.compose-food-library .quick-foods');
    if(list)list.innerHTML=known.slice(0,6).map(f=>btn('+ '+esc(f.name),'insert-food','chip-button',`data-id="${esc(f.id)}"`)).join('')+btn('Thư viện món','library','text-button');
    syncUnits();
    if(ctx.food)renderNameSuggestions('compact-food');
  }
  const currentChoices=()=>exerciseChoices(getState().data.WebWorkouts,ctx.date,exerciseLib());
  function pickerContent(){
    const choices=currentChoices(),groups=exerciseGroups(choices),current=groups.find(g=>g.name===ctx.muscle)||groups[0];
    const logs=lastLogs(getState().data.WebWorkouts,ctx.date,v=>fmt(v,1)),picked=exerciseKey(ctx.exercise||'');
    const row=x=>{
      const last=[x.key,...(x.aliases||[]).map(exerciseKey)].map(k=>logs.get(k)).filter(Boolean).sort((a,b)=>b.date.localeCompare(a.date))[0];
      const group=choiceGroup(x),muscle=classifyExercise({exercise:x.name,kind:x.kind}).muscles[0],on=Boolean(picked)&&x.key===picked;
      const meta=[current.name===RECENT_GROUP?group:group===muscle||['Cardio','Bụng'].includes(group)?'':muscle,['assisted','bodyweight'].includes(x.kind)?KINDS[x.kind]:'',last?'Lần trước '+last.text:'Chưa tập'].filter(Boolean).join(' · ').replace(/(\d) (kg|reps|set|phút)/g,'$1\u00a0$2').replace(/–/g,'\u2060–\u2060');
      return `<li><button type="button" class="exercise-row" data-quick="insert-exercise" data-exercise="${esc(x.key)}" aria-pressed="${on}"><span><b>${esc(x.name)}</b><small>${esc(meta)}</small></span>${on?CHECK_SVG:''}</button></li>`;
    };
    return `<div class="muscle-groups" role="group" aria-label="Nhóm cơ">${groups.map(g=>`<button type="button" class="muscle-group" data-quick="muscle-group" data-group="${esc(g.name)}" aria-pressed="${g===current}">${esc(g.name)}${g.name===RECENT_GROUP?'':` <small>${g.choices.length}</small>`}</button>`).join('')}</div><ul class="exercise-rows" aria-label="Bài tập: ${esc(current.name)}">${current.choices.map(row).join('')}</ul>`;
  }
  const exercisePicker=()=>`<section class="exercise-picker" id="exercise-picker" aria-label="Chọn bài tập theo nhóm cơ">${pickerContent()}</section>`;
  function refreshPicker(){const el=$('#exercise-picker');if(el)el.innerHTML=pickerContent();}
  function renderNameSuggestions(id){
    const meal=id==='compact-food',target=$(meal?'#food-suggestions':'#exercise-suggestions');if(!target)return;
    const query=norm(meal?ctx.food:ctx.exercise),key=meal?'':exerciseKey(ctx.exercise);
    const all=meal?(library.length?library:DEFAULT_FOODS):currentChoices();
    let matches=query?all.filter(x=>norm(x.name).includes(query)||(key&&x.key.includes(key))):[];
    // Typing a muscle group ("vai") also lists its exercises, after the name matches.
    if(!meal&&query)matches=[...new Set([...matches,...all.filter(x=>norm(choiceGroup(x))===query)])];
    matches=matches.slice(0,meal?5:8);
    target.hidden=!matches.length;
    target.innerHTML=matches.map(x=>meal?btn(esc(x.name),'insert-food','suggestion-button',`data-id="${esc(x.id)}"`):btn(`<span>${esc(x.name)}</span><small>${esc(KINDS[x.kind])}</small>`,'insert-exercise','suggestion-button',`data-exercise="${esc(x.key)}"`)).join('');
  }
  // Amount unit: a library food is measured in its own serving (or grams when known); anything
  // else takes a free unit (trái, tô, chén…) that is written into the portion.
  const foodsNow=()=>library.length?library:DEFAULT_FOODS;
  function unitChoices(){
    const f=findFood(foodsNow(),ctx.food||'');
    if(f)return [['serving',f.serving_label||'khẩu phần'],...(f.serving_g?[['g','g']]:[])];
    return MEAL_UNITS.map(u=>[u,u]);
  }
  function unitOptions(){
    const choices=unitChoices();
    if(!choices.some(([k])=>k===ctx.unit))ctx.unit=choices[0][0];
    return choices.map(([k,v])=>`<option value="${esc(k)}" ${k===ctx.unit?'selected':''}>${esc(v)}</option>`).join('');
  }
  function syncUnits(){
    const el=$('#compact-unit');if(!el)return;
    const key=unitChoices().map(([k,v])=>k+v).join('|');
    if(el.dataset.key!==key){el.innerHTML=unitOptions();el.dataset.key=key;}
  }
  const unitLabel=()=>unitChoices().find(([k])=>k===ctx.unit)?.[1]||'khẩu phần';
  function drawCompose(){
    const meal=ctx.type==='meals',known=library.length?library:DEFAULT_FOODS,walking=ctx.kind==='cardio'&&isWalking(ctx.exercise);
    const form=meal?`<div class="compact-fields meal-fields"><div class="name-field-group"><label class="field">Món ăn<input id="compact-food" autocomplete="off" value="${esc(ctx.food||'')}" placeholder="Chọn món quen hoặc nhập tên món"></label><div id="food-suggestions" class="inline-suggestions" role="group" aria-label="Gợi ý món ăn" hidden></div></div><div class="field amount-field"><span id="amount-label">Khẩu phần</span><div class="amount-row"><input id="compact-amount" type="number" inputmode="decimal" value="${esc(ctx.amount||1)}" min="0.1" max="100000" step="any" aria-labelledby="amount-label"><select id="compact-unit" aria-label="Đơn vị khẩu phần" data-key="${esc(unitChoices().map(([k,v])=>k+v).join('|'))}">${unitOptions()}</select></div></div></div>`:
      `<div class="compact-fields workout-fields"><div class="name-field-group">${field('Bài tập','compact-exercise',ctx.exercise||'','text','autocomplete="off" placeholder="Nhập tên hoặc chọn bên dưới"')}<div id="exercise-suggestions" class="inline-suggestions" role="group" aria-label="Gợi ý bài tập" hidden></div></div><div class="field-row workout-numbers">${ctx.kind==='cardio'?field('Phút','compact-duration',ctx.duration,'number','inputmode="decimal" min="0.1" max="1440" step="0.1"')+(walking?field('Độ dốc (%)','compact-incline',ctx.incline??'','number','inputmode="decimal" min="0" max="40" step="0.1"')+field('Tốc độ (kph)','compact-speed',ctx.speed??'','number','inputmode="decimal" min="0.1" max="25" step="0.1"'):''):ctx.kind==='rest'?'':field('Set','compact-count',ctx.count||3,'number','inputmode="numeric" min="1" max="50" step="1"')+field('Reps','compact-reps',ctx.reps||12,'number','inputmode="numeric" min="1" max="1000" step="1"')+(field(ctx.kind==='assisted'?'Kg trợ lực':ctx.kind==='bodyweight'?'Kg tạ thêm':'Kg','compact-kg',ctx.kg,'number','inputmode="decimal" min="0" max="2000" step="0.1"'+(ctx.kind==='bodyweight'?' placeholder="Không có"':'')))}</div></div>`;
    const photos=meal?`<details class="compose-food-library"><summary>Món quen &amp; thư viện</summary><div class="quick-foods">${known.slice(0,6).map(f=>btn('+ '+esc(f.name),'insert-food','chip-button',`data-id="${esc(f.id)}"`)).join('')}${btn('Thư viện món','library','text-button')}</div></details><div class="photo-tools"><label class="button upload-label">${icon('plus')}Thêm ảnh<input class="sr-only" type="file" id="meal-photo" accept="image/*" multiple></label><label class="button upload-label">${icon('camera')}Chụp ảnh<input class="sr-only" type="file" id="meal-camera" accept="image/*" capture="environment"></label><span class="subtle">Tối đa 3 ảnh · tự xóa sau 7 ngày</span></div><div class="photo-strip">${ctx.photos.map((p,i)=>`<figure><img src="${p.data_url}" alt="Ảnh bữa ăn ${i+1}"><button data-quick="remove-photo" data-index="${i}" aria-label="Bỏ ảnh ${i+1}">×</button></figure>`).join('')}</div>`:exercisePicker();
    frame(meal?'Ghi ăn uống':'Ghi tập luyện',`<div class="compose-meta">${field('Ngày','quick-date',ctx.date,'date')}${meal?select('Bữa','quick-meal',MEALS,ctx.meal):select('Loại bài','compact-kind',KINDS,ctx.kind||'strength')}</div>${form}${photos}<div id="quick-preview">${ctx.preview?preview(ctx.preview,ctx.type):''}</div><div class="form-actions">${btn('Xem trước','parse',ctx.preview?'':'primary')}${ctx.preview?btn('Lưu '+ctx.preview.length+' mục','save','primary'):''}${btn('Chi tiết','detailed','text-button')}</div>`,'',true);
  }
  function preview(rows,type){return `<div class="parse-preview"><p class="section-label">XEM TRƯỚC · CHƯA LƯU</p>${rows.map(r=>`<div class="preview-row"><div><strong>${esc(r.food||r.exercise||(r.skipped?'Bỏ bữa':''))}</strong><small>${type==='meals'?esc(r.portion||MEALS[r.meal]):esc(r.kind==='cardio'?r.duration_min+' phút':r.kind==='rest'?'Ngày nghỉ':setsOf(r).length+' set × '+setsOf(r)[0]?.reps+' reps'+(r.kind==='bodyweight'?(num(setsOf(r)[0]?.weight_kg)>0?' · +'+setsOf(r)[0].weight_kg+' kg tạ':''):' · '+setsOf(r)[0]?.weight_kg+' kg'+(r.kind==='assisted'?' trợ lực':'')))}</small></div><div>${type==='meals'?`<strong>${num(r.kcal)!==null?fmt(r.kcal)+' kcal':'Chưa có kcal'}</strong><small>P ${fmt(r.protein,1)} · C ${fmt(r.carbs,1)} · F ${fmt(r.fat,1)} g</small>`:num(r.kcal_burned_est)!==null?fmt(r.kcal_burned_est)+' kcal':''}</div></div>${(r.nutrition_notes||r.kcal_estimation_notes)?type==='workouts'?`<details class="estimate-note"><summary>Cách tính &amp; giả định</summary><p class="form-note">${esc(r.kcal_estimation_notes)}</p></details>`:`<p class="form-note estimate-note">${esc(r.nutrition_notes)}</p>`:''}${r._warnings?.length?`<p class="form-note estimate-warning">${esc(r._warnings.join(' '))}</p>`:''}`).join('')}${type==='meals'?'<p class="form-note">— là chưa biết, không phải 0. Số liệu thư viện là cho khẩu phần đã chọn.</p>':''}</div>`;}
  function parseCompose(){
    rememberCompose();scopeGuard(ctx.scope);
    if(ctx.type==='meals'){
      ctx.preview=parseMeals(ctx.food||'',{date:ctx.date,meal:ctx.meal,foods:library.length?library:DEFAULT_FOODS,servings:ctx.amount??1,unit:ctx.unit});
    }else{
      const row=compactWorkout(ctx,{date:ctx.date}),weight=workoutWeight(getState().data.WebProfile,ctx.date);
      ctx.preview=weight?estimateWorkoutBatch([row],{weight,exercises:exerciseLib()}):[row];
    }
    drawCompose();
  }
  async function saveCompose(){
    if(!ctx.preview)return;rememberCompose();scopeGuard(ctx.scope);if(!writable())return;
    // Input changes remove preview, so these stable IDs also make retries safe.
    const rows=ctx.preview,repo=getState().repo,savedScope=ctx.scope;let phase='journal';busy=true;lock(true);const saveButton=dialog.querySelector('[data-quick="save"]');if(saveButton)saveButton.textContent=getState().mode==='firebase'?'Đang lưu lên '+(getState().repo?.backendName||'máy chủ')+'…':'Đang lưu trên thiết bị…';
    try{
      if(ctx.type==='workouts'){const fresh=await repo.load();ensureWorkoutDay(active(fresh.WebWorkouts),rows);const weight=workoutWeight(fresh.WebProfile,ctx.date);if(weight){const calculated=estimateWorkoutBatch(rows,{weight,exercises:exerciseLib(fresh)});rows.splice(0,rows.length,...calculated);}}
      if(ctx.type==='meals'&&ctx.photos.length){phase='photo';const target=rows[ctx.photoTarget||0];if(!target||target.skipped)throw Error('Chọn món có tên để gắn ảnh.');for(const p of ctx.photos){if(p.meal_id!=='pending'&&p.meal_id!==target.id)p.id=uid();p.meal_id=target.id;await repo.savePhoto(p);}target.photo_ids=ctx.photos.map(p=>p.id);}
      phase='journal';scopeGuard(savedScope);await repo.saveMany(table(ctx.type),rows);schedulePersistCompose.cancel();drafts.delete(ctx.scope+ctx.type);try{sessionStorage.removeItem(draftKey(ctx.type));}catch{}
      const type=ctx.type,message=saveMessage(rows.length);ctx=null;dialog.close();toast(message);try{await reload();render();}catch(e){toast(message+' · Chưa tải lại được: '+e.message,true);}if(!['eat','gym'].includes(location.hash.slice(1)))location.hash=type==='meals'?'eat':'gym';
    }catch(e){e.operation=phase;throw e;}finally{busy=false;lock(false);if(ctx?.preview){const b=dialog.querySelector('[data-quick="save"]');if(b)b.textContent='Lưu '+ctx.preview.length+' mục';}}
  }
  function lock(locked){dialog.querySelectorAll('button,input,select,textarea').forEach(x=>x.disabled=locked);}
  const requestKey=kind=>'gymbro.estimate.'+scope()+'.'+kind;
  function storeRequest(q){try{sessionStorage.setItem(requestKey(q.kind),JSON.stringify(q));}catch{throw Error('Không giữ được prompt trong phiên này. Giải phóng bộ nhớ trình duyệt rồi thử lại.');}}
  function persistEstimateDraft(){
    if(readOnly()||!estimate?.q||estimate.scope!==scope())return;
    try{sessionStorage.setItem(requestKey(estimate.type)+'.result',JSON.stringify({request_id:estimate.q.request_id,text:estimate.text}));}catch{}
  }
  const schedulePersistEstimate=debounce(persistEstimateDraft,300);
  function rememberEstimate(){schedulePersistEstimate.cancel();persistEstimateDraft();}
  function photoLabel(photo,q=estimate.q){const i=q.items.findIndex(x=>x.id===photo.meal_id);return {n:i+1,label:`Món ${i+1} · ${q.items[i]?.record.food||''}`.trim(),name:`mon${i+1}_anh${(q.items[i]?.record.photo_ids?.indexOf(photo.id)??0)+1}.jpg`};}
  async function estimatePhotoFile(photo){const l=photoLabel(photo);try{return await labeledPhotoFile(photo,l.label,l.name);}catch{return new File([photoFile(photo)],l.name,{type:'image/jpeg'});}}
  const missingPhotoNote=n=>`${n} ảnh không còn tải được. Ảnh được giữ 7 ngày rồi tự xoá; ảnh chụp trước khi có đồng bộ ảnh chỉ nằm trên máy đã chụp. AI vẫn ước tính được từ mô tả món.`;
  async function loadEstimatePhotos(e,repo){const ids=e.q.items.flatMap(x=>x.record.photo_ids||[]);const results=await Promise.allSettled(ids.map(id=>repo.getPhoto(id)));const photos=[],missing=results.filter(r=>r.status!=='fulfilled').length;for(const r of results)if(r.status==='fulfilled')photos.push(r.value);const prev=estimate;estimate=e;const files=await Promise.all(photos.map(estimatePhotoFile));estimate=prev;return {photos,files,photoError:missing?missingPhotoNote(missing):''};}
  async function blobToDataUrl(blob){
    if(typeof FileReader!=='undefined'){
      return new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result||''));
        reader.onerror=()=>reject(Error('Không đọc được dữ liệu ảnh.'));
        reader.readAsDataURL(blob);
      });
    }
    const bytes=new Uint8Array(await blob.arrayBuffer());
    let bin='';
    for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i]);
    return `data:${blob.type||'image/jpeg'};base64,${btoa(bin)}`;
  }
  async function estimateImagesForGroq(e){
    if(!e.photos.length)return [];
    if(e.photos.length===1)return [await blobToDataUrl(e.files[0])];
    const items=e.photos.map(p=>({photo:p,label:photoLabel(p,e.q).label}));
    return [await blobToDataUrl(await collageBlob(items,'image/jpeg'))];
  }
  const readStorage=()=>{try{return globalThis.localStorage;}catch{return null;}};
  const markHelpSeen=()=>{helpSeenInSession=true;try{readStorage()?.setItem?.(ESTIMATE_HELP_KEY,'1');}catch{}};
  function startDemo(){
    stopDemo();
    const stage=dialog.querySelector('.demo-stage');
    if(!stage||stage.isConnected===false||ctx?.view!=='estimate-help'||!dialog.open)return;
    let lastScene=0;
    const alive=()=>{
      if(ctx?.view!=='estimate-help'||!dialog.open||!stage||stage.isConnected===false){stopDemo();return false;}
      return true;
    };
    const syncScene=n=>{
      if(!alive())return;
      const step=DEMO_STEPS[n-1]||DEMO_STEPS[0];
      if(stage.dataset){
        if(lastScene===n){delete stage.dataset.scene;void stage.offsetWidth;}
        stage.dataset.scene=String(n);
      }
      lastScene=n;
      stage.setAttribute?.('aria-label',`Minh họa bước ${n} trên ${DEMO_STEPS.length}: ${step.caption}`);
      const caption=dialog.querySelector('.demo-caption');
      if(caption)caption.innerHTML=`<strong>Bước ${n}/${DEMO_STEPS.length}</strong> · ${esc(step.caption)}`;
      dialog.querySelectorAll('.demo-dot').forEach(dot=>{
        const on=Number(dot.dataset.step)===n;
        dot.classList?.toggle('active',on);
        if(on)dot.setAttribute('aria-current','step');
        else dot.removeAttribute('aria-current');
      });
      dialog.querySelector('[data-quick="start-estimate"],[data-quick="estimate-back"]')?.classList?.remove('demo-cta-highlight');
    };
    const syncState=st=>{
      if(!alive())return;
      stage.classList?.toggle('is-paused',!st.playing&&!st.completed);
      const toggle=dialog.querySelector('.demo-toggle');
      if(!toggle)return;
      toggle.setAttribute('aria-label',st.playing?'Tạm dừng':'Phát tiếp');
      toggle.setAttribute('aria-pressed',String(!st.playing));
      toggle.innerHTML=st.playing?PAUSE_SVG:PLAY_SVG;
    };
    const highlightCta=()=>{
      if(!alive())return;
      dialog.querySelector('[data-quick="start-estimate"],[data-quick="estimate-back"]')?.classList?.add('demo-cta-highlight');
    };
    demoPlayer=createDemoPlayer({reducedMotion:prefersReducedMotion(),onScene:syncScene,onState:syncState,onComplete:highlightCta});
    demoPlayer.play();
  }
  function showEstimateHelp({from='start',onlyId=null}={}){
    ctx={view:'estimate-help',from,onlyId};
    const share=canShareFiles(),copyImg=canCopyImages(),both=share===copyImg;
    const step2=['<p>Mở <strong>cuộc trò chuyện mới</strong> trong app AI (ChatGPT, Claude, Gemini…).</p>',share||both?'<p><strong>Điện thoại (có ảnh):</strong> bấm <strong>Chia sẻ ảnh + prompt</strong> rồi chọn app AI (không chọn <em>Sao chép</em>).</p>':'',copyImg||both?'<p><strong>Máy tính (có ảnh):</strong> bấm <strong>Copy ảnh ghép</strong> và dán vào ô chat, rồi bấm <strong>Copy prompt</strong> và dán tiếp.</p>':'','<p><strong>Không có ảnh:</strong> chỉ cần bấm <strong>Copy prompt</strong> rồi dán vào ô chat.</p>'].join('');
    const steps=[['Bấm Tạo prompt','<p>GymBro gom các món ăn còn thiếu số liệu (kèm ảnh món nếu có) thành một câu hỏi sẵn.</p>'],['Gửi sang app AI của bạn',step2],['Copy câu trả lời của AI','<p>Đợi AI trả lời xong hoàn toàn, rồi bấm nút copy dưới câu trả lời.</p>'],['Dán &amp; áp dụng kết quả','<p>Quay lại GymBro, bấm <strong>Dán &amp; đọc kết quả</strong>, kiểm tra xem trước rồi bấm <strong>Áp dụng kết quả</strong>.</p>']];
    const flow=`<div class="help-flow" aria-label="Quy trình"><span class="help-flow-node">${icon('food')}<span>GymBro</span></span><span class="help-flow-arrow" aria-hidden="true">${icon('arrow')}</span><span class="help-flow-node accent">${icon('fire')}<span>App AI</span></span><span class="help-flow-arrow" aria-hidden="true">${icon('arrow')}</span><span class="help-flow-node ok">${icon('check')}<span>GymBro</span></span></div>`;
    const list=`<ol class="help-steps">${steps.map(([t,b],i)=>`<li class="help-step"><span class="help-step-num" aria-hidden="true">${i+1}</span><div class="help-step-body"><strong class="help-step-title">${t}</strong>${b}</div></li>`).join('')}</ol>`;
    const tips='<div class="help-tips"><strong>Mẹo nhỏ</strong><ul><li>Ảnh rõ kèm khối lượng (vd: 200g) giúp ước tính chính xác hơn.</li><li>Kết quả là ước tính, bạn vẫn sửa tay được sau khi áp dụng.</li><li>Chỉ những món còn thiếu kcal hoặc P/C/F mới được gửi.</li></ul></div>';
    const demo=`<div class="demo-wrap"><div class="demo-stage" data-scene="1" role="img" aria-label="Minh họa bước 1 trên ${DEMO_STEPS.length}: ${esc(DEMO_STEPS[0].caption)}"><div class="demo-scene" data-for="1" aria-hidden="true"><div class="demo-card"><div class="demo-card-head"><span>GymBro · Bữa trưa</span><span class="demo-pill">1 ảnh</span></div><div class="demo-meal-row"><strong>Phở bò</strong><span> · chưa có kcal</span></div><span class="demo-btn primary demo-s1-btn">Tạo prompt</span></div><div class="demo-chip ok demo-s1-chip">${CHECK_SVG}<span>Prompt + 1 ảnh đã sẵn sàng</span></div><span class="demo-tap demo-tap-1"></span></div><div class="demo-scene" data-for="2" aria-hidden="true"><div class="demo-card"><div class="demo-card-head"><span>1. Gửi sang AI</span></div><div class="demo-btn-row"><span class="demo-btn primary demo-s2-btn">${COPY_SVG}<span>Copy prompt</span></span><span class="demo-btn">Chia sẻ</span></div></div><div class="demo-toast demo-s2-toast">${CHECK_SVG}<span>Đã copy</span></div><span class="demo-tap demo-tap-2"></span></div><div class="demo-scene" data-for="3" aria-hidden="true"><div class="demo-chat"><div class="demo-chat-head">${CHAT_SVG}<span>App AI của bạn</span></div><div class="demo-chat-body"><div class="demo-bubble user"><span class="demo-photo-thumb">${PHOTO_SVG}</span><span>Ước tính kcal cho các món…</span></div><div class="demo-typing"><i></i><i></i><i></i></div><div class="demo-bubble ai"><code>{"m":[[1,510,24,45,26]]}</code><span class="demo-copy-badge">${COPY_SVG}</span></div></div></div><span class="demo-tap demo-tap-3"></span></div><div class="demo-scene" data-for="4" aria-hidden="true"><div class="demo-card"><div class="demo-card-head"><span>2. Dán kết quả</span></div><span class="demo-btn demo-s4-paste">Dán &amp; đọc kết quả</span><div class="demo-preview-row"><strong>Phở bò</strong><span> · 510 kcal · P24 C45 F26</span></div><div class="demo-s4-foot"><span class="demo-btn primary demo-s4-apply">Áp dụng</span><span class="demo-done-badge">${CHECK_SVG}<span>Đã cập nhật</span></span></div></div><span class="demo-tap demo-tap-4"></span></div></div><p class="demo-caption" aria-live="polite"><strong>Bước 1/${DEMO_STEPS.length}</strong> · ${esc(DEMO_STEPS[0].caption)}</p><div class="demo-controls"><div class="demo-dots" role="group" aria-label="Các bước minh họa">${DEMO_STEPS.map((s,i)=>`<button type="button" class="demo-dot${i===0?' active':''}" data-quick="demo-step" data-step="${s.step}" aria-label="Bước ${s.step}: ${esc(s.label)}"${i===0?' aria-current="step"':''}></button>`).join('')}</div><div class="demo-actions"><button type="button" class="demo-control-btn demo-toggle" data-quick="demo-toggle" aria-label="Tạm dừng" aria-pressed="false">${PAUSE_SVG}</button><button type="button" class="demo-control-btn demo-replay" data-quick="demo-replay">${icon('refresh')}<span>Xem lại</span></button></div></div></div>`;
    const details=`<details class="help-text-details"><summary>Xem hướng dẫn dạng chữ</summary><div class="help-text-body">${flow}${list}${tips}</div></details>`;
    const actions=`<div class="form-actions">${from==='estimate'?btn('Quay lại','estimate-back','primary'):btn('Bắt đầu ước tính','start-estimate','primary')}</div>`;
    frame('Cách dùng Ước tính bằng AI',`${demo}${details}${actions}`,'',true);
    startDemo();
  }
  async function openEstimate(type,onlyId=null,opts={}){
    if(readOnly()||!writable())return;rememberCompose();schedulePersistEstimate.flush();const s=getState(),rows=active(s.data[table(type)]).filter(r=>r.date===s.date&&(type==='meals'?needsMealEstimate(r):r.kind!=='rest')&&(!onlyId||r.id===onlyId));
    if(!rows.length){toast(type==='meals'?'Không có món cần ước tính: các món đã đủ kcal và P/C/F, hoặc ngày này chưa có món.':'Lưu nhật ký trước khi xuất prompt.');return;}
    if(type==='meals'&&!opts.skipHelp&&!helpSeenInSession&&shouldAutoShowHelp(readStorage())){markHelpSeen();return showEstimateHelp({from:'start',onlyId});}
    let old=null;try{old=JSON.parse(sessionStorage.getItem(requestKey(type))||'null');}catch{}
    estimate={type,scope:scope(),date:s.date,rows,photos:[],files:[],q:(type!=='meals'||old?.missingOnly===true)&&old?.date===s.date&&old?.scope===scope()&&old.items?.length===rows.length&&old.items.every(x=>rows.some(r=>r.id===x.id))?old:null,text:'',result:null,sessionMinutes:old?.sessionMinutes??'',photoError:'',groqExercises:new Map(),groqMode:false,groqNote:''};
    try{const saved=JSON.parse(sessionStorage.getItem(requestKey(type)+'.result')||'null');if(estimate.q&&saved?.request_id===estimate.q.request_id)estimate.text=String(saved.text||'');}catch{}
    ctx={view:'estimate'};drawEstimate();
    if(estimate.q&&type==='meals'){const e=estimate,loaded=await loadEstimatePhotos(e,s.repo);if(estimate!==e||!['estimate','estimate-help'].includes(ctx?.view)||!dialog.open)return;Object.assign(e,loaded);drawEstimate();}
  }
  function exerciseOverrides(e){
    const overrides=new Map();
    if(!e?.groqExercises)return overrides;
    for(const [id,entry] of e.groqExercises)if(entry?.result)overrides.set(id,{...entry.result,source:'groq'});
    return overrides;
  }
  function renderUnknownExercises(){
    if(!canGroqExercise()||estimate?.type!=='workouts'||!estimate?.groqMode)return '';
    if(estimate.groqNote)return `<p class="form-note groq-workout-note" role="status">${esc(estimate.groqNote)}</p>`;
    const lib=exerciseLib(),unknown=estimate.rows.filter(r=>isUnknownExercise(r,lib));
    if(!unknown.length)return '';
    const anyLoading=[...(estimate.groqExercises?.values()||[])].some(x=>x?.loading);
    const items=unknown.map(row=>{
      const st=estimate.groqExercises?.get(row.id);
      const controlHtml=st?.loading
        ?`<span class="unknown-exercise-status" role="status"><span class="btn-spinner" aria-hidden="true"></span><span>Đang ước tính…</span></span>`
        :st?.error
          ?`<button type="button" class="button small" data-quick="estimate-exercise-groq" data-id="${esc(row.id)}"${anyLoading?' disabled':''}>Thử lại</button>`
          :anyLoading&&!st?.result
            ?`<span class="unknown-exercise-status subtle">Đang chờ…</span>`
            :'';
      const resultHtml=st?.result?`<div class="unknown-exercise-result"><p class="unknown-exercise-meta"><strong>${esc(KINDS[st.result.kind]||st.result.kind)}</strong> · ${fmt(st.result.met,1)} MET${st.result.kind!=='cardio'&&num(st.result.minutes_per_set)!==null?` · ${fmt(st.result.minutes_per_set,1)} phút/set`:''}</p>${st.result.note?`<p class="form-note unknown-exercise-note">${esc(st.result.note)}</p>`:''}<label class="checkbox-label unknown-exercise-save"><input type="checkbox" data-exercise-save="${esc(row.id)}" ${st.saveToLibrary?'checked':''}>Thêm vào danh sách bài tập để dùng lại</label></div>`:'';
      const errHtml=st?.error?`<p class="form-error unknown-exercise-error" role="alert">${esc(st.error)}</p>`:'';
      return `<div class="unknown-exercise-item"><div class="unknown-exercise-head"><div><strong>${esc(row.exercise)}</strong><small>${esc(KINDS[row.kind]||row.kind)}</small></div>${controlHtml}</div>${errHtml}${resultHtml}</div>`;
    }).join('');
    return `<section class="unknown-exercises" aria-label="Bài chưa có trong danh sách"><p class="section-label">Bài chưa có trong danh sách</p>${items}</section>`;
  }
  function drawEstimate(){
    // While the tutorial is open, async results only update the estimate object; 'Quay lại' redraws it.
    if(ctx?.view==='estimate-help')return;
    if(estimate.type==='workouts'){
      const prompt=estimate.q?`<div class="page-tools">${btn('Tạo lại prompt','generate-prompt')}${btn('Copy prompt','copy-prompt')}</div><details class="prompt-details"><summary>Xem prompt</summary><textarea id="prompt-text" readonly rows="8">${esc(requestPrompt(estimate.q))}</textarea></details>`:btn('Tạo prompt','generate-prompt');
      frame('Tính kcal tập luyện',`<p class="form-note">${dateLabel(estimate.date,true)} · ${estimate.rows.length} mục. Dùng cách tính GAS legacy ngay trong app, không cần AI.</p><p class="form-note">Thiếu thời gian bài tạ: dùng giả định tập + nghỉ theo từng set. Thời gian giả định chỉ phục vụ tính kcal, không ghi thành phút tập thực tế. Mức trợ lực không được xem là tạ nâng.</p>${field('Tổng phút buổi tập (không bắt buộc, gồm cả nghỉ)','session-minutes',estimate.sessionMinutes,'number','inputmode="numeric" min="1" max="1440"')}${renderUnknownExercises()}${btn('Tính kcal ngay','calculate-workout','primary')}${estimate.result?preview(estimate.result,'workouts')+btn('Áp dụng kết quả','apply-estimate','primary'):''}<details class="exchange-steps"><summary>Tinh chỉnh bằng AI (tùy chọn)</summary><p class="form-note">Prompt có sẵn baseline và giả định. Không cần nhập phút để estimate bài tạ.</p>${prompt}<div class="estimate-paste">${btn('Dán & đọc kết quả','paste-estimate','primary')}<label class="field">Hoặc dán JSON AI trả về vào đây<textarea id="estimate-output" rows="5" spellcheck="false" autocapitalize="off" autocorrect="off">${esc(estimate.text)}</textarea></label>${btn('Đọc kết quả','parse-estimate')}</div></details>`);
      return;
    }
    if(estimate.groqLoading){
      frame('Ước tính bữa ăn',`<div class="estimate-intro"><p class="form-note">${dateLabel(estimate.date,true)} · ${estimate.rows.length} món còn thiếu số liệu · Món đã đủ kcal và P/C/F được bỏ qua.</p></div><div class="groq-estimate-status" role="status" aria-live="polite"><span class="btn-spinner" aria-hidden="true"></span><span>Đang ước tính bằng Groq… Vui lòng đợi trong giây lát.</span></div>`);
      return;
    }
    frame('Ước tính bữa ăn',`<div class="estimate-intro"><p class="form-note">${dateLabel(estimate.date,true)} · ${estimate.rows.length} món còn thiếu số liệu · Món đã đủ kcal và P/C/F được bỏ qua.</p><button type="button" class="text-button" data-quick="estimate-help" data-from="estimate">Xem hướng dẫn</button></div><div class="exchange-steps"><strong>1. Gửi sang AI</strong><div class="page-tools">${btn(estimate.q?'Tạo lại prompt':'Tạo prompt','generate-prompt',estimate.q?'':'primary')}</div>${estimate.q?`<ol class="estimate-steps"><li><span>Copy prompt rồi dán vào một cuộc trò chuyện mới trong app AI (ChatGPT, Claude, Gemini…).</span>${btn('Copy prompt','copy-prompt','primary')}</li><li><span>${estimate.photos.length?`Đính kèm ${estimate.photos.length} ảnh. Mỗi ảnh đã được in nhãn "Món N" để AI ghép đúng món.${canShareFiles()?' Trên điện thoại: bấm Chia sẻ ảnh + prompt rồi chọn thẳng app AI (ChatGPT, Claude…), đừng chọn Sao chép (Sao chép chỉ giữ được ảnh).':canCopyImages()?' Trên máy tính: bấm Copy ảnh ghép rồi dán vào app AI, sau đó bấm Copy prompt và dán tiếp.':''}`:'Không có ảnh để đính kèm; AI sẽ ước tính từ mô tả.'}</span>${estimate.photos.length?`<span class="page-tools">${canShareFiles()?btn('Chia sẻ ảnh + prompt','share-estimate','primary'):''}${canCopyImages()?btn('Copy ảnh ghép','copy-all',canShareFiles()?'':'primary'):''}</span><details class="prompt-details"><summary>Từng ảnh riêng</summary><span class="page-tools">${canCopyImages()?estimate.photos.map((p,i)=>btn('Copy ảnh món '+photoLabel(p).n,'copy-photo','',`data-index="${i}"`)).join(''):''}${estimate.photos.map((p,i)=>btn('Tải ảnh món '+photoLabel(p).n,'download-photo','text-button',`data-index="${i}"`)).join('')}</span></details>`:''}</li><li><span>Gửi. Khi AI trả lời xong, bấm nút copy dưới câu trả lời rồi bấm Dán &amp; đọc kết quả ở bước 2.</span></li></ol>${estimate.photos.length?`<div class="photo-strip">${estimate.photos.map(p=>`<figure><img src="${p.data_url}" alt="Ảnh ${esc(photoLabel(p).label)}"><figcaption>${esc(photoLabel(p).label)}</figcaption></figure>`).join('')}</div>`:''}${estimate.photoError?`<p class="form-note">${esc(estimate.photoError)}</p>`:''}<details class="prompt-details"><summary>Xem prompt · ${requestPrompt(estimate.q).length.toLocaleString('vi-VN')} ký tự</summary><textarea id="prompt-text" readonly rows="8">${esc(requestPrompt(estimate.q))}</textarea></details>`:''}</div><div class="exchange-steps"><div class="estimate-paste"><strong>2. Dán kết quả</strong><p class="form-note">Copy câu trả lời của AI rồi bấm <strong>Dán &amp; đọc kết quả</strong>, không cần mở bàn phím. Dán cả câu trả lời cũng được; app tự lấy khối JSON ở cuối.</p>${btn('Dán & đọc kết quả','paste-estimate','primary')}<label class="field"><span class="sr-only">JSON kết quả</span><textarea id="estimate-output" rows="5" spellcheck="false" autocapitalize="off" autocorrect="off" placeholder='{"r":"mã prompt","m":[[1,510,24,45,26]]}'>${esc(estimate.text)}</textarea></label><div class="page-tools">${btn('Đọc kết quả','parse-estimate')}<label class="button upload-label">Nhập file JSON<input class="sr-only" type="file" id="estimate-result-file" accept=".json,.txt,application/json,text/plain"></label></div></div>${estimate.result?preview(estimate.result,'meals')+btn('Áp dụng kết quả','apply-estimate','primary'):''}</div>`);
  }
  async function generatePrompt(){
    const e=estimate;scopeGuard(e.scope);e.sessionMinutes=$('#session-minutes')?.value||'';const minutes=e.sessionMinutes===''?null:Number(e.sessionMinutes);if(minutes!==null&&(!Number.isFinite(minutes)||minutes<=0||minutes>1440))throw Error('Thời lượng từ 1 đến 1440 phút.');
    const fresh=await getState().repo.load();scopeGuard(e.scope);let rows=e.rows.map(r=>fresh[table(e.type)].find(x=>x.id===r.id)).filter(r=>r&&!r.deleted);
    if(rows.length!==e.rows.length)throw Error('Nhật ký đã thay đổi. Đóng và mở lại ước tính.');
    if(e.type==='meals')rows=rows.filter(needsMealEstimate);
    if(!rows.length){e.q=null;e.result=null;sessionStorage.removeItem(requestKey(e.type));sessionStorage.removeItem(requestKey(e.type)+'.result');dialog.close();toast('Các món đã đủ kcal và P/C/F. Không cần ước tính.');return;}
    e.rows=rows;e.q=makeRequest(e.type,e.date,rows,{scope:e.scope,weight:workoutWeight(fresh.WebProfile,e.date),sessionMinutes:minutes,missingOnly:e.type==='meals'});e.photos=[];e.files=[];e.result=null;e.text='';e.photoError='';
    if(e.type==='meals')Object.assign(e,await loadEstimatePhotos(e,getState().repo));
    scopeGuard(e.scope);storeRequest(e.q);rememberEstimate();drawEstimate();
  }
  async function calculateWorkout(){
    const e=estimate;scopeGuard(e.scope);e.sessionMinutes=$('#session-minutes')?.value??e.sessionMinutes??'';
    const fresh=await getState().repo.load();scopeGuard(e.scope);const rows=e.rows.map(r=>fresh.WebWorkouts.find(x=>x.id===r.id&&!x.deleted));if(rows.some(r=>!r))throw Error('Nhật ký đã thay đổi. Đóng và mở lại.');
    e.q=makeRequest('workouts',e.date,rows,{scope:e.scope,weight:workoutWeight(fresh.WebProfile,e.date),sessionMinutes:e.sessionMinutes,method:'local'});
    const calculated=estimateWorkoutBatch(rows,{weight:e.q.weight,sessionMinutes:e.q.sessionMinutes,overwrite:true,exercises:exerciseLib(fresh),overrides:exerciseOverrides(e)});
    e.text=JSON.stringify({app:'GymBro',version:1,request_id:e.q.request_id,date:e.date,kind:'workouts',items:calculated.map(r=>({id:r.id,kcal_burned:num(r.kcal_burned_est),notes:r.kcal_estimation_notes}))});
    e.result=parseEstimate(e.text,e.q,rows,e.scope);storeRequest(e.q);rememberEstimate();drawEstimate();
  }
  async function runGroqExercise(e,row,{recalculate=true}={}){
    const id=row.id,prev=e.groqExercises.get(id);
    if(prev?.loading)return;
    e.sessionMinutes=$('#session-minutes')?.value??e.sessionMinutes??'';
    e.groqExercises.set(id,{loading:true,result:prev?.result||null,saveToLibrary:prev?.saveToLibrary??true,error:''});
    drawEstimate();
    try{
      const result=await getState().repo.estimateExerciseWithGroq({name:row.exercise,kind:row.kind,notes:row.notes||''});
      if(estimate!==e||!dialog.open)return;
      scopeGuard(e.scope);
      e.groqExercises.set(id,{loading:false,result,saveToLibrary:true,error:''});
      if(recalculate){
        try{await calculateWorkout();}catch(calcErr){if(estimate===e&&dialog.open){drawEstimate();error(calcErr);}}
      }else{
        drawEstimate();
      }
    }catch(err){
      if(estimate!==e||!dialog.open)return;
      const msg=quotaMessage(err)||err.message||String(err);
      e.groqExercises.set(id,{loading:false,result:prev?.result||null,saveToLibrary:prev?.saveToLibrary??true,error:msg});
      drawEstimate();
    }
  }
  async function estimateExerciseWithGroq(id){
    if(!canGroqExercise()||estimate?.type!=='workouts'||!estimate?.groqMode)return;
    const e=estimate,row=e.rows.find(r=>r.id===id);
    if(!row)return;
    return runGroqExercise(e,row,{recalculate:true});
  }
  async function openWorkoutEstimateWithGroq(){
    if(readOnly()||!writable()||!canGroqExercise())return;
    rememberCompose();schedulePersistEstimate.flush();
    const s=getState(),rows=active(s.data.WebWorkouts).filter(r=>r.date===s.date&&r.kind!=='rest');
    if(!rows.length){toast('Lưu nhật ký trước khi xuất prompt.');return;}
    let old=null;try{old=JSON.parse(sessionStorage.getItem(requestKey('workouts'))||'null');}catch{}
    const e={type:'workouts',scope:scope(),date:s.date,rows,photos:[],files:[],q:old?.date===s.date&&old?.scope===scope()&&old.items?.length===rows.length&&old.items.every(x=>rows.some(r=>r.id===x.id))?old:null,text:'',result:null,sessionMinutes:old?.sessionMinutes??'',photoError:'',groqExercises:new Map(),groqMode:true,groqNote:''};
    estimate=e;ctx={view:'estimate'};
    const lib=exerciseLib(),unknown=e.rows.filter(r=>isUnknownExercise(r,lib));
    if(!unknown.length){
      e.groqNote='Tất cả bài đã có trong danh sách, không cần Groq.';
      drawEstimate();
      try{await calculateWorkout();}catch(calcErr){if(estimate===e&&dialog.open){drawEstimate();error(calcErr);}}
      return;
    }
    drawEstimate();
    for(const row of unknown){
      if(estimate!==e||!dialog.open)return;
      await runGroqExercise(e,row,{recalculate:false});
    }
    if(estimate!==e||!dialog.open)return;
    try{await calculateWorkout();}catch(calcErr){if(estimate===e&&dialog.open){drawEstimate();error(calcErr);}}
  }
  async function openEstimateWithGroq(){
    if(readOnly()||!writable())return;
    const s=getState();
    if(typeof s.repo?.estimateMealsWithGroq!=='function')return;
    rememberCompose();schedulePersistEstimate.flush();
    const initialRows=active(s.data.WebMeals).filter(r=>r.date===s.date&&needsMealEstimate(r));
    if(!initialRows.length){toast('Không có món cần ước tính: các món đã đủ kcal và P/C/F, hoặc ngày này chưa có món.');return;}
    const e={type:'meals',scope:scope(),date:s.date,rows:initialRows,photos:[],files:[],q:null,text:'',result:null,sessionMinutes:'',photoError:'',groqLoading:true};
    estimate=e;ctx={view:'estimate'};drawEstimate();
    try{
      const fresh=await getState().repo.load();
      if(estimate!==e||!dialog.open)return;
      scopeGuard(e.scope);
      let rows=e.rows.map(r=>fresh.WebMeals.find(x=>x.id===r.id)).filter(r=>r&&!r.deleted);
      if(rows.length!==e.rows.length)throw Error('Nhật ký đã thay đổi. Đóng và mở lại ước tính.');
      rows=rows.filter(needsMealEstimate);
      if(!rows.length){e.q=null;e.result=null;e.groqLoading=false;sessionStorage.removeItem(requestKey('meals'));sessionStorage.removeItem(requestKey('meals')+'.result');dialog.close();toast('Các món đã đủ kcal và P/C/F. Không cần ước tính.');return;}
      e.rows=rows;
      e.q=makeRequest('meals',e.date,rows,{scope:e.scope,weight:workoutWeight(fresh.WebProfile,e.date),sessionMinutes:null,missingOnly:true});
      e.photos=[];e.files=[];e.result=null;e.text='';e.photoError='';
      Object.assign(e,await loadEstimatePhotos(e,getState().repo));
      if(estimate!==e||!dialog.open)return;
      scopeGuard(e.scope);
      storeRequest(e.q);rememberEstimate();
      const prompt=requestPrompt(e.q);
      const images=await estimateImagesForGroq(e);
      if(estimate!==e||!dialog.open)return;
      scopeGuard(e.scope);
      const rawText=await getState().repo.estimateMealsWithGroq({prompt,images});
      if(estimate!==e||!dialog.open)return;
      scopeGuard(e.scope);
      e.text=rawText;e.result=null;e.groqLoading=false;
      rememberEstimate();
      drawEstimate();
      await parseOutput();
    }catch(err){
      if(estimate!==e||!dialog.open)return;
      e.groqLoading=false;
      drawEstimate();
      error(err);
    }
  }
  async function parseOutput(){
    const e=estimate,output=$('#estimate-output');if(output)e.text=output.value;rememberEstimate();scopeGuard(e.scope);const data=await getState().repo.load();scopeGuard(e.scope);e.result=parseEstimate(e.text,e.q,data[table(e.type)],e.scope);drawEstimate();
    // Show what was read: the preview can sit below the fold on a phone, and an identical re-read looks like nothing happened.
    if(estimate===e&&e.result){dialog.querySelector('.parse-preview')?.scrollIntoView({block:'nearest',behavior:'smooth'});toast(`Đã đọc kết quả cho ${e.result.length} món. Kiểm tra rồi bấm Áp dụng.`);}
  }
  // A paste into the result box replaces what was there (one AI answer at a time; appending breaks
  // the JSON) and is read at once, so pasting from the iOS menu works like the paste button.
  async function pasteResult(text){
    const box=$('#estimate-output');if(!box||!estimate)return;
    box.value=text;estimate.text=text;estimate.result=null;rememberEstimate();box.blur();
    return parseOutput();
  }
  async function applyOutput(){
    const e=estimate;scopeGuard(e.scope);if(!writable()||!e.result)return;const repo=getState().repo;busy=true;lock(true);
    try{
      const data=await repo.load();
      const records=parseEstimate(e.text,e.q,data[table(e.type)],scope());
      if(e.type==='workouts'&&e.groqExercises?.size&&typeof repo.saveExercise==='function'){
        const existingKeys=new Set();
        for(const ex of exerciseLib(data)){
          const k=exerciseKey(ex.name);if(k)existingKeys.add(k);
          for(const alias of ex.aliases||[]){const ak=exerciseKey(alias);if(ak)existingKeys.add(ak);}
        }
        const now=new Date().toISOString();
        for(const [rowId,entry] of e.groqExercises){
          if(!entry?.result||!entry.saveToLibrary)continue;
          const row=e.rows.find(r=>r.id===rowId);
          const name=String(row?.exercise||'').trim();
          const key=exerciseKey(name);
          if(!key||existingKeys.has(key))continue;
          const {kind,group,met,minutes_per_set,note}=entry.result;
          await repo.saveExercise({id:uid(),name:name.slice(0,120),aliases:[],kind,group,met,minutes_per_set:kind==='cardio'?'':minutes_per_set,source:'groq',source_note:String(note||'').trim().slice(0,500),updated_at:now});
          existingKeys.add(key);
        }
      }
      await repo.saveMany(table(e.type),records);schedulePersistEstimate.cancel();sessionStorage.removeItem(requestKey(e.type));sessionStorage.removeItem(requestKey(e.type)+'.result');e.q=null;e.result=null;dialog.close();await reload();render();toast('Đã cập nhật '+records.length+' mục.');
    }finally{busy=false;lock(false);}
  }
  async function showLibrary(){
    if(readOnly()||!writable())return;
    const repo=getState().repo;
    rememberCompose();await foods();
    if(getState().repo!==repo||readOnly())return;
    ctx={view:'library',scope:scope()};
    frame('Món quen',`<p class="form-note">Số liệu cho một khẩu phần. Bạn có thể sửa theo nhãn đúng sản phẩm; những log cũ giữ nguyên.</p>${btn('Thêm món','new-food','primary')}${(library.length?library:DEFAULT_FOODS).map(f=>`<div class="library-row"><div><strong>${esc(f.name)}</strong><small>${esc(f.serving_label)}${f.serving_g?' · '+f.serving_g+' g':''} · ${f.source==='label'?'Theo nhãn / thông tin đã cung cấp':'Tham khảo'}</small><small>${fmt(f.kcal)} kcal · P ${fmt(f.protein,1)} · C ${fmt(f.carbs,1)} · F ${fmt(f.fat,1)}</small></div>${btn('Sửa','edit-food','',`data-id="${esc(f.id)}"`)}</div>`).join('')}<div class="page-tools">${btn('Lưu các món mẫu vào tài khoản','seed-foods')}${btn('Quay lại ghi ăn','back-meals')}</div>`);
  }
  function editFood(id){
    const f=library.find(x=>x.id===id)||(id?(DEFAULT_FOODS.find(x=>x.id===id)):null)||{id:uid(),name:'',aliases:[],serving_label:'khẩu phần',serving_g:null,kcal:null,protein:null,carbs:null,fat:null,source:'label',source_note:'',source_url:''};ctx={view:'food',food:f,scope:scope()};
    frame('Thông tin món',`${field('Tên món','food-name',f.name)}${field('Một khẩu phần là','food-serving',f.serving_label,'text','placeholder="Ví dụ: 1 scoop, 1 hộp"')}<div class="field-row">${field('Gram / khẩu phần (nếu biết)','food-grams',f.serving_g??'','number','inputmode="decimal" min="0.1" step="0.1"')}${select('Nguồn','food-source',{label:'Nhãn sản phẩm',estimate:'Tham khảo / ước tính',manual:'Tự nhập'},f.source)}</div><div class="field-row">${[['kcal','Kcal'],['protein','Protein (g)'],['carbs','Carbs (g)'],['fat','Fat (g)']].map(([k,v])=>field(v,'food-'+k,f[k]??'','number','inputmode="decimal" min="0" step="0.1"')).join('')}</div>${field('Tên gọi khác, cách nhau bằng dấu phẩy','food-aliases',f.aliases.join(', '))}<label class="field">Ghi chú nguồn<textarea id="food-note" rows="2">${esc(f.source_note)}</textarea></label><p class="form-note">Để trống số chưa biết. Không dùng 0 để thay số chưa xác nhận.</p><div class="form-actions">${btn('Quay lại','library')}${btn('Lưu món','save-food','primary')}</div>`);
  }
  async function saveFood(){scopeGuard(ctx.scope);const f={...ctx.food,name:$('#food-name').value.trim(),serving_label:$('#food-serving').value.trim(),aliases:$('#food-aliases').value.split(',').map(x=>x.trim()).filter(Boolean),source:$('#food-source').value,source_note:$('#food-note').value.trim(),updated_at:new Date().toISOString()};for(const k of ['kcal','protein','carbs','fat'])f[k]=$('#food-'+k).value===''?null:Number($('#food-'+k).value);f.serving_g=$('#food-grams').value===''?null:Number($('#food-grams').value);validateFood(f);await getState().repo.saveFood(f);toast('Đã lưu món vào thư viện.');await showLibrary();}
  async function showPhotos(id){
    if(readOnly()||!writable())return;const s=getState(),r=s.data.WebMeals.find(r=>r.id===id&&!r.deleted);if(!r)throw Error('Không tìm thấy món ăn.');ctx={view:'photos',scope:scope(),record:r,photos:[],pendingPhotos:pendingPhotoDrafts.get(scope()+':'+id)||[]};frame('Ảnh · '+esc(r.food),'<p>Đang tải ảnh…</p>');const results=await Promise.allSettled((r.photo_ids||[]).map(id=>s.repo.getPhoto(id)));if(ctx?.view!=='photos'||ctx?.record?.id!==id)return;ctx.photos=results.filter(x=>x.status==='fulfilled').map(x=>x.value);const failed=results.find(x=>x.status==='rejected'&&!['photo/expired','photo/not-found'].includes(x.reason?.code));if(!failed)ctx.record={...ctx.record,photo_ids:ctx.photos.map(p=>p.id)};drawPhotos();if(failed)error(failed.reason);
  }
  function drawPhotos(){frame('Ảnh · '+esc(ctx.record.food),`${!ctx.photos.length&&!ctx.pendingPhotos?.length?'<p class="form-note">Chưa có ảnh hoặc ảnh cũ đã hết hạn lưu 7 ngày.</p>':''}<div class="photo-strip large">${ctx.photos.map((p,i)=>`<figure><img src="${p.data_url}" alt="Ảnh ${i+1} của ${esc(ctx.record.food)}">${btn('Tải ảnh','download-entry-photo','',`data-index="${i}"`)}${btn('Bỏ ảnh','unlink-photo','',`data-index="${i}"`)}</figure>`).join('')}</div>${ctx.pendingPhotos?.length?`<section class="pending-photos"><p class="form-note">${ctx.pendingPhotos.length} ảnh đang chờ lưu lên máy chủ. Ảnh được giữ trong tab này; chưa tải lại trang.</p><div class="photo-strip">${ctx.pendingPhotos.map(p=>`<figure><img src="${p.data_url}" alt="Ảnh chờ tải lên"></figure>`).join('')}</div>${btn('Thử lại tải ảnh','retry-photos','primary')}${btn('Bỏ ảnh chờ','discard-pending-photos','text-button')}</section>`:''}<div class="photo-tools"><label class="button upload-label">${icon('plus')}Thêm ảnh<input class="sr-only" type="file" id="existing-photo" accept="image/*" multiple></label><label class="button upload-label">${icon('camera')}Chụp ảnh<input class="sr-only" type="file" id="existing-camera" accept="image/*" capture="environment"></label></div><p class="form-note">Ảnh chỉ giữ 7 ngày rồi tự xóa. Nhật ký và macro vẫn giữ nguyên. Tối đa 3 ảnh nén/món.</p>`);}
  async function flushExistingPhotos(target){
    scopeGuard(target.scope);const repo=getState().repo,photos=[...target.pendingPhotos];
    if(!photos.length)return;
    for(const p of photos)await repo.savePhoto(p);
    scopeGuard(target.scope);
    const r={...target.record,photo_ids:[...new Set([...(target.record.photo_ids||[]),...photos.map(p=>p.id)])],updated_at:new Date().toISOString(),_originalUpdatedAt:target.record.updated_at};
    await repo.saveMany('WebMeals',[r]);
    target.record={...r,_revision:r.updated_at};target.photos.push(...photos);target.pendingPhotos=[];pendingPhotoDrafts.delete(target.scope+':'+r.id);
    if(ctx===target&&dialog.open)drawPhotos();toast('Đã lưu ảnh.');
    try{await reload();render();}catch(e){toast('Đã lưu ảnh, nhưng chưa làm mới được nhật ký: '+e.message,true);}
  }
  async function addPhotos(files){
    if(readOnly())return;
    const isExisting=ctx.view==='photos',target=ctx,expected=ctx.scope;rememberCompose();if(!files?.length)return;
    const existing=[...(ctx.photos||[]),...(ctx.pendingPhotos||[])];if(existing.length+files.length>3)throw Error('Tối đa 3 ảnh cho mỗi món.');busy=true;lock(true);
    try{const photos=await Promise.all([...files].map(file=>compressPhoto(file,isExisting?target.record.id:'pending')));scopeGuard(expected);if(ctx!==target)throw Error('Màn hình đã thay đổi. Thêm ảnh lại.');
      if(isExisting){target.pendingPhotos=[...(target.pendingPhotos||[]),...photos];pendingPhotoDrafts.set(target.scope+':'+target.record.id,target.pendingPhotos);await flushExistingPhotos(target);}
      else{ctx.photos.push(...photos);drawCompose();}
    }catch(e){if(isExisting&&ctx===target&&dialog.open)drawPhotos();e.operation='photo';throw e;}finally{busy=false;lock(false);}
  }
  async function action(el){
    const a=el.dataset.quick;if(ctx?.view==='estimate'&&$('#estimate-output'))estimate.text=$('#estimate-output').value;if(busy&&a!=='close')return;
    if(a==='close')return close();
    if(a==='discard-pending-photos'&&ctx?.view==='photos'){ctx.pendingPhotos=[];pendingPhotoDrafts.delete(ctx.scope+':'+ctx.record.id);return drawPhotos();}
    if(a==='retry-photos'&&ctx?.view==='photos'){
      const target=ctx;busy=true;lock(true);
      try{await flushExistingPhotos(target);}catch(e){if(ctx===target&&dialog.open)drawPhotos();e.operation='photo';throw e;}finally{busy=false;lock(false);}return;
    }
    if(a==='parse')return parseCompose();if(a==='save')return saveCompose();
    if(a==='detailed'){
      const type=ctx.type;rememberCompose();
      let fields=ctx.preview?.[0];
      if(!fields){if(type==='meals')fields={food:ctx.food||'',portion:ctx.amount+(ctx.unit==='serving'?' × ':' ')+unitLabel()};else{fields={exercise:ctx.exercise||'',kind:ctx.kind,duration_min:ctx.duration,sets_json:JSON.stringify(Array.from({length:Math.min(50,Math.max(1,Number(ctx.count)||3))},()=>({weight_kg:ctx.kg,reps:ctx.reps})))};fields=applyWalkingSettings(fields,ctx);}}
      dialog.close();return env.openDetailed(table(type),null,{...fields,date:ctx.date,meal:ctx.meal});
    }
    if(a==='insert-food'){rememberCompose();const f=(library.length?library:DEFAULT_FOODS).find(f=>f.id===el.dataset.id);ctx.food=f.name;ctx.amount=1;ctx.unit='serving';ctx.preview=null;return drawCompose();}
    if(a==='insert-exercise'){
      if(ctx?.view!=='compose'||ctx.type!=='workouts')return;
      rememberCompose();const choices=currentChoices(),choice=choices.find(x=>x.key===el.dataset.exercise);
      if(!choice)return;
      const groups=exerciseGroups(choices),shown=groups.find(g=>g.name===ctx.muscle)||groups[0];
      if(!shown.choices.includes(choice))ctx.muscle=choiceGroup(choice);
      Object.assign(ctx,exerciseForm(choice),{method:'form',preview:null,incline:'',speed:''});drawCompose();
      $('#exercise-picker .exercise-row[aria-pressed="true"]')?.focus({preventScroll:true});return;
    }
    if(a==='muscle-group'){
      if(ctx?.view!=='compose'||ctx.type!=='workouts')return;
      syncComposeFields();ctx.muscle=el.dataset.group;refreshPicker();
      $('#exercise-picker .muscle-group[aria-pressed="true"]')?.focus({preventScroll:true});return;
    }
    if(a==='remove-photo'){rememberCompose();ctx.photos.splice(Number(el.dataset.index),1);return drawCompose();}
    if(a==='calculate-workout')return calculateWorkout();if(a==='generate-prompt')return generatePrompt();
    if(a==='copy-all'){
      // Chrome's clipboard holds one image, so every photo goes into one labelled collage.
      // The prompt is copied separately with Copy prompt. The blob is a pending promise so the
      // click's permission is kept.
      if(!estimate.q)throw Error('Tạo prompt trước.');const items=estimate.photos.map(p=>({photo:p,label:photoLabel(p).label}));
      const image=items.length===1?labeledPhotoBlob(items[0].photo,items[0].label,'image/png'):collageBlob(items);
      try{await navigator.clipboard.write([new ClipboardItem({'image/png':image})]);}
      catch{throw Error('Trình duyệt không cho copy ảnh. Dùng Tải ảnh rồi kéo vào app AI.');}
      return toast('Đã copy ảnh ghép. Dán vào app AI bằng Ctrl+V (⌘V), rồi bấm Copy prompt và dán tiếp.');
    }
    if(a==='copy-photo'){
      // ClipboardItem gets a pending blob synchronously so Safari keeps the click's permission.
      const photo=estimate.photos[Number(el.dataset.index)],l=photoLabel(photo);
      await navigator.clipboard.write([new ClipboardItem({'image/png':labeledPhotoBlob(photo,l.label,'image/png')})]).catch(()=>{throw Error('Trình duyệt không cho copy ảnh. Dùng Tải ảnh rồi kéo vào app AI.');});
      return toast(`Đã copy ảnh món ${l.n}. Dán vào app AI bằng Ctrl+V (⌘V trên Mac).`);
    }
    if(a==='copy-prompt'){if(!estimate.q)throw Error('Tạo prompt trước.');await copyText(requestPrompt(estimate.q));return toast(estimate.photos.length?'Đã copy prompt. Tiếp theo đính kèm ảnh ở bước 1.2.':'Đã copy prompt. Dán vào app AI rồi gửi.');}
    // Reading the clipboard avoids focusing the textarea, so no keyboard opens and the sheet stays put.
    if(a==='paste-estimate'){let text='';try{text=await navigator.clipboard.readText();}catch{}
      if(!text.trim())return toast('Không đọc được nội dung đã copy. Chạm giữ ô kết quả bên dưới rồi chọn Dán, app sẽ tự đọc.',true);
      return pasteResult(text);}
    if(a==='parse-estimate')return parseOutput();if(a==='apply-estimate')return applyOutput();
    if(a==='download-photo'){const i=Number(el.dataset.index);return downloadFile(estimate.files?.[i]||await estimatePhotoFile(estimate.photos[i]));}
    if(a==='share-estimate'){
      // The prompt travels inside the share. Copying it beforehand is undone as soon as the share
      // sheet's own Copy action (or the target app) puts the photos on the clipboard.
      if(!estimate.q)throw Error('Tạo prompt trước.');const text=requestPrompt(estimate.q),files=estimate.files||[],both={text,files};
      let ok=false;try{ok=!navigator.canShare||navigator.canShare(both);}catch{}
      try{await navigator.share(ok?both:{files});}catch(e){if(e.name!=='AbortError')throw Error('Không chia sẻ được. Bấm Copy prompt, rồi Tải ảnh và đính kèm trong app AI.');return;}
      return toast(ok?'Đã gửi ảnh kèm prompt. Nếu ô chat chỉ có ảnh, quay lại bấm Copy prompt rồi dán.':'Trình duyệt chỉ chia sẻ được ảnh. Quay lại bấm Copy prompt rồi dán vào ô chat.');
    }
    if(a==='library')return showLibrary();if(a==='new-food')return editFood();if(a==='edit-food')return editFood(el.dataset.id);if(a==='save-food')return saveFood();if(a==='back-meals')return open('meals');
    if(a==='seed-foods'){scopeGuard(ctx.scope);await foods(true);toast('Đã lưu món mẫu; giữ nguyên món bạn đã sửa.');return showLibrary();}
    if(a==='download-entry-photo')return downloadFile(photoFile(ctx.photos[Number(el.dataset.index)]));
    if(a==='unlink-photo'){scopeGuard(ctx.scope);const id=ctx.photos[Number(el.dataset.index)].id,r={...ctx.record,photo_ids:ctx.record.photo_ids.filter(x=>x!==id),updated_at:new Date().toISOString(),_originalUpdatedAt:ctx.record.updated_at};await getState().repo.saveMany('WebMeals',[r]);await reload();render();ctx.record=getState().data.WebMeals.find(x=>x.id===r.id);ctx.photos=ctx.photos.filter(p=>p.id!==id);return drawPhotos();}
    if(a==='estimate-meals'||a==='estimate-workouts')return openEstimate(a==='estimate-meals'?'meals':'workouts',el.dataset.id||null);
    if(a==='estimate-meals-groq')return openEstimateWithGroq();
    if(a==='estimate-workouts-groq')return openWorkoutEstimateWithGroq();
    if(a==='estimate-exercise-groq')return estimateExerciseWithGroq(el.dataset.id);
    if(a==='demo-step'){demoPlayer?.goTo(Number(el.dataset.step));return;}
    if(a==='demo-toggle'){if(demoPlayer)demoPlayer.state().playing?demoPlayer.pause():demoPlayer.play();return;}
    if(a==='demo-replay'){demoPlayer?.replay();return;}
    if(a==='estimate-help')return showEstimateHelp({from:el.dataset.from==='estimate'&&estimate?'estimate':'start'});
    if(a==='estimate-back'){if(estimate){ctx={view:'estimate'};return drawEstimate();}return openEstimate('meals',null,{skipHelp:true});}
    if(a==='start-estimate'){markHelpSeen();await openEstimate('meals',ctx?.onlyId||null,{skipHelp:true});if(ctx?.view==='estimate-help')close();return;}
    if(a==='entry-photos')return showPhotos(el.dataset.id);
  }
  const trigger=el=>{if(busy||readOnly())return;return Promise.resolve(action(el)).catch(error);};
  document.addEventListener('click',e=>{const el=e.target.closest('[data-quick]');if(el){e.preventDefault();trigger(el);}});
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  function flushDrafts(){schedulePersistCompose.flush();schedulePersistEstimate.flush();}
  function reset(){
    stopDemo();schedulePersistCompose.cancel();schedulePersistEstimate.cancel();
    ctx=null;estimate=null;library=[];
    dialog.close();dialog.innerHTML='';
  }
  dialog.addEventListener('close',()=>{stopDemo();flushDrafts();});
  globalThis.addEventListener?.('pagehide',flushDrafts);
  dialog.addEventListener('paste',e=>{
    if(readOnly()||e.target.id!=='estimate-output'||ctx?.view!=='estimate'||busy)return;
    const text=e.clipboardData?.getData('text/plain')||e.clipboardData?.getData('text')||'';if(!text.trim())return;
    e.preventDefault();Promise.resolve(pasteResult(text)).catch(error);
  });
  dialog.addEventListener('input',e=>{
    if(readOnly())return;
    if(ctx?.view==='compose'){syncComposeFields();schedulePersistCompose();if(['compact-food','compact-exercise'].includes(e.target.id))renderNameSuggestions(e.target.id);if(['compact-exercise','quick-date'].includes(e.target.id))refreshPicker();if(e.target.id==='compact-food')syncUnits();if(!['photo-target'].includes(e.target.id)){ctx.preview=null;const preview=$('#quick-preview');if(preview)preview.innerHTML='';dialog.querySelector('[data-quick="save"]')?.remove();}}
    if(e.target.id==='estimate-output'){estimate.text=e.target.value;schedulePersistEstimate();estimate.result=null;dialog.querySelector('[data-quick="apply-estimate"]')?.remove();}
    if(e.target.id==='session-minutes'&&estimate?.q){estimate.sessionMinutes=e.target.value;estimate.q=null;estimate.result=null;drawEstimate();}
  });
  dialog.addEventListener('change',e=>{if(readOnly())return;if(e.target.dataset?.exerciseSave&&estimate?.type==='workouts'){const entry=estimate.groqExercises?.get(e.target.dataset.exerciseSave);if(entry)entry.saveToLibrary=Boolean(e.target.checked);return;}if(e.target.id==='estimate-result-file'){const file=e.target.files?.[0];if(!file)return;if(file.size>200000)return error(Error('File kết quả tối đa 200 KB.'));const target=estimate;file.text().then(text=>{if(estimate!==target||ctx?.view!=='estimate')return;estimate.text=text;estimate.result=null;dialog.querySelector('[data-quick="apply-estimate"]')?.remove();$('#estimate-output').value=text;rememberEstimate();return parseOutput();}).catch(error);return;}if(['meal-photo','meal-camera','existing-photo','existing-camera'].includes(e.target.id)){const files=[...(e.target.files||[])];e.target.value='';addPhotos(files).catch(error);}if(e.target.id==='compact-exercise'&&ctx?.view==='compose'&&ctx.type==='workouts'){
    rememberCompose();const key=exerciseKey(ctx.exercise),choice=exerciseChoices(getState().data.WebWorkouts,ctx.date,exerciseLib()).find(x=>x.key===key);
    if(choice){
      const prevKind=ctx.kind,prevWalk=prevKind==='cardio'&&isWalking(ctx.exercise);
      Object.assign(ctx,exerciseForm(choice),{preview:null,incline:'',speed:''});
      const nextWalk=ctx.kind==='cardio'&&isWalking(ctx.exercise);
      if(ctx.kind===prevKind&&prevWalk===nextWalk){
        for(const k of ['count','reps','kg','duration','incline','speed']){const el=$('#compact-'+k);if(el)el.value=ctx[k]??'';}
        const p=$('#quick-preview');if(p)p.innerHTML='';dialog.querySelector('[data-quick="save"]')?.remove();
      }else drawCompose();
    }else if(isWalking(ctx.exercise)&&ctx.kind!=='cardio'){ctx.kind='cardio';ctx.preview=null;drawCompose();}
  }if(e.target.id==='compact-kind'){rememberCompose();drawCompose();}});
  function purgeMemoryPhotos(){
    if(busy)return;
    if(ctx?.view==='compose')rememberCompose();
    for(const [key,photos] of pendingPhotoDrafts){const fresh=forgetExpiredPhotos(photos);if(fresh.length)pendingPhotoDrafts.set(key,fresh);else pendingPhotoDrafts.delete(key);}
    let redraw=false;
    if(ctx?.view==='photos'&&ctx.pendingPhotos)ctx.pendingPhotos=forgetExpiredPhotos(ctx.pendingPhotos);
    for(const draft of new Set([...drafts.values(),ctx,estimate])){
      if(!draft?.photos)continue;const fresh=forgetExpiredPhotos(draft.photos);
      if(fresh.length!==draft.photos.length){draft.photos=fresh;if(draft.preview)draft.preview=null;if(draft===ctx||draft===estimate)redraw=true;}
    }
    if(!redraw||!dialog.open)return;
    if(ctx?.view==='compose')drawCompose();else if(ctx?.view==='photos'){ctx.record={...ctx.record,photo_ids:ctx.photos.map(p=>p.id)};drawPhotos();}else if(ctx?.view==='estimate'){estimate.text=$('#estimate-output')?.value??estimate.text;drawEstimate();}
  }
  const cleanup=()=>{purgeMemoryPhotos();purgeLocalPhotoCache().catch(()=>{});};
  cleanup();setInterval(cleanup,60*1000);document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDrafts();else cleanup();});
  return {open,openEstimate,openEstimateWithGroq,openWorkoutEstimateWithGroq,showLibrary,showPhotos,trigger,reset};
}
