export const TIMEZONE = 'Asia/Ho_Chi_Minh';
export const SCHEMAS = {
  WebMeals: ['id','date','meal','food','portion','kcal','protein','carbs','fat','nutrition_source','skipped','notes','created_at','updated_at','deleted'],
  WebWorkouts: ['id','date','exercise','kind','sets_json','duration_min','notes','created_at','updated_at','deleted'],
  WebProfile: ['id','date','weight_kg','kcal_target','protein_target','notes','created_at','updated_at','deleted'],
  CoachNotes: ['id','date','text','target_kind','target_id','author_uid','author_name','created_at','updated_at','deleted'],
  ExerciseLibrary: ['id','name','aliases','kind','group','met','minutes_per_set','source','source_note','updated_at']
};
export const MEALS = { breakfast:'Bữa sáng', lunch:'Bữa trưa', dinner:'Bữa tối', snack:'Bữa phụ' };
export const KINDS = { strength:'Tạ ngoài', assisted:'Có trợ lực', bodyweight:'Trọng lượng cơ thể', cardio:'Cardio', rest:'Ngày nghỉ' };
export const EXERCISES = ['Kneeling easy chin-up','Lat pulldown','Reverse grip lat pulldown','Seated cable row','Incline bench press','Chest press','Machine chest fly','Reverse pec deck fly','Hex press','Incline hex press','Standing high-to-low chest fly','Dumbbell shoulder press','Cable shoulder press','Cable face pull','Lateral raise','Biceps curl','Cable biceps curl','Triceps pushdown','Leg press','Leg curl','Leg extension','Squat','Đi bộ','Đạp xe','Bắn cung','Roman chair (lưng dưới)','Cable crunch','Leg raise'];
export const uid = () => globalThis.crypto.randomUUID();
export const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function isValidLogDate(date) {
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
  const parsed=new Date(date+'T12:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date;
}
export const canUseCoachPlan = user => user?.emailVerified === true && user.email === 'tongquangtran@gmail.com';
export function shiftDate(date, days) { const d=new Date(date+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10); }
export function dateLabel(date, long=false) { return new Intl.DateTimeFormat('vi-VN',{day:'numeric',month:long?'long':'2-digit',...(long?{weekday:'long',year:'numeric'}:{}) ,timeZone:'UTC'}).format(new Date(date+'T12:00:00Z')); }
export const num = v => v === '' || v == null || typeof v === 'boolean' ? null : Number.isFinite(Number(v)) ? Number(v) : null;
export const active = rows => rows.filter(r=>r.deleted !== true && String(r.deleted).toLowerCase()!=='true');
export function setsOf(row) { try { const s=JSON.parse(row.sets_json||'[]'); return Array.isArray(s)?s.filter(x=>x&&typeof x==='object'):[]; } catch { return []; } }
export const norm = s => String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/[^a-z0-9]+/g,' ').trim();
const EXERCISE_ALIASES=new Map([
  ['pec deck','Machine chest fly'],
  ['pec deck fly','Machine chest fly'],
  ['reverse pec deck','Reverse pec deck fly'],
  ['reverse fly','Reverse pec deck fly'],
  ['squeeze press','Hex press'],
  ['ep nguc giua','Hex press'],
  ['incline squeeze press','Incline hex press'],
  ['cable fly','Standing high-to-low chest fly'],
  ['high to low cable fly','Standing high-to-low chest fly']
]);
// Preserve the parser's existing write-time aliases. Use the broader key for display and lookup.
export const exerciseName=name=>EXERCISE_ALIASES.get(norm(name))??name;
const compactExerciseKey=name=>norm(name).replace(/(?:flyes|flys|flye|flies)\b/g,'fly').replace(/ /g,'');
const EXERCISE_KEY_ALIASES=new Map([...EXERCISE_ALIASES,
  ['pull down','Lat pulldown'],['steep walking','Đi bộ'],['shoulder cable face pull','Cable face pull']]
  .map(([alias,name])=>[compactExerciseKey(alias),compactExerciseKey(name)]));
