import test from 'node:test';
import assert from 'node:assert/strict';
import { env, token, workerFetch, ADMIN, NOW } from './worker-env.mjs';
import { CloudflareRepository } from '../src/data/cloudflare.js';
import { diffRows, KINDS } from '../src/data/migrate-cloudflare.js';
import { localMissingCount, transferLocalData } from '../src/data/sync.js';
import { shiftDate, today } from '../src/core/core.js';

const meal = (id, date, extra = {}) => ({ id, date, meal: 'lunch', food: 'Phở', portion: '1 tô', kcal: 500, protein: 30, carbs: 60, fat: 15, nutrition_source: 'estimate', created_at: 'c', updated_at: 'u-' + id, deleted: false, ...extra });
async function service(claims = {}) {
  const tok = await token(claims);
  return { sessionExpiresAt: Date.now() + 3600e3, auth: { currentUser: { uid: claims.sub || 'user-a', email: claims.email || 'a@example.com', emailVerified: true, getIdToken: async () => tok } } };
}
const repoFor = async (e, claims, target = null, opts = {}) => new CloudflareRepository(await service(claims), target, { apiBase: 'https://api.test/', fetchImpl: workerFetch(e), ...opts });

test('coach plan repository uses the authenticated dedicated route without owner overrides', async () => {
  const e = env(), fetch = workerFetch(e), requests = [];
  const repo = await repoFor(e, { sub: 'owner', email: ADMIN }, 'client', { fetchImpl: async (url, init) => {
    requests.push({ url, method: init.method, body: init.body && JSON.parse(init.body), authorization: init.headers.authorization });
    return fetch(url, init);
  } });
  const draft = { date: '2026-12-07', notes: 'Ghi chú riêng' };
  assert.deepEqual(await repo.saveCoachPlan({ ...draft, owner: 'client' }), { ok: true });
  assert.deepEqual(await repo.saveCoachPlan({ date: draft.date, notes: 'ignored', addOnly: true }), { ok: true, added: false });
  const sessions = await repo.loadCoachPlan();
  assert.deepEqual(sessions[0], { ...draft, day_type: '', workouts: [] });
  assert.deepEqual(await repo.saveCoachPlan({ date: draft.date, dayType: 'Vai tay' }), { ok: true });
  assert.deepEqual(requests.pop().body, { date: draft.date, day_type: 'Vai tay' });
  const authorization = 'Bearer ' + await repo.s.auth.currentUser.getIdToken();
  const url = 'https://api.test/v1/coach-plan';
  assert.deepEqual(requests, [
    { url, method: 'POST', body: draft, authorization },
    { url, method: 'POST', body: { date: draft.date, add_only: true }, authorization },
    { url, method: 'GET', body: undefined, authorization }
  ]);
  const guest = await repoFor(e, { sub: 'client' }, 'owner');
  await assert.rejects(() => guest.loadCoachPlan(), { code: 'forbidden', status: 403 });
  await assert.rejects(() => guest.saveCoachPlan(draft), { code: 'forbidden', status: 403 });
});

test('estimateMealsWithGroq posts the authenticated prompt and images and returns raw text', async () => {
  const s = await service({ sub: 'admin', email: ADMIN });
  const input = { prompt: 'Ước tính Món 1', images: ['data:image/jpeg;base64,AAAA'] };
  const text = ' Ước tính\n{"m":[]}\n';
  const requests = [];
  const repo = new CloudflareRepository(s, 'user-a', { apiBase: 'https://api.test', fetchImpl: async (url, init) => {
    requests.push({ url, init });
    return Response.json({ text, model: 'qwen/qwen3.8-27b' });
  } });
  assert.equal(await repo.estimateMealsWithGroq(input), text);
  assert.equal(requests.length, 1);
  const [{ url, init }] = requests;
  assert.equal(url, 'https://api.test/v1/ai/meal-estimate');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.authorization, 'Bearer ' + await s.auth.currentUser.getIdToken());
  assert.deepEqual(JSON.parse(init.body), input);
});

