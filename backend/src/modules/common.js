import { db } from '../db/index.js';
import { sendPush } from '../lib/webpush.js';
import { config } from '../config.js';
import { verifyJwt } from '../lib/crypto.js';
import { unauthorized, forbidden, notFound, HttpError } from '../lib/http.js';
import { isUuid } from '../lib/util.js';
import { effectiveConfig } from '../lib/sportRules.js';

export const ROLES = ['participant', 'organizer', 'referee', 'chief_referee', 'moderator', 'superadmin'];
export const SELF_REGISTER_ROLES = ['participant', 'organizer', 'referee'];
export const COOKIE = 'st_session';

// ---- Autentifikatsiya middleware ----
async function loadAuth(ctx) {
  const token = ctx.cookies[COOKIE];
  const payload = token && verifyJwt(token);
  if (!payload) return null;
  const session = await db.one('sessions', { id: payload.sid });
  if (!session || session.revoked || new Date(session.expires_at) < new Date()) return null;
  const user = await db.one('users', { id: session.user_id });
  if (!user || user.deleted_at || user.status === 'blocked' || user.status === 'pending') return null;
  if (Date.now() - new Date(session.last_seen_at).getTime() > 5 * 60000) {
    db.update('sessions', { id: session.id }, { last_seen_at: new Date().toISOString() }).catch(() => {});
  }
  return { user, session };
}

export async function optionalAuth(ctx) {
  const a = await loadAuth(ctx);
  if (a) { ctx.user = a.user; ctx.session = a.session; }
}

export async function authn(ctx) {
  const a = await loadAuth(ctx);
  if (!a) throw unauthorized();
  ctx.user = a.user; ctx.session = a.session;
  // Demo Super Admin hisobi faqat ko'rish uchun: o'zgartirish so'rovlari rad etiladi (ochiq demo orqali kirishdan himoya)
  if (a.user.role === 'superadmin' && a.user.settings?.demo && !['GET', 'HEAD'].includes(ctx.req.method)) throw forbidden('demo_readonly');
}

export const requireRole = (...roles) => (ctx) => {
  if (!ctx.user) throw unauthorized();
  if (ctx.user.role === 'superadmin') return; // Super Admin barcha rol amallarini bajara oladi
  if (!roles.includes(ctx.user.role)) throw forbidden('role_forbidden');
};
// Faqat aynan shu rollar (Super Admin ham qo'shilmaydi) — masalan hakam natijasi
export const strictRole = (...roles) => (ctx) => {
  if (!ctx.user) throw unauthorized();
  if (!roles.includes(ctx.user.role)) throw forbidden('role_forbidden');
};
export const isStaff = (u) => u && ['moderator', 'superadmin'].includes(u.role);

// ---- Audit ----
export async function audit(ctx, action, entity, entityId, { before = null, after = null, reason = null } = {}) {
  try {
    await db.insert('audit_logs', {
      actor_id: ctx.user?.id || null, actor_role: ctx.user?.role || null, action, entity,
      entity_id: entityId ? String(entityId) : null, ip: ctx.ip || null, before, after, reason,
    });
  } catch (e) { console.error('[audit]', e.message); }
}

// ---- Bildirishnoma ----
// Telefon/kompyuterga push (Telegram kabi): foydalanuvchi sozlamalarda yoqgan qurilmalarga yuboriladi
async function pushTo(u, type, data, important) {
  const subs = u.settings?.push || [];
  if (!subs.length || process.env.PUSH === 'off') return;
  const dead = [];
  for (const sub of subs) {
    try { const r = await sendPush(sub, { type, data, lang: u.lang || 'uz', important, url: '/app/notifications' }); if (r.status === 404 || r.status === 410) dead.push(sub.endpoint); } catch { /* tarmoq xatosi — keyingi safar */ }
  }
  if (dead.length) await db.update('users', { id: u.id }, { settings: { ...(u.settings || {}), push: subs.filter((x) => !dead.includes(x.endpoint)) } });
}
const CATEGORY = { application: 'application', payment: 'payment', competition: 'competition', schedule: 'schedule', match: 'match', result: 'result', security: 'security', message: 'message', team: 'team', moderation: 'moderation' };
export async function notify(userId, type, data = {}, { important = false } = {}) {
  try {
    const u = await db.one('users', { id: userId });
    if (!u) return;
    const cat = CATEGORY[type.split('.')[0]] || type;
    const mute = u.settings?.notify?.mute || [];
    if (mute.includes(cat) && !important && cat !== 'security') return;
    await db.insert('notifications', { user_id: userId, type, data, important, read: false, archived: false });
    pushTo(u, type, data, important).catch(() => {});
  } catch (e) { console.error('[notify]', e.message); }
}

export async function notifyMany(userIds, type, data, opts) {
  for (const id of new Set(userIds.filter(Boolean))) await notify(id, type, data, opts);
}

