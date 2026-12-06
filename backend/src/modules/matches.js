import { route, bad, forbidden, notFound, conflict } from '../lib/http.js';
import { db } from '../db/index.js';
import { str, isUuid } from '../lib/util.js';
import { computeScore, decideWinner } from '../lib/tournament.js';
import { rankResults, scoreJudged } from '../lib/engines.js';
import { authn, optionalAuth, requireRole, strictRole, audit, notify, getSports, loadCompetition, isVisibleTo, isCompStaff, canJudge, matchVisible } from './common.js';
import { confirmMatch, completeTechnical, resolveForfeits } from './flow.js';

const EVENT_STAGES = ['heat', 'event'];
const noDraw = ['knockout', 'double'];

async function loadMatch(id) {
  const m = isUuid(id) && await db.one('matches', { id });
  if (!m) throw notFound('match_not_found');
  return m;
}

async function decorate(matches) {
  const compIds = [...new Set(matches.map((m) => m.competition_id))];
  const comps = compIds.length ? await db.select('competitions', { where: { id: { in: compIds } } }) : [];
  const apps = compIds.length ? await db.select('applications', { where: { competition_id: { in: compIds } } }) : [];
  const sports = await getSports();
  const name = new Map(apps.map((a) => [a.id, a.entrant_name]));
  const venueIds = [...new Set(comps.map((c) => c.venue_id).filter(Boolean))];
  const venues = venueIds.length ? await db.select('venues', { where: { id: { in: venueIds } } }) : [];
  return matches.map((m) => {
    const c = comps.find((x) => x.id === m.competition_id) || {};
    const v = venues.find((x) => x.id === c.venue_id);
    const entries = (m.details?.entries || []).map((e) => ({ ...e, name: name.get(e.app_id) || null }));
    return { ...m, a_name: name.get(m.a_id) || null, b_name: name.get(m.b_id) || null, entries: entries.length ? entries : undefined, competition: c.title, competition_status: c.status, sport: sports.find((s) => s.id === c.sport_id)?.code || null, venue: v ? { name: v.name, address: v.address, lat: v.lat, lng: v.lng } : (c.venue_text ? { name: c.venue_text } : null), format: c.format };
  });
}

route('GET', '/matches/:id', optionalAuth, async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  const c = await loadCompetition(m.competition_id);
  if (!isVisibleTo(c, ctx.user, ctx.query.code) || !matchVisible(m, c, ctx.user)) throw notFound('match_not_found');
  const [d] = await decorate([m]);
  const staff = ctx.user && (ctx.user.id === m.referee_id || isCompStaff(ctx.user, c));
  if (!staff) delete d.referee_id;
  return { match: d };
});

// ---------- Hakam ----------
const published = (m) => m.published !== false;

route('GET', '/referee/matches', authn, strictRole('referee', 'chief_referee', 'superadmin'), async (ctx) => {
  let ms;
  if (ctx.user.role === 'chief_referee') {
    // Bosh hakam: o'zi boshqaradigan musobaqalarning barcha o'yinlari + o'zi hakam bo'lganlari
    const comps = new Set((await db.select('competitions', { where: { chief_referee_id: ctx.user.id, deleted_at: null } })).map((c) => c.id));
    ms = (await db.select('matches', { order: ['start_at', 'asc'], limit: 1000 })).filter((m) => comps.has(m.competition_id) || m.referee_id === ctx.user.id);
  } else ms = await db.select('matches', { where: ctx.user.role === 'superadmin' ? {} : { referee_id: ctx.user.id }, order: ['start_at', 'asc'], limit: 300 });
  return { items: await decorate(ms.filter((m) => m.status !== 'cancelled' && published(m))) };
});

