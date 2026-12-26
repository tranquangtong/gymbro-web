import {createResumeRetry} from './data/resume-retry.js';
import {withTimeout,TRANSIENT} from './data/timeout.js';
import {installDialogViewport} from './ui/dialog-viewport.js';
import {walkingSettings,applyWalkingSettings,isWalking} from './core/walking.js';
import {estimateWorkoutBatch,recalculateLegacyWorkouts,workoutWeight} from './core/workout-kcal.js';
import {DASHBOARD_DAYS,macroProgress,energyDays,dashboardDay,chooseDashboardDate,chartEndDate,renderMacroDials,renderEnergyChart,renderEnergyChartCompact,updateCompactChartSelection,renderWorkoutInsight,previousSessionIndex,focusEnergyChart,energyHero,renderEnergyHero} from './ui/dashboard.js';
import {notesForDate,notesForTarget,upcomingNotes,renderDayNotesCard,renderUpcomingNotesCard,renderLogNotes,renderTrainerClientsMenu,renderTrainerClientsNav,renderAdminUsersList,formatClientLoadProgress,renderClientLoadOverlay} from './ui/roles-ui.js';
import {notesSeenKey,readNotesSeen,writeNotesSeen,isNoteUnread,countUnreadNotes,unreadNoteIds,latestNoteTimestamp,groupClientNotes,formatBadgeCount,canEnterToSend,trainerComposerHint,shouldSubmitOnEnter,renderNotesFabButton,renderTrainerNotesHistory,renderTrainerNotesPanel,renderClientNotesPanel} from './ui/notes-fab.js';
import {isProfileSkipped,markProfileSkipped,clearProfileSkip,canChooseOwnRole,canSwitchOwnRoleInSettings,resolveOnboardingStep,defaultOnboardingRole,roleSwitchConfirmCopy,PROFILE_DEMO_STEPS,PAUSE_SVG,PLAY_SVG,createOnboardingDemoPlayer,renderRoleStep,renderProfileStep,renderProfileReminder,renderSettingsRoleCard} from './ui/onboarding.js';
import {accessStage,SESSION_MS,sessionValid,verifySession,profileDetails,profileComplete,validatePersonalProfile,estimateEnergy,estimateMacroTargets,suggestMacroGoal,currentNutritionTargets} from './data/access.js';
import {startupMode,saveMessage,rememberRepoMode,updateLocalPending,loadCurrentData,createLiveSync,transferLocalData} from './data/sync.js';
import './data/local-extras.js';
import {createLazyLoader,debounce} from './ui/lazy.js';
import {MEALS,KINDS,exerciseKey,SCHEMAS,today,shiftDate,dateLabel,num,active,setsOf,isValidLogDate,norm,nutrition,workoutSummary,latestProfile,uid,emptyData,LocalRepository,validateRecord} from './core/core.js';
import {createRepository,backendName,BACKEND} from './data/backend.js';
import {firebaseService,loginGoogle,logoutFirebase,firebaseError,isAdmin} from './data/firebase.js';
import {cleanRecord,validateBundle,validateArchive} from './core/migration.js';
import {watchForUpdates} from './ui/update-check.js';
import {readSnapshot,writeSnapshot,clearSnapshot} from './data/snapshot.js';
import {rememberAccount,listAccounts,forgetAccount} from './data/accounts.js';
import {renderAccountMenu,renderRememberedAccountsCard} from './ui/account-menu.js';
import {canViewCoachPlan,renderCoachPlanPage} from './ui/coach-plan.js';
import {autoDayType,coachDayGroups,coachDays,repeatCoachWorkouts} from './ui/coach-days.js';
import {createBootTiming} from './ui/boot-timing.js';
import {inAppBrowser,platformOf,externalOpenUrl} from './ui/inapp.js';
const boot=createBootTiming();
const quickModLoader=createLazyLoader(()=>import('./ui/quick-ui.js'));
const calendarLoader=createLazyLoader(()=>import('./ui/calendar.js'));
const firebaseUiLoader=createLazyLoader(()=>import('./ui/firebase-ui.js'));
const migrateLoader=createLazyLoader(()=>import('./data/migrate-cloudflare.js'));
let quickInstance=null,quickInit=null,lastDashboardChart=null,lastCalendar=null,chartFocusFrame=0;
function getQuick(){
  if(quickInstance)return Promise.resolve(quickInstance);
  if(!quickInit)quickInit=quickModLoader.load().then(({createQuickUI})=>{
    quickInstance=createQuickUI({getState:()=>state,esc,fmt,icon,toast,writable,reload:load,render,openDetailed:openEditor,saveMessage:count=>saveMessage(state,count)});
    $('#quick-dialog')?.addEventListener('close',()=>resumeRetry.closed());
    return quickInstance;
  }).catch(err=>{quickInit=null;throw err;});
  return quickInit;
}
const paths={user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',logout:'<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/>',dashboard:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',food:'<path d="M4 3v6c0 3 6 3 6 0V3M7 3v18M19 21V3c-5 0-5 10 0 10"/>',gym:'<path d="M7 8v8M3 10v4M17 8v8M21 10v4M7 12h10M5 6v12M19 6v12"/>',history:'<path d="M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2"/>',settings:'<path d="M9 3h6l1 4 4 1v8l-4 1-1 4H9l-1-4-4-1V8l4-1z"/><circle cx="12" cy="12" r="3"/>',plus:'<path d="M12 5v14M5 12h14"/>',arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 10h18"/>',refresh:'<path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5"/>',fire:'<path d="M12 3c1 5-5 6-5 10 0 2 1 3 2 3 0-3 3-3 3-6 5 3 6 8 2 11 9-1 10-12-2-18z"/>',protein:'<path d="m9 3 6 3v6l-6 3-6-3V6zM15 12l6 3v6l-6 3-6-3v-6"/>',scale:'<rect x="3" y="4" width="18" height="17" rx="4"/><path d="M7 8a6 6 0 0 1 10 0M12 7l2 3"/>',chart:'<path d="M4 3v17h17M7 15l5-6 4 3 5-7"/>',check:'<path d="m5 12 4 4L19 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',edit:'<path d="m16 3 5 5-12 12-6 1 1-6zM13 6l5 5"/>',trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',leaf:'<path d="M20 3C9 2 1 9 6 17s17 2 14-14zM4 21 16 9"/>',camera:'<rect x="3" y="6" width="18" height="15" rx="3"/><path d="m8 6 2-3h4l2 3"/><circle cx="12" cy="13" r="4"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',cloud:'<path d="M7 18a5 5 0 1 1 0-10 6 6 0 0 1 11-1 5.5 5.5 0 1 1 0 11M12 11v10m-3-3 3 3 3-3"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v13h5"/>',moon:'<path d="M20 14A8 8 0 0 1 10 4a9 9 0 1 0 10 10z"/>',more:'<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',chevron:'<path d="m6 9 6 6 6-6"/>',left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',up:'<path d="M12 19V5m-5 5 5-5 5 5"/>',comment:'<path d="M21 12a8 8 0 0 1-11.7 7L4 20l1.1-4.8A8 8 0 1 1 21 12z"/>'};
const icon=(name)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.info}</svg>`;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,d=0)=>num(v)===null?'—':Number(v).toLocaleString('vi-VN',{maximumFractionDigits:d});
const $=s=>document.querySelector(s);
const nav=[['dashboard','dashboard','Hôm nay'],['eat','food','Ăn uống'],['gym','gym','Tập luyện'],['history','history','Nhật ký'],['archive','history','Tư liệu'],['settings','settings','Thêm']];
const STORE='gymbro.v1.preferences';
let preferences={};try{preferences=JSON.parse(localStorage.getItem(STORE)||'{}');}catch{}
const state={mode:startupMode(preferences),data:emptyData(),repo:null,connected:false,dashboardDate:null,date:today(),calWeek:null,historySelectedDate:null,historyFrom:shiftDate(today(),-6),historyTo:today(),historyType:'all',historyOpen:new Set(),historyTouched:new Set(),search:'',exercise:'',busy:false,connectionError:'',initialized:false,authRestoring:true,localPending:0,accountProfile:{},trainerClients:[],trainerClientsLoaded:false,trainerClientsLoading:false,trainerClientsOpen:false,viewingClient:null,openingOwner:null,adminLoaded:false,onboardingStep:null,onboardingRole:null,switchingAccount:null};
const isReadOnly=()=>Boolean(state.repo?.readOnly);
const isTrainer=()=>Boolean(state.repo?.isTrainer);
const canUseTrainerClients=()=>Boolean(state.connected&&isTrainer()&&typeof state.repo?.listClients==='function');
const canWriteNotes=()=>Boolean(state.connected&&typeof state.repo?.saveNote==='function'&&state.repo.s.auth.currentUser?.uid===state.repo.uid&&((state.repo.isTrainer&&state.repo.readOnly)||(isAdmin(state.repo.s.auth.currentUser)&&state.repo.ownerUid!==state.repo.uid)));
const canEditNote=note=>Boolean(canWriteNotes()&&note?.author_uid===state.repo?.uid);
// Phones get a chart that fits the card; re-render when crossing the breakpoint (rotation, resize).
const phoneChart=matchMedia('(max-width:620px)');phoneChart.addEventListener?.('change',()=>render());
// Save the signed-in account's data shortly after it changes, for an instant next start.
let persistTimer=null;
function schedulePersist(){
  clearTimeout(persistTimer);
  const repo=state.repo;
  if(state.mode!=='firebase'||!state.connected||!state.initialized||!repo||repo.ownerUid!==repo.uid||repo.readOnly)return;
  persistTimer=setTimeout(()=>{if(state.connected&&state.initialized&&state.repo===repo&&repo.s.auth.currentUser?.uid===repo.uid)writeSnapshot(localStorage,{uid:repo.uid,sessionExpiresAt:repo.s.sessionExpiresAt,data:state.data,user:accountUser()});},1500);
}
let expiryTimer=null;let toastTimer,editorContext=null,noteContext=null,localError='',authVersion=0,authWatch=null,accountFlow=false,switchingFrom=null;let pendingImport=null;let adminUsers=[];let bannerHtml='';let onboardingDemoPlayer=null,onboardingRoleError='',skippedProfileUid=null;
let notesFabOpen=false,notesFabDraft='',notesFabComposing=false,notesFabUnreadIds=new Set(),notesFabSeenMemory=new Map();
let notesFabFocusFrame=0,noteJump=null,highlightTimer=0,highlightFrame=0;
function toast(message,error=false){clearTimeout(toastTimer);$('#toast').className='toast'+(error?' error':'');$('#toast').textContent=message;toastTimer=setTimeout(()=>{$('#toast').textContent='';$('#toast').className='';},6500);}
function clientLoadHost(){
  let el=$('#client-load-ui');
  if(!el){
    el=document.createElement('div');
    el.id='client-load-ui';
    el.className='client-load-ui';
    document.body.append(el);
  }
  return el;
}
function startClientLoad(uid,label){
  const token={uid,label:label||uid};
  state.openingOwner=token;
  clientLoadHost().innerHTML=renderClientLoadOverlay({label:token.label,progress:null,esc});
  return token;
}
function updateClientLoad(token,progress){
  if(state.openingOwner!==token)return;
  const host=$('#client-load-ui');
  if(!host)return;
  const p=formatClientLoadProgress(progress);
  const bar=host.querySelector('.load-top-bar'),fill=host.querySelector('.load-top-bar-fill'),meta=host.querySelector('.load-status-meta');
  if(bar){
    bar.classList.toggle('determinate',p.determinate);
    bar.classList.toggle('indeterminate',!p.determinate);
    if(p.determinate){
      bar.setAttribute('aria-valuemin','0');
      bar.setAttribute('aria-valuemax','100');
      bar.setAttribute('aria-valuenow',String(p.percent));
    }else{
      bar.removeAttribute('aria-valuemin');
      bar.removeAttribute('aria-valuemax');
      bar.removeAttribute('aria-valuenow');
    }
  }
  if(fill){
    if(p.determinate)fill.style.width=`${p.percent}%`;
    else fill.style.removeProperty('width');
  }
  if(meta){
    meta.textContent=p.text;
    meta.hidden=!p.text;
  }
}
function clearClientLoad(token){
  if(token&&state.openingOwner!==token)return;
  state.openingOwner=null;
  const host=$('#client-load-ui');
  if(host)host.innerHTML='';
}
function coachPlanAllowed(){const repo=state.repo,u=repo?.s?.auth?.currentUser;return canViewCoachPlan({email:u?.email,emailVerified:u?.emailVerified,authUid:u?.uid,uid:repo?.uid,ownerUid:repo?.ownerUid,connected:state.connected&&!isReadOnly(),hasApi:typeof repo?.loadCoachPlan==='function'&&typeof repo?.saveCoachPlan==='function'});}
function route(){if(location.hash==='#coach-plan'&&coachPlanAllowed())return 'coach-plan';if(location.hash==='#admin'&&state.connected&&isAdmin(state.repo?.s.auth.currentUser))return 'admin';return nav.some(n=>n[0]===location.hash.slice(1))?location.hash.slice(1):'dashboard';}
function remember(){try{preferences=rememberRepoMode(localStorage,STORE,preferences,state.mode==='demo'?'local':state.mode);}catch{toast('Không lưu được cài đặt trên thiết bị.',true);}}
function setRepo(mode){if(mode!=='firebase')throw Error('Cần đăng nhập Firebase; không hỗ trợ ghi nhật ký local.');liveSync.stop();resumeRetry.reset();state.retrySession=null;clearTimeout(expiryTimer);state.mode=mode;state.localPending=0;state.connected=false;state.repo=mode==='firebase'?null:new LocalRepository(localStorage,mode==='demo'?'gymbro.v1.demo':'gymbro.v1.local');remember();}
function filtered(table,from,to=from){return active(state.data[table]).filter(r=>r.date>=from&&r.date<=to);}
function button(text,action,cls='',ico='plus',extra=''){return `<button class="button ${cls}" data-action="${action}" ${extra}>${ico?icon(ico):''}${text}</button>`;}
function empty(title,text,action='',actionText=''){return `<div class="empty-state"><div class="empty-icon">${icon('leaf')}</div><h3>${title}</h3><p>${text}</p>${action?button(actionText,action,'primary'):''}</div>`;}
function heading(eyebrow,title,description,tools=''){return `<div class="page-heading"><div>${eyebrow?`<p class="eyebrow">${eyebrow}</p>`:''}<h1>${title}</h1>${description?`<p>${description}</p>`:''}</div>${tools===false?'':tools||`<div class="date-pill">${icon('calendar')}<span>Hôm nay</span>${dateLabel(today())}</div>`}</div>`;}
function floatingLogActions(type='both'){
  return `<div class="floating-log-actions" role="group" aria-label="Thêm nhật ký">${type!=='gym'?button('Thêm món','new-meal','primary floating-log-button','plus','type="button"'):''}${type!=='eat'?button('Thêm bài tập','new-workout','workout-log-button floating-log-button','plus','type="button"'):''}</div>`;
}

function card(title,subtitle,body,tools='',cls=''){return `<section class="card ${cls}"><div class="card-head"><div><h2>${title}</h2>${subtitle?`<p class="card-sub">${subtitle}</p>`:''}</div>${tools}</div>${body}</section>`;}
// Floating account avatar (Google photo or initials in a blue/amber brand ring) and its menu.
let accountHtml='',trainerNavMenuHtml='',phoneTrainerMenuHtml='',trainerClientsPendingFocus='none';
function accountUser(){const u=state.repo?.s.auth.currentUser||state.retrySession?.service.auth.currentUser;if(u)return {name:u.displayName||'',email:u.email||'',photo:u.photoURL||''};return state.cached?.user||null;}
function renderAccount(mode){
  const el=$('#account');if(!el)return;
  const u=switchingFrom?.user||accountUser(),signed=!!(switchingFrom||state.connected||state.cached),open=!!state.accountOpen;
  const currentUid=switchingFrom?.uid||state.repo?.uid||state.retrySession?.service.auth.currentUser?.uid||state.cached?.uid||'';
  const admin=state.connected&&isAdmin(state.repo?.s.auth.currentUser),ro=isReadOnly();
  const html=renderAccountMenu({
    user:u,
    currentUid,
    mode:switchingFrom?'Đang chuyển…':mode,
    signed,
    open,
    admin,
    coachPlan:coachPlanAllowed(),
    readOnly:ro,
    accounts:listAccounts(localStorage),
    switchingUid:state.switchingAccount||'',
    esc,
    icon,
  });
  if(html!==accountHtml){el.innerHTML=html;accountHtml=html;}
}
function closeAccount(){if(state.accountOpen){state.accountOpen=false;renderChrome();}}
function trainerClientsTrigger(){
  return phoneChart.matches?$('#phone-trainer-clients-button'):$('#trainer-clients-button');
}
function trainerClientsMenuEl(){
  return phoneChart.matches?$('#phone-trainer-clients-menu'):$('#trainer-clients-menu');
}
function trainerClientsMenuItems(){
  const menu=trainerClientsMenuEl();
  return menu?[...menu.querySelectorAll('[role="menuitem"]:not(:disabled)')]:[];
}
function focusTrainerClientsMenuItem(target='first'){
  const items=trainerClientsMenuItems();
  if(!items.length)return false;
  (target==='last'?items.at(-1):items[0])?.focus({preventScroll:true});
  return true;
}
function openTrainerClients({focus='none'}={}){
  if(!canUseTrainerClients())return;
  if(state.accountOpen)state.accountOpen=false;
  if(notesFabOpen)closeNotesFab({restoreFocus:false});
  state.trainerClientsOpen=true;
  trainerClientsPendingFocus=focus;
  if(!state.trainerClientsLoaded&&!state.trainerClientsLoading)void loadTrainerClients();
  renderChrome();
}
function closeTrainerClients({restoreFocus=false}={}){
  trainerClientsPendingFocus='none';
  if(!state.trainerClientsOpen)return;
  state.trainerClientsOpen=false;
  renderChrome();
  if(restoreFocus)trainerClientsTrigger()?.focus({preventScroll:true});
}
function syncTrainerClientsHost(host,common,opts,cachedMenuHtml){
  if(!host)return {menuHtml:cachedMenuHtml,hadFocus:false,activeAction:'',activeUid:''};
  if(!common){
    if(host.innerHTML)host.innerHTML='';
    return {menuHtml:'',hadFocus:false,activeAction:'',activeUid:''};
  }
  let trigger=host.querySelector(`#${opts.buttonId}`);
  if(!trigger){
    host.innerHTML=renderTrainerClientsNav({...common,...opts,open:false});
    trigger=host.querySelector(`#${opts.buttonId}`);
    cachedMenuHtml='';
  }
  trigger?.classList.toggle('active',opts.open);
  trigger?.classList.toggle('is-viewing',common.viewingClient);
  trigger?.setAttribute('aria-expanded',String(opts.open));
  const menuEl=host.querySelector(`#${opts.menuId}`);
  if(!opts.open){
    const hadFocus=Boolean(menuEl&&menuEl.contains(document.activeElement));
    menuEl?.remove();
    return {menuHtml:'',hadFocus,activeAction:'',activeUid:''};
  }
  const nextMenuHtml=renderTrainerClientsMenu({...common,menuId:opts.menuId});
  if(menuEl&&nextMenuHtml===cachedMenuHtml){
    return {menuHtml:cachedMenuHtml,hadFocus:false,activeAction:'',activeUid:''};
  }
  const activeEl=document.activeElement;
  const hadFocus=Boolean(menuEl&&menuEl.contains(activeEl));
  const activeAction=hadFocus?(activeEl?.dataset?.action||''):'';
  const activeUid=hadFocus?(activeEl?.dataset?.uid||''):'';
  if(menuEl)menuEl.outerHTML=nextMenuHtml;
  else trigger?.insertAdjacentHTML('afterend',nextMenuHtml);
  return {menuHtml:nextMenuHtml,hadFocus,activeAction,activeUid};
}
function renderTrainerClientsChrome(){
  const enabled=canUseTrainerClients();
  if(!enabled&&state.trainerClientsOpen)state.trainerClientsOpen=false;
  if(!state.trainerClientsOpen)trainerClientsPendingFocus='none';
  const common=enabled?{
    clients:state.trainerClients,
    loading:Boolean(state.trainerClientsLoading),
    currentOwnerUid:state.repo.ownerUid,
    viewingClient:isReadOnly(),
    openingUid:state.openingOwner?.uid||'',
    esc,
    icon,
  }:null;
  const navSync=syncTrainerClientsHost($('#trainer-nav'),common,{
    open:state.trainerClientsOpen&&!phoneChart.matches,
    buttonId:'trainer-clients-button',
    menuId:'trainer-clients-menu',
    triggerClass:'nav-link trainer-nav-trigger',
    textClass:'nav-text',
  },trainerNavMenuHtml);
  trainerNavMenuHtml=navSync.menuHtml;
  const phoneSync=syncTrainerClientsHost($('#phone-trainer-clients'),common,{
    open:state.trainerClientsOpen&&phoneChart.matches,
    buttonId:'phone-trainer-clients-button',
    menuId:'phone-trainer-clients-menu',
    triggerClass:'phone-trainer-trigger',
    textClass:'phone-trainer-label',
  },phoneTrainerMenuHtml);
  phoneTrainerMenuHtml=phoneSync.menuHtml;
  if(!state.trainerClientsOpen||document.querySelector('dialog[open]'))return;
  const trigger=trainerClientsTrigger(),menu=trainerClientsMenuEl(),activeEl=document.activeElement;
  const inControl=Boolean((trigger&&activeEl===trigger)||(menu&&menu.contains(activeEl)));
  const lostFocus=!activeEl||activeEl===document.body||activeEl===document.documentElement;
  const hadMenuFocus=navSync.hadFocus||phoneSync.hadFocus;
  if(trainerClientsPendingFocus!=='none'){
    if(inControl||lostFocus||hadMenuFocus){
      if(!state.trainerClientsLoading){
        const focused=focusTrainerClientsMenuItem(trainerClientsPendingFocus);
        trainerClientsPendingFocus='none';
        if(!focused)trigger?.focus({preventScroll:true});
      }else if(!inControl){
        trigger?.focus({preventScroll:true});
      }
    }else{
      trainerClientsPendingFocus='none';
    }
    return;
  }
  if(hadMenuFocus&&!inControl){
    const activeAction=navSync.hadFocus?navSync.activeAction:phoneSync.activeAction;
    const activeUid=navSync.hadFocus?navSync.activeUid:phoneSync.activeUid;
    const sameItem=menu&&activeAction?[...menu.querySelectorAll('[role="menuitem"]:not(:disabled)')].find(el=>el.dataset.action===activeAction&&(!activeUid||el.dataset.uid===activeUid)):null;
    if(sameItem)sameItem.focus({preventScroll:true});
    else if(!focusTrainerClientsMenuItem('first'))trigger?.focus({preventScroll:true});
  }
}
function renderChrome(){
  // Build the nav links once and only flip the active state afterwards. Replacing them on every
  // render (live-sync ticks right after a save + toast) swallowed taps on phones.
  const navEl=$('#navigation'),visibleNav=nav.filter(n=>n[0]!=='archive'),navKey=visibleNav.map(n=>n[0]).join();
  if(navEl.dataset.key!==navKey){navEl.innerHTML=visibleNav.map(([id,ico,label])=>`<a href="#${id}" class="nav-link" data-route="${id}" title="${label}">${icon(ico)}<span class="nav-text">${label}</span></a>`).join('')+'<div id="trainer-nav" class="trainer-nav"></div>';navEl.dataset.key=navKey;trainerNavMenuHtml='';}
  for(const link of navEl.querySelectorAll('.nav-link[data-route]')){const on=link.dataset.route===route();link.classList.toggle('active',on);if(on)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
  renderTrainerClientsChrome();
  const mode=state.cached&&!state.initialized?(state.connectionError?'Dữ liệu đã lưu · chưa kết nối':'Đang đồng bộ…'):state.mode==='demo'?'Dữ liệu mẫu':state.mode==='local'?'Trên thiết bị':state.connected?(state.initialized?backendName()+' · tự đồng bộ':backendName()+' · chờ kết nối'):state.authRestoring?'Đang khôi phục…':'Chưa đăng nhập';
  renderAccount(mode);
  const banner=$('#storage-banner'),ro=state.connected&&isReadOnly();
  const bannerClass='storage-banner'+(ro?' trainer-banner':'')+(state.mode==='demo'?' demo':'')+(state.connectionError||localError?' error':'');
  let nextBannerHtml='';
  if(ro){
    const clientLabel=state.viewingClient?.email||state.viewingClient?.display_name||state.repo.ownerUid;
    const errLine=localError||state.connectionError;
    nextBannerHtml=`<div class="storage-banner-inner"><span>HLV: đang xem dữ liệu của <strong>${esc(clientLabel)}</strong> · chỉ xem và nhận xét</span>${button('Quay về dữ liệu của tôi','exit-client-view','small','arrow','type="button"')}</div>${errLine?`<div class="storage-banner-error">${esc(errLine)}</div>`:''}`;
  }else if(accessStage(state)!=='login'){
    const bannerText=state.connected&&state.repo?.ownerUid!==state.repo?.uid?'Quản trị: đang xem và sửa dữ liệu UID '+state.repo.ownerUid+'. Vào Quản trị để quay lại tài khoản mình.':localError||state.connectionError||(state.mode==='demo'?'Đang xem dữ liệu minh họa. Các số liệu này không phải nhật ký thật của bạn.':state.mode==='local'?'Lưu trên trình duyệt này · Chưa đồng bộ Firebase. Xuất bản sao để giữ dữ liệu khi đổi thiết bị.':state.connected?(state.localPending?`Có ${state.localPending} log trên thiết bị chưa có trên máy chủ. Vào Thêm → Chuyển log trên thiết bị.`:''):(state.authRestoring||state.cached)?'':'Đăng nhập Google trong Thêm để đồng bộ nhật ký.');
    nextBannerHtml=esc(bannerText);
  }
  if(banner.className!==bannerClass)banner.className=bannerClass;
  if(nextBannerHtml!==bannerHtml){banner.innerHTML=nextBannerHtml;bannerHtml=nextBannerHtml;}
}
async function load(options={}){if(!state.repo){state.data=emptyData();return;}if(await loadCurrentData(state,options)){if(state.mode==='firebase'){if(state.repo.ownerUid===state.repo.uid)state.accountProfile=latestProfile(state.data.WebProfile);state.connectionError='';state.initialized=true;void migrateWorkoutKcal(state.repo);}}}

const workoutKcalFormulaVersion='2.40.2';
const workoutKcalMigrated=new Set(),workoutKcalMigrating=new Set();
async function migrateWorkoutKcal(repo){
  const canMigrate=()=>state.repo===repo&&state.connected&&state.initialized&&!repo.readOnly
    &&repo.s.auth.currentUser?.uid===repo.uid&&sessionValid(repo.s.sessionExpiresAt)&&navigator.onLine!==false;
  if(!canMigrate())return;
  const scope='gymbro.v2.workoutKcalMigrated.'+BACKEND.kind+'.'+repo.ownerUid;
  if(workoutKcalMigrated.has(scope)||workoutKcalMigrating.has(scope))return;
  try{if(localStorage.getItem(scope)===workoutKcalFormulaVersion)return;}catch{}
  const {WebProfile,ExerciseLibrary:exercises=[],WebWorkouts}=state.data;
  const through=today();
  const profiles=active(WebProfile).filter(row=>row.date<=through);
  const weights=profiles.map(row=>num(row.weight_kg));
  const validWeight=weight=>weight>0&&weight<=500;
  if(!weights.some(validWeight))return;
  workoutKcalMigrating.add(scope);
  let saved=false;
  try{
    // D1's regular load only covers recent logs. Page through the workouts without widening the meal window.
    const workouts=repo.page?(await repo.page('WebWorkouts',{to:through})).rows:WebWorkouts.filter(row=>row.date<=through);
    const changed=recalculateLegacyWorkouts(workouts,{profiles,exercises});
    for(let offset=0;offset<changed.length;offset+=100){
      if(!canMigrate())return;
      const batch=changed.slice(offset,offset+100).map(row=>{
        const revision=row._originalUpdatedAt??row._revision??row.updated_at;
        const updated_at=new Date(Math.max(Date.now(),(Date.parse(revision)||0)+1)).toISOString();
        return {...row,_originalUpdatedAt:revision,updated_at};
      });
      await repo.saveMany('WebWorkouts',batch);
      saved=true;
    }
    if(canMigrate()&&weights.every(validWeight)){
      workoutKcalMigrated.add(scope);
      try{localStorage.setItem(scope,workoutKcalFormulaVersion);}catch{}
    }
  }catch(e){
    console.warn('Workout kcal migration will retry after the next load.',e.message);
  }finally{
    try{
      if(saved&&canMigrate()){
        const {WebWorkouts}=await repo.load();
        if(canMigrate()){state.data.WebWorkouts=WebWorkouts;render();}
      }
    }catch(e){
      console.warn('Could not refresh migrated workout kcal.',e.message);
    }finally{
      workoutKcalMigrating.delete(scope);
    }
  }
}
function appLink(){return location.origin+location.pathname;}
// Sign-in screen. Inside an in-app browser (e.g. Zalo) Google sign-in cannot complete, so the
// screen explains how to open GymBro in the real browser instead of offering a broken button.
function loginPage(){
  const note=state.connectionError?`<p class="form-note">${esc(state.connectionError)}</p>`:'';
  const app=inAppBrowser();
  if(app){const ios=platformOf()==='ios',browser=ios?'Safari':'Chrome';
    return `<section class="access-card inapp-card"><p class="eyebrow">GymBro</p><h1>Mở bằng ${browser} để đăng nhập.</h1><p>Bạn đang mở GymBro trong trình duyệt của <strong>${esc(app)}</strong>. Trình duyệt này chặn bước đăng nhập Google, nên cần mở GymBro bằng ${browser}.</p><div class="inapp-actions"><a class="button primary" href="${esc(externalOpenUrl(location.href))}" rel="noopener">${icon('arrow')}Mở bằng ${browser}</a>${button('Sao chép liên kết','copy-link','','copy','type="button"')}</div><ol class="inapp-steps"><li>Nếu nút trên không mở được: bấm <strong>⋯</strong> ở góc trên của ${esc(app)} → <strong>Mở bằng trình duyệt</strong>${ios?' (Safari)':''}.</li><li>Hoặc sao chép liên kết rồi dán vào ${browser}: <code>${esc(appLink())}</code></li><li>Đăng nhập Google trong ${browser}.${ios?' Muốn dùng như app: bấm Chia sẻ → <strong>Thêm vào MH chính</strong>.':''}</li></ol><button type="button" class="text-button" data-action="firebase-login-anyway">Vẫn thử đăng nhập ở đây</button>${note}</section>`;}
  const remembered=renderRememberedAccountsCard({accounts:listAccounts(localStorage),switchingUid:state.switchingAccount||'',esc,icon});
  return `<section class="access-card"><p class="eyebrow">GymBro</p><h1>Nhật ký riêng của bạn.</h1><p>Đăng nhập Google để bắt đầu. Nhật ký được lưu trên máy chủ GymBro theo tài khoản Google của bạn.</p>${button('Đăng nhập bằng Google','firebase-login','primary','cloud',state.switchingAccount?'disabled':'')}${note}${remembered}<p class="form-note">Phiên ứng dụng được giữ tối đa 14 ngày kể từ lần đăng nhập, sau đó cần đăng nhập lại.</p></section>`;}
function stopOnboardingDemo(){onboardingDemoPlayer?.stop();onboardingDemoPlayer=null;}
function profileSkipped(){
  const uid=state.repo?.uid;
  return uid&&(skippedProfileUid===uid||isProfileSkipped(localStorage,uid));
}
function clearOwnProfileSkip(){
  if(!profileSkipped())return;
  skippedProfileUid=null;
  clearProfileSkip(localStorage,state.repo.uid);
}
function startOnboardingDemo(){
  stopOnboardingDemo();
  const stage=$('#main .onboarding-demo-stage');
  if(!stage||$('#editor').open||accessStage(state)!=='profile')return;
  let lastScene=0;
  const alive=()=>{if(!stage||stage.isConnected===false){stopOnboardingDemo();return false;}return true;};
  const syncScene=n=>{
    if(!alive())return;
    const step=PROFILE_DEMO_STEPS[n-1]||PROFILE_DEMO_STEPS[0];
    if(stage.dataset){
      if(lastScene===n){delete stage.dataset.scene;void stage.offsetWidth;}
      stage.dataset.scene=String(n);
    }
    lastScene=n;
    stage.setAttribute('aria-label',`Minh họa bước ${n} trên ${PROFILE_DEMO_STEPS.length}: ${step.caption}`);
    const caption=$('#main .onboarding-demo .demo-caption');
    if(caption)caption.innerHTML=`<strong>Bước ${n}/${PROFILE_DEMO_STEPS.length}</strong> · ${esc(step.caption)}`;
    document.querySelectorAll('#main .onboarding-demo .demo-dot').forEach(dot=>{
      const on=Number(dot.dataset.step)===n;
      dot.classList.toggle('active',on);
      if(on)dot.setAttribute('aria-current','step');
      else dot.removeAttribute('aria-current');
    });
  };
  const syncState=st=>{
    if(!alive())return;
    stage.classList.toggle('is-paused',!st.playing);
    const toggle=$('#main .onboarding-demo .demo-toggle');
    if(!toggle)return;
    toggle.setAttribute('aria-label',st.playing?'Tạm dừng':'Phát tiếp');
    toggle.setAttribute('aria-pressed',String(!st.playing));
    toggle.innerHTML=st.playing?PAUSE_SVG:PLAY_SVG;
  };
  const reduced=Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  onboardingDemoPlayer=createOnboardingDemoPlayer({reducedMotion:reduced,onScene:syncScene,onState:syncState});
  onboardingDemoPlayer.play();
}
function profileGate(){
  const step=resolveOnboardingStep(state.repo,state.onboardingStep);
  if(step===1){
    const selectedRole=defaultOnboardingRole(state.repo,state.onboardingRole);
    return renderRoleStep({selectedRole,busy:state.busy,error:onboardingRoleError,esc,icon,button});
  }
  return renderProfileStep({showStepCount:canChooseOwnRole(state.repo),esc,icon,button});
}
function render({resetChart=false}={}){
  schedulePersist();
  const oldChart=$('.energy-chart-scroll'),previousChart=!resetChart&&oldChart?{key:oldChart.dataset.chartKey,left:oldChart.scrollLeft}:null;
  renderChrome();const stage=accessStage(state);document.body.classList.toggle('access-locked',['restoring','loading','login','error'].includes(stage));
  const ownData=state.repo?.ownerUid===state.repo?.uid;
  if(stage==='ready'&&ownData)clearOwnProfileSkip();
  if(stage==='login'){
    stopOnboardingDemo();
    $('#main').innerHTML=switchingFrom?'<p role="status" class="sr-only">Đang chuyển tài khoản…</p>':loginPage();
    syncNotesFab();return;
  }
  if(stage==='restoring'||stage==='loading'||stage==='error'){stopOnboardingDemo();$('#main').innerHTML=`<section class="access-card"><h1>${stage==='error'?'Chưa kết nối được GymBro':stage==='restoring'?'Đang khôi phục đăng nhập…':'Đang tải dữ liệu '+backendName()+'…'}</h1><p>${state.connectionError?esc(state.connectionError):'Vui lòng chờ một chút.'}</p>${stage!=='restoring'?button('Kết nối lại','retry-connect','primary','cloud')+button('Đăng xuất','disconnect','','close'):''}</section>`;syncNotesFab();return;}
  if(stage==='profile'&&ownData&&!profileSkipped()&&!['settings','admin'].includes(route())&&!isReadOnly()&&!active(state.data.CoachNotes||[]).length){
    const step=resolveOnboardingStep(state.repo,state.onboardingStep);
    $('#main').innerHTML=profileGate();
    if(step===2)startOnboardingDemo();else stopOnboardingDemo();
    syncNotesFab();
    return;
  }
  stopOnboardingDemo();
  boot.mark(stage==='cached'?'cached':'ready');
  if(route()==='admin'&&state.connected&&isAdmin(state.repo?.s.auth.currentUser)&&!state.adminLoaded)void loadAdminUsers();
  if(route()==='coach-plan')ensureCoachPlan();
  if(route()==='history'&&$('#history-results')){renderHistoryResults();syncNotesFab();return;}
  $('#main').innerHTML=({dashboard:dashboard,eat:eatPage,gym:gymPage,history:historyPage,archive:archivePage,settings:settingsPage,admin:adminPage,'coach-plan':coachPlanPage})[route()]();
  if(chartFocusFrame)cancelAnimationFrame(chartFocusFrame);
  if($('.energy-chart-scroll'))chartFocusFrame=requestAnimationFrame(()=>{chartFocusFrame=0;focusEnergyChart(document,previousChart);});
  syncNotesFab();
  if(route()==='history')applyPendingNoteHighlight();
}

function metric(label,value,unit,note,ico,progress=null){return `<article class="metric"><div class="metric-header">${label}<span class="metric-icon">${icon(ico)}</span></div><div class="metric-value">${value}<small>${unit}</small></div>${progress!==null?`<div class="progress-track"><span style="width:${Math.max(0,Math.min(100,progress))}%"></span></div>`:''}<div class="metric-note">${note}</div></article>`;}
function weekStrip(){const d=new Date(today()+'T12:00:00Z'),monday=shiftDate(today(),-((d.getUTCDay()+6)%7));return `<div class="week-grid">${Array.from({length:7},(_,i)=>{const date=shiftDate(monday,i),rows=filtered('WebWorkouts',date),trained=rows.some(r=>r.kind!=='rest'),rest=rows.some(r=>r.kind==='rest');return `<div class="week-day">${['T2','T3','T4','T5','T6','T7','CN'][i]}<div class="week-circle ${trained?'trained':rest?'rest':''} ${date===today()?'today':''}" title="${dateLabel(date)}: ${trained?'Đã tập':rest?'Đã ghi nghỉ':'Chưa có log'}">${trained?icon('check'):rest?'–':date.slice(8)}</div></div>`;}).join('')}</div><div class="week-foot">● Đã tập &nbsp; − Đã ghi nghỉ &nbsp; ○ Chưa có log<br>Ngày chưa ghi nhận không được tính là ngày nghỉ.</div>`;}
function nutritionRing(rows,profile){const n=nutrition(rows),target=num(profile.kcal_target),pct=target>0?Math.min(n.kcal/target,1):0;return `<div class="nutrition-layout"><div class="ring" role="img" aria-label="${n.knownKcal?fmt(n.kcal)+' kcal đã ghi':'Chưa có kcal'}${target>0?', mục tiêu '+target+' kcal':''}"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="51" fill="none" stroke="#f0f3e9" stroke-width="9"/><circle cx="60" cy="60" r="51" fill="none" stroke="#a9bd85" stroke-width="9" stroke-linecap="round" stroke-dasharray="${pct*320.44} 320.44"/></svg><div class="ring-center"><strong>${n.knownKcal?fmt(n.kcal):'—'}</strong><small>${target>0?'trên '+fmt(target)+' kcal':'kcal đã ghi nhận'}</small></div></div><div class="macro-list">${[['Protein',n.protein,'g',num(profile.protein_target),''],['Carbs',n.carbs,'g',null,'carbs'],['Chất béo',n.fat,'g',null,'fat']].map(([label,value,unit,goal,cls])=>`<div><div class="macro-line"><span>${label}</span><strong>${rows.some(r=>String(r.skipped).toLowerCase()!=='true'&&num(r[{Protein:'protein',Carbs:'carbs','Chất béo':'fat'}[label]])!==null)?fmt(value,1):'—'}${unit}${goal>0?' / '+fmt(goal)+'g':''}</strong></div><div class="macro-bar ${cls}"><span style="width:${goal>0?Math.min(100,value/goal*100):0}%"></span></div></div>`).join('')}</div></div><div class="nutrition-status">${n.count?`${n.knownKcal}/${n.count} món có kcal · ${n.knownProtein}/${n.count} món có protein. ${n.knownKcal<n.count?'Tổng hiện tại chưa đầy đủ.':'Giá trị theo thông tin bạn nhập.'}`:'Thêm bữa ăn để bắt đầu theo dõi dinh dưỡng.'}</div>`;}
const macroValue=(rows,k)=>rows.some(r=>!r.skipped&&num(r[k])!==null)?fmt(nutrition(rows)[k],1):'—';
// One day's log, grouped: meals by meal (with per-meal and day totals) in one zone, workouts in
// another, profile/weight entries last. Two columns on wide screens, one on phones (CSS).
function dayLog(items){
  const byTable=t=>items.filter(x=>x.table===t).map(x=>x.r).sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')));
  const meals=byTable('WebMeals'),workouts=byTable('WebWorkouts'),profiles=byTable('WebProfile');
  const totals=rows=>{const n=nutrition(rows);return n.knownKcal?`${fmt(n.kcal)} kcal${n.knownProtein?' · P '+fmt(n.protein,1)+' g':''}${n.knownKcal<n.count?'*':''}`:'';};
  const groups=[...Object.entries(MEALS),['other','Khác']].map(([key,label])=>({label,rows:meals.filter(r=>key==='other'?!MEALS[r.meal]:r.meal===key)})).filter(g=>g.rows.length);
  const mealZone=`<section class="day-zone meals-zone" aria-label="Ăn uống"><header class="day-zone-head"><h3>${icon('food')}Ăn uống</h3><span>${totals(meals)}</span></header>${groups.length?groups.map(g=>`<div class="meal-block"><div class="meal-block-head"><strong>${g.label}</strong><span>${totals(g.rows)}</span></div>${g.rows.map(r=>logRow('WebMeals',r,true,{grouped:g.label!=='Khác'})).join('')}</div>`).join(''):'<p class="card-sub">Chưa ghi món nào.</p>'}</section>`;
  const training=workouts.filter(r=>r.kind!=='rest'),sum=workoutSummary(workouts),burned=training.filter(r=>num(r.kcal_burned_est)!==null),burn=burned.reduce((v,r)=>v+Number(r.kcal_burned_est),0);
  const workoutNote=training.length?[sum.sets?sum.sets+' set':'',sum.minutes?fmt(sum.minutes)+' phút':'',burned.length?fmt(burn)+' kcal'+(burned.length<training.length?'*':''):''].filter(Boolean).join(' · '):workouts.length?'Ngày nghỉ':'';
  const workoutZone=`<section class="day-zone workouts-zone" aria-label="Tập luyện"><header class="day-zone-head"><h3>${icon('gym')}Tập luyện</h3><span>${workoutNote}</span></header>${workouts.length?workouts.map(r=>logRow('WebWorkouts',r)).join(''):'<p class="card-sub">Chưa ghi bài tập.</p>'}${profiles.length?`<div class="meal-block profile-block"><div class="meal-block-head"><strong>Hồ sơ</strong></div>${profiles.map(r=>logRow('WebProfile',r)).join('')}</div>`:''}</section>`;
  return `<div class="day-log">${mealZone}${workoutZone}</div>`;
}
function dashboard(){
  const t=state.dashboardDate||today(),isToday=t===today(),ro=isReadOnly(),writeNotes=canWriteNotes(),{meals,profile:p,workouts}=dashboardDay(state.data,t),dayName=isToday?'hôm nay':'ngày '+dateLabel(t);
  const burned=workouts.filter(r=>r.kind!=='rest'&&num(r.kcal_burned_est)!==null),burn=burned.reduce((v,r)=>v+Number(r.kcal_burned_est),0),dials=macroProgress(meals,p);
  const canGoNext=writeNotes||!isToday;
  const dateTools=`<div class="dashboard-date-controls"><button class="icon-button" data-action="dashboard-shift" data-days="-1" aria-label="Ngày trước, ${dateLabel(shiftDate(t,-1))}">${icon('left')}</button>${button('Hôm nay','dashboard-today','','calendar',`aria-pressed="${isToday}"`)}${button('Chọn ngày','dashboard-pick-date','','calendar','aria-controls="dashboard-date"')}<button class="icon-button" data-action="dashboard-shift" data-days="1" aria-label="Ngày sau${canGoNext?', '+dateLabel(shiftDate(t,1)):''}" ${canGoNext?'':'disabled'}>${icon('right')}</button><label id="dashboard-date-field" class="dashboard-date-field" hidden><span class="sr-only">Ngày muốn xem</span><input id="dashboard-date" type="date" value="${t}" ${writeNotes?'':`max="${today()}"`} aria-label="Ngày muốn xem"></label></div>`;
  const chartEnd=chartEndDate(t),days=energyDays(state.data,chartEnd),chartOpts={currentDate:today(),target:num(p.kcal_target),proteinTarget:num(p.protein_target),selectedDate:state.chartDay||t};
  lastDashboardChart={days,currentDate:chartOpts.currentDate,target:chartOpts.target,proteinTarget:chartOpts.proteinTarget};
  const dayNotesHtml=renderDayNotesCard({date:t,notes:notesForDate(state.data.CoachNotes,t),canEditNote,esc,dateLabel,card});
  const upcomingHtml=renderUpcomingNotesCard({notes:upcomingNotes(state.data.CoachNotes,today()),canEditNote,esc,dateLabel,card});
  const profileReminderHtml=!ro&&state.connected&&state.initialized&&state.repo?.ownerUid===state.repo?.uid&&!profileComplete(state.accountProfile)?renderProfileReminder({button}):'';
  return heading('',isToday?'Hôm nay':'Ngày '+dateLabel(t),dateLabel(t,true),dateTools)+
  profileReminderHtml+
  renderEnergyHero(energyHero(meals,p),{isToday,readOnly:ro})+
  (ro?'':`<div class="dashboard-quick-actions" role="group" aria-label="Thêm nhật ký">${button('Thêm món','new-meal','primary floating-log-button','plus','type="button"')}${button('Thêm bài tập','new-workout','workout-log-button floating-log-button','plus','type="button"')}</div>`)+
  dayNotesHtml+
  upcomingHtml+
  `<div class="dashboard-overview">${card('Macro '+dayName,'So với mục tiêu hiện tại, dùng chung cho mọi ngày.',renderMacroDials(dials),ro?'':button('Mục tiêu','new-profile','small','settings','data-targets="true"'),'nutrition-dashboard')}${card('Buổi tập','',`${renderWorkoutInsight(workouts)}${workouts.some(r=>r.kind!=='rest')?`<p class="form-note">${burned.length?fmt(burn)+' kcal tập luyện ước tính'+(burned.length<workouts.filter(r=>r.kind!=='rest').length?', chưa đủ số liệu':''):'Chưa ước tính kcal tập luyện'}</p>`:''}`,button('Chi tiết','view-workout-day','small','gym',`data-date="${t}"`))}</div>`+
  card('Năng lượng & protein theo ngày',`${DASHBOARD_DAYS} ngày, từ ${dateLabel(shiftDate(chartEnd,1-DASHBOARD_DAYS))} đến ${dateLabel(chartEnd)}.`,(phoneChart.matches?renderEnergyChartCompact:renderEnergyChart)(days,chartOpts),'','energy-dashboard')+
  card('Trong ngày','',dayLog([...meals.map(r=>({table:'WebMeals',r})),...workouts.map(r=>({table:'WebWorkouts',r}))]),'','day-log-card');
}
function insightBody(n,week,p){const items=[];if(n.count&&n.knownKcal<n.count)items.push('Còn '+(n.count-n.knownKcal)+' món chưa có kcal. Tổng năng lượng hiện tại chỉ là phần đã ghi nhận.');if(week.sessions)items.push('Bạn đã ghi '+week.sessions+' ngày tập trong 7 ngày gần nhất. Dùng lịch sử từng bài để so sánh các buổi có cùng điều kiện.');if(!num(p.weight_kg))items.push('Thêm cân nặng theo ngày để có thêm bối cảnh khi theo dõi chin-up trợ lực.');if(!items.length)items.push('Ghi nhật ký đều trong vài buổi để dashboard có đủ dữ liệu phản ánh thói quen của bạn.');return items.map(text=>`<div class="insight">${icon('leaf')}<div><strong>Ghi chú cho hành trình</strong><p>${text}</p></div></div>`).join('');}
function workoutDescription(r){if(r.kind==='rest')return 'Ngày nghỉ';if(r.kind==='cardio'){const w=walkingSettings(r);return fmt(r.duration_min)+' phút'+(w.incline!==''?' · '+w.incline+'%':'')+(w.speed!==''?' · '+w.speed+' kph':'');}const sets=setsOf(r),same=sets.length&&sets.every(s=>s.reps===sets[0].reps&&num(s.weight_kg)===num(sets[0].weight_kg));if(same)return sets.length+' × '+sets[0].reps+' reps'+(r.kind==='bodyweight'?(num(sets[0].weight_kg)>0?' · +'+fmt(sets[0].weight_kg,1)+' kg':''):' · '+fmt(sets[0].weight_kg,1)+' kg'+(r.kind==='assisted'?' trợ lực':''));return sets.map(s=>r.kind==='bodyweight'?s.reps+' reps'+(num(s.weight_kg)>0?' +'+fmt(s.weight_kg,1)+' kg':''):fmt(s.weight_kg,1)+' kg'+(r.kind==='assisted'?' trợ lực':'')+' × '+s.reps).join(' · ');}
function setLoad(r,s){return r.kind==='bodyweight'?'bodyweight'+(num(s.weight_kg)>0?' + '+fmt(s.weight_kg,1)+' kg':''):num(s.weight_kg)===null?'? kg':fmt(s.weight_kg,1)+' kg'+(r.kind==='assisted'?' trợ lực':'');}
function previousSession(r){const key=exerciseKey(r.exercise);return active(state.data.WebWorkouts).filter(x=>x.id!==r.id&&x.kind===r.kind&&x.date<r.date&&exerciseKey(x.exercise)===key).sort((a,b)=>b.date.localeCompare(a.date)||String(b.created_at).localeCompare(String(a.created_at)))[0]||null;}
function workoutDetail(r,prevIndex=null){if(['rest','cardio'].includes(r.kind))return '';const sets=setsOf(r);const chips=sets.length?`<div class="set-chips">${sets.map((x,i)=>`<span class="set-chip"><span>Set ${i+1}</span><b>${esc(x.reps)}</b>${esc(setLoad(r,x))}</span>`).join('')}</div>`:'';const prev=prevIndex?prevIndex.get(r.kind+'|'+exerciseKey(r.exercise))||null:previousSession(r);return chips+(prev?`<p class="log-trend">Lần trước ${dateLabel(prev.date)}: ${esc(workoutDescription(prev))}</p>`:'');}
function rowMenu(table,r,title,meal,skipped){const photos=r.photo_ids?.length||0,noteBtn=canWriteNotes()&&(meal||table==='WebWorkouts')?`<button type="button" data-action="note-open" data-target-kind="${table}" data-target-id="${esc(r.id)}" data-date="${esc(r.date)}">${icon('comment')}Nhận xét</button>`:'';return `<details class="row-menu"><summary aria-label="Tùy chọn cho ${esc(title)}">${icon('more')}</summary><div class="row-menu-list">${noteBtn}${meal&&!skipped?`<button type="button" data-quick="entry-photos" data-id="${esc(r.id)}">${icon('camera')}Ảnh món${photos?`<span class="has-photos-count">${photos}</span>`:''}</button>`:''}<button type="button" data-action="edit" data-table="${table}" data-id="${esc(r.id)}">${icon('edit')}Sửa</button><button type="button" class="danger" data-action="delete" data-table="${table}" data-id="${esc(r.id)}">${icon('trash')}Xóa</button></div></details>`;}
function logRow(table,r,actions=true,{detail=false,grouped=false,prevIndex=null}={}){const meal=table==='WebMeals',profile=table==='WebProfile',skipped=String(r.skipped).toLowerCase()==='true',ro=isReadOnly(),writeNotes=canWriteNotes();const title=meal?(skipped?'Đã bỏ '+(MEALS[r.meal]||'bữa ăn').toLowerCase():r.food):profile?'Cân nặng':r.kind==='rest'?'Ngày nghỉ':r.exercise;const photos=r.photo_ids?.length||0;const subtitle=meal?`${grouped?'':MEALS[r.meal]||''}${r.portion?' · '+r.portion:''}${r.nutrition_source==='estimate'?' · Ước tính':r.nutrition_source==='label'&&/^(ChatGPT|AI):/.test(String(r.nutrition_notes||''))?' · Nhãn + ước tính':''}${photos?' · '+photos+' ảnh':''}`.replace(/^ · /,''):profile?dateLabel(r.date):workoutDescription(r);const value=meal?(skipped?'':num(r.kcal)!==null?fmt(r.kcal)+' kcal':'Chưa có kcal'):profile?fmt(r.weight_kg,1)+' kg':r.kind==='rest'?'':r.kind==='cardio'?fmt(r.duration_min)+' phút':setsOf(r).length+' set';const rowControl=!actions?'':ro?(writeNotes&&(meal||table==='WebWorkouts')?`<button type="button" class="icon-button log-note-btn" data-action="note-open" data-target-kind="${table}" data-target-id="${esc(r.id)}" data-date="${esc(r.date)}" aria-label="Nhận xét cho ${esc(title)}" title="Thêm nhận xét">${icon('comment')}</button>`:''):rowMenu(table,r,title,meal,skipped);const notesHtml=(meal||table==='WebWorkouts')?renderLogNotes({notes:notesForTarget(state.data.CoachNotes,table,r.id),canEditNote,esc,dateLabel}):'';const rowAttr=`data-log-kind="${table}" data-log-id="${esc(r.id)}"`;const rowHtml=`<div class="log-row"${notesHtml?'':` ${rowAttr}`}><span class="log-icon ${meal?'food':''}">${icon(meal?'food':profile?'scale':r.kind==='rest'?'moon':'gym')}</span><div class="log-info"><strong>${esc(title)}</strong><small>${esc(subtitle)}</small>${!meal&&r.kcal_estimation_notes?`<small>${num(r.kcal_burned_est)!==null?fmt(r.kcal_burned_est)+' kcal gross · ước tính':''}</small>`:''}${detail&&table==='WebWorkouts'?workoutDetail(r,prevIndex):''}</div><span class="log-value">${value}</span>${rowControl}</div>`;return notesHtml?`<div class="log-entry" ${rowAttr}>${rowHtml}${notesHtml}</div>`:rowHtml;}
function dateFilter(){return `<label>Ngày ghi nhận<input id="log-date" type="date" value="${state.date}" required></label>`;}
function quickDate(){return `<div class="day-toolbar"><button class="icon-button" data-action="day-prev" aria-label="Ngày trước">‹</button>${button('Hôm nay','day-today','','calendar',`aria-pressed="${state.date===today()}"`)}${dateFilter()}<button class="icon-button" data-action="day-next" aria-label="Ngày sau">›</button></div>`;}
function eatPage(){const ro=isReadOnly(),rows=filtered('WebMeals',state.date),n=nutrition(rows),canGroq=!ro&&isAdmin(state.repo?.s?.auth?.currentUser)&&typeof state.repo?.estimateMealsWithGroq==='function',groqBtn=canGroq?'<button type="button" class="button groq-estimate-button" data-quick="estimate-meals-groq"><svg class="groq-sparkle" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path class="sparkle-main" d="M10 2.5L11.9 8.1L17.5 10L11.9 11.9L10 17.5L8.1 11.9L2.5 10L8.1 8.1Z"/><path class="sparkle-sub" d="M18 13.5L19.1 16.4L22 17.5L19.1 18.6L18 21.5L16.9 18.6L14 17.5L16.9 16.4Z"/></svg><span>Ước tính với Groq</span></button>':'';return heading('','Ăn uống','Ghi nhanh món quen. Chụp ảnh cho bữa mới.',false)+`<div class="day-row">${quickDate()}${ro?'':floatingLogActions('eat')}</div>`+`<div class="day-summary"><strong>${n.knownKcal?fmt(n.kcal):'—'} <small>kcal</small></strong><span>P ${n.knownProtein?fmt(n.protein,1):'—'} · C ${macroValue(rows,'carbs')} · F ${macroValue(rows,'fat')} g</span><small>${n.knownKcal}/${n.count} món có kcal</small></div>${ro?'':`<div class="page-tools compact-tools"><button class="button" data-quick="estimate-meals">${icon('fire')}Ước tính bằng AI</button>${groqBtn}<button class="text-button" data-quick="estimate-help">Cách dùng</button><button class="text-button tools-end" data-quick="library">Thư viện món</button></div>`}<section class="diary-card">${Object.entries(MEALS).map(([key,label])=>`<div class="meal-group"><div class="meal-group-head"><h2>${label}</h2>${ro?'':`<button class="icon-button" data-action="meal-for" data-meal="${key}" aria-label="Thêm ${label.toLowerCase()}">${icon('plus')}</button>`}</div>${rows.filter(r=>r.meal===key).map(r=>logRow('WebMeals',r)).join('')||'<p class="empty-meal">Chưa ghi món nào</p>'}</div>`).join('')}</section>`+renderDayNotesCard({date:state.date,notes:notesForDate(state.data.CoachNotes,state.date),canEditNote,esc,dateLabel,card});}
function gymPage(){const ro=isReadOnly(),rows=filtered('WebWorkouts',state.date),summary=workoutSummary(rows),known=rows.filter(r=>num(r.kcal_burned_est)!==null),prevIndex=rows.length?previousSessionIndex(state.data.WebWorkouts,state.date):null,canGroq=!ro&&isAdmin(state.repo?.s?.auth?.currentUser)&&typeof state.repo?.estimateExerciseWithGroq==='function',groqBtn=canGroq?'<button type="button" class="button groq-estimate-button" data-quick="estimate-workouts-groq"><svg class="groq-sparkle" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path class="sparkle-main" d="M10 2.5L11.9 8.1L17.5 10L11.9 11.9L10 17.5L8.1 11.9L2.5 10L8.1 8.1Z"/><path class="sparkle-sub" d="M18 13.5L19.1 16.4L22 17.5L19.1 18.6L18 21.5L16.9 18.6L14 17.5L16.9 16.4Z"/></svg><span>Ước tính với Groq</span></button>':'';return heading('','Tập luyện','Một dòng cho mỗi bài. Ghi cả buổi trong một lần.',false)+`<div class="day-row">${quickDate()}${ro?'':floatingLogActions('gym')}</div>`+`<div class="day-summary"><strong>${summary.sets} <small>set</small></strong><span>${rows.filter(r=>r.kind!=='rest').length} bài · ${summary.minutes>0?fmt(summary.minutes,1)+' phút':'chưa ghi thời lượng'}</span><small>${known.length?fmt(known.reduce((s,r)=>s+Number(r.kcal_burned_est),0))+' kcal gross ước tính':'— kcal tiêu hao'}</small></div>${ro?'':`<div class="page-tools compact-tools">${groqBtn}${button('Lặp buổi trước','repeat','','copy')}${button('Ngày nghỉ','rest','','moon')}</div>`}`+card('Buổi tập','',rows.length?rows.map(r=>logRow('WebWorkouts',r,true,{detail:true,prevIndex})).join(''):'<p class="card-sub">Chưa có bài tập cho ngày này.</p>')+renderDayNotesCard({date:state.date,notes:notesForDate(state.data.CoachNotes,state.date),canEditNote,esc,dateLabel,card});}
function renderCalDayPanel(cal,day,selected,targets){
  if(!day||!selected)return '';
  const ro=isReadOnly(),order=['WebMeals','WebWorkouts','WebProfile'];
  const items=order.flatMap(table=>active(state.data[table]).filter(r=>r.date===selected).map(r=>({table,r}))).sort((a,b)=>order.indexOf(a.table)-order.indexOf(b.table)||String(a.r.created_at).localeCompare(String(b.r.created_at)));
  return `<section class="card cal-day-panel" id="cal-day-panel"><div class="card-head"><div><h2>${dateLabel(selected,true)}</h2><p class="card-sub">${items.length} mục đã ghi</p></div>${ro?'':`<div class="page-tools compact-tools">${button('Ghi ăn uống','cal-log','','plus',`data-date="${selected}" data-target="eat"`)}${button('Ghi tập luyện','cal-log','','plus',`data-date="${selected}" data-target="gym"`)}</div>`}</div>${cal.renderDayHeadline(day,targets)}${items.length?dayLog(items):'<p class="card-sub">Chưa ghi gì cho ngày này.</p>'}</section>`;
}
function historyResultsBody(){
  if(state.search){
    lastCalendar=null;
    const q=norm(state.search);
    const entries=['WebMeals','WebWorkouts','WebProfile'].flatMap(table=>active(state.data[table]).map(r=>({table,r}))).filter(({r})=>norm([r.food,r.exercise,r.notes,MEALS[r.meal]].join(' ')).includes(q)).sort((a,b)=>b.r.date.localeCompare(a.r.date)||String(b.r.created_at).localeCompare(String(a.r.created_at)));
    const byDate=new Map();
    for(const entry of entries){let list=byDate.get(entry.r.date);if(!list){list=[];byDate.set(entry.r.date,list);}list.push(entry);}
    const dates=[...byDate.keys()],kcalTarget=num(currentNutritionTargets(state.data.WebProfile).kcal_target);
    return card('Kết quả tìm kiếm',`${entries.length} mục khớp “${esc(state.search)}”`,entries.length?dates.map((date,i)=>historyDay(date,byDate.get(date),i===0,kcalTarget)).join(''):empty('Không có mục phù hợp','Thử từ khóa khác, hoặc xóa ô tìm kiếm để quay lại lịch.'));
  }
  const cal=calendarLoader.peek();
  if(!cal){
    lastCalendar=null;
    calendarLoader.load().then(()=>{if(!state.search)renderHistoryResults();}).catch(err=>toast(err.message,true));
    return '<section class="card cal-card" aria-busy="true"><p class="card-sub">Đang tải lịch…</p></section>';
  }
  const now=today(),curMonth=cal.monthOf(now),allowFuture=canWriteNotes();
  const hasNoteOnCalDay=Boolean(state.calDay&&active(state.data.CoachNotes||[]).some(n=>n.date===state.calDay));
  const month=cal.validMonth(state.calMonth)&&(state.calMonth<=curMonth||allowFuture||(hasNoteOnCalDay&&state.calDay.startsWith(state.calMonth+'-')))?state.calMonth:curMonth,t=currentNutritionTargets(state.data.WebProfile),targets={kcalTarget:num(t.kcal_target),proteinTarget:num(t.protein_target)};
  const thisWeek=cal.weekKey(now),week=cal.validWeek(state.calWeek)&&(state.calWeek<=thisWeek||allowFuture||(hasNoteOnCalDay&&cal.weekKey(state.calDay)===state.calWeek))?state.calWeek:thisWeek;
  const weekDays=cal.calendarWeek(state.data,week,{current:now,profile:t});
  const days=cal.calendarMonth(state.data,month,{current:now,...targets}),stats=cal.monthStats(days),prevMonth=cal.shiftMonth(month,-1),prev=cal.monthStats(cal.calendarMonth(state.data,prevMonth,{current:now,...targets}));
  const insights=cal.monthInsights(stats,prev,{...targets,prevLabel:cal.monthLabel(prevMonth).replace(',','').toLowerCase()});
  const open=days.filter(d=>!d.future),has=d=>d.intake!==null||d.session||d.rest||d.protein!==null;
  const selected=(allowFuture||hasNoteOnCalDay?days:open).some(d=>d.date===state.calDay)?state.calDay:open.find(d=>d.today)?.date||[...open].reverse().find(has)?.date||open.at(-1)?.date||(allowFuture?days[0]?.date:null);
  state.historySelectedDate=selected;
  const day=days.find(d=>d.date===selected);
  lastCalendar={cal,days,targets};
  return `<section class="card week-card">${cal.renderWeek({key:week,days:weekDays,current:now,selected,allowFuture})}</section><section class="card cal-card">${cal.renderCalendar({month,days,stats,insights,selected,current:now,allowFuture,...targets})}</section>`+renderCalDayPanel(cal,day,selected,targets);
}
function historyPage(){
  const tools=`<div class="page-tools">${button('Xuất JSON','export','','download')}</div>`,search=`<label class="cal-search">Tìm trong nhật ký<input id="history-search" type="search" enterkeyhint="search" value="${esc(state.search)}" placeholder="Tên món, bài tập, ghi chú…"></label>`;
  return heading('','Nhật ký','',tools)+search+`<div id="history-results">${historyResultsBody()}</div>`;
}
const WEEKDAYS=['CN','Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7'];
function historyDay(date,items,first,target=num(currentNutritionTargets(state.data.WebProfile).kcal_target)){const meals=items.filter(x=>x.table==='WebMeals').map(x=>x.r).filter(r=>String(r.skipped).toLowerCase()!=='true'),known=meals.filter(r=>num(r.kcal)!==null),kcal=known.reduce((n,r)=>n+Number(r.kcal),0),workouts=items.filter(x=>x.table==='WebWorkouts').map(x=>x.r),sets=workoutSummary(workouts).sets,rest=workouts.length&&workouts.every(r=>r.kind==='rest');const open=state.historyOpen.has(date)||(first&&!state.historyTouched.has(date));const pct=target>0?Math.min(100,kcal/target*100):0;return `<details class="history-day" data-date="${date}" ${open?'open':''}><summary><span class="history-daynum">${Number(date.slice(8))}<small>${WEEKDAYS[new Date(date+'T12:00:00Z').getUTCDay()]}, ${date.slice(5,7)}/${date.slice(0,4)}</small></span><span><span class="history-meta"><strong>${known.length?fmt(kcal)+' kcal':meals.length?'Chưa có kcal':'Không ghi ăn'}${known.length<meals.length&&known.length?'*':''}</strong><span class="${sets?'gym':'none'}">${sets?'Tập '+sets+' set':rest?'Ngày nghỉ':'Không tập'}</span></span>${target>0?`<span class="history-bar${kcal>target?' over':''}" aria-label="${fmt(kcal)} trên mục tiêu ${fmt(target)} kcal"><span style="width:${pct.toFixed(1)}%"></span></span>`:''}</span><span class="history-chevron">${icon('chevron')}</span></summary><div class="history-day-body">${items.map(({table,r})=>logRow(table,r)).join('')}</div></details>`;}
const DEFAULT_KIND_LABELS={WebMeals:'Ăn uống',WebWorkouts:'Tập luyện',WebProfile:'Hồ sơ',Archive:'Tư liệu',FoodLibrary:'Thư viện món'};
function settingsPage(){
  const mod=firebaseUiLoader.peek();
  if(!mod){
    firebaseUiLoader.load().then(()=>{if(route()==='settings')render();}).catch(err=>toast(err.message,true));
    return heading('','Thêm','Tài khoản, hồ sơ và dữ liệu.')+`<div class="settings-simple"><section class="card" aria-busy="true"><p class="card-sub">Đang tải cài đặt…</p></section></div>`;
  }
  const roleCard=state.connected?renderSettingsRoleCard({repo:state.repo,card,esc,icon}):'';
  return mod.firebaseSettings({state,bootTiming:boot.marks,profile:latestProfile(state.data.WebProfile),fmt,esc,card,button,heading,dateLabel,roleCard})+migrationCard();
}
function migrationReport(r){const labels=migrateLoader.peek()?.KIND_LABELS||DEFAULT_KIND_LABELS;return `<div class="migration-report"><p class="migration-title"><strong>${esc(r.email||r.uid)}</strong> <span class="${r.match?'ok':'bad'}">${r.match?'Khớp hoàn toàn':'Chưa khớp'}</span></p><div class="chart-table-scroll"><table class="migration-table"><thead><tr><th scope="col">Loại</th><th scope="col">Firestore</th><th scope="col">Cloudflare</th><th scope="col">Mới chép</th><th scope="col">Đối chiếu</th></tr></thead><tbody>${Object.entries(r.kinds).map(([k,v])=>`<tr><th scope="row">${labels[k]||k}</th><td>${fmt(v.source)}</td><td>${fmt(v.target)}</td><td>${fmt(v.saved)}</td><td class="${v.match?'ok':'bad'}">${v.match?'Khớp':`Thiếu ${v.diff.missing.length}, khác ${v.diff.changed.length}, dư ${v.diff.extra.length}`}</td></tr>`).join('')}</tbody></table></div>${Object.entries(r.kinds).filter(([,v])=>!v.match).map(([k,v])=>`<p class="form-note">${labels[k]||k}: ${esc([...v.diff.missing.map(id=>'thiếu '+id),...v.diff.changed.map(id=>'khác '+id),...v.diff.extra.map(id=>'dư '+id)].slice(0,8).join(', '))}</p>`).join('')}</div>`;}
function migrationCard(){if(!BACKEND.apiBase||!state.connected||state.repo?.ownerUid!==state.repo?.uid||isReadOnly())return '';const admin=isAdmin(state.repo?.s.auth.currentUser);return `<div class="settings-simple">${card('Chuyển dữ liệu sang Cloudflare',BACKEND.kind==='cloudflare'?'Đang dùng Cloudflare. Chạy lại chỉ để bổ sung mục còn trên Firestore.':'Firestore vẫn là nơi lưu chính cho tới khi chuyển chính thức.',`<p class="form-note">Sao chép nhật ký, hồ sơ, tư liệu và thư viện món từ Firestore sang Cloudflare D1, giữ nguyên ID và chủ sở hữu. Không xoá gì trên Firestore. Chạy lại an toàn: mục đã có chỉ được cập nhật khi Firestore có bản mới hơn. Ảnh món không được chuyển; ảnh mới được giữ trên Cloudflare 7 ngày.</p><div class="page-tools">${button('Chuyển dữ liệu của tôi','cf-migrate','primary','cloud')}${admin?button('Chuyển mọi tài khoản','cf-migrate-all','','cloud'):''}</div><p class="form-note" id="cf-progress" role="status"></p>${(state.migration||[]).map(migrationReport).join('')}`)}</div>`;}
function archivePage(){const rows=active(state.data.Archive||[]).sort((a,b)=>b.date.localeCompare(a.date));const labels={report:'Báo cáo cũ',workout_plan:'Giáo án tập',diet_plan:'Giáo án ăn',review:'Cần rà lại'};return heading('','Tư liệu','Nội dung chuyển từ Sheets; các báo cáo phản ánh đánh giá tại thời điểm tạo.')+Object.entries(labels).map(([type,label])=>card(label,rows.filter(r=>r.type===type).length+' mục',rows.some(r=>r.type===type)?rows.filter(r=>r.type===type).map(r=>`${state.connected&&!isReadOnly()&&isAdmin(state.repo?.s.auth.currentUser)?`<div class="page-tools">${button('Sửa','edit','','edit',`data-table="Archive" data-id="${esc(r.id)}"`)}${button('Xóa','delete','','trash',`data-table="Archive" data-id="${esc(r.id)}"`)}</div>`:''}<details class="archive-entry"><summary>${esc(r.title)} <span class="subtle">${type==='report'?dateLabel(r.date):''}</span></summary><dl>${Object.entries(r.payload||{}).map(([key,val])=>`<dt>${esc(key)}</dt><dd>${esc(val)}</dd>`).join('')}</dl></details>`).join(''):'<p class="card-sub">Chưa có dữ liệu.</p>')).join('');}

function field(label,name,type='text',value='',placeholder='',extra=''){return `<label class="field">${label}<input name="${name}" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${extra}></label>`;}
function selectField(label,name,options,value){return `<label class="field">${label}<select name="${name}">${Object.entries(options).map(([key,text])=>`<option value="${key}" ${key===value?'selected':''}>${text}</option>`).join('')}</select></label>`;}
function expireSession(){
  const uid=state.repo?.uid||state.retrySession?.service.auth.currentUser?.uid;
  if(uid)clearSnapshot(localStorage,uid);
  resetAccountState();state.accountOpen=false;
  state.authRestoring=true;render();
  logoutFirebase().catch(()=>{}).finally(()=>{
    state.authRestoring=false;
    state.connectionError='Phiên đăng nhập đã hết hạn. Hãy đăng nhập Google lại.';
    render();
  });
}
function clearOwnerDialogs(){
  scheduleSaveDraft.cancel();
  editorContext=null;noteContext=null;pendingImport=null;
  notesFabDraft='';notesFabUnreadIds.clear();clearNoteHighlight();
  closeNotesFab({restoreFocus:false});
  $('#notes-fab-root')?.remove();
  state.historySelectedDate=state.calDay=state.calWeek=state.calMonth=null;
  for(const id of ['#editor','#note-dialog','#confirm-dialog']){const dialog=$(id);dialog?.close();if(dialog)dialog.innerHTML='';}
  quickInstance?.reset();
}
function writable({profile=false,allowReadOnly=false}={}){
  if(state.connected&&!sessionValid(state.repo?.s.sessionExpiresAt)){expireSession();return false;}
  const stage=accessStage(state);
  if(['login','restoring','loading','cached','error'].includes(stage)){toast(stage==='error'?state.connectionError:stage==='login'?'Đăng nhập Google trước khi sử dụng.':stage==='cached'?(state.connectionError?'Chưa kết nối được máy chủ nên chưa ghi được. Bấm nút làm mới ⟳ để thử lại.':'Đang kết nối máy chủ để đồng bộ. Thử lại sau giây lát.'):'Đang khôi phục tài khoản và dữ liệu. Vui lòng chờ.',true);render();return false;}
  if(navigator.onLine===false){toast('Đang mất mạng. Chưa lưu lên máy chủ; nội dung đang nhập vẫn được giữ. Bật mạng rồi bấm Lưu lại.',true);return false;}
  if(!allowReadOnly&&isReadOnly()){toast('Bạn chỉ có quyền xem và nhận xét dữ liệu học viên này.',true);return false;}
  if(!profile&&stage==='profile'&&state.repo.ownerUid===state.repo.uid&&!profileSkipped()){toast('Hoàn tất hồ sơ cá nhân trước khi ghi nhật ký.',true);if($('#quick-dialog')?.open)$('#quick-dialog').close();if($('#editor').open)$('#editor').close();openEditor('WebProfile',null,{date:today()});return false;}
  return true;
}
function draftKey(table){
  const {uid,ownerUid}=state.repo||{};
  const scope=uid&&uid!==ownerUid?JSON.stringify([uid,ownerUid]):uid||'signed-out';
  return 'gymbro.v2.draft.'+scope+'.'+table;
}
function openEditor(table,record=null,prefill={}){
  if(isReadOnly()){toast('Đang ở chế độ chỉ xem dữ liệu học viên.',true);return;}
  if(!writable({profile:table==='WebProfile'}))return;
  if(table==='WebProfile')stopOnboardingDemo();
  let draft=null;if(!record){try{draft=JSON.parse(sessionStorage.getItem(draftKey(table))||'null');}catch{}}
  if(table==='WebProfile'&&prefill.date&&draft?.date!==prefill.date)draft=null;
  const original=record?{...record}:null;let r=record||draft||{};r={...r,...prefill};const date=r.date||state.date;const profile=latestProfile(state.data.WebProfile);const title=table==='WebMeals'?'Ghi một bữa ăn':table==='WebWorkouts'?'Ghi một bài tập':'Hồ sơ cá nhân';
  $('#editor').classList.toggle('log-editor',['WebMeals','WebWorkouts','WebProfile'].includes(table));$('#editor').classList.toggle('profile-editor',table==='WebProfile');
  editorContext={table,original,id:r.id||uid(),created_at:r.created_at||new Date().toISOString()};
  let fields=field(table==='WebProfile'?'Ngày cập nhật thông tin cá nhân':'Ngày ghi nhận','date','date',date,'','required');
  if(table==='WebMeals')fields+=selectField('Bữa ăn','meal',MEALS,r.meal||'lunch')+`<div class="preset-row">${['Bún gạo lứt trứng & rau','Đậu hũ & nấm','Edamame'].map(x=>`<button type="button" class="preset" data-action="fill-food" data-food="${esc(x)}">${esc(x)}</button>`).join('')}</div>`+field('Món ăn','food','text',r.food||'','Ví dụ: đậu hũ kho nấm, rau luộc','maxlength="1000"')+field('Khẩu phần','portion','text',r.portion||'','Ví dụ: 1 tô, 200 g','maxlength="200"')+`<label class="checkbox-label"><input name="skipped" type="checkbox" ${String(r.skipped).toLowerCase()==='true'?'checked':''}>Bỏ bữa này</label><div id="nutrition-fields"><p class="section-label">DINH DƯỠNG · CÓ THỂ ĐỂ TRỐNG</p><p class="form-note">Nhập tổng cho khẩu phần trên. Để trống nếu chưa biết.</p><div class="field-row">${field('Năng lượng (kcal)','kcal','number',r.kcal??'','','inputmode="decimal" min="0" max="100000" step="0.1"')}${field('Protein (g)','protein','number',r.protein??'','','inputmode="decimal" min="0" max="100000" step="0.1"')}${field('Carbs (g)','carbs','number',r.carbs??'','','inputmode="decimal" min="0" max="100000" step="0.1"')}${field('Chất béo (g)','fat','number',r.fat??'','','inputmode="decimal" min="0" max="100000" step="0.1"')}</div>${selectField('Nguồn dinh dưỡng','nutrition_source',{'':'Chưa có số liệu',label:'Theo nhãn sản phẩm',manual:'Tự nhập / nguồn đã biết',estimate:'Ước tính'},r.nutrition_source||'')}</div>`;
  if(table==='WebWorkouts')fields+=selectField('Loại tải / hoạt động','kind',KINDS,r.kind||'strength')+field('Tên bài tập','exercise','text',r.exercise||'','Chọn hoặc nhập tên bài','autocomplete="off" maxlength="250"')+`<div class="preset-row"><button type="button" class="preset" data-action="chinup-preset">Chin-up · 3 × 12 · trợ lực 27,2 kg</button></div><div id="sets-section"><div class="set-head"><span>SET</span><span id="kg-label">KG</span><span>REPS</span><span></span></div><div id="sets-container">${(setsOf(r).length?setsOf(r):[{weight_kg:'',reps:''}]).map((s,i)=>setInput(s,i)).join('')}</div><button type="button" class="text-button" data-action="add-set">${icon('plus')} Thêm set</button><p class="form-note" id="load-help">Kg tạ ngoài cho mỗi set. Với tạ đôi, dùng một quy ước nhất quán.</p></div><div id="duration-section" hidden>${field('Thời lượng (phút)','duration_min','number',r.duration_min||'','','inputmode="decimal" min="0.1" max="1440" step="0.1"')}<div id="walking-section" class="field-row">${field('Độ dốc (%)','incline','number',walkingSettings(r).incline,'','inputmode="decimal" min="0" max="40" step="0.1"')}${field('Tốc độ (kph)','speed','number',walkingSettings(r).speed,'','inputmode="decimal" min="0.1" max="25" step="0.1"')}</div></div><div id="rest-note" class="help-box" hidden>Ngày nghỉ được ghi riêng. Nếu hôm đó đã có bài tập, hãy chọn ngày khác hoặc sửa nhật ký trước.</div>`;
  if(table==='WebProfile'){
    const p=profileDetails({...profile,...r,goal:r.goal??profile.goal}),targets=draft&&!record?{kcal_target:r.kcal_target,protein_target:r.protein_target,goal:r.goal}:currentNutritionTargets(state.data.WebProfile);
    fields+=`<p class="form-note">Mục tiêu dinh dưỡng dùng chung cho tất cả các ngày. Ngày cập nhật chỉ ghi nhận thông tin cá nhân; đổi ngày Dashboard không làm đổi target.</p><div class="field-row">${field('Cân nặng hiện tại (kg)','weight_kg','number',p.weight_kg??'','','inputmode="decimal" required min="0.1" max="500" step="0.1"')}${field('Chiều cao (cm)','height_cm','number',p.height_cm??'','','inputmode="decimal" required min="50" max="250" step="0.1"')}${field('BMR (kcal/ngày)','bmr_kcal','number',p.bmr_kcal??'','','inputmode="numeric" required min="300" max="8000" step="1"')}${field('TDEE (kcal/ngày)','tdee_kcal','number',p.tdee_kcal??'','','inputmode="numeric" required min="300" max="20000" step="1"')}${field('Cân nặng mục tiêu (kg)','target_weight_kg','number',p.target_weight_kg??'','','inputmode="decimal" required min="0.1" max="500" step="0.1"')}</div>${field('Mục tiêu tập luyện','training_goal','text',p.training_goal||'','Ví dụ: giảm mỡ, tăng sức mạnh, hít xà bodyweight','required maxlength="500"')}<details class="settings-details"><summary>Chưa biết BMR/TDEE? Ước tính tại đây</summary><div class="field-row">${field('Tuổi','age','number',p.age??'','','inputmode="numeric" min="18" max="100" step="1"')}${selectField('Giới tính dùng cho công thức','gender',{'':'Chọn',male:'Nam',female:'Nữ'},p.gender||'')}${selectField('Mức vận động dự kiến','activity_factor',{'':'Chọn',1.2:'Ít vận động · ×1,2',1.375:'Nhẹ · ×1,375',1.55:'Vừa · ×1,55',1.725:'Nhiều · ×1,725',1.9:'Rất nhiều · ×1,9'},String(p.activity_factor||''))}</div>${button('Ước tính BMR/TDEE','estimate-energy','','chart','type="button"')}<p class="form-note">Ước tính theo Mifflin–St Jeor, TDEE = BMR × hệ số vận động dự kiến; không phải số đo. <a href="https://pubmed.ncbi.nlm.nih.gov/2305711/" target="_blank" rel="noopener">Nguồn công thức</a>. Bạn có thể sửa kết quả trước khi lưu.</p></details><details id="macro-targets" class="settings-details" ${prefill.macroTargets?'open':''}><summary>Mục tiêu dinh dưỡng (không bắt buộc)</summary>${selectField('Hướng mục tiêu để ước tính','macro_goal',{'':'Chọn mục tiêu',loss:'Giảm mỡ',gain:'Tăng cơ',maintain:'Duy trì / tăng sức mạnh',recomp:'Tăng cơ và giảm mỡ'},targets.goal?.macro_goal||suggestMacroGoal(p.training_goal))}${button('Ước tính target macro','estimate-macros','','chart','type="button"')}<p id="macro-estimate-note" class="form-note" role="status"></p><details class="macro-method"><summary>Cách tính &amp; nguồn tham khảo</summary><p class="form-note">Gợi ý khởi điểm: giảm mỡ −15% TDEE, tăng cơ +10%, duy trì/sức mạnh hoặc tăng cơ giảm mỡ = TDEE. Protein 2 g/kg khi giảm mỡ hoặc tăng cơ giảm mỡ, còn lại 1,8 g/kg; fat 25% kcal; carbs nhận kcal còn lại. Các preset là lựa chọn của app trong phạm vi tham khảo, không phải công thức tối ưu cho mọi người. Dùng cân nặng hiện tại; cân nặng đích không được coi là cân nặng hiện tại. TDEE đã gồm vận động. Chỉ dành cho người trưởng thành khỏe mạnh; nếu có chỉ định dinh dưỡng riêng, nhập thủ công.</p><p class="form-note"><a href="https://pubmed.ncbi.nlm.nih.gov/28642676/" target="_blank" rel="noopener">ISSN: protein</a> · <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5470183/" target="_blank" rel="noopener">ISSN: năng lượng</a> · <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC6680710/" target="_blank" rel="noopener">Dinh dưỡng tập tạ</a> · <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC4033492/" target="_blank" rel="noopener">Phân bổ fat/carbs</a>. Theo dõi cân nặng trung bình và hiệu suất tập 2–3 tuần để chỉnh.</p></details><div class="field-row">${field('Năng lượng / ngày (kcal)','kcal_target','number',targets.kcal_target??'','','inputmode="numeric" min="0" max="100000" step="1"')}${field('Protein / ngày (g)','protein_target','number',targets.protein_target??'','','inputmode="decimal" min="0" max="100000" step="0.1"')}${field('Carbs / ngày (g)','carbs_target','number',targets.goal?.carbs_target??'','','inputmode="decimal" min="0" max="100000" step="0.1"')}${field('Fat / ngày (g)','fat_target','number',targets.goal?.fat_target??'','','inputmode="decimal" min="0" max="100000" step="0.1"')}</div><p class="form-note">Lưu một lần để dùng target này trên tất cả các ngày, kể cả ngày cũ. Để trống để bỏ target; app không tự lấy TDEE làm mức ăn mục tiêu.</p></details>`;
  }
  fields+=`<label class="field">Ghi chú<textarea name="notes" maxlength="2000" placeholder="Một điều bạn muốn nhớ…">${esc(r.notes||'')}</textarea></label>`;
  $('#editor').innerHTML=`<div class="dialog-inner"><div class="dialog-header"><div><p class="eyebrow">${state.mode==='demo'?'DỮ LIỆU MINH HỌA':state.mode==='local'?'LƯU TRÊN THIẾT BỊ':'NHẬT KÝ'}</p><h2 id="dialog-title">${record?'Chỉnh sửa nhật ký':title}</h2>${draft&&!record?'<p>Đã khôi phục nội dung đang nhập.</p>':''}</div><button class="close-button" data-action="close-editor" aria-label="Đóng">${icon('close')}</button></div><form id="entry-form"><div class="editor-fields">${fields}</div><div class="form-error" id="entry-error" role="alert"></div><div class="form-actions">${button('Để sau','close-editor','','', 'type="button"')}<button class="button primary" type="submit">${icon('check')}${table==='WebProfile'?'Lưu hồ sơ':'Lưu nhật ký'}</button></div></form></div>`;
  updateForm();$('#editor').showModal();
}
function setInput(s,i){return `<div class="set-row"><span class="set-num">${i+1}</span><input class="set-weight" type="number" inputmode="decimal" min="0" max="2000" step="0.1" value="${esc(s.weight_kg??'')}" placeholder="kg" aria-label="Số kg set ${i+1}"><input class="set-reps" type="number" inputmode="numeric" min="1" max="1000" step="1" value="${esc(s.reps??'')}" placeholder="reps" aria-label="Reps set ${i+1}"><button type="button" class="remove-set" data-action="remove-set" aria-label="Bỏ set ${i+1}">${icon('close')}</button></div>`;}
function renumberSets(){document.querySelectorAll('.set-row').forEach((row,i)=>{row.querySelector('.set-num').textContent=i+1;row.querySelector('.set-weight').setAttribute('aria-label','Số kg set '+(i+1));row.querySelector('.set-reps').setAttribute('aria-label','Reps set '+(i+1));row.querySelector('button').setAttribute('aria-label','Bỏ set '+(i+1));});}
function updateForm(){const f=$('#entry-form');if(!f||!editorContext)return;if(editorContext.table==='WebWorkouts'){const kind=f.elements.kind.value,sets=['strength','assisted','bodyweight'].includes(kind);$('#sets-section').hidden=!sets;$('#duration-section').hidden=kind!=='cardio';$('#rest-note').hidden=kind!=='rest';$('#walking-section').hidden=kind!=='cardio'||!isWalking(f.elements.exercise.value);['incline','speed'].forEach(k=>f.elements[k].disabled=$('#walking-section').hidden);f.elements.exercise.required=kind!=='rest';f.elements.duration_min.required=kind==='cardio';f.elements.duration_min.disabled=kind!=='cardio';document.querySelectorAll('.set-row input').forEach(input=>{const disabled=!sets,optional=kind==='bodyweight'&&input.classList.contains('set-weight');input.disabled=disabled;input.required=!disabled&&!optional;});$('#kg-label').textContent=kind==='assisted'?'TRỢ LỰC (KG)':kind==='bodyweight'?'TẠ THÊM (KG)':'TẠ NGOÀI (KG)';$('#load-help').textContent=kind==='assisted'?'Nhập số kg trợ lực của máy. Ít trợ lực hơn ở cùng reps là tiến bộ; không cộng vào volume tạ ngoài.':kind==='bodyweight'?'Ghi reps với trọng lượng cơ thể. Nếu ôm hoặc đeo thêm tạ, nhập số kg tạ thêm; để trống nếu không. Kcal tính theo cân nặng cơ thể cộng tạ thêm.':'Nhập kg tạ ngoài. Với tạ đôi, dùng một quy ước nhất quán giữa các buổi.';}
  if(editorContext.table==='WebMeals'){const skipped=f.elements.skipped.checked;$('#nutrition-fields').hidden=skipped;f.elements.food.required=!skipped;['kcal','protein','carbs','fat','nutrition_source'].forEach(k=>f.elements[k].disabled=skipped);}
}
function formRecord(){const f=$('#entry-form'),o=editorContext.original||{};if(editorContext.table==='Archive')return {...o,date:f.elements.date.value,title:f.elements.archive_title.value.trim(),payload:JSON.parse(f.elements.archive_payload.value),updated_at:new Date().toISOString(),_originalUpdatedAt:o.updated_at};const r={...o,id:editorContext.id,date:f.elements.date.value,notes:f.elements.notes.value.trim(),created_at:editorContext.created_at,updated_at:new Date().toISOString(),deleted:false};const value=k=>f.elements[k].value.trim();if(editorContext.table==='WebMeals'){Object.assign(r,{meal:value('meal'),food:value('food'),portion:value('portion'),skipped:f.elements.skipped.checked,nutrition_source:value('nutrition_source')});['kcal','protein','carbs','fat'].forEach(k=>r[k]=r.skipped?'':value(k)===''?'':Number(value(k)));if(r.skipped){r.food='';r.portion='';r.nutrition_source='';}}
  if(editorContext.table==='WebWorkouts'){const kind=value('kind');Object.assign(r,{kind,exercise:kind==='rest'?'Ngày nghỉ':value('exercise'),sets_json:JSON.stringify(['strength','assisted','bodyweight'].includes(kind)?[...document.querySelectorAll('.set-row')].map(row=>({weight_kg:row.querySelector('.set-weight').value===''?'':Number(row.querySelector('.set-weight').value),reps:row.querySelector('.set-reps').value===''?'':Number(row.querySelector('.set-reps').value)})):[]),duration_min:kind==='cardio'?Number(value('duration_min')):''});}
  if(editorContext.table==='WebWorkouts')Object.assign(r,applyWalkingSettings(r,{incline:value('incline'),speed:value('speed')}));
  if(editorContext.table==='WebProfile'){
    ['weight_kg','height_cm','kcal_target','protein_target'].forEach(k=>r[k]=value(k)===''?'':Number(value(k)));
    r.TDEE=value('tdee_kcal')===''?'':Number(value('tdee_kcal'));r.goal={bmr_kcal:value('bmr_kcal')===''?'':Number(value('bmr_kcal')),target_weight_kg:value('target_weight_kg')===''?'':Number(value('target_weight_kg')),training_goal:value('training_goal'),activity_factor:value('activity_factor')===''?'':Number(value('activity_factor')),macro_goal:value('macro_goal'),global_targets:true};r.goal.carbs_target=value('carbs_target')===''?'':Number(value('carbs_target'));r.goal.fat_target=value('fat_target')===''?'':Number(value('fat_target'));r.age=value('age')===''?'':Number(value('age'));r.gender=value('gender');
  }
  if(editorContext.table==='WebWorkouts'&&editorContext.original&&(['exercise','kind','sets_json','duration_min'].some(k=>String(r[k]??'')!==String(o[k]??''))||JSON.stringify(walkingSettings(r))!==JSON.stringify(walkingSettings(o)))){r.kcal_burned_est='';r.kcal_estimation_notes='';}
  if(o._row||o._revision)r._originalUpdatedAt=o.updated_at;
  return r;
}
function saveDraftNow(){if(isReadOnly()||!editorContext||editorContext.original||!$('#entry-form'))return;try{sessionStorage.setItem(draftKey(editorContext.table),JSON.stringify(formRecord()));}catch{}}
const scheduleSaveDraft=debounce(saveDraftNow,300);
function saveDraft(){scheduleSaveDraft.cancel();saveDraftNow();}
function closeEditor(){if(state.busy)return;saveDraft();$('#editor').close();editorContext=null;}
$('#editor').addEventListener('close',()=>{if(!onboardingDemoPlayer)startOnboardingDemo();});
async function submitEntry(e){e.preventDefault();if(state.busy)return;if(!writable({profile:editorContext?.table==='WebProfile'}))return;const error=$('#entry-error');error.textContent='';let saved=false;try{let r=formRecord();const table=editorContext.table;table==='Archive'?validateArchive(r):validateRecord(table,r);if(table==='WebProfile')validatePersonalProfile(r);state.busy=true;lockEditor(true);if(table==='WebWorkouts'){
      const fresh=await state.repo.load();const w=workoutWeight(fresh.WebProfile,r.date);if(w)r=estimateWorkoutBatch([r],{weight:w,exercises:fresh.ExerciseLibrary||[]})[0];const same=active(fresh.WebWorkouts).filter(x=>x.date===r.date&&x.id!==r.id);if(r.kind==='rest'&&same.length)throw Error('Ngày này đã có nhật ký tập/nghỉ. Hãy kiểm tra nhật ký trước.');if(r.kind!=='rest'&&same.some(x=>x.kind==='rest'))throw Error('Ngày này đang được đánh dấu nghỉ. Hãy xóa mục ngày nghỉ trước khi ghi bài tập.');
    }
    await state.repo.save(table,r);if(table==='WebProfile'&&state.repo.ownerUid===state.repo.uid){state.accountProfile=r;clearOwnProfileSkip();}saved=true;scheduleSaveDraft.cancel();try{sessionStorage.removeItem(draftKey(table));}catch{}$('#editor').close();editorContext=null;toast(saveMessage(state));await load();render();
  }catch(err){if(saved){state.connectionError='Đã lưu, nhưng chưa làm mới được dữ liệu: '+err.message;render();toast('Đã lưu. Hãy làm mới để cập nhật dashboard.',true);}else{error.textContent=firebaseError(err);saveDraft();}}finally{state.busy=false;lockEditor(false);}}
function lockEditor(locked){$('#editor').querySelectorAll('button,input,select,textarea').forEach(el=>el.disabled=locked);if(!locked)updateForm();}
function ask(title,message,actionText,callback,danger=false){const d=$('#confirm-dialog');d.innerHTML=`<div class="dialog-inner"><div class="dialog-header"><h2 id="confirm-title">${title}</h2><button class="close-button" data-action="cancel-confirm" aria-label="Đóng">${icon('close')}</button></div><p class="help-box">${message}</p><div class="form-error" role="alert"></div><div class="form-actions"><button class="button" data-action="cancel-confirm">Để sau</button><button class="button ${danger?'danger':'primary'}" id="confirm-action">${actionText}</button></div></div>`;d.showModal();$('#confirm-action').onclick=async()=>{if(state.busy)return;state.busy=true;d.querySelectorAll('button').forEach(b=>b.disabled=true);try{await callback();d.close();}catch(e){d.querySelector('.form-error').textContent=e.message;}finally{state.busy=false;d.querySelectorAll('button').forEach(b=>b.disabled=false);}};}
function resetAccountState(){
  saveDraft();quickInstance?.flushDrafts();
  ++authVersion;
  liveSync.stop();resumeRetry.reset();clearTimeout(expiryTimer);clearTimeout(persistTimer);
  clearClientLoad();stopOnboardingDemo();
  Object.assign(state,{
    repo:null,retrySession:null,cached:null,connected:false,initialized:false,authRestoring:false,
    data:emptyData(),accountProfile:{},localPending:0,connectionError:'',
    trainerClients:[],trainerClientsLoaded:false,trainerClientsLoading:false,trainerClientsOpen:false,viewingClient:null,
    adminLoaded:false,coachPlan:null,onboardingStep:null,onboardingRole:null,migration:null,
    dashboardDate:null,chartDay:null,date:today(),historyFrom:shiftDate(today(),-6),historyTo:today(),
    historyType:'all',search:'',exercise:'',
  });
  state.historyOpen.clear();state.historyTouched.clear();
  applyHistorySearch.cancel();searchComposing=false;lastCalendar=lastDashboardChart=null;
  onboardingRoleError=localError='';skippedProfileUid=null;adminUsers=[];
  clearOwnerDialogs();clearTimeout(toastTimer);$('#toast').textContent='';$('#toast').className='';
}
function connect({force=false}={}){return switchAccount({force});}
async function switchAccount({uid:targetUid='',email='',addNew=false,force=false,signOut=false}={}){
  if(state.busy||state.authRestoring)return;
  const app=inAppBrowser();
  if(app&&!force&&!signOut){toast(`Trình duyệt của ${app} chặn đăng nhập Google. Mở GymBro bằng ${platformOf()==='ios'?'Safari':'Chrome'}.`,true);render();return;}
  const currentUid=state.repo?.uid||state.retrySession?.service.auth.currentUser?.uid||'';
  if(targetUid&&targetUid===currentUid)return;
  const wasSigned=Boolean(currentUid);
  switchingFrom=wasSigned&&!signOut?{uid:currentUid,user:accountUser()}:null;
  state.busy=true;
  state.switchingAccount=addNew?'__add__':targetUid||'__login__';
  accountFlow=true;
  let signingOut=wasSigned||signOut;
  let restoreAfterFailure=false;
  try{
    resetAccountState();
    render();
    if(signingOut){await logoutFirebase();signingOut=false;}
    if(signOut){
      if(currentUid)clearSnapshot(localStorage,currentUid);
      toast('Đã đăng xuất.');
      return;
    }
    const service=await loginGoogle(!addNew&&email?{loginHint:email}:{});
    watchFirebase(service);
    accountFlow=false;
    switchingFrom=null;
    state.accountOpen=false;
    state.switchingAccount=null;
    const uid=service.auth.currentUser?.uid;
    await activateFirebase(service,{verified:true});
    if(uid&&state.repo?.uid===uid)toast(wasSigned?'Đã chuyển tài khoản.':'Đã đăng nhập.');
  }catch(e){
    state.connectionError=firebaseError(e);
    if(!state.repo){
      const service=await firebaseService().catch(()=>null);
      if(service)watchFirebase(service);
      restoreAfterFailure=signingOut&&Boolean(service?.auth.currentUser);
      if(keepForRetry(service,e))resumeRetry.failed();
    }
    if(accessStage(state)!=='login')toast(state.connectionError,true);
  }finally{
    accountFlow=false;
    switchingFrom=null;
    state.accountOpen=false;
    state.busy=false;
    state.switchingAccount=null;
    render();
    if(restoreAfterFailure)void restoreFirebase();
  }
}
// Signed in with Firebase but the network failed before a repository exists: keep a retry card.
// Metadata is only a display hint; activateFirebase still verifies the token before any read.
function keepForRetry(service,e){
  if(!service?.auth.currentUser||state.repo||!TRANSIENT.includes(e.code))return false;
  const expiresAt=Date.parse(service.auth.currentUser.metadata?.lastSignInTime)+SESSION_MS;
  if(sessionValid(expiresAt))state.retrySession={service,expiresAt};return !!state.retrySession;
}
async function activateFirebase(service,{verified=false}={}){
  const previousVersion=authVersion;
  if(!verified)await verifySession(service);
  if(previousVersion!==authVersion||state.mode!=='firebase')return;
  state.retrySession=null;
  const authUser=service.auth.currentUser;
  if(authUser?.uid)rememberAccount(localStorage,{uid:authUser.uid,email:authUser.email||'',display_name:authUser.displayName||'',photo_url:authUser.photoURL||''},Date.now());
  liveSync.stop();clearOwnerDialogs();stopOnboardingDemo();onboardingRoleError='';adminUsers=[];state.adminLoaded=false;state.coachPlan=null;state.trainerClients=[];state.trainerClientsLoaded=false;state.trainerClientsLoading=false;state.trainerClientsOpen=false;state.viewingClient=null;state.onboardingStep=null;state.onboardingRole=null;const generation=++authVersion;
  state.mode='firebase';state.repo=createRepository(service);const repo=state.repo;
  state.connected=true;state.authRestoring=false;state.initialized=false;state.connectionError='';
  const snap=readSnapshot(localStorage,Date.now(),repo.uid);
  if(snap){state.cached=snap;state.data=snap.data;state.accountProfile=latestProfile(snap.data.WebProfile);}
  else{state.cached=null;state.data=emptyData();state.accountProfile={};}
  clearTimeout(expiryTimer);expiryTimer=setTimeout(expireSession,Math.max(0,service.sessionExpiresAt-Date.now()));
  localError='';remember();render();
  try{
    // /v1/me keeps the account directory and role current; re-render once role resolves.
    repo.registerOwner().then(()=>{if(generation===authVersion&&state.mode==='firebase'&&state.repo===repo)render();}).catch(()=>{});const data=await repo.load();boot.mark('data');
    if(generation!==authVersion||state.mode!=='firebase'||state.repo!==repo)return;
    state.data=data;state.accountProfile=latestProfile(data.WebProfile);state.initialized=true;state.cached=null;resumeRetry.reset();if(document.visibilityState!=='hidden')liveSync.start(repo);render();void migrateWorkoutKcal(repo);void refreshLocalPending({defer:true});
  }catch(e){if(generation!==authVersion||state.repo!==repo)return;state.connectionError=e.message;state.initialized=false;resumeRetry.failed();render();throw e;}
}
async function loadTrainerClients({force=false}={}){
  const repo=state.repo;
  if(!state.connected||!repo?.isTrainer||typeof repo.listClients!=='function')return;
  if(state.trainerClientsLoading||(state.trainerClientsLoaded&&!force))return;
  const request={};
  state.trainerClientsLoading=request;renderChrome();
  const isCurrent=()=>state.repo===repo&&state.trainerClientsLoading===request;
  try{
    const list=await repo.listClients();
    if(!isCurrent())return;
    state.trainerClients=Array.isArray(list)?list:[];
    state.trainerClientsLoaded=true;
  }catch(e){
    if(isCurrent())toast(firebaseError(e),true);
  }finally{
    if(isCurrent()){state.trainerClientsLoading=false;renderChrome();}
  }
}
function coachPlanPage(){return renderCoachPlanPage({plan:state.coachPlan||{},esc,dateLabel,today:today()});}
function ensureCoachPlan(){
  const repo=state.repo;
  if(!repo)return;
  if(!state.coachPlan||state.coachPlan.uid!==repo.uid)state.coachPlan={uid:repo.uid,status:'idle',items:[],drafts:{},message:'',error:'',saving:'',selectedDate:'',addDate:'',selectedType:'',editingType:''};
  if(state.coachPlan.status==='idle')void loadCoachPlan();
}
async function loadCoachPlan(){
  const repo=state.repo;
  if(!coachPlanAllowed())return;
  const plan=state.coachPlan;
  plan.status='loading';plan.error='';
  try{
    const items=await repo.loadCoachPlan();
    if(state.repo!==repo||state.coachPlan!==plan||!coachPlanAllowed())return;
    plan.items=Array.isArray(items)?items:[];plan.status='ready';
  }catch(e){
    if(state.repo!==repo||state.coachPlan!==plan)return;
    plan.status='error';plan.error=firebaseError(e)||'Không tải được giáo án.';
  }
  if(route()==='coach-plan')render();
}
function selectCoachPlanTab(date,{focusTab=false,scroll=true}={}){
  const plan=state.coachPlan;
  if(!plan)return;
  plan.selectedDate=date;plan.message='';plan.error='';
  const tablist=document.querySelector('.coach-plan-tablist');
  if(!tablist){render();return;}
  const st=document.querySelector('.coach-plan-status');
  if(st){
    st.textContent='';
    const err=st.nextElementSibling;
    if(err?.matches('.form-note.error'))err.remove();
  }
  document.querySelectorAll('.coach-plan-tab').forEach(tab=>{const sel=tab.dataset.date===date;tab.setAttribute('aria-selected',sel?'true':'false');tab.tabIndex=sel?0:-1;});
  document.querySelectorAll('.coach-plan-panel').forEach(panel=>{if(panel.dataset.date===date)panel.removeAttribute('hidden');else panel.setAttribute('hidden','until-found');});
  const target=document.querySelector(`.coach-plan-tab[data-date="${date}"]`);
  if(focusTab)target?.focus();
  if(scroll)target?.scrollIntoView({block:'nearest',inline:'nearest'});
}
async function saveCoachPlanEntry({date,notes,dayType},addOnly=false){
  const repo=state.repo,plan=state.coachPlan;
  if(state.busy||!plan||!coachPlanAllowed()||plan.saving||!writable())return;
  if(!isValidLogDate(date)){plan.error='Chọn ngày hợp lệ.';plan.message='';render();return;}
  const existing=plan.items.find(i=>i.date===date);
  if(addOnly&&existing){plan.selectedDate=date;plan.error='';plan.message='Ngày này đã có trong giáo án.';render();return;}
  plan.saving=addOnly?'__add__':date;plan.error='';plan.message='';render();
  try{
    const res=await repo.saveCoachPlan(addOnly?{date,addOnly:true}:dayType!==undefined?{date,dayType}:{date,notes});
    if(state.repo!==repo||state.coachPlan!==plan)return;
    if(addOnly)plan.selectedDate=date;
    else if(dayType!==undefined){
      // Follow the edited session into its new group; the note draft stays untouched.
      plan.editingType='';plan.selectedDate=date;
      plan.selectedType=dayType.replace(/\s+/g,' ').trim()||autoDayType(existing?.workouts);
    }else delete plan.drafts[date];
    plan.saving='';plan.message=addOnly?(res?.added===false?'Ngày này đã có trong giáo án.':'Đã thêm buổi '+dateLabel(date)+'.'):dayType!==undefined?'Đã đổi loại ngày.':'Đã lưu ghi chú '+dateLabel(date)+'.';
    plan.status='idle';
  }catch(e){
    if(state.repo!==repo||state.coachPlan!==plan)return;
    plan.saving='';plan.error=firebaseError(e)||'Không lưu được. Thử lại.';
  }
  render();
}
function selectCoachPlanType(type){
  const plan=state.coachPlan;
  if(!plan)return;
  const wanted=String(type||'').toLocaleLowerCase('vi'),group=coachDayGroups(coachDays(plan.items)).find(g=>g.type.toLocaleLowerCase('vi')===wanted);
  if(!group)return;
  plan.selectedType=group.type;plan.selectedDate=group.days[0].date;plan.editingType='';plan.message='';plan.error='';
  render();
}
function toggleCoachPlanTypeEditor(date){
  const plan=state.coachPlan;
  if(!plan||!coachPlanAllowed()||!isValidLogDate(date))return;
  plan.editingType=plan.editingType===date?'':date;plan.message='';plan.error='';
  render();
  if(plan.editingType)document.querySelector('.coach-plan-type-form input[name="day_type"]')?.focus();
}
function repeatCoachSession(date){
  const repo=state.repo,plan=state.coachPlan;
  if(!plan||!coachPlanAllowed()||!isValidLogDate(date)||!writable())return;
  const target=today(),restError='Ngày này đang được đánh dấu nghỉ. Hãy xóa mục ngày nghỉ trước khi ghi bài tập.';
  const copies=repeatCoachWorkouts(plan.items.find(i=>i.date===date)?.workouts,{date:target,uid});
  if(!copies.length)return toast('Buổi này chưa có bài tập để chép.',true);
  const existing=filtered('WebWorkouts',target);
  if(existing.some(r=>r.kind==='rest'))return toast(restError,true);
  return ask('Tập lại buổi này hôm nay?',`Chép ${copies.length} bài từ ${dateLabel(date)} sang hôm nay (${dateLabel(target)}).${existing.length?` Hôm nay đã có ${existing.length} bài.`:''}`,'Chép sang hôm nay',async()=>{
    if(state.repo!==repo||!writable())return;
    const fresh=await repo.load();
    if(state.repo!==repo)return;
    if(active(fresh.WebWorkouts).some(r=>r.date===target&&r.kind==='rest'))throw Error(restError);
    const weight=workoutWeight(fresh.WebProfile,target);
    await repo.saveMany('WebWorkouts',weight?estimateWorkoutBatch(copies,{weight,exercises:fresh.ExerciseLibrary||[]}):copies);
    if(state.repo!==repo)return;
    await load();
    if(state.repo!==repo)return;
    state.date=target;location.hash='gym';toast('Đã chép buổi tập sang hôm nay.');
  });
}
async function loadAdminUsers(){
  const repo=state.repo;
  if(!state.connected||!isAdmin(repo?.s.auth.currentUser)||typeof repo?.listUsers!=='function')return;
  state.adminLoaded=true;
  try{
    const list=await repo.listUsers();
    if(state.repo!==repo)return;
    adminUsers=Array.isArray(list)?list:[];
    if(route()==='admin')render();
  }catch(e){
    if(state.repo===repo)toast(firebaseError(e),true);
  }
}
async function switchToOwnRepo(){
  if(!state.connected||!state.repo)return;
  const previous=state.repo,repo=createRepository(previous.s);
  const data=await repo.load();
  if(state.repo!==previous)return;
  clearOwnerDialogs();
  state.repo=repo;state.data=data;state.accountProfile=latestProfile(data.WebProfile);state.viewingClient=null;state.trainerClientsLoading=false;
  state.connectionError='';state.initialized=true;state.dashboardDate=null;state.chartDay=null;state.date=today();state.calDay=null;
  liveSync.start(repo);render();void migrateWorkoutKcal(repo);void refreshLocalPending({defer:true});toast('Đã quay về dữ liệu của bạn.');
}
function noteTargetLabel(kind,id){
  if(!kind||!id)return '';
  const row=(state.data[kind]||[]).find(x=>x.id===id);
  if(!row)return kind==='WebMeals'?'Món ăn':'Bài tập';
  return kind==='WebMeals'?(row.food||'Bữa ăn'):(row.kind==='rest'?'Ngày nghỉ':row.exercise||'Bài tập');
}
function openNoteDialog({note=null,date=state.date||today(),target_kind='',target_id=''}={}){
  if(!canWriteNotes())return toast('Bạn không có quyền ghi nhận xét.',true);
  if(note&&!canEditNote(note))return;
  if(!writable({profile:true,allowReadOnly:true}))return;
  const d=$('#note-dialog');if(!d)return;
  const isEdit=Boolean(note);
  const kind=isEdit?(note.target_kind||''):target_kind;
  const targetId=isEdit?(note.target_id||''):target_id;
  const noteDate=isEdit?note.date:(date||today());
  const targetName=noteTargetLabel(kind,targetId);
  noteContext={repo:state.repo,note,target_kind:kind,target_id:targetId};
  const dateField=kind||isEdit
    ?`<input type="hidden" name="date" value="${esc(noteDate)}"><p class="form-note">${kind?`Mục: <strong>${esc(targetName)}</strong> · `:''}${esc(dateLabel(noteDate))}</p>`
    :field('Ngày nhận xét (có thể chọn ngày tương lai)','date','date',noteDate,'','required');
  d.innerHTML=`<div class="dialog-inner"><div class="dialog-header"><div><p class="eyebrow">NHẬN XÉT HLV</p><h2 id="note-dialog-title">${isEdit?'Sửa nhận xét':kind?'Nhận xét cho mục nhật ký':'Nhận xét theo ngày'}</h2></div><button type="button" class="close-button" data-action="note-cancel" aria-label="Đóng">${icon('close')}</button></div><form id="note-form"><div class="editor-fields">${dateField}<label class="field">Nội dung nhận xét<textarea name="text" rows="5" maxlength="2000" required placeholder="Góp ý bữa ăn, kỹ thuật tập hoặc lịch tập sắp tới…">${esc(isEdit?note.text:'')}</textarea></label></div><div class="form-error" id="note-error" role="alert"></div><div class="form-actions">${button('Hủy','note-cancel','','','type="button"')}<button class="button primary" type="submit">${icon('check')}${isEdit?'Cập nhật':'Lưu nhận xét'}</button></div></form></div>`;
  d.showModal();
  d.querySelector('textarea[name="text"]')?.focus({preventScroll:true});
}
function closeNoteDialog(){if(state.busy)return;$('#note-dialog')?.close();noteContext=null;}
async function submitNote(e){
  e.preventDefault();if(state.busy||!noteContext)return;
  const {repo,note,target_kind,target_id}=noteContext;
  if(state.repo!==repo||!canWriteNotes()||(note&&!canEditNote(note))||!writable({profile:true,allowReadOnly:true}))return;
  const f=$('#note-form'),errEl=$('#note-error');if(errEl)errEl.textContent='';
  const date=f.elements.date.value.trim(),text=f.elements.text.value.trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){if(errEl)errEl.textContent='Chọn ngày hợp lệ.';return;}
  if(!text||text.length>2000){if(errEl)errEl.textContent='Nội dung nhận xét phải có từ 1 đến 2.000 ký tự.';return;}
  const payload={...note,date,text,target_kind,target_id};
  state.busy=true;
  $('#note-dialog').querySelectorAll('button,input,textarea').forEach(el=>el.disabled=true);
  try{
    await repo.saveNote(payload);
    if(state.repo!==repo)return;
    $('#note-dialog').close();noteContext=null;
    await load();render();toast(note?'Đã cập nhật nhận xét.':'Đã lưu nhận xét.');
  }catch(err){
    if(errEl)errEl.textContent=firebaseError(err);
  }finally{
    state.busy=false;
    $('#note-dialog')?.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=false);
  }
}
function deleteCoachNote(id){
  if(!canWriteNotes())return;
  const note=active(state.data.CoachNotes||[]).find(n=>n.id===id);
  if(!note||!canEditNote(note))return toast('Chỉ được xóa nhận xét do bạn viết.',true);
  const repo=state.repo;
  ask('Xóa nhận xét này?','Nhận xét sẽ bị ẩn khỏi nhật ký của học viên.','Xóa nhận xét',async()=>{
    if(state.repo!==repo||!canEditNote(note)||!writable({profile:true,allowReadOnly:true}))return;
    await repo.deleteNote(note);
    if(state.repo!==repo)return;
    await load();render();toast('Đã xóa nhận xét.');
  },true);
}
const TRAINER_FAB_ROUTES=new Set(['dashboard','eat','gym','history']);
function notesFabMode(){
  const stage=accessStage(state);
  if(['login','restoring','loading','error'].includes(stage))return null;
  if(state.repo&&state.repo.s.auth.currentUser?.uid!==state.repo.uid)return null;
  const ownData=state.repo?.ownerUid===state.repo?.uid;
  if(stage==='profile'&&ownData&&!profileSkipped()&&!['settings','admin'].includes(route())&&!isReadOnly()&&!active(state.data.CoachNotes||[]).length)return null;
  if(canWriteNotes())return TRAINER_FAB_ROUTES.has(route())&&(route()!=='history'||$('#cal-day-panel'))?'trainer':null;
  const currentUid=state.repo?.uid||state.cached?.uid||'';
  if(!isReadOnly()&&(!state.repo||ownData)&&currentUid&&active(state.data.CoachNotes||[]).length>0)return 'client';
  return null;
}
function selectedPageDate(){
  const r=route();
  if(r==='dashboard')return state.dashboardDate||today();
  if(r==='eat'||r==='gym')return state.date||today();
  if(r==='history')return state.historySelectedDate||state.calDay||today();
  return state.date||today();
}
function getNotesSeen(currentUid){
  const stored=readNotesSeen(localStorage,currentUid),memory=notesFabSeenMemory.get(currentUid)||'';
  return stored&&isNoteUnread({updated_at:stored},{lastSeen:memory})?stored:memory;
}
function markNotesSeen(currentUid,lastSeen){
  const ts=latestNoteTimestamp(state.data.CoachNotes,{currentUid,lastSeen});
  if(currentUid&&ts&&ts!==lastSeen){
    if(writeNotesSeen(localStorage,currentUid,ts))notesFabSeenMemory.delete(currentUid);
    else notesFabSeenMemory.set(currentUid,ts);
  }
}
function notesFabHost(){
  let root=$('#notes-fab-root');
  if(!root){
    root=document.createElement('div');
    root.id='notes-fab-root';
    root.className='notes-fab-root';
    root.hidden=true;
    root.innerHTML='<div class="notes-fab-backdrop" data-action="notes-fab-close" aria-hidden="true"></div><section id="notes-fab-panel" class="notes-fab-panel" role="dialog" aria-modal="true" aria-labelledby="notes-fab-title" tabindex="-1"></section><div class="notes-fab-trigger"></div>';
    document.body.append(root);
  }
  return root;
}
function syncNotesFab(){
  const mode=notesFabMode();
  const existing=$('#notes-fab-root');
  if(!mode){
    closeNotesFab({restoreFocus:false,update:false});
    if(existing){existing.hidden=true;existing.classList.remove('is-open');delete existing.dataset.mode;}
    return;
  }
  const root=notesFabHost();
  root.hidden=false;
  const trigger=root.querySelector('.notes-fab-trigger');
  const panel=root.querySelector('#notes-fab-panel');
  const currentUid=state.repo?.uid||state.cached?.uid||'';
  let unread=0;
  if(mode==='client'){
    const lastSeen=getNotesSeen(currentUid);
    if(notesFabOpen){
      for(const id of unreadNoteIds(state.data.CoachNotes,{currentUid,lastSeen}))notesFabUnreadIds.add(id);
      markNotesSeen(currentUid,lastSeen);
    }else unread=countUnreadNotes(state.data.CoachNotes,{currentUid,lastSeen});
  }
  if(root.dataset.mode!==mode||!trigger.querySelector('#notes-fab-btn')){
    trigger.innerHTML=renderNotesFabButton({mode,unreadCount:unread,open:notesFabOpen,icon,esc});
    panel.innerHTML='';
    delete panel.dataset.rendered;
    root.dataset.mode=mode;
  }else{
    const btn=trigger.querySelector('#notes-fab-btn');
    btn.setAttribute('aria-expanded',String(notesFabOpen));
    const label=mode==='trainer'
      ?'Nhận xét cho ngày đang chọn'
      :unread>0
        ?`Nhận xét từ huấn luyện viên (${unread} chưa đọc)`
        :'Nhận xét từ huấn luyện viên';
    btn.setAttribute('aria-label',label);
    const badge=btn.querySelector('.notes-fab-badge');
    if(badge){
      const nextText=formatBadgeCount(unread);
      if(badge.textContent!==nextText)badge.textContent=nextText;
    }
  }
  panel.inert=!notesFabOpen;
  trigger.inert=notesFabOpen;
  if(!notesFabOpen)root.classList.remove('is-open');
  if(!notesFabOpen)return;
  if(mode==='trainer'){
    const date=selectedPageDate();
    const enterToSend=canEnterToSend(window);
    const form=panel.querySelector('#notes-fab-form');
    if(form){
      const titleEl=panel.querySelector('#notes-fab-title');
      if(titleEl)titleEl.textContent=`Nhận xét cho ${dateLabel(date)}`;
      form.dataset.date=date;
      const hintEl=form.querySelector('.notes-fab-hint');
      if(hintEl)hintEl.textContent=trainerComposerHint(enterToSend);
      const historyWrap=panel.querySelector('.notes-fab-trainer-history');
      if(historyWrap)updateNotesFabContent(historyWrap,renderTrainerNotesHistory({allNotes:state.data.CoachNotes,selectedDate:date,data:state.data,canEditNote,esc,dateLabel}));
    }else{
      panel.innerHTML=renderTrainerNotesPanel({date,allNotes:state.data.CoachNotes,data:state.data,canEditNote,esc,dateLabel,icon,draft:notesFabDraft,enterToSend});
    }
  }else{
    const groups=groupClientNotes(state.data.CoachNotes,today());
    updateNotesFabContent(panel,renderClientNotesPanel({groups,data:state.data,unreadIds:notesFabUnreadIds,esc,dateLabel,icon}));
  }
  panel.style.setProperty('--notes-scale-x',56/Math.max(56,panel.offsetWidth));
  panel.style.setProperty('--notes-scale-y',56/Math.max(56,panel.offsetHeight));
  root.classList.add('is-open');
}
function updateNotesFabContent(container,html){
  if(container.dataset.rendered===html)return;
  const focused=container.contains(document.activeElement)?document.activeElement:null;
  const scroll=container.querySelector('.notes-fab-body')?.scrollTop;
  const historyScroll=container.querySelector('.notes-history-list')?.scrollTop;
  container.innerHTML=html;
  container.dataset.rendered=html;
  if(scroll){const body=container.querySelector('.notes-fab-body');if(body)body.scrollTop=scroll;}
  if(historyScroll){const list=container.querySelector('.notes-history-list');if(list)list.scrollTop=historyScroll;}
  if(focused){
    const match=[...container.querySelectorAll('button')].find(el=>el.dataset.action===focused.dataset.action&&el.dataset.id===focused.dataset.id&&el.dataset.noteId===focused.dataset.noteId);
    (match||$('#notes-fab-panel .notes-fab-close'))?.focus({preventScroll:true});
  }
}
function openNotesFab(){
  const mode=notesFabMode();
  if(!mode)return;
  closeAccount();
  closeTrainerClients();
  notesFabUnreadIds.clear();
  notesFabOpen=true;
  syncNotesFab();
  notesFabFocusFrame=requestAnimationFrame(()=>{
    notesFabFocusFrame=0;
    $('#notes-fab-panel .notes-fab-close')?.focus({preventScroll:true});
  });
}
function closeNotesFab({restoreFocus=true,update=true}={}){
  if(!notesFabOpen)return;
  cancelAnimationFrame(notesFabFocusFrame);notesFabFocusFrame=0;
  notesFabOpen=false;notesFabComposing=false;
  if(update)syncNotesFab();
  resumeRetry.closed();
  if(restoreFocus)$('#notes-fab-btn')?.focus({preventScroll:true});
}
async function submitNotesFab(e){
  e.preventDefault();
  if(state.busy)return;
  const repo=state.repo;
  if(!canWriteNotes()||!writable({profile:true,allowReadOnly:true}))return;
  const f=e.target;
  const errEl=f.querySelector('#notes-fab-error'),ta=f.elements.text;
  if(errEl)errEl.textContent='';
  const date=selectedPageDate(),text=(ta?.value||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){if(errEl)errEl.textContent='Chọn ngày hợp lệ.';return;}
  if(!text||text.length>2000){if(errEl)errEl.textContent='Nội dung nhận xét phải có từ 1 đến 2.000 ký tự.';return;}
  state.busy=true;
  f?.querySelectorAll('button,textarea').forEach(el=>el.disabled=true);
  try{
    await repo.saveNote({date,text,target_kind:'',target_id:''});
    if(state.repo!==repo)return;
    notesFabDraft='';
    ta.value='';
    try{await load();}catch{
      if(state.repo===repo)toast('Đã lưu nhận xét. Chưa làm mới được danh sách.',true);
      return;
    }
    if(state.repo===repo){render();toast('Đã lưu nhận xét.');}
  }catch(err){
    if(errEl)errEl.textContent=firebaseError(err);
  }finally{
    state.busy=false;
    f.querySelectorAll('button,textarea').forEach(el=>el.disabled=false);
  }
}
function clearNoteHighlight(){
  noteJump=null;
  clearTimeout(highlightTimer);cancelAnimationFrame(highlightFrame);
  highlightTimer=highlightFrame=0;
  $('.note-jump-highlight')?.classList.remove('note-jump-highlight');
}
function topNavOffset(){
  const gap=12;
  const sidebar=$('.sidebar');
  if(sidebar){
    const rect=sidebar.getBoundingClientRect();
    if(rect.height>0&&rect.top<window.innerHeight/2)return rect.bottom+gap;
  }
  const phoneBrand=$('.phone-brand');
  if(phoneBrand){
    const rect=phoneBrand.getBoundingClientRect();
    if(rect.height>0&&rect.top<window.innerHeight/2)return rect.bottom+gap;
  }
  return gap;
}
function scrollToDayPanel(panel){
  if(!panel)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const behavior=reduced?'auto':'smooth';
  const offset=topNavOffset();
  const shell=$('.shell');
  if(phoneChart.matches&&shell){
    const top=Math.max(0,shell.scrollTop+panel.getBoundingClientRect().top-shell.getBoundingClientRect().top-offset);
    shell.scrollTo({top,behavior});
  }else{
    const top=Math.max(0,window.scrollY+panel.getBoundingClientRect().top-offset);
    window.scrollTo({top,behavior});
  }
}
function applyPendingNoteHighlight(){
  if(!noteJump||route()!=='history'||state.historySelectedDate!==noteJump.date||highlightFrame)return;
  const targetInfo=noteJump;
  highlightFrame=requestAnimationFrame(()=>{
    highlightFrame=0;
    if(noteJump!==targetInfo||route()!=='history'||state.historySelectedDate!==targetInfo.date)return;
    const panel=$('#cal-day-panel');
    if(!panel)return;
    if(targetInfo.mode==='trainer'||!(targetInfo.targetKind&&targetInfo.targetId)){
      noteJump=null;
      scrollToDayPanel(panel);
      return;
    }
    let el=[...panel.querySelectorAll('[data-log-kind][data-log-id]')].find(n=>n.dataset.logKind===targetInfo.targetKind&&n.dataset.logId===targetInfo.targetId)||null;
    if(!el&&targetInfo.noteId){
      el=[...panel.querySelectorAll('[data-note-id]')].find(n=>n.dataset.noteId===targetInfo.noteId)||null;
    }
    if(!el){
      if(targetInfo.fetched){
        noteJump=null;
        scrollToDayPanel(panel);
      }
      return;
    }
    el.classList.add('note-jump-highlight');
    if(!highlightTimer){
      const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({behavior:reduced?'auto':'smooth',block:'center'});
      el.tabIndex=-1;
      el.focus({preventScroll:true});
      highlightTimer=setTimeout(clearNoteHighlight,2600);
    }
  });
}
async function jumpToClientNote({noteId='',date='',targetKind='',targetId=''}={}){
  const mode=notesFabMode();
  if(!notesFabOpen||!mode||!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
  const repo=state.repo,cached=state.cached;
  const cal=await calendarLoader.load();
  if(state.repo!==repo||state.cached!==cached||!notesFabOpen||notesFabMode()!==mode||!active(state.data.CoachNotes).some(n=>n.id===noteId))return;
  const trainerMode=mode==='trainer';
  if(!trainerMode)closeNotesFab({restoreFocus:false});
  clearNoteHighlight();
  const jump=noteJump={noteId,date,targetKind,targetId,fetched:false,mode};
  state.search='';
  const month=date.slice(0,7),week=cal.weekKey(date);
  state.calDay=date;
  state.historySelectedDate=date;
  state.calMonth=month;
  if(week)state.calWeek=week;
  if(!state.historyFrom||date<state.historyFrom)state.historyFrom=date;
  if(!state.historyTo||date>state.historyTo)state.historyTo=date;
  if(route()!=='history')location.hash='history';
  else render();
  applyPendingNoteHighlight();
  ensureRange(cal.shiftMonth(month,-1)+'-01').then(()=>{
    if(noteJump===jump){
      jump.fetched=true;
      applyPendingNoteHighlight();
    }
  });
}
async function refreshLocalPending(options){
  if(await updateLocalPending(state,localStorage,options)&&options?.defer)render();
}
let restoreTask=null;
function restoreFirebase(){if(!restoreTask)restoreTask=restoreFirebaseOnce().finally(()=>{restoreTask=null;});return restoreTask;}
function watchFirebase(service){
  if(authWatch)return;
  let observedUid=service.auth.currentUser?.uid;
  authWatch=service.authSDK.onAuthStateChanged(service.auth,user=>{
    const uid=user?.uid;
    if(uid!==service.auth.currentUser?.uid||uid===observedUid)return;
    observedUid=uid;
    if(state.mode!=='firebase'||accountFlow||(uid&&state.repo?.uid===uid))return;
    resetAccountState();state.accountOpen=false;state.authRestoring=Boolean(uid);render();
    if(!uid)return;
    void restoreFirebaseOnce();
  });
}
async function restoreFirebaseOnce(){
  const generation=authVersion;let service,uid;
  if(!state.retrySession){state.authRestoring=true;state.connectionError='';render();}
  try{
    service=await firebaseService();if(generation!==authVersion)return;
    boot.mark('firebase');watchFirebase(service);
    uid=service.auth.currentUser?.uid;
    if(uid){
      try{await verifySession(service);boot.mark('token');}
      catch(e){
        if(generation!==authVersion||uid!==service.auth.currentUser?.uid)return;
        if(TRANSIENT.includes(e.code))throw e;
        clearSnapshot(localStorage,uid);
        await withTimeout(()=>service.authSDK.signOut(service.auth)).catch(()=>{});
        if(generation===authVersion||!service.auth.currentUser){state.connectionError=e.message;state.authRestoring=false;render();}
        return;
      }
    }
    if(generation!==authVersion||uid!==service.auth.currentUser?.uid)return;
    state.authRestoring=false;
    if(uid&&state.mode==='firebase'&&state.repo?.uid!==uid)await activateFirebase(service,{verified:true});
    else{resumeRetry.reset();render();}
  }catch(e){if(generation!==authVersion&&(!uid||state.repo?.uid!==uid||service.auth.currentUser?.uid!==uid))return;state.authRestoring=false;if(state.mode==='firebase'){
    keepForRetry(service,e);state.connectionError=firebaseError(e);if(state.retrySession||state.cached)resumeRetry.failed();render();}}
}
async function selectImport(file){
  if(isReadOnly())return;
  pendingImport=null;
  const repo=state.repo,target=$('#migration-preview');
  if(!file||!target)return;
  try{
    if(file.size>15000000)throw Error('File quá lớn, tối đa 15 MB.');
    const text=await file.text();
    if(state.repo!==repo||isReadOnly()||!target.isConnected)return;
    pendingImport=validateBundle(JSON.parse(text));
    const totals=Object.entries(pendingImport.data).map(([t,rows])=>`${t}: ${rows.length}`).join(' · ');
    target.innerHTML=`<div class="help-box">${esc(totals)}<br>Chỉ nhập vào tài khoản ${esc(repo?.s.auth.currentUser?.email||'')}.</div><br>${button('Nhập dữ liệu vào '+backendName(),'import-bundle','primary','cloud')}<p id="import-progress" class="form-note"></p>`;
  }catch(e){target.textContent=e.message;}
}

// Cloudflare loads a recent window; older dates are paged in only when a view needs them.
async function ensureRange(from){const repo=state.repo;if(!repo?.ensureRange)return;try{const data=await repo.ensureRange(from);if(data&&state.repo===repo){state.data=data;render();}}catch(e){toast(e.message,true);}}
function ensureDashboardRange(){const chartEnd=chartEndDate(state.dashboardDate||today());return ensureRange(shiftDate(chartEnd,1-DASHBOARD_DAYS));}
async function exportData(){if(state.repo?.loadAll){const repo=state.repo,all=await repo.loadAll();if(state.repo===repo)state.data=all;}const data=Object.fromEntries(Object.keys(SCHEMAS).map(t=>[t,state.data[t].map(r=>cleanRecord(t,r))]));data.Archive=(state.data.Archive||[]).map(r=>cleanRecord('Archive',r));const blob=new Blob([JSON.stringify({app:'GymBro Web',version:2,mode:state.mode,exported_at:new Date().toISOString(),timezone:'Asia/Ho_Chi_Minh',data},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='gymbro-'+state.mode+'-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

const READ_ONLY_SAFE_ACTIONS=new Set(['coach-plan-type','coach-plan-select','coach-plan-retry','coach-plan-edit-workout','account-coach-plan','retry-connect','firebase-login','firebase-login-anyway','copy-link','disconnect','close-editor','cancel-confirm','chart-day','week-prev','week-next','week-today','cal-prev','cal-next','cal-today','cal-day','cal-log','account-view','account-settings','account-admin','account-refresh','account-switch','account-add','account-forget','dashboard-shift','dashboard-today','dashboard-pick-date','day-prev','day-next','day-today','view-workout-day','export','trainer-clients-toggle','trainer-clients-close','trainer-refresh-clients','trainer-open-client','exit-client-view','note-open','note-edit','note-delete','note-cancel','notes-fab-toggle','notes-fab-close','notes-fab-jump','onboard-select-role','onboard-back-role','onboard-skip-profile','onboard-demo-step','onboard-demo-toggle','onboard-demo-replay']);
async function action(el,e){const a=el.dataset.action;if(el.closest('.account-menu')&&!['account-switch','account-add','account-forget'].includes(a))state.accountOpen=false;if(state.busy&&!['cancel-confirm','notes-fab-close'].includes(a))return;if(['local','demo'].includes(a))throw Error('Cần đăng nhập Firebase để sử dụng.');if(!READ_ONLY_SAFE_ACTIONS.has(a)){if(!writable({profile:['new-profile','estimate-energy','admin-refresh','admin-owner','onboard-confirm-role','settings-switch-role'].includes(a)||el.closest('#entry-form')&&editorContext?.table==='WebProfile'}))return;}
  if(a==='onboard-select-role'){
    state.onboardingRole=el.dataset.role==='trainer'?'trainer':'client';
    onboardingRoleError='';
    render();
    $(`[data-action="onboard-select-role"][data-role="${state.onboardingRole}"]`)?.focus({preventScroll:true});
    return;
  }
  if(a==='onboard-back-role'){state.onboardingStep=1;return render();}
  if(a==='onboard-skip-profile'){
    if(state.repo?.ownerUid!==state.repo?.uid||!state.repo?.uid||isReadOnly())return;
    if(!markProfileSkipped(localStorage,state.repo.uid))skippedProfileUid=state.repo.uid;
    return render();
  }
  if(a==='onboard-demo-step'){onboardingDemoPlayer?.goTo(Number(el.dataset.step));return;}
  if(a==='onboard-demo-toggle'){onboardingDemoPlayer?.toggle();return;}
  if(a==='onboard-demo-replay'){onboardingDemoPlayer?.replay();return;}
  if(a==='onboard-confirm-role'){
    const repo=state.repo;
    if(!canSwitchOwnRoleInSettings(repo))return;
    const role=defaultOnboardingRole(repo,state.onboardingRole);
    onboardingRoleError='';
    const saveRole=async()=>{
      if(state.repo!==repo)return;
      try{await repo.setOwnRole(role);}catch(e){throw Error(firebaseError(e));}
      if(state.repo!==repo)return;
      state.onboardingRole=role;state.onboardingStep=2;
      state.trainerClients=[];state.trainerClientsLoaded=false;state.trainerClientsLoading=false;
    };
    if(role!==repo.role&&(repo.isTrainer||state.onboardingStep===1)){
      const copy=roleSwitchConfirmCopy(role);
      return ask(copy.title,copy.message,copy.actionText,async()=>{await saveRole();render();},copy.danger);
    }
    state.busy=true;render();
    try{await saveRole();}
    catch(e){if(state.repo===repo)onboardingRoleError=e.message;}
    finally{state.busy=false;if(state.repo===repo)render();}
    return;
  }
  if(a==='settings-switch-role'){
    const repo=state.repo,targetRole=el.dataset.role==='trainer'?'trainer':'client';
    if(!canSwitchOwnRoleInSettings(repo)||repo.role===targetRole)return;
    const copy=roleSwitchConfirmCopy(targetRole);
    return ask(copy.title,copy.message,copy.actionText,async()=>{
      if(state.repo!==repo||!canSwitchOwnRoleInSettings(repo))return;
      try{await repo.setOwnRole(targetRole);}catch(e){throw Error(firebaseError(e));}
      if(state.repo!==repo)return;
      state.onboardingRole=targetRole;state.onboardingStep=2;
      state.trainerClients=[];state.trainerClientsLoaded=false;state.trainerClientsLoading=false;
      render();
      toast(targetRole==='trainer'?'Đã chuyển sang vai trò Huấn luyện viên.':'Đã chuyển sang vai trò Học viên.');
    },copy.danger);
  }
  if(a==='retry-connect'){toast('Đang kết nối lại…');return resumeFirebase();}
  if(a==='view-workout-day'){state.date=el.dataset.date||today();location.hash='gym';return;}
  if(a==='dashboard-shift'){try{state.dashboardDate=chooseDashboardDate(shiftDate(state.dashboardDate||today(),Number(el.dataset.days)),today(),{allowFuture:canWriteNotes()});}catch(e){return toast(e.message,true);}state.chartDay=null;render({resetChart:true});return ensureDashboardRange();}
  if(a==='dashboard-today'){state.dashboardDate=null;state.chartDay=null;return render({resetChart:true});}if(a==='dashboard-pick-date'){const field=$('#dashboard-date');$('#dashboard-date-field').hidden=false;field.focus();try{field.showPicker?.();}catch{}return;}
  if(a==='day-today'){state.date=today();render();return ensureRange(state.date);}
  if(a==='day-prev'||a==='day-next'){state.date=shiftDate(state.date,a==='day-prev'?-1:1);render();return ensureRange(state.date);}if(a==='new-meal'){if(route()==='dashboard'){state.date=state.dashboardDate||today();return (await getQuick()).open('meals',{date:state.date});}return (await getQuick()).open('meals');}if(a==='meal-for')return (await getQuick()).open('meals',{meal:el.dataset.meal});if(a==='food-preset')return (await getQuick()).open('meals',{text:el.dataset.food});if(a==='new-workout'){if(route()==='dashboard'){state.date=state.dashboardDate||today();return (await getQuick()).open('workouts',{date:state.date});}return (await getQuick()).open('workouts');}if(a==='new-profile')return openEditor('WebProfile',null,{date:today(),macroTargets:el.dataset.targets==='true'});if(a==='rest')return (await getQuick()).open('workouts',{text:'nghỉ',method:'text'});
  if(a==='close-editor')return closeEditor();if(a==='cancel-confirm'){if(!state.busy)$('#confirm-dialog').close();return;}
  if(a==='note-cancel')return closeNoteDialog();
  if(a==='notes-fab-toggle')return notesFabOpen?closeNotesFab({restoreFocus:true}):openNotesFab();
  if(a==='notes-fab-close')return closeNotesFab({restoreFocus:true});
  if(a==='notes-fab-jump')return jumpToClientNote({noteId:el.dataset.noteId||'',date:el.dataset.date||'',targetKind:el.dataset.targetKind||'',targetId:el.dataset.targetId||''});
  if(a==='note-open')return openNoteDialog({date:el.dataset.date||state.date||today(),target_kind:el.dataset.targetKind||'',target_id:el.dataset.targetId||''});
  if(a==='note-edit'){const note=active(state.data.CoachNotes||[]).find(n=>n.id===el.dataset.id);if(!note||!canEditNote(note))return toast('Chỉ được sửa nhận xét do bạn viết.',true);return openNoteDialog({note});}
  if(a==='note-delete')return deleteCoachNote(el.dataset.id);
  if(a==='trainer-clients-toggle'){const kb=e?.detail===0;return state.trainerClientsOpen?closeTrainerClients({restoreFocus:kb}):openTrainerClients({focus:kb?'first':'none'});}
  if(a==='trainer-clients-close')return closeTrainerClients({restoreFocus:true});
  if(a==='trainer-refresh-clients')return loadTrainerClients({force:true});
  if(a==='trainer-open-client'){
    if(!state.connected||!isTrainer())throw Error('Chỉ huấn luyện viên được xem dữ liệu học viên.');
    if(!writable({profile:true,allowReadOnly:true}))return;
    const targetUid=el.dataset.uid;if(!targetUid)return;
    const label=el.dataset.email||el.dataset.name||targetUid;
    state.trainerClientsOpen=false;
    state.busy=true;
    const token=startClientLoad(targetUid,label);
    render();
    let completed=false;
    try{
      const previous=state.repo,repo=createRepository(previous.s,targetUid);
      const data=await repo.load({onProgress:p=>{if(state.repo===previous)updateClientLoad(token,p);}});
      if(state.repo!==previous)return;
      clearOwnerDialogs();
      clearClientLoad(token);
      state.repo=repo;state.data=data;state.connectionError='';state.initialized=true;state.localPending=0;state.trainerClientsLoading=false;
      state.viewingClient={uid:targetUid,email:el.dataset.email||'',display_name:el.dataset.name||''};
      state.dashboardDate=null;state.chartDay=null;state.date=today();state.calDay=null;
      completed=true;
      liveSync.start(repo);state.historyFrom=shiftDate(today(),-29);state.historyTo=today();location.hash='history';render();
    }finally{
      state.busy=false;
      clearClientLoad(token);
      if(!completed)render();
    }
    return;
  }
  if(a==='exit-client-view'){if(!isReadOnly())return;closeTrainerClients();state.busy=true;try{await switchToOwnRepo();}finally{state.busy=false;}return;}
  if(a==='copy-link'){const url=appLink();try{await navigator.clipboard.writeText(url);toast('Đã sao chép liên kết. Dán vào trình duyệt để mở GymBro.');}catch{window.prompt('Sao chép liên kết này:',url);}return;}
  if(a==='firebase-login-anyway')return connect({force:true});
  if(a==='account-view'||a==='account-settings'){closeAccount();if(route()==='settings')return render();location.hash='settings';return;}
  if(a==='account-admin'){closeAccount();location.hash='admin';return;}
  if(a==='account-coach-plan'){closeAccount();if(state.coachPlan?.status==='ready')state.coachPlan.status='idle';if(location.hash==='#coach-plan')render();else location.hash='coach-plan';return;}
  if(a==='coach-plan-select'){if(state.coachPlan&&isValidLogDate(el.dataset.date))selectCoachPlanTab(el.dataset.date,{focusTab:false,scroll:true});return;}
  if(a==='coach-plan-type'){selectCoachPlanType(el.dataset.type);return;}
  if(a==='coach-plan-type-edit'){toggleCoachPlanTypeEditor(el.dataset.date);return;}
  if(a==='coach-plan-type-auto'){void saveCoachPlanEntry({date:el.dataset.date,dayType:''});return;}
  if(a==='coach-plan-repeat')return repeatCoachSession(el.dataset.date);
  if(a==='coach-plan-retry'){if(state.coachPlan)state.coachPlan.status='idle';render();return;}
  if(a==='coach-plan-edit-workout'){if(!coachPlanAllowed()||!isValidLogDate(el.dataset.date))return;state.date=el.dataset.date;location.hash='gym';ensureRange(state.date);return;}
  if(a==='account-refresh'){closeAccount();return refreshData();}
  if(a==='account-switch')return switchAccount({uid:el.dataset.uid||'',email:el.dataset.email||''});
  if(a==='account-add')return switchAccount({addNew:true});
  if(a==='account-forget'){
    const targetUid=el.dataset.uid||'';
    if(!targetUid)return;
    forgetAccount(localStorage,targetUid);
    if(accessStage(state)==='login')render();
    else renderChrome();
    return;
  }
  if(a==='week-prev'||a==='week-next'||a==='week-today'){
    const cal=await calendarLoader.load(),cur=cal.weekKey(today()),base=cal.validWeek(state.calWeek)?state.calWeek:cur,next=a==='week-today'?cur:cal.shiftWeek(base,a==='week-prev'?-1:1);
    clearNoteHighlight();
    state.calWeek=!next||(!canWriteNotes()&&next>cur)?cur:next;
    const monday=cal.weekMonday(state.calWeek);
    if(canWriteNotes()){
      const selected=state.historySelectedDate;
      const offset=selected&&cal.weekKey(selected)===base?(new Date(selected+'T12:00Z').getUTCDay()+6)%7:0;
      state.calDay=a==='week-today'?today():shiftDate(monday,offset);
      state.calMonth=cal.monthOf(state.calDay);
    }
    render();return ensureRange(monday);
  }
  if(a==='cal-prev'||a==='cal-next'||a==='cal-today'){const cal=await calendarLoader.load(),cur=cal.monthOf(today()),base=cal.validMonth(state.calMonth)?state.calMonth:cur,next=a==='cal-today'?cur:cal.shiftMonth(base,a==='cal-prev'?-1:1);clearNoteHighlight();state.calMonth=next>cur&&!canWriteNotes()?cur:next;state.calDay=null;render();return ensureRange(cal.shiftMonth(state.calMonth,-1)+'-01');}
  if(a==='cal-day'){
    const date=el.dataset.date,month=date?.slice(0,7),cal=lastCalendar?.cal;
    if(el.disabled||!cal?.validMonth(month)||(date>today()&&!canWriteNotes()))return;
    clearNoteHighlight();
    state.calDay=date;
    state.historySelectedDate=date;
    state.calMonth=month;
    const day=lastCalendar.days.find(d=>d.date===date),panel=$('#cal-day-panel');
    if(day&&panel){
      document.querySelectorAll('#history-results [data-action="cal-day"]').forEach(btn=>{
        const on=btn.dataset.date===state.calDay;
        btn.classList.toggle('selected',on);
        btn.setAttribute('aria-pressed',String(on));
      });
      panel.outerHTML=renderCalDayPanel(lastCalendar.cal,day,state.calDay,lastCalendar.targets);
      syncNotesFab();
      $('#cal-day-panel')?.scrollIntoView({behavior:'smooth',block:'nearest'});return;
    }
    render();$('#cal-day-panel')?.scrollIntoView({behavior:'smooth',block:'nearest'});
    return ensureRange(cal.shiftMonth(month,-1)+'-01');
  }
  if(a==='cal-log'){if(isReadOnly())return;state.date=el.dataset.date||today();location.hash=el.dataset.target==='gym'?'gym':'eat';return;}
  if(a==='chart-day'){
    state.chartDay=el.dataset.date;
    if(lastDashboardChart&&updateCompactChartSelection($('.energy-dashboard'),lastDashboardChart.days,{...lastDashboardChart,selectedDate:state.chartDay}))return;
    return render();
  }

  if(a==='edit'){const r=state.data[el.dataset.table].find(x=>x.id===el.dataset.id);if(r)return el.dataset.table==='Archive'?openArchiveEditor(r):openEditor(el.dataset.table,r);return;}
  if(a==='delete'){
    if(!writable())return;const table=el.dataset.table,r=state.data[table].find(x=>x.id===el.dataset.id);if(!r)return;
    return ask('Xóa mục nhật ký này?','Mục này sẽ được ẩn khỏi dashboard. Bản ghi vẫn được giữ với trạng thái deleted để có thể khôi phục trong dữ liệu gốc.','Xóa mục',async()=>{await state.repo.save(table,{...r,deleted:true,updated_at:new Date().toISOString(),_originalUpdatedAt:r.updated_at});await load();render();toast('Đã xóa mục khỏi nhật ký.');},true);
  }
  if(a==='estimate-macros'){const f=$('#entry-form');try{const result=estimateMacroTargets(Object.fromEntries(['weight_kg','tdee_kcal','bmr_kcal','age','macro_goal'].map(k=>[k,f.elements[k].value])));for(const k of ['kcal_target','protein_target','carbs_target','fat_target'])f.elements[k].value=result[k];$('#macro-estimate-note').textContent=result.note+' Bấm Lưu nhật ký để áp dụng lên Dashboard.';$('#entry-error').textContent='';saveDraft();}catch(e){$('#entry-error').textContent=e.message;}return;}
  if(a==='estimate-energy'){const f=$('#entry-form');try{const result=estimateEnergy(Object.fromEntries(['weight_kg','height_cm','age','gender','activity_factor'].map(k=>[k,f.elements[k].value])));f.elements.bmr_kcal.value=result.bmr_kcal;f.elements.tdee_kcal.value=result.tdee_kcal;$('#entry-error').textContent='';saveDraft();}catch(e){$('#entry-error').textContent=e.message;}return;}
  if(a==='fill-food'){$('#entry-form').elements.food.value=el.dataset.food;saveDraft();return;}
  if(a==='chinup-preset'){const f=$('#entry-form');f.elements.exercise.value='Kneeling easy chin-up';f.elements.kind.value='assisted';$('#sets-container').innerHTML=Array.from({length:3},(_,i)=>setInput({weight_kg:27.2,reps:12},i)).join('');updateForm();saveDraft();return;}
  if(a==='add-set'){const rows=[...document.querySelectorAll('.set-row')];if(rows.length>=50)return toast('Tối đa 50 set cho một lần lưu.',true);const last=rows.at(-1);$('#sets-container').insertAdjacentHTML('beforeend',setInput({weight_kg:last?.querySelector('.set-weight').value||'',reps:last?.querySelector('.set-reps').value||''},rows.length));updateForm();saveDraft();return;}
  if(a==='remove-set'){if(document.querySelectorAll('.set-row').length<=1)return toast('Cần giữ ít nhất một set.',true);el.closest('.set-row').remove();renumberSets();saveDraft();return;}
  if(a==='cf-migrate'||a==='cf-migrate-all'){const s=state.repo.s,on=m=>{const p=$('#cf-progress');if(p)p.textContent=m;};state.busy=true;try{on('Đang tải công cụ chuyển dữ liệu…');const {migrateOwner,migrateAll}=await migrateLoader.load();state.migration=a==='cf-migrate'?[{...await migrateOwner({service:s,uid:s.auth.currentUser.uid,apiBase:BACKEND.apiBase,onProgress:on}),email:s.auth.currentUser.email}]:await migrateAll({service:s,apiBase:BACKEND.apiBase,onProgress:on});}catch(e){on('');throw Error(firebaseError(e));}finally{state.busy=false;}render();const ok=state.migration.every(r=>r.match);return toast(ok?'Đã chuyển và đối chiếu khớp hoàn toàn.':'Đã chuyển, nhưng còn mục chưa khớp. Xem bảng đối chiếu.',!ok);}
  if(a==='export')return exportData();
  if(a==='admin-refresh')return loadAdminUsers();
  if(a==='admin-owner'){
    if(!isAdmin(state.repo?.s.auth.currentUser))throw Error('Chỉ admin được quản trị.');
    const targetUid=el.dataset.uid;if(!targetUid)return;
    const label=el.dataset.email||el.dataset.name||targetUid;
    state.busy=true;
    const token=startClientLoad(targetUid,label);
    render();
    let completed=false;
    try{
      const previous=state.repo,repo=createRepository(previous.s,targetUid);
      const data=await repo.load({onProgress:p=>{if(state.repo===previous)updateClientLoad(token,p);}});
      if(state.repo!==previous)return;
      clearOwnerDialogs();
      clearClientLoad(token);
      state.repo=repo;state.data=data;state.viewingClient=null;state.connectionError='';state.initialized=true;
      if(repo.ownerUid===repo.uid)state.accountProfile=latestProfile(data.WebProfile);
      completed=true;
      liveSync.start(repo);state.localPending=0;state.historyFrom=shiftDate(today(),-29);state.historyTo=today();location.hash='history';render();void migrateWorkoutKcal(repo);
    }finally{
      state.busy=false;
      clearClientLoad(token);
      if(!completed)render();
    }
    return;
  }
  if(a==='firebase-login')return connect();
  if(a==='import-bundle'){
    if(!pendingImport||!writable())return;const bundle=pendingImport,repo=state.repo;if(repo.ownerUid!==repo.uid)throw Error('Quay về dữ liệu của mình trước khi migrate.');
    return ask('Nhập lịch sử vào '+backendName()+'?',`Nhập ${Object.values(bundle.data).reduce((n,rows)=>n+rows.length,0)} mục vào tài khoản ${esc(repo.s.auth.currentUser.email)}. Các ID đã có được bỏ qua; Sheets nguồn giữ nguyên. Có thể chạy lại nếu bị gián đoạn.`, 'Bắt đầu nhập',async()=>{
      const progress=$('#confirm-dialog .form-error');progress.style.display='block';
      const result=await repo.importBundle(bundle,p=>{progress.textContent=`Đang nhập ${p.done}/${p.total} · mới ${p.inserted} · đã có ${p.skipped}`;});
      await load();pendingImport=null;render();toast(`Đã nhập ${result.inserted} mục; bỏ qua ${result.skipped} mục đã có.`);
    });
  }
  if(a==='disconnect')return switchAccount({signOut:true});
  if(a==='repeat'){
    if(!writable())return;const rows=active(state.data.WebWorkouts).filter(r=>r.kind!=='rest'&&r.date<state.date);const last=rows.map(r=>r.date).sort().at(-1);if(!last)return toast('Chưa có buổi tập trước ngày đang chọn để lặp lại.',true);const list=rows.filter(r=>r.date===last);const plans=repeatCoachWorkouts(list,{date:state.date,uid});
    return ask('Lặp buổi tập gần nhất?',`Sao chép ${list.length} bài từ ${dateLabel(last)} sang ${dateLabel(state.date)} với số kg và reps cũ. Dùng khi bạn đã hoàn thành buổi tập; có thể sửa từng bài sau đó.`, 'Ghi lại buổi tập',async()=>{const fresh=await state.repo.load();if(active(fresh.WebWorkouts).some(r=>r.date===state.date&&r.kind==='rest'))throw Error('Ngày đang chọn được đánh dấu nghỉ. Hãy sửa mục ngày nghỉ trước.');const w=workoutWeight(fresh.WebProfile,state.date),toSave=w?estimateWorkoutBatch(plans,{weight:w,exercises:fresh.ExerciseLibrary||[]}):plans;for(const r of toSave)await state.repo.save('WebWorkouts',r);await load();render();toast('Đã sao chép buổi tập.');});
  }
  if(a==='upload-local'){
    if(!writable())return;if(state.repo.ownerUid!==state.repo.uid)throw Error('Quay về dữ liệu của mình trước khi chuyển log.');const local=await new LocalRepository(localStorage).load();const bundle=validateBundle({app:'GymBro Web',version:2,data:local});
    return ask('Chuyển log trên thiết bị?',`Chuyển ${Object.values(bundle.data).reduce((n,r)=>n+r.length,0)} mục thật vào ${backendName()}. Không bao gồm dữ liệu mẫu. ID đã có được bỏ qua.`, 'Chuyển dữ liệu',async()=>{const repo=state.repo;const r=await transferLocalData(new LocalRepository(localStorage),repo);await load();await refreshLocalPending();render();toast(`Đã chuyển ${r.inserted} mục vào ${backendName()}; ${r.skipped} mục đã có.`);});
  }
}

let searchComposing=false;
function renderHistoryResults(){
  const results=$('#history-results');
  if(route()==='history'&&results){
    results.innerHTML=historyResultsBody();
    syncNotesFab();
    applyPendingNoteHighlight();
  }
}
const applyHistorySearch=debounce(renderHistoryResults,150);
function setHistorySearch(value){state.search=value;applyHistorySearch();}
const QUICK_INTENT='[data-quick],[data-action="new-meal"],[data-action="new-workout"],[data-action="meal-for"],[data-action="food-preset"],[data-action="rest"]';
function preloadForTarget(target){
  if(!target?.closest)return;
  if(target.closest(QUICK_INTENT))quickModLoader.preload();
  if(target.closest('[data-route="history"]'))calendarLoader.preload();
  if(target.closest('[data-route="settings"],[data-action="account-view"],[data-action="account-settings"],#account-button'))firebaseUiLoader.preload();
  if(target.closest('[data-action="cf-migrate"],[data-action="cf-migrate-all"]'))migrateLoader.preload();
}
document.addEventListener('pointerdown',e=>preloadForTarget(e.target),{passive:true,capture:true});
document.addEventListener('pointerover',e=>preloadForTarget(e.target),{passive:true});
document.addEventListener('focusin',e=>preloadForTarget(e.target));
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-action]');
  if(el){e.preventDefault();Promise.resolve(action(el,e)).catch(err=>toast(err.message,true));return;}
  if(!quickInstance){
    const qEl=e.target.closest('[data-quick]');
    if(qEl){e.preventDefault();getQuick().then(q=>q.trigger(qEl)).catch(err=>toast(err.message,true));}
  }
});
document.addEventListener('toggle',e=>{const d=e.target;if(d.classList?.contains('history-day')){state.historyTouched.add(d.dataset.date);if(d.open)state.historyOpen.add(d.dataset.date);else state.historyOpen.delete(d.dataset.date);}if(d.classList?.contains('row-menu')&&d.open)document.querySelectorAll('.row-menu[open]').forEach(m=>{if(m!==d)m.open=false;});},true);
document.addEventListener('click',e=>{document.querySelectorAll('.row-menu[open]').forEach(m=>{if(!m.contains(e.target)||e.target.closest('.row-menu-list button'))m.open=false;});},true);
document.addEventListener('click',e=>{const trigger=e.target.closest('.dial-trigger'),inside=e.target.closest('.macro-dial');document.querySelectorAll('.macro-dial.open').forEach(d=>{if(d!==inside){d.classList.remove('open');d.querySelector('.dial-trigger')?.setAttribute('aria-expanded','false');}});if(trigger){const dial=trigger.closest('.macro-dial'),open=dial.classList.toggle('open');trigger.setAttribute('aria-expanded',String(open));}});
const WEEK_DETAILS='.week-tip-btn,.week-tip';
const openWeekDetails=()=>$('.week-col.tip-open');
function closeWeekDetails(col){
  col.classList.remove('tip-open');
  delete col.dataset.tipMode;
  col.querySelector('.week-tip-btn').setAttribute('aria-expanded','false');
}
function showWeekDetails(col,mode){
  const open=openWeekDetails();
  if(open&&open!==col)closeWeekDetails(open);
  col.classList.add('tip-open');
  col.dataset.tipMode=mode;
  col.querySelector('.week-tip-btn').setAttribute('aria-expanded','true');
}
document.addEventListener('pointerover',e=>{
  const col=e.target.closest('.week-col:not(.future)');
  if(e.pointerType==='mouse'&&col&&!col.contains(e.relatedTarget)&&!['pinned','focus'].includes(openWeekDetails()?.dataset.tipMode))showWeekDetails(col,'hover');
});
document.addEventListener('pointerout',e=>{
  const col=e.target.closest('.week-col.tip-open');
  if(e.pointerType==='mouse'&&col?.dataset.tipMode==='hover'&&!col.contains(e.relatedTarget))closeWeekDetails(col);
});
document.addEventListener('focusin',e=>{
  if(!e.target.matches('.week-tip-btn:focus-visible'))return;
  const col=e.target.closest('.week-col');
  if(col.dataset.tipMode!=='pinned')showWeekDetails(col,'focus');
});
document.addEventListener('focusout',e=>{
  const col=e.target.closest('.week-col.tip-open');
  if(col?.dataset.tipMode!=='focus')return;
  if(!col.contains(e.relatedTarget)||!e.relatedTarget.closest?.(WEEK_DETAILS))closeWeekDetails(col);
});
document.addEventListener('click',e=>{
  const open=openWeekDetails(),btn=e.target.closest('.week-tip-btn');
  if(btn){
    const col=btn.closest('.week-col');
    if(col===open&&col.dataset.tipMode==='pinned')closeWeekDetails(col);
    else showWeekDetails(col,'pinned');
  }else if(open&&!e.target.closest('.week-tip'))closeWeekDetails(open);
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  const dial=document.querySelector('.macro-dial.open');
  if(dial){dial.classList.remove('open');const t=dial.querySelector('.dial-trigger');t?.setAttribute('aria-expanded','false');t?.focus();}
  const col=openWeekDetails();
  if(col){
    if(col.querySelector('.week-tip').contains(document.activeElement))col.querySelector('.week-tip-btn').focus();
    closeWeekDetails(col);
  }
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){const m=document.querySelector('.row-menu[open]');if(m){m.open=false;m.querySelector('summary')?.focus();}}});
document.addEventListener('keydown',e=>{const tab=e.target.closest?.('.coach-plan-tab');if(!tab||route()!=='coach-plan'||!state.coachPlan)return;const tabs=[...document.querySelectorAll('.coach-plan-tab')],i=tabs.indexOf(tab);if(i<0)return;let n=-1;if(e.key==='ArrowDown'||e.key==='ArrowRight')n=(i+1)%tabs.length;else if(e.key==='ArrowUp'||e.key==='ArrowLeft')n=(i-1+tabs.length)%tabs.length;else if(e.key==='Home')n=0;else if(e.key==='End')n=tabs.length-1;if(n<0)return;e.preventDefault();const date=tabs[n].dataset.date;selectCoachPlanTab(date,{focusTab:true,scroll:true});});
document.addEventListener('beforematch',e=>{if(route()!=='coach-plan')return;const panel=e.target.closest?.('.coach-plan-panel[data-date]');if(panel&&state.coachPlan&&panel.dataset.date!==state.coachPlan.selectedDate){selectCoachPlanTab(panel.dataset.date,{focusTab:false,scroll:false});}});
document.addEventListener('input',e=>{const t=e.target;if(t.id==='coach-plan-date'&&state.coachPlan)state.coachPlan.addDate=t.value;if(t.closest?.('.coach-plan-note-form')&&state.coachPlan&&t.name==='notes')state.coachPlan.drafts[t.closest('form').dataset.date]=t.value;});
document.addEventListener('submit',e=>{if(e.target.id==='coach-plan-add-form'){e.preventDefault();void saveCoachPlanEntry({date:e.target.elements.date.value},true);return;}if(e.target.classList?.contains('coach-plan-note-form')){e.preventDefault();void saveCoachPlanEntry({date:e.target.dataset.date,notes:e.target.elements.notes.value.trim()});return;}if(e.target.classList?.contains('coach-plan-type-form')){e.preventDefault();void saveCoachPlanEntry({date:e.target.dataset.date,dayType:e.target.elements.day_type.value});return;}if(e.target.id==='entry-form')submitEntry(e);if(e.target.id==='note-form')submitNote(e);if(e.target.id==='notes-fab-form')submitNotesFab(e);});
async function handleAdminChange(t){
  const repo=state.repo;
  if(state.busy||!state.connected||!isAdmin(repo?.s.auth.currentUser))return;
  const uidTarget=t.dataset.uid,value=t.value;
  if(!uidTarget)return;
  let update,message;
  if(t.classList.contains('admin-role-select')){
    if(uidTarget===repo.uid||typeof repo.setRole!=='function')return;
    update=()=>repo.setRole(uidTarget,value);
    message='Đã cập nhật vai trò.';
  }else{
    if(typeof repo.assignTrainer!=='function'||typeof repo.unassignTrainer!=='function')return;
    const current=t.dataset.current||'';
    if(value===current)return;
    update=async()=>{
      if(current)await repo.unassignTrainer(uidTarget,current);
      if(value)await repo.assignTrainer(uidTarget,value);
    };
    message=value?'Đã gán huấn luyện viên.':'Đã gỡ huấn luyện viên.';
  }
  state.busy=true;t.disabled=true;
  try{
    await update();
    const users=await repo.listUsers();
    if(state.repo!==repo)return;
    adminUsers=users;toast(message);
  }catch(err){
    if(state.repo===repo){
      toast(firebaseError(err),true);
      try{const users=await repo.listUsers();if(state.repo===repo)adminUsers=users;}catch{}
    }
  }
  finally{state.busy=false;if(state.repo===repo)render();}
}
document.addEventListener('change',e=>{const t=e.target;if(t.id==='coach-plan-date'&&state.coachPlan){state.coachPlan.addDate=t.value;return;}if(t.classList?.contains('admin-role-select')||t.classList?.contains('admin-trainer-select')){void handleAdminChange(t);return;}if(t.id==='dashboard-date'){try{state.dashboardDate=chooseDashboardDate(t.value,today(),{allowFuture:canWriteNotes()});state.chartDay=null;render();ensureDashboardRange();}catch(e){toast(e.message,true);}return;}if(t.id==='migration-file'){selectImport(t.files[0]);return;}if(t.closest('#entry-form')){updateForm();saveDraft();return;}if(t.id==='log-date'){if(!t.value)return;state.date=t.value;render();return ensureRange(state.date);}if(t.id==='progress-exercise'){state.exercise=t.value;return render();}if(t.id==='cal-month'){calendarLoader.load().then(cal=>{if(cal.validMonth(t.value)&&(canWriteNotes()||t.value<=cal.monthOf(today()))){clearNoteHighlight();state.calMonth=t.value;state.calDay=null;render();ensureRange(cal.shiftMonth(t.value,-1)+'-01');}}).catch(err=>toast(err.message,true));return;}});
document.addEventListener('compositionstart',e=>{if(e.target.id==='history-search')searchComposing=true;if(e.target.id==='notes-fab-text')notesFabComposing=true;});
document.addEventListener('compositionend',e=>{if(e.target.id==='history-search'){searchComposing=false;setHistorySearch(e.target.value);}if(e.target.id==='notes-fab-text')notesFabComposing=false;});
document.addEventListener('keydown',e=>{
  if(e.target.id!=='notes-fab-text')return;
  if(!shouldSubmitOnEnter(e,{enterToSend:canEnterToSend(window),composing:notesFabComposing}))return;
  e.preventDefault();
  const form=e.target.closest('#notes-fab-form');
  if(form&&!state.busy)form.requestSubmit();
});
document.addEventListener('input',e=>{if(e.target.closest('#entry-form')){if(e.target.name==='exercise')updateForm();scheduleSaveDraft();}if(e.target.id==='history-search'&&!searchComposing&&!e.isComposing)setHistorySearch(e.target.value);if(e.target.id==='notes-fab-text')notesFabDraft=e.target.value;});
$('#editor').addEventListener('cancel',e=>{e.preventDefault();closeEditor();});$('#note-dialog')?.addEventListener('cancel',e=>{e.preventDefault();closeNoteDialog();});$('#confirm-dialog').addEventListener('cancel',e=>{if(state.busy)e.preventDefault();});
async function refreshData(){if(state.busy)return;if(['cached','error'].includes(accessStage(state))){resumeFirebase();return;}if(!writable({profile:true,allowReadOnly:true}))return;if(state.mode==='firebase'&&!state.connected){location.hash='settings';return toast('Đăng nhập Google để làm mới dữ liệu.',true);}state.busy=true;try{await load({force:true});state.connectionError='';if(state.mode==='firebase'){state.initialized=true;liveSync.start(state.repo);await refreshLocalPending();}render();toast('Đã làm mới dữ liệu.');}catch(e){state.connectionError=e.message;render();toast(e.message,true);}finally{state.busy=false;}}
// Account menu and trainer clients dropdown: toggle on trigger, close on outside click or Escape.
document.addEventListener('click',e=>{
  if(e.target.closest('#account-button')){
    if(state.switchingAccount)return;
    if(state.trainerClientsOpen)state.trainerClientsOpen=false;
    state.accountOpen=!state.accountOpen;
    renderChrome();
    return;
  }
  if(state.accountOpen&&!e.target.closest('.account-menu')&&!state.switchingAccount)closeAccount();
  if(state.trainerClientsOpen&&!e.target.closest('.trainer-nav,.phone-trainer-float,.trainer-nav-trigger,.phone-trainer-trigger,.trainer-clients-menu'))closeTrainerClients();
});
document.addEventListener('keydown',e=>{
  const trainerBtn=e.target.closest?.('#trainer-clients-button,#phone-trainer-clients-button');
  if(trainerBtn&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
    e.preventDefault();
    const target=e.key==='ArrowUp'?'last':'first';
    if(!state.trainerClientsOpen)openTrainerClients({focus:target});
    else if(!focusTrainerClientsMenuItem(target)&&state.trainerClientsLoading)trainerClientsPendingFocus=target;
    return;
  }
  if(state.trainerClientsOpen&&!document.querySelector('dialog[open]')){
    if(e.key==='Escape'){e.preventDefault();closeTrainerClients({restoreFocus:true});return;}
    if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&e.target.closest?.('.trainer-clients-menu')){
      const items=trainerClientsMenuItems();
      if(items.length){
        e.preventDefault();
        const idx=items.indexOf(document.activeElement);
        const next=e.key==='Home'?0:e.key==='End'?items.length-1:e.key==='ArrowDown'?(idx+1)%items.length:(idx-1+items.length)%items.length;
        items[next]?.focus({preventScroll:true});
        return;
      }
    }
  }
  if(e.key==='Escape'&&state.accountOpen&&!state.switchingAccount){closeAccount();$('#account-button')?.focus();return;}
  if(!notesFabOpen||document.querySelector('dialog[open]'))return;
  if(e.key==='Escape'){e.preventDefault();closeNotesFab();return;}
  if(e.key!=='Tab')return;
  const panel=$('#notes-fab-panel');
  const controls=[...panel.querySelectorAll('button:not(:disabled),textarea:not(:disabled)')];
  const boundary=e.shiftKey?controls[0]:controls.at(-1);
  if(!controls.includes(document.activeElement)||document.activeElement===boundary){
    e.preventDefault();
    (e.shiftKey?controls.at(-1):controls[0])?.focus();
  }
});
for(const id of ['#note-dialog','#confirm-dialog'])$(id).addEventListener('close',()=>{
  const panel=$('#notes-fab-panel');
  if(notesFabOpen&&!document.querySelector('dialog[open]')&&!panel?.contains(document.activeElement))panel?.querySelector('.notes-fab-close')?.focus({preventScroll:true});
});
// A Google photo that fails to load falls back to the brand ring with no image.
document.addEventListener('error',e=>{if(e.target.classList?.contains('avatar-img'))e.target.replaceWith(Object.assign(document.createElement('span'),{className:'avatar-initials',textContent:'•'}));},true);
window.addEventListener('hashchange',()=>{if(location.hash==='#coach-plan'&&state.coachPlan?.status==='ready')state.coachPlan.status='idle';state.trainerClientsOpen=false;searchComposing=false;applyHistorySearch.cancel();if(route()!=='history')clearNoteHighlight();render();window.scrollTo({top:0});$('.shell').scrollTop=0;});
window.addEventListener('storage',async e=>{if(e.key===notesSeenKey(state.repo?.uid||state.cached?.uid))syncNotesFab();if(state.mode!=='firebase'&&e.key===state.repo?.key){try{await load();render();}catch(e){toast(e.message,true);}}});
const resumeRetry=createResumeRetry({run:()=>resumeFirebase(),visible:()=>document.visibilityState!=='hidden',blocked:()=>state.busy||notesFabOpen||['#editor','#note-dialog','#confirm-dialog','#quick-dialog'].some(id=>$(id)?.open)});
const liveSync=createLiveSync({isCurrent:repo=>state.mode==='firebase'&&state.connected&&state.repo===repo,onRows:(table,rows)=>{state.data[table]=rows;if(table==='WebProfile'&&state.repo?.ownerUid===state.repo?.uid)state.accountProfile=latestProfile(rows);render();},onError:e=>{state.connectionError='Tự đồng bộ tạm dừng: '+e.message;if(e.code==='auth/session-expired')expireSession();else resumeRetry.failed();render();}});
setRepo(state.mode);try{await load();}catch(e){localError=e.message;}
render();restoreFirebase();
if(typeof requestIdleCallback==='function')requestIdleCallback(()=>quickModLoader.preload(),{timeout:4000});
else setTimeout(()=>quickModLoader.preload(),2500);
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
watchForUpdates();

