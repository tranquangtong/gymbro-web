import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { env, call, token, otherKeys, fetchImpl, ADMIN, ORIGIN, NOW, T } from './worker-env.mjs';
import { fingerprint } from '../src/core/reconcile.js';
import { JWKS_URL, resetKeyCache } from '../worker/src/auth.js';
import { handle } from '../worker/src/index.js';

const meal = (id, date, extra = {}) => ({ id, date, meal: 'lunch', food: 'Phở bò', portion: '1 tô', kcal: 500, protein: 30, carbs: 60, fat: 15, nutrition_source: 'estimate', created_at: date + 'T05:00:00Z', updated_at: date + 'T05:00:00Z', deleted: false, ...extra });

const estimatePath = '/v1/ai/meal-estimate';
const estimatePrompt = 'Ước tính Món 1 và Món 2.\n';
const estimateImage = 'data:image/jpeg;base64,AAAA';

test('meal estimates require a Firebase token and verified admin email', async () => {
  const e = { ...env(), GROQ_API_KEY: 'test-key' }, body = { prompt: estimatePrompt, images: [] };
  const admin = await token({ email: ADMIN });
  const malformed = admin.slice(0, admin.lastIndexOf('.') + 1) + '!';
  for (const tok of [undefined, malformed, await token(), await token({ email: ADMIN, email_verified: false })]) {
    assertForbidden(await call(e, 'POST', estimatePath, { tok, body }));
  }
});

test('meal estimates reject invalid prompts and image lists with 400', async () => {
  const e = { ...env(), GROQ_API_KEY: 'test-key' }, tok = await token({ email: ADMIN });
  const prefix = 'data:image/png;base64,';
  const oversizedImage = prefix + 'A'.repeat(8 * 1024 * 1024);
  for (const body of [
    {}, { prompt: ' ', images: [] }, { prompt: 1, images: [] }, { prompt: 'a'.repeat(30_001), images: [] },
    { prompt: estimatePrompt }, { prompt: estimatePrompt, images: 'none' },
    ...[
      Array(4).fill(estimateImage), [42], ['https://example.com/photo.jpg'], ['data:image/gif;base64,AAAA'],
      [prefix + 'AA$='], [prefix + 'AAA=='], [oversizedImage, oversizedImage.slice(0, 7 * 1024 * 1024 + prefix.length)],
      [oversizedImage, oversizedImage]
    ].map(images => ({ prompt: estimatePrompt, images }))
  ]) {
    assert.equal((await call(e, 'POST', estimatePath, { tok, body })).status, 400);
  }
});

test('meal estimates return 503 if the Groq key is missing', async () => {
  const result = await call(env(), 'POST', estimatePath, { tok: await token({ email: ADMIN }), body: { prompt: estimatePrompt, images: [] } });
  assert.equal(result.status, 503);
  assert.match(result.body.error, /chưa cấu hình khóa API Groq/);
});

async function estimateWithGroq(groqFetch, config = {}, images = []) {
  const tok = await token({ email: ADMIN });
  const request = new Request('https://api.test' + estimatePath, {
    method: 'POST', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: estimatePrompt, images })
  });
  return handle(request, { ...env(), GROQ_API_KEY: 'test-key', ...config }, {
    fetchImpl: (url, init) => url === JWKS_URL ? fetchImpl(url) : groqFetch(url, init), now: NOW
  });
}

test('meal estimates send the exact prompt and ordered images to Groq and return its raw text', async () => {
  const text = ' Ước tính\n{"m":[]}\n';
  const images = [estimateImage, 'data:image/png;base64,YQ==', 'data:image/webp;base64,YWI='];
  for (const [GROQ_MODEL, GROQ_MAX_TOKENS, maxTokens] of [[undefined, undefined, 900], ['custom-vision', '750', 750]]) {
    const model = GROQ_MODEL || 'qwen/qwen3.8-27b';
    const sentImages = GROQ_MODEL ? [] : images;
    const requests = [];
    const res = await estimateWithGroq((url, init) => {
      requests.push({ url, init });
      return Response.json({ choices: [{ message: { content: text } }] });
    }, { GROQ_MODEL, GROQ_MAX_TOKENS }, sentImages);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { text, model });
    assert.equal(requests.length, 1);
    const [{ url, init }] = requests;
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'manual');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test-key');
    assert.deepEqual(JSON.parse(init.body), { model, temperature: 0.2, max_tokens: maxTokens, reasoning_effort: 'none', messages: [{ role: 'user', content: [
      { type: 'text', text: estimatePrompt }, ...sentImages.map(url => ({ type: 'image_url', image_url: { url } }))
    ] }] });
  }
});

test('meal estimates return 502 for Groq 3xx responses', async () => {
  for (const status of [302, 304]) {
    const response = await estimateWithGroq(() => new Response(null, {
      status, headers: status === 302 ? { location: 'https://redirect.test/' } : undefined
    }));
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /chưa trả được kết quả/);
  }
});

test('meal estimates pass through Groq size and rate limits and redact upstream diagnostics', async t => {
  const log = t.mock.method(console, 'log', () => {});
  for (const [groqFetch, status, message] of [
    [() => Response.json({ error: { message: `Request too large: test-key ${estimatePrompt}` } }, { status: 413 }), 413, /giới hạn gói miễn phí.*ít ảnh.*ít món/],
    [() => new Response('upstream echoed test-key', { status: 429 }), 429, /giới hạn số lượt/],
    [() => new Response('upstream echoed test-key', { status: 401 }), 502, /chưa trả được kết quả/],
    [() => { throw Error(`upstream echoed test-key ${estimatePrompt}`); }, 502, /chưa trả được kết quả/],
    [() => Response.json({ choices: [{ message: { content: '' } }] }), 502, /chưa trả được kết quả/]
  ]) {
    const response = await estimateWithGroq(groqFetch);
    assert.equal(response.status, status);
    const body = await response.text();
    assert.match(JSON.parse(body).error, message);
    assert.doesNotMatch(body, /test-key/);
  }
  assert.deepEqual(log.mock.calls.map(call => call.arguments[1]), [
    { status: 413, message: 'Request too large: [redacted] [redacted]' },
    { status: 429, message: '' },
    { status: 401, message: '' },
    'upstream echoed [redacted] [redacted]'
  ]);
  assert.equal(log.mock.calls[3].arguments[0], 'Groq meal estimate fetch failed');
});

