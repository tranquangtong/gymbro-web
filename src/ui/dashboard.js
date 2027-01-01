import {currentNutritionTargets} from '../data/access.js';
import {active,num,shiftDate,dateLabel,today,workoutSummary,norm,setsOf,exerciseKey} from '../core/core.js';
export const DASHBOARD_DAYS=12;
const skipped=r=>String(r.skipped).toLowerCase()==='true';
const valid=v=>num(v)!==null&&num(v)>=0;
export function macroProgress(rows,profile={}){
  const meals=active(rows).filter(r=>!skipped(r)),goal=profile.goal&&typeof profile.goal==='object'?profile.goal:{};
  const items=[['kcal','Năng lượng','kcal',profile.kcal_target],['protein','Protein','g',profile.protein_target],['carbs','Carbs','g',goal.carbs_target],['fat','Chất béo','g',goal.fat_target]].map(([key,label,unit,rawTarget])=>{
    const known=meals.filter(r=>valid(r[key])),value=known.length?known.reduce((sum,r)=>sum+num(r[key]),0):null,target=num(rawTarget)>0?num(rawTarget):null;
    const percent=value!==null&&target!==null?value/target*100:null;
    const name=r=>String(r.food||'').trim()||'Món không tên',groups=new Map();
    for(const r of known){const v=num(r[key]);if(!(v>0))continue;const k=norm(name(r));const g=groups.get(k)||{food:name(r),meals:new Set(),value:0,entries:0};g.value+=v;g.entries++;if(r.meal)g.meals.add(r.meal);groups.set(k,g);}
    const top=[...groups.values()].sort((a,b)=>b.value-a.value).slice(0,3).map(g=>({food:g.food,meals:[...g.meals],entries:g.entries,value:g.value,share:value>0?g.value/value*100:0}));
    const missing=meals.filter(r=>!valid(r[key])).map(name);
    return {key,label,unit,value,target,percent,fill:percent===null?0:Math.max(0,Math.min(percent,100)),over:percent!==null&&percent>100+1e-8,known:known.length,count:meals.length,incomplete:known.length<meals.length,top,missing,energyShare:null};
  });
  // Share of logged energy from each macro (4/4/9 kcal per gram); only meaningful when kcal is known.
  const kcal=items[0].value,factor={protein:4,carbs:4,fat:9};
  for(const m of items)if(factor[m.key]&&kcal>0&&m.value!==null)m.energyShare=m.value*factor[m.key]/kcal*100;
  return items;
}
// The chart stays anchored on today while the selected day is inside the recent window; otherwise it ends on that day.
export function chartEndDate(selected,current=today(),range=DASHBOARD_DAYS){
  return selected>=shiftDate(current,1-range)&&selected<=current?current:selected;
}
export function energyDays(data,end,range=DASHBOARD_DAYS){
  if(!Number.isInteger(range)||range<1||range>28)throw Error('Khoảng biểu đồ không hợp lệ.');
  const start=shiftDate(end,1-range),mealsByDate=new Map(),workoutsByDate=new Map();
  for(const r of active(data.WebMeals||[])){
    if(skipped(r)||!r.date||r.date<start||r.date>end)continue;
    let list=mealsByDate.get(r.date);if(!list){list=[];mealsByDate.set(r.date,list);}list.push(r);
  }
  for(const r of active(data.WebWorkouts||[])){
    if(!r.date||r.date<start||r.date>end)continue;
    let list=workoutsByDate.get(r.date);if(!list){list=[];workoutsByDate.set(r.date,list);}list.push(r);
  }
  return Array.from({length:range},(_,i)=>{
    const date=shiftDate(end,i-range+1);
    return dayEnergy(mealsByDate.get(date)||[],workoutsByDate.get(date)||[],date);
  });
}
// Totals for one date from active meals/workouts: null = nothing known, * flags = partial.
export function dayEnergy(meals,workouts,date){
  const food=meals.filter(r=>r.date===date),foodKnown=food.filter(r=>valid(r.kcal)),training=workouts.filter(r=>r.date===date&&r.kind!=='rest'),trainingKnown=training.filter(r=>valid(r.kcal_burned_est));
    const rest=workouts.some(r=>r.date===date&&r.kind==='rest')&&training.length===0;
    const proteinKnown=food.filter(r=>valid(r.protein));
    return {date,protein:proteinKnown.length?proteinKnown.reduce((n,r)=>n+num(r.protein),0):null,proteinIncomplete:proteinKnown.length<food.length,proteinKnown:proteinKnown.length,intake:foodKnown.length?foodKnown.reduce((n,r)=>n+num(r.kcal),0):null,burned:trainingKnown.length?trainingKnown.reduce((n,r)=>n+num(r.kcal_burned_est),0):rest?0:null,intakeIncomplete:foodKnown.length<food.length,burnIncomplete:trainingKnown.length<training.length,intakeKnown:foodKnown.length,intakeCount:food.length,burnKnown:trainingKnown.length,burnCount:training.length,rest};
}
export function chooseDashboardDate(value,current=today(),{allowFuture=false}={}){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Ngày Dashboard không hợp lệ.');
  const time=Date.parse(value+'T12:00:00Z');if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==value||(!allowFuture&&value>current))throw Error(allowFuture?'Chọn ngày hợp lệ.':'Chọn ngày hợp lệ, không sau hôm nay.');
  return value===current?null:value;
}
export function dashboardDay(data,date=today()){
  const meals=active(data.WebMeals||[]).filter(r=>r.date===date),workouts=active(data.WebWorkouts||[]).filter(r=>r.date===date);
  return {date,meals,workouts,profile:currentNutritionTargets(data.WebProfile||[]),summary:workoutSummary(workouts),week:workoutSummary(active(data.WebWorkouts||[]).filter(r=>r.date>=shiftDate(date,-6)&&r.date<=date))};
}
export function energyScales(days){
  const intakeMax=Math.max(500,Math.ceil(Math.max(0,...days.map(d=>d.intake??0))/500)*500),burnMax=Math.max(100,Math.ceil(Math.max(0,...days.map(d=>d.burned??0))/100)*100);
  return {intakeMax,burnMax};
}
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const format=(n,d=0)=>n===null?'—':Number(n).toLocaleString('vi-VN',{maximumFractionDigits:d});
// Liquid Glass gradients shared by the desktop and phone charts (stop colours come from CSS).
const GLASS_DEFS=`<defs><linearGradient id="cg-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="cg-body-a"/><stop offset="1" class="cg-body-b"/></linearGradient><linearGradient id="cg-rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="cg-rim-a"/><stop offset=".35" class="cg-rim-b"/><stop offset="1" class="cg-rim-c"/></linearGradient><linearGradient id="cg-sheen" x1="0" y1="0" x2="1" y2=".55"><stop offset="0" class="cg-sheen-a"/><stop offset=".5" class="cg-sheen-b"/></linearGradient><linearGradient id="cg-gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="cg-gloss-a"/><stop offset=".6" class="cg-gloss-b"/></linearGradient></defs>`;
const glossRect=(gx,gy,gw,gh,r)=>gh>2?`<rect class="bar-gloss" x="${gx}" y="${gy}" width="${gw}" height="${gh}" rx="${r}"/>`:'';
const MEAL_NAMES={breakfast:'sáng',lunch:'trưa',dinner:'tối',snack:'phụ'};
function renderDialPopover(m){
  const d=m.key==='kcal'?0:1,lower=m.label.toLowerCase();
  const share=m.energyShare!==null?`<p class="dial-pop-share"><strong>${format(m.energyShare)}%</strong> năng lượng đã ghi đến từ ${lower} (1 g = ${m.key==='fat'?9:4} kcal).</p>`:'';
  const top=m.top.length?`<p class="dial-pop-label">Món đóng góp nhiều nhất</p><ol class="dial-pop-list">${m.top.map(t=>`<li><span class="dial-pop-food">${escape(t.food)}${t.entries>1?` <span class="dial-pop-count">×${t.entries}</span>`:''}${t.meals.length?`<small>Bữa ${t.meals.map(k=>MEAL_NAMES[k]||k).join(', ')}</small>`:''}</span><span class="dial-pop-value">${format(t.value,d)} ${m.unit}<small>${format(t.share)}%</small></span><span class="dial-pop-bar" aria-hidden="true"><span style="width:${Math.min(100,t.share).toFixed(1)}%"></span></span></li>`).join('')}</ol>`:`<p class="dial-pop-empty">Chưa có món nào có số liệu ${lower}.</p>`;
  const missing=m.missing.length?`<p class="dial-pop-missing">Chưa có số liệu: ${m.missing.slice(0,3).map(escape).join(', ')}${m.missing.length>3?` và ${m.missing.length-3} món khác`:''}. Tổng thực tế có thể cao hơn.</p>`:'';
  return `<div class="dial-pop" id="dial-pop-${m.key}" role="region" aria-label="Chi tiết ${escape(lower)}"><p class="dial-pop-title">${m.label}: ${format(m.value,d)} ${m.unit}</p>${share}${top}${missing}</div>`;
}
export function renderMacroDials(items){
  return `<div class="macro-dials">${items.map(m=>{
    // Protein is the one macro where reaching or passing the target is good: an achievement, not a warning.
    const achieved=m.key==='protein'&&m.target!==null&&m.value!==null&&m.value>=m.target-1e-8,over=m.over&&!achieved;
    const status=m.target===null?'Chưa đặt mục tiêu':m.value===null?'Chưa có số liệu':achieved?`Đạt${m.value-m.target>=0.05?` · +${format(m.value-m.target,1)} ${m.unit}`:' mục tiêu'}`:m.over?`Vượt ${format(m.value-m.target,1)} ${m.unit}`:`Còn ${format(Math.max(0,m.target-m.value),1)} ${m.unit}`;
    const label=`${m.label}: ${m.value===null?'chưa có số liệu':format(m.value,1)+' '+m.unit}${m.target===null?', chưa đặt mục tiêu':', mục tiêu '+format(m.target,1)+' '+m.unit}. ${status}${m.incomplete?'. Tổng chưa đầy đủ.':''}`;
    return `<article class="macro-dial ${m.key}${over?' over':''}${achieved?' achieved':''}${m.target===null?' no-target':''}" aria-label="${escape(label)}"><h3>${m.label}</h3><button type="button" class="dial-trigger" aria-expanded="false" aria-controls="dial-pop-${m.key}" aria-label="Xem chi tiết ${escape(m.label.toLowerCase())}"><div class="dial-circle"><svg viewBox="0 0 120 120" role="img" aria-label="${escape(label)}"><circle class="dial-track" cx="60" cy="60" r="51"/><circle class="dial-fill" cx="60" cy="60" r="51" pathLength="100" stroke-dasharray="${m.fill.toFixed(2)} 100" stroke-dashoffset="0"/></svg><div class="dial-value"><strong>${format(m.value,m.key==='kcal'?0:1)}</strong><small>${m.unit}</small></div></div></button>${renderDialPopover(m)}<div class="dial-target">${m.target!==null?'/ '+format(m.target,1)+' '+m.unit:'Chưa đặt mục tiêu'}</div><p class="dial-status">${m.target!==null?status:'Đặt mục tiêu để xem %'}${m.percent!==null?' · '+format(m.percent)+'%':''}</p>${m.incomplete?'<small class="dial-incomplete">Chưa đủ số liệu</small>':''}</article>`;
  }).join('')}</div>`;
}
export const MEAL_SHORT={breakfast:'Sáng',lunch:'Trưa',dinner:'Tối',snack:'Phụ'};
// One plate per meal, sized by known kcal; unknown kcal is reported, never counted as 0.
export function energyHero(rows,profile={}){
  const meals=active(rows).filter(r=>!skipped(r)),target=num(profile.kcal_target)>0?num(profile.kcal_target):null;
  const groups=[...Object.entries(MEAL_SHORT),['other','Khác']].map(([key,label])=>{
    const known=meals.filter(r=>(key==='other'?!MEAL_SHORT[r.meal]:r.meal===key)&&valid(r.kcal));
    return known.length?{key,label,kcal:known.reduce((n,r)=>n+num(r.kcal),0)}:null;
  }).filter(Boolean);
  const total=groups.reduce((n,g)=>n+g.kcal,0),remaining=target===null?null:target-total;
  return {plates:groups,total,target,remaining,over:remaining!==null&&remaining<0,unknown:meals.filter(r=>!valid(r.kcal)).length,count:meals.length};
}
export function renderEnergyHero(h,{isToday=true,readOnly=false}={}){
  const day=isToday?'hôm nay':'trong ngày',max=Math.max(h.total,h.target??0);
  const caption='Đã ăn '+day,big=h.total;
  const status=h.target===null?'none':h.over?'over':h.remaining===0?'reached':'under';
  const sub={none:'Chưa đặt mục tiêu kcal.',under:`Còn ${format(h.remaining)} kcal nữa là chạm mục tiêu ${format(h.target)}.`,reached:`Vừa chạm mục tiêu ${format(h.target)} kcal.`,over:`Đã vượt mục tiêu ${format(h.target)} thêm ${format(-h.remaining)} kcal.`}[status];
  const empty=h.target!==null&&h.remaining>0?h.remaining:0;
  const describe=`${caption}: ${format(big)} kcal. `+(h.plates.length?h.plates.map(p=>`${p.label} ${format(p.kcal)}`).join(', ')+' kcal.':'Chưa có món nào có kcal.')+(h.target!==null?` Mục tiêu ${format(h.target)} kcal.`:'');
  const bar=max>0?`<div class="barbell" role="img" aria-label="${escape(describe)}"><span class="barbell-bar"></span><span class="barbell-collar start"></span><div class="barbell-plates">${h.plates.map(p=>`<div class="plate meal-${p.key}" style="--kcal:${p.kcal}"></div>`).join('')}${empty?`<div class="plate empty" style="--kcal:${empty}"></div>`:''}</div><span class="barbell-collar end"></span>${h.target!==null&&h.target<max?`<span class="barbell-target" style="--target:${(h.target/max).toFixed(4)}" title="Mục tiêu ${format(h.target)} kcal"></span>`:''}</div><div class="plate-labels" aria-hidden="true">${h.plates.map(p=>`<div style="--kcal:${p.kcal}"><strong>${format(p.kcal)}</strong>${p.label}</div>`).join('')}${empty?`<div style="--kcal:${empty}"><strong>${format(empty)}</strong>còn trống</div>`:''}</div>`:'';
  const note=h.unknown?`<p class="form-note">${h.unknown} món chưa có kcal, chưa tính vào thanh.</p>`:!h.count?`<p class="form-note">Chưa ghi món nào ${day}.</p>`:'';
  return `<section class="energy-hero" aria-label="Năng lượng ${day}"><p class="energy-caption">${caption}</p><p class="energy-big"><strong>${format(big)}</strong><span>kcal</span></p><p class="energy-sub ${status}">${sub}${h.target===null&&!readOnly?' <button class="text-button" data-action="new-profile" data-targets="true">Đặt mục tiêu</button>':''}</p>${bar}${note}</section>`;
}
export function energyFocusDate(days,current=today()){
  return days.some(d=>d.date===current)?current:days.at(-1)?.date||'';
}
export function focusEnergyChart(root,previous=null){
  const element=root.querySelector('.energy-chart-scroll');if(!element)return;
  if(previous?.key===element.dataset.chartKey){element.scrollLeft=previous.left;return;}
  const width=num(element.dataset.chartWidth),x=num(element.dataset.focusX);
  if(!(width>0)||x===null)return;
  const max=Math.max(0,element.scrollWidth-element.clientWidth);
  element.scrollLeft=Math.max(0,Math.min(max,x/width*element.scrollWidth-element.clientWidth/2));
}
export function renderEnergyChart(days,{currentDate=today(),target=null,proteinTarget=null,selectedDate=null}={}){
  const hasProtein=days.some(d=>num(d.protein)!==null)||num(proteinTarget)>0,hasBurn=days.some(d=>num(d.burned)!==null);
  if(!days.some(d=>num(d.intake)!==null||num(d.burned)!==null||num(d.protein)!==null))return `<div class="chart-empty">Chưa có số liệu dinh dưỡng hoặc tập luyện trong ${days.length} ngày đã chọn.</div>`;
  const goal=num(target)>0?num(target):null,proteinGoal=num(proteinTarget)>0?num(proteinTarget):null;
  const axisSpace=hasProtein&&hasBurn?92:0,width=Math.max(900,days.length*84+132)+axisSpace,height=320,left=66,right=width-66-axisSpace,top=42,bottom=244,step=(right-left)/days.length,bw=Math.min(28,step*.3);
  const maxKcal=Math.max(500,Math.ceil(Math.max(goal?goal*1.1:0,...days.map(d=>num(d.intake)??0))/500)*500);
  const maxProtein=Math.max(50,Math.ceil(Math.max(proteinGoal?proteinGoal*1.1:0,...days.map(d=>num(d.protein)??0))/50)*50);
  const maxBurn=energyScales(days).burnMax;
  const x=i=>left+(i+.5)*step,yKcal=v=>bottom-v/maxKcal*(bottom-top),yProtein=v=>bottom-v/maxProtein*(bottom-top),yBurn=v=>bottom-v/maxBurn*(bottom-top);
  const intakeX=i=>x(i)-(hasProtein?bw+3:bw/2),proteinX=i=>x(i)+3;
  const selected=days.some(d=>d.date===selectedDate)?selectedDate:null,focusDate=selected||energyFocusDate(days,currentDate),focusIndex=days.findIndex(d=>d.date===focusDate);
  const describe=d=>`${dateLabel(d.date)} · Ăn vào: ${format(num(d.intake))} kcal${d.intakeIncomplete?' (chưa đầy đủ)':''} · Tập luyện: ${format(num(d.burned))} kcal${d.rest?' (nghỉ)':d.burnIncomplete?' (chưa đầy đủ)':''} · Protein: ${format(num(d.protein),1)} g${d.proteinIncomplete?' (chưa đầy đủ)':''}`;
  const segments=[];let segment=[];days.forEach((d,i)=>{if(num(d.burned)===null){if(segment.length)segments.push(segment);segment=[];}else segment.push(`${x(i)},${yBurn(d.burned)}`);});if(segment.length)segments.push(segment);
  const bars=days.map((d,i)=>`${num(d.intake)!==null?`<rect class="intake-bar${d.date===currentDate?' today':''}${d.intakeIncomplete?' partial':''}" x="${intakeX(i)}" y="${yKcal(d.intake)}" width="${bw}" height="${Math.max(d.intake===0?2:0,bottom-yKcal(d.intake))}" rx="4"><title>${escape(describe(d))}</title></rect>${glossRect(intakeX(i),yKcal(d.intake),bw,bottom-yKcal(d.intake),4)}`:''}${num(d.protein)!==null?`<rect class="protein-bar${d.proteinIncomplete?' partial':''}" x="${proteinX(i)}" y="${yProtein(d.protein)}" width="${bw}" height="${Math.max(d.protein===0?2:0,bottom-yProtein(d.protein))}" rx="4"><title>${escape(describe(d))}</title></rect>${glossRect(proteinX(i),yProtein(d.protein),bw,bottom-yProtein(d.protein),4)}`:''}`).join('');
  const marks=days.map((d,i)=>{
    const labels=[];
    if(num(d.intake)!==null)labels.push({key:'intake',x:intakeX(i)+bw/2,y:yKcal(d.intake),text:format(d.intake)+(d.intakeIncomplete?'*':'')});
    if(num(d.protein)!==null)labels.push({key:'protein',x:proteinX(i)+bw/2,y:yProtein(d.protein),text:format(d.protein,1)+(d.proteinIncomplete?'*':'')});
    if(num(d.burned)!==null)labels.push({key:'burn',x:x(i),y:yBurn(d.burned),text:format(d.burned)+(d.burnIncomplete?'*':'')});
    // Labels stay within the day's slot, shifting vertically when series meet.
    const placed=[];for(const label of labels){
      const half=Math.max(12,label.text.length*4.4);
      const positions=[-10,-29,17,35,-48].map(offset=>Math.max(20,Math.min(bottom-6,label.y+offset)));
      label.labelY=positions.find(y=>placed.every(p=>Math.abs(y-p.labelY)>=18||Math.abs(label.x-p.x)>=half+p.half+3))??positions[0];label.half=half;placed.push(label);
    }
    return `${num(d.burned)!==null?`<circle class="burn-point${d.burnIncomplete?' partial':''}${d.date===currentDate?' today':''}" cx="${x(i)}" cy="${yBurn(d.burned)}" r="5"><title>${escape(describe(d))}</title></circle>`:''}${placed.map(l=>`<text class="${l.key}-data-label" x="${l.x}" y="${l.labelY}" text-anchor="middle">${l.text}</text>`).join('')}${days.length<=10||i%4===0||i===days.length-1||d.date===currentDate||d.date===selected?`<text class="chart-date${d.date===currentDate?' today':''}" x="${x(i)}" y="286" text-anchor="middle">${dateLabel(d.date)}</text>${d.date===currentDate?`<text class="chart-today-label" x="${x(i)}" y="307" text-anchor="middle">Hôm nay</text>`:''}`:''}`;
  }).join('');
  const svg=`<svg class="energy-chart combined-chart" style="min-width:0;max-width:100%" viewBox="0 0 ${width} ${height}" role="img" aria-label="Biểu đồ kết hợp: kcal ăn vào dùng trục trái; protein và kcal tập luyện có thang đo riêng bên phải.${days.some(d=>d.date===currentDate)?' Ngày hôm nay được tô nền.':''}${selected&&selected!==currentDate?' Đang chọn ngày '+dateLabel(selected)+'.':''}">${GLASS_DEFS}<text x="${left}" y="15" class="chart-axis-unit intake-axis">Ăn vào · kcal</text>${hasProtein?`<text x="${right}" y="15" text-anchor="end" class="chart-axis-unit protein-axis">Protein · g</text>`:''}${hasBurn?`<text x="${hasProtein?(left+right)/2:right}" y="15" text-anchor="${hasProtein?'middle':'end'}" class="chart-axis-unit burn-axis">Tập luyện · kcal</text>`:''}${days.map((d,i)=>d.date===currentDate?`<rect class="today-highlight" data-date="${d.date}" x="${x(i)-step/2+3}" y="${top-12}" width="${step-6}" height="${bottom-top+80}" rx="10"/>`:'').join('')}${selected&&selected!==currentDate?`<rect class="selected-highlight" data-date="${selected}" x="${x(focusIndex)-step/2+3}" y="${top-12}" width="${step-6}" height="${bottom-top+80}" rx="10"/>`:''}${[0,.5,1].map(f=>`<line class="energy-grid" x1="${left}" x2="${right}" y1="${yKcal(f*maxKcal)}" y2="${yKcal(f*maxKcal)}"/><text class="intake-axis" x="${left-12}" y="${yKcal(f*maxKcal)+4}" text-anchor="end">${format(f*maxKcal)}</text>${hasProtein?`<text class="protein-axis" x="${right+12}" y="${yProtein(f*maxProtein)+4}">${format(f*maxProtein)}</text>`:''}${hasBurn?`<text class="burn-axis" x="${right+(hasProtein?76:12)}" y="${yBurn(f*maxBurn)+4}">${format(f*maxBurn)}</text>`:''}`).join('')}${hasBurn?`<line class="burn-axis-line" x1="${right+(hasProtein?64:0)}" x2="${right+(hasProtein?64:0)}" y1="${top}" y2="${bottom}"/>`:''}${bars}${goal?`<line class="energy-target" x1="${left}" x2="${right}" y1="${yKcal(goal)}" y2="${yKcal(goal)}"/>`:''}${proteinGoal?`<line class="protein-target" x1="${left}" x2="${right}" y1="${yProtein(proteinGoal)}" y2="${yProtein(proteinGoal)}"><title>Mục tiêu protein ${format(proteinGoal,1)} g</title></line>`:''}${segments.filter(s=>s.length>1).map(s=>`<polyline class="burn-line" points="${s.join(' ')}"/>`).join('')}${marks}</svg>`;
  return `<div class="energy-chart-scroll" tabindex="0" role="region" aria-label="Biểu đồ kcal và protein, có thể cuộn ngang" data-chart-key="${days[0].date}:${days.at(-1).date}:${currentDate}" data-chart-width="${width}" data-focus-date="${focusDate}" data-focus-x="${x(focusIndex)}">${svg}</div><div class="energy-legend"><span><i class="intake-key"></i>Kcal ăn vào · trái</span>${hasBurn?'<span><i class="burn-key"></i>Kcal tập luyện (ước tính) · thang riêng bên phải</span>':''}${hasProtein?'<span><i class="protein-key"></i>Protein · g · phải</span>':''}${goal?'<span><i class="target-key"></i>Mục tiêu kcal</span>':''}${proteinGoal?'<span><i class="protein-target-key"></i>Mục tiêu protein</span>':''}</div><p class="form-note">Kcal ăn vào dùng trục trái; protein (tím) và kcal tập luyện (vàng) dùng hai thang riêng bên phải, đều bắt đầu từ 0. * là tổng chưa đầy đủ; ngày thiếu dữ liệu để trống.${hasBurn?'':' Chưa có ước tính kcal tập luyện trong khoảng này.'} Kcal tập luyện không phải tổng tiêu hao cả ngày và chưa được trừ khỏi kcal ăn vào.</p>`+energyTable(days);
}