route('GET', '/referee/dashboard', authn, strictRole('referee'), async (ctx) => {
  const ms = await decorate((await db.select('matches', { where: { referee_id: ctx.user.id }, order: ['start_at', 'asc'], limit: 500 })).filter(published));
  const isToday = (m) => m.start_at && new Date(new Date(m.start_at).getTime() + 5 * 3600000).toISOString().slice(0, 10) === new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);
  return {
    kpis: {
      today: ms.filter((m) => isToday(m) && ['scheduled', 'live'].includes(m.status)).length,
      upcoming: ms.filter((m) => m.status === 'scheduled' && m.referee_status === 'accepted' && new Date(m.start_at) > new Date()).length,
      invites: ms.filter((m) => m.referee_status === 'pending' && m.status === 'scheduled').length,
      awaiting: ms.filter((m) => m.status === 'submitted').length,
      completed: ms.filter((m) => m.status === 'completed').length,
    },
    today: ms.filter((m) => isToday(m) && ['scheduled', 'live'].includes(m.status)),
    invites: ms.filter((m) => m.referee_status === 'pending' && m.status === 'scheduled'),
    next: ms.filter((m) => m.status === 'scheduled' && m.referee_status === 'accepted' && new Date(m.start_at) > new Date()).slice(0, 5),
  };
});

route('POST', '/matches/:id/respond', authn, strictRole('referee'), async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  if (m.referee_id !== ctx.user.id || !published(m)) throw forbidden('not_your_match');
  if (m.status !== 'scheduled') throw conflict('match_not_open');
  const accept = !!ctx.body.accept;
  const c = await loadCompetition(m.competition_id);
  if (accept) await db.update('matches', { id: m.id }, { referee_status: 'accepted' });
  else await db.update('matches', { id: m.id }, { referee_status: 'declined', referee_id: null });
  await audit(ctx, accept ? 'match.referee_accept' : 'match.referee_decline', 'match', m.id);
  const recips = [c.organizer_id, c.chief_referee_id].filter(Boolean);
  for (const r of recips) await notify(r, accept ? 'match.referee_accepted' : 'match.referee_declined', { competition_id: c.id, title: c.title, match_id: m.id, name: `${ctx.user.first_name} ${ctx.user.last_name}` }, { important: !accept });
  return { ok: true };
});

route('POST', '/matches/:id/start', authn, strictRole('referee'), async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  if (m.referee_id !== ctx.user.id || !published(m)) throw forbidden('not_your_match');
  const isEvent = EVENT_STAGES.includes(m.stage);
  if (m.status !== 'scheduled' || (!isEvent && (!m.a_id || !m.b_id))) throw conflict('match_not_open');
  const c = await loadCompetition(m.competition_id);
  if (!['scheduled', 'in_progress'].includes(c.status)) throw conflict('competition_not_running');
  await db.update('matches', { id: m.id }, { status: 'live', referee_status: 'accepted' });
  if (c.status === 'scheduled') await db.update('competitions', { id: c.id }, { status: 'in_progress' });
  await audit(ctx, 'match.start', 'match', m.id);
  return { ok: true };
});