test('the multi-trainer migration preserves existing assignments and their timestamps', () => {
  const db = new DatabaseSync(':memory:');
  const migrate = file => db.exec(readFileSync(new URL('../worker/migrations/' + file, import.meta.url), 'utf8'));
  try {
    migrate('0001_init.sql');
    migrate('0004_roles.sql');
    const insert = "INSERT INTO trainer_clients (client_uid, trainer_uid, created_at) VALUES ('client', ?, ?)";
    db.prepare(insert).run('coach', 123);
    migrate('0005_multi_trainer.sql');
    db.prepare(insert).run('otherCoach', 456);
    const rows = db.prepare('SELECT trainer_uid, created_at FROM trainer_clients ORDER BY created_at').all();
    assert.deepEqual(rows.map(row => [row.trainer_uid, row.created_at]), [['coach', 123], ['otherCoach', 456]]);
    assert.throws(() => db.prepare(insert).run('coach', 789), /UNIQUE constraint failed/);
  } finally {
    db.close();
  }
});

test('rejects missing, forged, foreign-project, expired and over-14-day tokens', async () => {
  const e = env();
  assert.equal((await call(e, 'GET', '/v1/records?kind=WebMeals')).status, 401);
  assert.equal((await call(e, 'GET', '/v1/records?kind=WebMeals', { tok: await token({}, { key: otherKeys.privateKey }) })).status, 401);
  assert.equal((await call(e, 'GET', '/v1/records?kind=WebMeals', { tok: await token({ aud: 'other' }) })).status, 401);
  assert.equal((await call(e, 'GET', '/v1/records?kind=WebMeals', { tok: await token({ exp: T - 120 }) })).status, 401);
  const old = await call(e, 'GET', '/v1/records?kind=WebMeals', { tok: await token({ auth_time: T - 15 * 86400 }) });
  assert.equal(old.status, 401); assert.match(old.body.error, /14 ngày/);
  const ok = await call(e, 'GET', '/v1/records?kind=WebMeals', { tok: await token() });
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal((await call(e, 'GET', '/v1/health')).status, 200);
});

test('Worker reuses Firebase signing keys across requests until max-age expires', async () => {
  const e = env(), tok = await token();
  let fetches = 0;
  const getKeys = async url => {
    fetches++;
    const response = await fetchImpl(url);
    response.headers.set('cache-control', 'public, max-age=1');
    return response;
  };
  resetKeyCache();
  try {
    for (const offset of [0, 999, 1000]) {
      const request = new Request('https://api.test/v1/records?kind=WebMeals', { headers: { authorization: 'Bearer ' + tok } });
      assert.equal((await handle(request, e, { fetchImpl: getKeys, now: NOW + offset })).status, 200);
      assert.equal(fetches, offset < 1000 ? 1 : 2);
    }
  } finally {
    resetKeyCache();
  }
});

test('scopes data by UID; only the verified admin can act for another owner', async () => {
  const e = env(), a = await token(), b = await token({ sub: 'user-b', email: 'b@example.com' });
  assert.equal((await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: meal('m1', '2026-10-30') }] } })).status, 200);
  assert.equal((await call(e, 'GET', '/v1/records?kind=WebMeals', { tok: b })).body.rows.length, 0, 'B never sees A');
  assert.equal((await call(e, 'GET', '/v1/records?kind=WebMeals&owner=user-a', { tok: b })).status, 403);
  assert.equal((await call(e, 'POST', '/v1/records', { tok: b, body: { owner: 'user-a', kind: 'WebMeals', items: [{ record: meal('m2', '2026-10-30') }] } })).status, 403);
  const unverified = await token({ sub: 'admin', email: ADMIN, email_verified: false });
  assert.equal((await call(e, 'GET', '/v1/records?kind=WebMeals&owner=user-a', { tok: unverified })).status, 403, 'unverified admin email is not admin');
  const admin = await token({ sub: 'admin', email: ADMIN });
  const seen = await call(e, 'GET', '/v1/records?kind=WebMeals&owner=user-a', { tok: admin });
  assert.deepEqual(seen.body.rows.map(r => r.id), ['m1']);
  const edited = await call(e, 'POST', '/v1/records', { tok: admin, body: { owner: 'user-a', kind: 'WebMeals', items: [{ record: meal('m1', '2026-10-30', { food: 'Phở gà', updated_at: '2026-10-30T06:00:00Z' }), expected: '2026-10-30T05:00:00Z' }] } });
  assert.deepEqual(edited.body.saved, ['m1']);
  await call(e, 'POST', '/v1/me', { tok: a });
  assert.equal((await call(e, 'GET', '/v1/admin/users', { tok: a })).status, 403);
  assert.deepEqual((await call(e, 'GET', '/v1/admin/users', { tok: admin })).body.users.map(u => u.uid), ['user-a']);
});

async function roleFixture() {
  const e = env();
  const actors = { admin: ADMIN, coach: 'coach@example.com', otherCoach: 'other@example.com', client: 'client@example.com', otherClient: 'other-client@example.com' };
  const tokens = Object.fromEntries(await Promise.all(Object.entries(actors).map(async ([sub, email]) => [sub, await token({ sub, email, name: `Tên ${sub}` })])));
  const run = (actor, method, path, body) => call(e, method, '/v1/' + path, { tok: tokens[actor], body });
  const initial = {};
  for (const actor of Object.keys(actors)) {
    const res = await run(actor, 'POST', 'me');
    assert.equal(res.status, 200);
    initial[actor] = res.body;
  }
  const role = (uid, role) => run('admin', 'POST', 'admin/role', { uid, role });
  const assign = (client_uid, trainer_uid) => run('admin', 'POST', 'admin/assign', { client_uid, trainer_uid });
  return { e, run, initial, role, assign };
}

function assertForbidden(result) {
  assert.equal(result.status, 403);
  assert.equal(result.body.code, 'forbidden');
}

