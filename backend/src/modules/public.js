import { route, bad, notFound, forbidden, BUILD } from '../lib/http.js';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { str, num, isUuid, pick, limit } from '../lib/util.js';
import { mailerStatus } from '../lib/mailer.js';
import { authn, optionalAuth, requireRole, audit, getSports, PUBLIC_STATUSES, publicCompetition } from './common.js';

route('GET', '/version', async () => ({ build: BUILD }));
route('GET', '/health', async () => ({ ok: true, db: db.mode, time: new Date().toISOString() }));

route('GET', '/config', async () => ({
  google_client_id: config.googleClientId || null,
  features: {
    google_login: !!config.googleClientId,
    email: mailerStatus().configured,
    require_review: config.requireReview,
    online_payments: false,   // provayder ulanmagan — frontend buni ochiq ko'rsatadi
    e_signature: false,
    web_push: process.env.PUSH !== 'off',
    dev_otp: config.allowDevOtp && !mailerStatus().configured,
  },
}));

route('GET', '/sports', async () => ({ items: await getSports() }));

// ---------- Sport obyektlari ----------
route('GET', '/venues', async (ctx) => {
  const where = { active: true };
  if (ctx.query.region) where.region = ctx.query.region;
  let rows = await db.select('venues', { where, order: ['name', 'asc'], limit: 500 });
  if (ctx.query.kind) rows = rows.filter((v) => v.kind === ctx.query.kind);
  if (ctx.query.q) { const t = ctx.query.q.toLowerCase(); rows = rows.filter((v) => `${v.name} ${v.address || ''}`.toLowerCase().includes(t)); }
  // maydon bandligi: kelgusi 7 kundagi o'yinlar soni
  const now = new Date(), week = new Date(Date.now() + 7 * 86400000);
  const comps = await db.select('competitions', { where: { venue_id: { in: rows.map((v) => v.id) }, deleted_at: null } });
  const ms = comps.length ? await db.select('matches', { where: { competition_id: { in: comps.map((c) => c.id) }, status: 'scheduled', published: { neq: false } } }) : [];
  return { items: rows.map((v) => { const cids = comps.filter((c) => c.venue_id === v.id).map((c) => c.id); const busy = ms.filter((m) => cids.includes(m.competition_id) && m.start_at && new Date(m.start_at) >= now && new Date(m.start_at) <= week).length; return { ...v, matches_next_7d: busy }; }) };
});

function venueInput(b) {
  const o = {};
  if (b.name !== undefined) o.name = str(b.name, { min: 2, max: 120, field: 'name' });
  if (b.address !== undefined) o.address = str(b.address, { max: 250 });
  if (b.region !== undefined) o.region = str(b.region, { max: 80 });
  if (b.kind !== undefined) o.kind = str(b.kind, { max: 40 }) || 'stadium';
  if (b.working_hours !== undefined) o.working_hours = str(b.working_hours, { max: 100 });
  if (b.phone !== undefined) o.phone = str(b.phone, { max: 30 });
  if (b.fields !== undefined) o.fields = num(b.fields, { min: 1, max: 50, field: 'fields' });
  if (b.lat !== undefined) o.lat = b.lat === null || b.lat === '' ? null : num(b.lat, { min: -90, max: 90, field: 'lat' });
  if (b.lng !== undefined) o.lng = b.lng === null || b.lng === '' ? null : num(b.lng, { min: -180, max: 180, field: 'lng' });
  return o;
}

route('POST', '/venues', authn, requireRole('organizer'), async (ctx) => {
  const data = venueInput(ctx.body);
  if (!data.name) throw bad('invalid_name');
  const v = await db.insert('venues', { fields: 1, kind: 'stadium', active: true, created_by: ctx.user.id, ...data });
  await audit(ctx, 'venue.create', 'venue', v.id, { after: data });
  return { venue: v };
});

route('PATCH', '/venues/:id', authn, requireRole('organizer'), async (ctx) => {
  const v = isUuid(ctx.params.id) && await db.one('venues', { id: ctx.params.id });
  if (!v) throw notFound();
  if (ctx.user.role !== 'superadmin' && v.created_by !== ctx.user.id) throw forbidden();
  const [u] = await db.update('venues', { id: v.id }, { ...venueInput(ctx.body), ...(ctx.user.role === 'superadmin' && ctx.body.active !== undefined ? { active: !!ctx.body.active } : {}) });
  await audit(ctx, 'venue.update', 'venue', v.id, { before: v, after: ctx.body });
  return { venue: u };
});