test('estimateMealsWithGroq reports Vietnamese errors for invalid, oversized, rate limited and failed requests', async () => {
  const s = await service();
  for (const [status, message] of [
    [400, /Kiểm tra nội dung/], [403, /admin đã xác minh/],
    [413, /giới hạn gói miễn phí.*ít ảnh.*ít món/], [429, /giới hạn số lượt/],
    [503, /chưa sẵn sàng/], [502, /Không thể ước tính/]
  ]) {
    const repo = new CloudflareRepository(s, null, { apiBase: 'https://api.test', fetchImpl: async () =>
      Response.json({ error: 'Internal error' }, { status })
    });
    await assert.rejects(() => repo.estimateMealsWithGroq({ prompt: 'Ước tính', images: [] }), { status, message });
  }
});

test('loads a recent window, pages older dates on demand and never sends other owners data', async () => {
  const e = env(), repo = await repoFor(e, {}, null, { windowDays: 10 });
  const recent = shiftDate(today(), -2), old = shiftDate(today(), -40);
  await repo.saveMany('WebMeals', [meal('new', recent), meal('old', old)]);
  await repo.saveMany('WebProfile', [{ id: 'p1', date: old, weight_kg: 80, kcal_target: 2000, created_at: 'c', updated_at: 'u', deleted: false }]);
  const coach = await repoFor(e, { sub: 'admin', email: ADMIN }, 'user-a');
  const oldNote = await coach.saveNote({ date: old, text: 'Nhận xét cũ' });
  const fresh = await repoFor(e, {}, null, { windowDays: 10 });
  const data = await fresh.load();
  assert.deepEqual(data.WebMeals.map(r => r.id), ['new'], 'window excludes old meals');
  assert.deepEqual(data.WebProfile.map(r => r.id), ['p1'], 'profile rows are always loaded');
  assert.deepEqual(data.CoachNotes.map(r => r.id), [oldNote.id], 'inbox contains notes outside the recent window');
  const wider = await fresh.ensureRange(shiftDate(today(), -60));
  assert.deepEqual(wider.WebMeals.map(r => r.id).sort(), ['new', 'old']);
  assert.deepEqual(wider.CoachNotes.map(r => r.id), [oldNote.id], 'loading older logs keeps the inbox intact');
  assert.equal(await fresh.ensureRange(shiftDate(today(), -50)), null, 'already covered → no request');
  const other = await repoFor(e, { sub: 'user-b', email: 'b@example.com' });
  assert.equal((await other.load()).WebMeals.length, 0);
  assert.equal((await other.load()).CoachNotes.length, 0);
});

test('save keeps optimistic revisions, polling picks up writes from another device', async () => {
  const e = env(), phone = await repoFor(e), laptop = await repoFor(e);
  const date = today();
  await phone.saveMany('WebMeals', [meal('m1', date)]);
  const seen = await laptop.load();
  const updates = [];
  const stop = laptop.subscribe((table, rows) => updates.push([table, rows.map(r => r.kcal)]), err => assert.fail(err));
  const row = (await phone.load()).WebMeals[0];
  assert.equal(await phone.save('WebMeals', { ...row, kcal: 650, updated_at: 'u2' }), true);
  await assert.rejects(() => laptop.save('WebMeals', { ...seen.WebMeals[0], kcal: 1, updated_at: 'u3' }), /thiết bị khác/);
  await laptop.poll().then(t => assert.deepEqual([...t], ['WebMeals']));
  assert.equal((await laptop.load()).WebMeals[0].kcal, 650);
  stop();
});

test('admin reads another owner; ordinary users cannot', async () => {
  const e = env(), a = await repoFor(e);
  await a.saveMany('WebMeals', [meal('m1', today())]);
  const admin = await repoFor(e, { sub: 'admin', email: ADMIN }, 'user-a');
  assert.deepEqual((await admin.load()).WebMeals.map(r => r.id), ['m1']);
  const client = await repoFor(e, { sub: 'user-b' }, 'user-a');
  await assert.rejects(() => client.load(), { code: 'forbidden' });
});