test('coach plan requires the exact verified email and is private to the token UID', async () => {
  const e = { ...env(), ADMIN_EMAIL: 'admin@example.com' };
  const owner = await token({ sub: 'owner', email: ADMIN });
  const admin = await token({ sub: 'admin', email: e.ADMIN_EMAIL });
  const trainer = await token({ sub: 'trainer' });
  const path = '/v1/coach-plan';
  const draft = { date: '2026-12-05', notes: 'Ghi chú riêng', owner: 'another-uid' };
  assert.equal((await call(e, 'POST', '/v1/me', { tok: owner })).status, 200);
  assert.equal((await call(e, 'POST', '/v1/me/role', { tok: trainer, body: { role: 'trainer' } })).status, 200);
  assert.equal((await call(e, 'POST', '/v1/admin/assign', { tok: admin, body: { client_uid: 'owner', trainer_uid: 'trainer' } })).status, 200);

  for (const method of ['GET', 'POST']) {
    const body = method === 'POST' ? draft : undefined;
    assert.equal((await call(e, method, path, { body })).status, 401);
    for (const tok of [admin, trainer, await token({ email: ADMIN, email_verified: false }), await token({ email: ADMIN.toUpperCase() })]) {
      assertForbidden(await call(e, method, path + '?owner=owner', { tok, body }));
    }
  }
  assert.deepEqual((await call(e, 'POST', path, { tok: owner, body: draft })).body, { ok: true });
  const ownPlan = await call(e, 'GET', path + '?owner=another-uid', { tok: owner });
  assert.equal(ownPlan.headers.get('cache-control'), 'no-store');
  assert.equal(ownPlan.body.sessions[0].notes, draft.notes);
  const otherUid = await token({ sub: 'another-uid', email: ADMIN });
  assert.equal((await call(e, 'GET', path, { tok: otherUid })).body.sessions[0].notes, '');
  assert.deepEqual((await call(e, 'GET', '/v1/records?kind=CoachNotes&owner=owner', { tok: trainer })).body.rows, []);
  assert.deepEqual((await call(e, 'GET', '/v1/changes?owner=owner&since=0', { tok: admin })).body.changes, []);
});

test('coach plan adds dates with empty notes and groups live workout rows and sets', async () => {
  const e = env(), tok = await token({ email: ADMIN });
  const path = '/v1/coach-plan';
  const load = async () => {
    const result = await call(e, 'GET', path, { tok });
    assert.equal(result.status, 200);
    return result.body.sessions;
  };
  const save = body => call(e, 'POST', path, { tok, body });
  const workout = (id, date, extra = {}) => ({
    id, date, exercise: 'Lat pulldown', kind: 'strength', sets_json: '[{"weight_kg":30,"reps":12}]',
    updated_at: date + 'T05:00:00Z', deleted: false, ...extra
  });
  const write = async (records, writer = tok) => {
    const body = { kind: 'WebWorkouts', items: records.map(record => ({ record })) };
    assert.equal((await call(e, 'POST', '/v1/records', { tok: writer, body })).status, 200);
  };
  const initialDates = ['2026-12-05', '2026-12-03', '2026-11-30'];
  assert.deepEqual(await load(), initialDates.map(date => ({ date, notes: '', day_type: '', workouts: [] })));
  const first = workout('a', initialDates[0]);
  const second = workout('b', initialDates[0]);
  const newDay = workout('c', '2026-12-06');
  await write([first, second, newDay, workout('rest', first.date, { kind: 'rest' }), workout('deleted', first.date, { deleted: 'TRUE' })]);
  await write([workout('other-owner', first.date)], await token({ sub: 'another-uid' }));
  for (const body of [{ ...newDay }, { date: newDay.date, notes: null }, { date: '2026-02-30', notes: '' }]) {
    assert.equal((await save(body)).status, 400);
  }
  const [preset, ...others] = await load();
  assert.deepEqual(preset.workouts, [first, second].map(row => ({ ...row, _revision: row.updated_at })));
  assert.deepEqual(others.map(session => session.date), initialDates.slice(1));

  assert.deepEqual((await save({ date: newDay.date, notes: '' })).body, { ok: true });
  assert.deepEqual((await load())[0], { date: newDay.date, notes: '', day_type: '', workouts: [{ ...newDay, _revision: newDay.updated_at }] });
  const note = '  Giữ nhịp tập.\nTăng tạ.  ';
  assert.deepEqual((await save({ date: newDay.date, notes: note })).body, { ok: true });
  // A stale UI re-adding an existing date must not erase its saved note.
  assert.deepEqual((await save({ date: newDay.date, add_only: true, notes: '' })).body, { ok: true, added: false });
  assert.equal((await load())[0].notes, note);
  assert.equal((await save({ date: newDay.date, add_only: 'yes' })).status, 400);
  assert.deepEqual((await save({ date: '2026-12-08', add_only: true })).body, { ok: true, added: true });
  assert.deepEqual((await load())[0], { date: '2026-12-08', notes: '', day_type: '', workouts: [] });
  assert.deepEqual((await save({ date: '2026-12-08', notes: 'Ghi chú mới' })).body, { ok: true });
  assert.equal((await load())[0].notes, 'Ghi chú mới');
  await write([{ ...newDay, sets_json: '[{"weight_kg":35,"reps":8},{"weight_kg":30,"reps":10}]' }, { ...first, deleted: true }, { ...second, date: initialDates[1] }]);
  const [, added, original, moved, last] = await load();
  assert.deepEqual([added.date, original.date, moved.date, last.date], [newDay.date, ...initialDates]);
  assert.equal(added.notes, note);
  assert.equal(added.workouts.length, 1);
  assert.deepEqual(JSON.parse(added.workouts[0].sets_json), [{ weight_kg: 35, reps: 8 }, { weight_kg: 30, reps: 10 }]);
  assert.deepEqual(original.workouts, []);
  assert.deepEqual(moved.workouts.map(row => row.id), [second.id]);
});

