import test from 'node:test';
import assert from 'node:assert/strict';
import {exerciseChoices,exerciseForm} from '../src/ui/exercise-library.js';
import {classifyExercise} from '../src/ui/dashboard.js';
import {EXERCISES,EXERCISE_KINDS,exerciseKey} from '../src/core/core.js';

test('Built-in exercises have unique canonical keys and valid picker kinds',()=>{
 const keys=EXERCISES.map(exerciseKey),choices=exerciseChoices();
 assert.equal(new Set(keys).size,EXERCISES.length);
 assert.deepEqual(choices.map(choice=>choice.key),keys);
 assert.ok(choices.every(choice=>EXERCISE_KINDS.includes(choice.kind)));
});

test('Legacy walking and face-pull names share one canonical choice each',()=>{
 const date='2026-10-31';
 const choices=exerciseChoices([
  {exercise:'Steep walking',kind:'cardio',date},
  {exercise:'  ĐI BỘ  ',kind:'cardio',date},
  {exercise:'Shoulder cable face pull',kind:'strength',date}
 ]);
 assert.deepEqual(choices.filter(choice=>choice.recent).map(choice=>[choice.name,choice.kind]),[
  ['Đi bộ','cardio'],['Cable face pull','strength']
 ]);
 assert.equal(choices.filter(choice=>choice.key===exerciseKey('Shoulder cable face pull')).length,1);
});

test('The new fly and hex press choices default to strength and identify the trained muscles',()=>{
 const choices=exerciseChoices();
 for(const [name,area,muscles] of [
  ['Machine chest fly','upper',['Ngực']],
  ['Reverse pec deck fly','support',['Vai sau','Lưng trên']],
  ['Hex press','upper',['Ngực','Tay sau']],
  ['Incline hex press','upper',['Ngực','Tay sau']],
  ['Standing high-to-low chest fly','upper',['Ngực']]
 ]){
  const choice=choices.find(x=>x.name===name);
  assert.ok(choice,name);
  const form=exerciseForm(choice);
  assert.equal(form.kind,'strength',name);
  assert.equal(form.exercise,name);
  assert.deepEqual(classifyExercise(form),{area,muscles},name);
 }
});

test('Exercise shortcuts deduplicate repeated sets, prioritize recent history and exclude deleted, future and rest logs',()=>{
 const rows=[
  {exercise:'Lat pulldown',kind:'strength',date:'2026-10-29'},
  {exercise:'LAT PULLDOWN',kind:'strength',date:'2026-10-31'},
  {exercise:'Kneeling easy chin up',kind:'assisted',date:'2026-10-30'},
  {exercise:'Custom walk',kind:'cardio',date:'2026-11-01'},
  {exercise:'Future movement',kind:'strength',date:'2026-11-02'},
  {exercise:'Deleted movement',kind:'strength',date:'2026-11-01',deleted:true},
  {exercise:'Ngày nghỉ',kind:'rest',date:'2026-11-01'}
 ];
 const choices=exerciseChoices(rows,'2026-11-01');
 assert.deepEqual(choices.slice(0,3).map(x=>[x.name,x.kind]),[['Custom walk','cardio'],['Lat pulldown','strength'],['Kneeling easy chin-up','assisted']]);
 assert.equal(choices.filter(x=>x.key==='latpulldown').length,1);
 assert.equal(choices.filter(x=>x.name.toLowerCase().includes('kneeling')).length,1);
 assert.ok(!choices.some(x=>/Future|Deleted|Ngày nghỉ/.test(x.name)));
 assert.ok(choices.some(x=>x.name==='Đi bộ'&&x.kind==='cardio'));
 assert.strictEqual(exerciseChoices(rows,'2026-11-01'),choices);
});