test('setOwnRole updates the cached role immediately after a successful change', async () => {
  const e = env(), repo = await repoFor(e);
  const second = new CloudflareRepository(repo.s, null, { apiBase: 'https://api.test', fetchImpl: workerFetch(e) });
  assert.equal(repo.role, 'client');
  assert.equal(repo.isTrainer, false);

  assert.deepEqual(await repo.setOwnRole('trainer'), { ok: true, role: 'trainer' });
  assert.equal(repo.role, 'trainer');
  assert.equal(repo.isTrainer, true);
  assert.equal(second.role, 'trainer');
  await assert.rejects(() => repo.setOwnRole('admin'), { status: 400 });
  assert.equal(repo.role, 'trainer');

  assert.deepEqual(await repo.setOwnRole('client'), { ok: true, role: 'client' });
  assert.equal(repo.role, 'client');
  assert.equal(repo.isTrainer, false);
  assert.equal(second.role, 'client');
});

test('role methods and the read-only trainer repository use the assigned owner', async () => {
  const e = env(), admin = await repoFor(e, { sub: 'admin', email: ADMIN }), client = await repoFor(e, { sub: 'client' }), trainer = await repoFor(e, { sub: 'trainer', name: 'Huấn luyện viên' });
  assert.equal((await client.registerOwner()).role, 'client');
  assert.equal((await admin.registerOwner()).role, 'admin');
  await trainer.registerOwner();
  assert.deepEqual(await admin.setRole(trainer.uid, 'trainer'), { ok: true });
  assert.equal((await trainer.registerOwner()).role, 'trainer');
  assert.equal(trainer.isTrainer, true);
  assert.equal(trainer.readOnly, false);
  assert.deepEqual(await admin.assignTrainer(client.uid, trainer.uid), { ok: true });
  assert.deepEqual(await trainer.listClients(), [{ uid: client.uid, email: 'a@example.com', display_name: '' }]);
  assert.deepEqual(await admin.listClients(), []);
  const users = await admin.listUsers();
  assert.equal(users.find(u => u.uid === trainer.uid).role, 'trainer');
  assert.equal(users.find(u => u.uid === client.uid).trainer_uid, trainer.uid);
  await client.save('WebMeals', meal('m1', today()));
  await client.save('Archive', { id: 'plan', date: '2020-01-01', type: 'diet_plan', payload: { meal: 'lunch' } });
  const photo = { id: 'p1', meal_id: 'm1', data_url: 'data:image/jpeg;base64,AAAA', created_at: new Date(NOW).toISOString() };
  await client.savePhoto(photo);

  const posts = [], kinds = [], fetch = workerFetch(e);
  const repo = new CloudflareRepository(trainer.s, client.uid, { apiBase: 'https://api.test', fetchImpl: (url, init) => {
    if (init.method === 'POST') posts.push(JSON.parse(init.body));
    const request = new URL(url);
    if (init.method === 'GET' && request.pathname === '/v1/records') kinds.push(request.searchParams.get('kind'));
    return fetch(url, init);
  } });
  assert.equal(repo.role, 'trainer');
  assert.equal(repo.readOnly, true);
  const first = [], second = [];
  const [data, shared] = await Promise.all([
    repo.load({ onProgress: value => first.push(value) }),
    repo.load({ onProgress: value => second.push(value) })
  ]);
  assert.deepEqual(data.WebMeals.map(r => r.id), ['m1']);
  assert.deepEqual(data.Archive.map(r => r.id), ['plan']);
  assert.deepEqual(kinds.sort(), ['Archive', 'CoachNotes', 'ExerciseLibrary', 'WebMeals', 'WebProfile', 'WebWorkouts']);
  assert.deepEqual(first, [1, 2, 3, 4, 5, 6].map(done => ({ done, total: 6 })));
  assert.deepEqual(second, first);
  assert.deepEqual(shared, data);
  assert.deepEqual(await repo.getPhoto('p1'), photo);
  for (const write of [
    () => repo.save('WebMeals', meal('x', today())),
    () => repo.saveMany('WebWorkouts', []),
    () => repo.saveFood({}),
    () => repo.saveExercise({}),
    () => repo.seedFoods(),
    () => repo.savePhoto(photo),
    () => repo.uploadLocalPhotos(),
    () => repo.copyRows('WebMeals', [meal('x', today())]),
    () => repo.importBundle({ data: { WebMeals: [meal('x', today())] } })
  ]) await assert.rejects(write, { code: 'forbidden', message: /chỉ có quyền xem/ });
  assert.deepEqual(posts, []);

  const date = '2099-03-04';
  const note = await repo.saveNote({ date, text: '  Tập đều  ', target_kind: 'WebMeals', target_id: 'm1' });
  assert.equal(note.text, 'Tập đều');
  assert.equal(note.author_uid, trainer.uid);
  assert.equal(note.author_name, 'Huấn luyện viên');
  assert.equal(note.deleted, false);
  assert.deepEqual(await client.listNotesForDate(date), [note]);
  assert.deepEqual(await repo.listNotes({ from: date, to: '2099-03-05' }), [note]);
  assert.deepEqual(await repo.listNotesForDate('2099-03-05'), []);
  const edited = await repo.saveNote({ ...note, text: 'Tập tiếp' });
  assert.equal(edited.id, note.id);
  assert.notEqual(edited._revision, note._revision);
  assert.equal((await repo.load()).CoachNotes[0].text, 'Tập tiếp');
  const deleted = await repo.deleteNote(edited);
  assert.equal(deleted.deleted, true);
  assert.deepEqual(await client.listNotesForDate(date), []);
  assert.equal(posts.length, 3);
  assert.ok(posts.every(p => p.owner === client.uid && p.kind === 'CoachNotes'));

  const adminRepo = new CloudflareRepository(admin.s, client.uid, { apiBase: 'https://api.test', fetchImpl: fetch });
  assert.equal(adminRepo.readOnly, false);
  assert.equal(await adminRepo.save('WebMeals', meal('admin-write', today())), true);
  assert.deepEqual(await admin.unassignTrainer(client.uid), { ok: true });
  assert.deepEqual(await trainer.listClients(), []);
  await assert.rejects(() => repo.getPhoto('p1'), { code: 'forbidden' });
  await assert.rejects(() => repo.saveNote({ date, text: 'Bị thu hồi' }), { code: 'forbidden' });
});

