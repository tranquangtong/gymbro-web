// GymBro API on Cloudflare Workers + D1.
// Every request (except /v1/health) carries a Firebase ID token. A user can
// access their own rows, or another owner's rows when their role permits it.
import { verifyIdToken, AuthError } from './auth.js';
import {
  StoreError, listRecords, changesSince, saveRecords, registerUser, userRole, listUsers,
  setUserRole, assignTrainer, unassignTrainer, canAccessAssignedClient, listTrainerClients,
  reconcile, savePhoto, getPhoto, purgeExpiredPhotos, purgeDeletedRecords
} from './store.js';

const MAX_BODY = 512 * 1024;

function cors(request, env) {
  const origin = request.headers.get('origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const headers = { 'vary': 'origin' };
  if (allowed.includes(origin)) Object.assign(headers, {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '86400'
  });
  return headers;
}
const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

async function readJson(request) {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > MAX_BODY) throw new StoreError('Dữ liệu gửi lên quá lớn.', 413);
  const text = await request.text();
  if (text.length > MAX_BODY) throw new StoreError('Dữ liệu gửi lên quá lớn.', 413);
  try { return JSON.parse(text || '{}'); } catch { throw new StoreError('JSON không hợp lệ.'); }
}

const validUid = uid => typeof uid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(uid);

function checkedUid(uid) {
  if (!validUid(uid)) throw new StoreError('UID không hợp lệ.');
  return uid;
}

const forbidden = (message = 'Bạn không có quyền truy cập dữ liệu này.') => new StoreError(message, 403, 'forbidden');

async function authorizedOwner(db, user, requested, action) {
  const owner = requested || user.uid;
  if (user.admin || (owner === user.uid && action !== 'note')) return checkedUid(owner);
  if (action !== 'write' && owner !== user.uid) {
    if (validUid(owner)) {
      if (await canAccessAssignedClient(db, user.uid, owner)) return owner;
    } else if (await userRole(db, user.uid) === 'trainer') {
      checkedUid(owner);
    }
  }
  throw forbidden(action === 'note' ? 'Bạn không có quyền ghi nhận xét cho tài khoản này.' : undefined);
}