test('History and built-ins share one row whose name uses the built-in spelling',()=>{
 const rows=Object.freeze([Object.freeze({exercise:'reverse grip lat pull down',kind:'strength',date:'2026-10-31'})]);
 const choices=exerciseChoices(rows);
 assert.deepEqual(choices.filter(x=>/reversegriplat/.test(x.key)),[
  {key:'reversegriplatpulldown',name:'Reverse grip lat pulldown',kind:'strength',recent:true}
 ]);
 assert.ok(choices.some(x=>x.name==='Lat pulldown'));
});

test('Merged variants use the latest logged kind and the latest spelling for custom exercises',()=>{
 const date='2026-10-31';
 const choices=exerciseChoices([
  {exercise:'Chin up',kind:'assisted',date,updated_at:date+'T08:00:00Z'},
  {exercise:'Chin-up',kind:'bodyweight',date,updated_at:date+'T09:00:00Z'},
  {exercise:'Pec-deck flyes',kind:'bodyweight',date}
 ]);
 assert.deepEqual(choices.filter(x=>x.key==='chinup'),[{key:'chinup',name:'Chin-up',kind:'bodyweight',recent:true}]);
 assert.deepEqual(choices.filter(x=>x.key==='machinechestfly'),[{key:'machinechestfly',name:'Machine chest fly',kind:'bodyweight',recent:true}]);
 assert.deepEqual(exerciseForm(choices[0]),{exercise:'Chin-up',kind:'bodyweight',kg:'',duration:'',count:3,reps:12});
 assert.equal(exerciseChoices().find(x=>x.name==='Kneeling easy chin-up').kind,'assisted');
});

test('Distinct movements remain selectable even when variants are in history',()=>{
 const choices=exerciseChoices(['pull-down','reverse grip lat pull down','biceps-curl','cable biceps curl','chest press','incline bench press','squeeze press','incline squeeze press','pec deck','reverse pec-deck flys'].map(exercise=>({exercise,kind:'strength',date:'2026-10-31'})));
 assert.deepEqual(choices.filter(x=>x.recent).map(x=>x.name),[
  'Lat pulldown','Reverse grip lat pulldown','Biceps curl','Cable biceps curl','Chest press','Incline bench press','Hex press','Incline hex press','Machine chest fly','Reverse pec deck fly'
 ]);
});

test('Bắn cung is offered as a timed (cardio) exercise for quick entry',()=>{
 const choice=exerciseChoices([]).find(x=>x.name==='Bắn cung');
 assert.ok(choice);assert.equal(choice.kind,'cardio');
});

test('picker merges custom exercises with history via aliases and refreshes when the library changes',()=>{
 const date='2026-11-01',rows=[{exercise:'bat-co-chan',kind:'strength',date}];
 const exercises=[{name:'Pogo hops',aliases:['Bật cổ chân'],kind:'bodyweight'},{name:'Mini stepper',kind:'cardio'}];
 const choices=exerciseChoices(rows,date,exercises);
 assert.deepEqual(choices[0],{key:'pogohops',name:'Pogo hops',aliases:['Bật cổ chân'],kind:'bodyweight',recent:true});
 assert.equal(choices.filter(choice=>choice.key==='batcochan').length,0);
 assert.equal(exerciseForm(choices.find(choice=>choice.key==='ministepper')).kind,'cardio');
 assert.strictEqual(exerciseChoices(rows,date,exercises),choices);
 assert.equal(exerciseChoices(rows,date,[]).some(choice=>choice.key==='ministepper'),false);
});

test('A library alias merges history and the matching built-in into one choice',()=>{
 const date='2026-11-01',rows=[{exercise:'Steep walking',kind:'cardio',date}];
 const exercises=[{name:'Treadmill walking',aliases:['Đi bộ'],kind:'cardio'}];
 const choices=exerciseChoices(rows,date,exercises);
 assert.deepEqual(choices[0],{key:'treadmillwalking',name:'Treadmill walking',aliases:['Đi bộ'],kind:'cardio',recent:true});
 assert.ok(!choices.some(choice=>choice.key===exerciseKey('Đi bộ')));
});
