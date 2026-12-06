import {canUseCoachPlan,isValidLogDate,setsOf} from '../core/core.js';

// Only the verified coach account (same exact-email guard as the Worker) viewing its own
// connected data may see the page: live auth UID, repo UID and owner UID must all match.
export function canViewCoachPlan({email='',emailVerified=false,authUid='',uid='',ownerUid='',connected=false,hasApi=false}={}){
  return Boolean(connected&&hasApi&&authUid&&authUid===uid&&uid===ownerUid&&canUseCoachPlan({email,emailVerified}));
}

export function sortCoachPlan(items){
  const list=Array.isArray(items)?items:[];
  return list.filter(i=>i&&isValidLogDate(i.date)).map(i=>({date:i.date,notes:String(i.notes||''),workouts:Array.isArray(i.workouts)?i.workouts:[]})).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:0);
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

function compactSetLabel(s){
  const reps=val(s.reps),weight=val(s.weight_kg??s.load_kg??s.weight),dur=val(s.duration_min);
  const d=dur?` · ${dur}p`:'';
  if(reps&&weight)return `${reps}×${weight}kg${d}`;
  if(reps)return `${reps} reps${d}`;
  if(weight)return `${weight}kg${d}`;
  if(dur)return `${dur} phút`;
  return 'chưa ghi';
}

function ddmmyyyy(date){const [y,m,d]=date.split('-');return `${d}/${m}/${y}`;}

