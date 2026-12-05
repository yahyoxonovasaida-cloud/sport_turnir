import { route, bad, forbidden, notFound, conflict } from '../lib/http.js';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { uuid, randomCode } from '../lib/crypto.js';
import { str, oneOf, num, isUuid, pick } from '../lib/util.js';
import { computeStandings, DEFAULT_TIEBREAK, TIEBREAK_KEYS } from '../lib/tournament.js';
import { weightClasses, rankResults, swissRounds } from '../lib/engines.js';
import { findConflicts } from '../lib/tournament.js';
import { effectiveConfig } from '../lib/sportRules.js';
import {
  authn, optionalAuth, requireRole, audit, notify, notifyMany, getSports, loadCompetition, ownCompetition, isVisibleTo,
  publicCompetition, TRANSITIONS, rulesFor, entrantsOf, recipientsOfApplication, toCsv, isStaff, PUBLIC_STATUSES,
  isOrganizerOf, isChiefOf, isCompStaff, canJudge, matchVisible,
} from './common.js';

export const FORMATS = ['league', 'knockout', 'group_playoff', 'double_elimination', 'swiss', 'heats', 'judged'];
const TIEBREAKS = TIEBREAK_KEYS;

// ---------- Validatsiya ----------
function normalize(b, existing = {}) {
  const o = {};
  if (b.title !== undefined) o.title = str(b.title, { min: 3, max: 140, field: 'title' });
  if (b.description !== undefined) o.description = str(b.description, { max: 4000 });
  if (b.format !== undefined) o.format = oneOf(b.format, FORMATS, 'format');
  if (b.sport_id !== undefined) { if (!isUuid(b.sport_id)) throw bad('invalid_sport'); o.sport_id = b.sport_id; }
  if (b.banner_url !== undefined) { if (b.banner_url && !/^https:\/\//.test(b.banner_url)) throw bad('invalid_banner_url'); o.banner_url = b.banner_url || null; }
  if (b.contact !== undefined) o.contact = str(b.contact, { max: 200 });
  if (b.region !== undefined) o.region = str(b.region, { max: 80 });
  if (b.venue_text !== undefined) o.venue_text = str(b.venue_text, { max: 200 });
  if (b.venue_id !== undefined) o.venue_id = isUuid(b.venue_id) ? b.venue_id : null;
  if (b.visibility !== undefined) o.visibility = oneOf(b.visibility, ['public', 'private', 'invite'], 'visibility');
  if (b.min_entrants !== undefined) o.min_entrants = num(b.min_entrants, { min: 2, max: 512, field: 'min_entrants' });
  if (b.max_entrants !== undefined) o.max_entrants = num(b.max_entrants, { min: 2, max: 512, field: 'max_entrants' });
  if (b.team_size_min !== undefined) o.team_size_min = num(b.team_size_min, { min: 1, max: 100, field: 'team_size' });
  if (b.team_size_max !== undefined) o.team_size_max = num(b.team_size_max, { min: 1, max: 100, field: 'team_size' });
  if (b.fee !== undefined) o.fee = num(b.fee, { min: 0, max: 1e9, field: 'fee' });
  if (b.currency !== undefined) o.currency = oneOf(b.currency, ['UZS', 'USD', 'RUB', 'EUR'], 'currency');
  for (const k of ['start_date', 'end_date']) if (b[k] !== undefined) {
    if (b[k] && !/^\d{4}-\d{2}-\d{2}$/.test(b[k])) throw bad('invalid_' + k);
    o[k] = b[k] || null;
  }
  if (b.reg_deadline !== undefined) { if (b.reg_deadline && Number.isNaN(Date.parse(b.reg_deadline))) throw bad('invalid_reg_deadline'); o.reg_deadline = b.reg_deadline ? new Date(b.reg_deadline).toISOString() : null; }
  if (b.category !== undefined) {
    const c = b.category || {};
    o.category = {
      entry: oneOf(c.entry || 'team', ['team', 'individual'], 'entry'),
      ...(c.age_min !== undefined && c.age_min !== '' ? { age_min: num(c.age_min, { min: 3, max: 100, field: 'age' }) } : {}),
      ...(c.age_max !== undefined && c.age_max !== '' ? { age_max: num(c.age_max, { min: 3, max: 100, field: 'age' }) } : {}),
      ...(c.gender ? { gender: oneOf(c.gender, ['any', 'male', 'female'], 'gender') } : {}),
      ...(c.level ? { level: str(c.level, { max: 40 }) } : {}),
      ...(c.weight ? { weight: str(c.weight, { max: 40 }) } : {}),
      ...(Array.isArray(c.weight_limits) && c.weight_limits.length ? (() => { const cl = weightClasses(c.weight_limits.slice(0, 20)); return { weight_limits: cl.filter((x) => x.max !== null).map((x) => x.max), weight_classes: cl }; })() : {}),
    };
  }
  if (b.rules !== undefined) {
    const r = b.rules || {};
    o.rules = {
      ...(r.points ? { points: { win: num(r.points.win, { min: 0, max: 10, def: 3 }), draw: num(r.points.draw, { min: 0, max: 10, def: 1 }), loss: num(r.points.loss, { min: 0, max: 10, def: 0 }) } } : {}),
      ...(Array.isArray(r.tiebreak) ? { tiebreak: r.tiebreak.filter((x) => TIEBREAKS.includes(x)) } : {}),
      match_minutes: num(r.match_minutes, { min: 5, max: 600, def: 60 }),
      groups: num(r.groups, { min: 2, max: 16, def: 2 }),
      advance: num(r.advance, { min: 1, max: 8, def: 2 }),
      ...(r.text ? { text: str(r.text, { max: 4000 }) } : {}),
      ...(r.third_place !== undefined ? { third_place: !!r.third_place } : {}),
      ...(r.swiss_rounds ? { swiss_rounds: num(r.swiss_rounds, { min: 1, max: 20, field: 'swiss_rounds' }) } : {}),
      ...(r.lanes ? { lanes: num(r.lanes, { min: 1, max: 12, field: 'lanes' }) } : {}),
      ...(r.per_heat !== undefined && r.per_heat !== '' ? { per_heat: num(r.per_heat, { min: 0, max: 12, field: 'per_heat' }) } : {}),
      ...(r.fastest !== undefined && r.fastest !== '' ? { fastest: num(r.fastest, { min: 0, max: 24, field: 'fastest' }) } : {}),
      ...(r.finalists ? { finalists: num(r.finalists, { min: 2, max: 24, field: 'finalists' }) } : {}),
      ...(r.require_weigh_in !== undefined ? { require_weigh_in: !!r.require_weigh_in } : {}),
      ...(r.source_name ? { source_name: str(r.source_name, { max: 200 }) } : {}),
      ...(r.source_version ? { source_version: str(r.source_version, { max: 80 }) } : {}),
      ...(r.source_date && /^\d{4}-\d{2}-\d{2}$/.test(r.source_date) ? { source_date: r.source_date } : {}),
    };
  }
  if (b.schedule_cfg !== undefined) {
    const s = b.schedule_cfg || {};
    const days = Array.isArray(s.days) ? s.days.map(Number).filter((d) => d >= 0 && d <= 6) : [0, 1, 2, 3, 4, 5, 6];
    const times = Array.isArray(s.times) ? s.times.filter((t) => /^\d{2}:\d{2}$/.test(t)) : ['10:00', '12:00', '14:00', '16:00'];
    o.schedule_cfg = { days: days.length ? days : [6, 0], times: times.length ? times : ['10:00'], fields: num(s.fields, { min: 1, max: 20, def: 1 }), rest_minutes: num(s.rest_minutes, { min: 0, max: 600, def: 30 }) };
  }
  const merged = { ...existing, ...o };
  if (merged.min_entrants && merged.max_entrants && merged.min_entrants > merged.max_entrants) throw bad('min_gt_max');
  if (merged.team_size_min && merged.team_size_max && merged.team_size_min > merged.team_size_max) throw bad('min_gt_max');
  if (merged.start_date && merged.end_date && merged.end_date < merged.start_date) throw bad('end_before_start');
  return o;
}

export function missingForPublish(c) {
  const miss = [];
  if (!c.title || c.title.length < 3) miss.push('title');
  if (!c.sport_id) miss.push('sport_id');
  if (!c.start_date) miss.push('start_date');
  if (!c.end_date) miss.push('end_date');
  if (!c.venue_id && !c.venue_text) miss.push('venue');
  if (c.reg_deadline && c.start_date && c.reg_deadline.slice(0, 10) > c.start_date) miss.push('reg_deadline');
  return miss;
}

async function countsFor(ids) {
  if (!ids.length) return new Map();
  const apps = await db.select('applications', { where: { competition_id: { in: ids }, status: { in: ['approved', 'pending'] } } });
  const m = new Map();
  for (const a of apps) { const x = m.get(a.competition_id) || { approved: 0, pending: 0 }; x[a.status]++; m.set(a.competition_id, x); }
  return m;
}

// ---------- Ommaviy ro'yxat va tafsilot ----------
route('GET', '/competitions', optionalAuth, async (ctx) => {
  const q = ctx.query;
  const sports = await getSports();
  const where = { status: { in: PUBLIC_STATUSES }, moderation: 'ok', visibility: 'public', deleted_at: null };
  if (q.status) where.status = { in: q.status.split(',').filter((s) => PUBLIC_STATUSES.includes(s)) };
  if (q.region) where.region = q.region;
  const sport = sports.find((s) => s.code === q.sport);
  if (sport) where.sport_id = sport.id;
  let rows = await db.select('competitions', { where, order: ['start_date', 'asc'], limit: 500 });
  if (q.q) { const t = q.q.toLowerCase(); rows = rows.filter((c) => `${c.title} ${c.description || ''} ${c.region || ''} ${c.venue_text || ''}`.toLowerCase().includes(t)); }
  if (q.from) rows = rows.filter((c) => c.end_date && c.end_date >= q.from);
  if (q.to) rows = rows.filter((c) => c.start_date && c.start_date <= q.to);
  if (q.fee === 'free') rows = rows.filter((c) => Number(c.fee) === 0);
  if (q.fee === 'paid') rows = rows.filter((c) => Number(c.fee) > 0);
  if (q.entry) rows = rows.filter((c) => (c.category?.entry || 'team') === q.entry);
  if (q.gender) rows = rows.filter((c) => !c.category?.gender || c.category.gender === 'any' || c.category.gender === q.gender);
  if (q.age) { const a = Number(q.age); rows = rows.filter((c) => (!c.category?.age_min || a >= c.category.age_min) && (!c.category?.age_max || a <= c.category.age_max)); }
  const total = rows.length;
  const page = Math.max(1, Number(q.page) || 1), size = Math.min(50, Number(q.size) || 12);
  rows = rows.slice((page - 1) * size, page * size);
  const counts = await countsFor(rows.map((c) => c.id));
  return { total, page, size, items: rows.map((c) => publicCompetition(c, sports, { entrants: counts.get(c.id)?.approved || 0, pending: counts.get(c.id)?.pending || 0 })) };
});

route('GET', '/competitions/:id', optionalAuth, async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!isVisibleTo(c, ctx.user, ctx.query.code)) throw notFound('competition_not_found');
  const sports = await getSports();
  const counts = await countsFor([c.id]);
  const organizer = await db.one('users', { id: c.organizer_id });
  const extra = { entrants: counts.get(c.id)?.approved || 0, pending: counts.get(c.id)?.pending || 0, organizer: organizer ? { id: organizer.id, name: `${organizer.first_name} ${organizer.last_name}` } : null };
  const venue = c.venue_id ? await db.one('venues', { id: c.venue_id }) : null;
  extra.venue = venue ? { id: venue.id, name: venue.name, address: venue.address, lat: venue.lat, lng: venue.lng, fields: venue.fields } : null;
  const chief = c.chief_referee_id ? await db.one('users', { id: c.chief_referee_id }) : null;
  extra.chief_referee = chief ? { id: chief.id, name: `${chief.first_name} ${chief.last_name}` } : null;
  extra.sport_rules = sports.find((x) => x.id === c.sport_id)?.config || null;
  extra.weight_classes = c.category?.weight_classes || [];
  if (ctx.user && (ctx.user.id === c.organizer_id || isStaff(ctx.user))) extra.invite_code = c.invite_code;
  if (ctx.user) {
    const mine = await db.select('applications', { where: { competition_id: c.id, applicant_id: ctx.user.id }, order: ['created_at', 'desc'], limit: 1 });
    extra.my_application = mine[0] || null;
  }
  return { competition: publicCompetition(c, sports, extra), transitions: ctx.user && (ctx.user.id === c.organizer_id || isStaff(ctx.user)) ? TRANSITIONS[c.status] : [] };
});

