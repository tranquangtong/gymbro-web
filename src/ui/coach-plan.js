import {active,canUseCoachPlan,exerciseKey,isValidLogDate,setsOf} from '../core/core.js';
import {coachDayGroups,coachDays,exerciseHistory} from './coach-days.js';

const PRESET_DAY_TYPES=['Ngực','Lưng','Vai','Tay','Chân','Bụng','Vai tay','Toàn thân','Cardio'];
const KEEP_AS_IS=new Set(['Toàn thân','Chưa phân loại','Chưa có bài']);

// Only the verified coach account (same exact-email guard as the Worker) viewing its own
// connected data may see the page: live auth UID, repo UID and owner UID must all match.
export function canViewCoachPlan({email='',emailVerified=false,authUid='',uid='',ownerUid='',connected=false,hasApi=false}={}){
  return Boolean(connected&&hasApi&&authUid&&authUid===uid&&uid===ownerUid&&canUseCoachPlan({email,emailVerified}));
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

export function dayLabel(type){
  const t=String(type||'').trim();
  if(!t)return 'Chưa phân loại';
  if(KEEP_AS_IS.has(t))return t;
  if(/^ngày(?:\s|$)/i.test(t))return t;
  return 'Ngày '+t.charAt(0).toLocaleLowerCase('vi')+t.slice(1);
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
function ddmm(date){const [,m,d]=date.split('-');return `${d}/${m}`;}

function relativeDate(date,today){
  if(!isValidLogDate(today))return ddmm(date);
  const diff=Math.round((Date.parse(today+'T00:00:00Z')-Date.parse(date+'T00:00:00Z'))/86400000);
  if(diff===0)return 'hôm nay';
  if(diff===1)return 'hôm qua';
  if(diff>1)return `${diff} ngày trước`;
  return ddmm(date);
}

function formatKg(n){return String(n).replace('.',',');}

function totalsOf(item){
  let totalSets=0,totalMin=0;
  for(const w of item.workouts){totalSets+=setsOf(w||{}).length;totalMin+=Number(w&&w.duration_min)||0;}
  return {totalSets,totalMin};
}

function hasEarlierExercise(days,date,row){
  const key=exerciseKey(row?.exercise);
  if(!key)return false;
  for(const day of days){
    if(day.date>=date)continue;
    for(const w of active(day.workouts))if(w&&w.kind!=='rest'&&exerciseKey(w.exercise)===key)return true;
  }
  return false;
}

function renderTypeButton(group,{esc,selected,today}){
  const newest=group.days[0].date;
  const rel=relativeDate(newest,today);
  return `<button type="button" class="coach-plan-type" data-action="coach-plan-type" data-type="${esc(group.type)}" aria-pressed="${selected?'true':'false'}"><span class="coach-plan-type-label">${esc(dayLabel(group.type))}</span><span class="coach-plan-type-meta">${group.days.length}<em> buổi, ${esc(rel)}</em></span></button>`;
}

function renderTab(day,{esc,selected,noteDrafts}){
  const hasDraft=noteDrafts&&Object.prototype.hasOwnProperty.call(noteDrafts,day.date);
  const hasNote=String(hasDraft?noteDrafts[day.date]:day.notes||'').trim().length>0;
  return `<button type="button" role="tab" class="coach-plan-tab" id="coach-tab-${esc(day.date)}" data-action="coach-plan-select" data-date="${esc(day.date)}" aria-selected="${selected?'true':'false'}" tabindex="${selected?'0':'-1'}" aria-controls="coach-panel-${esc(day.date)}"><span class="coach-plan-tab-num">Buổi ${day.number}</span><span class="coach-plan-tab-date">${esc(ddmmyyyy(day.date))}${hasNote?'<span class="coach-plan-note-dot" title="Có ghi chú" aria-label="Có ghi chú"></span>':''}</span></button>`;
}

function renderChart(days,day,w,esc){
  const hist=exerciseHistory(days,day.date,w);
  if(hist.length>=2){
    const max=Math.max(...hist.map(h=>h.top));
    const title=w.kind==='assisted'?'Mức trợ lực cao nhất (kg)':'Mức tạ cao nhất (kg)';
    const bars=hist.map(h=>{
      const height=Math.max(4,Math.round(h.top/max*40));
      return `<li><span>${esc(formatKg(h.top))}</span><i style="height:${height}px"></i><small>Buổi ${h.number}</small></li>`;
    }).join('');
    return `<div class="coach-plan-chart"><p class="coach-plan-chart-title">${title}</p><ol class="coach-plan-bars">${bars}</ol></div>`;
  }
  if(hist.length===1&&hist[0].date===day.date&&!hasEarlierExercise(days,day.date,w)){
    return '<p class="coach-plan-chart-title coach-plan-chart-new">Bài mới ở buổi này</p>';
  }
  return '';
}

function renderWorkout(w,days,day,esc){
  w=w||{};
  const sets=setsOf(w);
  let detail;
  if(sets.length)detail=`<ul class="coach-plan-sets" aria-label="Danh sách set">${sets.map((s,i)=>`<li class="coach-plan-set-chip" title="${esc(formatCoachSet(s,i))}" aria-label="${esc(formatCoachSet(s,i))}"><span class="coach-plan-set-idx">S${i+1}</span><span class="coach-plan-set-val">${esc(compactSetLabel(s))}</span></li>`).join('')}</ul>`;
  else if(val(w.duration_min))detail=`<span class="coach-plan-cardio-chip">${esc(val(w.duration_min))} phút</span>`;
  else if(w.kind!=='rest')detail='<span class="coach-plan-empty-sets">Chưa ghi set</span>';
  else detail='';
  const note=w.notes?`<p class="coach-plan-workout-note">Ghi chú: ${esc(w.notes)}</p>`:'';
  const chart=renderChart(days,day,w,esc);
  return `<li class="coach-plan-workout"><div class="coach-plan-ex-main"><div class="coach-plan-ex-head"><h3 class="coach-plan-ex-name">${esc(w.exercise||'Bài tập')}</h3>${w.kind==='assisted'?'<span class="coach-plan-kind-tag">trợ lực</span>':''}</div>${detail}${note}</div>${chart}</li>`;
}

function renderTypeForm(day,{esc,saving}){
  const dis=saving?' disabled':'';
  const listId='coach-day-type-list';
  const opts=PRESET_DAY_TYPES.map(t=>`<option value="${esc(t)}"></option>`).join('');
  const autoBtn=day.dayType?`<button type="button" class="button small" data-action="coach-plan-type-auto" data-date="${esc(day.date)}"${dis}>Để app tự đoán</button>`:'';
  return `<form class="coach-plan-type-form" data-date="${esc(day.date)}"><label for="coach-type-${esc(day.date)}">Loại ngày</label><input type="text" id="coach-type-${esc(day.date)}" name="day_type" maxlength="40" required value="${esc(day.type)}" list="${listId}"><datalist id="${listId}">${opts}</datalist><button type="submit" class="button small"${dis}>Lưu</button>${autoBtn}<button type="button" class="button small" data-action="coach-plan-type-edit" data-date="${esc(day.date)}"${dis}>Hủy</button></form>`;
}

function renderEntry(day,{days,esc,saving,noteDrafts,editingType}){
  const id='coach-note-'+day.date;
  const busy=saving===day.date;
  const hasDraft=Boolean(noteDrafts)&&Object.prototype.hasOwnProperty.call(noteDrafts,day.date);
  const draft=hasDraft?noteDrafts[day.date]:day.notes;
  const dirty=hasDraft&&noteDrafts[day.date]!==day.notes;
  const {totalSets,totalMin}=totalsOf(day);
  const metaParts=[`Buổi ${day.number} với HLV`,...(day.workouts.length?[`${day.workouts.length} bài`]:[]),...(totalSets?[`${totalSets} set`]:[]),...(totalMin?[`${totalMin} phút`]:[])];
  const isEditing=editingType===day.date;
  const repeatBtn=day.workouts.length?`<button type="button" class="button" data-action="coach-plan-repeat" data-date="${esc(day.date)}">Tập lại buổi này</button>`:'';
  const workouts=day.workouts.length?`<ol class="coach-plan-workouts">${day.workouts.map(w=>renderWorkout(w,days,day,esc)).join('')}</ol>`:'<p class="card-sub">Chưa có bài tập cho ngày này</p>';
  return `<section class="coach-plan-entry" data-date="${esc(day.date)}" aria-labelledby="coach-h-${esc(day.date)}"><div class="coach-plan-entry-head"><div><h2 id="coach-h-${esc(day.date)}">${esc(dayLabel(day.type))}, ${esc(ddmmyyyy(day.date))}</h2><p class="card-sub coach-plan-entry-meta">${esc(metaParts.join(' · '))}</p><button type="button" class="coach-plan-quiet-btn" data-action="coach-plan-type-edit" data-date="${esc(day.date)}" aria-expanded="${isEditing?'true':'false'}">Đổi loại ngày</button></div><div class="coach-plan-entry-actions">${repeatBtn}<button type="button" class="coach-plan-quiet-btn" data-action="coach-plan-edit-workout" data-date="${esc(day.date)}">Sửa bài</button></div></div>${isEditing?renderTypeForm(day,{esc,saving}):''}${workouts}<form class="coach-plan-note-form" data-date="${esc(day.date)}"><div class="coach-plan-note-head"><div class="coach-plan-note-label-wrap"><label for="${esc(id)}">Ghi chú buổi tập</label>${dirty?'<span class="coach-plan-dirty">Chưa lưu</span>':''}</div><button type="submit" class="button small"${busy?' disabled aria-busy="true"':''}>${busy?'Đang lưu…':'Lưu ghi chú'}</button></div><textarea id="${esc(id)}" name="notes" rows="2" maxlength="2000" placeholder="Ghi nhận cảm giác tập, chỉnh kỹ thuật hoặc lưu ý cho buổi sau"${busy?' disabled':''}>${esc(draft)}</textarea></form></section>`;
}

export function renderCoachPlanPage({plan={},esc,today=''}){
  const status=plan.status||'idle',days=coachDays(plan.items);
  const ready=status==='ready'&&days.length>0;
  const summary=ready?`${days.length} buổi, từ ${ddmmyyyy(days[days.length-1].date)}`:'Lịch sử buổi tập và ghi chú riêng';
  const addBusy=plan.saving==='__add__';
  const head=`<div class="page-heading coach-plan-header"><div><h1>Giáo Án HLV</h1><p class="coach-plan-summary">${esc(summary)}</p></div><details class="coach-plan-add-menu"><summary class="button coach-plan-add-open"${addBusy?' aria-busy="true"':''}>${addBusy?'Đang thêm…':'Thêm buổi'}</summary><form class="coach-plan-add" id="coach-plan-add-form"><label class="coach-plan-add-label" for="coach-plan-date">Ngày</label><input type="date" id="coach-plan-date" name="date" required value="${esc(plan.addDate||today)}"><button type="submit" class="button small"${addBusy?' disabled aria-busy="true"':''}>Thêm</button></form></details></div>`;
  const live=`<p class="form-note coach-plan-status" role="status" aria-live="polite">${plan.error&&status!=='error'?'':esc(plan.message||'')}</p>${plan.error&&status!=='error'?`<p class="form-note error" role="alert">${esc(plan.error)}</p>`:''}`;
  let body;
  if(status==='loading'||status==='idle')body='<p class="card-sub" role="status" aria-busy="true">Đang tải giáo án…</p>';
  else if(status==='error')body=`<div class="empty-state" role="alert"><h3>Chưa tải được giáo án</h3><p>${esc(plan.error||'Vui lòng thử lại')}</p><button type="button" class="button primary" data-action="coach-plan-retry">Thử lại</button></div>`;
  else if(!days.length)body='<div class="empty-state"><h3>Chưa có buổi nào</h3><p>Thêm ngày đầu tiên ở trên</p></div>';
  else{
    const groups=coachDayGroups(days);
    const activeDate=days.some(d=>d.date===plan.selectedDate)?plan.selectedDate:days[0].date;
    const activeGroup=groups.find(g=>g.days.some(d=>d.date===activeDate))||groups[0];
    const activeDates=new Set(activeGroup.days.map(d=>d.date));
    const typeBtns=groups.map(g=>renderTypeButton(g,{esc,selected:g===activeGroup,today})).join('');
    const tabs=activeGroup.days.map(d=>renderTab(d,{esc,selected:d.date===activeDate,noteDrafts:plan.drafts})).join('');
    const panels=days.map(d=>{
      const selected=d.date===activeDate;
      const aria=activeDates.has(d.date)?`aria-labelledby="coach-tab-${esc(d.date)}"`:`aria-label="${esc(`Buổi ${d.number}, ${ddmmyyyy(d.date)}`)}"`;
      return `<div class="coach-plan-panel" role="tabpanel" id="coach-panel-${esc(d.date)}" ${aria} data-date="${esc(d.date)}"${selected?'':' hidden="until-found"'}>${renderEntry(d,{days,esc,saving:plan.saving,noteDrafts:plan.drafts,editingType:plan.editingType})}</div>`;
    }).join('');
    body=`<div class="coach-plan-layout"><nav class="card coach-plan-types" aria-label="Loại ngày tập">${typeBtns}</nav><section class="card coach-plan-main"><div class="coach-plan-tablist" role="tablist" aria-label="Chọn ngày buổi tập">${tabs}</div><div class="coach-plan-panels">${panels}</div></section></div>`;
  }
  return head+live+body;
}
