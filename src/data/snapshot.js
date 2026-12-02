// Keep recent accounts' data for a view-only dashboard while the server loads.
import {sessionValid} from './access.js';
import {SCHEMAS} from '../core/core.js';

export const SNAPSHOT_KEY='gymbro.snapshot.v1';
export const SNAPSHOT_MAX_BYTES=2_500_000;
const MAX_SNAPSHOTS=3;
const TABLES=[...Object.keys(SCHEMAS),'Archive'];

function storedSnapshots(storage){
  const raw=storage?.getItem(SNAPSHOT_KEY);
  if(raw==null)return {snapshots:[],needsMigration:false};
  let stored;
  try{stored=JSON.parse(raw);}catch{}
  if(stored?.v===2&&Array.isArray(stored.snapshots))return {snapshots:stored.snapshots,needsMigration:false};
  return {snapshots:stored?.v===1?[stored]:[],needsMigration:true};
}

function persistSnapshots(storage,snapshots){
  try{
    // Store the newest-first list under the original key so migration is a single write.
    if(snapshots.length)storage.setItem(SNAPSHOT_KEY,JSON.stringify({v:2,snapshots}));
    else storage.removeItem(SNAPSHOT_KEY);
    return true;
  }catch{return false;}
}

function validSnapshot(s,now){
  return s?.v===1&&typeof s.uid==='string'&&s.uid&&sessionValid(s.sessionExpiresAt,now)
    &&s.data&&typeof s.data==='object'&&!Array.isArray(s.data)
    &&TABLES.every(t=>s.data[t]===undefined||Array.isArray(s.data[t]));
}

export function writeSnapshot(storage,{uid,sessionExpiresAt,data,user=null},now=Date.now()){
  if(!storage||typeof uid!=='string'||!uid||!sessionValid(sessionExpiresAt,now))return false;
  try{
    const {snapshots}=storedSnapshots(storage);
    const others=snapshots.filter(s=>validSnapshot(s,now)&&s.uid!==uid);
    try{
      const face=user&&typeof user==='object'?{name:String(user.name||'').slice(0,200),email:String(user.email||'').slice(0,320),photo:/^https:\/\//.test(user.photo||'')?String(user.photo).slice(0,2000):''}:null;
      const snapshot={v:1,uid,sessionExpiresAt,savedAt:now,data,user:face};
      if(validSnapshot(snapshot,now)&&JSON.stringify(snapshot).length<=SNAPSHOT_MAX_BYTES
        &&persistSnapshots(storage,[snapshot,...others].slice(0,MAX_SNAPSHOTS)))return true;
    }catch{}
    if(snapshots.some(s=>s?.uid===uid))persistSnapshots(storage,others);
  }catch{}
  return false;
}

export function readSnapshot(storage,now=Date.now(),uid){
  try{
    const {snapshots,needsMigration}=storedSnapshots(storage);
    const valid=snapshots.filter(s=>validSnapshot(s,now));
    if(needsMigration||valid.length!==snapshots.length)persistSnapshots(storage,valid);
    const snapshot=uid===undefined?valid[0]:valid.find(s=>s.uid===uid);
    if(!snapshot)return null;
    for(const t of TABLES)if(!snapshot.data[t])snapshot.data[t]=[];
    return snapshot;
  }catch{return null;}
}

export function clearSnapshot(storage,uid){
  if(!storage)return;
  if(uid===undefined){persistSnapshots(storage,[]);return;}
  try{
    const {snapshots}=storedSnapshots(storage);
    const kept=snapshots.filter(s=>s?.uid!==uid);
    if(kept.length!==snapshots.length)persistSnapshots(storage,kept);
  }catch{}
}