route('GET', '/competitions/:id/entrants', optionalAuth, async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!isVisibleTo(c, ctx.user, ctx.query.code)) throw notFound('competition_not_found');
  const apps = await entrantsOf(c.id, ['approved', 'withdrawn', 'disqualified']);
  return { items: apps.map((a) => ({ id: a.id, name: a.entrant_name, team_id: a.team_id, group_name: a.group_name, weight_class: a.weight_class, status: a.status })) };
});

route('GET', '/competitions/:id/matches', optionalAuth, async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!isVisibleTo(c, ctx.user, ctx.query.code)) throw notFound('competition_not_found');
  const all = await db.select('matches', { where: { competition_id: c.id }, order: ['start_at', 'asc'] });
  const matches = all.filter((m) => matchVisible(m, c, ctx.user));
  const apps = await db.select('applications', { where: { competition_id: c.id } });
  const name = new Map(apps.map((a) => [a.id, a.entrant_name]));
  const refIds = [...new Set(matches.map((m) => m.referee_id).filter(Boolean))];
  const refs = refIds.length ? await db.select('users', { where: { id: { in: refIds } } }) : [];
  const staff = isCompStaff(ctx.user, c);
  return {
    items: matches.map((m) => ({ ...m, a_name: name.get(m.a_id) || null, b_name: name.get(m.b_id) || null,
      entries: m.details?.entries ? m.details.entries.map((e) => ({ ...e, name: name.get(e.app_id) || null })) : undefined,
      referee_name: (() => { const r = refs.find((x) => x.id === m.referee_id); return r ? `${r.first_name} ${r.last_name}` : null; })(),
      ...(staff ? {} : { referee_id: undefined }) })),
    schedule_status: c.schedule_status,
    hidden: all.length - matches.length,
    conflicts: staff ? findConflicts(matches, { durationMin: c.rules?.match_minutes || 60, restMinutes: 0 }) : undefined,
  };
});

