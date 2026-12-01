import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROFILE_SKIP_PREFIX,
  profileSkipKey,
  isProfileSkipped,
  markProfileSkipped,
  clearProfileSkip,
  canChooseOwnRole,
  canSwitchOwnRoleInSettings,
  resolveOnboardingStep,
  defaultOnboardingRole,
  roleSwitchConfirmCopy,
  PROFILE_DEMO_STEPS,
  createOnboardingDemoPlayer,
  renderRoleStep,
  renderProfileStep,
  renderProfileReminder,
  renderSettingsRoleCard,
} from '../src/ui/onboarding.js';
import {energyHero,renderEnergyHero,macroProgress,renderMacroDials,dashboardDay} from '../src/ui/dashboard.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>`<svg data-icon="${name}"></svg>`;
const button=(text,action,cls='',ico='',extra='')=>`<button class="button ${cls}" data-action="${action}" ${extra}>${text}</button>`;
const card=(title,subtitle,body,tools='',cls='')=>`<section class="card ${cls}"><h2>${title}</h2><p>${subtitle}</p>${tools}${body}</section>`;

function makeStorage(initial={}){
  const map=new Map(Object.entries(initial));
  return {
    getItem:k=>map.has(k)?map.get(k):null,
    setItem:(k,v)=>{map.set(k,String(v));},
    removeItem:k=>{map.delete(k);},
  };
}

test('profile skip helpers read, write, clear and swallow storage errors',()=>{
  assert.equal(profileSkipKey('u1'),PROFILE_SKIP_PREFIX+'u1');
  assert.equal(profileSkipKey(''),'');

  const storage=makeStorage();
  assert.equal(isProfileSkipped(storage,'u1'),false);
  assert.equal(markProfileSkipped(storage,'u1'),true);
  assert.equal(storage.getItem('gymbro.v2.profileSkip.u1'),'1');
  assert.equal(isProfileSkipped(storage,'u1'),true);
  assert.equal(isProfileSkipped(storage,'u2'),false);
  assert.equal(clearProfileSkip(storage,'u1'),true);
  assert.equal(isProfileSkipped(storage,'u1'),false);

  const broken={
    getItem(){throw Error('denied');},
    setItem(){throw Error('quota');},
    removeItem(){throw Error('denied');},
  };
  assert.equal(isProfileSkipped(broken,'u1'),false);
  assert.equal(markProfileSkipped(broken,'u1'),false);
  assert.equal(clearProfileSkip(broken,'u1'),false);
});

test('role capability and onboarding step resolution handle client, trainer, admin, and legacy repo',()=>{
  const clientRepo={uid:'u1',ownerUid:'u1',role:'client',readOnly:false,setOwnRole:async()=>{}};
  const trainerRepo={uid:'u2',ownerUid:'u2',role:'trainer',readOnly:false,setOwnRole:async()=>{}};
  const trainerViewingClient={uid:'u2',ownerUid:'u1',role:'trainer',readOnly:true,setOwnRole:async()=>{}};
  const adminRepo={uid:'a1',ownerUid:'a1',role:'admin',readOnly:false,setOwnRole:async()=>{}};
  const legacyRepo={uid:'u3',ownerUid:'u3',role:'client',readOnly:false};

  assert.equal(canChooseOwnRole(clientRepo),true);
  assert.equal(canChooseOwnRole(trainerRepo),true);
  assert.equal(canChooseOwnRole(adminRepo),false);
  assert.equal(canChooseOwnRole(legacyRepo),false);

  assert.equal(canSwitchOwnRoleInSettings(clientRepo),true);
  assert.equal(canSwitchOwnRoleInSettings(trainerRepo),true);
  assert.equal(canSwitchOwnRoleInSettings(trainerViewingClient),false);
  assert.equal(canSwitchOwnRoleInSettings(adminRepo),false);
  assert.equal(canSwitchOwnRoleInSettings(legacyRepo),false);

  assert.equal(resolveOnboardingStep(clientRepo,null),1);
  assert.equal(resolveOnboardingStep(clientRepo,2),2);
  assert.equal(resolveOnboardingStep(adminRepo,null),2);
  assert.equal(resolveOnboardingStep(legacyRepo,null),2);

  assert.equal(defaultOnboardingRole(clientRepo,null),'client');
  assert.equal(defaultOnboardingRole(trainerRepo,null),'trainer');
  assert.equal(defaultOnboardingRole(clientRepo,'trainer'),'trainer');
});

test('renderRoleStep renders both role cards, default selection, trainer note, and logout',()=>{
  const html=renderRoleStep({selectedRole:'trainer',error:'<lỗi>',esc,icon,button});
  assert.match(html,/Học viên/);
  assert.match(html,/Huấn luyện viên/);
  assert.match(html,/Admin sẽ gán học viên cho bạn\./);
  assert.match(html,/data-action="onboard-select-role" data-role="trainer"/);
  assert.match(html,/aria-pressed="true" class="role-choice selected" data-action="onboard-select-role" data-role="trainer"/);
  assert.match(html,/data-action="onboard-confirm-role"/);
  assert.match(html,/role="alert">&lt;lỗi&gt;/);
  assert.match(html,/data-action="disconnect"/);
});

