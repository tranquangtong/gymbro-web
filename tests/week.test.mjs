import test from 'node:test';
import assert from 'node:assert/strict';
import {isoWeek,weekKey,validWeek,weekMonday,shiftWeek,weekDates,weekLabel,calendarWeek,renderWeek} from '../src/ui/calendar.js';

const meal=(id,date,kcal,protein,extra={})=>({id,date,kcal,protein,meal:'lunch',food:'Cơm',portion:'1 phần',deleted:false,...extra});
const workout=(id,date,extra={})=>({id,date,exercise:'Squat',kind:'strength',deleted:false,
  sets_json:JSON.stringify([{weight_kg:60,reps:10},{weight_kg:70,reps:6},{weight_kg:70,reps:8}]),...extra});
const profile={kcal_target:'2000',protein_target:100,goal:{carbs_target:200,fat_target:60}};

test('ISO week-years use the week containing 4 January as week 1',()=>{
  const boundaries=[
    ['2026-01-01','2026-W01','2025-12-29','2026-01-04'],
    ['2027-01-01','2026-W53','2026-12-28','2027-01-03'],
    ['2021-01-03','2020-W53','2020-12-28','2021-01-03'],
    ['2024-12-30','2025-W01','2024-12-30','2025-01-05']
  ];
  for(const [date,key,monday,sunday] of boundaries){
    assert.equal(weekKey(date),key);
    assert.deepEqual(isoWeek(date),{year:Number(key.slice(0,4)),week:Number(key.slice(6)),monday,sunday});
    assert.equal(validWeek(key),true);
    assert.equal(weekMonday(key),monday);
  }
  for(const key of ['2025-W53','2026-W00','2026-W54','2026-W1','2026-w01',null]){
    assert.equal(validWeek(key),false);
    assert.equal(weekMonday(key),null);
    assert.deepEqual(weekDates(key),[]);
  }
  assert.equal(isoWeek('2026-02-30'),null);
  assert.equal(weekKey('not a date'),null);
});