// Natijalar jadvali / g'olib(lar). Format va sport rejimiga qarab: reyting jadvali, setka g'olibi yoki vaqt/ball bo'yicha tartib.
export function championsOf(c, matches, apps) {
  const nameOf = (id) => apps.find((a) => a.id === id)?.entrant_name || null;
  const out = [];
  const groups = [...new Set(matches.map((m) => m.group_name || ''))];
  for (const g of groups) {
    const ms = matches.filter((m) => (m.group_name || '') === g && m.stage !== 'event' && m.stage !== 'heat');
    let final = null;
    if (c.format === 'double_elimination') {
      const gf2 = ms.find((m) => m.label === 'GF2'), gf = ms.find((m) => m.label === 'GF');
      final = gf2 && gf2.status === 'completed' ? gf2 : (gf && gf.status === 'completed' && gf2 && gf2.status === 'cancelled' ? gf : null);
    } else if (c.format === 'knockout' || (c.format === 'group_playoff')) {
      const ko = ms.filter((m) => m.stage === 'knockout' && !m.bracket);
      final = ko.sort((a, b) => b.round - a.round || a.number - b.number)[0] || null;
      if (final && final.status !== 'completed') final = null;
    }
    if (final?.winner_id) out.push({ group: g || null, id: final.winner_id, name: nameOf(final.winner_id) });
  }
  return out;
}