let resumeInFlight=null,hiddenAt=document.visibilityState==='hidden'?Date.now():null;
const RESUME_RELOAD_MS=5*60*1000;
async function resumeFirebase(){
  if(state.connected&&!sessionValid(state.repo?.s.sessionExpiresAt)){expireSession();return;}if(state.mode!=='firebase'||resumeInFlight||document.visibilityState==='hidden')return;if(state.busy){resumeRetry.defer();return;}
  if($('#editor').open||$('#note-dialog')?.open||$('#confirm-dialog').open||$('#quick-dialog')?.open){resumeRetry.defer();return;}
  const generation=authVersion;resumeInFlight=(async()=>{
    try{
      if(!state.connected||!state.repo){await restoreFirebase();return;}
      if(!state.initialized){await activateFirebase(state.repo.s);return;}
      const repo=state.repo,force=hiddenAt!==null&&Date.now()-hiddenAt>RESUME_RELOAD_MS;if(force)liveSync.stop();
      const data=await repo.load({force});if(state.repo!==repo||state.mode!=='firebase')return;
      state.data=data;state.connectionError='';if(document.visibilityState!=='hidden')hiddenAt=null;resumeRetry.reset();if(repo.ownerUid===repo.uid)state.accountProfile=latestProfile(data.WebProfile);if(document.visibilityState!=='hidden')liveSync.start(repo);render();void migrateWorkoutKcal(repo);void refreshLocalPending({defer:true});
    }catch(e){if(generation!==authVersion)return;if(e.code==='auth/session-expired'){expireSession();return;}state.connectionError=e.message;resumeRetry.failed();render();}
  })();try{await resumeInFlight;}finally{resumeInFlight=null;}
}
for(const id of ['#editor','#note-dialog','#confirm-dialog'])$(id)?.addEventListener('close',()=>resumeRetry.closed());
window.addEventListener('online',resumeFirebase);
setInterval(()=>{if(state.connected&&!sessionValid(state.repo?.s.sessionExpiresAt))expireSession();},60000);
window.addEventListener('offline',()=>{if(state.mode==='firebase'){state.connectionError='Mất mạng · Chưa thể gửi dữ liệu lên máy chủ. Bật mạng rồi lưu lại nội dung đang nhập.';renderChrome();}});
window.addEventListener('pageshow',e=>{if(e.persisted)resumeFirebase();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){scheduleSaveDraft.flush();hiddenAt??=Date.now();resumeRetry.pause();liveSync.stop();}else resumeFirebase();});
window.addEventListener('pagehide',()=>{scheduleSaveDraft.flush();hiddenAt??=Date.now();resumeRetry.pause();liveSync.stop();});