export async function handle(request, env, { fetchImpl = fetch, now = Date.now() } = {}) {
  const headers = cors(request, env);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const url = new URL(request.url), path = url.pathname, q = url.searchParams;
  try {
    if (path === '/v1/health' && request.method === 'GET') return json({ ok: true }, 200, headers);
    const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const user = await verifyIdToken(token, { projectId: env.FIREBASE_PROJECT_ID, adminEmail: env.ADMIN_EMAIL, fetchImpl, now });
    const db = env.DB;

    if (path === '/v1/me/role' && request.method === 'POST') {
      if (user.admin) throw forbidden('Vai trò admin được xác định từ tài khoản Google đã xác minh.');
      const role = (await readJson(request))?.role;
      if (!['client', 'trainer'].includes(role)) throw new StoreError('Vai trò không hợp lệ.');
      await registerUser(db, user);
      await setUserRole(db, user.uid, role);
      return json({ ok: true, role }, 200, headers);
    }

    if (path === '/v1/me' && request.method === 'POST') {
      const role = user.admin ? 'admin' : await userRole(db, user.uid);
      await registerUser(db, user);
      return json({ uid: user.uid, email: user.email, admin: user.admin, role }, 200, headers);
    }
    if (path === '/v1/admin/users' && request.method === 'GET') {
      if (!user.admin) throw forbidden('Chỉ admin được xem danh sách tài khoản.');
      return json({ users: await listUsers(db, user.uid) }, 200, headers);
    }
    if (path === '/v1/admin/users' && request.method === 'POST') {
      if (!user.admin) throw forbidden('Chỉ admin được ghi danh bạ tài khoản.');
      const body = await readJson(request);
      await registerUser(db, { uid: checkedUid(body.uid), email: String(body.email || '').slice(0, 320), name: String(body.display_name || '').slice(0, 200) });
      return json({ ok: true }, 200, headers);
    }
    if (path === '/v1/admin/role' && request.method === 'POST') {
      if (!user.admin) throw forbidden('Chỉ admin được đổi vai trò tài khoản.');
      const body = await readJson(request), uid = checkedUid(body.uid);
      if (uid === user.uid || body.role === 'admin') throw forbidden('Vai trò admin được xác định từ tài khoản Google đã xác minh.');
      if (!['client', 'trainer'].includes(body.role)) throw new StoreError('Vai trò không hợp lệ.');
      await setUserRole(db, uid, body.role);
      return json({ ok: true }, 200, headers);
    }
    if (path === '/v1/admin/assign' && request.method === 'POST') {
      if (!user.admin) throw forbidden('Chỉ admin được phân công huấn luyện viên.');
      const body = await readJson(request), client = checkedUid(body.client_uid), trainer = checkedUid(body.trainer_uid);
      if (trainer === user.uid) throw forbidden('Tài khoản admin không thể được phân công làm huấn luyện viên.');
      await assignTrainer(db, client, trainer, now);
      return json({ ok: true }, 200, headers);
    }
    if (path === '/v1/admin/unassign' && request.method === 'POST') {
      if (!user.admin) throw forbidden('Chỉ admin được hủy phân công huấn luyện viên.');
      const body = await readJson(request);
      const client = checkedUid(body.client_uid);
      const trainer = body.trainer_uid === undefined ? undefined : checkedUid(body.trainer_uid);
      await unassignTrainer(db, client, trainer);
      return json({ ok: true }, 200, headers);
    }
    if (path === '/v1/trainer/clients' && request.method === 'GET') {
      if (!user.admin && await userRole(db, user.uid) !== 'trainer') throw forbidden('Chỉ huấn luyện viên được xem danh sách khách hàng.');
      return json({ clients: user.admin ? [] : await listTrainerClients(db, user.uid) }, 200, headers);
    }
    if (path === '/v1/records' && request.method === 'GET') {
      const owner = await authorizedOwner(db, user, q.get('owner'), 'read');
      return json(await listRecords(db, owner, { kind: q.get('kind'), from: q.get('from') || '', to: q.get('to') || '', cursor: q.get('cursor') || '', limit: q.get('limit') }), 200, headers);
    }
    if (path === '/v1/records' && request.method === 'POST') {
      const body = await readJson(request);
      const note = body.kind === 'CoachNotes';
      const owner = await authorizedOwner(db, user, body.owner, note ? 'note' : 'write');
      return json(await saveRecords(db, owner, body.kind, body.items, now, note ? user : null), 200, headers);
    }
    if (path === '/v1/changes' && request.method === 'GET') {
      const owner = await authorizedOwner(db, user, q.get('owner'), 'read');
      return json(await changesSince(db, owner, q.get('since'), q.get('limit')), 200, headers);
    }
    if (path === '/v1/photos' && request.method === 'POST') {
      const body = await readJson(request);
      const owner = await authorizedOwner(db, user, body.owner, 'write');
      return json(await savePhoto(db, owner, body.photo, now), 200, headers);
    }
    const photoPath = path.match(/^\/v1\/photos\/([^/]+)$/);
    if (photoPath && request.method === 'GET') {
      const owner = await authorizedOwner(db, user, q.get('owner'), 'read');
      return json(await getPhoto(db, owner, decodeURIComponent(photoPath[1]), now), 200, headers);
    }
    if (path === '/v1/reconcile' && request.method === 'GET') {
      const owner = await authorizedOwner(db, user, q.get('owner'), 'read');
      return json(await reconcile(db, owner), 200, headers);
    }
    return json({ error: 'Không có endpoint này.' }, 404, headers);
  } catch (e) {
    if (e instanceof AuthError || e instanceof StoreError) return json({ error: e.message, code: e.code || '' }, e.status, headers);
    console.error(e);
    return json({ error: 'Máy chủ GymBro gặp lỗi. Thử lại sau.' }, 500, headers);
  }
}

export async function scheduled(env, now = Date.now()) {
  const photos = await purgeExpiredPhotos(env.DB, now);
  const records = await purgeDeletedRecords(env.DB, now);
  console.log(`Removed ${photos} expired photos and ${records} records deleted over 60 days ago`);
  return { photos, records };
}

export default {
  fetch: (request, env) => handle(request, env),
  // Daily cron (wrangler.toml [triggers]): delete photos older than 7 days and records
  // soft-deleted more than 60 days ago.
  scheduled: (event, env, ctx) => ctx.waitUntil(scheduled(env, event.scheduledTime || Date.now()))
};