test('renderProfileStep renders animated demo, profile CTA, skip button, back link, and logout',()=>{
  const withStep=renderProfileStep({showStepCount:true,esc,icon,button});
  assert.match(withStep,/Bước 2\/2/);
  assert.match(withStep,/onboarding-demo-stage/);
  assert.match(withStep,/data-for="4"/);
  assert.match(withStep,/Nhập thông tin cá nhân/);
  assert.match(withStep,/data-action="onboard-skip-profile"[^>]*>Để sau</);
  assert.match(withStep,/data-action="onboard-back-role"/);
  assert.match(withStep,/data-action="disconnect"/);

  const withoutStep=renderProfileStep({showStepCount:false,esc,icon,button});
  assert.match(withoutStep,/Bước đầu tiên/);
  assert.doesNotMatch(withoutStep,/data-action="onboard-back-role"/);
});

test('renderProfileReminder is non-dismissible and links to profile editor',()=>{
  const html=renderProfileReminder({button});
  assert.match(html,/Chưa có hồ sơ — kcal mục tiêu và TDEE sẽ trống/);
  assert.match(html,/data-action="new-profile"/);
  assert.doesNotMatch(html,/dismiss|close-reminder/i);
});

test('renderSettingsRoleCard and roleSwitchConfirmCopy follow role rules and warning text',()=>{
  const clientRepo={uid:'u1',ownerUid:'u1',role:'client',readOnly:false,setOwnRole:async()=>{}};
  const adminRepo={uid:'a1',ownerUid:'a1',role:'admin',readOnly:false,setOwnRole:async()=>{}};
  const legacyRepo={uid:'u3',ownerUid:'u3',role:'client',readOnly:false};

  const html=renderSettingsRoleCard({repo:clientRepo,card,esc,icon});
  assert.match(html,/Vai trò của bạn/);
  assert.match(html,/Hiện tại: Học viên/);
  assert.match(html,/data-action="settings-switch-role" data-role="client" aria-pressed="true"/);
  assert.match(html,/data-action="settings-switch-role" data-role="trainer" aria-pressed="false"/);
  assert.equal(renderSettingsRoleCard({repo:adminRepo,card,esc,icon}),'');
  assert.equal(renderSettingsRoleCard({repo:legacyRepo,card,esc,icon}),'');

  const toClient=roleSwitchConfirmCopy('client');
  assert.match(toClient.message,/Các học viên đang được gán cho bạn sẽ bị gỡ/);
  const toTrainer=roleSwitchConfirmCopy('trainer');
  assert.match(toTrainer.message,/HLV hiện tại của bạn sẽ không còn xem được dữ liệu của bạn/);
});

test('createOnboardingDemoPlayer loops across scenes and stays static under reduced motion',()=>{
  const timers=[];
  const seen=[];
  let nextId=1;
  const setTimer=(fn,ms)=>{const id=nextId++;timers.push({id,fn,ms,cleared:false});return id;};
  const clearTimer=id=>{const t=timers.find(x=>x.id===id);if(t)t.cleared=true;};

  const player=createOnboardingDemoPlayer({
    durations:[100,100,100,100],
    setTimer,
    clearTimer,
    onScene:n=>seen.push(n),
    reducedMotion:false,
  });
  player.play();
  assert.deepEqual(seen,[1]);
  for(let i=0;i<PROFILE_DEMO_STEPS.length;i++){
    const activeTimer=timers.findLast(t=>!t.cleared);
    activeTimer.cleared=true;
    activeTimer.fn();
  }
  assert.deepEqual(seen,[1,2,3,4,1]);
  player.stop();
  assert.ok(timers.every(t=>t.cleared));

  const reducedTimers=[];
  const reducedSeen=[];
  const reduced=createOnboardingDemoPlayer({
    setTimer:(fn,ms)=>{reducedTimers.push({fn,ms});return 1;},
    clearTimer:()=>{},
    onScene:n=>reducedSeen.push(n),
    reducedMotion:true,
  });
  reduced.play();
  assert.deepEqual(reducedSeen,[1]);
  assert.equal(reducedTimers.length,0);
  reduced.goTo(3);
  assert.deepEqual(reducedSeen,[1,3]);
  assert.equal(reducedTimers.length,0);
});

test('dashboard helpers render cleanly without NaN when WebProfile is empty',()=>{
  const day=dashboardDay({WebMeals:[],WebWorkouts:[],WebProfile:[]},'2026-12-01');
  const heroHtml=renderEnergyHero(energyHero(day.meals,day.profile),{isToday:true,readOnly:false});
  const dialsHtml=renderMacroDials(macroProgress(day.meals,day.profile));
  assert.doesNotMatch(heroHtml,/NaN/);
  assert.doesNotMatch(dialsHtml,/NaN/);
  assert.match(dialsHtml,/—/);
});