function adminPage(){if(!isAdmin(state.repo?.s.auth.currentUser))return empty('Không có quyền','Chỉ quản trị viên được mở màn hình này.');const canManageRoles=typeof state.repo?.setRole==='function'&&typeof state.repo?.assignTrainer==='function';const openingUid=state.openingOwner?.uid||'';const ownOpening=openingUid===state.repo.uid;const ownEmail=state.repo.s.auth.currentUser?.email||'';const ownBtn=ownOpening?button('<span class="btn-spinner" aria-hidden="true"></span>Đang mở…','admin-owner','primary is-loading','',`type="button" data-uid="${esc(state.repo.uid)}" data-email="${esc(ownEmail)}" disabled aria-disabled="true" aria-busy="true"`):button('Mở dữ liệu của mình','admin-owner','primary','history',`type="button" data-uid="${esc(state.repo.uid)}" data-email="${esc(ownEmail)}"${openingUid?' disabled aria-disabled="true"':''}`);return heading('','Quản trị','Quản lý dữ liệu, vai trò và phân công huấn luyện viên.',button('Làm mới danh sách','admin-refresh','','refresh'))+card('Tài khoản',`${adminUsers.length} tài khoản đã tải`,ownBtn+renderAdminUsersList({users:adminUsers,currentUid:state.repo.uid,canManageRoles,openingUid,esc,button}))+`<div class="help-box">Sau khi mở tài khoản, dùng Nhật ký để xem/sửa/xóa log, Tư liệu để sửa báo cáo và giáo án. Xóa là xóa mềm. Admin có thể đổi vai trò Học viên / Huấn luyện viên và gán tối đa 2 HLV cho từng học viên (kể cả chính tài khoản admin); quyền admin vẫn được máy chủ kiểm tra bằng email đã xác minh trong Firebase Auth.</div>`;}
function openArchiveEditor(r){if(!writable()||!isAdmin(state.repo?.s.auth.currentUser))return;editorContext={table:'Archive',original:r,id:r.id,created_at:r.created_at};$('#editor').innerHTML=`<div class="dialog-inner"><div class="dialog-header"><h2 id="dialog-title">Admin · Sửa tư liệu</h2><button data-action="close-editor" class="close-button" aria-label="Đóng">${icon('close')}</button></div><form id="entry-form">${field('Ngày','date','date',r.date,'','required')}${field('Tiêu đề','archive_title','text',r.title,'','required')}<label class="field">Nội dung JSON<textarea name="archive_payload" rows="14" required>${esc(JSON.stringify(r.payload,null,2))}</textarea></label><div class="form-error" id="entry-error" role="alert"></div><div class="form-actions"><button class="button primary" type="submit">Lưu thay đổi</button></div></form></div>`;$('#editor').showModal();}