test('coach plan day type saves apart from notes, is validated and stays private', async () => {
  const e = env(), tok = await token({ email: ADMIN }), path = '/v1/coach-plan';
  const save = body => call(e, 'POST', path, { tok, body });
  const session = async (date, reader = tok) => (await call(e, 'GET', path, { tok: reader })).body.sessions.find(s => s.date === date);
  const date = '2026-12-09';

  assert.deepEqual((await save({ date, day_type: '  Vai \n  tay ' })).body, { ok: true });
  assert.deepEqual(await session(date), { date, notes: '', day_type: 'Vai tay', workouts: [] });
  await save({ date, notes: 'Giữ lưng thẳng' });
  assert.equal((await session(date)).day_type, 'Vai tay');
  await save({ date, day_type: 'Chân' });
  assert.equal((await session(date)).notes, 'Giữ lưng thẳng');
  await save({ date, add_only: true });
  assert.equal((await session(date)).day_type, 'Chân');
  await save({ date, notes: 'Mới', day_type: 'x'.repeat(40) });
  assert.deepEqual(await session(date), { date, notes: 'Mới', day_type: 'x'.repeat(40), workouts: [] });

  for (const body of [{ date }, { date, day_type: 'x'.repeat(41) }, { date, day_type: 5 }, { date, day_type: null }, { date, notes: 'hỏng', day_type: ['Vai'] }]) {
    const result = await save(body);
    assert.equal(result.status, 400);
    assert.ok(result.body.error);
  }
  assert.equal((await session(date)).notes, 'Mới');
  const other = await token({ sub: 'another-uid', email: ADMIN });
  assert.equal(await session(date, other), undefined);
  await save({ date, day_type: '' });
  assert.deepEqual(await session(date), { date, notes: 'Mới', day_type: '', workouts: [] });
});

test('self role selection registers the caller and validates the role', async () => {
  const e = env(), tok = await token();
  const choose = body => call(e, 'POST', '/v1/me/role', { tok, body });
  assert.equal((await choose({ role: 'admin' })).status, 400);
  assert.equal((await choose({})).status, 400);
  assert.equal((await call(e, 'POST', '/v1/me/role', { body: { role: 'trainer' } })).status, 401);
  const admin = await token({ sub: 'admin', email: ADMIN });
  assertForbidden(await call(e, 'POST', '/v1/me/role', { tok: admin, body: { role: 'trainer' } }));
  assert.equal(e.DB.db.prepare('SELECT count(*) AS count FROM users').get().count, 0);

  const result = await choose({ role: 'trainer', uid: 'another-user' });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { ok: true, role: 'trainer' });
  const users = (await call(e, 'GET', '/v1/admin/users', { tok: admin })).body.users;
  assert.deepEqual(users.map(({ uid, email, role }) => ({ uid, email, role })), [
    { uid: 'user-a', email: 'a@example.com', role: 'trainer' }
  ]);
});

test('switching your own role clears assignments and a new trainer needs an admin assignment to read client data', async () => {
  const { run, role, assign } = await roleFixture();
  assert.equal((await role('coach', 'trainer')).status, 200);
  assert.equal((await assign('client', 'coach')).status, 200);
  const items = [{ record: meal('m1', '2026-10-30') }];
  assert.equal((await run('otherClient', 'POST', 'records', { kind: 'WebMeals', items })).status, 200);

  const choose = role => run('client', 'POST', 'me/role', { role });
  const clients = actor => run(actor, 'GET', 'trainer/clients');
  const readOther = () => run('client', 'GET', 'records?kind=WebMeals&owner=otherClient');
  const promoted = await choose('trainer');
  assert.equal(promoted.status, 200);
  assert.deepEqual(promoted.body, { ok: true, role: 'trainer' });
  assert.deepEqual((await clients('coach')).body.clients, []);
  assert.deepEqual((await clients('client')).body.clients, []);
  assertForbidden(await readOther());

  assert.equal((await assign('otherClient', 'client')).status, 200);
  assert.deepEqual((await readOther()).body.rows.map(row => row.id), ['m1']);
  const demoted = await choose('client');
  assert.equal(demoted.status, 200);
  assert.deepEqual(demoted.body, { ok: true, role: 'client' });
  assert.equal((await run('client', 'POST', 'me')).body.role, 'client');
  assertForbidden(await readOther());
  assert.equal((await choose('trainer')).status, 200);
  assert.deepEqual((await clients('client')).body.clients, []);
  assertForbidden(await readOther());
});

test('directory roles default to client and only admins can manage trainer assignments', async () => {
  const { e, run, initial, role, assign } = await roleFixture();
  assert.deepEqual(initial.client, { uid: 'client', email: 'client@example.com', admin: false, role: 'client' });
  assert.deepEqual(initial.admin, { uid: 'admin', email: ADMIN, admin: true, role: 'admin' });
  assert.equal(e.DB.db.prepare("SELECT role FROM users WHERE uid = 'admin'").get().role, 'client');
  assert.equal((await run('admin', 'GET', 'admin/users')).body.users.find(u => u.uid === 'admin').role, 'admin');
  assertForbidden(await role('client', 'admin'));
  assertForbidden(await role('admin', 'client'));
  assertForbidden(await role('admin', 'trainer'));
  assertForbidden(await assign('client', 'coach'));
  assert.equal((await role('coach', 'trainer')).status, 200);
  assert.equal((await run('coach', 'POST', 'me')).body.role, 'trainer');
  assertForbidden(await assign('client', 'admin'));
  assertForbidden(await assign('coach', 'coach'));
  assert.equal((await assign('client', 'coach')).status, 200);
  const clients = () => run('coach', 'GET', 'trainer/clients');
  assert.deepEqual((await clients()).body.clients, [{ uid: 'client', email: 'client@example.com', display_name: 'Tên client' }]);
  assert.deepEqual((await run('admin', 'GET', 'trainer/clients')).body.clients, []);
  assertForbidden(await run('client', 'GET', 'trainer/clients'));
  const users = (await run('admin', 'GET', 'admin/users')).body.users;
  assert.deepEqual(users.filter(u => ['client', 'coach'].includes(u.uid)).map(u => [u.uid, u.role, u.trainer_uid]), [['client', 'client', 'coach'], ['coach', 'trainer', '']]);

  for (const actor of ['client', 'coach']) {
    assertForbidden(await run(actor, 'GET', 'admin/users'));
    for (const route of ['users', 'role', 'assign', 'unassign']) assertForbidden(await run(actor, 'POST', 'admin/' + route, {}));
  }
  assert.equal((await run('admin', 'POST', 'admin/unassign', { client_uid: 'client', trainer_uid: null })).status, 400);
  assert.equal((await clients()).body.clients.length, 1);
  assert.equal((await run('admin', 'POST', 'admin/unassign', { client_uid: 'client' })).status, 200);
  assert.deepEqual((await clients()).body.clients, []);
  assert.equal((await assign('client', 'coach')).status, 200);
  assert.equal((await role('otherCoach', 'trainer')).status, 200);
  assert.equal((await assign('client', 'otherCoach')).status, 200);
  assert.equal((await role('client', 'trainer')).status, 200);
  assert.deepEqual((await clients()).body.clients, [], 'promotion clears the assignment as client');
  assert.deepEqual((await run('otherCoach', 'GET', 'trainer/clients')).body.clients, []);
  assert.equal((await assign('otherClient', 'coach')).status, 200);
  assert.equal((await assign('otherClient', 'otherCoach')).status, 200);
  assert.equal((await role('coach', 'client')).status, 200);
  assert.equal((await run('coach', 'POST', 'me')).body.role, 'client');
  assertForbidden(await clients());
  assert.deepEqual((await run('admin', 'GET', 'admin/users')).body.users.find(u => u.uid === 'otherClient').trainer_uids, ['otherCoach']);
  assert.equal((await role('coach', 'trainer')).status, 200);
  assert.deepEqual((await clients()).body.clients, [], 'old assignments do not come back after re-promotion');
});