export function energyTable(days){return `<details class="chart-data"><summary>Xem số liệu từng ngày</summary><div class="chart-table-scroll"><table><caption>Kcal và protein từ ${dateLabel(days[0].date)} đến ${dateLabel(days.at(-1).date)}</caption><thead><tr><th scope="col">Ngày</th><th scope="col">Ăn vào (kcal)</th><th scope="col">Tập luyện (kcal)</th><th scope="col">Protein (g)</th></tr></thead><tbody>${days.map(d=>`<tr><th scope="row">${dateLabel(d.date)}</th><td>${format(num(d.intake))}${d.intakeIncomplete?' *':''}</td><td>${format(num(d.burned))}${d.burnIncomplete?' *':''}${d.rest?' · Nghỉ':''}</td><td>${format(num(d.protein),1)}${d.proteinIncomplete?' *':''}</td></tr>`).join('')}</tbody></table></div></details>`;}

// Averages over the days that have a value; burn is averaged over days that logged a session.
export function energyStats(days){
  const mean=list=>list.length?list.reduce((a,b)=>a+b,0)/list.length:null;
  const values=key=>days.map(d=>num(d[key])).filter(v=>v!==null);
  const intake=values('intake'),protein=values('protein'),burned=values('burned').filter(v=>v>0);
  return {intake:{avg:mean(intake),count:intake.length},protein:{avg:mean(protein),count:protein.length},burned:{avg:mean(burned),count:burned.length},
    incomplete:days.some(d=>d.intakeIncomplete||d.proteinIncomplete||d.burnIncomplete)};
}
const shortKcal=v=>v>=1000?format(v/1000,2)+'k':format(v);
const percentOf=(v,goal)=>v!==null&&goal?Math.round(v/goal*100)+'% mục tiêu':'';
function compactChartParts(days,{currentDate=today(),target=null,proteinTarget=null,selectedDate=null}={}){
  const hasProtein=days.some(d=>num(d.protein)!==null)||num(proteinTarget)>0,hasBurn=days.some(d=>num(d.burned)!==null);
  const goal=num(target)>0?num(target):null,proteinGoal=num(proteinTarget)>0?num(proteinTarget):null,n=days.length;
  const width=340,height=192,left=34,right=width-4,top=10,bottom=160,step=(right-left)/n,bw=Math.max(2,Math.min(12,step*(hasProtein?.36:.5)));
  const maxKcal=Math.max(500,Math.ceil(Math.max(goal?goal*1.1:0,...days.map(d=>num(d.intake)??0))/500)*500);
  const maxProtein=Math.max(50,Math.ceil(Math.max(proteinGoal?proteinGoal*1.1:0,...days.map(d=>num(d.protein)??0))/50)*50);
  const maxBurn=energyScales(days).burnMax;
  const x=i=>left+(i+.5)*step,yKcal=v=>bottom-v/maxKcal*(bottom-top),yProtein=v=>bottom-v/maxProtein*(bottom-top),yBurn=v=>bottom-v/maxBurn*(bottom-top);
  const intakeX=i=>x(i)-(hasProtein?bw+1:bw/2),proteinX=i=>x(i)+1;
  const selected=days.some(d=>d.date===selectedDate)?selectedDate:energyFocusDate(days,currentDate),sel=days.find(d=>d.date===selected);
  const every=n<=7?1:n<=14?2:7,showDate=i=>(n-1-i)%every===0;
  // Columns end 3 units above the viewBox bottom so the rounded corners and rim are never clipped.
  const colY=top-6,colH=height-colY-3,colR=Math.min(10,step/2.4);
  const slot=(i,cls,pad=1)=>`<rect class="${cls}" x="${x(i)-step/2+pad}" y="${colY}" width="${Math.max(1,step-pad*2)}" height="${colH}" rx="${colR}"/>`;
  // Liquid Glass: the selected day is a glass capsule (tinted body, diagonal sheen, bright top rim).
  const glass=i=>{const gx=x(i)-step/2+1.5,gw=Math.max(1,step-3),r=`x="${gx}" y="${colY+.5}" width="${gw}" height="${colH-1}" rx="${colR}"`;return `<g class="glass-col"><rect class="glass-body" ${r}/><rect class="glass-sheen" ${r}/><rect class="glass-rim" ${r}/></g>`;};
  const defs=GLASS_DEFS;
  const gloss=(gx,gy,gw,gh)=>glossRect(gx,gy,gw,gh,Math.min(3,gw/3));
  const segments=[];let seg=[];days.forEach((d,i)=>{if(num(d.burned)===null){if(seg.length)segments.push(seg);seg=[];}else seg.push(`${x(i)},${yBurn(d.burned)}`);});if(seg.length)segments.push(seg);
  const describe=d=>`${dateLabel(d.date)} · Ăn vào: ${format(num(d.intake))} kcal · Protein: ${format(num(d.protein),1)} g · Tập luyện: ${format(num(d.burned))} kcal`;
  const svg=`<svg class="energy-chart compact-chart" viewBox="0 0 ${width} ${height}" role="group" aria-label="Biểu đồ ${n} ngày: kcal ăn vào theo trục trái; protein và kcal tập luyện dùng thang riêng. Chạm vào một ngày để xem số liệu.">`
    +defs
    +days.map((d,i)=>d.date===currentDate&&d.date!==selected?slot(i,'today-highlight'):'').join('')
    +days.map((d,i)=>d.date===selected?glass(i):'').join('')
    +[0,.5,1].map(f=>`<line class="energy-grid" x1="${left}" x2="${right}" y1="${yKcal(f*maxKcal)}" y2="${yKcal(f*maxKcal)}"/><text class="intake-axis" x="${left-5}" y="${yKcal(f*maxKcal)+4}" text-anchor="end">${shortKcal(f*maxKcal)}</text>`).join('')
    +days.map((d,i)=>`${num(d.intake)!==null?`<rect class="intake-bar${d.date===selected?' today':''}${d.intakeIncomplete?' partial':''}" x="${intakeX(i)}" y="${yKcal(d.intake)}" width="${bw}" height="${Math.max(d.intake===0?1.5:0,bottom-yKcal(d.intake))}" rx="${Math.min(3,bw/3)}"/>${gloss(intakeX(i),yKcal(d.intake),bw,bottom-yKcal(d.intake))}`:''}${num(d.protein)!==null?`<rect class="protein-bar${d.proteinIncomplete?' partial':''}" x="${proteinX(i)}" y="${yProtein(d.protein)}" width="${bw}" height="${Math.max(d.protein===0?1.5:0,bottom-yProtein(d.protein))}" rx="${Math.min(3,bw/3)}"/>${gloss(proteinX(i),yProtein(d.protein),bw,bottom-yProtein(d.protein))}`:''}`).join('')
    +(goal?`<line class="energy-target" x1="${left}" x2="${right}" y1="${yKcal(goal)}" y2="${yKcal(goal)}"/>`:'')
    +(proteinGoal?`<line class="protein-target" x1="${left}" x2="${right}" y1="${yProtein(proteinGoal)}" y2="${yProtein(proteinGoal)}"/>`:'')
    // Same as the desktop chart: the line joins every known value (0 on rest days) and breaks on missing days.
    +segments.filter(s=>s.length>1).map(s=>`<polyline class="burn-line" points="${s.join(' ')}"/>`).join('')
    +days.map((d,i)=>num(d.burned)!==null?`<circle class="burn-point${d.burnIncomplete?' partial':''}${d.date===selected?' today':''}" cx="${x(i)}" cy="${yBurn(d.burned)}" r="${n>14?3:4}"/>`:'').join('')
    +days.map((d,i)=>showDate(i)?`<text class="chart-date${d.date===currentDate?' today':''}" x="${x(i)+16>width?width-1:x(i)}" y="${bottom+20}" text-anchor="${x(i)+16>width?'end':'middle'}">${dateLabel(d.date)}</text>`:'').join('')
    +days.map((d,i)=>`<rect class="chart-hit" data-action="chart-day" data-date="${d.date}" x="${x(i)-step/2}" y="0" width="${step}" height="${height}"><title>${escape(describe(d))}</title></rect>`).join('')
    +`</svg>`;
  const star=flag=>flag?'*':'';
  const readoutInner=`<strong>${dateLabel(selected)}${selected===currentDate?' · Hôm nay':''}</strong><span class="intake">Ăn ${format(num(sel.intake))}${star(sel.intakeIncomplete)}${goal?' / '+format(goal):''} kcal</span>${hasProtein?`<span class="protein">Protein ${format(num(sel.protein),1)}${star(sel.proteinIncomplete)}${proteinGoal?' / '+format(proteinGoal):''} g</span>`:''}<span class="burn">Tập ${sel.rest&&!num(sel.burned)?'nghỉ':format(num(sel.burned))+star(sel.burnIncomplete)+' kcal'}</span>`;
  return {hasProtein,hasBurn,goal,proteinGoal,n,svg,readoutInner};
}
// Phone layout: fits the card width for every range, one left axis, no per-bar numbers.
// Protein and workout kcal keep their own zero-based scales; tapping a day shows its values.
export function renderEnergyChartCompact(days,opts={}){
  if(!days.some(d=>num(d.intake)!==null||num(d.burned)!==null||num(d.protein)!==null))return `<div class="chart-empty">Chưa có số liệu dinh dưỡng hoặc tập luyện trong ${days.length} ngày đã chọn.</div>`;
  const {hasProtein,hasBurn,goal,proteinGoal,n,svg,readoutInner}=compactChartParts(days,opts);
  const stats=energyStats(days),tile=(cls,label,value,unit,note)=>`<div class="chart-stat ${cls}"><small>${label}</small><strong>${value}<em>${unit}</em></strong>${note?`<span>${note}</span>`:''}</div>`;
  const statRow=`<div class="chart-stats">${tile('intake','Ăn vào TB',format(stats.intake.avg),'kcal',percentOf(stats.intake.avg,goal))}${hasProtein?tile('protein','Protein TB',format(stats.protein.avg),'g',percentOf(stats.protein.avg,proteinGoal)):''}${tile('burn','Tập luyện TB',format(stats.burned.avg),'kcal',stats.burned.count+' buổi tập')}</div><p class="chart-stats-note">Trung bình trên ${stats.intake.count}/${n} ngày có ghi ăn uống${stats.incomplete?', gồm cả ngày chưa đầy đủ (*)':''}.</p>`;
  const readout=`<div class="chart-readout" aria-live="polite">${readoutInner}</div>`;
  const legend=`<div class="energy-legend compact-legend"><span><i class="intake-key"></i>Ăn vào</span>${hasProtein?'<span><i class="protein-key"></i>Protein</span>':''}${hasBurn?'<span><i class="burn-key"></i>Tập luyện (kcal)</span>':''}${goal?'<span><i class="target-key"></i>Mục tiêu kcal</span>':''}${proteinGoal?'<span><i class="protein-target-key"></i>Mục tiêu protein</span>':''}</div>`;
  return statRow+readout+`<div class="compact-chart-wrap">${svg}</div>`+legend+`<p class="form-note">Chạm vào một ngày để xem số. Trục trái là kcal ăn vào; protein và kcal tập luyện dùng thang riêng, đều từ 0. Kcal tập luyện là ước tính, chưa trừ vào kcal ăn vào.</p>`+energyTable(days);
}
// Partial DOM update when tapping a day in the phone chart: keeps the aria-live readout node and avoids rebuilding the page.
export function updateCompactChartSelection(root,days,opts={}){
  if(!root||!days?.length||!days.some(d=>num(d.intake)!==null||num(d.burned)!==null||num(d.protein)!==null))return false;
  const readout=root.querySelector('.chart-readout'),wrap=root.querySelector('.compact-chart-wrap');
  if(!readout||!wrap)return false;
  const {readoutInner,svg}=compactChartParts(days,opts);
  readout.innerHTML=readoutInner;
  wrap.innerHTML=svg;
  return true;
}