function weekdayOf(date){
  const s=new Intl.DateTimeFormat('vi-VN',{weekday:'long',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
  return s.charAt(0).toUpperCase()+s.slice(1);
}

function totalsOf(item){
  let totalSets=0,totalMin=0;
  for(const w of item.workouts){totalSets+=setsOf(w||{}).length;totalMin+=Number(w&&w.duration_min)||0;}
  return {totalSets,totalMin};
}

function renderTab(item,{esc,selected,noteDrafts}){
  const {totalSets,totalMin}=totalsOf(item);
  const suffix=totalSets>0?`${totalSets} set`:totalMin>0?`${totalMin} phút`:item.workouts.length>0?`${item.workouts.length} bài`:'Chưa có bài';
  const hasDraft=noteDrafts&&Object.prototype.hasOwnProperty.call(noteDrafts,item.date);
  const hasNote=String(hasDraft?noteDrafts[item.date]:item.notes||'').trim().length>0;
  return `<button type="button" role="tab" class="coach-plan-tab" id="coach-tab-${esc(item.date)}" data-action="coach-plan-select" data-date="${esc(item.date)}" aria-selected="${selected?'true':'false'}" tabindex="${selected?'0':'-1'}"><span class="coach-plan-tab-top"><span class="coach-plan-tab-date">${esc(ddmmyyyy(item.date))}</span><span class="coach-plan-tab-count">${item.workouts.length} bài</span></span><span class="coach-plan-tab-meta"><span>${esc(weekdayOf(item.date))} · ${esc(suffix)}</span>${hasNote?'<span class="coach-plan-note-dot" title="Có ghi chú" aria-label="Có ghi chú"></span>':''}</span></button>`;
}

function renderWorkout(w,idx,esc){
  w=w||{};
  const sets=setsOf(w);
  let detail;
  if(sets.length)detail=`<ul class="coach-plan-sets" aria-label="Danh sách set">${sets.map((s,i)=>`<li class="coach-plan-set-chip" title="${esc(formatCoachSet(s,i))}" aria-label="${esc(formatCoachSet(s,i))}"><span class="coach-plan-set-idx">S${i+1}</span><span class="coach-plan-set-val">${esc(compactSetLabel(s))}</span></li>`).join('')}</ul>`;
  else if(val(w.duration_min))detail=`<span class="coach-plan-cardio-chip">${esc(val(w.duration_min))} phút</span>`;
  else if(w.kind!=='rest')detail='<span class="coach-plan-empty-sets">Chưa ghi set</span>';
  else detail='';
  const note=w.notes?`<p class="coach-plan-workout-note">Ghi chú: ${esc(w.notes)}</p>`:'';
  const volText=sets.length?sets.length+' set':val(w.duration_min)?val(w.duration_min)+' phút':'—';
  return `<li class="coach-plan-workout"><span class="coach-plan-ex-idx">${idx+1}</span><div class="coach-plan-ex-head"><strong class="coach-plan-ex-name">${esc(w.exercise||'Bài tập')}</strong>${w.kind==='assisted'?'<span class="coach-plan-kind-tag">trợ lực</span>':''}</div><div class="coach-plan-ex-detail">${detail}${note}</div><span class="coach-plan-ex-vol">${esc(volText)}</span></li>`;
}

function renderEntry(item,{esc,dateLabel,saving,noteDrafts}){
  const id='coach-note-'+item.date;
  const busy=saving===item.date;
  const hasDraft=Boolean(noteDrafts)&&Object.prototype.hasOwnProperty.call(noteDrafts,item.date);
  const draft=hasDraft?noteDrafts[item.date]:item.notes;
  const dirty=hasDraft&&noteDrafts[item.date]!==item.notes;
  const {totalSets,totalMin}=totalsOf(item);
  const metaParts=[`${item.workouts.length} bài tập`,...(totalSets?[totalSets+' set']:[]),...(totalMin?[totalMin+' phút']:[])];
  const workouts=item.workouts.length?`<ol class="coach-plan-workouts">${item.workouts.map((w,i)=>renderWorkout(w,i,esc)).join('')}</ol>`:'<p class="card-sub">Chưa có bài tập cho ngày này.</p>';
  return `<section class="card coach-plan-entry" data-date="${esc(item.date)}" aria-labelledby="coach-h-${esc(item.date)}"><div class="card-head coach-plan-entry-head"><div><h2 id="coach-h-${esc(item.date)}">${esc(dateLabel(item.date,true))}</h2><p class="card-sub coach-plan-entry-meta">${esc(metaParts.join(' · '))}</p></div><button type="button" class="button small" data-action="coach-plan-edit-workout" data-date="${esc(item.date)}">Sửa trong Tập luyện</button></div>${workouts}<form class="coach-plan-note-form" data-date="${esc(item.date)}"><div class="coach-plan-note-head"><div class="coach-plan-note-label-wrap"><label for="${esc(id)}">Ghi chú buổi tập</label>${dirty?'<span class="coach-plan-dirty">Chưa lưu</span>':''}</div><button type="submit" class="button primary small"${busy?' disabled aria-busy="true"':''}>${busy?'Đang lưu…':'Lưu ghi chú'}</button></div><textarea id="${esc(id)}" name="notes" rows="2" maxlength="2000" placeholder="Ghi nhận cảm giác tập, chỉnh kỹ thuật hoặc lưu ý cho buổi sau"${busy?' disabled':''}>${esc(draft)}</textarea></form></section>`;
}

export function renderCoachPlanPage({plan={},esc,dateLabel,today=''}){
  const status=plan.status||'idle',items=sortCoachPlan(plan.items);
  const ready=status==='ready'&&items.length>0;
  const totalExercises=items.reduce((n,i)=>n+i.workouts.length,0);
  const summary=ready?`${items.length} buổi · ${totalExercises} bài tập`:'Lịch sử buổi tập và ghi chú riêng';
  const addBusy=plan.saving==='__add__';
  const head=`<div class="page-heading coach-plan-header"><div><h1>Giáo Án HLV</h1><p class="coach-plan-summary">${esc(summary)}</p></div><form class="coach-plan-add" id="coach-plan-add-form"><label class="coach-plan-add-label" for="coach-plan-date">Ngày</label><input type="date" id="coach-plan-date" name="date" required value="${esc(plan.addDate||today)}"><button type="submit" class="button primary small"${addBusy?' disabled aria-busy="true"':''}>${addBusy?'Đang thêm…':'Thêm buổi'}</button></form></div>`;
  const live=`<p class="form-note coach-plan-status" role="status" aria-live="polite">${plan.error&&status!=='error'?'':esc(plan.message||'')}</p>${plan.error&&status!=='error'?`<p class="form-note error" role="alert">${esc(plan.error)}</p>`:''}`;
  let body;
  if(status==='loading'||status==='idle')body='<p class="card-sub" role="status" aria-busy="true">Đang tải giáo án…</p>';
  else if(status==='error')body=`<div class="empty-state" role="alert"><h3>Chưa tải được giáo án</h3><p>${esc(plan.error||'Vui lòng thử lại')}</p><button type="button" class="button primary" data-action="coach-plan-retry">Thử lại</button></div>`;
  else if(!items.length)body='<div class="empty-state"><h3>Chưa có buổi nào</h3><p>Thêm ngày đầu tiên ở trên</p></div>';
  else{
    const activeDate=items.some(i=>i.date===plan.selectedDate)?plan.selectedDate:items[0].date;
    const tabs=items.map(i=>renderTab(i,{esc,selected:i.date===activeDate,noteDrafts:plan.drafts})).join('');
    const panels=items.map(i=>{
      const selected=i.date===activeDate;
      return `<div class="coach-plan-panel" role="tabpanel" id="coach-panel-${esc(i.date)}" aria-labelledby="coach-tab-${esc(i.date)}" data-date="${esc(i.date)}"${selected?'':' hidden="until-found"'}>${renderEntry(i,{esc,dateLabel,saving:plan.saving,noteDrafts:plan.drafts})}</div>`;
    }).join('');
    body=`<div class="coach-plan-layout"><aside class="card coach-plan-rail" aria-label="Danh sách buổi tập"><div class="coach-plan-rail-head"><span>Buổi tập</span><span class="coach-plan-rail-count">${items.length}</span></div><div class="coach-plan-tablist" role="tablist" aria-label="Chọn ngày buổi tập">${tabs}</div></aside><div class="coach-plan-panels">${panels}</div></div>`;
  }
  return head+live+body;
}