// ---- Sport turlari keshi ----
let sportCache = { at: 0, list: [] };
export async function getSports() {
  if (Date.now() - sportCache.at > 60000 || !sportCache.list.length) {
    sportCache = { at: Date.now(), list: (await db.select('sports', { order: ['code'] })).map((s) => ({ ...s, config: effectiveConfig(s) })) };
  }
  return sportCache.list;
}
export const resetSportCache = () => { sportCache = { at: 0, list: [] }; };

// ---- Musobaqa yordamchilari ----
export async function loadCompetition(id) {
  if (!isUuid(id)) throw notFound('competition_not_found');
  const c = await db.one('competitions', { id });
  if (!c || c.deleted_at) throw notFound('competition_not_found');
  return c;
}

export async function ownCompetition(ctx, id) {
  const c = await loadCompetition(id);
  if (ctx.user.role !== 'superadmin' && c.organizer_id !== ctx.user.id) throw forbidden('not_your_competition');
  return c;
}

export const PUBLIC_STATUSES = ['published', 'registration_open', 'registration_closed', 'scheduled', 'in_progress', 'completed', 'postponed', 'suspended', 'cancelled', 'archived'];

export function isVisibleTo(c, user, code) {
  if (user && (user.id === c.organizer_id || isStaff(user))) return true;
  if (c.moderation === 'hidden') return false;
  if (!PUBLIC_STATUSES.includes(c.status)) return false;
  if (c.visibility === 'public') return true;
  if (c.visibility === 'invite' && code && c.invite_code && code === c.invite_code) return true;
  return false;
}

export function publicCompetition(c, sports, extra = {}) {
  const { invite_code, deleted_at, ...rest } = c;
  const sport = sports?.find((s) => s.id === c.sport_id);
  return { ...rest, sport: sport ? { id: sport.id, code: sport.code, name: sport.name, icon: sport.icon, kind: sport.kind } : null, ...extra };
}

export const TRANSITIONS = {
  draft: ['review', 'published', 'cancelled'],
  review: ['published', 'draft', 'cancelled'],
  published: ['registration_open', 'cancelled', 'postponed'],
  registration_open: ['registration_closed', 'cancelled', 'suspended', 'postponed'],
  registration_closed: ['registration_open', 'scheduled', 'cancelled'],
  scheduled: ['in_progress', 'cancelled', 'postponed', 'suspended'],
  in_progress: ['completed', 'suspended', 'cancelled'],
  completed: ['archived'],
  postponed: ['published', 'registration_open', 'scheduled', 'cancelled'],
  suspended: ['in_progress', 'scheduled', 'cancelled'],
  cancelled: [],
  archived: [],
};

export function rulesFor(comp, sport) {
  const base = sport?.config?.points || { win: 3, draw: 1, loss: 0 };
  const rules = comp.rules || {};
  return { points: { ...base, ...(rules.points || {}) }, tiebreak: rules.tiebreak?.length ? rules.tiebreak : sport?.config?.tiebreak, scoring: sport?.config?.scoring, allowDraw: sport?.config?.draws !== false, groups: rules.groups || 2, advance: rules.advance || 2, match_minutes: rules.match_minutes || sport?.config?.match_minutes || 60 };
}

// Huquqlar: Bosh hakam tayinlangan bo'lsa natijani tasdiqlash/jadvalni tasdiqlash faqat unga (va Super Adminga) tegishli.
// Tayinlanmagan bo'lsa (kichik mahalliy musobaqalar) — tashkilotchi o'rnini bosadi, bu audit jurnalida alohida belgilanadi.
export const isOrganizerOf = (u, c) => !!u && (u.role === 'superadmin' || c.organizer_id === u.id);
export const isChiefOf = (u, c) => !!u && (u.role === 'superadmin' || (u.role === 'chief_referee' && c.chief_referee_id === u.id));
export const canJudge = (u, c) => isChiefOf(u, c) || (!c.chief_referee_id && isOrganizerOf(u, c));
export const isCompStaff = (u, c) => isOrganizerOf(u, c) || isChiefOf(u, c) || isStaff(u);
export const matchVisible = (m, c, u) => m.published !== false || isCompStaff(u, c);

export async function entrantsOf(competitionId, statuses = ['approved']) {
  const apps = await db.select('applications', { where: { competition_id: competitionId, status: { in: statuses } }, order: ['created_at', 'asc'] });
  return apps;
}

// Ariza egalari va jamoa a'zolari (bildirishnoma uchun)
export async function recipientsOfApplication(app) {
  const ids = [app.applicant_id];
  if (app.team_id) {
    const members = await db.select('team_members', { where: { team_id: app.team_id, status: 'active' } });
    ids.push(...members.map((m) => m.user_id));
  }
  return ids;
}

export function toCsv(rows, columns) {
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + [columns.join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\r\n');
}

export { HttpError, config };
