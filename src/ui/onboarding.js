export const PROFILE_SKIP_PREFIX='gymbro.v2.profileSkip.';

export function profileSkipKey(uid){
  return uid?PROFILE_SKIP_PREFIX+uid:'';
}

export function isProfileSkipped(storage,uid){
  const key=profileSkipKey(uid);
  if(!key||!storage?.getItem)return false;
  try{return storage.getItem(key)==='1';}catch{return false;}
}

export function markProfileSkipped(storage,uid){
  const key=profileSkipKey(uid);
  if(!key||!storage?.setItem)return false;
  try{storage.setItem(key,'1');return true;}catch{return false;}
}

export function clearProfileSkip(storage,uid){
  const key=profileSkipKey(uid);
  if(!key||!storage?.removeItem)return false;
  try{storage.removeItem(key);return true;}catch{return false;}
}

export function canChooseOwnRole(repo){
  return Boolean(repo&&typeof repo.setOwnRole==='function'&&repo.role!=='admin');
}

export function canSwitchOwnRoleInSettings(repo){
  return Boolean(canChooseOwnRole(repo)&&!repo.readOnly&&repo.ownerUid===repo.uid);
}

export function resolveOnboardingStep(repo,step){
  if(!canChooseOwnRole(repo))return 2;
  return step===2?2:1;
}

export function defaultOnboardingRole(repo,picked){
  if(picked==='client'||picked==='trainer')return picked;
  return repo?.role==='trainer'?'trainer':'client';
}

export const ROLE_OPTIONS=[
  {
    id:'client',
    title:'Học viên',
    description:'Tự ghi ăn uống, tập luyện, xem nhận xét và lịch HLV.',
    note:'',
    icon:'user',
  },
  {
    id:'trainer',
    title:'Huấn luyện viên',
    description:'Cũng tự ghi nhật ký, xem và nhận xét học viên được admin gán.',
    note:'Admin sẽ gán học viên cho bạn.',
    icon:'gym',
  },
];

export function roleSwitchConfirmCopy(targetRole){
  if(targetRole==='client'){
    return {
      title:'Chuyển sang Học viên?',
      message:'Các học viên đang được gán cho bạn sẽ bị gỡ.',
      actionText:'Chuyển sang Học viên',
      danger:true,
    };
  }
  return {
    title:'Chuyển sang Huấn luyện viên?',
    message:'HLV hiện tại của bạn sẽ không còn xem được dữ liệu của bạn.',
    actionText:'Chuyển sang HLV',
    danger:true,
  };
}

export const PROFILE_DEMO_DURATIONS=[3200,3400,3200,3200];
export const PROFILE_DEMO_STEPS=[
  {step:1,label:'Cân nặng & chiều cao',caption:'Nhập cân nặng và chiều cao hiện tại của bạn'},
  {step:2,label:'Ước tính BMR/TDEE',caption:'Chưa biết BMR/TDEE? Bấm Ước tính để app tự tính'},
  {step:3,label:'Mục tiêu cá nhân',caption:'Đặt cân nặng mục tiêu và mục tiêu tập luyện'},
  {step:4,label:'Lưu hồ sơ',caption:'Lưu một lần — có thể chỉnh lại bất kỳ lúc nào'},
];

export const PAUSE_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>';
export const PLAY_SVG='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z"/></svg>';
const CHECK_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';

export function createOnboardingDemoPlayer({
  count=PROFILE_DEMO_STEPS.length,
  durations=PROFILE_DEMO_DURATIONS,
  loop=true,
  setTimer=(fn,ms)=>setTimeout(fn,ms),
  clearTimer=id=>clearTimeout(id),
  onScene=()=>{},
  onState=()=>{},
  reducedMotion=false,
  now=()=>Date.now(),
}={}){
  let scene=1,playing=false,started=false,timer=null,startedAt=0,remaining=null;
  const state=()=>({scene,playing,count,reducedMotion});
  const clear=()=>{if(timer!==null){clearTimer(timer);timer=null;}};
  const stepMs=n=>Array.isArray(durations)?(durations[n-1]??durations[0]??3200):durations;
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
      }else if(loop){
        scene=1;
        onScene(scene);
        onState(state());
        schedule();
      }else{
        playing=false;
        onState(state());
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
    if(!started){started=true;onScene(scene);}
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
    scene=next;remaining=null;started=true;
    onScene(scene);
    if(!reducedMotion){playing=true;schedule();}
    onState(state());
    return state();
  };
  const replay=()=>goTo(1);
  const toggle=()=>playing?pause():play();
  const stop=()=>{clear();playing=false;remaining=null;};
  return {play,pause,toggle,goTo,replay,stop,state};
}