function rankingFromEvents(c, matches, apps, sport) {
  const events = matches.filter((m) => (m.stage === 'heat' || m.stage === 'event') && m.status === 'completed');
  if (!events.length) return { ranking: [], stage: null };
  const maxRound = Math.max(...events.map((m) => m.round));
  const pool = events.filter((m) => m.round === maxRound);
  const order = sport?.config?.order === 'desc' ? 'desc' : 'asc';
  const results = pool.flatMap((m) => (m.details?.results || []).map((r) => ({ id: r.app_id, value: r.value, status: r.status, heat: m.number, lane: (m.details?.entries || []).find((e) => e.app_id === r.app_id)?.lane })));
  const ranked = rankResults(results, { order });
  return { stage: maxRound, ranking: ranked.map((r) => ({ ...r, name: apps.find((a) => a.id === r.id)?.entrant_name || null })) };
}

route('GET', '/competitions/:id/standings', optionalAuth, async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!isVisibleTo(c, ctx.user, ctx.query.code)) throw notFound('competition_not_found');
  const sports = await getSports();
  const sport = sports.find((s) => s.id === c.sport_id);
  const apps = await entrantsOf(c.id, ['approved', 'withdrawn', 'disqualified']);
  const matches = (await db.select('matches', { where: { competition_id: c.id } })).filter((m) => matchVisible(m, c, ctx.user));
  const rules = rulesFor(c, sport);
  const bracketFormats = ['knockout', 'double_elimination'];
  const tableFormats = ['league', 'group_playoff', 'swiss'];
  const table = tableFormats.includes(c.format)
    ? computeStandings(apps.map((a) => ({ id: a.id, name: a.entrant_name, group_name: c.format === 'swiss' || c.format === 'league' ? (a.weight_class || a.group_name) : a.group_name, status: a.status })), matches, rules)
    : [];
  const champions = championsOf(c, matches, apps);
  const ev = ['heats', 'judged'].includes(c.format) ? rankingFromEvents(c, matches, apps, sport) : { ranking: [], stage: null };
  const done = matches.filter((m) => m.status === 'completed').length;
  const swissMatches = matches.filter((m) => m.stage === 'swiss');
  const lastRound = swissMatches.length ? Math.max(...swissMatches.map((m) => m.round)) : 0;
  const swiss = c.format === 'swiss' ? { round: lastRound, total: c.rules?.swiss_rounds || swissRounds(apps.filter((a) => a.status === 'approved').length), round_done: swissMatches.filter((m) => m.round === lastRound).every((m) => ['completed', 'cancelled'].includes(m.status)) } : null;
  const champ = champions.length === 1 ? champions[0].name : null;
  const top = tableFormats.includes(c.format) && c.format !== 'group_playoff' && !table.some((r) => r.group_name) && matches.length && matches.every((m) => ['completed', 'cancelled'].includes(m.status)) ? table.find((r) => r.rank === 1)?.name : null;
  return { table, rules: { points: rules.points, tiebreak: rules.tiebreak || DEFAULT_TIEBREAK, scoring: rules.scoring }, champion: champ || top || (ev.ranking.length && c.status === 'completed' ? ev.ranking.find((r) => r.rank === 1)?.name : null) || null, champions, ranking: ev.ranking, ranking_stage: ev.stage, swiss, progress: { done, total: matches.filter((m) => m.status !== 'cancelled' && !m.conditional).length }, bracket: bracketFormats.includes(c.format) };
});

