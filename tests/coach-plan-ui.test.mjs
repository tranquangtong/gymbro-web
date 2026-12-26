import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canViewCoachPlan,dayLabel,formatCoachSet,renderCoachPlanPage} from '../src/ui/coach-plan.js';
import {renderAccountMenu} from '../src/ui/account-menu.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>`<svg data-icon="${n}"></svg>`;
const EMAIL='tongquangtran@gmail.com';
const ok={email:EMAIL,emailVerified:true,authUid:'u1',uid:'u1',ownerUid:'u1',connected:true,hasApi:true};
const render=plan=>renderCoachPlanPage({esc,today:'2026-12-06',plan});

const sample=()=>({status:'ready',items:[
  {date:'2026-12-05',notes:'<b>x</b>',workouts:[
    {exercise:'Squat',sets_json:JSON.stringify([{reps:10,weight_kg:60},{reps:8,weight_kg:70.5}]),notes:'nặng'},
    {exercise:'Chạy bộ',duration_min:20},
    {exercise:'Row',sets_json:'not json'},
    {exercise:'Pull',kind:'assisted',sets_json:JSON.stringify([{reps:5,weight_kg:25}])}
  ]},
  {date:'2026-12-03',notes:'',workouts:[]},
  {date:'2026-11-30',notes:'',workouts:[
    {exercise:'Squat',sets_json:JSON.stringify([{reps:10,weight_kg:55}])},
    {exercise:'Pull',kind:'assisted',sets_json:JSON.stringify([{reps:6,weight_kg:30}])}
  ]}
]});

test('access uses the Worker exact verified-email guard and matching live auth/repo UIDs',()=>{
  assert.equal(canViewCoachPlan(ok),true);
  assert.equal(canViewCoachPlan({...ok,emailVerified:false}),false);
  assert.equal(canViewCoachPlan({...ok,email:'x@example.com'}),false);
  assert.equal(canViewCoachPlan({...ok,email:EMAIL.toUpperCase()}),false);
  assert.equal(canViewCoachPlan({...ok,email:' '+EMAIL}),false);
  assert.equal(canViewCoachPlan({...ok,ownerUid:'u2'}),false);
  assert.equal(canViewCoachPlan({...ok,authUid:'u2'}),false);
  assert.equal(canViewCoachPlan({...ok,authUid:''}),false);
  assert.equal(canViewCoachPlan({...ok,connected:false}),false);
  assert.equal(canViewCoachPlan({...ok,hasApi:false}),false);
});

test('formatCoachSet keeps its text format',()=>{
  assert.equal(formatCoachSet({}),'Set 1: chưa ghi');
  assert.equal(formatCoachSet({reps:10,weight_kg:60},0),'Set 1: 10 reps × 60 kg');
});

test('dayLabel rules for special types, Cardio, regular types and existing Ngày prefix',()=>{
  assert.equal(dayLabel('Toàn thân'),'Toàn thân');
  assert.equal(dayLabel('Chưa phân loại'),'Chưa phân loại');
  assert.equal(dayLabel('Chưa có bài'),'Chưa có bài');
  assert.equal(dayLabel('Cardio'),'Ngày cardio');
  assert.equal(dayLabel('Ngực'),'Ngày ngực');
  assert.equal(dayLabel('Vai tay'),'Ngày vai tay');
  assert.equal(dayLabel('Ngày ngực'),'Ngày ngực');
  assert.equal(dayLabel('ngày lưng'),'ngày lưng');
});

test('header, summary and collapsible add menu',()=>{
  const html=render(sample());
  assert.match(html,/<div class="page-heading coach-plan-header">/);
  assert.match(html,/<h1>Giáo Án HLV<\/h1>/);
  assert.match(html,/<p class="coach-plan-summary">3 buổi, từ 30\/11\/2026<\/p>/);
  assert.match(html,/<details class="coach-plan-add-menu"><summary class="button coach-plan-add-open">Thêm buổi<\/summary>/);
  assert.match(html,/<form class="coach-plan-add" id="coach-plan-add-form">/);
  assert.match(html,/<input type="date" id="coach-plan-date" name="date" required value="2026-12-06">/);
  assert.match(html,/>Thêm<\/button>/);
  assert.match(render({status:'ready',items:[],addDate:'2026-12-01'}),/value="2026-12-01"/);
  assert.match(render({status:'ready',items:[]}),/Lịch sử buổi tập và ghi chú riêng<\/p>/);
  const busy=render({...sample(),saving:'__add__'});
  assert.match(busy,/<summary class="button coach-plan-add-open" aria-busy="true">Đang thêm…<\/summary>/);
  assert.match(busy,/disabled aria-busy="true">Thêm<\/button>/);
});