// Natija kiritish: biriktirilgan hakam yoki natijani tasdiqlash huquqiga ega shaxs (Bosh hakam; u tayinlanmagan bo'lsa tashkilotchi).
route('POST', '/matches/:id/result', authn, requireRole('referee', 'chief_referee', 'organizer'), async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  const c = await loadCompetition(m.competition_id);
  const isRef = m.referee_id === ctx.user.id && ctx.user.role === 'referee';
  const isJudge = canJudge(ctx.user, c);
  if (!isRef && !isJudge) throw forbidden('not_your_match');
  if (!published(m) && !isJudge) throw forbidden('not_your_match');
  if (EVENT_STAGES.includes(m.stage)) throw conflict('use_event_result');
  if (!['scheduled', 'in_progress'].includes(c.status)) throw conflict('competition_not_running');
  if (!['scheduled', 'live', 'submitted'].includes(m.status)) throw conflict('match_not_open');
  if (!m.a_id || !m.b_id) throw conflict('opponents_unknown');
  const sports = await getSports(); const sport = sports.find((s) => s.id === c.sport_id);
  const details = ctx.body.details && typeof ctx.body.details === 'object' ? ctx.body.details : {};
  const sc = computeScore(sport?.code || 'other', details);
  if (!sc.ok) throw bad(sc.error);
  const allowDraw = sport?.config?.draws !== false && !noDraw.includes(m.stage);
  const side = decideWinner(sc.a, sc.b, { allowDraw, details });
  if (side === undefined) throw bad('winner_required');
  const clean = { ...details };
  if (Array.isArray(clean.evidence_urls)) clean.evidence_urls = clean.evidence_urls.filter((u) => /^https:\/\//.test(u)).slice(0, 3);
  const patch = { score_a: sc.a, score_b: sc.b, details: clean, note: ctx.body.note ? str(ctx.body.note, { max: 1000 }) : m.note, status: 'submitted', submitted_by: ctx.user.id, referee_status: isRef ? 'accepted' : m.referee_status };
  const [u] = await db.update('matches', { id: m.id }, patch);
  await audit(ctx, m.status === 'submitted' ? 'match.result_correct' : 'match.result_submit', 'match', m.id, { before: { score: [m.score_a, m.score_b], status: m.status }, after: { score: [sc.a, sc.b] } });
  if (isJudge && ctx.body.confirm) return { match: await confirmMatch(ctx, u, c, side) };
  if (isRef) for (const r of [c.chief_referee_id || c.organizer_id]) await notify(r, 'result.submitted', { competition_id: c.id, title: c.title, match_id: m.id, score: `${sc.a}:${sc.b}` }, { important: true });
  return { match: u };
});

// ---------- Start guruhlari (yugurish/suzish) va baholash sportlari ----------
function buildEventResults(sport, entries, input) {
  const mode = sport?.config?.mode;
  const byApp = new Map(entries.map((e) => [e.app_id, e]));
  const seen = new Set(); const out = [];
  for (const r of Array.isArray(input) ? input : []) {
    if (!byApp.has(r.app_id) || seen.has(r.app_id)) throw bad('invalid_entry');
    seen.add(r.app_id);
    const status = ['ok', 'DNS', 'DNF', 'DQ'].includes(r.status) ? r.status : 'ok';
    if (status !== 'ok') { out.push({ app_id: r.app_id, status, value: null }); continue; }
    if (mode === 'judged') {
      const sc = scoreJudged({ scores: r.scores, difficulty: r.difficulty, penalty: r.penalty }, { dropExtremes: sport.config.judged?.drop_extremes !== false });
      if (!sc.ok) throw bad(sc.error);
      if ((r.scores || []).length < (sport.config.judged?.min_judges || 1)) throw bad('too_few_judges');
      out.push({ app_id: r.app_id, status, value: sc.total, scores: r.scores.map(Number), difficulty: Number(r.difficulty || 0), penalty: Number(r.penalty || 0) });
    } else {
      const v = Number(r.value);
      if (!Number.isFinite(v) || v <= 0) throw bad('invalid_time');
      out.push({ app_id: r.app_id, status, value: Math.round(v) });
    }
  }
  if (!out.length) throw bad('results_required');
  return out;
}

route('POST', '/matches/:id/event-result', authn, requireRole('referee', 'chief_referee', 'organizer'), async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  const c = await loadCompetition(m.competition_id);
  const isRef = m.referee_id === ctx.user.id && ctx.user.role === 'referee';
  const isJudge = canJudge(ctx.user, c);
  if (!isRef && !isJudge) throw forbidden('not_your_match');
  if (!EVENT_STAGES.includes(m.stage)) throw conflict('not_event_match');
  if (!published(m) && !isJudge) throw forbidden('not_your_match');
  if (!['scheduled', 'in_progress'].includes(c.status)) throw conflict('competition_not_running');
  if (!['scheduled', 'live', 'submitted'].includes(m.status)) throw conflict('match_not_open');
  const sports = await getSports(); const sport = sports.find((s) => s.id === c.sport_id);
  const entries = m.details?.entries || [];
  const results = buildEventResults(sport, entries, ctx.body.results);
  const details = { ...m.details, results };
  const [u] = await db.update('matches', { id: m.id }, { details, status: 'submitted', submitted_by: ctx.user.id, referee_status: isRef ? 'accepted' : m.referee_status, note: ctx.body.note ? str(ctx.body.note, { max: 1000 }) : m.note });
  await audit(ctx, m.status === 'submitted' ? 'match.result_correct' : 'match.result_submit', 'match', m.id, { before: { results: m.details?.results || null }, after: { results } });
  if (isJudge && ctx.body.confirm) return { match: await confirmEvent(ctx, u, c, sport) };
  if (isRef) await notify(c.chief_referee_id || c.organizer_id, 'result.submitted', { competition_id: c.id, title: c.title, match_id: m.id, score: '—' }, { important: true });
  return { match: u };
});

