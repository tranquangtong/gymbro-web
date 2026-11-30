// Month calendar for the Nhật ký page: per-day intake vs kcal target, workout kcal and
// protein progress, plus month insights that compare patterns instead of listing numbers.
import {active,MEALS,num,setsOf,shiftDate,today,workoutSummary} from '../core/core.js';
import {dayEnergy,macroProgress} from './dashboard.js';

export const KCAL_BAND=0.10; // within ±10% of the kcal target counts as on target
const WEEK=['T2','T3','T4','T5','T6','T7','CN'];
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const format=(n,d=0)=>n===null||n===undefined||!Number.isFinite(Number(n))?'—':Number(n).toLocaleString('vi-VN',{maximumFractionDigits:d});
const short=n=>n>=1000?format(n/1000,1)+'k':format(n);
const signed=n=>(n>0?'+':n<0?'−':'±')+format(Math.abs(n));
const mean=list=>list.length?list.reduce((a,b)=>a+b,0)/list.length:null;
const skipped=r=>String(r.skipped).toLowerCase()==='true';

export function monthOf(date){return String(date).slice(0,7);}
export function validMonth(month){return typeof month==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month);}
export function shiftMonth(month,n){const [y,m]=month.split('-').map(Number),d=new Date(Date.UTC(y,m-1+n,1));return d.toISOString().slice(0,7);}
export function monthDates(month){const [y,m]=month.split('-').map(Number),n=new Date(Date.UTC(y,m,0)).getUTCDate();return Array.from({length:n},(_,i)=>`${month}-${String(i+1).padStart(2,'0')}`);}
export function monthLabel(month){const [y,m]=month.split('-');return `Tháng ${Number(m)}, ${y}`;}
const weekdayIndex=date=>(new Date(date+'T12:00:00Z').getUTCDay()+6)%7; // Monday = 0

export function kcalStatus(intake,target){
  if(intake===null||intake===undefined)return 'none';
  if(!(target>0))return 'logged';
  const r=intake/target;return r<1-KCAL_BAND?'under':r>1+KCAL_BAND?'over':'on';
}

const DATE_KEY=/^\d{4}-\d{2}-\d{2}$/;
const WEEK_KEY=/^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/;
const WEEK_MS=7*24*60*60*1000;
const utcNoon=date=>Date.parse(date+'T12:00:00Z');
const dayMonth=date=>`${date.slice(8)}/${date.slice(5,7)}`;
const firstMonday=year=>{
  const jan4=`${year}-01-04`;
  return shiftDate(jan4,-weekdayIndex(jan4));
};

export function isoWeek(date){
  if(typeof date!=='string'||!DATE_KEY.test(date)||!Number.isFinite(utcNoon(date))||shiftDate(date,0)!==date)return null;
  const weekday=weekdayIndex(date);
  const thursday=shiftDate(date,3-weekday),monday=shiftDate(date,-weekday),sunday=shiftDate(date,6-weekday);
  if(![thursday,monday,sunday].every(d=>DATE_KEY.test(d)))return null;
  const year=thursday.slice(0,4);
  const week=1+(utcNoon(monday)-utcNoon(firstMonday(year)))/WEEK_MS;
  return {year:Number(year),week,monday,sunday};
}

export function weekKey(date){
  const w=isoWeek(date);
  return w?`${String(w.year).padStart(4,'0')}-W${String(w.week).padStart(2,'0')}`:null;
}

export function weekMonday(key){
  const match=typeof key==='string'&&WEEK_KEY.exec(key);
  if(!match)return null;
  const monday=shiftDate(firstMonday(match[1]),(Number(match[2])-1)*7);
  return weekKey(monday)===key?monday:null;
}

export function validWeek(key){return weekMonday(key)!==null;}

export function shiftWeek(key,n){
  const monday=weekMonday(key);
  if(!monday||!Number.isSafeInteger(n))return null;
  const shifted=new Date(utcNoon(monday)+n*WEEK_MS);
  return Number.isFinite(shifted.getTime())?weekKey(shifted.toISOString().slice(0,10)):null;
}