test('numbering, active group tabs only, selected type, and panels for all days',()=>{
  const html=render(sample());
  assert.match(html,/<div class="coach-plan-layout">/);
  assert.match(html,/<nav class="card coach-plan-types" aria-label="Loại ngày tập">/);
  // Active date is 2026-12-05 (Chân, 2 sessions: Buổi 3 and Buổi 1). 2026-12-03 is Chưa có bài (Buổi 2).
  assert.match(html,/data-action="coach-plan-type" data-type="Chân" aria-pressed="true"/);
  assert.match(html,/data-action="coach-plan-type" data-type="Chưa có bài" aria-pressed="false"/);
  assert.match(html,/Ngày chân<\/span><span class="coach-plan-type-meta">2<em> buổi, hôm qua<\/em><\/span>/);
  assert.match(html,/Chưa có bài<\/span><span class="coach-plan-type-meta">1<em> buổi, 3 ngày trước<\/em><\/span>/);
  // Only active group's tabs (2) are rendered, while all 3 panels are rendered.
  assert.equal((html.match(/role="tab"/g)||[]).length,2);
  assert.equal((html.match(/role="tabpanel"/g)||[]).length,3);
  assert.match(html,/id="coach-tab-2026-12-05"[^>]*aria-selected="true" tabindex="0" aria-controls="coach-panel-2026-12-05"/);
  assert.match(html,/id="coach-tab-2026-11-30"[^>]*aria-selected="false" tabindex="-1" aria-controls="coach-panel-2026-11-30"/);
  assert.doesNotMatch(html,/id="coach-tab-2026-12-03"/);
  assert.match(html,/<span class="coach-plan-tab-num">Buổi 3<\/span><span class="coach-plan-tab-date">05\/12\/2026/);
  assert.match(html,/<span class="coach-plan-tab-num">Buổi 1<\/span><span class="coach-plan-tab-date">30\/11\/2026/);
  // Panel in active group uses aria-labelledby; panel outside active group uses aria-label.
  assert.match(html,/id="coach-panel-2026-12-05" aria-labelledby="coach-tab-2026-12-05"/);
  assert.match(html,/id="coach-panel-2026-12-03" aria-label="Buổi 2, 03\/12\/2026" data-date="2026-12-03" hidden="until-found"/);
  // Selecting a day in another group switches the active group and tabs.
  const sel=render({...sample(),selectedDate:'2026-12-03'});
  assert.equal((sel.match(/role="tab"/g)||[]).length,1);
  assert.match(sel,/data-type="Chưa có bài" aria-pressed="true"/);
  assert.match(sel,/id="coach-tab-2026-12-03"[^>]*aria-selected="true"/);
  assert.match(sel,/id="coach-panel-2026-12-05" aria-label="Buổi 3, 05\/12\/2026" data-date="2026-12-05" hidden="until-found"/);
});

test('workouts, charts, assisted title, new exercise label and entry actions',()=>{
  const html=render(sample());
  assert.match(html,/<h2 id="coach-h-2026-12-05">Ngày chân, 05\/12\/2026<\/h2>/);
  assert.match(html,/<p class="card-sub coach-plan-entry-meta">Buổi 3 với HLV · 4 bài · 3 set · 20 phút<\/p>/);
  assert.match(html,/data-action="coach-plan-repeat" data-date="2026-12-05"[^>]*>Tập lại buổi này<\/button>/);
  assert.match(html,/data-action="coach-plan-edit-workout" data-date="2026-12-05"[^>]*>Sửa bài<\/button>/);
  // Empty day omits repeat button and zero meta parts.
  assert.doesNotMatch(html,/data-action="coach-plan-repeat" data-date="2026-12-03"/);
  assert.match(html,/<p class="card-sub coach-plan-entry-meta">Buổi 2 với HLV<\/p>/);
  // Set chips, cardio, empty sets, assisted tag, note.
  assert.match(html,/<span class="coach-plan-set-idx">S1<\/span><span class="coach-plan-set-val">10×60kg<\/span>/);
  assert.match(html,/<span class="coach-plan-set-idx">S2<\/span><span class="coach-plan-set-val">8×70\.5kg<\/span>/);
  assert.match(html,/title="Set 1: 10 reps × 60 kg" aria-label="Set 1: 10 reps × 60 kg"/);
  assert.match(html,/<span class="coach-plan-cardio-chip">20 phút<\/span>/);
  assert.match(html,/<span class="coach-plan-empty-sets">Chưa ghi set<\/span>/);
  assert.match(html,/<span class="coach-plan-kind-tag">trợ lực<\/span>/);
  assert.match(html,/Ghi chú: nặng/);
  // Charts: Squat has 2 entries (55, 70,5) -> regular title & decimal comma; Pull assisted has 2 entries -> assisted title.
  assert.match(html,/<p class="coach-plan-chart-title">Mức tạ cao nhất \(kg\)<\/p><ol class="coach-plan-bars"><li><span>55<\/span><i style="height:31px"><\/i><small>Buổi 1<\/small><\/li><li><span>70,5<\/span><i style="height:40px"><\/i><small>Buổi 3<\/small><\/li><\/ol>/);
  assert.match(html,/<p class="coach-plan-chart-title">Mức trợ lực cao nhất \(kg\)<\/p>/);
  // New exercise in this session -> "Bài mới ở buổi này".
  const withNew=render({status:'ready',items:[
    {date:'2026-12-05',workouts:[{exercise:'Bench Press',sets_json:JSON.stringify([{reps:8,weight_kg:50}])}]},
    {date:'2026-11-30',workouts:[{exercise:'Squat',sets_json:JSON.stringify([{reps:10,weight_kg:60}])}]}
  ]});
  assert.match(withNew,/Bài mới ở buổi này/);
});

