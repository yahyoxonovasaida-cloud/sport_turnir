import { route, bad, forbidden, notFound, conflict } from '../lib/http.js';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { str, oneOf, isUuid, publicUser, pick } from '../lib/util.js';
import { mailerStatus } from '../lib/mailer.js';
import { authn, requireRole, strictRole, audit, notify, getSports, resetSportCache, ROLES, publicCompetition } from './common.js';

const admin = [authn, strictRole('superadmin')];
const staff = [authn, strictRole('moderator', 'superadmin')];

// ---------- Super Admin: KPI va ro'yxatlar ----------
route('GET', '/admin/kpis', ...admin, async () => {
  const [users, active, organizers, referees, competitions, liveMatches, payments, openReports, participants, teams] = await Promise.all([
    db.count('users'), db.count('users', { status: 'active' }), db.count('users', { role: 'organizer' }), db.count('users', { role: 'referee' }),
    db.count('competitions', { deleted_at: null }), db.count('matches', { status: 'live' }), db.count('payments', { status: 'PAID' }),
    db.count('reports', { status: 'open' }), db.count('users', { role: 'participant' }), db.count('teams'),
  ]);
  const paid = await db.select('payments', { where: { status: 'PAID' }, limit: 5000 });
  const byCur = {};
  for (const p of paid) byCur[p.currency] = (byCur[p.currency] || 0) + Number(p.amount);
  const since = new Date(Date.now() - 180 * 86400000).toISOString();
  const recent = await db.select('users', { where: { created_at: { gte: since } }, limit: 5000 });
  const monthly = {};
  for (const u of recent) { const k = u.created_at.slice(0, 7); monthly[k] = (monthly[k] || 0) + 1; }
  const comps = await db.select('competitions', { where: { deleted_at: null }, limit: 2000 });
  const sports = await getSports();
  const bySport = {};
  for (const c of comps) { const code = sports.find((s) => s.id === c.sport_id)?.code || 'other'; bySport[code] = (bySport[code] || 0) + 1; }
  return { kpis: { users, active_users: active, organizers, referees, participants, competitions, live_matches: liveMatches, paid_transactions: payments, open_reports: openReports, teams, revenue: byCur }, monthly_registrations: monthly, competitions_by_sport: bySport };
});

route('GET', '/admin/users', ...admin, async (ctx) => {
  const where = {};
  if (ctx.query.role && ROLES.includes(ctx.query.role)) where.role = ctx.query.role;
  if (ctx.query.status) where.status = ctx.query.status;
  let rows = await db.select('users', { where, order: ['created_at', 'desc'], limit: 1000 });
  if (ctx.query.q) { const t = ctx.query.q.toLowerCase(); rows = rows.filter((u) => `${u.first_name} ${u.last_name} ${u.email} ${u.phone || ''}`.toLowerCase().includes(t)); }
  const total = rows.length; const page = Math.max(1, Number(ctx.query.page) || 1); const size = 25;
  return { total, page, size, items: rows.slice((page - 1) * size, page * size).map(publicUser) };
});

route('GET', '/admin/users/:id', ...admin, async (ctx) => {
  const u = isUuid(ctx.params.id) && await db.one('users', { id: ctx.params.id });
  if (!u) throw notFound();
  const [apps, teams, sessions, reports, audits, comps] = await Promise.all([
    db.select('applications', { where: { applicant_id: u.id }, order: ['created_at', 'desc'], limit: 50 }),
    db.select('team_members', { where: { user_id: u.id } }),
    db.select('sessions', { where: { user_id: u.id, revoked: false }, order: ['last_seen_at', 'desc'], limit: 20 }),
    db.select('reports', { where: { reporter_id: u.id }, limit: 50 }),
    db.select('audit_logs', { where: { actor_id: u.id }, order: ['created_at', 'desc'], limit: 50 }),
    db.select('competitions', { where: { organizer_id: u.id }, limit: 50 }),
  ]);
  const payments = await db.select('payments', { where: { user_id: u.id }, limit: 50 });
  const modActions = await db.select('audit_logs', { where: { entity: 'user', entity_id: u.id }, order: ['created_at', 'desc'], limit: 50 });
  await audit(ctx, 'admin.view_user', 'user', u.id);
  return { user: publicUser(u), applications: apps, teams: teams.length, competitions: comps.map((c) => pick(c, ['id', 'title', 'status'])), sessions: sessions.map((s) => pick(s, ['id', 'user_agent', 'ip', 'last_seen_at'])), reports, payments, activity: audits.map((a) => pick(a, ['action', 'entity', 'ip', 'created_at'])), moderation_history: modActions.map((a) => pick(a, ['action', 'reason', 'actor_id', 'created_at'])) };
});

