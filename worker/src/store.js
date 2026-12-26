// D1 queries. Every statement is scoped by owner_uid; callers decide which
// owner the authenticated user may act for.
import { cleanRecord, validateArchive } from '../../src/core/migration.js';
import { isValidLogDate, validateRecord } from '../../src/core/core.js';
import { cleanFood, validateFood } from '../../src/core/quick.js';
import { fingerprint } from '../../src/core/reconcile.js';
import { validatePhoto } from '../../src/core/media.js';
import { PHOTO_RETENTION_MS } from '../../src/core/photo-retention.js';

export const DATED_KINDS = ['WebMeals', 'WebWorkouts', 'WebProfile', 'Archive', 'CoachNotes'];
export const KINDS = [...DATED_KINDS, 'FoodLibrary', 'ExerciseLibrary'];
export const MAX_PAGE = 1000;
export const MAX_WRITE = 100;
const MAX_RECORD = 64 * 1024;
const MAX_DAY_TYPE = 40;
const INITIAL_COACH_PLAN_DATES = ['2026-11-30', '2026-12-03', '2026-12-05'];

export class StoreError extends Error {
  constructor(message, status = 400, code = '') { super(message); this.status = status; this.code = code; }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[-a-zA-Z0-9_]{1,128}$/;
export function assertKind(kind) { if (!KINDS.includes(kind)) throw new StoreError('Loại dữ liệu không hợp lệ.'); }
function assertDate(v, label) { if (v !== undefined && v !== null && v !== '' && !DATE.test(v)) throw new StoreError(`${label} phải có dạng YYYY-MM-DD.`); }

// Normal writes get the same cleaning/validation the web app applies.
// Insert-only imports (migration of existing history) are cleaned and shape-checked
// but not re-validated, so legacy rows that Firestore accepted are not rejected.
export function cleanForKind(kind, record, { strict = true } = {}) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new StoreError('Bản ghi không hợp lệ.');
  try {
    if (kind === 'FoodLibrary') { const food = cleanFood(record); if (strict) validateFood(food); else if (!ID.test(String(food.id || ''))) throw Error('ID món không hợp lệ.'); return food; }
    const clean = cleanRecord(kind, record);
    if (strict || kind === 'CoachNotes' || kind === 'ExerciseLibrary') { if (kind === 'Archive') validateArchive(clean); else validateRecord(kind, clean); }
    if (!ID.test(String(clean.id || ''))) throw Error('ID bản ghi không hợp lệ.');
    if (DATED_KINDS.includes(kind) && !DATE.test(String(clean.date || ''))) throw Error('Ngày bản ghi không hợp lệ.');
    return clean;
  } catch (e) { throw new StoreError(e.message || 'Bản ghi không hợp lệ.'); }
}

const isDeleted = r => r.deleted === true || String(r.deleted).toLowerCase() === 'true';
const parse = row => ({ ...JSON.parse(row.body), id: row.id, _revision: row.updated_at });