test('the verified admin can be assigned to a trainer while retaining admin permissions', async () => {
  const { e, run, role, assign } = await roleFixture();
  assert.equal((await role('coach', 'trainer')).status, 200);
  assert.equal((await assign('admin', 'coach')).status, 200);
  const adminRow = async () => (await run('admin', 'GET', 'admin/users')).body.users.find(u => u.uid === 'admin');
  assert.equal((await adminRow()).role, 'admin');
  assert.equal((await adminRow()).trainer_uid, 'coach');
  assert.equal((await run('admin', 'POST', 'me')).body.role, 'admin');
  assert.equal(e.DB.db.prepare("SELECT role FROM users WHERE uid = 'admin'").get().role, 'client');
  assert.deepEqual((await run('coach', 'GET', 'trainer/clients')).body.clients.map(u => u.uid), ['admin']);

  const items = [{ record: meal('m1', '2026-10-30') }];
  const photo = { id: 'p1', meal_id: 'm1', data_url: 'data:image/jpeg;base64,AAAA', created_at: new Date(T * 1000).toISOString() };
  assert.equal((await run('admin', 'POST', 'records', { kind: 'WebMeals', items })).status, 200);
  assert.equal((await run('admin', 'POST', 'photos', { photo })).status, 200);
  const records = await run('coach', 'GET', 'records?kind=WebMeals&owner=admin');
  assert.deepEqual(records.body.rows.map(r => r.id), ['m1']);
  const changes = await run('coach', 'GET', 'changes?since=0&owner=admin');
  assert.deepEqual(changes.body.changes.map(({ kind, row }) => [kind, row.id]), [['WebMeals', 'm1']]);
  assert.equal((await run('coach', 'GET', 'photos/p1?owner=admin')).body.data_url, photo.data_url);
  assert.equal((await run('coach', 'GET', 'reconcile?owner=admin')).body.WebMeals.count, 1);
  assertForbidden(await run('coach', 'POST', 'records', { owner: 'admin', kind: 'WebMeals', items }));

  const noteBody = { owner: 'admin', kind: 'CoachNotes', items: [{ record: { id: 'note', date: '2026-10-30', text: 'Giữ nhịp tập.' } }] };
  const created = await run('coach', 'POST', 'records', noteBody);
  assert.equal(created.status, 200);
  assert.equal(created.body.rows[0].author_uid, 'coach');
  assert.deepEqual((await run('admin', 'GET', 'changes?since=' + changes.body.seq)).body.changes,
    [{ kind: 'CoachNotes', row: created.body.rows[0] }]);

  assert.equal((await run('admin', 'POST', 'admin/unassign', { client_uid: 'admin' })).status, 200);
  assert.equal((await adminRow()).trainer_uid, '');
  assert.deepEqual((await run('coach', 'GET', 'trainer/clients')).body.clients, []);
  assertForbidden(await run('coach', 'GET', 'records?kind=WebMeals&owner=admin'));
  assertForbidden(await run('coach', 'POST', 'records', noteBody));
});

test('trainers can read assigned client logs and photos; ordinary writes stay on their own account', async () => {
  const { run, role, assign } = await roleFixture();
  await role('coach', 'trainer');
  await assign('client', 'coach');
  const photo = { id: 'p1', meal_id: 'm1', data_url: 'data:image/jpeg;base64,AAAA', created_at: new Date(T * 1000).toISOString() };
  const items = [{ record: meal('m1', '2026-10-30') }];
  assert.equal((await run('client', 'POST', 'records', { kind: 'WebMeals', items })).status, 200);
  assert.equal((await run('client', 'POST', 'photos', { photo })).status, 200);
  for (const path of ['records?kind=WebMeals&', 'changes?since=0&', 'photos/p1?', 'reconcile?']) {
    assert.equal((await run('coach', 'GET', path + 'owner=client')).status, 200);
    assertForbidden(await run('coach', 'GET', path + 'owner=otherClient'));
  }
  for (const kind of ['WebMeals', 'WebWorkouts', 'WebProfile', 'Archive', 'FoodLibrary']) {
    assertForbidden(await run('coach', 'POST', 'records', { owner: 'client', kind, items }));
  }
  assertForbidden(await run('coach', 'POST', 'photos', { owner: 'client', photo }));
  assert.equal((await run('coach', 'POST', 'records', { kind: 'WebMeals', items })).status, 200);
  assert.equal((await run('coach', 'POST', 'photos', { photo })).status, 200);
  await role('otherCoach', 'trainer');
  assert.equal((await assign('client', 'otherCoach')).status, 200);
  assert.equal((await run('coach', 'GET', 'records?kind=WebMeals&owner=client')).status, 200);
  assert.equal((await run('otherCoach', 'GET', 'records?kind=WebMeals&owner=client')).status, 200);
});

