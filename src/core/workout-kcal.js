import {walkingSettings} from './walking.js';
import {active,num,norm,setsOf,latestProfile,EXERCISES,exerciseKey,validExerciseGroup} from './core.js';
const round=n=>Math.round((n+1e-9)*10)/10,clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const workoutWeight=(profiles,date,fallbackDate)=>num(latestProfile(profiles||[],date).weight_kg)??num(latestProfile(profiles||[],fallbackDate).weight_kg);
const builtInNames=new Map(EXERCISES.map(name=>[exerciseKey(name),name]));
const walking=/walk|di bo|treadmill/,cycling=/bike|cycling|bicycle|dap xe/,archery=/archery|ban cung/,running=/run|jog|chay/,elliptical=/elliptical/;
const insufficientDetails='Chưa đủ sets/reps hoặc phút cardio để ước tính.';

function libraryExercise(key,exercises){
 return exercises.find(entry=>exerciseKey(entry.name)===key)||
  exercises.find(entry=>entry.aliases?.some(alias=>exerciseKey(alias)===key));
}

export function isUnknownExercise(row,exercises=[]){
 const key=exerciseKey(row.exercise);
 if(!key||row.kind==='rest'||builtInNames.has(key)||libraryExercise(key,exercises))return false;
 if(strengthPreset(row).group!=='strength_general')return false;
 return row.kind!=='cardio'||![walking,cycling,archery,running,elliptical].some(pattern=>pattern.test(norm(row.exercise)));
}

export function parseExerciseEstimate(text){
 try{return cleanExerciseEstimate(JSON.parse(text));}catch{return null;}
}

export function cleanExerciseEstimate(result){
 if(!result||!validExerciseGroup(result.kind,result.group)||!Number.isFinite(result.met)||typeof result.note!=='string')return null;
 const {kind,group,met,minutes_per_set,note}=result;
 if(kind!=='cardio'&&!Number.isFinite(minutes_per_set))return null;
 return {kind,group,met:clamp(met,1,20),minutes_per_set:kind==='cardio'?'':clamp(minutes_per_set,0.5,6),note:note.trim().slice(0,500)};
}

