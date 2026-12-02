import {clearSnapshot} from './snapshot.js';

const ACCOUNTS_KEY='gymbro.v2.accounts';
const MAX_ACCOUNTS=3;

function trimmed(value){
  return typeof value==='string'?value.trim():'';
}

function accountUid(value){
  const uid=trimmed(value);
  return uid.length<=128?uid:'';
}

function photoUrl(value){
  const photo=trimmed(value);
  if(!photo||photo.length>2000)return '';
  try{
    const url=new URL(photo);
    if(url.protocol==='https:'&&!url.username&&!url.password)return photo;
  }catch{}
  return '';
}

function cleanAccount(account){
  const uid=accountUid(account?.uid);
  const email=trimmed(account?.email);
  const last_used=account?.last_used;
  if(!uid||email.length>320||!/^[^\s@]+@[^\s@]+$/.test(email)
    ||!Number.isFinite(last_used)||last_used<0)return null;
  return {
    uid,email,
    display_name:trimmed(account.display_name).slice(0,200),
    photo_url:photoUrl(account.photo_url),
    last_used
  };
}

function storedAccounts(storage){
  const raw=storage?.getItem(ACCOUNTS_KEY);
  let stored;
  try{stored=JSON.parse(raw);}catch{return [];}
  if(!Array.isArray(stored))return [];
  const accounts=stored.map(cleanAccount).filter(Boolean).sort((a,b)=>b.last_used-a.last_used);
  const byUid=new Map();
  for(const account of accounts)if(!byUid.has(account.uid))byUid.set(account.uid,account);
  return [...byUid.values()].slice(0,MAX_ACCOUNTS);
}

export function listAccounts(storage){
  try{return storedAccounts(storage);}catch{return [];}
}

export function rememberAccount(storage,account,now=Date.now()){
  try{
    const entry=cleanAccount({...account,last_used:now});
    if(!entry)return false;
    const accounts=[entry,...storedAccounts(storage).filter(({uid})=>uid!==entry.uid)];
    accounts.sort((a,b)=>b.last_used-a.last_used);
    storage.setItem(ACCOUNTS_KEY,JSON.stringify(accounts.slice(0,MAX_ACCOUNTS)));
    return true;
  }catch{return false;}
}

export function forgetAccount(storage,uid){
  uid=accountUid(uid);
  if(!storage||!uid)return;
  try{
    const accounts=storedAccounts(storage).filter(account=>account.uid!==uid);
    if(accounts.length)storage.setItem(ACCOUNTS_KEY,JSON.stringify(accounts));
    else storage.removeItem(ACCOUNTS_KEY);
  }catch{}
  clearSnapshot(storage,uid);
}
