import test from 'node:test';
import assert from 'node:assert/strict';
import {forgetAccount,listAccounts,rememberAccount} from '../src/data/accounts.js';
import {readSnapshot,writeSnapshot} from '../src/data/snapshot.js';

const key='gymbro.v2.accounts';
const now=1_800_000_000_000;
const account=uid=>({uid,email:uid+'@example.test'});
function memory(){
  const entries=new Map();
  return {
    getItem:key=>entries.get(key)??null,
    setItem:(key,value)=>entries.set(key,String(value)),
    removeItem:key=>entries.delete(key)
  };
}

test('Remembered accounts are trimmed, validated and allowlisted on write and read',()=>{
  const s=memory();
  assert.equal(rememberAccount(s,{
    uid:' u1 ',email:' u1@example.test ',display_name:' Gym Bro ',
    photo_url:' https://example.test/photo ',token:'secret',last_used:1
  },now),true);
  const expected={
    uid:'u1',email:'u1@example.test',display_name:'Gym Bro',
    photo_url:'https://example.test/photo',last_used:now
  };
  assert.deepEqual(JSON.parse(s.getItem(key)),[expected]);
  s.setItem(key,JSON.stringify([
    {...expected,token:'secret',photo_url:'javascript:alert(1)'},
    {...expected,last_used:now-1},
    {...expected,uid:'u2',email:'bad address'},
    {...expected,uid:'u3',last_used:'yesterday'}
  ]));
  assert.deepEqual(listAccounts(s),[{...expected,photo_url:''}]);
  assert.equal(rememberAccount(s,{...expected,uid:' '},now),false);
  assert.equal(rememberAccount(s,{...expected,email:'junk'},now),false);
  assert.equal(rememberAccount(s,expected,NaN),false);
});

test('Remember upserts by UID and evicts the oldest of four accounts',()=>{
  const s=memory();
  for(const [offset,uid] of ['u1','u2','u3'].entries())rememberAccount(s,account(uid),now+offset);
  rememberAccount(s,{...account('u1'),email:'updated@example.test'},now+3);
  rememberAccount(s,account('u4'),now+3);
  const saved=listAccounts(s);
  assert.deepEqual(saved.map(entry=>entry.uid),['u4','u1','u3']);
  assert.equal(saved[1].email,'updated@example.test');
  assert.equal(JSON.parse(s.getItem(key)).length,3);
});

test('Forget removes only the specified UID and its snapshot',()=>{
  const s=memory();
  for(const uid of ['u1','u2']){
    rememberAccount(s,account(uid),now);
    writeSnapshot(s,{uid,sessionExpiresAt:now+1000,data:{}},now);
  }
  forgetAccount(s,' u1 ');
  assert.deepEqual(listAccounts(s).map(entry=>entry.uid),['u2']);
  assert.equal(readSnapshot(s,now,'u1'),null);
  assert.equal(readSnapshot(s,now,'u2').uid,'u2');
  forgetAccount(s,'u2');
  assert.equal(s.getItem(key),null);
});

test('Malformed or unavailable storage does not break account operations',()=>{
  const s=memory();
  s.setItem(key,'{malformed');
  assert.deepEqual(listAccounts(s),[]);
  assert.equal(rememberAccount(s,account('u1'),now),true);
  let mutations=0;
  const unavailable={
    getItem(){throw Error('blocked');},
    setItem(){mutations++;},
    removeItem(){mutations++;}
  };
  assert.deepEqual(listAccounts(unavailable),[]);
  assert.equal(rememberAccount(unavailable,account('u1'),now),false);
  assert.doesNotThrow(()=>forgetAccount(unavailable,'u1'));
  assert.equal(mutations,0,'unreadable accounts are preserved');
  assert.equal(rememberAccount(null,account('u1'),now),false);
});