route('PATCH', '/admin/users/:id', ...admin, async (ctx) => {
  const u = isUuid(ctx.params.id) && await db.one('users', { id: ctx.params.id });
  if (!u) throw notFound();
  const reason = str(ctx.body.reason, { min: 3, max: 300, field: 'reason' });
  const patch = {};
  if (ctx.body.role !== undefined) patch.role = oneOf(ctx.body.role, ROLES, 'role');
  if (ctx.body.status !== undefined) patch.status = oneOf(ctx.body.status, ['active', 'restricted', 'blocked'], 'status');
  if (u.id === ctx.user.id && (patch.role || patch.status)) throw conflict('cannot_modify_self');
  if (u.role === 'superadmin' && patch.role && patch.role !== 'superadmin') {
    if ((await db.count('users', { role: 'superadmin' })) <= 1) throw conflict('last_superadmin');
  }
  if (!Object.keys(patch).length) throw bad('nothing_to_update');
  if (patch.role) patch.settings = { ...(u.settings || {}), admin: patch.role === 'superadmin' };
  const [n] = await db.update('users', { id: u.id }, patch);
  if (patch.status === 'blocked') await db.update('sessions', { user_id: u.id, revoked: false }, { revoked: true });
  await audit(ctx, patch.role ? 'admin.role_change' : 'admin.status_change', 'user', u.id, { before: pick(u, Object.keys(patch)), after: patch, reason });
  await notify(u.id, 'security.account_changed', { ...patch }, { important: true });
  return { user: publicUser(n) };
});

// Foydalanuvchini BUTUNLAY o'chirish (qaytarib bo'lmaydi): hisob, sessiyalar, jamoa a'zoligi, arizalar, xabarlar, tashkil qilgan musobaqalar.
// Tasdiqlash uchun email qayta yoziladi. O'zini va boshqa Super Adminlarni o'chirib bo'lmaydi.
route('DELETE', '/admin/users/:id/permanent', ...admin, async (ctx) => {
  const u = isUuid(ctx.params.id) && await db.one('users', { id: ctx.params.id });
  if (!u) throw notFound();
  if (u.id === ctx.user.id) throw conflict('cannot_modify_self');
  if (publicUser(u).is_admin) throw conflict('cannot_delete_admin');
  if (String(ctx.body.confirm || '').trim().toLowerCase() !== u.email.toLowerCase()) throw bad('confirm_mismatch');
  const rm = (table, where) => db.remove(table, where).catch(() => {});
  // Tashkil qilgan musobaqalar (o'yinlar va arizalari bilan)
  for (const c of await db.select('competitions', { where: { organizer_id: u.id } })) {
    await rm('matches', { competition_id: c.id }); await rm('applications', { competition_id: c.id }); await rm('competitions', { id: c.id });
  }
  // Jamoalar: egasi bo'lgan jamoalar a'zolari bilan; boshqa jamoalardagi a'zoligi
  for (const t of await db.select('teams', { where: { owner_id: u.id } })) { await rm('team_members', { team_id: t.id }); await rm('teams', { id: t.id }); }
  await rm('team_members', { user_id: u.id });
  // Arizalar: o'yinlardagi havolalar bo'shatiladi
  for (const a of await db.select('applications', { where: { applicant_id: u.id } })) {
    for (const f of ['a_id', 'b_id', 'winner_id']) await db.update('matches', { [f]: a.id }, { [f]: null }).catch(() => {});
    await rm('applications', { id: a.id });
  }
  await db.update('matches', { referee_id: u.id }, { referee_id: null }).catch(() => {});
  await db.update('competitions', { chief_referee_id: u.id }, { chief_referee_id: null }).catch(() => {});
  await db.update('payments', { user_id: u.id }, { user_id: null }).catch(() => {});
  for (const t of ['sessions', 'notifications', 'reports']) await rm(t, t === 'reports' ? { reporter_id: u.id } : { user_id: u.id });
  await rm('messages', { from_id: u.id }); await rm('messages', { to_id: u.id });
  await rm('email_otps', { email: u.email });
  await rm('users', { id: u.id });
  await audit(ctx, 'admin.user_delete', 'user', u.id, { before: { email: u.email, role: u.role }, reason: 'permanent' });
  return { ok: true };
});

