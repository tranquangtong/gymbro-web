// Cloudflare Workers + D1 repository with the same surface as FirebaseRepository.
// Differences by design:
// - load() fetches a recent window of meals/workouts (plus profile, archive, notes and exercises),
//   never the whole history; ensureRange() pages older dates in on demand.
// - FoodLibrary loads separately on demand through loadFoods().
// - subscribe() polls /v1/changes instead of realtime listeners.
// - Meal photos are stored by the API for 7 days so every device sees them; a copy is cached
//   on this device (IndexedDB) for fast, repeat viewing.
import {SCHEMAS,active,emptyData,today,shiftDate,uid,LocalRepository,prepareExerciseSave} from '../core/core.js';
import {cleanRecord} from '../core/migration.js';
import {cleanExerciseEstimate} from '../core/workout-kcal.js';
import {DEFAULT_FOODS,cleanFood} from '../core/quick.js';
import {assertSession} from './access.js';
import {withTimeout,unavailable,TRANSIENT} from './timeout.js';
import {isAdmin} from './firebase.js';
import {listLocalPhotos} from './local-extras.js';
import {validatePhoto} from '../core/media.js';
import {photoExpired} from '../core/photo-retention.js';
import {runWhenIdle} from './idle.js';

export const WINDOW_DAYS=120;
export const POLL_MS=45000;
const DATED=['WebMeals','WebWorkouts'],ALL=['WebProfile','Archive','CoachNotes','ExerciseLibrary'],TABLES=[...Object.keys(SCHEMAS),'Archive'];
const clone=v=>structuredClone(v);
const strip=r=>{const c={...r};delete c._revision;delete c._originalUpdatedAt;return c;};
const scheduledPhotoOwners=new Set();
const roles=new WeakMap();
const forbidden=message=>Object.assign(Error(message),{code:'forbidden',status:403});