async function confirmEvent(ctx, m, c, sport) {
  const order = sport?.config?.order === 'desc' ? 'desc' : 'asc';
  const results = (m.details?.results || []).map((r) => ({ id: r.app_id, value: r.value, status: r.status }));
  const ranked = rankResults(results, { order });
  const details = { ...m.details, ranking: ranked.map((r) => ({ app_id: r.id, rank: r.rank, value: r.value, status: r.status || 'ok' })) };
  const win = ranked.find((r) => r.rank === 1);
  const [u] = await db.update('matches', { id: m.id }, { status: 'completed', details, winner_id: win ? win.id : null, confirmed_by: ctx.user.id });
  if (c.status === 'scheduled') await db.update('competitions', { id: c.id }, { status: 'in_progress' });
  await audit(ctx, 'match.result_confirm', 'match', m.id, { after: { ranking: details.ranking.slice(0, 8) } });
  const apps = await db.select('applications', { where: { id: { in: ranked.map((r) => r.id) } } });
  for (const a of apps) await notify(a.applicant_id, 'result.confirmed', { competition_id: c.id, title: c.title, match_id: m.id, a: a.entrant_name, b: '', score: `#${ranked.find((r) => r.id === a.id)?.rank ?? '—'}` });
  return u;
}

route('POST', '/matches/:id/confirm', authn, requireRole('chief_referee', 'organizer'), async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  const c = await loadCompetition(m.competition_id);
  if (!canJudge(ctx.user, c)) throw forbidden('not_chief_referee');
  if (m.status !== 'submitted') throw conflict('nothing_to_confirm');
  const sports = await getSports(); const sport = sports.find((s) => s.id === c.sport_id);
  if (EVENT_STAGES.includes(m.stage)) return { match: await confirmEvent(ctx, m, c, sport) };
  const side = decideWinner(Number(m.score_a), Number(m.score_b), { allowDraw: sport?.config?.draws !== false && !noDraw.includes(m.stage), details: m.details });
  if (side === undefined) throw bad('winner_required');
  return { match: await confirmMatch(ctx, m, c, side) };
});

route('POST', '/matches/:id/reject-result', authn, requireRole('chief_referee', 'organizer'), async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  const c = await loadCompetition(m.competition_id);
  if (!canJudge(ctx.user, c)) throw forbidden('not_chief_referee');
  if (m.status !== 'submitted') throw conflict('nothing_to_confirm');
  const reason = str(ctx.body.reason, { min: 3, max: 500, field: 'reason' });
  const patch = EVENT_STAGES.includes(m.stage) ? { status: 'scheduled', details: { ...m.details, results: undefined } } : { status: 'scheduled', score_a: null, score_b: null };
  const [u] = await db.update('matches', { id: m.id }, patch);
  await audit(ctx, 'match.result_reject', 'match', m.id, { before: { score: [m.score_a, m.score_b] }, reason });
  if (m.referee_id) await notify(m.referee_id, 'result.correction', { competition_id: c.id, title: c.title, match_id: m.id, reason }, { important: true });
  return { match: u };
});