route('GET', '/competitions/:id/export', authn, async (ctx) => {
  const c = await ownCompetition(ctx, ctx.params.id);
  const type = oneOf(ctx.query.type || 'applications', ['applications', 'standings', 'matches'], 'type');
  const apps = await db.select('applications', { where: { competition_id: c.id } });
  let csv;
  if (type === 'applications') {
    const users = apps.length ? await db.select('users', { where: { id: { in: [...new Set(apps.map((a) => a.applicant_id))] } } }) : [];
    csv = toCsv(apps.map((a) => { const u = users.find((x) => x.id === a.applicant_id) || {}; return { name: a.entrant_name, status: a.status, payment: a.payment_status, applicant: `${u.first_name || ''} ${u.last_name || ''}`.trim(), email: u.email, phone: u.phone, created_at: a.created_at }; }), ['name', 'status', 'payment', 'applicant', 'email', 'phone', 'created_at']);
  } else if (type === 'standings') {
    const sports = await getSports(); const matches = await db.select('matches', { where: { competition_id: c.id } });
    const t = computeStandings(apps.filter((a) => a.status === 'approved').map((a) => ({ id: a.id, name: a.entrant_name, group_name: a.group_name })), matches, rulesFor(c, sports.find((s) => s.id === c.sport_id)));
    csv = toCsv(t, ['group_name', 'rank', 'name', 'played', 'won', 'drawn', 'lost', 'gf', 'ga', 'diff', 'points']);
  } else {
    const matches = await db.select('matches', { where: { competition_id: c.id }, order: ['start_at', 'asc'] });
    const name = new Map(apps.map((a) => [a.id, a.entrant_name]));
    csv = toCsv(matches.map((m) => ({ round: m.round, stage: m.stage, start_at: m.start_at, field: m.field, a: name.get(m.a_id), b: name.get(m.b_id), score: m.status === 'completed' ? `${m.score_a}:${m.score_b}` : '', status: m.status })), ['round', 'stage', 'start_at', 'field', 'a', 'b', 'score', 'status']);
  }
  await audit(ctx, 'competition.export', 'competition', c.id, { after: { type } });
  return { __raw: true, type: 'text/csv; charset=utf-8', disposition: `attachment; filename="${type}-${c.id.slice(0, 8)}.csv"`, body: csv };
});

// ---------- Tashkilotchi: CRUD ----------
route('GET', '/organizer/competitions', authn, requireRole('organizer'), async (ctx) => {
  const where = { deleted_at: null };
  if (ctx.user.role !== 'superadmin') where.organizer_id = ctx.user.id;
  const rows = await db.select('competitions', { where, order: ['created_at', 'desc'], limit: 300 });
  const sports = await getSports(); const counts = await countsFor(rows.map((c) => c.id));
  return { items: rows.map((c) => publicCompetition(c, sports, { entrants: counts.get(c.id)?.approved || 0, pending: counts.get(c.id)?.pending || 0, invite_code: c.invite_code })) };
});