test('two trainers can access and coach a client until their own assignments are removed', async () => {
  const e = env(), admin = await repoFor(e, { sub: 'admin', email: ADMIN });
  const client = await repoFor(e, { sub: 'client' });
  const first = await repoFor(e, { sub: 'trainer-z' }, client.uid);
  const second = await repoFor(e, { sub: 'trainer-a' }, client.uid);
  const third = await repoFor(e, { sub: 'trainer-b' }, client.uid);
  await client.registerOwner();
  for (const trainer of [first, second, third]) await trainer.setOwnRole('trainer');

  await admin.assignTrainer(client.uid, first.uid);
  // Give the earlier assignment an older timestamp than the fixed Worker clock.
  e.DB.db.prepare('UPDATE trainer_clients SET created_at = ? WHERE client_uid = ? AND trainer_uid = ?').run(NOW - 1, client.uid, first.uid);
  await admin.assignTrainer(client.uid, second.uid);
  assert.deepEqual(await admin.assignTrainer(client.uid, first.uid), { ok: true });
  await assert.rejects(() => admin.assignTrainer(client.uid, third.uid), {
    status: 409, message: 'Học viên này đã có tối đa 2 huấn luyện viên.'
  });

  const clientRow = async () => {
    const rows = (await admin.listUsers()).filter(u => u.uid === client.uid);
    assert.equal(rows.length, 1);
    return rows[0];
  };
  const assigned = await clientRow();
  assert.deepEqual(assigned.trainer_uids, [first.uid, second.uid]);
  assert.equal(assigned.trainer_uid, first.uid);

  const date = today();
  await client.save('WebMeals', meal('shared-meal', date));
  for (const trainer of [first, second]) {
    assert.deepEqual((await trainer.listClients()).map(u => u.uid), [client.uid]);
    assert.deepEqual((await trainer.load()).WebMeals.map(r => r.id), ['shared-meal']);
    assert.equal((await trainer.saveNote({ date, text: 'Giữ nhịp tập.' })).author_uid, trainer.uid);
  }
  assert.deepEqual((await client.listNotesForDate(date)).map(n => n.author_uid).sort(), [second.uid, first.uid]);

  assert.deepEqual(await admin.unassignTrainer(client.uid, first.uid), { ok: true });
  assert.deepEqual(await first.listClients(), []);
  await assert.rejects(() => first.load({ force: true }), { status: 403 });
  await assert.rejects(() => first.saveNote({ date, text: 'Đã hủy phân công' }), { status: 403 });
  assert.equal((await second.saveNote({ date, text: 'Tiếp tục tập.' })).author_uid, second.uid);
  const remaining = await clientRow();
  assert.deepEqual(remaining.trainer_uids, [second.uid]);
  assert.equal(remaining.trainer_uid, second.uid);

  await admin.assignTrainer(client.uid, third.uid);
  assert.deepEqual(await admin.unassignTrainer(client.uid), { ok: true });
  const cleared = await clientRow();
  assert.deepEqual(cleared.trainer_uids, []);
  assert.equal(cleared.trainer_uid, '');
});