test('assigned records still require the current trainer role', async () => {
  const { e, run, role, assign } = await roleFixture();
  const path = 'records?kind=WebMeals&owner=client';
  await role('coach', 'trainer');
  assertForbidden(await run('coach', 'GET', path));
  await assign('client', 'coach');
  assert.equal((await run('coach', 'GET', path)).status, 200);
  // A stale assignment by itself cannot authorize a caller whose role has changed.
  e.DB.db.prepare("UPDATE users SET role = 'client' WHERE uid = 'coach'").run();
  assertForbidden(await run('coach', 'GET', path));
  assert.equal((await run('coach', 'GET', 'records?kind=WebMeals')).status, 200);
  assert.equal((await run('admin', 'GET', path)).status, 200);
});

test('coach note writes stamp and preserve authors, enforce revisions and sync to the client', async () => {
  const { run, role, assign } = await roleFixture();
  await role('coach', 'trainer');
  await role('otherCoach', 'trainer');
  await assign('client', 'coach');
  const draft = { id: 'note', date: '2099-01-03', text: '  Giữ nhịp tập.  ', target_kind: '', target_id: 'ignored', author_uid: 'spoof', author_name: 'spoof', created_at: 'spoof', updated_at: 'spoof', arbitrary: 'drop' };
  const write = (actor, items, owner = 'client') => run(actor, 'POST', 'records', { owner, kind: 'CoachNotes', items });
  assertForbidden(await write('client', [{ record: draft }]));
  assertForbidden(await write('coach', [{ record: draft }], 'coach'));
  assertForbidden(await write('coach', [{ record: draft }], 'otherClient'));
  for (const invalid of [{ text: ' ' }, { text: 'a'.repeat(2001) }, { date: '2099-02-30' }, { target_kind: 'Archive' }, { target_kind: 'WebMeals', target_id: 1 }]) {
    assert.equal((await write('coach', [{ record: { ...draft, ...invalid }, insertOnly: true }])).status, 400);
  }
  const created = await write('coach', [{ record: draft }]);
  assert.equal(created.status, 200);
  const [note] = created.body.rows;
  assert.deepEqual(note, { id: 'note', date: '2099-01-03', text: 'Giữ nhịp tập.', target_kind: '', target_id: '', author_uid: 'coach', author_name: 'Tên coach', created_at: new Date(T * 1000).toISOString(), updated_at: note._revision, deleted: false, _revision: note._revision });
  const changes = await run('client', 'GET', 'changes?since=0');
  assert.deepEqual(changes.body.changes, [{ kind: 'CoachNotes', row: note }]);
  assert.deepEqual((await run('client', 'GET', 'records?kind=CoachNotes')).body.rows, [note]);
  const edited = await write('coach', [{ record: { ...draft, text: 'Mục tiêu mới', target_kind: 'WebWorkouts', target_id: 'w1' }, expected: note._revision }]);
  assert.equal(edited.status, 200);
  assert.notEqual(edited.body.rows[0]._revision, note._revision);
  assert.equal((await write('coach', [{ record: draft, expected: note._revision }])).status, 409);

  await assign('client', 'otherCoach');
  assertForbidden(await write('otherCoach', [{ record: { ...draft, id: 'new' } }, { record: { ...draft, author_uid: 'coach', deleted: true } }]));
  assert.deepEqual((await run('client', 'GET', 'records?kind=CoachNotes')).body.rows, edited.body.rows, 'rejected batches leave all notes intact');
  assert.equal((await run('admin', 'POST', 'admin/unassign', { client_uid: 'client', trainer_uid: 'coach' })).status, 200);
  assertForbidden(await write('coach', [{ record: draft }]));
  const adminEdit = await write('admin', [{ record: { ...draft, text: 'Đã cập nhật', deleted: true } }]);
  assert.equal(adminEdit.status, 200);
  assert.equal(adminEdit.body.rows[0].author_uid, 'coach');
  assert.equal(adminEdit.body.rows[0].author_name, 'Tên coach');
  const last = (await run('client', 'GET', 'changes?since=' + edited.body.seq)).body.changes;
  assert.equal(last[0].row.deleted, true);
});

test('date-range queries page by (date, id) with an opaque cursor', async () => {
  const e = env(), a = await token();
  const items = Array.from({ length: 7 }, (_, i) => ({ record: meal('m' + i, `2026-10-2${i}`) }));
  await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items } });
  const p1 = await call(e, 'GET', '/v1/records?kind=WebMeals&from=2026-10-22&to=2026-10-26&limit=2', { tok: a });
  assert.deepEqual(p1.body.rows.map(r => r.date), ['2026-10-22', '2026-10-23']); assert.ok(p1.body.next_cursor);
  const p2 = await call(e, 'GET', `/v1/records?kind=WebMeals&from=2026-10-22&to=2026-10-26&limit=2&cursor=${encodeURIComponent(p1.body.next_cursor)}`, { tok: a });
  const p3 = await call(e, 'GET', `/v1/records?kind=WebMeals&from=2026-10-22&to=2026-10-26&limit=2&cursor=${encodeURIComponent(p2.body.next_cursor)}`, { tok: a });
  assert.deepEqual([...p2.body.rows, ...p3.body.rows].map(r => r.date), ['2026-10-24', '2026-10-25', '2026-10-26']); assert.equal(p3.body.next_cursor, null);
  assert.equal(p1.body.rows[0]._revision, '2026-10-22T05:00:00Z');
  assert.equal((await call(e, 'GET', '/v1/records?kind=WebMeals&from=26-10-2026', { tok: a })).status, 400);
  // The planner uses the (owner_uid, kind, date, id) index rather than scanning the table.
  const plan = e.DB.db.prepare("EXPLAIN QUERY PLAN SELECT id FROM records WHERE owner_uid = 'a' AND kind = 'WebMeals' AND date >= '2026-10-01' AND date <= '2026-10-31' ORDER BY date, id").all().map(r => r.detail).join(' ');
  assert.match(plan, /records_by_date/);
});