route('GET', '/admin/competitions', ...admin, async (ctx) => {
  const where = { deleted_at: null };
  if (ctx.query.status) where.status = ctx.query.status;
  const rows = await db.select('competitions', { where, order: ['created_at', 'desc'], limit: 300 });
  const sports = await getSports();
  const orgs = rows.length ? await db.select('users', { where: { id: { in: [...new Set(rows.map((c) => c.organizer_id))] } } }) : [];
  return { items: rows.map((c) => { const o = orgs.find((x) => x.id === c.organizer_id); return publicCompetition(c, sports, { organizer: o ? `${o.first_name} ${o.last_name}` : '—', invite_code: undefined }); }) };
});

route('GET', '/admin/audit', ...admin, async (ctx) => {
  const where = {};
  if (ctx.query.action) where.action = { like: ctx.query.action };
  if (isUuid(ctx.query.actor)) where.actor_id = ctx.query.actor;
  const items = await db.select('audit_logs', { where, order: ['created_at', 'desc'], limit: Math.min(300, Number(ctx.query.limit) || 100) });
  const ids = [...new Set(items.map((i) => i.actor_id).filter(Boolean))];
  const users = ids.length ? await db.select('users', { where: { id: { in: ids } } }) : [];
  return { items: items.map((i) => { const u = users.find((x) => x.id === i.actor_id); return { ...i, actor_name: u ? `${u.first_name} ${u.last_name}` : null }; }) };
});

route('GET', '/admin/payments', ...admin, async () => {
  const items = await db.select('payments', { order: ['created_at', 'desc'], limit: 200 });
  return { items, providers: { manual: true, online: false } };
});

route('GET', '/admin/system', ...admin, async () => {
  let dbOk = true;
  try { await db.count('sports'); } catch { dbOk = false; }
  return {
    backend: { ok: true, uptime_s: Math.round(process.uptime()), node: process.version, env: config.isProd ? 'production' : 'development' },
    database: { ok: dbOk, mode: db.mode },
    email: { ...mailerStatus(), note: mailerStatus().configured ? 'ok' : 'APPS_SCRIPT_URL sozlanmagan' },
    google_login: { configured: !!config.googleClientId },
    payments: { connected: false, note: 'To\'lov provayderi ulanmagan; faqat qo\'lda tasdiqlash ishlaydi' },
    e_signature: { connected: false },
    web_push: { connected: false },
    maps: { provider: 'OpenStreetMap (Leaflet)', connected: true },
  };
});

route('POST', '/admin/sports', ...admin, async (ctx) => {
  const b = ctx.body;
  const code = str(b.code, { min: 2, max: 30, field: 'code' }).toLowerCase().replace(/[^a-z0-9_]/g, '');
  const name = { uz: str(b.name_uz, { min: 2, max: 60, field: 'name' }), ru: str(b.name_ru || b.name_uz, { max: 60 }), en: str(b.name_en || b.name_uz, { max: 60 }) };
  const s = await db.insert('sports', { code, name, kind: oneOf(b.kind || 'team', ['team', 'individual'], 'kind'), icon: str(b.icon, { max: 8 }) || '🏅', active: true, config: { points: { win: 3, draw: 1, loss: 0 }, draws: true } });
  resetSportCache();
  await audit(ctx, 'sport.create', 'sport', s.id, { after: { code } });
  return { sport: s };
});

route('PATCH', '/admin/sports/:id', ...admin, async (ctx) => {
  const s = isUuid(ctx.params.id) && await db.one('sports', { id: ctx.params.id });
  if (!s) throw notFound();
  const p = {};
  if (ctx.body.active !== undefined) p.active = !!ctx.body.active;
  if (ctx.body.icon) p.icon = str(ctx.body.icon, { max: 8 });
  if (ctx.body.config?.points) p.config = { ...s.config, points: { win: Number(ctx.body.config.points.win) || 0, draw: Number(ctx.body.config.points.draw) || 0, loss: Number(ctx.body.config.points.loss) || 0 } };
  const [u] = await db.update('sports', { id: s.id }, p);
  resetSportCache();
  await audit(ctx, 'sport.update', 'sport', s.id, { before: pick(s, Object.keys(p)), after: p });
  return { sport: u };
});

// ---------- Moderator ----------
route('GET', '/moderation/dashboard', ...staff, async () => {
  const [open, review, hidden, resolved] = await Promise.all([db.count('reports', { status: 'open' }), db.count('competitions', { status: 'review', deleted_at: null }), db.count('competitions', { moderation: 'hidden', deleted_at: null }), db.count('reports', { status: { in: ['resolved', 'dismissed'] } })]);
  const done = await db.select('reports', { where: { status: { in: ['resolved', 'dismissed'] } }, limit: 500 });
  const avg = done.length ? Math.round(done.reduce((s, r) => s + (new Date(r.updated_at) - new Date(r.created_at)), 0) / done.length / 3600000 * 10) / 10 : 0;
  return { kpis: { open_reports: open, pending_review: review, hidden, resolved, avg_resolution_hours: avg } };
});