route('POST', '/competitions', authn, requireRole('organizer'), async (ctx) => {
  const data = normalize(ctx.body);
  if (!data.title) throw bad('invalid_title');
  const row = {
    organizer_id: ctx.user.id, status: 'draft', moderation: 'ok', fee: 0, currency: 'UZS', visibility: 'public', format: 'league',
    min_entrants: 2, max_entrants: 16, team_size_min: 1, team_size_max: 1, category: { entry: 'team' }, rules: {}, schedule_cfg: {},
    invite_code: randomCode(8), ...data,
  };
  const c = await db.insert('competitions', row);
  await audit(ctx, 'competition.create', 'competition', c.id, { after: { title: c.title } });
  return { competition: c };
});

route('PATCH', '/competitions/:id', authn, requireRole('organizer'), async (ctx) => {
  const c = await ownCompetition(ctx, ctx.params.id);
  const locked = !['draft', 'review', 'published', 'registration_open', 'registration_closed', 'postponed'].includes(c.status);
  if (locked) throw conflict('competition_locked');
  const patch = normalize(ctx.body, c);
  if (c.status === 'scheduled') throw conflict('competition_locked');
  if (['registration_closed'].includes(c.status) && (patch.format || patch.max_entrants)) throw conflict('competition_locked');
  const [u] = await db.update('competitions', { id: c.id }, patch);
  await audit(ctx, 'competition.update', 'competition', c.id, { before: pick(c, Object.keys(patch)), after: patch });
  return { competition: u };
});

route('DELETE', '/competitions/:id', authn, requireRole('organizer'), async (ctx) => {
  const c = await ownCompetition(ctx, ctx.params.id);
  const approved = await db.count('applications', { competition_id: c.id, status: 'approved' });
  if (approved > 0 && !['draft', 'cancelled'].includes(c.status)) throw conflict('has_participants');
  await db.update('competitions', { id: c.id }, { deleted_at: new Date().toISOString(), status: c.status === 'draft' ? 'draft' : 'cancelled' });
  await audit(ctx, 'competition.delete', 'competition', c.id, { before: { title: c.title, status: c.status } });
  return { ok: true };
});

route('POST', '/competitions/:id/status', authn, requireRole('organizer', 'moderator'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  const isOwner = c.organizer_id === ctx.user.id || ctx.user.role === 'superadmin';
  const next = oneOf(ctx.body.status, Object.keys(TRANSITIONS), 'status');
  const reason = ctx.body.reason ? str(ctx.body.reason, { max: 500 }) : null;
  const staff = isStaff(ctx.user);
  if (!isOwner && !(ctx.user.role === 'moderator' && c.status === 'review' && ['published', 'draft'].includes(next))) throw forbidden('not_your_competition');
  if (!TRANSITIONS[c.status].includes(next)) throw conflict('invalid_transition', { from: c.status, to: next });
  if (c.status === 'review' && next === 'published' && !staff) throw forbidden('review_required');
  if (c.status === 'draft' && next === 'published' && config.requireReview && !staff) throw conflict('review_required');
  if (['published', 'registration_open', 'review'].includes(next)) {
    const miss = missingForPublish(c);
    if (miss.length) throw bad('incomplete', { fields: miss });
  }
  if (['cancelled', 'postponed', 'suspended'].includes(next) && !reason) throw bad('reason_required');
  if (next === 'scheduled' && !(await db.count('matches', { competition_id: c.id }))) throw conflict('no_matches');
  if (next === 'in_progress' && c.schedule_status === 'draft') throw conflict('schedule_not_approved');
  if (['registration_open', 'published'].includes(next)) {
    const sp = (await getSports()).find((x) => x.id === c.sport_id);
    if (sp?.config?.formats && !sp.config.formats.includes(c.format)) throw bad('format_sport_mismatch', { allowed: sp.config.formats });
  }
  if (next === 'completed') {
    const ms = await db.select('matches', { where: { competition_id: c.id } });
    if (!ms.length || ms.some((m) => !['completed', 'cancelled'].includes(m.status))) throw conflict('results_unconfirmed');
    if (c.format === 'group_playoff' && !ms.some((m) => m.stage === 'knockout')) throw conflict('playoff_missing');
  }
  if (next === 'registration_closed' && c.status === 'registration_open') {
    const n = await db.count('applications', { competition_id: c.id, status: 'approved' });
    if (n < c.min_entrants && !ctx.body.force) throw conflict('not_enough_entrants', { have: n, need: c.min_entrants });
  }
  const [u] = await db.update('competitions', { id: c.id }, { status: next });
  await audit(ctx, 'competition.status', 'competition', c.id, { before: { status: c.status }, after: { status: next }, reason });
  if (['cancelled', 'postponed', 'suspended', 'scheduled', 'registration_open'].includes(next) || (next === 'completed')) {
    const apps = await db.select('applications', { where: { competition_id: c.id, status: { in: ['approved', 'pending'] } } });
    if (['cancelled', 'postponed', 'suspended', 'completed'].includes(next)) {
      for (const a of apps) await notifyMany(await recipientsOfApplication(a), `competition.${next}`, { competition_id: c.id, title: c.title, reason }, { important: next !== 'completed' });
    }
  }
  return { competition: u };
});