test('client sync receives notes but device transfer and bulk copy only write eligible records', async () => {
  const e = env(), admin = await repoFor(e, { sub: 'admin', email: ADMIN }, 'user-a');
  const posts = [], fetch = workerFetch(e);
  const client = await repoFor(e, {}, null, { fetchImpl: (url, init) => {
    if (init.method === 'POST') posts.push(JSON.parse(init.body));
    return fetch(url, init);
  } });
  assert.deepEqual((await client.load()).CoachNotes, []);
  const date = '2099-03-04';
  const note = await admin.saveNote({ date, text: 'Nhận xét' });
  assert.deepEqual([...await client.poll()], ['CoachNotes']);
  assert.deepEqual((await client.load()).CoachNotes, [note]);
  await assert.rejects(() => client.saveNote({ ...note, text: 'Sửa trái quyền' }), { code: 'forbidden' });
  const otherNote = { ...note, id: 'cached-other' };
  const localData = { WebMeals: [meal('device-meal', today())], CoachNotes: [note, otherNote] };
  assert.equal(localMissingCount(localData, await client.load()), 1);
  const local = { load: async () => localData, loadFoods: async () => [] };
  assert.deepEqual(await transferLocalData(local, client), { inserted: 1, skipped: 2 });
  assert.deepEqual(await client.copyRows('CoachNotes', [{ ...otherNote, author_uid: client.uid }]), { saved: 0, skipped: 1 });
  assert.deepEqual(await admin.copyRows('CoachNotes', [{ ...otherNote, author_uid: 'another-admin' }]), { saved: 0, skipped: 1 });
  assert.deepEqual(posts.filter(p => p.kind).map(p => p.kind), ['WebMeals']);
  assert.equal(KINDS.includes('CoachNotes'), false);
});