test('Week navigation and labels span month and year boundaries',()=>{
  assert.equal(shiftWeek('2026-W53',1),'2027-W01');
  assert.equal(shiftWeek('2027-W01',-1),'2026-W53');
  assert.equal(shiftWeek('2025-W52',2),'2026-W02');
  assert.equal(shiftWeek('2026-W01',0.5),null);
  assert.deepEqual(weekDates('2026-W53'),['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
  assert.equal(weekLabel('2026-W53'),'Tuần 53 · 28/12/2026 – 03/01/2027');
  assert.equal(weekLabel('2026-W48'),'Tuần 48 · 23/11 – 29/11/2026');
  assert.equal(weekLabel('2026-W49'),'Tuần 49 · 30/11 – 06/12/2026');
});

test('Week days group meals, preserve missing macros, and summarize training',()=>{
  const mon='2026-11-23',tue='2026-11-24',wed='2026-11-25';
  const data={WebMeals:[
    meal('d',mon,2100,100,{meal:'dinner',carbs:250,fat:30}),
    meal('b',mon,'400','25',{meal:'breakfast',carbs:'',fat:0}),
    meal('skip',mon,5000,500,{meal:'snack',skipped:'TRUE'}),
    meal('deleted',mon,800,80,{deleted:'true'}),
    meal('unknown',tue,'',null,{carbs:0}),meal('other-week','2026-11-30',3000,150)
  ],WebWorkouts:[
    workout('lift',mon,{kcal_burned_est:'200'}),
    workout('cardio',mon,{kind:'cardio',exercise:'Đi bộ',duration_min:'20',sets_json:''}),
    workout('rest',tue,{kind:'rest',kcal_burned_est:500})
  ]};
  const days=calendarWeek(data,'2026-W48',{current:wed,profile});
  assert.equal(days.length,7);
  const [m,t,w,th]=days;
  assert.equal(m.weekday,0);
  assert.deepEqual(m.meals.map(({meal,rows,skipped})=>[meal,rows.map(r=>r.id),skipped]),[
    ['breakfast',['b'],false],['lunch',[],false],['dinner',['d'],false],['snack',[],true]
  ]);
  assert.deepEqual(m.meals[0].rows[0],{id:'b',food:'Cơm',portion:'1 phần',meal:'breakfast',kcal:400,protein:25,carbs:null,fat:0});
  assert.deepEqual(m.totals,{kcal:2500,protein:125,carbs:250,fat:30});
  assert.deepEqual(m.macros,{
    kcal:{value:2500,target:2000,pct:125,incomplete:false},protein:{value:125,target:100,pct:125,incomplete:false},
    carbs:{value:250,target:200,pct:125,incomplete:true},fat:{value:30,target:60,pct:50,incomplete:false}
  });
  assert.equal(m.status,'over');
  assert.deepEqual(m.workouts,[
    {id:'lift',exercise:'Squat',kind:'strength',sets:3,bestSet:{weight_kg:70,reps:8},duration_min:null,kcal_burned_est:200},
    {id:'cardio',exercise:'Đi bộ',kind:'cardio',sets:0,bestSet:null,duration_min:20,kcal_burned_est:null}
  ]);
  assert.equal(m.burned,200);
  assert.deepEqual(t.totals,{kcal:null,protein:null,carbs:0,fat:null});
  assert.deepEqual(t.macros.kcal,{value:null,target:2000,pct:null,incomplete:true});
  assert.equal(t.status,'none');
  assert.deepEqual(t.workouts,[]);
  assert.equal(t.rest,true);
  assert.equal(t.burned,0);
  assert.equal(w.today,true);
  assert.equal(th.future,true);
  assert.equal(th.burned,null);

  const [withoutTargets]=calendarWeek(data,'2026-W48',{current:wed});
  assert.equal(withoutTargets.status,'logged');
  assert.deepEqual(withoutTargets.macros.kcal,{value:2500,target:null,pct:null,incomplete:false});
  assert.equal(withoutTargets.macros.carbs.pct,null);
});

test('Weekly markup escapes food, portions and exercises',()=>{
  const key='2026-W48',current='2026-11-26',date='2026-11-23';
  const data={WebMeals:[meal('m',date,2500,125,{food:'Cơm <b> & "gà"',portion:"<phần> 'lớn'"})],
    WebWorkouts:[workout('w',date,{exercise:'Squat <i> & "tạ"'})]};
  const days=calendarWeek(data,key,{current,profile});
  const html=renderWeek({key,days,current});
  assert.equal(html.match(/Cơm &lt;b&gt; &amp; &quot;gà&quot;/g)?.length,2);
  assert.equal(html.match(/Squat &lt;i&gt; &amp; &quot;tạ&quot;/g)?.length,2);
  assert.match(html,/&lt;phần&gt; &#39;lớn&#39;/);
  assert.doesNotMatch(html,/<(?:b|i)>/);
});

test('Weekly markup omits the summary and keeps seven days, capped ring fill and distinct day states',()=>{
  const key='2026-W48',current='2026-11-26',selected='2026-11-23';
  const days=calendarWeek({WebMeals:[meal('m',selected,2500,125,{fat:0})],
    WebWorkouts:[workout('r','2026-11-24',{kind:'rest'})]},key,{current,profile});
  const html=renderWeek({key,days,current,selected});
  const cells=html.split(/<div class="week-col(?: future| today)?">/).slice(1);
  assert.equal(cells.length,7);
  assert.doesNotMatch(html,/cal-stats|week-stats|chart-stat|cal-notes|cal-insights|Kcal TB \/ ngày|Ngày đạt protein|Thiếu log|Nhận xét/i);
  assert.doesNotMatch(html,/<small>Tập luyện<\/small>/);
  assert.match(html,/data-action="week-prev" aria-label="Tuần trước">‹<\/button><span class="week-label">Tuần 48 · 23\/11 – 29\/11\/2026<\/span>/);
  assert.match(html,/data-action="week-next" aria-label="Tuần sau" disabled/);
  assert.doesNotMatch(html,/data-action="week-today"/);
  assert.match(cells[0],/aria-pressed="true" aria-label="T2, 23\/11\/2026"/);
  const kcalRing=cells[0].match(/class="week-ring kcal over"[^]*?class="week-ring-key"/)?.[0];
  const fatRing=cells[0].match(/class="week-ring fat"[^]*?class="week-ring-key"/)?.[0];
  assert.match(kcalRing,/stroke-dasharray="100\.0 100"/);
  assert.match(kcalRing,/week-ring-pct">125%/);
  assert.match(fatRing,/week-ring-pct">0%/);
  assert.doesNotMatch(fatRing,/week-ring-fill/);
  assert.match(cells[0],/aria-expanded="false" aria-controls="week-tip-2026-11-23"/);
  assert.match(cells[1],/week-tag rest">Nghỉ/);
  assert.match(cells[1],/Ngày nghỉ\./);
  assert.match(cells[2],/class="week-day k-none missing"/);
  assert.match(cells[2],/Chưa ghi bữa ăn/);
  assert.match(cells[3],/aria-current="date"/);
  for(const cell of cells.slice(4)){
    assert.match(cell,/class="week-day k-none future"[^>]* disabled/);
    assert.doesNotMatch(cell,/week-tip-btn/);
  }
  const past=renderWeek({key,days,current:'2026-11-30'});
  assert.doesNotMatch(past,/data-action="week-next"[^>]*disabled/);
  assert.match(past,/data-action="week-today"/);
});