export function renderProfileDemo({esc,icon}){
  const first=PROFILE_DEMO_STEPS[0];
  return `<div class="demo-wrap onboarding-demo"><div class="demo-stage onboarding-demo-stage" data-scene="1" role="img" aria-label="Minh họa bước 1 trên ${PROFILE_DEMO_STEPS.length}: ${esc(first.caption)}"><div class="demo-scene" data-for="1" aria-hidden="true"><div class="demo-card"><div class="demo-card-head"><span>Hồ sơ cá nhân</span><span class="demo-pill">1/4</span></div><div class="onb-mini-grid"><div class="onb-mini-field"><span>Cân nặng (kg)</span><strong class="onb-val onb-s1-a">68</strong></div><div class="onb-mini-field"><span>Chiều cao (cm)</span><strong class="onb-val onb-s1-b">172</strong></div></div></div><span class="demo-tap onb-tap-1"></span></div><div class="demo-scene" data-for="2" aria-hidden="true"><div class="demo-card"><div class="demo-card-head"><span>Chưa biết BMR/TDEE?</span><span class="demo-pill">2/4</span></div><span class="demo-btn primary onb-s2-btn">${icon('chart')}<span>Ước tính BMR/TDEE</span></span><div class="onb-mini-grid onb-s2-res"><div class="onb-mini-field ok"><span>BMR (ước tính)</span><strong>1.630 kcal</strong></div><div class="onb-mini-field ok"><span>TDEE (ước tính)</span><strong>2.527 kcal</strong></div></div></div><span class="demo-tap onb-tap-2"></span></div><div class="demo-scene" data-for="3" aria-hidden="true"><div class="demo-card"><div class="demo-card-head"><span>Mục tiêu của bạn</span><span class="demo-pill">3/4</span></div><div class="onb-mini-grid"><div class="onb-mini-field"><span>Cân nặng mục tiêu</span><strong class="onb-val onb-s3-a">64 kg</strong></div><div class="onb-mini-field"><span>Mục tiêu tập</span><strong class="onb-val onb-s3-b">Giảm mỡ, hít xà</strong></div></div></div><span class="demo-tap onb-tap-3"></span></div><div class="demo-scene" data-for="4" aria-hidden="true"><div class="demo-card"><div class="demo-card-head"><span>Sẵn sàng theo dõi</span><span class="demo-pill">4/4</span></div><div class="onb-mini-chips"><span class="demo-pill">68 → 64 kg</span><span class="demo-pill">TDEE 2.527</span></div><div class="demo-s4-foot"><span class="demo-btn primary onb-s4-save">${CHECK_SVG}<span>Lưu hồ sơ</span></span><span class="demo-done-badge onb-s4-done">${CHECK_SVG}<span>Đã lưu</span></span></div></div><span class="demo-tap onb-tap-4"></span></div></div><p class="demo-caption" aria-live="polite"><strong>Bước 1/${PROFILE_DEMO_STEPS.length}</strong> · ${esc(first.caption)}</p><div class="demo-controls"><div class="demo-dots" role="group" aria-label="Các bước minh họa">${PROFILE_DEMO_STEPS.map((s,i)=>`<button type="button" class="demo-dot${i===0?' active':''}" data-action="onboard-demo-step" data-step="${s.step}" aria-label="Bước ${s.step}: ${esc(s.label)}"${i===0?' aria-current="step"':''}></button>`).join('')}</div><div class="demo-actions"><button type="button" class="demo-control-btn demo-toggle" data-action="onboard-demo-toggle" aria-label="Tạm dừng" aria-pressed="false">${PAUSE_SVG}</button><button type="button" class="demo-control-btn demo-replay" data-action="onboard-demo-replay">${icon('refresh')}<span>Xem lại</span></button></div></div></div>`;
}