function isUsableEstimate(entry,cardio){
 return entry&&(entry.kind==='cardio')===cardio&&validExerciseGroup(entry.kind,entry.group)
  &&Number.isFinite(entry.met)&&entry.met>=1&&entry.met<=20
  &&(cardio||Number.isFinite(entry.minutes_per_set)&&entry.minutes_per_set>=0.5&&entry.minutes_per_set<=6);
}
// Preset MET and minutes (including typical rest) are app heuristics per movement group.
export function strengthPreset(row){
 const t=norm(builtInNames.get(exerciseKey(row.exercise))??row.exercise);
 for(const [pattern,group,met,minutes] of [
  [/deadlift/,'lower_compound_heavy',5.5,3.4],[/squat|leg press|lunge/,'lower_compound',5.2,3.2],
  // Hex/squeeze presses use the bench-press heuristic and take precedence over squeeze isolation.
  [/bench|chest press|\b(?:hex|squeeze) press\b/,'upper_compound',4.8,2.7],[/shoulder press|overhead press|military press/,'upper_press',4.4,2.5], // dumbbell, machine or cable alike
  [/row|pull down|pulldown|pull up|pullup|chin up|chinup/,'upper_pull',4.6,2.6],
  [/leg curl/,'lower_isolation',4.2,2.3],[/leg extension/,'lower_isolation',4.8,2.5],
  // Back extensions are bodyweight work, checked before the generic 'extension' isolation rule.
  [/roman chair|back extension|hyper ?extension|lung duoi/,'calisthenics',3.8,1.6],
  [/\bface ?pulls?\b/,'upper_isolation',3.5,2.4],
  [/curl|extension|pushdown|lateral raise|\b(?:flye?s?|pec deck|squeeze)\b/,'upper_isolation',3.5,2],
  [/sit up|push up|pushup|plank|crunch|leg raise|rotation/,'calisthenics',3.8,1.6],
  [/machine/,'machine_general',3.8,2.1]
 ])if(pattern.test(t))return {group,met,minutes};
 return {group:'strength_general',met:4.2,minutes:2.3};
}
// Load/body-weight ratios at each group's baseline MET. The ratios are rough proxies:
// a cable stack, a machine and free weights can deliver different resistance at the same kg.
const referenceLoad={
 lower_compound_heavy:.9,lower_compound:.8,lower_isolation:.35,
 upper_compound:.55,upper_pull:.5,upper_press:.4,upper_isolation:.22
};
function strengthMet(set,p,weight){
 const kg=Math.max(0,num(set.weight_kg)??0);
 const relative=kg/weight/(referenceLoad[p.group]??.5);
 const factor=1+clamp((relative-1)*.35,-.25,.55);
 // Compendium 02054 (3.5 MET) and 02050 (6 MET) are session-level reference points.
 return Math.min(6,p.met*factor);
}
function cardioMet(row){
 const raw=String(row.exercise||'')+' '+String(row.notes||''),t=norm(raw),settings=walkingSettings(row),speed=Number(settings.speed)||0,grade=Number(settings.incline)||0;
 if(walking.test(t))return speed>0&&settings.incline!==''?(0.1*speed*1000/60+1.8*speed*1000/60*grade/100+3.5)/3.5:speed>=6.4?5.5:speed>=5.6?4.8:speed>=4.5?3.8:speed>0?3:grade>0?4.5:3.8;
 if(cycling.test(t)){
  const watts=Number(raw.match(/(\d+(?:[.,]\d+)?)\s*(?:watts?|w)\b/i)?.[1]?.replace(',','.'))||0;
  if(watts>0)return [[30,3.5],[50,4],[60,5],[80,5.8],[100,6],[125,6.8],[150,8],[199,10.3],[229,10.8],[250,12.5],[305,13.8],[Infinity,16.3]].find(([max])=>watts<=max)[1];
  return /very light|rat nhe/.test(t)?3.5:/light|nhe/.test(t)?4:/vigorous|hard|nang/.test(t)?8:5.8;
 }
 // Archery (non-hunting), recreational: 3.5 MET (earlier Compendium value for code 15010; the 2024
 // edition lists 4.3). Chosen to match the user's existing log of leisurely sessions.
 if(archery.test(t))return 3.5;
 return running.test(t)?7:elliptical.test(t)?5:3.5;
}
export function estimateWorkoutBatch(rows,{weight,sessionMinutes=null,overwrite=false,exercises=[],overrides}={}){
 const w=num(weight);if(w===null||w<=0||w>500)throw Error('Cần cân nặng trong hồ sơ để tính kcal.');
 const session=num(sessionMinutes);if(session!==null&&(session<=0||session>1440))throw Error('Tổng thời lượng phải từ trên 0 đến 1440 phút.');
 const entries=rows.map(row=>{
  if(row.kind==='rest')return {row,minutes:0,met:0,assumed:false};
  const key=exerciseKey(row.exercise),override=overrides?.get(row.id),cardio=row.kind==='cardio';
  const entry=key&&libraryExercise(key,exercises);
  const custom=isUsableEstimate(override,cardio)?override:isUsableEstimate(entry,cardio)?entry:null;
  const source=custom&&(custom===override
   ?`MET theo ước tính riêng (${custom.source==='manual'?'thủ công':'Groq'}).`
   :`MET theo thư viện bài tập (${custom.source==='groq'?'Groq':'thủ công'}).`);
  if(cardio)return {row,minutes:num(row.duration_min),met:custom?.met??cardioMet(row),assumed:false,source};
  const p=custom?{group:custom.group,met:custom.met,minutes:custom.minutes_per_set}:strengthPreset(row);
  const sets=setsOf(row);if(!sets.length||sets.some(s=>num(s.reps)===null||num(s.reps)<=0))return {row,minutes:null,met:p.met,assumed:true};
  // Reps affect the time estimate once. Only external strength loads adjust preset MET.
  // Preserve the body + added plate heuristic for weighted bodyweight sets.
  let minutes=0,metMinutes=0,extraMinutes=0;
  for(const set of sets){
   const time=p.minutes*clamp(1+(num(set.reps)-12)*.025,.7,1.35);
   const met=row.kind==='strength'&&!custom?strengthMet(set,p,w):p.met;
   minutes+=time;
   metMinutes+=met*time;
   if(row.kind==='bodyweight')extraMinutes+=Math.max(0,num(set.weight_kg)??0)*time;
  }
  const extra=extraMinutes/minutes,recorded=num(row.duration_min);
  return {row,minutes:recorded>0?recorded:minutes,met:metMinutes/minutes,mass:w+extra,extra,assumed:!(recorded>0),source};
 });
 const fixed=entries.filter(e=>!e.assumed).reduce((n,e)=>n+(e.minutes||0),0),inferred=entries.filter(e=>e.assumed&&e.minutes>0),sum=inferred.reduce((n,e)=>n+e.minutes,0);
 if(session!==null&&fixed>session+1e-8)throw Error('Tổng phút buổi tập nhỏ hơn thời lượng đã ghi của các bài. Kiểm tra lại.');
 const remaining=session===null?null:session-fixed;
 return entries.map(e=>{
  const r=e.row;if(!overwrite&&num(r.kcal_burned_est)!==null)return {...r};
  if(e.minutes===null||e.minutes<=0&&r.kind!=='rest')return {...r,kcal_burned_est:'',kcal_estimation_notes:insufficientDetails};
  const minutes=e.assumed&&remaining!==null&&sum>0?remaining*e.minutes/sum:e.minutes;
  const mass=e.mass??w,kcal=round(e.met*3.5*mass/200*minutes),basis=e.assumed?(session===null?`giả định ${round(minutes)} phút tập + nghỉ theo số set và reps`:`phân bổ ${round(minutes)} phút từ tổng buổi ${session} phút, theo thời lượng ước tính của các set`):`${round(minutes)} phút đã ghi`;
  const source=e.source||(r.kind==='cardio'?'MET theo tốc độ/độ dốc/watts nếu có, còn lại giả định mức vừa.':r.kind==='strength'?'MET ước tính theo nhóm bài và tỷ lệ tạ/cân nặng.':'MET ước tính theo nhóm bài.');
  return {...r,kcal_burned_est:kcal,kcal_estimation_notes:r.kind==='rest'?'GymBro · ngày nghỉ · 0 kcal':`GymBro · gross kcal ≈ ${round(e.met)} MET × 3,5 × ${e.extra>0?`(${w} kg cơ thể + ${round(e.extra)} kg tạ)`:w+' kg'} / 200 × ${round(minutes)} phút; ${basis}. ${source} Độ tin cậy thấp khi dùng giả định; không gồm EPOC.${r.kind==='assisted'?' Kg máy là trợ lực, không tính như tạ nâng.':''}`};
 });
}