export function weekDates(key){
  const monday=weekMonday(key);
  return monday?Array.from({length:7},(_,i)=>shiftDate(monday,i)):[];
}

export function weekLabel(key){
  const monday=weekMonday(key);
  if(!monday)return '';
  const sunday=shiftDate(monday,6);
  const start=dayMonth(monday)+(monday.slice(0,4)===sunday.slice(0,4)?'':`/${monday.slice(0,4)}`);
  return `Tuần ${Number(key.slice(6))} · ${start} – ${dayMonth(sunday)}/${sunday.slice(0,4)}`;
}

const MEAL_ORDER=Object.keys(MEALS);
const knownAmount=value=>{
  const amount=num(value);
  return amount!==null&&amount>=0?amount:null;
};

function weekWorkout(row){
  const sets=setsOf(row);
  const load=set=>set.weight_kg??(row.kind==='assisted'?Infinity:0);
  let bestSet=null;
  for(const set of sets){
    const candidate={weight_kg:knownAmount(set.weight_kg),reps:num(set.reps)};
    if(!(candidate.reps>0))continue;
    const betterLoad=bestSet&&(row.kind==='assisted'?load(candidate)<load(bestSet):load(candidate)>load(bestSet));
    if(!bestSet||betterLoad||(load(candidate)===load(bestSet)&&candidate.reps>bestSet.reps))bestSet=candidate;
  }
  return {id:row.id,exercise:row.exercise,kind:row.kind,sets:sets.length,bestSet,
    duration_min:knownAmount(row.duration_min),kcal_burned_est:knownAmount(row.kcal_burned_est)};
}

export function calendarWeek(data,key,{current=today(),profile={}}={}){
  const dates=weekDates(key);
  if(!dates.length)return [];
  const index=rows=>{
    const byDate=new Map(dates.map(date=>[date,[]]));
    for(const row of active(rows||[]))byDate.get(row.date)?.push(row);
    return byDate;
  };
  const mealsByDate=index(data.WebMeals),workoutsByDate=index(data.WebWorkouts);
  return dates.map(date=>{
    const mealRows=mealsByDate.get(date),workoutRows=workoutsByDate.get(date);
    const items=macroProgress(mealRows,profile??{});
    const totals=Object.fromEntries(items.map(({key,value})=>[key,value]));
    const macros=Object.fromEntries(items.map(({key,value,target,percent,incomplete})=>[key,{value,target,pct:percent,incomplete}]));
    const slots=new Map([...MEAL_ORDER,'other'].map(meal=>[meal,{meal,rows:[],skipped:false}]));
    for(const row of mealRows){
      const slot=slots.get(row.meal)||slots.get('other');
      if(skipped(row)){slot.skipped=true;continue;}
      slot.rows.push({id:row.id,food:row.food,portion:row.portion??'',meal:row.meal,
        kcal:knownAmount(row.kcal),protein:knownAmount(row.protein),carbs:knownAmount(row.carbs),fat:knownAmount(row.fat)});
    }
    const meals=[...slots.values()].filter(slot=>slot.meal!=='other'||slot.rows.length||slot.skipped);
    const training=workoutRows.filter(row=>row.kind!=='rest');
    const {rest,burned}=dayEnergy([],workoutRows,date);
    return {date,weekday:weekdayIndex(date),future:date>current,today:date===current,meals,
      workouts:training.map(weekWorkout),rest,totals,macros,status:kcalStatus(totals.kcal,macros.kcal.target),
      sets:workoutSummary(training).sets,burned};
  });
}