export function renderRoleStep({selectedRole='client',busy=false,error='',esc,icon,button}){
  const selected=selectedRole==='trainer'?'trainer':'client';
  const cards=ROLE_OPTIONS.map(opt=>{
    const on=opt.id===selected;
    return `<button type="button" aria-pressed="${on}" class="role-choice${on?' selected':''}" data-action="onboard-select-role" data-role="${opt.id}" ${busy?'disabled':''}><div class="role-choice-head"><span class="role-choice-icon">${icon(opt.icon)}</span><strong class="role-choice-title">${esc(opt.title)}</strong><span class="role-choice-check" aria-hidden="true">${on?CHECK_SVG:''}</span></div><p class="role-choice-desc">${esc(opt.description)}</p>${opt.note?`<small class="role-choice-note">${esc(opt.note)}</small>`:''}</button>`;
  }).join('');
  return `<section class="access-card onboarding-card"><p class="eyebrow">Bước 1/2 · Vai trò</p><h1>Chọn vai trò của bạn.</h1><p>Bạn có thể thay đổi vai trò bất kỳ lúc nào trong mục Thêm.</p><div class="role-grid" role="group" aria-label="Vai trò sử dụng">${cards}</div><p class="form-error" role="alert">${esc(error)}</p><div class="onboarding-actions">${button(busy?'Đang lưu…':'Tiếp tục','onboard-confirm-role','primary','arrow',`type="button"${busy?' disabled':''}`)}</div><div class="onboarding-footer">${button('Đăng xuất','disconnect','text-button','','type="button"')}</div></section>`;
}

export function renderProfileStep({showStepCount=false,esc,icon,button}){
  const eyebrow=showStepCount?'Bước 2/2 · Hồ sơ cá nhân':'Bước đầu tiên';
  return `<section class="access-card onboarding-card"><p class="eyebrow">${eyebrow}</p><h1>Hoàn tất hồ sơ của bạn.</h1><p>Thêm cân nặng, chiều cao, BMR/TDEE, cân nặng mục tiêu và mục tiêu tập luyện trước khi ghi nhật ký.</p>${renderProfileDemo({esc,icon})}<div class="onboarding-actions">${button('Nhập thông tin cá nhân','new-profile','primary','scale','type="button"')}${button('Để sau','onboard-skip-profile','','','type="button"')}</div><p class="form-note">BMR/TDEE có thể nhập số đã biết hoặc ước tính rồi chỉnh lại. Bạn có thể cập nhật hồ sơ bất kỳ lúc nào.</p><div class="onboarding-footer">${showStepCount?button('Đổi vai trò','onboard-back-role','text-button','left','type="button"'):''}${button('Đăng xuất','disconnect','text-button','','type="button"')}</div></section>`;
}

export function renderProfileReminder({button}){
  return `<section class="card profile-reminder" role="status"><div class="profile-reminder-body"><strong>Chưa có hồ sơ — kcal mục tiêu và TDEE sẽ trống</strong><p class="form-note">Cập nhật hồ sơ để theo dõi mục tiêu năng lượng và tính kcal tập luyện.</p></div>${button('Nhập thông tin cá nhân','new-profile','primary small','scale','type="button"')}</section>`;
}

export function renderSettingsRoleCard({repo,card,esc,icon}){
  if(!canSwitchOwnRoleInSettings(repo))return '';
  const current=repo.role==='trainer'?'trainer':'client';
  const subtitle=current==='trainer'?'Hiện tại: Huấn luyện viên':'Hiện tại: Học viên';
  const items=ROLE_OPTIONS.map(opt=>{
    const on=opt.id===current;
    return `<button type="button" class="role-choice compact${on?' selected':''}" data-action="settings-switch-role" data-role="${opt.id}" aria-pressed="${on}"><div class="role-choice-head"><span class="role-choice-icon">${icon(opt.icon)}</span><strong class="role-choice-title">${esc(opt.title)}</strong>${on?'<span class="chip role-active-chip">Đang dùng</span>':''}</div><p class="role-choice-desc">${esc(opt.description)}</p>${opt.note?`<small class="role-choice-note">${esc(opt.note)}</small>`:''}</button>`;
  }).join('');
  return card('Vai trò của bạn',subtitle,`<div class="role-grid settings-role-grid">${items}</div>`,'','settings-role-card');
}