export class CloudflareRepository{
  constructor(s,targetUid=null,{apiBase,windowDays=WINDOW_DAYS,fetchImpl=(...a)=>fetch(...a),timeoutMs=15000,writeTimeoutMs=20000,pollMs=POLL_MS}={}){
    if(!apiBase)throw Error('Chưa cấu hình địa chỉ API Cloudflare.');
    this.s=s;this.uid=s.auth.currentUser?.uid;if(!this.uid)throw Error('Hãy đăng nhập Google.');
    this.ownerUid=targetUid||this.uid;this.apiBase=apiBase.replace(/\/+$/,'');this.fetchImpl=fetchImpl;this.windowDays=windowDays;
    this.timeoutMs=timeoutMs;this.writeTimeoutMs=writeTimeoutMs;this.pollMs=pollMs;
    this.backendName='Cloudflare';this._cache=null;this._loadTask=null;this.loadedFrom=null;this.seq=0;
    this.photos=new LocalRepository(globalThis.localStorage,'gymbro.cf.'+this.ownerUid);
    this.check();
  }
  get role(){const user=this.s.auth.currentUser;return roles.get(user)??(isAdmin(user)?'admin':'client');}
  get isTrainer(){return this.role==='trainer';}
  get readOnly(){return this.ownerUid!==this.uid&&this.role!=='admin';}
  get title(){return this.ownerUid===this.uid?'Cloudflare · '+this.s.auth.currentUser?.email:`${this.readOnly?'Khách hàng':'Quản trị'} · dữ liệu UID ${this.ownerUid}`;}
  check(){assertSession(this.s.sessionExpiresAt);if(this.s.auth.currentUser?.uid!==this.uid)throw Error('Tài khoản đã thay đổi. Đăng nhập lại trước khi ghi dữ liệu.');}
  assertWritable(kind){
    this.check();
    if(kind==='CoachNotes'){
      if(this.role!=='admin'&&!(this.isTrainer&&this.readOnly))throw forbidden('Bạn không có quyền ghi nhận xét cho tài khoản này.');
    }else if(this.readOnly)throw forbidden('Bạn chỉ có quyền xem nhật ký của khách hàng này.');
  }
  async api(path,{method='GET',params={},body,timeoutMs=method==='GET'?this.timeoutMs:this.writeTimeoutMs}={}){
    this.check();
    const url=new URL(this.apiBase+path);for(const [k,v] of Object.entries(params))if(v!==undefined&&v!==null&&v!=='')url.searchParams.set(k,v);
    const scoped=['/v1/records','/v1/changes','/v1/reconcile','/v1/photos'].includes(path)||path.startsWith('/v1/photos/');
    if(scoped&&method==='POST')this.assertWritable(path==='/v1/records'?body?.kind:undefined);
    const target=scoped&&this.ownerUid!==this.uid;
    if(target&&method==='GET')url.searchParams.set('owner',this.ownerUid);
    const controller=new AbortController();
    return withTimeout(async()=>{
      let token;try{token=await this.s.auth.currentUser.getIdToken();}catch(e){if(TRANSIENT.includes(e.code))throw unavailable();throw e;}if(controller.signal.aborted)throw unavailable();
      let res;
      try{res=await this.fetchImpl(url.toString(),{method,signal:controller.signal,headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(target?{...body,owner:this.ownerUid}:body):undefined});}
      catch{throw unavailable();}
      const data=await res.json().catch(()=>({}));
      if(!res.ok){const e=Error(data.error||`Máy chủ GymBro trả lỗi ${res.status}.`);e.code=data.code||String(res.status);e.status=res.status;throw e;}
      this.check();return data;
    },timeoutMs,()=>controller.abort());
  }
  async page(kind,{from='',to=''}={}){
    const rows=[];let cursor='',seq=null;
    do{const r=await this.api('/v1/records',{params:{kind,from,to,cursor,limit:1000}});rows.push(...r.rows);seq=seq===null?r.seq:Math.min(seq,r.seq);cursor=r.next_cursor;}while(cursor);
    return {rows,seq};
  }
  async registerOwner(){
    const user=this.s.auth.currentUser;
    const me=await this.api('/v1/me',{method:'POST',body:{}});
    roles.set(user,me.role??(me.admin?'admin':'client'));
    return me;
  }
  async setOwnRole(role){
    const user=this.s.auth.currentUser;
    const result=await this.api('/v1/me/role',{method:'POST',body:{role}});
    roles.set(user,result.role);
    return result;
  }
  async listUsers(){return (await this.api('/v1/admin/users')).users;}
  async setRole(uid,role){return this.api('/v1/admin/role',{method:'POST',body:{uid,role}});}
  async assignTrainer(client_uid,trainer_uid){return this.api('/v1/admin/assign',{method:'POST',body:{client_uid,trainer_uid}});}
  async unassignTrainer(client_uid,trainer_uid){return this.api('/v1/admin/unassign',{method:'POST',body:{client_uid,trainer_uid}});}
  async listClients(){return (await this.api('/v1/trainer/clients')).clients;}
  async loadCoachPlan(){return (await this.api('/v1/coach-plan')).sessions;}
  async saveCoachPlan({date,notes,dayType,addOnly=false}){return this.api('/v1/coach-plan',{method:'POST',body:addOnly===true?{date,add_only:true}:{date,...(notes!==undefined&&{notes}),...(dayType!==undefined&&{day_type:dayType})}});}
  async load({force=false,onProgress}={}){
    this.check();
    if(this._cache&&!force)return clone(this._cache);
    const task=this._loadTask??(this._loadTask={listeners:new Set(),promise:null});
    if(onProgress)task.listeners.add(onProgress);
    task.promise??=(async()=>{try{
      const recent=shiftDate(today(),-this.windowDays),from=this.loadedFrom&&(!force||this.loadedFrom<recent)?this.loadedFrom:recent,data=emptyData();data.Archive=[];
      const total=DATED.length+ALL.length;
      let done=0;
      const loadKind=async (kind,options)=>{
        const {rows,seq}=await this.page(kind,options);
        data[kind]=rows;
        done++;
        for(const notify of task.listeners)notify({done,total});
        return seq;
      };
      const checkpoints=await Promise.all([...DATED.map(k=>loadKind(k,{from})),...ALL.map(k=>loadKind(k))]);
      this.seq=Math.min(...checkpoints);this.loadedFrom=from;this._cache=data;this.scheduleLocalPhotoUpload();return data;
    }finally{this._loadTask=null;}})();
    try{return clone(await task.promise);}
    finally{if(onProgress)task.listeners.delete(onProgress);}
  }
  // Pages in logs older than the loaded window. The notes inbox loads all dates.
  async ensureRange(from){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(from||''))return null;
    if(!this._cache)await this.load();
    if(from>=this.loadedFrom)return null;
    const to=shiftDate(this.loadedFrom,-1);
    const parts=await Promise.all(DATED.map(k=>this.page(k,{from,to}).then(r=>[k,r.rows])));
    for(const [k,rows] of parts){const ids=new Set(this._cache[k].map(r=>r.id));this._cache[k].push(...rows.filter(r=>!ids.has(r.id)));}
    this.loadedFrom=from;return clone(this._cache);
  }
  async loadAll(){await this.ensureRange('2000-01-01');return clone(this._cache);}
  remember(table,records){
    if(!this._cache||!TABLES.includes(table))return;
    const map=new Map(this._cache[table].map(r=>[r.id,r]));
    for(const r of records)map.set(r.id,{...clone(r),_revision:r.updated_at});
    this._cache[table]=[...map.values()];
  }
  async poll(){
    const touched=new Set();let more=true;
    while(more){
      const r=await this.api('/v1/changes',{params:{since:this.seq}});
      for(const {kind,row} of r.changes){if(TABLES.includes(kind)){this.remember(kind,[strip(row)]);touched.add(kind);}}
      this.seq=r.seq;more=r.more;
    }
    return touched;
  }
  subscribe(onRows,onError){
    this.check();let stopped=false,running=false;
    const tick=async()=>{
      if(stopped||running||(typeof document!=='undefined'&&document.visibilityState==='hidden'))return;
      running=true;
      try{const touched=await this.poll();if(!stopped)for(const t of touched)onRows(t,clone(this._cache[t]));}
      catch(e){if(!stopped){stop();onError(e);}}
      finally{running=false;}
    };
    const timer=setInterval(tick,this.pollMs),onVisible=()=>{if(document.visibilityState==='visible')tick();};
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',onVisible);
    function stop(){stopped=true;clearInterval(timer);if(typeof document!=='undefined')document.removeEventListener('visibilitychange',onVisible);}
    return stop;
  }
  async write(kind,items){
    const r=await this.api('/v1/records',{method:'POST',body:{kind,items}});
    if(kind==='CoachNotes')this.remember(kind,r.rows);
    return r;
  }
  async save(table,record,{insertOnly=false}={}){
    this.assertWritable(table);
    const clean=cleanRecord(table,record),expected=record._originalUpdatedAt??record._revision;
    const r=await this.write(table,[{record:clean,expected:insertOnly?undefined:expected,insertOnly}]);
    const inserted=r.saved.includes(clean.id);if(inserted&&table!=='CoachNotes')this.remember(table,[clean]);return inserted;
  }
  async saveMany(table,records){
    this.assertWritable(table);
    if(!records.length||records.length>100)throw Error('Mỗi lần lưu từ 1 đến 100 mục.');
    const cleans=records.map(r=>cleanRecord(table,r));
    if(new Set(cleans.map(r=>r.id)).size!==cleans.length)throw Error('Trùng ID trong lần lưu.');
    await this.write(table,cleans.map((record,i)=>({record,expected:records[i]._originalUpdatedAt??records[i]._revision})));
    if(table!=='CoachNotes')this.remember(table,cleans);
  }
  async listNotes({from='',to=''}={}){return active((await this.page('CoachNotes',{from,to})).rows);}
  async listNotesForDate(date){return this.listNotes({from:date,to:date});}
  async saveNote(note){
    if(!roles.has(this.s.auth.currentUser))await this.registerOwner();
    this.assertWritable('CoachNotes');
    const record=cleanRecord('CoachNotes',{...note,id:note.id||uid()});
    const {rows}=await this.write('CoachNotes',[{record,expected:note._originalUpdatedAt??note._revision}]);
    return rows[0];
  }
  async deleteNote(note){return this.saveNote({...note,deleted:true});}
  async loadFoods(){return (await this.page('FoodLibrary')).rows;}
  async loadExercises(){return (await this.page('ExerciseLibrary')).rows;}
  async saveExercise(exercise,options){return this.save('ExerciseLibrary',prepareExerciseSave(exercise),options);}
  async estimateExerciseWithGroq({name,kind,notes}){
    try{
      const result=await this.api('/v1/ai/exercise-estimate',{method:'POST',body:{name,kind,notes},timeoutMs:60000});
      const estimate=cleanExerciseEstimate(result);
      if(!estimate)throw Error('Kết quả ước tính bài tập không hợp lệ.');
      return estimate;
    }catch(e){
      const messages={
        400:'Kiểm tra tên, loại và ghi chú bài tập rồi thử lại.',
        403:'Chỉ tài khoản admin đã xác minh mới được ước tính qua Groq.',
        413:'Yêu cầu ước tính quá lớn. Hãy rút ngắn tên hoặc ghi chú bài tập.',
        429:'Groq đang giới hạn số lượt ước tính. Vui lòng thử lại sau.',
        503:'Tính năng ước tính qua Groq chưa sẵn sàng. Vui lòng thử lại sau.'
      };
      if(e.code==='unavailable')throw e;
      throw Object.assign(Error(messages[e.status]||'Không thể ước tính bài tập qua Groq. Vui lòng thử lại sau.'),{status:e.status,code:e.code});
    }
  }
  async estimateMealsWithGroq({prompt,images=[]}){
    try{
      const {text}=await this.api('/v1/ai/meal-estimate',{method:'POST',body:{prompt,images},timeoutMs:60000});
      if(typeof text!=='string'||!text.trim())throw Error('Kết quả ước tính trống.');
      return text;
    }catch(e){
      const messages={
        400:'Kiểm tra nội dung ước tính và ảnh đính kèm rồi thử lại.',
        403:'Chỉ tài khoản admin đã xác minh mới được ước tính qua Groq.',
        413:'Yêu cầu vượt giới hạn gói miễn phí của Groq. Hãy thử gửi ít ảnh hoặc ít món hơn.',
        429:'Groq đang giới hạn số lượt ước tính. Vui lòng thử lại sau.',
        503:'Tính năng ước tính qua Groq chưa sẵn sàng. Vui lòng thử lại sau.'
      };
      if(e.code==='unavailable')throw e;
      throw Object.assign(Error(messages[e.status]||'Không thể ước tính bữa ăn qua Groq. Vui lòng thử lại sau.'),{status:e.status,code:e.code});
    }
  }
  async seedFoods(){const now=new Date().toISOString();await this.write('FoodLibrary',DEFAULT_FOODS.map(f=>({record:cleanFood({...f,updated_at:now}),insertOnly:true})));return this.loadFoods();}
  async saveFood(food,{insertOnly=false}={}){const clean=cleanFood(food);await this.write('FoodLibrary',[{record:clean,expected:insertOnly?undefined:food._revision,insertOnly}]);}
  async savePhoto(photo){
    this.assertWritable();validatePhoto(photo);
    // The photo endpoint is immutable by ID: retrying after a lost response cannot duplicate it.
    const payload=clone(photo);
    for(let attempt=0;;attempt++){
      try{await this.api('/v1/photos',{method:'POST',body:{photo:payload},timeoutMs:20000});break;}
      catch(e){
        const transient=['unavailable','auth/network-request-failed'].includes(e.code)||[408,429,500,502,503,504,520,522,524].includes(e.status);
        if(!transient||attempt>=2){e.operation='photo';throw e;}
        await new Promise(resolve=>setTimeout(resolve,attempt===0?400:1000));this.check();
      }
    }
    try{await this.photos.savePhoto(payload);}catch{}// cache only; the API copy is the shared one
  }
  async getPhoto(id){
    this.check();
    if(this.readOnly)return validatePhoto(await this.api('/v1/photos/'+encodeURIComponent(id)));
    try{return await this.photos.getPhoto(id);}catch(e){if(e.code==='photo/expired')throw e;}
    const photo=validatePhoto(await this.api('/v1/photos/'+encodeURIComponent(id)));
    try{await this.photos.savePhoto(photo);}catch{}
    return photo;
  }
  scheduleLocalPhotoUpload(){
    if(this.ownerUid!==this.uid||typeof indexedDB==='undefined'||scheduledPhotoOwners.has(this.uid))return;
    scheduledPhotoOwners.add(this.uid);
    runWhenIdle(async()=>{
      try{this.check();await this.uploadLocalPhotos();}
      catch{scheduledPhotoOwners.delete(this.uid);}
    });
  }
  // Photos taken before cloud sync existed only live in this device's cache: upload them once.
  async uploadLocalPhotos(){
    this.assertWritable();
    if(this.ownerUid!==this.uid||this._uploading)return 0;this._uploading=true;
    try{
      const doneKey='gymbro.cf.uploaded.'+this.ownerUid;let done=[];try{done=JSON.parse(globalThis.localStorage?.getItem(doneKey)||'[]');}catch{}
      const seen=new Set(Array.isArray(done)?done:[]),previous=seen.size;let uploaded=0;
      for(const photo of await listLocalPhotos(this.photos.key+'/')){
        if(seen.has(photo.id)||photoExpired(photo))continue;
        try{await this.api('/v1/photos',{method:'POST',body:{photo}});seen.add(photo.id);uploaded++;}catch(e){if(e.code==='photo/expired')seen.add(photo.id);}
      }
      if(seen.size!==previous)try{globalThis.localStorage?.setItem(doneKey,JSON.stringify([...seen].slice(-200)));}catch{}
      return uploaded;
    }finally{this._uploading=false;}
  }
  async importBundle(bundle,onProgress=()=>{}){
    this.check();
    if(TABLES.some(t=>t!=='CoachNotes'&&bundle.data[t]?.length))this.assertWritable();
    let inserted=0,skipped=0,done=0;const total=TABLES.reduce((n,t)=>n+(bundle.data[t]||[]).length,0);
    for(const table of TABLES){const input=bundle.data[table]||[],eligible=this.copyableRows(table,input),ignored=input.length-eligible.length;
      if(ignored){done+=ignored;skipped+=ignored;onProgress({done,total,inserted,skipped});}
      const rows=eligible.map(r=>cleanRecord(table,r));
      for(let i=0;i<rows.length;i+=100){const r=await this.write(table,rows.slice(i,i+100).map(record=>({record,insertOnly:true})));inserted+=r.saved.length;skipped+=r.skipped.length;done+=Math.min(100,rows.length-i);onProgress({done,total,inserted,skipped});}}
    await this.load({force:true});return {inserted,skipped};
  }
  copyableRows(kind,rows){
    if(kind!=='CoachNotes')return rows;
    if(this.role!=='admin'&&!(this.isTrainer&&this.readOnly))return [];
    return rows.filter(r=>r.author_uid===this.uid);
  }
  // Migration helpers: keep IDs and replace older records; notes only fill missing IDs.
  async copyRows(kind,rows,onChunk=()=>{}){
    this.check();
    if(kind!=='CoachNotes')this.assertWritable(kind);
    const eligible=this.copyableRows(kind,rows),ignored=rows.length-eligible.length;
    let saved=0,skipped=ignored;
    if(ignored)onChunk(ignored);
    for(let i=0;i<eligible.length;i+=100){const r=await this.write(kind,eligible.slice(i,i+100).map(record=>({record,newerOnly:kind!=='CoachNotes',insertOnly:kind==='CoachNotes'})));saved+=r.saved.length;skipped+=r.skipped.length;onChunk(ignored+Math.min(i+100,eligible.length));}
    return {saved,skipped};
  }
  async reconcile(){return this.api('/v1/reconcile');}
  async registerDirectory(user){await this.api('/v1/admin/users',{method:'POST',body:{uid:user.uid,email:user.email||'',display_name:user.display_name||''}});}
  async listIds(kind){return (await this.page(kind)).rows.map(r=>({id:r.id,updated_at:r.updated_at,deleted:r.deleted}));}
}
