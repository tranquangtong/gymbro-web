import test from 'node:test';
import assert from 'node:assert/strict';
import {canViewCoachPlan,renderCoachPlanPage,sortCoachPlan,formatCoachSet} from '../src/ui/coach-plan.js';
import {renderAccountMenu} from '../src/ui/account-menu.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>`<svg data-icon="${n}"></svg>`;
const dateLabel=d=>d;
const EMAIL='tongquangtran@gmail.com';
const ok={email:EMAIL,emailVerified:true,authUid:'u1',uid:'u1',ownerUid:'u1',connected:true,hasApi:true};
const render=plan=>renderCoachPlanPage({esc,dateLabel,today:'2026-12-06',plan});
const sample=()=>({status:'ready',items:[
  {date:'2026-12-05',notes:'<b>x</b>',workouts:[
    {exercise:'Squat',sets_json:JSON.stringify([{reps:10,weight_kg:60},{reps:8,weight_kg:70}]),notes:'nặng'},
    {exercise:'Chạy bộ',duration_min:20},
    {exercise:'Row',sets_json:'not json'},
    {exercise:'Pull',kind:'assisted',sets_json:JSON.stringify([{reps:5}])}
  ]},
  {date:'2026-12-03',notes:'',workouts:[]}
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

test('sorts newest first and drops invalid dates',()=>{
  const out=sortCoachPlan([{date:'2026-11-30'},{date:'bad'},{date:'2026-02-30'},{date:'2026-12-05',notes:'n'},{date:'2026-12-03'}]);
  assert.deepEqual(out.map(i=>i.date),['2026-12-05','2026-12-03','2026-11-30']);
});

test('formatCoachSet keeps its text format',()=>{
  assert.equal(formatCoachSet({}),'Set 1: chưa ghi');
  assert.equal(formatCoachSet({reps:10,weight_kg:60},0),'Set 1: 10 reps × 60 kg');
});

test('header, summary and inline add form',()=>{
  const html=render(sample());
  assert.match(html,/<div class="page-heading coach-plan-header">/);
  assert.match(html,/<h1>Giáo Án HLV<\/h1>/);
  assert.match(html,/<p class="coach-plan-summary">2 buổi · 4 bài tập<\/p>/);
  assert.match(html,/<form class="coach-plan-add" id="coach-plan-add-form">/);
  assert.doesNotMatch(html,/class="card coach-plan-add"/);
  assert.match(html,/<input type="date" id="coach-plan-date" name="date" required value="2026-12-06">/);
  assert.match(html,/>Thêm buổi<\/button>/);
  assert.match(render({status:'ready',items:[],addDate:'2026-12-01'}),/value="2026-12-01"/);
  assert.match(render({status:'ready',items:[]}),/Lịch sử buổi tập và ghi chú riêng<\/p>/);
  const busy=render({...sample(),saving:'__add__'});
  assert.match(busy,/disabled aria-busy="true">Đang thêm…<\/button>/);
});

test('master-detail tablist, tabs and panels with default and fallback selection',()=>{
  const html=render(sample());
  assert.match(html,/<div class="coach-plan-layout">/);
  assert.match(html,/role="tablist" aria-label="Chọn ngày buổi tập"/);
  assert.match(html,/aria-label="Danh sách buổi tập"/);
  assert.equal((html.match(/role="tab"/g)||[]).length,2);
  assert.equal((html.match(/role="tabpanel"/g)||[]).length,2);
  assert.doesNotMatch(html,/aria-controls/);
  assert.match(html,/id="coach-tab-2026-12-05"[^>]*aria-selected="true" tabindex="0"/);
  assert.match(html,/id="coach-tab-2026-12-03"[^>]*aria-selected="false" tabindex="-1"/);
  assert.match(html,/data-action="coach-plan-select" data-date="2026-12-03"/);
  assert.match(html,/<span class="coach-plan-tab-date">05\/12\/2026<\/span>/);
  assert.match(html,/Thứ Bảy · 5 set/);
  assert.match(html,/Chưa có bài/);
  assert.match(html,/id="coach-panel-2026-12-03"[^>]*hidden="until-found"/);
  assert.doesNotMatch(html,/id="coach-panel-2026-12-05"[^>]*hidden/);
  assert.match(html,/aria-labelledby="coach-tab-2026-12-05"/);
  const sel=render({...sample(),selectedDate:'2026-12-03'});
  assert.match(sel,/id="coach-tab-2026-12-03"[^>]*aria-selected="true"/);
  assert.match(sel,/id="coach-panel-2026-12-05"[^>]*hidden="until-found"/);
  const bad=render({...sample(),selectedDate:'2020-01-01'});
  assert.match(bad,/id="coach-tab-2026-12-05"[^>]*aria-selected="true"/);
});

test('workouts render as single-row with horizontal set chips, cardio and empty states',()=>{
  const html=render(sample());
  assert.match(html,/<ol class="coach-plan-workouts">/);
  assert.match(html,/<span class="coach-plan-set-idx">S1<\/span><span class="coach-plan-set-val">10×60kg<\/span>/);
  assert.match(html,/<span class="coach-plan-set-idx">S2<\/span><span class="coach-plan-set-val">8×70kg<\/span>/);
  assert.match(html,/title="Set 1: 10 reps × 60 kg" aria-label="Set 1: 10 reps × 60 kg"/);
  assert.match(html,/<span class="coach-plan-set-val">5 reps<\/span>/);
  assert.doesNotMatch(html,/coach-plan-set-group/);
  assert.match(html,/<span class="coach-plan-cardio-chip">20 phút<\/span>/);
  assert.match(html,/<span class="coach-plan-empty-sets">Chưa ghi set<\/span>/);
  assert.match(html,/<span class="coach-plan-kind-tag">trợ lực<\/span>/);
  assert.match(html,/Ghi chú: nặng/);
  assert.match(html,/<span class="coach-plan-ex-vol">2 set<\/span>/);
  assert.match(html,/<span class="coach-plan-ex-vol">20 phút<\/span>/);
  assert.match(html,/Chưa có bài tập cho ngày này/);
  assert.match(html,/2026-12-05[^<]*<\/h2><p class="card-sub coach-plan-entry-meta">4 bài tập · 4 set · 20 phút<\/p>/);
});

test('note form, dirty marker, escaping and edit action',()=>{
  const html=render(sample());
  assert.match(html,/<label for="coach-note-2026-12-05">Ghi chú buổi tập<\/label>/);
  assert.match(html,/&lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(html,/<b>x<\/b>/);
  assert.match(html,/coach-plan-note-dot/);
  assert.doesNotMatch(html,/coach-plan-dirty/);
  assert.match(html,/data-action="coach-plan-edit-workout" data-date="2026-12-05"/);
  const dirty=render({...sample(),drafts:{'2026-12-05':'khác'}});
  assert.match(dirty,/<span class="coach-plan-dirty">Chưa lưu<\/span>/);
  assert.match(dirty,/>khác<\/textarea>/);
  const busy=render({...sample(),saving:'2026-12-05'});
  assert.match(busy,/disabled aria-busy="true">Đang lưu…<\/button>/);
  const xss=render({status:'ready',items:[{date:'2026-12-05',notes:'',workouts:[{exercise:'<img src=x>'}]}]});
  assert.match(xss,/&lt;img src=x&gt;/);
  assert.doesNotMatch(xss,/<img src=x>/);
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
