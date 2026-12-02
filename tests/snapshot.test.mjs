import test from 'node:test';
import assert from 'node:assert/strict';
import {writeSnapshot,readSnapshot,clearSnapshot,SNAPSHOT_KEY,SNAPSHOT_MAX_BYTES} from '../src/data/snapshot.js';
import {accessStage} from '../src/data/access.js';

const memory=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),m};};
const now=1_800_000_000_000,later=now+3600_000;
const data={WebMeals:[{id:'m1',date:'2026-11-05',kcal:500}],WebWorkouts:[],WebProfile:[{id:'p',date:'2026-11-01'}]};

test('Snapshot round-trips for a valid session and fills missing tables',()=>{
  const s=memory();
  assert.equal(writeSnapshot(s,{uid:'u1',sessionExpiresAt:later,data},now),true);
  const snap=readSnapshot(s,now+1000);
  assert.equal(snap.uid,'u1');assert.deepEqual(snap.data.WebMeals,data.WebMeals);assert.deepEqual(snap.data.Archive,[]);
});

test('Expired, corrupt or oversized snapshots are never used and are removed',()=>{
  const s=memory();
  writeSnapshot(s,{uid:'u1',sessionExpiresAt:later,data},now);
  assert.equal(readSnapshot(s,later+1),null);assert.equal(s.m.has(SNAPSHOT_KEY),false,'expired copy removed');
  s.setItem(SNAPSHOT_KEY,'{not json');assert.equal(readSnapshot(s,now),null);assert.equal(s.m.has(SNAPSHOT_KEY),false);
  s.setItem(SNAPSHOT_KEY,JSON.stringify({v:1,uid:'u1',sessionExpiresAt:later,data:{WebMeals:'x'}}));assert.equal(readSnapshot(s,now),null);
  assert.equal(writeSnapshot(s,{uid:'u1',sessionExpiresAt:now-1,data},now),false,'no write for an expired session');
  const big={WebMeals:[{id:'x',note:'a'.repeat(SNAPSHOT_MAX_BYTES)}]};
  writeSnapshot(s,{uid:'u1',sessionExpiresAt:later,data},now);
  assert.equal(writeSnapshot(s,{uid:'u1',sessionExpiresAt:later,data:big},now),false);assert.equal(s.m.has(SNAPSHOT_KEY),false,'stale copy not left behind');
  const full={...memory(),setItem(){throw Error('QuotaExceededError');}};assert.equal(writeSnapshot(full,{uid:'u1',sessionExpiresAt:later,data},now),false);
  clearSnapshot(null);assert.equal(readSnapshot(null,now),null);
});

test('Saved data shows as a view-only "cached" stage until the server load finishes',()=>{
  const cached={uid:'u1',sessionExpiresAt:later};
  assert.equal(accessStage({mode:'firebase',authRestoring:true,cached},now),'cached');
  assert.equal(accessStage({mode:'firebase',connected:true,initialized:false,cached,repo:{s:{sessionExpiresAt:later}}},now),'cached');
  assert.equal(accessStage({mode:'firebase',authRestoring:true,cached},later+1),'restoring','expired copy is ignored');
  assert.equal(accessStage({mode:'firebase',authRestoring:true,cached:null},now),'restoring');
  assert.equal(accessStage({mode:'firebase',connected:true,initialized:true,cached,repo:{s:{sessionExpiresAt:later}},accountProfile:{}},now),'profile','once loaded, the live state wins');
});

test('Snapshot keeps the account face for an instant avatar, with only https photos',()=>{
  const s=memory();
  writeSnapshot(s,{uid:'u1',sessionExpiresAt:later,data,user:{name:'Trần Tống',email:'a@b.c',photo:'https://lh3.googleusercontent.com/x'}},now);
  assert.deepEqual(readSnapshot(s,now).user,{name:'Trần Tống',email:'a@b.c',photo:'https://lh3.googleusercontent.com/x'});
  writeSnapshot(s,{uid:'u1',sessionExpiresAt:later,data,user:{name:'X',photo:'javascript:alert(1)'}},now);
  assert.equal(readSnapshot(s,now).user.photo,'');
  writeSnapshot(s,{uid:'u1',sessionExpiresAt:later,data},now);assert.equal(readSnapshot(s,now).user,null);
});

test('Snapshots keep three distinct UIDs in write order and can be cleared independently',()=>{
  const s=memory();
  const save=(uid,meal)=>writeSnapshot(s,{uid,sessionExpiresAt:later,data:{WebMeals:[{id:meal}]}},now);
  save('u1','first');save('u2','second');save('u3','third');
  assert.equal(readSnapshot(s,now,'u1').data.WebMeals[0].id,'first');
  assert.equal(readSnapshot(s,now).uid,'u3');
  save('u1','updated');save('u4','fourth');
  assert.equal(readSnapshot(s,now,'u2'),null,'oldest write is evicted');
  assert.equal(readSnapshot(s,now,'u1').data.WebMeals[0].id,'updated');
  assert.equal(readSnapshot(s,now,'u3').data.WebMeals[0].id,'third');
  assert.equal(readSnapshot(s,now).uid,'u4');
  clearSnapshot(s,'u4');
  assert.equal(readSnapshot(s,now,'u4'),null);
  assert.equal(readSnapshot(s,now).uid,'u1');
  clearSnapshot(s);
  assert.equal(readSnapshot(s,now,'u1'),null);
});

test('Legacy single snapshots migrate on read or write and remain scoped to their UID',()=>{
  const legacy={v:1,uid:'old',sessionExpiresAt:later,savedAt:now,data,user:null};
  const s=memory();
  s.setItem(SNAPSHOT_KEY,JSON.stringify(legacy));
  assert.equal(readSnapshot(s,now,'other'),null);
  assert.equal(JSON.parse(s.getItem(SNAPSHOT_KEY)).v,2);
  assert.equal(readSnapshot(s,now).uid,'old');

  s.setItem(SNAPSHOT_KEY,JSON.stringify(legacy));
  writeSnapshot(s,{uid:'new',sessionExpiresAt:later+10,data},now+1);
  assert.equal(readSnapshot(s,now,'old').savedAt,now);
  assert.equal(readSnapshot(s,now).uid,'new');
  assert.equal(readSnapshot(s,later,'old'),null);
  assert.equal(readSnapshot(s,later,'new').uid,'new');

  s.setItem(SNAPSHOT_KEY,JSON.stringify(legacy));
  clearSnapshot(s,'other');
  assert.equal(JSON.parse(s.getItem(SNAPSHOT_KEY)).uid,'old');
  clearSnapshot(s,'old');
  assert.equal(s.getItem(SNAPSHOT_KEY),null);
});

test('An oversized write only removes the stale snapshot for that UID',()=>{
  const s=memory();
  for(const uid of ['u1','u2'])writeSnapshot(s,{uid,sessionExpiresAt:later,data},now);
  const big={WebMeals:[{note:'a'.repeat(SNAPSHOT_MAX_BYTES)}]};
  assert.equal(writeSnapshot(s,{uid:'u2',sessionExpiresAt:later,data:big},now),false);
  assert.equal(readSnapshot(s,now,'u2'),null);
  assert.equal(readSnapshot(s,now,'u1').uid,'u1');
});
