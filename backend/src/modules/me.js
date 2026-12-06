import { route, bad, forbidden, notFound, conflict, setCookie } from '../lib/http.js';
import { db } from '../db/index.js';
import { vapidPublicKey, sendPush } from '../lib/webpush.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { str, oneOf, passwordIssue, publicUser, pick, limit, isUuid, normalizePhone, imageUrl } from '../lib/util.js';
import { authn, audit, notify, isStaff, COOKIE } from './common.js';

const LANGS = ['uz', 'ru', 'en'];

// ---- Profil ----
route('PATCH', '/me', authn, async (ctx) => {
  const b = ctx.body, patch = {};
  if (b.first_name !== undefined) patch.first_name = str(b.first_name, { min: 2, max: 60, field: 'first_name' });
  if (b.last_name !== undefined) patch.last_name = str(b.last_name, { min: 2, max: 60, field: 'last_name' });
  if (b.phone !== undefined) patch.phone = normalizePhone(b.phone) || (() => { throw bad('invalid_phone'); })();
  if (b.region !== undefined) patch.region = str(b.region, { max: 80 });
  if (b.bio !== undefined) patch.bio = str(b.bio, { max: 500 });
  if (b.lang !== undefined) patch.lang = oneOf(b.lang, LANGS, 'lang');
  if (b.timezone !== undefined) patch.timezone = str(b.timezone, { max: 60 });
  if (b.gender !== undefined) patch.gender = b.gender === null ? null : oneOf(b.gender, ['male', 'female'], 'gender');
  if (b.birth_date !== undefined) {
    if (b.birth_date === null || b.birth_date === '') patch.birth_date = null;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(b.birth_date) && new Date(b.birth_date) < new Date()) patch.birth_date = b.birth_date;
    else throw bad('invalid_birth_date');
  }
  if (b.avatar_url !== undefined) {
    try { patch.avatar_url = imageUrl(b.avatar_url); } catch { throw bad('invalid_avatar_url'); }
  }
  if (b.referee_profile !== undefined && ['referee', 'chief_referee'].includes(ctx.user.role)) {
    const p = b.referee_profile || {};
    patch.referee_profile = {
      license: str(p.license, { max: 80 }), category: str(p.category, { max: 40 }),
      experience_years: Math.max(0, Math.min(70, Number(p.experience_years) || 0)),
      sports: Array.isArray(p.sports) ? p.sports.map((x) => String(x).slice(0, 40)).slice(0, 30) : [],
    };
  }
  if (b.settings && typeof b.settings === 'object') {
    const cur = ctx.user.settings || {};
    const next = { ...cur };
    if (b.settings.notify) next.notify = { ...(cur.notify || {}), ...pick(b.settings.notify, ['mute', 'email', 'push', 'sound']) };
    if (b.settings.privacy) next.privacy = { ...(cur.privacy || {}), ...pick(b.settings.privacy, ['profile_visible', 'show_stats', 'searchable']) };
    if (b.settings.referee) next.referee = { ...(cur.referee || {}), ...pick(b.settings.referee, ['qualification', 'certificate_no', 'availability']) };
    if (b.settings.region) next.region = { ...(cur.region || {}), ...pick(b.settings.region, ['date_format', 'currency']) };
    patch.settings = next;
  }
  if (b.district !== undefined || b.address !== undefined) {
    const st = patch.settings || { ...(ctx.user.settings || {}) };
    st.location = { ...(st.location || {}), ...(b.district !== undefined ? { district: str(b.district, { max: 80 }) } : {}), ...(b.address !== undefined ? { address: str(b.address, { max: 200 }) } : {}) };
    patch.settings = st;
  }
  const [u] = Object.keys(patch).length ? await db.update('users', { id: ctx.user.id }, patch) : [ctx.user];
  return { user: publicUser(u) };
});

// ---- Rollar: bitta hisob ishtirokchi, tashkilotchi va hakam bo'la oladi; faol rol almashtiriladi ----
const SWITCHABLE = ['participant', 'organizer', 'referee'];
route('POST', '/me/roles', authn, async (ctx) => {
  const role = oneOf(ctx.body.role, SWITCHABLE, 'role');
  if (!SWITCHABLE.includes(ctx.user.role)) throw forbidden('role_forbidden');
  const roles = [...new Set([...(ctx.user.settings?.roles || []), ctx.user.role, role])];
  const [u] = await db.update('users', { id: ctx.user.id }, { role, settings: { ...(ctx.user.settings || {}), roles } });
  await audit(ctx, 'user.role_add', 'user', ctx.user.id, { before: { role: ctx.user.role }, after: { role, roles } });
  return { user: publicUser(u) };
});