// One entry per date of the month, with targets applied. Indexed by date in O(N) once.
export function calendarMonth(data,month,{current=today(),kcalTarget=null,proteinTarget=null}={}){
  const prefix=month+'-',mealsByDate=new Map(),workoutsByDate=new Map();
  for(const r of active(data.WebMeals||[])){
    if(skipped(r)||!String(r.date||'').startsWith(prefix))continue;
    let list=mealsByDate.get(r.date);if(!list){list=[];mealsByDate.set(r.date,list);}list.push(r);
  }
  for(const r of active(data.WebWorkouts||[])){
    if(!String(r.date||'').startsWith(prefix))continue;
    let list=workoutsByDate.get(r.date);if(!list){list=[];workoutsByDate.set(r.date,list);}list.push(r);
  }
  const kt=num(kcalTarget)>0?num(kcalTarget):null,pt=num(proteinTarget)>0?num(proteinTarget):null;
  return monthDates(month).map(date=>{
    const dayMeals=mealsByDate.get(date)||[],dayWorkouts=workoutsByDate.get(date)||[];
    const e=dayEnergy(dayMeals,dayWorkouts,date),training=dayWorkouts.filter(r=>r.kind!=='rest');
    return {...e,sets:workoutSummary(training).sets,session:training.length>0,future:date>current,today:date===current,weekday:weekdayIndex(date),
      status:kcalStatus(e.intake,kt),intakePct:kt&&e.intake!==null?e.intake/kt*100:null,proteinPct:pt&&e.protein!==null?e.protein/pt*100:null,proteinHit:pt&&e.protein!==null?e.protein>=pt:null};
  });
}

function longestRun(flags){let best=0,run=0;for(const f of flags){run=f?run+1:0;best=Math.max(best,run);}return best;}

// Month figures. Today is left out of averages and hit counts: the day is not over yet.
export function monthStats(days){
  const closed=days.filter(d=>!d.future&&!d.today),logged=closed.filter(d=>d.intake!==null);
  const withTarget=logged.filter(d=>d.status!=='logged'),proteinDays=closed.filter(d=>d.proteinHit!==null);
  const sessions=days.filter(d=>!d.future&&d.session),burnKnown=sessions.filter(d=>d.burned!==null&&d.burned>0);
  // Current streak counts back from yesterday; today extends it once its protein is reached.
  let streak=0;const past=days.filter(d=>!d.future);for(let i=past.length-1;i>=0;i--){const d=past[i];if(d.today&&!d.proteinHit)continue;if(d.proteinHit)streak++;else break;}
  return {
    closedDays:closed.length,loggedDays:logged.length,missingDays:closed.length-logged.length,
    avgIntake:mean(logged.map(d=>d.intake)),avgIntakePct:mean(withTarget.map(d=>d.intakePct)),
    under:withTarget.filter(d=>d.status==='under').length,on:withTarget.filter(d=>d.status==='on').length,over:withTarget.filter(d=>d.status==='over').length,withTarget:withTarget.length,
    proteinDays:proteinDays.length,proteinHits:proteinDays.filter(d=>d.proteinHit).length,avgProtein:mean(proteinDays.map(d=>d.protein)),avgProteinPct:mean(proteinDays.map(d=>d.proteinPct)),
    proteinStreak:streak,proteinBest:longestRun(days.filter(d=>!d.future).map(d=>!!d.proteinHit)),
    sessions:sessions.length,burnTotal:burnKnown.reduce((n,d)=>n+d.burned,0),burnKnown:burnKnown.length,
    trainIntake:mean(logged.filter(d=>d.session).map(d=>d.intake)),trainDays:logged.filter(d=>d.session).length,
    restIntake:mean(logged.filter(d=>!d.session).map(d=>d.intake)),restDays:logged.filter(d=>!d.session).length,
    weekendIntake:mean(logged.filter(d=>d.weekday>=5).map(d=>d.intake)),weekendDays:logged.filter(d=>d.weekday>=5).length,
    weekdayIntake:mean(logged.filter(d=>d.weekday<5).map(d=>d.intake)),weekdayDays:logged.filter(d=>d.weekday<5).length
  };
}