export async function listCoachPlan(db, owner) {
  const notes = db.prepare('SELECT date, notes, day_type FROM coach_plan_sessions WHERE owner_uid = ?1').bind(owner);
  const workouts = db.prepare(`SELECT id, date, updated_at, body FROM records
    WHERE owner_uid = ?1 AND kind = 'WebWorkouts' AND deleted = 0
      AND json_extract(body, '$.kind') IS NOT 'rest'
      AND date IN (
        SELECT date FROM coach_plan_sessions WHERE owner_uid = ?1
        UNION SELECT value FROM json_each(?2)
      )
    ORDER BY date, id`).bind(owner, JSON.stringify(INITIAL_COACH_PLAN_DATES));
  const [{ results: saved }, { results: rows }] = await db.batch([notes, workouts]);
  const sessions = new Map(INITIAL_COACH_PLAN_DATES.map(date => [date, { date, notes: '', day_type: '', workouts: [] }]));
  for (const { date, notes, day_type } of saved) sessions.set(date, { date, notes, day_type, workouts: [] });
  for (const row of rows) sessions.get(row.date).workouts.push(parse(row));
  return [...sessions.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export async function saveCoachPlan(db, owner, input) {
  const { date, notes, day_type: dayType, add_only: addOnly } = input ?? {};
  if (!isValidLogDate(date)) throw new StoreError('Ngày ghi nhận không hợp lệ.');
  if (addOnly !== undefined && addOnly !== true) throw new StoreError('Yêu cầu thêm buổi không hợp lệ.');
  // Add-only never touches an existing note: one atomic insert-if-absent.
  if (addOnly) {
    const { meta } = await db.prepare(`INSERT INTO coach_plan_sessions (owner_uid, date, notes) VALUES (?1, ?2, '')
      ON CONFLICT (owner_uid, date) DO NOTHING`).bind(owner, date).run();
    return { added: (meta?.changes ?? 0) > 0 };
  }
  if (notes === undefined && dayType === undefined) throw new StoreError('Cần có ghi chú hoặc loại ngày.');
  if (notes !== undefined && typeof notes !== 'string') throw new StoreError('Ghi chú phải là văn bản.');
  let type = null;
  if (dayType !== undefined) {
    if (typeof dayType !== 'string') throw new StoreError('Loại ngày phải là văn bản.');
    type = dayType.normalize('NFC').replace(/\s+/g, ' ').trim();
    if ([...type].length > MAX_DAY_TYPE) throw new StoreError(`Loại ngày tối đa ${MAX_DAY_TYPE} ký tự.`);
  }
  // A null parameter means "field not sent": keep the stored value.
  await db.prepare(`INSERT INTO coach_plan_sessions (owner_uid, date, notes, day_type) VALUES (?1, ?2, COALESCE(?3, ''), COALESCE(?4, ''))
    ON CONFLICT (owner_uid, date) DO UPDATE SET notes = COALESCE(?3, notes), day_type = COALESCE(?4, day_type)`)
    .bind(owner, date, notes ?? null, type).run();
  return {};
}

const seqQuery = db => db.prepare("SELECT value FROM counters WHERE name = 'seq'");
export async function currentSeq(db) {
  return (await seqQuery(db).first('value')) ?? 0;
}

// Keyset pagination over (date, id); cursor is opaque base64 of "date|id".
const encodeCursor = (date, id) => btoa(unescape(encodeURIComponent(`${date}|${id}`)));
function decodeCursor(c) {
  if (!c) return null;
  try { const [date, ...rest] = decodeURIComponent(escape(atob(c))).split('|'); return { date, id: rest.join('|') }; }
  catch { throw new StoreError('Cursor không hợp lệ.'); }
}

export async function listRecords(db, owner, { kind, from = '', to = '', cursor = '', limit = 500 }) {
  assertKind(kind); assertDate(from, 'Từ ngày'); assertDate(to, 'Đến ngày');
  const size = Math.max(1, Math.min(MAX_PAGE, Number(limit) || 500));
  const where = ['owner_uid = ?1', 'kind = ?2'], args = [owner, kind];
  if (from) { args.push(from); where.push(`date >= ?${args.length}`); }
  if (to) { args.push(to); where.push(`date <= ?${args.length}`); }
  const after = decodeCursor(cursor);
  if (after) { args.push(after.date, after.id); where.push(`(date > ?${args.length - 1} OR (date = ?${args.length - 1} AND id > ?${args.length}))`); }
  args.push(size + 1);
  const rowQuery = db.prepare(`SELECT id, date, updated_at, body FROM records WHERE ${where.join(' AND ')} ORDER BY date, id LIMIT ?${args.length}`).bind(...args);
  // Use one D1 transaction so the row page and its change-feed checkpoint are consistent.
  const [counter, { results }] = await db.batch([seqQuery(db), rowQuery]);
  const seq = counter.results[0]?.value ?? 0;
  const page = results.slice(0, size);
  const last = page.at(-1);
  return { rows: page.map(parse), next_cursor: results.length > size ? encodeCursor(last.date, last.id) : null, seq };
}

export async function changesSince(db, owner, since, limit = 500) {
  const size = Math.max(1, Math.min(MAX_PAGE, Number(limit) || 500));
  const from = Math.max(0, Number(since) || 0);
  const { results } = await db.prepare('SELECT kind, id, date, updated_at, body, seq FROM records WHERE owner_uid = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3').bind(owner, from, size + 1).all();
  const page = results.slice(0, size);
  // Rows sharing one seq are written by one batch; never cut a batch in half.
  const cut = results.length > size ? page.filter(r => r.seq < results[size].seq) : page;
  if (results.length > size && !cut.length) throw new StoreError('Lô thay đổi quá lớn để đồng bộ.', 500);
  const next = cut.length ? cut.at(-1).seq : from;
  return { changes: cut.map(r => ({ kind: r.kind, row: parse(r) })), seq: next, more: results.length > size };
}

// items: [{ record, expected?: string, insertOnly?: boolean }]
// expected → the stored updated_at must equal it (fails the whole batch otherwise).
// insertOnly → keep an existing row untouched (import, safe to retry).
// newerOnly → insert, or replace only when the incoming updated_at is later (migration re-runs).
export async function saveRecords(db, owner, kind, items, now = Date.now(), noteAuthor = null) {
  assertKind(kind);
  const notes = kind === 'CoachNotes';
  if (notes && !noteAuthor) throw new StoreError('Bạn không có quyền ghi nhận xét.', 403, 'forbidden');
  if (!Array.isArray(items) || !items.length || items.length > MAX_WRITE) throw new StoreError(`Mỗi lần lưu từ 1 đến ${MAX_WRITE} mục.`);
  const cleans = items.map(i => ({ ...i, clean: cleanForKind(kind, i?.record, { strict: !i?.insertOnly && !i?.newerOnly }) }));
  const ids = cleans.map(c => c.clean.id);
  if (new Set(ids).size !== cleans.length) throw new StoreError('Trùng ID trong lần lưu.');
  const stmts = [];
  if (notes && !noteAuthor.admin) {
    // Check assignment and every existing note before any row in the batch changes.
    stmts.push(db.prepare(`INSERT INTO coach_note_guard (ok) SELECT
      EXISTS (SELECT 1 FROM trainer_clients WHERE client_uid = ?1 AND trainer_uid = ?2)
      AND NOT EXISTS (
        SELECT 1 FROM json_each(?3) ids JOIN records r
          ON r.owner_uid = ?1 AND r.kind = 'CoachNotes' AND r.id = ids.value
        WHERE json_extract(r.body, '$.author_uid') IS NOT ?2
      )`).bind(owner, noteAuthor.uid, JSON.stringify(ids)));
    stmts.push(db.prepare('DELETE FROM coach_note_guard'));
  }
  stmts.push(db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'seq'"));
  const seqExpr = "(SELECT value FROM counters WHERE name = 'seq')";
  const writeIndex = [];
  for (const { clean, expected, insertOnly, newerOnly } of cleans) {
    if (notes) {
      clean.author_uid = noteAuthor.uid;
      clean.author_name = noteAuthor.name;
      clean.created_at = clean.updated_at = new Date(now).toISOString();
      clean.deleted = isDeleted(clean);
    }
    const body = JSON.stringify(clean);
    if (body.length > MAX_RECORD) throw new StoreError('Bản ghi quá lớn.', 413);
    const date = DATED_KINDS.includes(kind) ? clean.date : '', updated = String(clean.updated_at || ''), del = isDeleted(clean) ? 1 : 0;
    if (expected !== undefined && expected !== null && expected !== '') {
      stmts.push(db.prepare('INSERT INTO revision_guard (ok) SELECT coalesce((SELECT updated_at FROM records WHERE owner_uid = ?1 AND kind = ?2 AND id = ?3) = ?4, 0)').bind(owner, kind, clean.id, String(expected)));
    }
    // deleted_at keeps the first time a row was seen deleted; restoring a row clears it.
    const revision = notes ? `CASE WHEN excluded.updated_at > records.updated_at THEN excluded.updated_at
      ELSE strftime('%Y-%m-%dT%H:%M:%fZ', records.updated_at, '+0.001 seconds') END` : 'excluded.updated_at';
    const updatedBody = notes ? `json_set(excluded.body, '$.author_uid', json_extract(records.body, '$.author_uid'),
      '$.author_name', json_extract(records.body, '$.author_name'), '$.created_at', json_extract(records.body, '$.created_at'),
      '$.updated_at', ${revision})` : 'excluded.body';
    const update = `ON CONFLICT (owner_uid, kind, id) DO UPDATE SET date = excluded.date, updated_at = ${revision}, deleted = excluded.deleted, body = ${updatedBody}, seq = excluded.seq, deleted_at = CASE WHEN excluded.deleted = 1 THEN coalesce(records.deleted_at, excluded.deleted_at) ELSE NULL END`;
    const conflict = insertOnly || (notes && newerOnly) ? 'ON CONFLICT (owner_uid, kind, id) DO NOTHING' : newerOnly ? update + ' WHERE excluded.updated_at > records.updated_at' : update;
    const returning = notes ? ' RETURNING id, updated_at, body' : '';
    writeIndex.push(stmts.length);
    stmts.push(db.prepare(`INSERT INTO records (owner_uid, kind, id, date, updated_at, deleted, body, seq, deleted_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ${seqExpr}, ?8) ${conflict}${returning}`).bind(owner, kind, clean.id, date, updated, del, body, del ? now : null));
  }
  stmts.push(db.prepare('DELETE FROM revision_guard'));
  let results;
  try { results = await db.batch(stmts); }
  catch (e) {
    const error = `${e?.message || ''} ${e?.cause?.message || ''}`;
    if (/CHECK constraint failed: coach_note_access/i.test(error)) throw new StoreError('Bạn chỉ được sửa nhận xét của mình cho khách hàng được phân công.', 403, 'forbidden');
    if (/CHECK constraint failed/i.test(error)) throw new StoreError('Mục này đã được sửa trên thiết bị khác. Hãy làm mới rồi mở lại.', 409, 'conflict');
    throw e;
  }
  const written = writeIndex.map(i => notes ? Boolean(results[i]?.results?.length) : (results[i]?.meta?.changes ?? 0) > 0);
  return {
    saved: cleans.filter((_, i) => written[i]).map(c => c.clean.id),
    skipped: cleans.filter((_, i) => !written[i]).map(c => c.clean.id),
    seq: await currentSeq(db),
    ...(notes ? { rows: writeIndex.flatMap(i => (results[i]?.results || []).map(parse)) } : {})
  };
}

export async function registerUser(db, user) {
  await db.prepare('INSERT INTO users (uid, email, display_name, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (uid) DO UPDATE SET email = excluded.email, display_name = excluded.display_name, updated_at = excluded.updated_at')
    .bind(user.uid, user.email || '', user.name || '', new Date().toISOString()).run();
}
export async function userRole(db, uid) {
  return (await db.prepare('SELECT role FROM users WHERE uid = ?1').bind(uid).first('role')) ?? 'client';
}
export async function listUsers(db, adminUid) {
  const { results } = await db.prepare(`SELECT u.uid, u.email, u.display_name, u.updated_at,
    CASE WHEN u.uid = ?1 THEN 'admin' ELSE u.role END AS role,
    (SELECT json_group_array(trainer_uid) FROM (
      SELECT trainer_uid FROM trainer_clients WHERE client_uid = u.uid ORDER BY created_at, trainer_uid
    )) AS trainer_uids
    FROM users u ORDER BY u.email LIMIT 1000`).bind(adminUid).all();
  return results.map(user => {
    const trainer_uids = JSON.parse(user.trainer_uids);
    return { ...user, trainer_uids, trainer_uid: trainer_uids[0] ?? '' };
  });
}
export async function setUserRole(db, uid, role) {
  const remove = role === 'trainer' ? 'client_uid' : 'trainer_uid';
  const [result] = await db.batch([
    db.prepare('UPDATE users SET role = ?1 WHERE uid = ?2').bind(role, uid),
    db.prepare(`DELETE FROM trainer_clients WHERE ${remove} = ?1`).bind(uid)
  ]);
  if (!result.meta.changes) throw new StoreError('Không tìm thấy tài khoản.', 404);
}
export async function assignTrainer(db, clientUid, trainerUid, now) {
  const validRoles = `EXISTS (SELECT 1 FROM users WHERE uid = ?1 AND role = 'client')
    AND EXISTS (SELECT 1 FROM users WHERE uid = ?2 AND role = 'trainer')`;
  const [, { results: [status] }] = await db.batch([
    db.prepare(`INSERT INTO trainer_clients (client_uid, trainer_uid, created_at)
      SELECT ?1, ?2, ?3 WHERE ${validRoles}
      AND (SELECT count(*) FROM trainer_clients WHERE client_uid = ?1) < 2
      ON CONFLICT (client_uid, trainer_uid) DO NOTHING`).bind(clientUid, trainerUid, now),
    db.prepare(`SELECT (${validRoles}) AS valid_roles,
      EXISTS (SELECT 1 FROM trainer_clients WHERE client_uid = ?1 AND trainer_uid = ?2) AS assigned`).bind(clientUid, trainerUid)
  ]);
  if (!status.valid_roles) throw new StoreError('Hãy chọn đúng tài khoản khách hàng và huấn luyện viên.', 403, 'forbidden');
  if (!status.assigned) throw new StoreError('Học viên này đã có tối đa 2 huấn luyện viên.', 409);
}
export async function unassignTrainer(db, clientUid, trainerUid) {
  const sql = 'DELETE FROM trainer_clients WHERE client_uid = ?1';
  if (trainerUid === undefined) await db.prepare(sql).bind(clientUid).run();
  else await db.prepare(sql + ' AND trainer_uid = ?2').bind(clientUid, trainerUid).run();
}
export async function canAccessAssignedClient(db, trainerUid, clientUid) {
  return Boolean(await db.prepare(`SELECT 1 FROM trainer_clients tc
    JOIN users u ON u.uid = tc.trainer_uid AND u.role = 'trainer'
    WHERE tc.client_uid = ?1 AND tc.trainer_uid = ?2`).bind(clientUid, trainerUid).first());
}
export async function listTrainerClients(db, trainerUid) {
  const { results } = await db.prepare(`SELECT u.uid, u.email, u.display_name FROM trainer_clients tc
    JOIN users u ON u.uid = tc.client_uid WHERE tc.trainer_uid = ?1 ORDER BY u.email, u.uid`).bind(trainerUid).all();
  return results;
}

// Per-kind count and SHA-256 over sorted "id|updated_at|deleted" lines, so the
// migration tool can compare Firestore and D1 without shipping every row back.
export async function reconcile(db, owner) {
  const out = {};
  for (const kind of KINDS) {
    const { results } = await db.prepare('SELECT id, updated_at, deleted FROM records WHERE owner_uid = ?1 AND kind = ?2 ORDER BY id').bind(owner, kind).all();
    out[kind] = { count: results.length, hash: await fingerprint(results) };
  }
  return out;
}

// Meal photos: immutable once stored, readable by the owner (or admin) on any device for 7 days.
export async function savePhoto(db, owner, photo, now = Date.now()) {
  let p;
  try { p = validatePhoto(photo); } catch (e) { throw new StoreError(e.message || 'Ảnh không hợp lệ.'); }
  const created = Date.parse(p.created_at);
  // Never trust a client clock to extend retention: at most 7 days from now.
  const expires = Math.min(Number.isFinite(created) ? created + PHOTO_RETENTION_MS : Infinity, now + PHOTO_RETENTION_MS);
  if (expires <= now) throw new StoreError('Ảnh đã quá hạn lưu 7 ngày.', 410, 'photo/expired');
  const r = await db.prepare('INSERT INTO photos (owner_uid, id, meal_id, data_url, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (owner_uid, id) DO NOTHING')
    .bind(owner, p.id, p.meal_id, p.data_url, p.created_at, expires).run();
  return { saved: (r.meta?.changes ?? 0) > 0, expires_at: expires };
}
export async function getPhoto(db, owner, id, now = Date.now()) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(String(id || ''))) throw new StoreError('ID ảnh không hợp lệ.');
  const row = await db.prepare('SELECT id, meal_id, data_url, created_at, expires_at FROM photos WHERE owner_uid = ?1 AND id = ?2 AND expires_at > ?3').bind(owner, id, now).first();
  if (!row) throw new StoreError('Ảnh không còn được lưu (ảnh chỉ giữ 7 ngày).', 404, 'photo/not-found');
  return { id: row.id, meal_id: row.meal_id, data_url: row.data_url, created_at: row.created_at };
}
export async function purgeExpiredPhotos(db, now = Date.now()) {
  const r = await db.prepare('DELETE FROM photos WHERE expires_at <= ?1').bind(now).run();
  return r.meta?.changes ?? 0;
}

export const DELETED_RETENTION_MS = 60 * 24 * 60 * 60 * 1000;
// Soft-deleted rows are kept 60 days (every device has synced the deletion and the admin can
// still restore by mistake), then removed for good by the daily cron.
export async function purgeDeletedRecords(db, now = Date.now()) {
  const r = await db.prepare('DELETE FROM records WHERE deleted = 1 AND deleted_at IS NOT NULL AND deleted_at <= ?1').bind(now - DELETED_RETENTION_MS).run();
  return r.meta?.changes ?? 0;
}