test('automatic legacy photo upload runs at idle once per owner across loads',async()=>{
  const original=globalThis.indexedDB,idle=globalThis.requestIdleCallback,scheduled=[];
  globalThis.indexedDB={};
  globalThis.requestIdleCallback=callback=>scheduled.push(callback);
  try{
    const e=env(),claims={sub:'idle-photo-owner'};
    const first=await repoFor(e,claims),replacement=await repoFor(e,claims);
    let uploads=0;
    first.uploadLocalPhotos=async()=>{uploads++;};
    replacement.uploadLocalPhotos=async()=>{uploads++;};
    await first.load();
    await replacement.load();
    assert.equal(uploads,0);
    assert.equal(scheduled.length,1);
    await scheduled.shift()();
    assert.equal(uploads,1);
    await replacement.load({force:true});
    assert.equal(scheduled.length,0);
  }finally{globalThis.indexedDB=original;globalThis.requestIdleCallback=idle;}
});

test('food library seeds once and import is insert-only', async () => {
  const e = env(), repo = await repoFor(e);
  const seeded = await repo.seedFoods(); assert.ok(seeded.length >= 5);
  assert.equal((await repo.seedFoods()).length, seeded.length);
  const r = await repo.importBundle({ data: { WebMeals: [meal('i1', today()), meal('i1b', today())], WebWorkouts: [], WebProfile: [], Archive: [] } });
  assert.deepEqual(r, { inserted: 2, skipped: 0 });
  assert.deepEqual(await repo.importBundle({ data: { WebMeals: [meal('i1', today(), { kcal: 1 })], WebWorkouts: [], WebProfile: [], Archive: [] } }), { inserted: 0, skipped: 1 });
});

test('migration diff names missing, changed and extra IDs', () => {
  assert.deepEqual(diffRows([{ id: 'a', updated_at: '1' }, { id: 'b', updated_at: '2' }], [{ id: 'b', updated_at: '3' }, { id: 'c', updated_at: '1' }]), { missing: ['a'], changed: ['b'], extra: ['c'] });
});

test('a photo saved on one device opens on another through the API', async () => {
  const e = env(), phone = await repoFor(e), laptop = await repoFor(e);
  const photo = { id: 'ph1', meal_id: 'm1', data_url: 'data:image/jpeg;base64,AAAA', created_at: new Date().toISOString() };
  await phone.savePhoto(photo);
  assert.deepEqual(await laptop.getPhoto('ph1'), photo);
  await assert.rejects(() => laptop.getPhoto('missing'), e => e.code === 'photo/not-found');
});

test('photo upload retries a lost acknowledgement with the same ID, storing only one full-size photo',async()=>{
  const e=env(),s=await service(),photo={id:'retry-photo',meal_id:'m1',created_at:'2026-10-31T10:00:00Z',data_url:'data:image/jpeg;base64,'+'A'.repeat(320000)};
  const fetchWorker=workerFetch(e),sent=[];
  const repo=new CloudflareRepository(s,null,{apiBase:'https://api.test',fetchImpl:async(url,init)=>{
    const body=JSON.parse(init.body);sent.push(body.photo);
    const result=await fetchWorker(url,init);
    if(sent.length===1)throw new TypeError('Connection lost after upload');
    return result;
  }});
  await repo.savePhoto(photo);
  assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1]);
  assert.equal(e.DB.db.prepare('SELECT count(*) n FROM photos').get().n,1);
  const loaded=await fetchWorker('https://api.test/v1/photos/retry-photo',{headers:{authorization:'Bearer '+await s.auth.currentUser.getIdToken()}});
  assert.deepEqual(await loaded.json(),photo);
});

test('photo upload retries temporary service failures but never retries denied permissions',async()=>{
  const photo={id:'service-photo',meal_id:'m1',created_at:'2026-10-31T10:00:00Z',data_url:'data:image/jpeg;base64,AAAA'};
  for(const status of [503,403]){
    let attempts=0;
    const repo=new CloudflareRepository(await service(),null,{apiBase:'https://api.test',fetchImpl:async()=>{
      attempts++;return new Response(JSON.stringify({error:'Test service failure'}),{status:status===503&&attempts>1?200:status,headers:{'content-type':'application/json'}});
    }});
    if(status===503){await repo.savePhoto(photo);assert.equal(attempts,2);}
    else{await assert.rejects(()=>repo.savePhoto(photo),e=>e.status===403&&e.operation==='photo');assert.equal(attempts,1);}
  }
});