export function exerciseKey(name){
  const key=compactExerciseKey(name);
  return EXERCISE_KEY_ALIASES.get(key)??key;
}
export const sameExercise = (a,b) => exerciseKey(a)===exerciseKey(b);
export const EXERCISE_KINDS = Object.keys(KINDS).filter(kind=>kind!=='rest');
export const EXERCISE_GROUPS = ['lower_compound_heavy','lower_compound','upper_compound','upper_press','upper_pull','lower_isolation','upper_isolation','calisthenics','machine_general','strength_general','cardio'];
export const validExerciseGroup = (kind,group) => EXERCISE_KINDS.includes(kind)&&EXERCISE_GROUPS.includes(group)&&(kind==='cardio')===(group==='cardio');

function validateExerciseRecord(r){
  const validName=value=>typeof value==='string'&&value.length<=120&&Boolean(exerciseKey(value));
  if(typeof r.id!=='string'||!/^[-a-zA-Z0-9_]{1,128}$/.test(r.id))throw Error('ID bài tập không hợp lệ.');
  if(!validName(r.name)||!Array.isArray(r.aliases)||r.aliases.length>20||!r.aliases.every(validName))throw Error('Tên bài tập hoặc tên khác không hợp lệ.');
  if(!validExerciseGroup(r.kind,r.group))throw Error('Loại hoặc nhóm bài tập không hợp lệ.');
  if(typeof r.met!=='number'||!Number.isFinite(r.met)||r.met<1||r.met>20)throw Error('MET phải từ 1 đến 20.');
  const minutes=r.minutes_per_set;
  if(r.kind==='cardio'?minutes!=='':typeof minutes!=='number'||!Number.isFinite(minutes)||minutes<0.5||minutes>6)throw Error('Số phút mỗi set không hợp lệ.');
  if(!['groq','manual'].includes(r.source)||typeof r.source_note!=='string'||r.source_note.length>500)throw Error('Nguồn ước tính bài tập không hợp lệ.');
  if(typeof r.updated_at!=='string'||!Number.isFinite(Date.parse(r.updated_at)))throw Error('Thời gian cập nhật bài tập không hợp lệ.');
  return r;
}
export function nutrition(rows) {
  const entries=active(rows).filter(r=>String(r.skipped).toLowerCase()!=='true');
  const sum = field => entries.reduce((s,r)=>s+(num(r[field])??0),0);
  return {kcal:sum('kcal'),protein:sum('protein'),carbs:sum('carbs'),fat:sum('fat'),count:entries.length,knownKcal:entries.filter(r=>num(r.kcal)!==null).length,knownProtein:entries.filter(r=>num(r.protein)!==null).length};
}
export function workoutSummary(rows) {
  const entries=active(rows).filter(r=>r.kind!=='rest');
  return {sessions:new Set(entries.map(r=>r.date)).size,sets:entries.reduce((s,r)=>s+setsOf(r).length,0),minutes:entries.reduce((s,r)=>s+(num(r.duration_min)??0),0),externalVolume:entries.filter(r=>r.kind==='strength').reduce((s,r)=>s+setsOf(r).reduce((t,x)=>t+(num(x.weight_kg)??0)*(num(x.reps)??0),0),0)};
}
export function latestProfile(rows,date=today()) { return active(rows).filter(r=>r.date<=date).sort((a,b)=>b.date.localeCompare(a.date)||String(b.updated_at).localeCompare(String(a.updated_at)))[0]||{}; }
export function validateRecord(table,r) {
  if(!SCHEMAS[table]) throw Error('Loại dữ liệu không hợp lệ.');
  if(table==='ExerciseLibrary')return validateExerciseRecord(r);
  if(!r.id || !isValidLogDate(r.date)) throw Error('Ngày ghi nhận không hợp lệ.');
  const nonneg = (v,label,max=100000) => { if(v!==''&&v!=null&&(num(v)===null||num(v)<0||num(v)>max)) throw Error(label+' không hợp lệ.'); };
  if(table==='WebMeals') {
    if(!MEALS[r.meal]) throw Error('Hãy chọn bữa ăn.');
    if(!r.skipped && !String(r.food||'').trim()) throw Error('Hãy nhập tên món ăn.');
    ['kcal','protein','carbs','fat'].forEach(k=>nonneg(r[k],k));
    if(!r.skipped && ['kcal','protein','carbs','fat'].some(k=>num(r[k])!==null)&&!['manual','label','estimate'].includes(r.nutrition_source)) throw Error('Hãy chọn nguồn thông tin dinh dưỡng.');
  }
  if(table==='WebWorkouts') {
    if(!KINDS[r.kind]) throw Error('Loại bài tập không hợp lệ.');
    if(r.kind!=='rest'&&!String(r.exercise||'').trim()) throw Error('Hãy nhập tên bài tập.');
    if(['strength','assisted','bodyweight'].includes(r.kind)) {
      const sets=setsOf(r); if(!sets.length||sets.length>50) throw Error('Cần từ 1 đến 50 set tập.');
      sets.forEach(s=>{ if(!Number.isInteger(num(s.reps))||num(s.reps)<1||num(s.reps)>1000) throw Error('Reps phải là số nguyên từ 1 đến 1000.'); if(r.kind!=='bodyweight'&&num(s.weight_kg)===null) throw Error('Hãy nhập kg cho từng set.'); nonneg(s.weight_kg,'Số kg',2000); });
    }
    if(r.kind==='cardio'&&(num(r.duration_min)===null||num(r.duration_min)<=0||num(r.duration_min)>1440)) throw Error('Thời lượng cardio phải lớn hơn 0 và tối đa 1440 phút.');
  }
  if(table==='WebProfile') { if(num(r.weight_kg)===null||num(r.weight_kg)<=0) throw Error('Cân nặng phải lớn hơn 0.'); nonneg(r.weight_kg,'Cân nặng',500); ['kcal_target','protein_target'].forEach(k=>nonneg(r[k],k)); }
  if(table==='CoachNotes'){
    const length=typeof r.text==='string'?r.text.trim().length:0;
    if(length<1||length>2000)throw Error('Nội dung nhận xét phải có từ 1 đến 2.000 ký tự.');
    if(!['','WebMeals','WebWorkouts'].includes(r.target_kind)||typeof r.target_id!=='string'||Boolean(r.target_id)!==Boolean(r.target_kind))throw Error('Mục được nhận xét không hợp lệ.');
  }
  if(table==='WebMeals'&&r.photo_ids!==undefined&&(!Array.isArray(r.photo_ids)||r.photo_ids.length>3||r.photo_ids.some(id=>typeof id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(id))))throw Error('Tối đa 3 ảnh hợp lệ cho mỗi món.');
  if(table==='WebWorkouts'){nonneg(r.kcal_burned_est,'Kcal tiêu hao',15000);nonneg(r.duration_min,'Thời lượng',1440);}
  return r;
}
export function serialize(table, record) { return SCHEMAS[table].map(k=>record[k]??''); }
export function deserialize(table, values) { return Object.fromEntries(SCHEMAS[table].map((key,i)=>[key,values[i]??''])); }
export function emptyData() { return Object.fromEntries(Object.keys(SCHEMAS).map(k=>[k,[]])); }
export function demoData() {
  const data=emptyData(), end=today();
  for(let i=27;i>=0;i--) {
    const date=shiftDate(end,-i), base={date,created_at:date+'T05:00:00Z',updated_at:date+'T05:00:00Z',deleted:false};
    for(const [meal,food,kcal,protein] of [['breakfast','Bánh mì trứng & sữa đậu nành',420,23],['lunch','Bún gạo lứt, đậu hũ & rau',560,27],['dinner','Cơm, nấm & đậu hũ kho',520,29],['snack','Sữa chua & edamame',250,19]]) data.WebMeals.push({...base,id:uid(),meal,food,portion:'1 phần',kcal:kcal+(i%3)*20,protein,carbs:55,fat:12,nutrition_source:'estimate',skipped:false,notes:'Dữ liệu minh họa'});
    if(i%2===0) {
      data.WebWorkouts.push({...base,id:uid(),exercise:EXERCISES[0],kind:'assisted',sets_json:JSON.stringify(Array.from({length:3},()=>({weight_kg:i>14?32:i>6?29.5:27.2,reps:12}))),duration_min:'',notes:'Dữ liệu minh họa'});
      data.WebWorkouts.push({...base,id:uid(),exercise:'Seated cable row',kind:'strength',sets_json:JSON.stringify(Array.from({length:3},()=>({weight_kg:35+Math.floor((27-i)/8)*5,reps:12}))),notes:'Dữ liệu minh họa'});
    }
    if(i%7===0) data.WebProfile.push({...base,id:uid(),weight_kg:84.5-(27-i)*0.025,kcal_target:2100,protein_target:120,notes:'Dữ liệu minh họa'});
  }
  return data;
}