route('GET', '/moderation/queue', ...staff, async (ctx) => {
  const status = ctx.query.status || 'open';
  const reports = await db.select('reports', { where: status === 'all' ? {} : { status }, order: ['created_at', 'desc'], limit: 200 });
  const users = reports.length ? await db.select('users', { where: { id: { in: [...new Set(reports.map((r) => r.reporter_id))] } } }) : [];
  const compIds = [...new Set(reports.map((r) => r.competition_id).filter(Boolean))];
  const comps = compIds.length ? await db.select('competitions', { where: { id: { in: compIds } } }) : [];
  const reviewComps = await db.select('competitions', { where: { status: 'review', deleted_at: null }, limit: 100 });
  const sports = await getSports();
  return {
    reports: reports.map((r) => { const u = users.find((x) => x.id === r.reporter_id); return { ...r, reporter: u ? `${u.first_name} ${u.last_name}` : '—', competition: comps.find((c) => c.id === r.competition_id)?.title || null }; }),
    review: reviewComps.map((c) => publicCompetition(c, sports)),
  };
});

route('POST', '/moderation/reports/:id/resolve', ...staff, async (ctx) => {
  const r = isUuid(ctx.params.id) && await db.one('reports', { id: ctx.params.id });
  if (!r) throw notFound();
  const status = oneOf(ctx.body.status, ['resolved', 'dismissed', 'escalated'], 'status');
  const resolution = str(ctx.body.resolution, { min: 3, max: 1000, field: 'resolution' });
  const action = ctx.body.action; // 'hide' | 'restrict' | 'warn' | undefined
  if (action === 'hide' && r.competition_id) { await db.update('competitions', { id: r.competition_id }, { moderation: 'hidden' }); await audit(ctx, 'moderation.hide_competition', 'competition', r.competition_id, { reason: resolution }); }
  if (action === 'restrict' && r.target_type === 'user' && r.target_id) {
    const t = await db.one('users', { id: r.target_id });
    if (t && !['superadmin', 'moderator'].includes(t.role)) { await db.update('users', { id: t.id }, { status: 'restricted' }); await audit(ctx, 'moderation.restrict_user', 'user', t.id, { reason: resolution }); }
  }
  if (action === 'warn' && r.target_type === 'user' && r.target_id) await notify(r.target_id, 'moderation.warning', { reason: resolution }, { important: true });
  const [u] = await db.update('reports', { id: r.id }, { status, resolution, handled_by: ctx.user.id });
  await audit(ctx, 'moderation.report_' + status, 'report', r.id, { after: { status, action }, reason: resolution });
  await notify(r.reporter_id, 'moderation.report_decided', { status, resolution });
  return { report: u };
});

route('POST', '/moderation/competitions/:id/visibility', ...staff, async (ctx) => {
  const c = isUuid(ctx.params.id) && await db.one('competitions', { id: ctx.params.id });
  if (!c) throw notFound();
  const moderation = oneOf(ctx.body.moderation, ['ok', 'hidden'], 'moderation');
  const reason = str(ctx.body.reason, { min: 3, max: 500, field: 'reason' });
  const [u] = await db.update('competitions', { id: c.id }, { moderation });
  await audit(ctx, 'moderation.' + (moderation === 'hidden' ? 'hide' : 'unhide') + '_competition', 'competition', c.id, { before: { moderation: c.moderation }, after: { moderation }, reason });
  await notify(c.organizer_id, moderation === 'hidden' ? 'moderation.hidden' : 'moderation.restored', { competition_id: c.id, title: c.title, reason }, { important: true });
  return { competition: u };
});

route('GET', '/moderation/competitions', ...staff, async () => {
  const rows = await db.select('competitions', { where: { deleted_at: null }, order: ['created_at', 'desc'], limit: 200 });
  const sports = await getSports();
  return { items: rows.map((c) => publicCompetition(c, sports)) };
});

void forbidden; void requireRole;

route('GET', '/admin/contacts', ...admin, async () => ({ items: await db.select('contact_requests', { order: ['created_at', 'desc'], limit: 200 }) }));
route('POST', '/admin/contacts/:id/done', ...admin, async (ctx) => {
  if (!isUuid(ctx.params.id)) throw notFound();
  await db.update('contact_requests', { id: ctx.params.id }, { status: 'done' });
  return { ok: true };
});
