import test from 'node:test';
import assert from 'node:assert/strict';
import {autoDayType,coachDayGroups,coachDays,exerciseHistory,muscleGroupOf,repeatCoachWorkouts} from '../src/ui/coach-days.js';

const row=(exercise,sets=1,extra={})=>({exercise,kind:'strength',sets_json:JSON.stringify(Array.from({length:sets},()=>({reps:10}))),...extra});
const lift=(exercise,...weights)=>({exercise,kind:'strength',sets_json:JSON.stringify(weights.map(weight_kg=>({weight_kg,reps:8})))});
const cardio={exercise:'Đi bộ',kind:'cardio',duration_min:20};

test('muscleGroupOf maps the first classified muscle',()=>{
  const cases={'Bench press':'Ngực','Lat pulldown':'Lưng','Back extension':'Lưng','Face pull':'Vai','Lateral raise':'Vai','Shoulder press':'Vai','Bicep curl':'Tay','Tricep pushdown':'Tay','Squat':'Chân','Deadlift':'Chân','Calf raise':'Chân','Plank':'Bụng','Bài lạ':''};
  for(const [name,group] of Object.entries(cases))assert.equal(muscleGroupOf(row(name)),group,name);
  assert.equal(muscleGroupOf(cardio),'Cardio');
});

test('Everyday machine, dumbbell and kettlebell names all get a muscle group',()=>{
  const cases={
    'Chân':['kettlebell swing','abductor','adductor','hip adduction machine','hip abduction machine','Good morning','Glute bridge','Nordic curl','Narrow stance leg press'],
    'Vai':['overhead plate raise','cable front raise','dumbbells shoulder fly','dumbbells arnold press','plate front raise','dumbbell front raise','Upright row'],
    'Bụng':['dumbbell side bends','hanging knee raise','Ab wheel rollout','Leg raise'],
    'Lưng':['single arm high pull machine','Dumbbell pullover','Barbell rows','Shrugs'],
    'Ngực':['Dumbbell fly','Incline dumbbell flyes','Narrow grip bench press'],
    'Tay':['Preacher curl','Hammer curl','Triceps kickback']
  };
  for(const [group,names] of Object.entries(cases))for(const name of names)assert.equal(muscleGroupOf(row(name)),group,name);
});

test('autoDayType picks the group with most sets, first one on a tie',()=>{
  assert.equal(autoDayType([row('Bench press',2),row('Squat',3),cardio]),'Chân');
  assert.equal(autoDayType([row('Squat',2),row('Bench press',2)]),'Chân');
  assert.equal(autoDayType([row('Bench press',2),row('Squat',2)]),'Ngực');
  assert.equal(autoDayType([row('Squat',0),row('Bench press',0),row('Bench press',0)]),'Ngực');
});

test('autoDayType reports full body only for 4+ balanced groups',()=>{
  const spread=[row('Bench press',3),row('Squat',3),row('Lat pulldown',3),row('Plank',3)];
  assert.equal(autoDayType(spread),'Toàn thân');
  assert.equal(autoDayType(spread.slice(0,3)),'Ngực');
  assert.equal(autoDayType([row('Squat',6),...spread]),'Chân');
});

test('autoDayType fallbacks',()=>{
  assert.equal(autoDayType([cardio]),'Cardio');
  assert.equal(autoDayType([row('Bài lạ')]),'Chưa phân loại');
  assert.equal(autoDayType([cardio,row('Bài lạ')]),'Chưa phân loại');
  assert.equal(autoDayType([]),'Chưa có bài');
  assert.equal(autoDayType([{kind:'rest'},row('Squat',1,{deleted:true})]),'Chưa có bài');
});

test('coachDays numbers by ascending date, keeps overrides and drops bad dates',()=>{
  const items=[
    {date:'2026-12-03',notes:'n',day_type:' Vai tay ',workouts:[row('Squat')]},
    {date:'2026-02-30',workouts:[]},
    {date:'2026-12-05',day_type:'',workouts:[row('Bench press')]}
  ];
  const days=coachDays(items);
  assert.deepEqual(days.map(d=>[d.date,d.number,d.type,d.dayType]),[['2026-12-05',2,'Ngực',''],['2026-12-03',1,'Vai tay','Vai tay']]);
  assert.equal(days[1].notes,'n');
  assert.deepEqual(coachDays([...items,{date:'2026-11-30'}]).map(d=>d.number),[3,2,1]);
  assert.equal(items[0].date,'2026-12-03');
});

test('coachDayGroups groups ignoring case, most recent first',()=>{
  const days=coachDays([
    {date:'2026-12-01',day_type:'ngực'},{date:'2026-12-02',day_type:'Chân'},{date:'2026-12-03',day_type:'Ngực'}
  ]);
  assert.deepEqual(coachDayGroups([...days].reverse()).map(g=>[g.type,g.days.map(d=>d.number)]),[['Ngực',[3,1]],['Chân',[2]]]);
});

test('exerciseHistory returns top weights and never treats a missing weight as 0',()=>{
  const days=coachDays([
    {date:'2026-12-01',workouts:[lift('Squat',40,50)]},
    {date:'2026-12-02',workouts:[lift('Squat','',null,0)]},
    {date:'2026-12-03',workouts:[{exercise:'squat',kind:'strength',sets_json:'[{"load_kg":"55"}]'},lift('Squat',52)]},
    {date:'2026-12-04',workouts:[lift('Bench press',30)]},
    {date:'2026-12-05',workouts:[{exercise:'Squat',kind:'strength',sets_json:'[{"weight":60}]'}]},
    {date:'2026-12-06',workouts:[lift('Squat',99)]}
  ]);
  assert.deepEqual(exerciseHistory(days,'2026-12-05',{exercise:'Squat'}),[
    {number:1,date:'2026-12-01',top:50},{number:3,date:'2026-12-03',top:55},{number:5,date:'2026-12-05',top:60}
  ]);
  assert.deepEqual(exerciseHistory(days,'2026-12-05',{exercise:'Squat'},2).map(h=>h.number),[3,5]);
  assert.deepEqual(exerciseHistory(days,'2026-12-05',{exercise:''}),[]);
});

test('repeatCoachWorkouts makes fresh copies without rest rows',()=>{
  let n=0;
  const source=[lift('Squat',40),{kind:'rest'}].map(r=>({...r,id:'old',date:'2026-12-01',kcal_burned_est:90,kcal_estimation_notes:'x',_revision:'r',_row:2,_originalUpdatedAt:'u'}));
  const copies=repeatCoachWorkouts(source,{date:'2026-12-26',uid:()=>'new-'+ ++n,now:'2026-12-26T01:00:00.000Z'});
  assert.deepEqual(copies,[{...lift('Squat',40),id:'new-1',date:'2026-12-26',created_at:'2026-12-26T01:00:00.000Z',updated_at:'2026-12-26T01:00:00.000Z',deleted:false,kcal_burned_est:'',kcal_estimation_notes:'',_revision:undefined,_row:undefined,_originalUpdatedAt:undefined}]);
  assert.equal(source[0].id,'old');
});