// Short, specific findings; each only when the data supports it.
export function monthInsights(stats,prev=null,{kcalTarget=null,proteinTarget=null,prevLabel=''}={}){
  const out=[],kt=num(kcalTarget)>0?num(kcalTarget):null,pt=num(proteinTarget)>0?num(proteinTarget):null;
  if(stats.withTarget>=3&&kt){
    const gap=stats.avgIntake-kt,worst=stats.under>=stats.over?['thiếu',stats.under]:['vượt',stats.over];
    out.push({tone:stats.on>=stats.withTarget/2?'ok':'warn',lead:`Kcal đúng mục tiêu ${stats.on}/${stats.withTarget} ngày`,text:`${worst[1]?`${worst[0]} ${worst[1]} ngày; `:''}trung bình ${format(stats.avgIntake)} kcal, ${gap<0?'thiếu':'dư'} ${format(Math.abs(gap))} kcal/ngày so với ${format(kt)}.`});
  }
  if(stats.proteinDays>=3&&pt){
    out.push({tone:stats.proteinHits>=stats.proteinDays*.7?'ok':'warn',lead:`Protein đạt ${stats.proteinHits}/${stats.proteinDays} ngày`,text:`trung bình ${format(stats.avgProtein)} g (${format(stats.avgProteinPct)}% của ${format(pt)} g). ${stats.proteinStreak>=2?`Đang có chuỗi ${stats.proteinStreak} ngày liên tiếp đạt`:'Chưa có chuỗi đạt liên tiếp'}${stats.proteinBest>stats.proteinStreak&&stats.proteinBest>=2?`; dài nhất tháng: ${stats.proteinBest} ngày`:''}.`});
  }
  if(stats.trainDays>=2&&stats.restDays>=2){
    const diff=stats.trainIntake-stats.restIntake;
    out.push({tone:'info',lead:`Ngày tập ăn ${Math.abs(diff)<100?'gần bằng':diff>0?'nhiều hơn':'ít hơn'} ngày không tập`,text:`${format(stats.trainIntake)} so với ${format(stats.restIntake)} kcal (${signed(Math.round(diff))}).`});
  }
  if(stats.weekendDays>=2&&stats.weekdayDays>=3){
    const diff=stats.weekendIntake-stats.weekdayIntake;
    if(Math.abs(diff)>=150)out.push({tone:'info',lead:`Cuối tuần ăn ${diff>0?'nhiều':'ít'} hơn ngày thường`,text:`${format(stats.weekendIntake)} so với ${format(stats.weekdayIntake)} kcal (${signed(Math.round(diff))}).`});
  }
  if(prev&&prev.loggedDays>=5&&stats.loggedDays>=5){
    const parts=[`kcal TB ${signed(Math.round(stats.avgIntake-prev.avgIntake))}`];
    if(pt&&prev.proteinDays&&stats.proteinDays)parts.push(`đạt protein ${format(prev.proteinHits/prev.proteinDays*100)}% → ${format(stats.proteinHits/stats.proteinDays*100)}% số ngày`);
    parts.push(`${prev.sessions} → ${stats.sessions} buổi tập`);
    out.push({tone:'info',lead:`So với ${prevLabel||'tháng trước'}`,text:parts.join(', ')+'.'});
  }
  if(stats.missingDays>0)out.push({tone:'muted',lead:`${stats.missingDays} ngày chưa ghi ăn uống`,text:'không tính vào trung bình.'});
  return out;
}

function weekHighlights(days,key,rank){
  const ranked=[...days].sort((a,b)=>rank(a)-rank(b));
  const first=ranked[0],last=ranked.at(-1);
  if(ranked.length<2||rank(first)===rank(last))return null;
  const highlight=d=>({date:d.date,value:d.totals[key],pct:d.macros[key].pct});
  return {highlightMacro:key,bestDay:highlight(first),worstDay:highlight(last)};
}