export class LocalRepository {
  constructor(storage,key='gymbro.v1.local') { this.storage=storage; this.key=key; }
  read() { const raw=this.storage.getItem(this.key); if(!raw)return null; let d; try{ d=JSON.parse(raw); }catch{throw Error('Dữ liệu trên thiết bị bị lỗi. Hãy xuất bản sao trước khi xử lý.');} if(!d||Object.keys(SCHEMAS).some(t=>!Array.isArray(d[t])&&!(d[t]===undefined&&['CoachNotes','ExerciseLibrary'].includes(t))))throw Error('Cấu trúc dữ liệu lưu trên thiết bị không hợp lệ.'); d.CoachNotes??=[];d.ExerciseLibrary??=[];return d; }
  async load() { return this.read()??emptyData(); }
  async loadExercises(){return (await this.load()).ExerciseLibrary.map(r=>({...r,_revision:r.updated_at}));}
  async saveExercise(exercise){
    return this.save('ExerciseLibrary',prepareExerciseSave(exercise));
  }
  async save(table,record){return this.saveMany(table,[record]);}
  async saveMany(table,records){
    const d=this.read()??emptyData();
    for(const r of records){
      const clean=table==='ExerciseLibrary'?cleanExerciseRecord(r):{...r};
      validateRecord(table,clean);
      const i=d[table].findIndex(x=>x.id===clean.id),expected=r._originalUpdatedAt??r._revision;
      if(expected&&(i>=0?d[table][i].updated_at!==expected:table==='ExerciseLibrary'))throw Error('Mục này đã thay đổi. Làm mới trước khi sửa.');
      delete clean._revision;delete clean._originalUpdatedAt;
      if(i<0)d[table].push(clean);else d[table][i]=clean;
    }
    try{this.storage.setItem(this.key,JSON.stringify(d));}catch{throw Error('Không lưu được trên thiết bị. Có thể bộ nhớ đã đầy hoặc bị chặn.');}
  }
}

export function cleanExerciseRecord(r){
  const clean=Object.fromEntries(SCHEMAS.ExerciseLibrary.filter(key=>r[key]!=null).map(key=>[key,r[key]]));
  if(typeof clean.name==='string')clean.name=clean.name.trim();
  if(typeof clean.source_note==='string')clean.source_note=clean.source_note.trim();
  clean.aliases??=[];
  if(Array.isArray(clean.aliases))clean.aliases=clean.aliases.map(alias=>typeof alias==='string'?alias.trim():alias);
  clean.source_note??='';
  if(clean.kind==='cardio')clean.minutes_per_set='';
  return clean;
}

export function prepareExerciseSave(exercise){
  const now=Date.now(),previous=Date.parse(exercise._originalUpdatedAt??exercise._revision??exercise.updated_at);
  const updated_at=new Date(Number.isFinite(previous)?Math.max(now,previous+1):now).toISOString();
  return {...exercise,id:exercise.id||uid(),updated_at};
}