test('revision conflicts abort the whole batch; insert-only import never overwrites and is safe to retry', async () => {
  const e = env(), a = await token();
  await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: meal('m1', '2026-10-30') }, { record: meal('m2', '2026-10-30') }] } });
  const clash = await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [
    { record: meal('m1', '2026-10-30', { kcal: 1, updated_at: 'x' }), expected: '2026-10-30T05:00:00Z' },
    { record: meal('m2', '2026-10-30', { kcal: 2, updated_at: 'y' }), expected: 'stale' }] } });
  assert.equal(clash.status, 409);
  const rows = (await call(e, 'GET', '/v1/records?kind=WebMeals', { tok: a })).body.rows;
  assert.deepEqual(rows.map(r => r.kcal), [500, 500], 'neither row changed');
  assert.equal((await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: meal('gone', '2026-10-30'), expected: 'r' }] } })).status, 409, 'expected revision on a missing row fails');
  const imp = await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: meal('m1', '2026-10-30', { kcal: 9 }), insertOnly: true }, { record: meal('m3', '2026-10-29'), insertOnly: true }] } });
  assert.deepEqual(imp.body, { saved: ['m3'], skipped: ['m1'], seq: imp.body.seq });
  const again = await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: meal('m3', '2026-10-29'), insertOnly: true }] } });
  assert.deepEqual(again.body.skipped, ['m3']);
  assert.equal((await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: { ...meal('bad', '2026-10-30'), kcal: -5 } }] } })).status, 400);
  const legacy = await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: { ...meal('old', '2026-01-02'), nutrition_source: undefined }, insertOnly: true }] } });
  assert.deepEqual(legacy.body.saved, ['old'], 'legacy rows Firestore accepted still import');
  assert.equal((await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: { ...meal('bad2', '2026-01-02'), nutrition_source: undefined } }] } })).status, 400, 'normal writes stay strict');
  const newer = await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [
    { record: meal('m1', '2026-10-30', { kcal: 600, updated_at: '2026-10-31T00:00:00Z' }), newerOnly: true },
    { record: meal('m3', '2026-10-29', { kcal: 1, updated_at: '2020-01-01T00:00:00Z' }), newerOnly: true }] } });
  assert.deepEqual([newer.body.saved, newer.body.skipped], [['m1'], ['m3']], 'migration re-run applies later edits only');
  assert.equal((await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'Nope', items: [{ record: meal('x', '2026-10-30') }] } })).status, 400);
});

test('changes feed returns only rows written after a sequence, including soft deletes', async () => {
  const e = env(), a = await token();
  const first = await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: meal('m1', '2026-10-30') }] } });
  await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebWorkouts', items: [{ record: { id: 'w1', date: '2026-10-30', exercise: 'Lat pulldown', kind: 'strength', sets_json: JSON.stringify([{ weight_kg: 40, reps: 12 }]), created_at: 'c', updated_at: 'u', deleted: false } }] } });
  await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: meal('m1', '2026-10-30', { deleted: true, updated_at: 'z' }), expected: '2026-10-30T05:00:00Z' }] } });
  const ch = await call(e, 'GET', `/v1/changes?since=${first.body.seq}`, { tok: a });
  assert.deepEqual(ch.body.changes.map(c => [c.kind, c.row.id, c.row.deleted]), [['WebWorkouts', 'w1', false], ['WebMeals', 'm1', true]]);
  assert.equal((await call(e, 'GET', `/v1/changes?since=${ch.body.seq}`, { tok: a })).body.changes.length, 0);
});

test('reconcile fingerprints match the shared client-side fingerprint', async () => {
  const e = env(), a = await token(), rows = [meal('m1', '2026-10-30'), meal('m2', '2026-10-29', { deleted: 'true' })];
  await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: rows.map(record => ({ record })) } });
  const r = await call(e, 'GET', '/v1/reconcile', { tok: a });
  assert.equal(r.body.WebMeals.count, 2); assert.equal(r.body.WebMeals.hash, await fingerprint(rows)); assert.equal(r.body.FoodLibrary.count, 0);
});

test('photos are shared across devices for 7 days, scoped by owner, and purged by the daily job', async () => {
  const { scheduled } = await import('../worker/src/index.js');
  const e = env(), a = await token(), b = await token({ sub: 'user-b', email: 'b@example.com' });
  const NOW_ISO = new Date(T * 1000).toISOString();
  const photo = { id: 'p1', meal_id: 'm1', data_url: 'data:image/jpeg;base64,AAAA', created_at: NOW_ISO };
  const saved = await call(e, 'POST', '/v1/photos', { tok: a, body: { photo } });
  assert.equal(saved.status, 200); assert.equal(saved.body.saved, true); assert.equal(saved.body.expires_at, T * 1000 + 7 * 86400e3);
  assert.equal((await call(e, 'POST', '/v1/photos', { tok: a, body: { photo: { ...photo, data_url: 'data:image/jpeg;base64,BBBB' } } })).body.saved, false, 'photos are immutable');
  const got = await call(e, 'GET', '/v1/photos/p1', { tok: a });
  assert.deepEqual(got.body, photo);
  assert.equal((await call(e, 'GET', '/v1/photos/p1', { tok: b })).status, 404, 'another user cannot see it');
  assert.equal((await call(e, 'GET', '/v1/photos/p1?owner=user-a', { tok: b })).status, 403);
  assert.equal((await call(e, 'GET', '/v1/photos/p1?owner=user-a', { tok: await token({ sub: 'admin', email: ADMIN }) })).status, 200);
  const old = await call(e, 'POST', '/v1/photos', { tok: a, body: { photo: { ...photo, id: 'old', created_at: new Date((T - 8 * 86400) * 1000).toISOString() } } });
  assert.equal(old.status, 410);
  const future = await call(e, 'POST', '/v1/photos', { tok: a, body: { photo: { ...photo, id: 'fut', created_at: '2099-01-01T00:00:00Z' } } });
  assert.equal(future.body.expires_at, T * 1000 + 7 * 86400e3, 'client clock cannot extend retention');
  assert.equal((await call(e, 'POST', '/v1/photos', { tok: a, body: { photo: { ...photo, id: 'bad', data_url: 'data:image/png;base64,AAAA' } } })).status, 400);
  assert.equal((await scheduled(e, T * 1000 + 6 * 86400e3)).photos, 0);
  assert.equal((await scheduled(e, T * 1000 + 7 * 86400e3 + 1)).photos, 2);
  assert.equal(e.DB.db.prepare('SELECT count(*) n FROM photos').get().n, 0);
});