export function weekStats(days){
  const closed=days.filter(d=>!d.future&&!d.today);
  const logged=closed.filter(d=>d.totals.kcal!==null);
  const withTarget=logged.filter(d=>d.macros.kcal.pct!==null);
  const proteinLogged=closed.filter(d=>d.totals.protein!==null);
  const proteinDays=proteinLogged.filter(d=>d.macros.protein.pct!==null);
  const sessions=days.filter(d=>!d.future&&d.workouts.length);
  const burnKnown=sessions.filter(d=>d.burned!==null);
  const avgPct=(entries,key)=>mean(entries.map(d=>d.macros[key].pct).filter(pct=>pct!==null));
  const highlights=weekHighlights(withTarget,'kcal',d=>Math.abs(d.macros.kcal.pct-100))
    ??weekHighlights(proteinLogged,'protein',d=>-d.totals.protein)
    ??{highlightMacro:null,bestDay:null,worstDay:null};
  return {
    closedDays:closed.length,loggedDays:logged.length,missingDays:closed.length-logged.length,
    avgIntake:mean(logged.map(d=>d.totals.kcal)),avgIntakePct:avgPct(withTarget,'kcal'),
    withTarget:withTarget.length,under:withTarget.filter(d=>d.status==='under').length,
    on:withTarget.filter(d=>d.status==='on').length,over:withTarget.filter(d=>d.status==='over').length,
    proteinDays:proteinDays.length,proteinHits:proteinDays.filter(d=>d.macros.protein.pct>=100).length,
    avgProtein:mean(proteinLogged.map(d=>d.totals.protein)),avgProteinPct:avgPct(proteinDays,'protein'),
    avgCarbsPct:avgPct(closed,'carbs'),avgFatPct:avgPct(closed,'fat'),
    sessions:sessions.length,trainingLoggedDays:days.filter(d=>!d.future&&(d.rest||d.workouts.length)).length,
    sets:sessions.reduce((n,d)=>n+d.sets,0),burnTotal:burnKnown.reduce((n,d)=>n+d.burned,0),burnKnown:burnKnown.length,
    ...highlights
  };
}

export function weekInsights(stats,prev=null,{kcalTarget=null,proteinTarget=null,prevLabel=''}={}){
  const out=[];
  const extremes=stats.bestDay&&stats.worstDay
    ? stats.highlightMacro==='kcal'
      ? ` Ngày ${dayMonth(stats.bestDay.date)} gần mục tiêu nhất (${format(stats.bestDay.pct)}%), ngày ${dayMonth(stats.worstDay.date)} lệch nhiều nhất (${format(stats.worstDay.pct)}%).`
      : ` Protein cao nhất ngày ${dayMonth(stats.bestDay.date)} (${format(stats.bestDay.value,1)} g), thấp nhất ngày ${dayMonth(stats.worstDay.date)} (${format(stats.worstDay.value,1)} g).`
    : '';

  if(stats.loggedDays){
    const target=num(kcalTarget)>0?` ${format(kcalTarget)} kcal`:' đã đặt';
    const intake=`Trung bình ${format(stats.avgIntake)} kcal/ngày`;
    out.push(stats.withTarget
      ? {tone:stats.on>=stats.withTarget/2?'ok':'warn',lead:`Kcal đúng mục tiêu ${stats.on}/${stats.withTarget} ngày`,text:`${intake} (${format(stats.avgIntakePct)}% mục tiêu${target}).${stats.highlightMacro==='kcal'?extremes:''}`}
      : {tone:'info',lead:'Năng lượng đã ghi trong tuần',text:`${intake} trên ${stats.loggedDays} ngày có số liệu.`});
  }

  const macros=[];
  if(stats.avgProtein!==null){
    const target=num(proteinTarget)>0?` ${format(proteinTarget,1)} g`:' đã đặt';
    const pct=stats.avgProteinPct!==null?` (${format(stats.avgProteinPct)}% mục tiêu${target})`:'';
    macros.push(`Protein trung bình ${format(stats.avgProtein,1)} g${pct}`);
  }
  if(stats.avgCarbsPct!==null)macros.push(`carbs ${format(stats.avgCarbsPct)}% mục tiêu`);
  if(stats.avgFatPct!==null)macros.push(`chất béo ${format(stats.avgFatPct)}% mục tiêu`);
  if(macros.length){
    out.push({tone:stats.proteinDays?(stats.proteinHits>=stats.proteinDays*.7?'ok':'warn'):'info',
      lead:stats.proteinDays?`Protein đạt ${stats.proteinHits}/${stats.proteinDays} ngày có số liệu`:'Các chất dinh dưỡng đã ghi',
      text:macros.join(', ')+'.'+(stats.highlightMacro==='protein'?extremes:'')});
  }

  if(stats.sessions){
    const burn=stats.burnKnown?` Tiêu hao ước tính ${format(stats.burnTotal)} kcal trong ${stats.burnKnown}/${stats.sessions} buổi có số liệu.`:'';
    out.push({tone:'info',lead:`Tập ${stats.sessions} buổi trong tuần`,text:`Tổng ${stats.sets} set.${burn}`});
  }

  if(prev){
    const parts=[];
    if(prev.loggedDays&&stats.loggedDays)parts.push(`kcal trung bình ${signed(Math.round(stats.avgIntake-prev.avgIntake))} mỗi ngày`);
    if(prev.proteinDays&&stats.proteinDays)parts.push(`tỷ lệ ngày đạt protein ${format(prev.proteinHits/prev.proteinDays*100)}% → ${format(stats.proteinHits/stats.proteinDays*100)}%`);
    if(prev.trainingLoggedDays&&stats.trainingLoggedDays)parts.push(`${prev.sessions} → ${stats.sessions} buổi tập (${signed(stats.sets-prev.sets)} set)`);
    if(parts.length)out.push({tone:'info',lead:`So với ${prevLabel||'tuần trước'}`,text:parts.join(', ')+'.'});
  }

  if(stats.missingDays)out.push({tone:'muted',lead:`${stats.missingDays} ngày chưa có số liệu kcal`,text:'Trung bình kcal chỉ tính các ngày đã kết thúc và có số liệu.'});
  return out;
}

