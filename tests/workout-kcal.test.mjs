import test from 'node:test';
import assert from 'node:assert/strict';
import {EXERCISES} from '../src/core/core.js';
import {estimateWorkoutBatch,isUnknownExercise,parseExerciseEstimate,strengthPreset,workoutWeight} from '../src/core/workout-kcal.js';
import {parseWorkouts,makeRequest,requestPrompt,parseEstimate} from '../src/core/quick.js';
const date='2026-10-29',rows=text=>parseWorkouts(text,{date});
const isolation={group:'upper_isolation',met:3.5,minutes:2};
const press={group:'upper_compound',met:4.8,minutes:2.7};
const newPresets={
 'Machine chest fly':isolation,
 'Reverse pec deck fly':isolation,
 'Hex press':press,
 'Incline hex press':press,
 'Standing high-to-low chest fly':isolation
};
test('Chest and reverse fly exercises use isolation while hex and squeeze presses use the bench-press preset',()=>{
 for(const [exercise,preset] of Object.entries({
  ...newPresets,'Machine flye':isolation,'Pec deck':isolation,'Cable squeeze':isolation,'Incline squeeze press':press
 })){
  assert.deepEqual(strengthPreset({exercise}),preset,exercise);
 }
});
test('Original exercise names keep their strength preset groups',()=>{
 const original=EXERCISES.filter(name=>!Object.hasOwn(newPresets,name));
 assert.deepEqual(Object.fromEntries(original.map(exercise=>[exercise,strengthPreset({exercise}).group])),{
  'Kneeling easy chin-up':'upper_pull',
  'Lat pulldown':'upper_pull',
  'Reverse grip lat pulldown':'upper_pull',
  'Seated cable row':'upper_pull',
  'Incline bench press':'upper_compound',
  'Chest press':'upper_compound',
  'Dumbbell shoulder press':'upper_press',
  'Cable shoulder press':'upper_press',
  'Lateral raise':'strength_general',
  'Biceps curl':'upper_isolation',
  'Cable biceps curl':'upper_isolation',
  'Triceps pushdown':'upper_isolation',
  'Leg press':'lower_compound',
  'Leg curl':'lower_isolation',
  'Leg extension':'lower_isolation',
  'Squat':'lower_compound',
  'Steep walking':'strength_general',
  'Đi bộ':'strength_general',
  'Đạp xe':'strength_general',
  'Bắn cung':'strength_general',
  'Roman chair (lưng dưới)':'calisthenics'
 });
});
test('Machine chest fly estimates kcal from the isolation preset with no logged duration',()=>{
 const [result]=estimateWorkoutBatch(rows('Machine chest fly 30kg 3x12'),{weight:85});
 // The 3.5 MET and 2 min/set baselines each scale by the isolation load factor (~1.12935).
 assert.equal(result.kcal_burned_est,39.8);
 assert.equal(result.duration_min,'');
});

