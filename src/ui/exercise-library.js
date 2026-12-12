import {active,EXERCISES,EXERCISE_KINDS,KINDS,exerciseKey} from '../core/core.js';

const choicesCache=new WeakMap();
const noExercises=[];
const builtIns=new Map(EXERCISES.map(name=>{
  const key=exerciseKey(name);
  const kind=name==='Kneeling easy chin-up'?'assisted':/^Roman chair/.test(name)?'bodyweight':['Đi bộ','Đạp xe','Bắn cung'].includes(name)?'cardio':'strength';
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

export function exerciseForm(choice){
  // A previous exercise's load/minutes must never carry over to another movement.
  return {exercise:choice.name,kind:choice.kind,kg:'',duration:'',count:3,reps:12};
}
