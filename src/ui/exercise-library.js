import {active,EXERCISES,KINDS,exerciseKey} from '../core/core.js';

const choicesCache=new WeakMap();
const builtIns=new Map(EXERCISES.map(name=>{
  const key=exerciseKey(name);
  const kind=name==='Kneeling easy chin-up'?'assisted':/^Roman chair/.test(name)?'bodyweight':['Steep walking','Đi bộ','Đạp xe','Bắn cung'].includes(name)?'cardio':'strength';
  return [key,{key,name,kind,recent:false}];
}));

// Reuse the loaded diary: opening the picker never needs another database read.
// Memoized per WebWorkouts array reference + date so typing suggestions stays O(1).
export function exerciseChoices(rows=[],date='9999-12-31'){
  const cacheable=Array.isArray(rows);
  if(cacheable){
    const byDate=choicesCache.get(rows),cached=byDate?.get(date);
    if(cached&&cached.len===rows.length&&cached.last===rows[rows.length-1])return cached.result;
  }
  const choices=new Map();
  const history=active(rows).filter(r=>r.date<=date&&r.kind!=='rest'&&Object.hasOwn(KINDS,r.kind))
    .sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.updated_at||b.created_at||'').localeCompare(String(a.updated_at||a.created_at||'')));
  for(const row of history){
    const key=exerciseKey(row.exercise);
    if(key&&!choices.has(key))choices.set(key,{key,name:builtIns.get(key)?.name??String(row.exercise).trim(),kind:row.kind,recent:true});
  }
  for(const [key,choice] of builtIns){
    if(!choices.has(key))choices.set(key,{...choice});
  }
  const result=[...choices.values()];
  if(cacheable){
    let byDate=choicesCache.get(rows);
    if(!byDate){byDate=new Map();choicesCache.set(rows,byDate);}
    if(byDate.size>8)byDate.clear();
    byDate.set(date,{len:rows.length,last:rows[rows.length-1],result});
  }
  return result;
}

export function exerciseForm(choice){
  // A previous exercise's load/minutes must never carry over to another movement.
  return {exercise:choice.name,kind:choice.kind,kg:'',duration:'',count:3,reps:12};
}