route('POST', '/me/role', authn, async (ctx) => {
  const have = publicUser(ctx.user).roles;
  const role = oneOf(ctx.body.role, have, 'role');
  if (role === ctx.user.role) return { user: publicUser(ctx.user) };
  // Super Admin ham oddiy foydalanuvchi: istalgan rolga o'tadi va qaytadi (admin belgisi settings.admin'da saqlanadi)
  const wasAdmin = publicUser(ctx.user).is_admin;
  const [u] = await db.update('users', { id: ctx.user.id }, wasAdmin ? { role, settings: { ...(ctx.user.settings || {}), admin: true } } : { role });
  await audit(ctx, 'user.role_switch', 'user', ctx.user.id, { before: { role: ctx.user.role }, after: { role } });
  return { user: publicUser(u) };
});

// ---- Foydalanuvchi qidirish (jamoaga taklif uchun): ism yoki email bo'yicha ----
route('GET', '/users/search', authn, limit('usearch', 60, 600000), async (ctx) => {
  const q = String(ctx.query.q || '').trim().toLowerCase();
  if (q.length < 3) return { items: [] };
  const exclude = new Set([ctx.user.id]);
  if (isUuid(ctx.query.team_id)) for (const m of await db.select('team_members', { where: { team_id: ctx.query.team_id } })) exclude.add(m.user_id);
  const all = await db.select('users', { where: { status: 'active', deleted_at: null }, limit: 3000 });
  const items = all.filter((u) => !exclude.has(u.id) && SWITCHABLE.includes(u.role))
    .filter((u) => u.email.toLowerCase() === q || (u.settings?.privacy?.searchable !== false && (`${u.first_name} ${u.last_name}`.toLowerCase().includes(q) || `${u.last_name} ${u.first_name}`.toLowerCase().includes(q))))
    .slice(0, 8).map((u) => ({ id: u.id, name: `${u.first_name} ${u.last_name}`.trim(), region: u.region || '', avatar_url: u.avatar_url || null, email: u.email.replace(/^(.).*(@.*)$/, '$1***$2') }));
  return { items };
});

route('POST', '/me/password', authn, limit('pw', 10, 3600000), async (ctx) => {
  const { current_password, new_password } = ctx.body;
  const issue = passwordIssue(new_password);
  if (issue) throw bad(issue);
  if (ctx.user.password_hash && !verifyPassword(String(current_password || ''), ctx.user.password_hash)) throw bad('invalid_credentials');
  await db.update('users', { id: ctx.user.id }, { password_hash: hashPassword(new_password) });
  const others = await db.select('sessions', { where: { user_id: ctx.user.id, revoked: false } });
  for (const s of others) if (s.id !== ctx.session.id) await db.update('sessions', { id: s.id }, { revoked: true });
  await audit(ctx, 'auth.password_changed', 'user', ctx.user.id);
  await notify(ctx.user.id, 'security.password_changed', { ip: ctx.ip }, { important: true });
  return { ok: true };
});

route('GET', '/me/sessions', authn, async (ctx) => {
  const list = await db.select('sessions', { where: { user_id: ctx.user.id, revoked: false }, order: ['last_seen_at', 'desc'], limit: 50 });
  return { sessions: list.filter((s) => new Date(s.expires_at) > new Date()).map((s) => ({ id: s.id, user_agent: s.user_agent, ip: s.ip, created_at: s.created_at, last_seen_at: s.last_seen_at, current: s.id === ctx.session.id })) };
});

route('DELETE', '/me/sessions/:id', authn, async (ctx) => {
  const s = await db.one('sessions', { id: ctx.params.id, user_id: ctx.user.id });
  if (!s) throw notFound();
  await db.update('sessions', { id: s.id }, { revoked: true });
  if (s.id === ctx.session.id) setCookie(ctx.res, COOKIE, '', { maxAge: 0 });
  return { ok: true };
});

route('POST', '/me/sessions/revoke-others', authn, async (ctx) => {
  const list = await db.select('sessions', { where: { user_id: ctx.user.id, revoked: false } });
  for (const s of list) if (s.id !== ctx.session.id) await db.update('sessions', { id: s.id }, { revoked: true });
  return { ok: true };
});

route('GET', '/me/security-history', authn, async (ctx) => {
  const logs = await db.select('audit_logs', { where: { actor_id: ctx.user.id }, order: ['created_at', 'desc'], limit: 30 });
  return { items: logs.filter((l) => l.action.startsWith('auth.')).map((l) => ({ action: l.action, ip: l.ip, created_at: l.created_at })) };
});

route('GET', '/me/export', authn, async (ctx) => {
  const [applications, teams, notifications] = await Promise.all([
    db.select('applications', { where: { applicant_id: ctx.user.id } }),
    db.select('team_members', { where: { user_id: ctx.user.id } }),
    db.select('notifications', { where: { user_id: ctx.user.id }, limit: 500 }),
  ]);
  return { __raw: true, type: 'application/json; charset=utf-8', disposition: 'attachment; filename="sportturnir-my-data.json"', body: JSON.stringify({ profile: publicUser(ctx.user), applications, teams, notifications }, null, 2) };
});