test('type editor and escaping manual day_type with HTML characters',()=>{
  const plan={status:'ready',editingType:'2026-12-05',items:[
    {date:'2026-12-05',day_type:'<Ngực & Vai>',workouts:[{exercise:'Bench Press',sets_json:JSON.stringify([{reps:8,weight_kg:50}])}]}
  ]};
  const html=render(plan);
  assert.match(html,/data-type="&lt;Ngực &amp; Vai&gt;"/);
  assert.match(html,/Ngày &lt;Ngực &amp; Vai&gt;/);
  assert.doesNotMatch(html,/<Ngực & Vai>/);
  assert.match(html,/<form class="coach-plan-type-form" data-date="2026-12-05">/);
  assert.match(html,/name="day_type" maxlength="40" required value="&lt;Ngực &amp; Vai&gt;"/);
  assert.match(html,/data-action="coach-plan-type-auto" data-date="2026-12-05"[^>]*>Để app tự đoán<\/button>/);
  assert.match(html,/data-action="coach-plan-type-edit" data-date="2026-12-05"[^>]*>Hủy<\/button>/);
  // Auto type hides "Để app tự đoán" button.
  const autoHtml=render({status:'ready',editingType:'2026-12-05',items:[{date:'2026-12-05',workouts:[]}]});
  assert.doesNotMatch(autoHtml,/coach-plan-type-auto/);
  // Saving disables type editor buttons.
  const savingHtml=render({...plan,saving:'2026-12-05'});
  assert.match(savingHtml,/type="submit" class="button small" disabled>Lưu<\/button>/);
});

test('note form, dirty marker, escaping and neutral save button',()=>{
  const html=render(sample());
  assert.match(html,/<label for="coach-note-2026-12-05">Ghi chú buổi tập<\/label>/);
  assert.match(html,/&lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(html,/<b>x<\/b>/);
  assert.match(html,/coach-plan-note-dot/);
  assert.doesNotMatch(html,/coach-plan-dirty/);
  assert.match(html,/<button type="submit" class="button small">Lưu ghi chú<\/button>/);
  const dirty=render({...sample(),drafts:{'2026-12-05':'khác'}});
  assert.match(dirty,/<span class="coach-plan-dirty">Chưa lưu<\/span>/);
  assert.match(dirty,/>khác<\/textarea>/);
  const busy=render({...sample(),saving:'2026-12-05'});
  assert.match(busy,/disabled aria-busy="true">Đang lưu…<\/button>/);
  const xss=render({status:'ready',items:[{date:'2026-12-05',notes:'',workouts:[{exercise:'<img src=x>'}]}]});
  assert.match(xss,/&lt;img src=x&gt;/);
  assert.doesNotMatch(xss,/<img src=x>/);
});

test('hidden stacked panels never block clicks on the open session',()=>{
  const css=readFileSync(new URL('../assets/style.css',import.meta.url),'utf8');
  assert.match(css,/\.coach-plan-panel\[hidden\]\{pointer-events:none\}/);
});

test('loading, error, retry and empty states',()=>{
  assert.match(render({status:'loading'}),/aria-busy="true"/);
  const err=render({status:'error',error:'Lỗi mạng'});
  assert.match(err,/role="alert"/);
  assert.match(err,/data-action="coach-plan-retry"/);
  assert.match(err,/>Thử lại<\/button>/);
  assert.match(render({status:'ready',items:[],message:'Đã lưu'}),/role="status" aria-live="polite">Đã lưu/);
  const empty=render({status:'ready',items:[]});
  assert.match(empty,/<h3>Chưa có buổi nào<\/h3>/);
  assert.doesNotMatch(empty,/role="tablist"/);
});

test('account menu shows Giáo Án HLV only when allowed',()=>{
  const base={user:{name:'A',email:'a@b.c'},signed:true,open:true,esc,icon};
  assert.match(renderAccountMenu({...base,coachPlan:true}),/data-action="account-coach-plan"[^>]*>.*<span>Giáo Án HLV<\/span>/);
  assert.doesNotMatch(renderAccountMenu({...base}),/account-coach-plan/);
});
