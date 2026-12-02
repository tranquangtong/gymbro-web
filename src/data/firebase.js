import {withTimeout} from './timeout.js';
import {quotaMessage} from './errors.js';
import {photoExpired,photoExpiryError} from '../core/photo-retention.js';
import {assertSession,verifySession} from './access.js';
import {DEFAULT_FOODS,cleanFood,validateFood} from '../core/quick.js';
import {validatePhoto} from '../core/media.js';
import {firebaseConfig} from '../config/firebase-config.js';
import {BACKEND} from '../config/backend-config.js';
import {SCHEMAS,emptyData,validateRecord} from '../core/core.js';
import {cleanRecord,validateArchive} from '../core/migration.js';

export const ADMIN_EMAIL='tongquangtran@gmail.com';
export const isAdmin = user => user?.emailVerified === true && user.email === ADMIN_EMAIL;
const TABLES=[...Object.keys(SCHEMAS).filter(t=>!['CoachNotes','ExerciseLibrary'].includes(t)),'Archive'];
let service;
export async function firebaseService() {
  if(!service) service=withTimeout(async()=>{
    const [appSDK,authSDK]=await Promise.all([
      import('https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js')
    ]);
    const app=appSDK.getApps().length?appSDK.getApp():appSDK.initializeApp(firebaseConfig),auth=authSDK.getAuth(app);
    await auth.authStateReady();
    const s={app,auth,authSDK,db:null,dbSDK:null};
    // On the Cloudflare backend Firestore is only loaded for the migration tool.
    if(BACKEND.kind!=='cloudflare')await withFirestore(s);
    return s;
  }).catch(e=>{service=null;throw e;});
  return service;
}
export async function withFirestore(s){
  if(!s.db){const dbSDK=await import('https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js');s.dbSDK=dbSDK;s.db=dbSDK.getFirestore(s.app);}
  return s;
}
export async function loginGoogle({loginHint}={}) {
  const s=await firebaseService();const provider=new s.authSDK.GoogleAuthProvider();
  provider.setCustomParameters(loginHint?{prompt:'select_account',login_hint:loginHint}:{prompt:'select_account'});
  await s.authSDK.signInWithPopup(s.auth,provider);await verifySession(s);return s;
}
export async function logoutFirebase(){const s=await firebaseService();await s.authSDK.signOut(s.auth);}
export function firebaseError(e){
  if(e.code==='auth/unauthorized-domain'){
    const {hostname,origin}=globalThis.location||{};
    const site=hostname?` (${origin&&origin!=='null'?origin:hostname})`:'';
    return `Tên miền hiện tại${site} chưa được cấp phép đăng nhập. Thêm ${hostname||'tên miền hiện tại'} vào Firebase Authentication → Settings → Authorized domains.`;
  }
  return quotaMessage(e)||({'auth/operation-not-allowed':'Bật Google trong Authentication → Sign-in method.','auth/popup-blocked':'Trình duyệt chặn popup. Cho phép popup rồi bấm đăng nhập lại.','auth/network-request-failed':'Không kết nối được máy chủ đăng nhập Google. Kiểm tra mạng rồi thử lại.','auth/popup-closed-by-user':'Bạn đã đóng cửa sổ đăng nhập.','permission-denied':'Firestore chưa cấp quyền. Publish file firestore.rules trong Firebase Console rồi thử lại.','unavailable':e.message||'Không kết nối được máy chủ GymBro. Kiểm tra mạng; nội dung form vẫn được giữ.','failed-precondition':'Firestore chưa sẵn sàng. Kiểm tra đã tạo database (default) và publish Rules.'})[e.code]||e.message||'Không kết nối được Firebase.';
}

function firebaseFailure(e){const error=Error(firebaseError(e));if(e.code!==undefined)error.code=e.code;error.name=e.name||'Error';return error;}