// Tasdiqlangan natijani qayta ko'rib chiqish (keyingi bosqich o'ynalmagan bo'lsa)
route('POST', '/matches/:id/reopen', authn, requireRole('chief_referee', 'organizer'), async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  const c = await loadCompetition(m.competition_id);
  if (!canJudge(ctx.user, c)) throw forbidden('not_chief_referee');
  if (m.status !== 'completed') throw conflict('not_completed');
  if (['completed', 'archived'].includes(c.status)) throw conflict('competition_locked');
  const reason = str(ctx.body.reason, { min: 3, max: 500, field: 'reason' });
  const played = (x) => x && ['completed', 'submitted', 'live'].includes(x.status);
  const nexts = [];
  for (const [id, slot] of [[m.next_match_id, m.next_slot], [m.loser_next_match_id, m.loser_next_slot]]) {
    if (!id) continue;
    const nx = await db.one('matches', { id });
    if (!nx) continue;
    if (m.label === 'GF') { if (played(nx)) throw conflict('next_match_played'); nexts.push([nx, null]); continue; }
    if (played(nx)) throw conflict('next_match_played');
    nexts.push([nx, slot]);
  }
  for (const [nx, slot] of nexts) {
    if (m.label === 'GF') await db.update('matches', { id: nx.id }, { a_id: null, b_id: null, status: 'scheduled' });
    else await db.update('matches', { id: nx.id }, { [slot === 'a' ? 'a_id' : 'b_id']: null });
  }
  const [u] = await db.update('matches', { id: m.id }, { status: 'submitted', winner_id: null, confirmed_by: null, details: { ...m.details, technical: undefined } });
  await audit(ctx, 'match.reopen', 'match', m.id, { before: { score: [m.score_a, m.score_b], winner: m.winner_id }, reason });
  return { match: u };
});

// Texnik mag'lubiyat yoki diskvalifikatsiya (bitta o'yin bo'yicha) — Bosh hakam rasmiylashtiradi
route('POST', '/matches/:id/technical', authn, requireRole('chief_referee', 'organizer'), async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  const c = await loadCompetition(m.competition_id);
  if (!canJudge(ctx.user, c)) throw forbidden('not_chief_referee');
  if (EVENT_STAGES.includes(m.stage) || !m.a_id || !m.b_id) throw conflict('opponents_unknown');
  if (!['scheduled', 'live', 'submitted'].includes(m.status)) throw conflict('match_not_open');
  if (!['scheduled', 'in_progress'].includes(c.status)) throw conflict('competition_not_running');
  const loser = ctx.body.loser === 'a' ? 'a' : ctx.body.loser === 'b' ? 'b' : null;
  if (!loser) throw bad('loser_required');
  const kind = ctx.body.kind === 'disqualification' ? 'disqualification' : 'technical_defeat';
  const reason = str(ctx.body.reason, { min: 3, max: 500, field: 'reason' });
  const u = await completeTechnical(ctx, c, m, loser === 'a' ? 'b' : 'a', { kind, reason });
  await resolveForfeits(ctx, c);
  return { match: u };
});

// O'zgartirishlar tarixi (natija, hakam, vaqt): faqat musobaqa xodimlari va biriktirilgan hakam
route('GET', '/matches/:id/history', authn, async (ctx) => {
  const m = await loadMatch(ctx.params.id);
  const c = await loadCompetition(m.competition_id);
  if (!(isCompStaff(ctx.user, c) || m.referee_id === ctx.user.id)) throw forbidden('role_forbidden');
  const rows = await db.select('audit_logs', { where: { entity: 'match', entity_id: String(m.id) }, order: ['created_at', 'asc'], limit: 200 });
  const users = rows.length ? await db.select('users', { where: { id: { in: [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] } } }) : [];
  return { items: rows.map((r) => ({ at: r.created_at, action: r.action, actor: (() => { const u = users.find((x) => x.id === r.actor_id); return u ? `${u.first_name} ${u.last_name}` : null; })(), actor_role: r.actor_role, before: r.before, after: r.after, reason: r.reason })) };
});