const never=()=>new Promise(()=>{});
const emptyPage=()=>new Response(JSON.stringify({rows:[],seq:0,next_cursor:''}));

test('API deadline bounds a stalled fetch and aborts it even if fetch ignores the signal',{timeout:1000},async()=>{
  let signal;
  const repo=await repoFor(env(),{},null,{timeoutMs:15,fetchImpl:(_url,init)=>{signal=init.signal;return never();}});
  await assert.rejects(()=>repo.api('/v1/records'),e=>e.code==='unavailable');
  assert.equal(signal.aborted,true);
});

test('API deadline includes token refresh; late tokens do not send a timed-out request',{timeout:1000},async()=>{
  let release,calls=0;
  const repo=await repoFor(env(),{},null,{timeoutMs:15,fetchImpl:async()=>{calls++;return emptyPage();}});
  repo.s.auth.currentUser.getIdToken=()=>new Promise(resolve=>{release=resolve;});
  await assert.rejects(()=>repo.api('/v1/records'),e=>e.code==='unavailable');
  release('late-token');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,0);
  repo.s.auth.currentUser.getIdToken=async()=> 'fresh-token';
  assert.deepEqual((await repo.load()).WebMeals,[]);
});

test('load releases its shared task after a stalled fetch or token refresh',{timeout:1000},async()=>{
  for(const stall of ['fetch','token']){
    const repo=await repoFor(env(),{},null,{timeoutMs:15,fetchImpl:stall==='fetch'?never:async()=>emptyPage()});
    if(stall==='token')repo.s.auth.currentUser.getIdToken=never;
    const first=repo.load(),second=repo.load();
    await Promise.all([first,second].map(task=>assert.rejects(task,e=>e.code==='unavailable')));
    assert.equal(repo._loadTask,null);
    repo.fetchImpl=async()=>emptyPage();repo.s.auth.currentUser.getIdToken=async()=> 'fresh-token';
    assert.deepEqual((await repo.load()).WebMeals,[]);
    assert.equal(repo._loadTask,null);
  }
});

test('API deadline covers response bodies, write defaults and explicit overrides',{timeout:1000},async()=>{
  const repo=await repoFor(env(),{},null,{timeoutMs:1000,writeTimeoutMs:15,fetchImpl:async()=>({ok:true,json:never})});
  await assert.rejects(()=>repo.api('/v1/records',{method:'POST',body:{}}),e=>e.code==='unavailable');
  await assert.rejects(()=>repo.api('/v1/records',{timeoutMs:15}),e=>e.code==='unavailable');
});

test('a hung poll reports timeout and a restarted subscription can poll again',{timeout:1000},async()=>{
  const repo=await repoFor(env(),{},null,{timeoutMs:15,pollMs:5,fetchImpl:async()=>emptyPage()});
  await repo.load();repo.fetchImpl=never;
  let stop;
  try{
    const error=await new Promise(resolve=>{stop=repo.subscribe(()=>assert.fail('stalled poll emitted rows'),resolve);});
    assert.equal(error.code,'unavailable');stop();
    repo.fetchImpl=async()=>new Response(JSON.stringify({changes:[{kind:'WebMeals',row:meal('after-sleep',today())}],seq:1,more:false}));
    const rows=await new Promise((resolve,reject)=>{stop=repo.subscribe((table,rows)=>resolve(rows),reject);});
    assert.equal(rows[0].id,'after-sleep');
  }finally{stop?.();}
});