export class FirebaseRepository {
  constructor(s,targetUid=null){if(!s.db)throw Error('Firestore chưa được tải.');this.backendName='Firebase';this.s=s;this.uid=s.auth.currentUser?.uid;if(!this.uid)throw Error('Hãy đăng nhập Google.');this.ownerUid=targetUid||this.uid;this._cache=null;this._loadTask=null;this._cacheVersions={};this.check();this.title=this.ownerUid===this.uid?'Firebase · '+s.auth.currentUser.email:'ADMIN · dữ liệu UID '+this.ownerUid;}
  get role(){return isAdmin(this.s.auth.currentUser)?'admin':'client';}
  check(){assertSession(this.s.sessionExpiresAt);if(this.s.auth.currentUser?.uid!==this.uid)throw Error('Tài khoản đã thay đổi. Đăng nhập lại trước khi ghi dữ liệu.');if(this.ownerUid!==this.uid&&!isAdmin(this.s.auth.currentUser))throw Error('Chỉ admin được mở dữ liệu người khác.');}
  ref(table,id){if(!TABLES.includes(table))throw Error('Loại dữ liệu không hợp lệ.');return this.s.dbSDK.doc(this.s.db,'users',this.ownerUid,table,id);}
  async registerOwner(){this.check();const user=this.s.auth.currentUser;await this.s.dbSDK.setDoc(this.s.dbSDK.doc(this.s.db,'users',this.uid),{uid:this.uid,email:user.email,display_name:user.displayName||'',updated_at:new Date().toISOString()});}
  async listUsers(){this.check();if(!isAdmin(this.s.auth.currentUser))throw Error('Chỉ admin được xem danh sách tài khoản.');const snapshot=await this.s.dbSDK.getDocsFromServer(this.s.dbSDK.collection(this.s.db,'users'));return snapshot.docs.map(d=>({...d.data(),uid:d.id}));}
  rememberSaved(table,records,version){
    if(!this._cache||version!==(this._cacheVersions[table]||0))return;
    const map=new Map((this._cache[table]||[]).map(r=>[r.id,r]));
    for(const record of records)map.set(record.id,{...structuredClone(record),_revision:record.updated_at});
    this._cache[table]=[...map.values()];
  }
  async load({force=false}={}){
    this.check();if(this._cache&&!force)return structuredClone(this._cache);
    if(this._loadTask)return structuredClone(await this._loadTask);
    this._loadTask=(async()=>{const data=emptyData(),versions={...this._cacheVersions};try{
      await Promise.all(TABLES.map(async table=>{
        const q=this.s.dbSDK.collection(this.s.db,'users',this.ownerUid,table),snapshot=await this.s.dbSDK.getDocsFromServer(q);
        data[table]=snapshot.docs.map(d=>({...d.data(),id:d.id,_revision:d.data().updated_at}));
      }));this.check();
      for(const table of Object.keys(data))if(this._cache&&(versions[table]||0)!==(this._cacheVersions[table]||0))data[table]=structuredClone(this._cache[table]);
      this._cache=data;return data;
    }catch(e){throw firebaseFailure(e);}finally{this._loadTask=null;}})();
    return structuredClone(await this._loadTask);
  }
  subscribe(onRows,onError){
    this.check();let stopped=false;const stops=[];
    const stop=()=>{stopped=true;stops.splice(0).forEach(fn=>fn());};
    try{for(const table of TABLES){
      const q=this.s.dbSDK.collection(this.s.db,'users',this.ownerUid,table);
      stops.push(this.s.dbSDK.onSnapshot(q,{includeMetadataChanges:true},snapshot=>{
        if(stopped||snapshot.metadata?.fromCache||snapshot.metadata?.hasPendingWrites)return;
        try{this.check();const rows=snapshot.docs.map(d=>({...d.data(),id:d.id,_revision:d.data().updated_at}));this._cacheVersions[table]=(this._cacheVersions[table]||0)+1;if(this._cache)this._cache[table]=structuredClone(rows);onRows(table,rows);}catch(e){stop();onError(e);}
      },e=>{if(!stopped){stop();onError(firebaseFailure(e));}}));
    }}catch(e){stop();throw e;}
    return stop;
  }
  async save(table,record,{insertOnly=false}={}){
    if(table==='CoachNotes')throw Error('Firebase không hỗ trợ lưu nhận xét huấn luyện.');
    this.check();const clean=cleanRecord(table,record);if(table==='Archive')validateArchive(clean);else validateRecord(table,clean);
    const version=this._cacheVersions[table]||0;let inserted=false;
    try{await this.s.dbSDK.runTransaction(this.s.db,async tx=>{
      inserted=false;this.check();const ref=this.ref(table,clean.id),snap=await tx.get(ref);
      if(snap.exists()){
        if(insertOnly)return;
        const old=snap.data();
        if(JSON.stringify(cleanRecord(table,old))===JSON.stringify(clean))return;
        const expected=record._originalUpdatedAt??record._revision;
        if(expected&&old.updated_at!==expected)throw Error('Mục này đã được sửa trên thiết bị khác. Hãy làm mới rồi mở lại.');
      }else if(record._revision)throw Error('Bản ghi không còn tồn tại. Hãy làm mới dữ liệu.');
      tx.set(ref,clean);inserted=true;
    });this.check();if(inserted)this.rememberSaved(table,[clean],version);return inserted;}catch(e){throw firebaseFailure(e);}
  }
  async saveMany(table,records){
    if(table==='CoachNotes')throw Error('Firebase không hỗ trợ lưu nhận xét huấn luyện.');
    this.check();if(!records.length||records.length>100)throw Error('Mỗi lần lưu từ 1 đến 100 mục.');
    const version=this._cacheVersions[table]||0;
    const cleans=records.map(r=>{const clean=cleanRecord(table,r);validateRecord(table,clean);return clean;});
    if(new Set(cleans.map(r=>r.id)).size!==cleans.length)throw Error('Trùng ID trong lần lưu.');
    try{await this.s.dbSDK.runTransaction(this.s.db,async tx=>{
      this.check();const refs=cleans.map(r=>this.ref(table,r.id)),snaps=await Promise.all(refs.map(ref=>tx.get(ref)));
      records.forEach((r,i)=>{const expected=r._originalUpdatedAt??r._revision;if(expected&&(!snaps[i].exists()||snaps[i].data().updated_at!==expected))throw Error('Nhật ký đã thay đổi trên thiết bị khác. Làm mới rồi tạo lại prompt.');});
      cleans.forEach((r,i)=>tx.set(refs[i],r));
    });this.check();this.rememberSaved(table,cleans,version);}catch(e){throw firebaseFailure(e);}
  }
  async loadFoods(){this.check();try{const snap=await this.s.dbSDK.getDocsFromServer(this.s.dbSDK.collection(this.s.db,'users',this.ownerUid,'FoodLibrary'));return snap.docs.map(d=>({...d.data(),id:d.id,_revision:d.data().updated_at}));}catch(e){throw firebaseFailure(e);}}
  async seedFoods(){this.check();for(const food of DEFAULT_FOODS){const ref=this.s.dbSDK.doc(this.s.db,'users',this.ownerUid,'FoodLibrary',food.id);await this.s.dbSDK.runTransaction(this.s.db,async tx=>{this.check();const snap=await tx.get(ref);if(!snap.exists())tx.set(ref,cleanFood({...food,updated_at:new Date().toISOString()}));});}return this.loadFoods();}
  async saveFood(food,{insertOnly=false}={}){this.check();const clean=cleanFood(food);validateFood(clean);const ref=this.s.dbSDK.doc(this.s.db,'users',this.ownerUid,'FoodLibrary',clean.id);try{await this.s.dbSDK.runTransaction(this.s.db,async tx=>{this.check();const old=await tx.get(ref);if(insertOnly&&old.exists())return;if(food._revision&&(!old.exists()||old.data().updated_at!==food._revision))throw Error('Món đã thay đổi trên thiết bị khác. Mở lại thư viện.');tx.set(ref,clean);});}catch(e){throw firebaseFailure(e);}}
  async savePhoto(photo){this.check();validatePhoto(photo);if(photoExpired(photo))throw photoExpiryError();try{await this.s.dbSDK.setDoc(this.s.dbSDK.doc(this.s.db,'users',this.ownerUid,'MealPhotos',photo.id),photo);}catch(e){throw firebaseFailure(e);}}
  async getPhoto(id){this.check();const d=await this.s.dbSDK.getDocFromServer(this.s.dbSDK.doc(this.s.db,'users',this.ownerUid,'MealPhotos',id));this.check();if(!d.exists()){const e=Error('Ảnh không còn được lưu (ảnh chỉ giữ 7 ngày).');e.code='photo/not-found';throw e;}const photo=validatePhoto({...d.data(),id:d.id});if(photoExpired(photo))throw photoExpiryError();return photo;}
  async importBundle(bundle,onProgress=()=>{}){
    const entries=TABLES.flatMap(table=>(bundle.data[table]||[]).map(record=>({table,record})));
    // Validate the entire payload before any writes. Deterministic IDs make interrupted imports resumable.
    for(const {table,record} of entries){const clean=cleanRecord(table,record);table==='Archive'?validateArchive(clean):validateRecord(table,clean);}
    let inserted=0,skipped=0;
    for(let i=0;i<entries.length;i++){const {table,record}=entries[i];(await this.save(table,record,{insertOnly:true}))?inserted++:skipped++;onProgress({done:i+1,total:entries.length,inserted,skipped});}
    return {inserted,skipped};
  }
}
