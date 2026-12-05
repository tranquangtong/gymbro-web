export const COACH_PLAN_EMAIL='tongquangtran@gmail.com';

// Only the verified coach account viewing its own connected data may see the page.
export function canViewCoachPlan({email='',emailVerified=false,uid='',ownerUid='',connected=false,hasApi=false}={}){
  return Boolean(connected&&hasApi&&emailVerified===true&&uid&&uid===ownerUid&&String(email).trim().toLowerCase()===COACH_PLAN_EMAIL);
}

const DATE_RE=/^\d{4}-\d{2}-\d{2}$/;
export const validCoachDate=v=>DATE_RE.test(String(v||''))&&!Number.isNaN(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;

export function sortCoachPlan(items){
  const list=Array.isArray(items)?items:[];
  return list.filter(i=>i&&validCoachDate(i.date)).map(i=>({date:i.date,notes:String(i.notes||''),workouts:Array.isArray(i.workouts)?i.workouts:[]})).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:0);
}

function parseSets(row){
  try{const s=JSON.parse(row?.sets_json||'[]');return Array.isArray(s)?s.filter(x=>x&&typeof x==='object'):[];}catch{return [];}
}
const val=v=>v===null||v===undefined||v===''?'':String(v);

export function formatCoachSet(set,index=0){
  const reps=val(set.reps),w=val(set.weight_kg??set.load_kg??set.weight);
  const parts=[];
  if(reps)parts.push(reps+' reps');
  if(w)parts.push(w+' kg');
  if(val(set.duration_min))parts.push(val(set.duration_min)+' phút');
  return `Set ${index+1}: ${parts.length?parts.join(' × '):'chưa ghi'}`;
}

function renderWorkout(w,esc){
  const sets=parseSets(w);
  const rest=w.kind==='rest';
  const list=sets.length?`<ul class="coach-plan-sets">${sets.map((s,i)=>`<li>${esc(formatCoachSet(s,i))}</li>`).join('')}</ul>`:(rest?'':'<p class="card-sub">Chưa ghi set.</p>');
  return `<li class="coach-plan-workout"><strong>${esc(w.exercise||'Bài tập')}</strong>${list}${w.notes?`<p class="coach-plan-workout-note">Ghi chú: ${esc(w.notes)}</p>`:''}</li>`;
}

function renderEntry(item,{esc,dateLabel,saving,noteDrafts}){
  const id='coach-note-'+item.date;
  const busy=saving===item.date;
  const draft=noteDrafts&&Object.prototype.hasOwnProperty.call(noteDrafts,item.date)?noteDrafts[item.date]:item.notes;
  const workouts=item.workouts.length?`<ul class="coach-plan-workouts">${item.workouts.map(w=>renderWorkout(w,esc)).join('')}</ul>`:'<p class="card-sub">Chưa có bài tập cho ngày này.</p>';
  return `<section class="card coach-plan-entry" data-date="${esc(item.date)}" aria-labelledby="coach-h-${esc(item.date)}"><div class="card-head"><div><h2 id="coach-h-${esc(item.date)}">${esc(dateLabel(item.date,true))}</h2><p class="card-sub">${item.workouts.length} bài tập</p></div><button type="button" class="button small" data-action="coach-plan-edit-workout" data-date="${esc(item.date)}">Sửa trong Tập luyện</button></div>${workouts}<form class="coach-plan-note-form" data-date="${esc(item.date)}"><label for="${esc(id)}">Ghi chú riêng của HLV</label><textarea id="${esc(id)}" name="notes" rows="3" maxlength="2000"${busy?' disabled':''}>${esc(draft)}</textarea><button type="submit" class="button primary small"${busy?' disabled aria-busy="true"':''}>${busy?'Đang lưu…':'Lưu ghi chú'}</button></form></section>`;
}

export function renderCoachPlanPage({plan={},esc,dateLabel,today=''}){
  const status=plan.status||'idle',items=sortCoachPlan(plan.items);
  const head=`<div class="page-heading"><div><h1>Giáo án HLV</h1><p>Các buổi tập đã ghi, mới nhất trước, kèm ghi chú riêng của HLV.</p></div></div>`;
  const addForm=`<form class="card coach-plan-add" id="coach-plan-add-form"><div class="card-head"><div><h2>Thêm buổi theo ngày</h2></div></div><label for="coach-plan-date">Ngày</label><input type="date" id="coach-plan-date" name="date" required value="${esc(plan.addDate||today)}"><button type="submit" class="button primary"${plan.saving==='__add__'?' disabled aria-busy="true"':''}>${plan.saving==='__add__'?'Đang thêm…':'Thêm buổi'}</button></form>`;
  const live=`<p class="form-note coach-plan-status" role="status" aria-live="polite">${plan.error&&status!=='error'?'':esc(plan.message||'')}</p>${plan.error&&status!=='error'?`<p class="form-note error" role="alert">${esc(plan.error)}</p>`:''}`;
  let body;
  if(status==='loading'||status==='idle')body='<p class="card-sub" role="status" aria-busy="true">Đang tải giáo án…</p>';
  else if(status==='error')body=`<div class="empty-state" role="alert"><h3>Chưa tải được giáo án</h3><p>${esc(plan.error||'Vui lòng thử lại.')}</p><button type="button" class="button primary" data-action="coach-plan-retry">Thử lại</button></div>`;
  else if(!items.length)body='<div class="empty-state"><h3>Chưa có buổi nào</h3><p>Thêm ngày đầu tiên ở trên.</p></div>';
  else body=items.map(i=>renderEntry(i,{esc,dateLabel,saving:plan.saving,noteDrafts:plan.drafts})).join('');
  return head+addForm+live+body;
}