test('Legacy single-set logs and grouped sets have the same total, without requiring minutes',()=>{
 const one=rows('Incline chest press machine 50kg 1x13')[0],three=rows('Incline chest press machine 50kg 3x13')[0];
 const a=estimateWorkoutBatch([one],{weight:85})[0],b=estimateWorkoutBatch([three],{weight:85})[0];
 // GAS: met=4.8*f, minutes=2.7*f, with reps/load/volume clamps.
 const f=(.82+13/45)*(.95+50/85*.25)*( .96+50*13/85*.018 );
 const expected=Math.round(4.8*f*3.5*85/200*2.7*f*10)/10;
 assert.equal(a.kcal_burned_est,expected);assert.ok(Math.abs(b.kcal_burned_est-3*expected)<=.2);assert.match(a.kcal_estimation_notes,/giả định/);assert.equal(a.duration_min,'');
});
test('Assistance kg cannot increase kcal as if it were lifted weight; changed reps/sets still count',()=>{
 const a=estimateWorkoutBatch(rows('Chin-up trợ lực 27.2kg 3x12'),{weight:85})[0],b=estimateWorkoutBatch(rows('Chin-up trợ lực 50kg 3x12'),{weight:85})[0];
 assert.equal(a.kcal_burned_est,b.kcal_burned_est);assert.match(a.kcal_estimation_notes,/trợ lực/);assert.ok(a.kcal_burned_est>0);
});
test('Session minutes are allocated once, subtracting recorded cardio before resistance allocation',()=>{
 const r=rows('Lat pulldown 40kg 3x12\nChest press 50kg 3x12\nĐi bộ 20 phút');
 const out=estimateWorkoutBatch(r,{weight:85,sessionMinutes:50});
 const times=out.slice(0,2).map(r=>Number(r.kcal_estimation_notes.match(/phân bổ ([\d.]+) phút/)[1]));assert.ok(Math.abs(times[0]+times[1]-30)<.11);assert.equal(out[2].kcal_burned_est,113.1);assert.throws(()=>estimateWorkoutBatch(r,{weight:85,sessionMinutes:15}));
});
test('Existing estimates and their revisions survive automatic saves; explicit recalc can replace estimates',()=>{
 const r={...rows('Lat pulldown 40kg 3x12')[0],kcal_burned_est:123,kcal_estimation_notes:'known',_originalUpdatedAt:'rev'};
 assert.deepEqual(estimateWorkoutBatch([r],{weight:85})[0],r);assert.notEqual(estimateWorkoutBatch([r],{weight:85,overwrite:true})[0].kcal_burned_est,123);assert.equal(estimateWorkoutBatch([r],{weight:85,overwrite:true})[0]._originalUpdatedAt,'rev');
 assert.throws(()=>estimateWorkoutBatch([r],{weight:null}));assert.equal(estimateWorkoutBatch(rows('nghỉ'),{weight:85})[0].kcal_burned_est,0);
});
test('Newer cardio presets retain watts and incline formula; unknown duration stays unknown',()=>{
 const walking={...rows('Đi bộ 18 phút')[0],exercise:'Incline walking 5 kph 10%'};
 const result=estimateWorkoutBatch([walking],{weight:85})[0];assert.equal(result.kcal_burned_est,205.3);
 const bike={...rows('Đạp xe 20 phút')[0],exercise:'Recumbent bike 75W'};assert.equal(estimateWorkoutBatch([bike],{weight:85})[0].kcal_burned_est,172.6);
 assert.equal(estimateWorkoutBatch([{...bike,duration_min:''}],{weight:85})[0].kcal_burned_est,'');
});
test('Prompt permits labeled duration assumptions and local results use the same safe JSON import',()=>{
 const r=rows('Lat pulldown 40kg 3x12'),q=makeRequest('workouts',date,r,{scope:'firebase:owner',weight:85,method:'local'}),prompt=requestPrompt(q);
 assert.doesNotMatch(prompt,/Không suy ra thời gian tập chỉ từ set\/reps/);assert.match(prompt,/baseline_kcal/);assert.match(prompt,/không trả null chỉ vì thiếu thời gian/);
 const calculated=estimateWorkoutBatch(r,{weight:85}),output={app:'GymBro',version:1,request_id:q.request_id,date,kind:'workouts',items:calculated.map(x=>({id:x.id,kcal_burned:x.kcal_burned_est,notes:x.kcal_estimation_notes}))};
 const applied=parseEstimate(JSON.stringify(output),q,r,q.scope);assert.equal(applied[0].kcal_burned_est,calculated[0].kcal_burned_est);assert.match(applied[0].kcal_estimation_notes,/^GymBro/);assert.throws(()=>parseEstimate(JSON.stringify(output),q,[{...r[0],exercise:'Edited'}],q.scope));
 assert.equal(workoutWeight([{date:'2026-10-30',weight_kg:85}],date),85);
});