route('POST', '/me/delete-request', authn, async (ctx) => {
  const settings = { ...(ctx.user.settings || {}), delete_requested_at: new Date().toISOString() };
  await db.update('users', { id: ctx.user.id }, { settings });
  await audit(ctx, 'account.delete_requested', 'user', ctx.user.id);
  const admins = await db.select('users', { where: { role: 'superadmin' } });
  for (const a of admins) await notify(a.id, 'moderation.delete_request', { user_id: ctx.user.id, name: `${ctx.user.first_name} ${ctx.user.last_name}` });
  return { ok: true };
});

// ---- Bildirishnomalar ----
route('GET', '/notifications', authn, async (ctx) => {
  const where = { user_id: ctx.user.id };
  if (ctx.query.archived === '1') where.archived = true; else where.archived = false;
  if (ctx.query.unread === '1') where.read = false;
  if (ctx.query.important === '1') where.important = true;
  let items = await db.select('notifications', { where, order: ['created_at', 'desc'], limit: 200 });
  if (ctx.query.category) items = items.filter((n) => n.type.startsWith(ctx.query.category + '.') || n.type === ctx.query.category);
  const unread = await db.count('notifications', { user_id: ctx.user.id, read: false, archived: false });
  return { items, unread };
});

route('POST', '/notifications/read', authn, async (ctx) => {
  const where = { user_id: ctx.user.id, read: false };
  if (Array.isArray(ctx.body.ids) && ctx.body.ids.length) where.id = { in: ctx.body.ids.filter(isUuid) };
  await db.update('notifications', where, { read: true });
  return { ok: true };
});

route('POST', '/notifications/:id/archive', authn, async (ctx) => {
  const n = await db.one('notifications', { id: ctx.params.id, user_id: ctx.user.id });
  if (!n) throw notFound();
  await db.update('notifications', { id: n.id }, { archived: ctx.body.archived !== false, read: true });
  return { ok: true };
});

// ---- Xabarlashuv ----
async function canMessage(a, b) {
  if (isStaff(a) || isStaff(b)) return true;
  // umumiy musobaqa: biri tashkilotchi, ikkinchisi ariza egasi yoki tayinlangan hakam
  const mine = async (org, other) => {
    const comps = await db.select('competitions', { where: { organizer_id: org.id } });
    if (!comps.length) return false;
    const ids = comps.map((c) => c.id);
    if (await db.count('applications', { competition_id: { in: ids }, applicant_id: other.id })) return true;
    const ms = await db.select('matches', { where: { competition_id: { in: ids }, referee_id: other.id }, limit: 1 });
    return ms.length > 0;
  };
  if (a.role === 'organizer' && await mine(a, b)) return true;
  if (b.role === 'organizer' && await mine(b, a)) return true;
  // oldin yozishgan bo'lsa (javob berish)
  return (await db.count('messages', { from_id: b.id, to_id: a.id })) > 0;
}

route('GET', '/messages/threads', authn, async (ctx) => {
  const me = ctx.user.id;
  const [sent, recv] = await Promise.all([db.select('messages', { where: { from_id: me }, order: ['created_at', 'desc'], limit: 300 }), db.select('messages', { where: { to_id: me }, order: ['created_at', 'desc'], limit: 300 })]);
  const map = new Map();
  for (const m of [...sent, ...recv].sort((x, y) => (x.created_at < y.created_at ? 1 : -1))) {
    const other = m.from_id === me ? m.to_id : m.from_id;
    if (!map.has(other)) map.set(other, { user_id: other, last: m.body, at: m.created_at, unread: 0 });
    if (m.to_id === me && !m.read_at) map.get(other).unread++;
  }
  const ids = [...map.keys()];
  const users = ids.length ? await db.select('users', { where: { id: { in: ids } } }) : [];
  return { threads: [...map.values()].map((t) => { const u = users.find((x) => x.id === t.user_id); return { ...t, name: u ? `${u.first_name} ${u.last_name}` : '—', role: u?.role }; }) };
});

route('GET', '/messages/with/:userId', authn, async (ctx) => {
  const other = ctx.params.userId, me = ctx.user.id;
  if (!isUuid(other)) throw notFound();
  const [a, b] = await Promise.all([db.select('messages', { where: { from_id: me, to_id: other }, limit: 300 }), db.select('messages', { where: { from_id: other, to_id: me }, limit: 300 })]);
  await db.update('messages', { from_id: other, to_id: me, read_at: null }, { read_at: new Date().toISOString() });
  const u = await db.one('users', { id: other });
  const items = [...a, ...b].sort((x, y) => (x.created_at > y.created_at ? 1 : -1)).slice(-200);
  return { items, user: u ? { id: u.id, name: `${u.first_name} ${u.last_name}`, role: u.role } : null };
});