test('token refresh network failures become the Vietnamese unavailable error',{timeout:1000},async()=>{
  const repo=await repoFor(env(),{},null,{timeoutMs:1000,fetchImpl:async()=>emptyPage()});
  repo.s.auth.currentUser.getIdToken=async()=>{throw Object.assign(Error('Firebase: Error (auth/network-request-failed).'),{code:'auth/network-request-failed'});};
  await assert.rejects(()=>repo.api('/v1/records'),e=>e.code==='unavailable'&&!/Firebase/.test(e.message));
});

test('a forced reload keeps months already paged in',async()=>{
  const froms=[];
  const repo=await repoFor(env(),{},null,{fetchImpl:async url=>{const f=new URL(url).searchParams.get('from');if(f)froms.push(f);return emptyPage();}});
  await repo.load();repo.loadedFrom='2020-01-01';froms.length=0;
  await repo.load({force:true});
  assert.ok(froms.length>0);assert.ok(froms.every(f=>f==='2020-01-01'));
});

test('estimateExerciseWithGroq sends a text-only request and returns the validated fields', async () => {
  const s = await service({ sub: 'admin', email: ADMIN });
  const input = { name: 'Pogo hops', kind: 'bodyweight', notes: 'Nhẹ' };
  const estimate = { kind: 'bodyweight', group: 'calisthenics', met: 4.5, minutes_per_set: 2, note: 'Mức nhẹ' };
  const repo = new CloudflareRepository(s, 'user-a', { apiBase: 'https://api.test', fetchImpl: async (url, init) => {
    assert.equal(url, 'https://api.test/v1/ai/exercise-estimate');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.authorization, 'Bearer ' + await s.auth.currentUser.getIdToken());
    assert.deepEqual(JSON.parse(init.body), input);
    return Response.json({ ...estimate, extra: 1 });
  } });
  assert.deepEqual(await repo.estimateExerciseWithGroq(input), estimate);
});

test('exercise estimates report Vietnamese errors for rejected requests and invalid responses', async () => {
  const s = await service();
  for (const [status, message] of [
    [400, /Kiểm tra tên/], [403, /admin đã xác minh/], [413, /rút ngắn/],
    [429, /giới hạn số lượt/], [503, /chưa sẵn sàng/], [502, /Không thể ước tính/], [200, /Không thể ước tính/]
  ]) {
    const repo = new CloudflareRepository(s, null, { apiBase: 'https://api.test', fetchImpl: async () =>
      Response.json({ error: 'Internal error' }, { status })
    });
    await assert.rejects(() => repo.estimateExerciseWithGroq({ name: 'Pogo hops' }), message);
  }
});

test('exercise library loads, polls, imports and saves with per-owner revisions', async () => {
  const e = env(), phone = await repoFor(e), laptop = await repoFor(e);
  const exercise = { id: 'mini-stepper', name: 'Mini stepper', aliases: ['Step máy'], kind: 'cardio',
    group: 'cardio', met: 5, source: 'manual', stray: true };
  assert.deepEqual((await phone.load()).ExerciseLibrary, []);
  await phone.saveExercise(exercise);
  const [initial] = await phone.loadExercises();
  assert.equal(initial.minutes_per_set, '');
  assert.equal(initial.stray, undefined);
  assert.deepEqual((await phone.load()).ExerciseLibrary, [initial]);
  assert.deepEqual((await laptop.load()).ExerciseLibrary, [initial]);
  await phone.saveExercise({ ...initial, met: 5.5 });
  await assert.rejects(() => laptop.saveExercise({ ...initial, met: 1 }), /thiết bị khác/);
  assert.deepEqual([...await laptop.poll()], ['ExerciseLibrary']);
  assert.equal((await laptop.loadAll()).ExerciseLibrary[0].met, 5.5);
  const other = await repoFor(e, { sub: 'user-b' });
  assert.deepEqual((await other.load()).ExerciseLibrary, []);
  assert.deepEqual(await other.importBundle({ data: { ExerciseLibrary: [initial] } }), { inserted: 1, skipped: 0 });
  assert.deepEqual(await other.loadExercises(), [initial]);
});