// ---------- Arizalarni boshqarish ----------
route('GET', '/competitions/:id/applications', authn, requireRole('organizer', 'moderator', 'chief_referee'), async (ctx) => {
  const c = ['moderator', 'chief_referee'].includes(ctx.user.role) ? await loadCompetition(ctx.params.id) : await ownCompetition(ctx, ctx.params.id);
  if (ctx.user.role === 'chief_referee' && !isChiefOf(ctx.user, c)) throw forbidden('not_your_competition');
  const where = { competition_id: c.id };
  if (ctx.query.status) where.status = ctx.query.status;
  if (ctx.query.payment) where.payment_status = ctx.query.payment;
  const apps = await db.select('applications', { where, order: ['created_at', 'desc'], limit: 500 });
  const users = apps.length ? await db.select('users', { where: { id: { in: [...new Set(apps.map((a) => a.applicant_id))] } } }) : [];
  const teamIds = [...new Set(apps.map((a) => a.team_id).filter(Boolean))];
  const members = teamIds.length ? await db.select('team_members', { where: { team_id: { in: teamIds }, status: 'active' } }) : [];
  const chief = ctx.user.role === 'chief_referee'; // Bosh hakamga aloqa ma'lumotlari ko'rsatilmaydi
  return { items: apps.map((a) => { const u = users.find((x) => x.id === a.applicant_id); return { ...a, applicant: u ? { id: u.id, name: `${u.first_name} ${u.last_name}`, ...(chief ? {} : { email: u.email, phone: u.phone }), birth_date: u.birth_date } : null, members: members.filter((m) => m.team_id === a.team_id).length }; }) };
});

route('PATCH', '/applications/:id', authn, requireRole('organizer'), async (ctx) => {
  if (!isUuid(ctx.params.id)) throw notFound();
  const app = await db.one('applications', { id: ctx.params.id });
  if (!app) throw notFound();
  const c = await ownCompetition(ctx, app.competition_id);
  const status = oneOf(ctx.body.status, ['approved', 'rejected', 'waitlist', 'pending'], 'status');
  const reason = ctx.body.reason ? str(ctx.body.reason, { max: 500 }) : null;
  if (!['published', 'registration_open', 'registration_closed', 'postponed'].includes(c.status)) throw conflict('registration_phase_over');
  if (status === 'rejected' && !reason) throw bad('reason_required');
  if (status === 'approved') {
    if (Number(c.fee) > 0 && app.payment_status !== 'PAID') throw conflict('payment_required');
    const approved = await db.count('applications', { competition_id: c.id, status: 'approved' });
    if (app.status !== 'approved' && approved >= c.max_entrants) throw conflict('competition_full');
  }
  const [u] = await db.update('applications', { id: app.id }, { status, reject_reason: status === 'rejected' ? reason : null });
  await audit(ctx, 'application.' + status, 'application', app.id, { before: { status: app.status }, after: { status }, reason });
  await notifyMany(await recipientsOfApplication(app), `application.${status}`, { competition_id: c.id, title: c.title, reason }, { important: status !== 'pending' });
  return { application: u };
});