route('POST', '/messages', authn, limit('msg', 60, 600000), async (ctx) => {
  const to = ctx.body.to_id;
  if (!isUuid(to) || to === ctx.user.id) throw bad('invalid_recipient');
  const body = str(ctx.body.body, { min: 1, max: 2000, field: 'body' });
  const rcpt = await db.one('users', { id: to });
  if (!rcpt || rcpt.status === 'blocked') throw notFound('user_not_found');
  if (!(await canMessage(ctx.user, rcpt))) throw forbidden('cannot_message');
  const m = await db.insert('messages', { from_id: ctx.user.id, to_id: to, body, read_at: null });
  await notify(to, 'message.new', { from: `${ctx.user.first_name} ${ctx.user.last_name}`, from_id: ctx.user.id });
  return { message: m };
});

route('GET', '/organizers', authn, async (ctx) => {
  // ishtirokchi yozishi mumkin bo'lgan tashkilotchilar: ariza topshirgan musobaqalarniki
  const apps = await db.select('applications', { where: { applicant_id: ctx.user.id } });
  const comps = apps.length ? await db.select('competitions', { where: { id: { in: apps.map((a) => a.competition_id) } } }) : [];
  const orgIds = [...new Set(comps.map((c) => c.organizer_id))];
  const users = orgIds.length ? await db.select('users', { where: { id: { in: orgIds } } }) : [];
  return { items: users.map((u) => ({ id: u.id, name: `${u.first_name} ${u.last_name}` })) };
});

// ---- Shikoyat va apellyatsiya ----
route('POST', '/reports', authn, limit('report', 20, 3600000), async (ctx) => {
  const b = ctx.body;
  const kind = oneOf(b.kind || 'complaint', ['complaint', 'appeal'], 'kind');
  const target_type = oneOf(b.target_type || 'other', ['competition', 'user', 'team', 'match', 'other'], 'target_type');
  const reason = str(b.reason, { min: 5, max: 2000, field: 'reason' });
  const row = { reporter_id: ctx.user.id, kind, target_type, target_id: isUuid(b.target_id) ? b.target_id : null, competition_id: isUuid(b.competition_id) ? b.competition_id : null, reason, status: 'open' };
  if (target_type === 'match' && row.target_id) {
    const m = await db.one('matches', { id: row.target_id });
    if (m) row.competition_id = m.competition_id;
  }
  const r = await db.insert('reports', row);
  if (kind === 'appeal' && row.competition_id) {
    const c = await db.one('competitions', { id: row.competition_id });
    if (c) for (const rcp of [c.chief_referee_id || c.organizer_id]) await notify(rcp, 'moderation.appeal', { competition_id: c.id, title: c.title }, { important: true });
  }
  return { report: r };
});

route('GET', '/me/reports', authn, async (ctx) => ({ items: await db.select('reports', { where: { reporter_id: ctx.user.id }, order: ['created_at', 'desc'], limit: 100 }) }));
void conflict;

// ---- Push obunalari ----
route('GET', '/push/key', async () => ({ key: vapidPublicKey() }));
route('POST', '/me/push', authn, async (ctx) => {
  const sub = ctx.body.subscription || {};
  let host; try { host = new URL(sub.endpoint); } catch { throw bad('invalid_subscription'); }
  if (host.protocol !== 'https:' || !sub.keys?.p256dh || !sub.keys?.auth) throw bad('invalid_subscription');
  const u = await db.one('users', { id: ctx.user.id });
  const list = (u.settings?.push || []).filter((x) => x.endpoint !== sub.endpoint);
  list.push({ endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, ua: String(ctx.req.headers['user-agent'] || '').slice(0, 120), at: new Date().toISOString() });
  await db.update('users', { id: u.id }, { settings: { ...(u.settings || {}), push: list.slice(-5) } });
  return { ok: true, devices: Math.min(list.length, 5) };
});
route('DELETE', '/me/push', authn, async (ctx) => {
  const u = await db.one('users', { id: ctx.user.id });
  const ep = ctx.query.endpoint;
  await db.update('users', { id: u.id }, { settings: { ...(u.settings || {}), push: (u.settings?.push || []).filter((x) => ep ? x.endpoint !== ep : false) } });
  return { ok: true };
});
route('POST', '/me/push/test', authn, limit('pushtest', 6, 600000), async (ctx) => {
  const u = await db.one('users', { id: ctx.user.id });
  if (!(u.settings?.push || []).length) throw bad('push_not_enabled');
  for (const sub of u.settings.push) await sendPush(sub, { type: 'system.test', data: {}, lang: u.lang || 'uz', url: '/app/notifications' }).catch(() => {});
  return { ok: true };
});
