// Pure helpers for Giáo Án HLV: session numbering, day labels, per-exercise history. No DOM.
import {active,exerciseKey,isValidLogDate,setsOf} from '../core/core.js';
import {classifyExercise} from './dashboard.js';

const GROUP_OF_MUSCLE={
  'Ngực':'Ngực','Lưng':'Lưng','Lưng dưới':'Lưng','Lưng trên':'Lưng',
  'Vai':'Vai','Vai trước':'Vai','Vai giữa':'Vai','Vai sau':'Vai','Tay trước':'Tay','Tay sau':'Tay',
  'Đùi trước':'Chân','Đùi sau':'Chân','Đùi trong':'Chân','Mông':'Chân','Bắp chân':'Chân',
  'Core':'Bụng','Tim mạch':'Cardio'
};

const trainingRows=rows=>active(Array.isArray(rows)?rows:[]).filter(r=>r&&r.kind!=='rest');
const typeKey=type=>String(type||'').normalize('NFC').toLocaleLowerCase('vi');
const byDate=(a,b)=>a.date<b.date?-1:a.date>b.date?1:0;

export function muscleGroupOf(row){
  return GROUP_OF_MUSCLE[classifyExercise(row||{}).muscles[0]]||'';
}

export function autoDayType(workouts){
  const rows=trainingRows(workouts);
  if(!rows.length)return 'Chưa có bài';
  // Map keeps first-appearance order, which also breaks ties.
  const counts=new Map();let cardio=0,unknown=0,total=0;
  for(const row of rows){
    const group=muscleGroupOf(row);
    if(group==='Cardio'){cardio++;continue;}
    if(!group){unknown++;continue;}
    const sets=setsOf(row).length||1;
    counts.set(group,(counts.get(group)||0)+sets);total+=sets;
  }
  if(!total)return cardio&&!unknown?'Cardio':'Chưa phân loại';
  let top='',max=0;
  for(const [group,sets] of counts)if(sets>max){top=group;max=sets;}
  return counts.size>=4&&max/total<0.4?'Toàn thân':top;
}

export function coachDays(items){
  return (Array.isArray(items)?items:[]).filter(i=>i&&isValidLogDate(i.date)).sort(byDate).map((i,index)=>{
    const workouts=Array.isArray(i.workouts)?i.workouts:[],dayType=String(i.day_type||'').trim();
    return {date:i.date,notes:String(i.notes||''),workouts,dayType,type:dayType||autoDayType(workouts),number:index+1};
  }).reverse();
}

export function coachDayGroups(days){
  const groups=new Map();
  for(const day of [...(days||[])].sort((a,b)=>byDate(b,a))){
    const key=typeKey(day.type);
    if(!groups.has(key))groups.set(key,{type:day.type,days:[]});
    groups.get(key).days.push(day);
  }
  return [...groups.values()];
}

export function exerciseHistory(days,date,row,limit=4){
  const key=exerciseKey(row?.exercise);
  if(!key||!(limit>0))return [];
  const found=new Map();
  for(const day of [...(days||[])].sort(byDate)){
    if(day.date>date)continue;
    for(const workout of trainingRows(day.workouts)){
      if(exerciseKey(workout.exercise)!==key)continue;
      for(const set of setsOf(workout)){
        const weight=Number(set.weight_kg??set.load_kg??set.weight);
        if(Number.isFinite(weight)&&weight>0&&!(found.get(day.date)?.top>=weight))found.set(day.date,{number:day.number,date:day.date,top:weight});
      }
    }
  }
  return [...found.values()].slice(-limit);
}

// Same field reset as the gym page's "repeat" action.
export function repeatCoachWorkouts(workouts,{date,uid,now=Date.now()}){
  const stamp=new Date(now).toISOString();
  return trainingRows(workouts).map(r=>({...r,id:uid(),date,created_at:stamp,updated_at:stamp,deleted:false,kcal_burned_est:'',kcal_estimation_notes:'',_row:undefined,_revision:undefined,_originalUpdatedAt:undefined}));
}
