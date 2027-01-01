import {active,dateLabel,EXERCISES,EXERCISE_KINDS,KINDS,exerciseKey,num,setsOf} from '../core/core.js';
import {muscleGroupOf} from './coach-days.js';

const choicesCache=new WeakMap();
const noExercises=[];
const builtIns=new Map(EXERCISES.map(name=>{
  const key=exerciseKey(name);
  const kind=name==='Kneeling easy chin-up'?'assisted':/^Roman chair|^Leg raise$/.test(name)?'bodyweight':['Đi bộ','Đạp xe','Bắn cung'].includes(name)?'cardio':'strength';
  return [key,{key,name,kind,recent:false}];
}));

// Reuse the loaded diary: opening the picker never needs another database read.
// Reuse suggestions for the same diary, library and date while typing.
export function exerciseChoices(rows=[],date='9999-12-31',exercises=noExercises){
  const cacheable=Array.isArray(rows);
  if(cacheable){
    const byDate=choicesCache.get(rows),cached=byDate?.get(date);
    if(cached&&cached.len===rows.length&&cached.last===rows.at(-1)&&cached.exercises===exercises
      &&cached.exerciseCount===exercises.length&&cached.lastExercise===exercises.at(-1))return cached.result;
  }
  const choices=new Map();
  const custom=new Map(),aliases=new Map();
  for(const entry of exercises){
    const key=exerciseKey(entry.name);
    if(!key||!EXERCISE_KINDS.includes(entry.kind)||custom.has(key))continue;
    custom.set(key,{key,name:entry.name,kind:entry.kind,aliases:entry.aliases??[],recent:false});
    for(const alias of entry.aliases??[]){
      const aliasKey=exerciseKey(alias);
      if(aliasKey&&!aliases.has(aliasKey))aliases.set(aliasKey,key);
    }
  }
  const history=active(rows).filter(r=>r.date<=date&&r.kind!=='rest'&&Object.hasOwn(KINDS,r.kind))
    .sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.updated_at||b.created_at||'').localeCompare(String(a.updated_at||a.created_at||'')));
  for(const row of history){
    const rowKey=exerciseKey(row.exercise);
    const key=custom.has(rowKey)?rowKey:aliases.get(rowKey)??rowKey;
    if(key&&!choices.has(key)){
      const choice=custom.get(key)??{key,name:builtIns.get(key)?.name??String(row.exercise).trim(),kind:row.kind};
      choices.set(key,{...choice,recent:true});
    }
  }
  for(const [key,choice] of custom){
    if(!choices.has(key))choices.set(key,choice);
  }
  for(const [key,choice] of builtIns){
    if(!choices.has(key)&&!aliases.has(key))choices.set(key,{...choice});
  }
  const result=[...choices.values()];
  if(cacheable){
    let byDate=choicesCache.get(rows);
    if(!byDate){byDate=new Map();choicesCache.set(rows,byDate);}
    if(byDate.size>8)byDate.clear();
    byDate.set(date,{len:rows.length,last:rows.at(-1),exercises,exerciseCount:exercises.length,lastExercise:exercises.at(-1),result});
  }
  return result;
}

export const RECENT_GROUP='Gần đây';
const OTHER_GROUP='Khác';
const GROUP_ORDER=['Ngực','Lưng','Vai','Tay','Chân','Bụng','Cardio',OTHER_GROUP];
export const choiceGroup=choice=>muscleGroupOf({exercise:choice.name,kind:choice.kind})||OTHER_GROUP;

// Same muscle groups as Giáo Án HLV. Empty groups are left out; recent exercises come first.
export function exerciseGroups(choices){
  const groups=new Map(GROUP_ORDER.map(name=>[name,[]]));
  for(const choice of choices)groups.get(choiceGroup(choice)).push(choice);
  return [{name:RECENT_GROUP,choices:choices.filter(x=>x.recent).slice(0,6)},...[...groups].map(([name,list])=>({name,choices:list}))].filter(g=>g.choices.length);
}

const range=(values,fmt)=>{const min=Math.min(...values),max=Math.max(...values);return min===max?fmt(min):fmt(min)+'–'+fmt(max);};
// Reference text only, e.g. "24/12 · 4 × 8 · 50 kg". Returns key → text for the latest logged day.
export function lastLogs(rows=[],date='9999-12-31',fmt=String){
  const latest=new Map();
  for(const row of active(rows)){
    if(row.kind==='rest'||!row.date||row.date>date)continue;
    const key=exerciseKey(row.exercise),found=latest.get(key);
    if(!found||row.date>found[0].date)latest.set(key,[row]);
    else if(row.date===found[0].date)found.push(row);
  }
  return new Map([...latest].map(([key,day])=>{
    const parts=[dateLabel(day[0].date).replace('-','/')],kind=day[0].kind;
    if(kind==='cardio'){
      const minutes=day.reduce((sum,r)=>sum+(num(r.duration_min)||0),0);
      if(minutes)parts.push(fmt(minutes)+' phút');
    }else{
      const sets=day.flatMap(setsOf),reps=sets.map(s=>num(s.reps)).filter(v=>v>0),kg=sets.map(s=>num(s.weight_kg)).filter(v=>v>0);
      if(reps.length)parts.push(new Set(reps).size===1?`${sets.length} × ${fmt(reps[0])}`:`${sets.length} set · ${range(reps,fmt)} reps`);
      if(kg.length)parts.push((kind==='bodyweight'?'+':'')+range(kg,fmt)+' kg'+(kind==='assisted'?' trợ lực':''));
    }
    return [key,{date:day[0].date,text:parts.join(' · ')}];
  }));
}

export function exerciseForm(choice){
  // A previous exercise's load/minutes must never carry over to another movement.
  return {exercise:choice.name,kind:choice.kind,kg:'',duration:'',count:3,reps:12};
}