function cellLabel(d,{kcalTarget,proteinTarget}){
  const parts=[d.date];
  parts.push(d.intake===null?'chưa ghi ăn':`ăn ${format(d.intake)}${kcalTarget?' / '+format(kcalTarget):''} kcal${d.intakeIncomplete?' (chưa đủ)':''}`);
  if(d.protein!==null)parts.push(`protein ${format(d.protein,1)} g${d.proteinPct!==null?` (${format(d.proteinPct)}%)`:''}`);
  parts.push(d.session?(d.burned?`tập ${format(d.burned)} kcal`:'có tập'):d.rest?'ngày nghỉ':'không tập');
  return parts.join(', ');
}

export function renderCalendar({month,days,stats,insights,selected,current=today(),kcalTarget=null,proteinTarget=null}){
  const thisMonth=monthOf(current),canNext=month<thisMonth,lead=(days[0]?.weekday)||0;
  const nav=`<div class="cal-nav"><button class="icon-button" data-action="cal-prev" aria-label="Tháng trước">‹</button><label class="cal-month"><span>${monthLabel(month)}</span><input id="cal-month" type="month" value="${month}" max="${thisMonth}" aria-label="Chọn tháng"></label><button class="icon-button" data-action="cal-next" aria-label="Tháng sau" ${canNext?'':'disabled'}>›</button>${month!==thisMonth?'<button class="text-button" data-action="cal-today">Tháng này</button>':''}</div>`;
  const tile=(cls,label,value,sub)=>`<div class="chart-stat ${cls}"><small>${label}</small><strong>${value}</strong><span>${sub}</span></div>`;
  const tiles=`<div class="cal-stats">${tile('intake','Kcal TB / ngày',format(stats.avgIntake),stats.avgIntakePct!==null?`${format(stats.avgIntakePct)}% mục tiêu · đúng ${stats.on}/${stats.withTarget} ngày`:kcalTarget?'chưa đủ số liệu':'chưa đặt mục tiêu')}${tile('protein','Ngày đạt protein',proteinTarget?`${stats.proteinHits}<em>/${stats.proteinDays}</em>`:'—',proteinTarget?`TB ${format(stats.avgProtein)} g · ${format(stats.avgProteinPct)}%`:'chưa đặt mục tiêu')}${tile('burn','Buổi tập',String(stats.sessions),stats.burnKnown?`${format(stats.burnTotal)} kcal ước tính`:'chưa có kcal tập')}${tile('logged','Đã ghi',`${stats.loggedDays}<em>/${stats.closedDays}</em>`,`ngày${stats.closedDays<days.filter(d=>!d.future).length?' · chưa tính hôm nay':''}`)}</div>`;
  const notes=insights.length?`<ul class="cal-insights">${insights.map(i=>`<li class="${i.tone}"><strong>${escape(i.lead)}:</strong> ${escape(i.text)}</li>`).join('')}</ul>`:'<p class="card-sub">Ghi thêm vài ngày để có nhận xét cho tháng này.</p>';
  const cells=days.map(d=>{
    const missing=!d.future&&!d.today&&d.intake===null;
    const cls=['cal-day','k-'+d.status,d.today?'today':'',d.future?'future':'',missing?'missing':'',d.date===selected?'selected':'',d.proteinHit?'p-hit':''].filter(Boolean).join(' ');
    const p=d.proteinPct===null?'':`<span class="cal-protein" title="Protein ${format(d.proteinPct)}%"><i style="width:${Math.min(100,d.proteinPct).toFixed(0)}%"></i></span><span class="cal-protein-pct">P ${format(d.proteinPct)}%</span>`;
    const burn=d.session?`<span class="cal-burn">${d.burned?format(d.burned)+' tập':'Tập'}</span>`:d.rest?'<span class="cal-burn rest">Nghỉ</span>':'';
    const kcal=d.intake===null?(missing?'<span class="cal-missing">Chưa ghi</span>':''):`<span class="cal-kcal"><b class="full">${format(d.intake)}</b><b class="short">${short(d.intake)}</b>${d.intakeIncomplete?'*':''}</span>`;
    return `<button type="button" class="${cls}" data-action="cal-day" data-date="${d.date}" ${d.future?'disabled':''} aria-pressed="${d.date===selected}" aria-label="${escape(cellLabel(d,{kcalTarget,proteinTarget}))}"><span class="cal-num">${Number(d.date.slice(8))}</span>${kcal}${p}${burn}</button>`;
  }).join('');
  const legend=`<div class="cal-legend"><span><i class="k-under"></i>Thiếu kcal (&lt;90%)</span><span><i class="k-on"></i>Đúng mục tiêu (±10%)</span><span><i class="k-over"></i>Vượt (&gt;110%)</span><span><i class="p-key"></i>Protein so với mục tiêu</span><span><i class="b-key"></i>Kcal tập (ước tính)</span></div>`;
  return `${nav}${tiles}<section class="cal-notes"><h3>Nhận xét</h3>${notes}</section><div class="cal-grid" role="group" aria-label="${monthLabel(month)}">${WEEK.map(w=>`<span class="cal-weekday">${w}</span>`).join('')}${'<span class="cal-pad"></span>'.repeat(lead)}${cells}</div>${legend}`;
}