test('soft-deleted records are removed 60 days after deletion; live and restored rows stay', async () => {
  const { scheduled } = await import('../worker/src/index.js');
  const e = env(), a = await token(), DAY = 86400e3, NOW = T * 1000;
  await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: ['keep', 'gone', 'back'].map(id => ({ record: meal(id, '2026-10-30') })) } });
  const del = id => ({ record: meal(id, '2026-10-30', { deleted: true, updated_at: 'd-' + id }), expected: '2026-10-30T05:00:00Z' });
  assert.equal((await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [del('gone'), del('back')] } })).status, 200);
  const row = id => e.DB.db.prepare("SELECT deleted, deleted_at FROM records WHERE id = ?").get(id);
  assert.equal(row('gone').deleted_at, NOW, 'server time, not the client clock');
  assert.equal(row('keep').deleted_at, null);
  // Saving a deleted row again keeps its original deletion time; restoring clears it.
  await call(e, 'POST', '/v1/records', { tok: a, body: { kind: 'WebMeals', items: [{ record: meal('gone', '2026-10-30', { deleted: true, updated_at: 'd2' }), expected: 'd-gone' }, { record: meal('back', '2026-10-30', { deleted: false, updated_at: 'r' }), expected: 'd-back' }] } });
  assert.equal(row('gone').deleted_at, NOW); assert.equal(row('back').deleted_at, null);
  assert.equal((await scheduled(e, NOW + 59 * DAY)).records, 0);
  assert.equal((await scheduled(e, NOW + 60 * DAY)).records, 1);
  assert.deepEqual(e.DB.db.prepare('SELECT id FROM records ORDER BY id').all().map(r => r.id), ['back', 'keep']);
});

test('exercise estimates require verified admin and validate the short request fields', async () => {
  const e = { ...env(), GROQ_API_KEY: 'test-key' }, path = '/v1/ai/exercise-estimate';
  const admin = await token({ email: ADMIN });
  for (const tok of [undefined, await token(), await token({ email: ADMIN, email_verified: false })]) {
    assertForbidden(await call(e, 'POST', path, { tok, body: { name: 'Mini stepper' } }));
  }
  for (const body of [{}, { name: ' ' }, { name: 'a'.repeat(121) }, { name: 'Stepper', kind: 'rest' },
    { name: 'Stepper', notes: 12 }, { name: 'Stepper', notes: 'a'.repeat(501) }]) {
    assert.equal((await call(e, 'POST', path, { tok: admin, body })).status, 400);
  }
  assert.equal((await call(e, 'POST', path, { tok: admin, body: { name: 'a'.repeat(4096) } })).status, 413);
  assert.equal((await call(env(), 'POST', path, { tok: admin, body: { name: 'Mini stepper' } })).status, 503);
});

test('exercise estimates request JSON text and return validated fields or the mapped upstream status', async t => {
  t.mock.method(console, 'log', () => {});
  const upstream = async groqFetch => {
    const tok = await token({ email: ADMIN });
    const request = new Request('https://api.test/v1/ai/exercise-estimate', {
      method: 'POST', headers: { authorization: 'Bearer ' + tok },
      body: JSON.stringify({ name: ' Mini stepper ', kind: 'cardio', notes: ' Mức vừa ' })
    });
    return handle(request, { ...env(), GROQ_API_KEY: 'test-key', GROQ_MAX_TOKENS: '700' }, {
      now: NOW, fetchImpl: (url, init) => url === JWKS_URL ? fetchImpl(url) : groqFetch(url, init)
    });
  };
  const raw = { kind: 'cardio', group: 'cardio', met: 21, minutes_per_set: null, note: ' Mức vừa ', extra: true };
  const completion = content => Response.json({ choices: [{ message: { content } }] });
  const result = await upstream((url, init) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(init.redirect, 'manual');
    const body = JSON.parse(init.body);
    assert.equal(body.reasoning_effort, 'none');
    assert.equal(body.max_tokens, 700);
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.match(body.messages[0].content, /Adult Compendium of Physical Activities/);
    assert.deepEqual(JSON.parse(body.messages[1].content), { name: 'Mini stepper', kind: 'cardio', notes: 'Mức vừa' });
    return completion(JSON.stringify(raw));
  });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { kind: 'cardio', group: 'cardio', met: 20, minutes_per_set: '', note: 'Mức vừa' });
  for (const [groqFetch, status] of [
    [() => completion('not JSON'), 502], [() => completion(JSON.stringify({ ...raw, met: null })), 502],
    [() => new Response(null, { status: 302 }), 502], [() => new Response(null, { status: 413 }), 413],
    [() => new Response(null, { status: 429 }), 429]
  ]) assert.equal((await upstream(groqFetch)).status, status);
});

test('exercise library rows are undated and validate insert-only imports', async () => {
  const e = env(), tok = await token();
  const record = { id: 'pogo', name: 'Pogo hops', aliases: [], kind: 'bodyweight', group: 'calisthenics',
    met: 5, minutes_per_set: 2, source: 'groq', source_note: 'Mức vừa', updated_at: '2026-11-01T00:00:00Z' };
  const save = (row, insertOnly = false) => call(e, 'POST', '/v1/records', {
    tok, body: { kind: 'ExerciseLibrary', items: [{ record: row, insertOnly }] }
  });
  assert.equal((await save({ ...record, met: 0 }, true)).status, 400);
  assert.equal((await save({ ...record, date: '2026-11-01', private_field: true })).status, 200);
  const result = await call(e, 'GET', '/v1/records?kind=ExerciseLibrary', { tok });
  assert.deepEqual(result.body.rows, [{ ...record, _revision: record.updated_at }]);
  const dated = await call(e, 'GET', '/v1/records?kind=ExerciseLibrary&from=2000-01-01', { tok });
  assert.deepEqual(dated.body.rows, []);
});