export function recalculateLegacyWorkouts(workouts,{profiles=[],exercises=[]}={}){
 const days=new Map();
 for(const row of active(workouts)){
  if(row.kind==='rest')continue;
  const notes=String(row.kcal_estimation_notes??'').trim(),source=norm(notes);
  if(/\b(?:groq|ai|chatgpt|manual|thu cong|nhap tay)\b/.test(source))continue;
  const legacy=notes.startsWith('GymBro ·')&&/\bgas legacy\b/.test(source);
  const missing=String(row.kcal_burned_est??'').trim()===''&&(!notes||notes===insufficientDetails);
  if(!legacy&&!missing)continue;
  if(!days.has(row.date))days.set(row.date,[]);
  days.get(row.date).push(row);
 }
 const changed=[];
 const latestDate=profiles.reduce((latest,row)=>row.date>latest?row.date:latest,'');
 for(const [date,dayRows] of days){
  const weight=workoutWeight(profiles,date,latestDate);
  if(weight===null||weight<=0||weight>500)continue;
  const estimates=estimateWorkoutBatch(dayRows,{weight,overwrite:true,exercises});
  estimates.forEach((row,i)=>{
   const old=dayRows[i];
   if(Number.isFinite(row.kcal_burned_est)&&(row.kcal_burned_est!==old.kcal_burned_est||row.kcal_estimation_notes!==old.kcal_estimation_notes))changed.push(row);
  });
 }
 return changed;
}