// ---------- Reyting ----------
route('GET', '/rankings', async (ctx) => {
  const sports = await getSports();
  const sport = sports.find((s) => s.code === ctx.query.sport);
  const comps = await db.select('competitions', { where: { deleted_at: null, moderation: 'ok', visibility: 'public', ...(sport ? { sport_id: sport.id } : {}) } });
  const ids = comps.filter((c) => PUBLIC_STATUSES.includes(c.status)).map((c) => c.id);
  if (!ids.length) return { items: [] };
  const ms = (await db.select('matches', { where: { competition_id: { in: ids }, status: 'completed' }, limit: 5000 })).filter((m) => m.published !== false && !m.details?.bye);
  const apps = await db.select('applications', { where: { competition_id: { in: ids } } });
  const appById = new Map(apps.map((a) => [a.id, a]));
  const compById = new Map(comps.map((c) => [c.id, c]));
  const table = new Map();
  const row = (a) => {
    const key = a.team_id || a.applicant_id;
    if (!table.has(key)) table.set(key, { key, name: a.entrant_name, kind: a.team_id ? 'team' : 'athlete', played: 0, won: 0, drawn: 0, lost: 0, points: 0 });
    return table.get(key);
  };
  for (const m of ms) {
    const A = appById.get(m.a_id), B = appById.get(m.b_id); if (!A || !B) continue;
    const c = compById.get(m.competition_id); const sp = sports.find((s) => s.id === c.sport_id);
    const pts = { win: 3, draw: 1, loss: 0, ...(sp?.config?.points || {}), ...(c.rules?.points || {}) };
    const ra = row(A), rb = row(B); const sa = Number(m.score_a), sb = Number(m.score_b);
    ra.played++; rb.played++;
    if (sa > sb) { ra.won++; rb.lost++; ra.points += pts.win; rb.points += pts.loss; }
    else if (sb > sa) { rb.won++; ra.lost++; rb.points += pts.win; ra.points += pts.loss; }
    else { ra.drawn++; rb.drawn++; ra.points += pts.draw; rb.points += pts.draw; }
  }
  const type = ctx.query.type;
  const items = [...table.values()].filter((r) => !type || r.kind === type).sort((a, b) => b.points - a.points || b.won - a.won || a.played - b.played || a.name.localeCompare(b.name)).slice(0, 100).map((r, i) => ({ rank: i + 1, ...r, key: undefined }));
  return { items };
});

// ---------- Ommaviy statistika (faqat haqiqiy hisoblar) ----------
route('GET', '/stats', async () => {
  const [competitions, teams, matches, users] = await Promise.all([
    db.count('competitions', { status: { in: PUBLIC_STATUSES }, deleted_at: null, moderation: 'ok', visibility: 'public' }),
    db.count('teams'), db.count('matches', { status: 'completed' }), db.count('users', { status: 'active' }),
  ]);
  return { competitions, teams, matches, users };
});

// ---------- Global qidiruv ----------
route('GET', '/search', optionalAuth, async (ctx) => {
  const q = String(ctx.query.q || '').trim().toLowerCase();
  if (q.length < 2) return { competitions: [], teams: [], venues: [], athletes: [] };
  const sports = await getSports();
  const [comps, teams, venues, users] = await Promise.all([
    db.select('competitions', { where: { status: { in: PUBLIC_STATUSES }, deleted_at: null, moderation: 'ok', visibility: 'public' }, limit: 500 }),
    db.select('teams', { limit: 500 }), db.select('venues', { where: { active: true }, limit: 500 }),
    db.select('users', { where: { status: 'active', role: 'participant' }, limit: 500 }),
  ]);
  return {
    competitions: comps.filter((c) => `${c.title} ${c.region || ''}`.toLowerCase().includes(q)).slice(0, 8).map((c) => publicCompetition(c, sports)),
    teams: teams.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 8).map((t) => ({ id: t.id, name: t.name, region: t.region })),
    venues: venues.filter((v) => `${v.name} ${v.address || ''}`.toLowerCase().includes(q)).slice(0, 8).map((v) => pick(v, ['id', 'name', 'address', 'lat', 'lng'])),
    athletes: users.filter((u) => u.settings?.privacy?.searchable !== false && `${u.first_name} ${u.last_name}`.toLowerCase().includes(q)).slice(0, 8).map((u) => ({ id: u.id, name: `${u.first_name} ${u.last_name}`, region: u.region })),
  };
});

// ---------- Oxirgi natijalar ----------
route('GET', '/results/recent', async () => {
  const comps = await db.select('competitions', { where: { deleted_at: null, moderation: 'ok', visibility: 'public' } });
  const ok = comps.filter((c) => PUBLIC_STATUSES.includes(c.status));
  if (!ok.length) return { items: [] };
  const ms = (await db.select('matches', { where: { competition_id: { in: ok.map((c) => c.id) }, status: 'completed' }, order: ['updated_at', 'desc'], limit: 40 })).filter((m) => m.published !== false && m.a_id && m.b_id).slice(0, 8);
  const apps = ms.length ? await db.select('applications', { where: { id: { in: [...new Set(ms.flatMap((m) => [m.a_id, m.b_id]).filter(Boolean))] } } }) : [];
  const sports = await getSports();
  return { items: ms.map((m) => { const c = ok.find((x) => x.id === m.competition_id); return { id: m.id, competition_id: c.id, competition: c.title, sport: sports.find((s) => s.id === c.sport_id)?.icon, a: apps.find((a) => a.id === m.a_id)?.entrant_name, b: apps.find((a) => a.id === m.b_id)?.entrant_name, score_a: m.score_a, score_b: m.score_b, at: m.start_at }; }) };
});

// ---------- Aloqa ----------
route('POST', '/contact', limit('contact', 5, 3600000), async (ctx) => {
  const b = ctx.body;
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw bad('invalid_email');
  const row = await db.insert('contact_requests', { name: str(b.name, { min: 2, max: 80, field: 'name' }), email, message: str(b.message, { min: 10, max: 2000, field: 'message' }), lang: ['uz', 'ru', 'en'].includes(b.lang) ? b.lang : 'uz', status: 'new' });
  return { ok: true, id: row.id };
});