test('Archery is a timed activity at 3.5 MET (recreational, earlier Compendium 15010 value)',()=>{
 const base={id:'a',date:'2026-11-06',kind:'cardio',duration_min:60,sets_json:'[]',created_at:'',updated_at:'',deleted:false};
 for(const exercise of ['Bắn cung','archery','Bắn cung giải trí']){
  const [r]=estimateWorkoutBatch([{...base,exercise}],{weight:70,overwrite:true});
  assert.equal(r.kcal_burned_est,257.3,exercise);
 }
});

test('exercise estimate parser allowlists fields and clamps numeric model output',()=>{
 const result={kind:'assisted',group:'upper_pull',met:24,minutes_per_set:0.2,note:'  Tập mức vừa  ',extra:123};
 assert.deepEqual(parseExerciseEstimate(JSON.stringify(result)),{kind:'assisted',group:'upper_pull',met:20,minutes_per_set:0.5,note:'Tập mức vừa'});
 assert.deepEqual(parseExerciseEstimate(JSON.stringify({...result,kind:'cardio',group:'cardio',met:0.8,minutes_per_set:null})),
  {kind:'cardio',group:'cardio',met:1,minutes_per_set:'',note:'Tập mức vừa'});
 for(const change of [{kind:'rest'},{group:'cardio'},{met:null},{met:'4'},{minutes_per_set:null},{note:false}])
  assert.equal(parseExerciseEstimate(JSON.stringify({...result,...change})),null);
 assert.equal(parseExerciseEstimate('unparseable'),null);
});

test('unknown exercise detection recognizes built-ins, presets and custom names and aliases',()=>{
 const exercises=[{name:'Pogo hops',aliases:['Bật cổ chân']}];
 for(const exercise of ['Pogo hops','bat-co-chan','Pec deck fly','Step-back lunge','Đi bộ'])
  assert.equal(isUnknownExercise({exercise,kind:'strength'},exercises),false,exercise);
 assert.equal(isUnknownExercise({exercise:'Road running',kind:'cardio'},exercises),false);
 assert.equal(isUnknownExercise({exercise:'Pogo hops',kind:'bodyweight'}),true);
 assert.equal(isUnknownExercise({exercise:'Mini stepper',kind:'cardio'}),true);
 assert.equal(isUnknownExercise({exercise:'',kind:'rest'}),false);
});

test('workout estimates use custom presets, name aliases and row-scoped overrides',()=>{
 const exercise={name:'Pogo hops',aliases:['Bật cổ chân'],kind:'bodyweight',group:'calisthenics',met:6,minutes_per_set:3,source:'groq'};
 const cardio={name:'Mini stepper',kind:'cardio',group:'cardio',met:5,minutes_per_set:'',source:'manual'};
 // Nine reps makes the bodyweight reps factor 1.02. It applies to set duration and MET as before.
 const base={kind:'bodyweight',sets_json:'[{"reps":9}]'};
 const rows=[
  {...base,id:'a',exercise:'bat-co-chan'},
  {...base,id:'b',exercise:'Pogo hops'},
  {...base,id:'c',exercise:'Heel drops'},
  {id:'d',exercise:'Mini stepper',kind:'cardio',duration_min:20}
 ];
 const overrides=new Map([['c',{...exercise,met:4,minutes_per_set:2}]]);
 const [alias,name,oneOff,stepper]=estimateWorkoutBatch(rows,{weight:70,exercises:[exercise,cardio],overrides});
 assert.equal(alias.kcal_burned_est,22.9);
 assert.equal(name.kcal_burned_est,alias.kcal_burned_est);
 assert.match(alias.kcal_estimation_notes,/MET theo thư viện bài tập \(Groq\)/);
 assert.equal(oneOff.kcal_burned_est,10.2);
 assert.match(oneOff.kcal_estimation_notes,/MET theo ước tính riêng \(Groq\)/);
 assert.equal(stepper.kcal_burned_est,122.5);
 assert.match(stepper.kcal_estimation_notes,/MET theo thư viện bài tập \(thủ công\)/);
 assert.doesNotMatch(estimateWorkoutBatch([rows[2]],{weight:70})[0].kcal_estimation_notes,/Groq/);
});