function initScrollTop(){
  const shell=$('.shell');
  if(!shell)return;
  const sentinel=document.createElement('div');
  sentinel.className='scroll-top-sentinel';
  sentinel.setAttribute('aria-hidden','true');
  shell.prepend(sentinel);
  const btn=document.createElement('button');
  btn.id='scroll-top';
  btn.type='button';
  btn.className='scroll-top';
  btn.setAttribute('aria-label','Lên đầu trang');
  btn.title='Lên đầu trang';
  btn.setAttribute('aria-hidden','true');
  btn.tabIndex=-1;
  btn.innerHTML=icon('up');
  document.body.append(btn);
  const setVisible=on=>{
    btn.classList.toggle('visible',on);
    btn.setAttribute('aria-hidden',String(!on));
    btn.tabIndex=on?0:-1;
  };
  let observer=null;
  const observe=()=>{
    observer?.disconnect();
    observer=new IntersectionObserver((entries,source)=>{
      if(source!==observer)return;
      const entry=entries[entries.length-1];
      if(entry)setVisible(!entry.isIntersecting);
    },{root:phoneChart.matches?shell:null,rootMargin:'400px 0px 0px 0px',threshold:0});
    observer.observe(sentinel);
  };
  if(typeof IntersectionObserver==='function'){
    observe();
    phoneChart.addEventListener?.('change',observe);
  }else{
    let frame=0;
    const sync=()=>{frame=0;setVisible((phoneChart.matches?shell.scrollTop:window.scrollY)>400);};
    const onScroll=()=>{if(!frame)frame=requestAnimationFrame(sync);};
    window.addEventListener('scroll',onScroll,{passive:true});
    shell.addEventListener('scroll',onScroll,{passive:true});
    phoneChart.addEventListener?.('change',onScroll);
    onScroll();
  }
  btn.addEventListener('click',()=>{
    const behavior=matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth';
    window.scrollTo({top:0,behavior});
    shell.scrollTo({top:0,behavior});
    $('#main')?.focus({preventScroll:true});
  });
}

// Phones: tapping the bottom-bar tab you are already on scrolls its page back to the top.
document.addEventListener('click',e=>{
  const link=e.target.closest?.('.nav-link[data-route]');
  if(!link||!phoneChart.matches||link.dataset.route!==route())return;
  const shell=$('.shell');
  if(!shell||shell.scrollTop<=0)return;
  e.preventDefault();
  shell.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
});

installDialogViewport();
initScrollTop();
