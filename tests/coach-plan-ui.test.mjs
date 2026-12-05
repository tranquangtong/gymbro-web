import test from 'node:test';
import assert from 'node:assert/strict';
import {canViewCoachPlan,renderCoachPlanPage,sortCoachPlan,formatCoachSet} from '../src/ui/coach-plan.js';
import {renderAccountMenu} from '../src/ui/account-menu.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>`<svg data-icon="${n}"></svg>`;
const dateLabel=d=>d;
const EMAIL='tongquangtran@gmail.com';
const ok={email:EMAIL,emailVerified:true,authUid:'u1',uid:'u1',ownerUid:'u1',connected:true,hasApi:true};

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

test('renders sets, workout notes, private note form and escapes',()=>{
  const html=renderCoachPlanPage({esc,dateLabel,today:'2026-12-06',plan:{status:'ready',items:[{date:'2026-12-05',notes:'<b>x</b>',workouts:[{exercise:'Squat',sets_json:JSON.stringify([{reps:10,weight_kg:60}]),notes:'nặng'}]}]}});
  assert.match(html,/Set 1: 10 reps × 60 kg/);
  assert.match(html,/Ghi chú: nặng/);
  assert.match(html,/<label for="coach-note-2026-12-05">Ghi chú buổi tập<\/label>/);
  assert.match(html,/<h1>Giáo Án HLV<\/h1>/);
  assert.match(renderCoachPlanPage({esc,dateLabel,plan:{status:'ready',items:[{date:'2026-12-05',workouts:[{exercise:'Row',sets_json:'not json'}]}]}}),/Chưa ghi set\./);
  assert.match(html,/&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(html,/data-action="coach-plan-edit-workout" data-date="2026-12-05"/);
  assert.match(html,/id="coach-plan-add-form"/);
  assert.equal(formatCoachSet({}),'Set 1: chưa ghi');
});

test('loading and error states are accessible with retry',()=>{
  assert.match(renderCoachPlanPage({esc,dateLabel,plan:{status:'loading'}}),/aria-busy="true"/);
  const err=renderCoachPlanPage({esc,dateLabel,plan:{status:'error',error:'Lỗi mạng'}});
  assert.match(err,/role="alert"/);
  assert.match(err,/data-action="coach-plan-retry"/);
  assert.match(renderCoachPlanPage({esc,dateLabel,plan:{status:'ready',items:[],message:'Đã lưu'}}),/role="status" aria-live="polite">Đã lưu/);
});

test('account menu shows Giáo Án HLV only when allowed',()=>{
  const base={user:{name:'A',email:'a@b.c'},signed:true,open:true,esc,icon};
  assert.match(renderAccountMenu({...base,coachPlan:true}),/data-action="account-coach-plan"[^>]*>.*<span>Giáo Án HLV<\/span>/);
  assert.doesNotMatch(renderAccountMenu({...base}),/account-coach-plan/);
});