// Name-based hints only; unknown exercises remain explicit and do not imply a body split.
export function classifyExercise(row){
 const t=norm(row.exercise);
 if(row.kind==='rest')return {area:'rest',muscles:[]};
 if(row.kind==='cardio')return {area:'cardio',muscles:['Tim mạch']};
 const rules=[
  [/roman chair|back extension|hyper ?extension|lung duoi/,'support',['Lưng dưới','Mông']],
  [/face pull|reverse fly|reverse pec deck|rear delt|vai sau/,'support',['Vai sau','Lưng trên']],
  [/crunch|cable rotation|wood ?chop|russian twist|pallof|plank|sit up|leg raise|knee raise|knee tuck|toes? to bar|side bends?|oblique|ab wheel|roll ?out|hollow|dead ?bug|mountain climber|gap bung|xoay bung/,'support',['Core']],
  [/front raise|plate raise|overhead raise|nang vai truoc/,'support',['Vai trước']],
  [/lateral raise|side raise|shoulder fl(?:y|ye|ys|yes|ies)\b|upright row|nang vai ngang/,'support',['Vai giữa']],
  [/shrug|cau vai/,'support',['Lưng trên']],
  [/bicep|hammer curl|cuon tay/,'support',['Tay trước']],
  [/tricep|pushdown|skull crusher|duoi tay/,'support',['Tay sau']],
  [/chin up|chinup|pull up|pullup|pulldown|pull down|pull ?over|high pull|\brows?\b|keo xa|keo lung/,'upper',['Lưng','Tay trước']],
  [/^(?:machine chest fly|standing high to low chest fly|pec deck(?: fly)?|(?:high to low )?cable fly)$/,'upper',['Ngực']],
  [/bench press|chest|push up|pushup|pec fly|cable fly|dips|dip|hit dat|nguc|\b(?:hex|squeeze) press\b/,'upper',['Ngực','Tay sau']],
  [/shoulder press|overhead press|military press|arnold|day vai/,'upper',['Vai','Tay sau']],
  [/abduct|dang dui|dang hong/,'lower',['Mông']],
  [/adduct|khep dui|khep hong/,'lower',['Đùi trong']],
  [/squat|leg press|lunge|split squat|bulgarian|wall sit|step up|leg extension|dui truoc/,'lower',['Đùi trước','Mông']],
  [/(?:kettlebell|kb|dumbbell) swing|hip raise|hip extension|donkey kick|glute/,'lower',['Mông','Đùi sau']],
  [/deadlift|leg curl|nordic|good morning|hamstring|hip thrust|dui sau/,'lower',['Đùi sau','Mông']],
  [/calf|bap chan/,'lower',['Bắp chân']],
  // Generic words last: every specific curl or fly above wins first.
  [/\bcurls?\b/,'support',['Tay trước']],
  [/\bfl(?:y|ye|ys|yes|ies)\b/,'upper',['Ngực']]
 ];
 for(const [pattern,area,muscles] of rules)if(pattern.test(t))return {area,muscles};
 return {area:'unknown',muscles:[]};
}
export function workoutInsight(rows){
 const all=active(rows),entries=all.filter(r=>r.kind!=='rest').map(row=>({row,...classifyExercise(row)}));
 const areas=new Set(entries.map(e=>e.area)),upper=areas.has('upper'),lower=areas.has('lower');
 const label=upper&&lower?'Full body':upper?'Upper body':lower?'Lower body':areas.has('support')?'Bổ trợ · Accessory':areas.has('cardio')?'Cardio':entries.length?'Chưa xác định nhóm cơ':all.length?'Ngày nghỉ':'Chưa có buổi tập';
 const extras=[];if((upper||lower)&&areas.has('support'))extras.push('Bổ trợ');if((upper||lower||areas.has('support'))&&areas.has('cardio'))extras.push('Cardio');
 return {label,extras,entries,muscles:[...new Set(entries.flatMap(e=>e.muscles))],unknown:entries.filter(e=>e.area==='unknown').length};
}
export function compactExercise(row){
 if(row.kind==='cardio')return `${format(num(row.duration_min),1)} phút`;
 const sets=setsOf(row);if(!sets.length)return 'Chưa ghi sets/reps';
 const groups=[];for(const s of sets){const load=row.kind==='bodyweight'?'Bodyweight'+(num(s.weight_kg)>0?` + ${format(num(s.weight_kg),1)} kg`:''):num(s.weight_kg)===null?'? kg':`${format(num(s.weight_kg),1)} kg${row.kind==='assisted'?' trợ lực':''}`,key=load+' × '+format(num(s.reps));const last=groups.at(-1);if(last?.key===key)last.count++;else groups.push({key,count:1});}
 return groups.map(g=>`${g.count} set · ${g.key} reps`).join(' / ');
}
export function renderWorkoutInsight(rows){
 const insight=workoutInsight(rows),summary=workoutSummary(rows);
 const exerciseCount=new Set(insight.entries.map(e=>exerciseKey(e.row.exercise))).size;
 return `<div class="workout-session-title">${escape(insight.label)}</div>${insight.extras.length?`<p class="card-sub">+ ${escape(insight.extras.join(' · '))}</p>`:''}${insight.muscles.length?`<p class="workout-muscles">${escape(insight.muscles.join(' · '))}</p>`:''}${exerciseCount?`<p class="workout-day-totals">${exerciseCount} bài · ${summary.sets} set${summary.minutes>0?' · '+format(summary.minutes,1)+' phút đã ghi':''}</p>`:''}${insight.unknown?'<p class="form-note">Có bài chưa nhận diện nhóm cơ.</p>':''}`;
}

export function previousSessionIndex(workouts,beforeDate){
 const best=new Map();
 for(const row of active(workouts)){
  if(row.kind==='rest'||row.kind==='cardio'||!(row.date<beforeDate))continue;
  const key=row.kind+'|'+exerciseKey(row.exercise),current=best.get(key);
  if(!current||row.date>current.date||(row.date===current.date&&String(row.created_at||'')>String(current.created_at||'')))best.set(key,row);
 }
 return best;
}