// Numbers for the selected day's panel.
export function renderDayHeadline(d,{kcalTarget=null,proteinTarget=null}={}){
  const kt=num(kcalTarget)>0?num(kcalTarget):null,pt=num(proteinTarget)>0?num(proteinTarget):null;
  const item=(cls,label,value,sub)=>`<div class="cal-figure ${cls}"><small>${label}</small><strong>${value}</strong>${sub?`<span>${sub}</span>`:''}</div>`;
  const statusText={under:'thiếu',on:'đúng mục tiêu',over:'vượt',logged:'',none:''}[d.status];
  return `<div class="cal-figures">${item('intake k-'+d.status,'Ăn vào',d.intake===null?'—':format(d.intake)+(d.intakeIncomplete?'*':''),kt&&d.intake!==null?`/ ${format(kt)} kcal · ${format(d.intakePct)}% · ${statusText}`:'kcal')}${item('protein'+(d.proteinHit?' p-hit':''),'Protein',d.protein===null?'—':format(d.protein,1)+(d.proteinIncomplete?'*':''),pt&&d.protein!==null?`/ ${format(pt)} g · ${format(d.proteinPct)}%${d.proteinHit?' · đạt':''}`:'g')}${item('burn','Tập luyện',d.session?(d.burned?format(d.burned):'—'):d.rest?'Nghỉ':'—',d.session?`kcal ước tính · ${d.sets} set`:d.rest?'ngày nghỉ':'không tập')}</div>`;
}