route('POST', '/applications/:id/payment', authn, requireRole('organizer'), async (ctx) => {
  const app = isUuid(ctx.params.id) && await db.one('applications', { id: ctx.params.id });
  if (!app) throw notFound();
  const c = await ownCompetition(ctx, app.competition_id);
  const status = oneOf(ctx.body.status, ['PAID', 'REFUNDED', 'FAILED', 'PENDING'], 'status');
  if (status === 'REFUNDED' && app.payment_status !== 'PAID') throw conflict('not_paid');
  const reason = str(ctx.body.reason, { min: 3, max: 300, field: 'reason' });
  const [u] = await db.update('applications', { id: app.id }, { payment_status: status });
  await db.update('payments', { application_id: app.id }, { status, provider: 'manual' });
  await audit(ctx, 'payment.manual_' + status.toLowerCase(), 'application', app.id, { before: { payment_status: app.payment_status }, after: { payment_status: status }, reason });
  await notify(app.applicant_id, `payment.${status.toLowerCase()}`, { competition_id: c.id, title: c.title, amount: c.fee, currency: c.currency });
  return { application: u };
});


route('GET', '/organizer/dashboard', authn, requireRole('organizer'), async (ctx) => {
  const where = { deleted_at: null };
  if (ctx.user.role !== 'superadmin') where.organizer_id = ctx.user.id;
  const comps = await db.select('competitions', { where });
  const ids = comps.map((c) => c.id);
  const none = !ids.length;
  const apps = none ? [] : await db.select('applications', { where: { competition_id: { in: ids } } });
  const matches = none ? [] : await db.select('matches', { where: { competition_id: { in: ids } } });
  const reports = none ? [] : await db.select('reports', { where: { competition_id: { in: ids }, status: 'open', kind: 'appeal' } });
  const payments = none ? [] : await db.select('payments', { where: { competition_id: { in: ids }, status: 'PAID' } });
  const now = Date.now();
  const upcoming = matches.filter((m) => m.status === 'scheduled' && m.start_at && new Date(m.start_at) > now).sort((a, b) => (a.start_at > b.start_at ? 1 : -1)).slice(0, 5);
  const names = new Map(apps.map((a) => [a.id, a.entrant_name]));
  const refsBusy = new Set(matches.filter((m) => m.referee_id && m.status === 'scheduled').map((m) => m.referee_id));
  return {
    kpis: {
      competitions: comps.length,
      active: comps.filter((c) => ['registration_open', 'registration_closed', 'scheduled', 'in_progress'].includes(c.status)).length,
      pending_applications: apps.filter((a) => a.status === 'pending').length,
      approved: apps.filter((a) => a.status === 'approved').length,
      pending_payments: apps.filter((a) => a.payment_status === 'PENDING' && a.status !== 'cancelled' && a.status !== 'rejected').length,
      revenue: payments.reduce((s, p) => s + Number(p.amount), 0),
      referees_busy: refsBusy.size,
      pending_results: matches.filter((m) => m.status === 'submitted').length,
      appeals: reports.length,
    },
    upcoming: upcoming.map((m) => ({ ...m, a_name: names.get(m.a_id), b_name: names.get(m.b_id), competition: comps.find((c) => c.id === m.competition_id)?.title })),
    submitted: matches.filter((m) => m.status === 'submitted').slice(0, 10).map((m) => ({ ...m, a_name: names.get(m.a_id), b_name: names.get(m.b_id), competition: comps.find((c) => c.id === m.competition_id)?.title })),
  };
});

route('GET', '/organizer/appeals', authn, requireRole('organizer'), async (ctx) => {
  const comps = await db.select('competitions', { where: ctx.user.role === 'superadmin' ? {} : { organizer_id: ctx.user.id } });
  const ids = comps.map((c) => c.id);
  const items = ids.length ? await db.select('reports', { where: { competition_id: { in: ids }, kind: 'appeal' }, order: ['created_at', 'desc'], limit: 100 }) : [];
  return { items: items.map((r) => ({ ...r, competition: comps.find((c) => c.id === r.competition_id)?.title })) };
});

route('POST', '/appeals/:id/decide', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const r = isUuid(ctx.params.id) && await db.one('reports', { id: ctx.params.id, kind: 'appeal' });
  if (!r || !r.competition_id) throw notFound();
  const c = await loadCompetition(r.competition_id);
  if (!canJudge(ctx.user, c)) throw forbidden('not_chief_referee');
  const status = oneOf(ctx.body.status, ['resolved', 'dismissed'], 'status');
  const resolution = str(ctx.body.resolution, { min: 3, max: 1000, field: 'resolution' });
  const [u] = await db.update('reports', { id: r.id }, { status, resolution, handled_by: ctx.user.id });
  await audit(ctx, 'appeal.' + status, 'report', r.id, { after: { status }, reason: resolution });
  await notify(r.reporter_id, 'moderation.appeal_decided', { status, resolution }, { important: true });
  return { report: u };
});
