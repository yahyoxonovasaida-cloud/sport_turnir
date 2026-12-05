// Jadval: juftlash va slot biriktirish (format/sport turiga qarab alohida algoritm), Swiss keyingi tur, start guruhlari/final,
// qo'lda tuzatish (sabab bilan). Yaratilgan jadval Bosh hakam tasdig'igacha "qoralama" (published=false) bo'ladi.
import { route, bad, forbidden, notFound, conflict } from '../lib/http.js';
import { db } from '../db/index.js';
import { uuid } from '../lib/crypto.js';
import { str, isUuid, pick } from '../lib/util.js';
import { roundRobin, knockoutBracket, buildSlots, assignSlots, findConflicts, splitGroups, computeStandings } from '../lib/tournament.js';
import { doubleElimination, swissPairRound, swissRounds, buildHeats, qualifyForFinal, seededShuffle, hasConflictOfInterest } from '../lib/engines.js';
import {
  authn, requireRole, audit, notify, notifyMany, getSports, loadCompetition, rulesFor, entrantsOf, recipientsOfApplication,
  isOrganizerOf, isChiefOf, canJudge,
} from './common.js';
import { involvementFor, externalBusyFor, resolveForfeits } from './flow.js';

const EVENT = ['heat', 'event'];

// ---------- Yordamchilar ----------
async function insertMatches(comp, defs) {
  // keyingi (g'olib/yutqazuvchi) o'yinlar oldin yaratilishi kerak (FK): round bo'yicha kamayish tartibida
  const withIds = defs.map((d) => ({ ...d, id: uuid() }));
  const byKey = new Map(withIds.map((d) => [d.key, d]));
  const order = [...withIds].sort((a, b) => b.round - a.round || a.number - b.number);
  for (const d of order) {
    const next = d.next_key ? byKey.get(d.next_key) : null;
    const lnext = d.loser_next_key ? byKey.get(d.loser_next_key) : null;
    await db.insert('matches', {
      id: d.id, competition_id: comp.id, stage: d.stage, round: d.round, number: d.number || 1, group_name: d.group_name || null,
      a_id: d.a_id || null, b_id: d.b_id || null, start_at: d.start_at || null, field: d.field || null, venue_id: comp.venue_id,
      referee_id: d.referee_id || null, referee_status: d.referee_id ? 'pending' : 'none', status: d.status || 'scheduled',
      score_a: d.score_a ?? null, score_b: d.score_b ?? null, winner_id: d.winner_id || null, details: d.details || {},
      next_match_id: next ? next.id : null, next_slot: next && d.next_slot ? d.next_slot : null,
      loser_next_match_id: lnext ? lnext.id : null, loser_next_slot: lnext ? d.loser_next_slot : null,
      bracket: d.bracket || null, label: d.label || null, conditional: !!d.conditional, published: false, pairing: d.pairing || null,
    });
  }
  return withIds;
}

function scheduleOptions(comp, sport, count, startDate) {
  const cfg = comp.schedule_cfg || {};
  const slots = buildSlots({ start_date: startDate, days: cfg.days || [0, 1, 2, 3, 4, 5, 6], times: cfg.times || ['10:00', '12:00', '14:00', '16:00'], fields: cfg.fields || 1, count: count * 3 + 20 });
  return { slots, durationMin: comp.rules?.match_minutes || sport?.config?.match_minutes || 60, restMinutes: cfg.rest_minutes ?? 30 };
}

async function validReferees(ids) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const users = await db.select('users', { where: { id: { in: ids.filter(isUuid) }, role: 'referee', status: 'active' } });
  return users.map((u) => u.id);
}

async function notifyRefereeAssignments(comp, matches) {
  const byRef = new Map();
  for (const m of matches) if (m.referee_id) byRef.set(m.referee_id, (byRef.get(m.referee_id) || 0) + 1);
  for (const [ref, n] of byRef) await notify(ref, 'match.referee_assigned', { competition_id: comp.id, title: comp.title, count: n }, { important: true });
}

// Ishtirokchilarni urug' (seeding) tartibida joylashtiradi: reyting (ko'proq — yuqori), aks holda qo'lda berilgan seed, aks holda ro'yxatdan o'tish tartibi
function seedOrdered(apps, prof) {
  const arr = [...apps];
  if (prof.rating) return arr.sort((a, b) => (Number(b.seed_value ?? -1) - Number(a.seed_value ?? -1)));
  if (arr.some((a) => a.seed)) return arr.sort((a, b) => (a.seed ?? 1e9) - (b.seed ?? 1e9));
  return arr;
}

const px = (group) => (k) => (k ? (group ? `${group}|${k}` : k) : k);
const withKeys = (list, group, stage) => list.map((d) => ({ ...d, key: px(group)(d.key), next_key: px(group)(d.next_key), loser_next_key: px(group)(d.loser_next_key), stage, group_name: group || null }));

function swissRoundDefs(playersInput, round, group) {
  const { pairs, bye } = swissPairRound(playersInput);
  const defs = pairs.map((p, i) => ({ key: px(group)(`S${round}-${i + 1}`), round, number: i + 1, a_id: p.white, b_id: p.black, stage: 'swiss', group_name: group || null, pairing: p.reason }));
  const byeDef = bye ? { key: px(group)(`S${round}-bye`), round, number: 99, a_id: bye, b_id: null, stage: 'swiss', group_name: group || null, status: 'completed', score_a: 1, score_b: 0, winner_id: bye, details: { bye: true }, pairing: { type: 'bye' }, is_bye: true } : null;
  return { defs, byeDef };
}

function versusDefs(c, prof, ordered, group) {
  const ids = ordered.map((a) => a.id);
  switch (c.format) {
    case 'league': {
      const out = [];
      roundRobin(ids).forEach((pairs, r) => pairs.forEach(([a, b], i) => out.push({ key: px(group)(`L${r + 1}-${i + 1}`), round: r + 1, number: i + 1, a_id: a, b_id: b, stage: 'league', group_name: group || null })));
      return { defs: out, stage: 'league' };
    }
    case 'knockout': return { defs: withKeys(knockoutBracket(ids, { thirdPlace: !!(c.rules?.third_place ?? prof.third_place) }), group, 'knockout'), stage: 'knockout' };
    case 'double_elimination':
      return ids.length >= 3 ? { defs: withKeys(doubleElimination(ids), group, 'double'), stage: 'double' } : { defs: withKeys(knockoutBracket(ids), group, 'knockout'), stage: 'knockout' };
    case 'swiss': {
      const players = ordered.map((a) => ({ id: a.id, rating: Number(a.seed_value || 0), points: 0, opponents: [], colors: [], hadBye: false }));
      const { defs, byeDef } = swissRoundDefs(players, 1, group);
      return { defs: byeDef ? [...defs, byeDef] : defs, stage: 'swiss' };
    }
    default: throw conflict('format_not_supported');
  }
}

function eventDefs(c, prof, apps) {
  if (prof.mode === 'timed') {
    const lanes = c.rules?.lanes || prof.heats?.lanes || 8;
    const heats = buildHeats(apps.map((a) => ({ id: a.id, seed_ms: a.seed_value == null ? null : Number(a.seed_value) })), { lanes });
    return heats.map((h) => ({ key: `H1-${h.number}`, round: 1, number: h.number, stage: 'heat', label: `H${h.number}`, details: { lanes, entries: h.lanes.map((l) => ({ app_id: l.id, lane: l.lane, seed_ms: l.seed_ms })) } }));
  }
  const order = seededShuffle(apps.map((a) => a.id), c.id);
  return [{ key: 'E1-1', round: 1, number: 1, stage: 'event', label: 'E1', details: { entries: order.map((id, i) => ({ app_id: id, order: i + 1 })) } }];
}

// Referee cheklovlari (manfaatlar to'qnashuvi + boshqa musobaqalardagi bandlik) bilan slot biriktirish
async function placeWithReferees(c, sport, defs, slots, opts, refereeIds) {
  const referees = await validReferees(refereeIds);
  const inv = await involvementFor(c.id);
  const externalBusy = await externalBusyFor(referees, c.id);
  const blocked = (r, m) => (EVENT.includes(m.stage) ? (m.details?.entries || []).some((e) => inv.get(r)?.has(e.app_id)) : hasConflictOfInterest(r, m, inv));
  return assignSlots(defs, slots, { ...opts, referees, refereeBlocked: blocked, externalBusy, sequentialRounds: true });
}

async function needReview(c, ctx, what, extra = {}) {
  await db.update('competitions', { id: c.id }, { schedule_status: 'draft', schedule_note: null });
  const target = c.chief_referee_id || null;
  if (target && target !== ctx.user.id) await notify(target, 'schedule.review_requested', { competition_id: c.id, title: c.title, what, ...extra }, { important: true });
}

// ---------- Jadval yaratish ----------
route('POST', '/competitions/:id/schedule', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!(isOrganizerOf(ctx.user, c) || isChiefOf(ctx.user, c))) throw forbidden('not_your_competition');
  if (!['registration_open', 'registration_closed', 'scheduled'].includes(c.status)) throw conflict('invalid_status_for_schedule');
  if (c.schedule_status === 'approved' && !canJudge(ctx.user, c)) throw conflict('schedule_locked');
  const sports = await getSports(); const sport = sports.find((s) => s.id === c.sport_id);
  const prof = sport?.config || {};
  if (prof.formats && !prof.formats.includes(c.format)) throw conflict('format_not_supported', { format: c.format, allowed: prof.formats });
  const apps = await entrantsOf(c.id, ['approved']);
  const need = Math.max(2, c.min_entrants);
  if (apps.length < need) throw conflict('not_enough_entrants', { have: apps.length, need });
  const existing = await db.select('matches', { where: { competition_id: c.id } });
  if (existing.some((m) => ['completed', 'submitted'].includes(m.status))) throw conflict('results_exist');
  if (!c.start_date) throw bad('incomplete', { fields: ['start_date'] });
  const classes = c.category?.weight_classes || [];
  if (classes.length) {
    if (apps.some((a) => !a.weight_class)) throw conflict('weight_class_missing');
    if (c.rules?.require_weigh_in && apps.some((a) => !a.weight_verified)) throw conflict('weigh_in_pending', { count: apps.filter((a) => !a.weight_verified).length });
  }

  let defs = [], byes = [], skipped = [];
  if (prof.mode === 'timed' || prof.mode === 'judged') {
    defs = eventDefs(c, prof, apps);
  } else if (c.format === 'group_playoff') {
    const gc = Math.min(c.rules?.groups || 2, Math.floor(apps.length / 2)) || 1;
    const groups = splitGroups(seedOrdered(apps, prof).map((a) => a.id), gc);
    for (let g = 0; g < groups.length; g++) {
      const name = String.fromCharCode(65 + g);
      for (const id of groups[g]) await db.update('applications', { id }, { group_name: name });
      roundRobin(groups[g]).forEach((pairs, r) => pairs.forEach(([a, b], i) => defs.push({ key: `G${name}${r + 1}-${i + 1}`, round: r + 1, number: i + 1, a_id: a, b_id: b, group_name: name, stage: 'group' })));
    }
  } else {
    const buckets = classes.length ? classes.map((k) => [k.label, apps.filter((a) => a.weight_class === k.label)]) : [[null, apps]];
    for (const [group, list] of buckets) {
      if (list.length < 2) { if (list.length) skipped.push({ group, reason: 'single_entrant' }); continue; }
      const r = versusDefs(c, prof, seedOrdered(list, prof), group);
      for (const d of r.defs) (d.is_bye ? byes : defs).push(d);
    }
  }
  if (!defs.length && !byes.length) throw conflict('no_matches');

  const opts = scheduleOptions(c, sport, defs.length, c.start_date);
  const placed = await placeWithReferees(c, sport, defs, opts.slots, { durationMin: opts.durationMin, restMinutes: opts.restMinutes }, ctx.body.referee_ids);
  const unscheduled = placed.filter((m) => m.unscheduled).length;
  if (unscheduled) throw conflict('not_enough_slots', { unscheduled });
  await db.remove('matches', { competition_id: c.id });
  const created = await insertMatches(c, [...placed, ...byes.map((b) => ({ ...b, start_at: null }))]);
  if (c.status !== 'scheduled') await db.update('competitions', { id: c.id }, { status: 'scheduled' });
  await needReview(c, ctx, 'schedule');
  await audit(ctx, 'schedule.generate', 'competition', c.id, { after: { matches: created.length, format: c.format, skipped } });
  return { ok: true, matches: created.length, status: 'scheduled', schedule_status: 'draft', approver: c.chief_referee_id ? 'chief_referee' : 'organizer', skipped };
});

// ---------- Swiss: keyingi tur ----------
route('POST', '/competitions/:id/swiss/next', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!(isOrganizerOf(ctx.user, c) || isChiefOf(ctx.user, c))) throw forbidden('not_your_competition');
  if (c.format !== 'swiss') throw conflict('not_swiss');
  if (!['scheduled', 'in_progress'].includes(c.status)) throw conflict('competition_not_running');
  const matches = await db.select('matches', { where: { competition_id: c.id } });
  const all = matches.filter((m) => m.stage === 'swiss');
  if (!all.length) throw conflict('no_matches');
  const classes = c.category?.weight_classes || [];
  const groups = classes.length ? classes.map((k) => k.label) : [null];
  const sports = await getSports(); const sport = sports.find((s) => s.id === c.sport_id);
  const apps = await db.select('applications', { where: { competition_id: c.id, status: { in: ['approved', 'withdrawn', 'disqualified'] } } });
  const cur = Math.max(...all.map((m) => m.round));
  if (all.filter((m) => m.round === cur).some((m) => !['completed', 'cancelled'].includes(m.status))) throw conflict('round_unfinished');
  const active = apps.filter((a) => a.status === 'approved');
  const total = c.rules?.swiss_rounds || swissRounds(active.length);
  if (cur >= total) throw conflict('swiss_finished', { rounds: total });
  const rules = rulesFor(c, sport);
  const defs = [], byes = [];
  for (const group of groups) {
    const list = active.filter((a) => (group ? a.weight_class === group : true));
    if (list.length < 2) continue;
    const gm = all.filter((m) => (m.group_name || null) === (group || null));
    const table = computeStandings(list.map((a) => ({ id: a.id, name: a.entrant_name })), gm, { ...rules, points: { win: 1, draw: 0.5, loss: 0, ...(c.rules?.points || {}) } });
    const pts = new Map(table.map((r) => [r.id, r.points]));
    const players = list.map((a) => {
      const mine = gm.filter((m) => [m.a_id, m.b_id].includes(a.id) && m.status === 'completed');
      return {
        id: a.id, rating: Number(a.seed_value || 0), points: pts.get(a.id) || 0,
        opponents: mine.filter((m) => m.b_id).map((m) => (m.a_id === a.id ? m.b_id : m.a_id)),
        colors: mine.filter((m) => m.b_id).map((m) => (m.a_id === a.id ? 'w' : 'b')),
        hadBye: mine.some((m) => m.details?.bye && m.a_id === a.id),
      };
    });
    const r = swissRoundDefs(players, cur + 1, group);
    defs.push(...r.defs); if (r.byeDef) byes.push(r.byeDef);
  }
  if (!defs.length && !byes.length) throw conflict('no_matches');
  const last = Math.max(...all.map((m) => new Date(m.start_at || c.start_date).getTime()));
  const startDate = new Date(Math.max(last, Date.now()) + 86400000).toISOString().slice(0, 10);
  const opts = scheduleOptions(c, sport, defs.length, startDate);
  const placed = await placeWithReferees(c, sport, defs, opts.slots, { durationMin: opts.durationMin, restMinutes: opts.restMinutes }, ctx.body.referee_ids);
  if (placed.some((m) => m.unscheduled)) throw conflict('not_enough_slots');
  await insertMatches(c, [...placed, ...byes]);
  await needReview(c, ctx, 'swiss_round', { round: cur + 1 });
  await audit(ctx, 'schedule.swiss_round', 'competition', c.id, { after: { round: cur + 1, matches: placed.length, byes: byes.length } });
  return { ok: true, round: cur + 1, total, matches: placed.length, bye: byes.length ? true : false, schedule_status: 'draft' };
});

// ---------- Guruh bosqichidan keyingi pley-off ----------
route('POST', '/competitions/:id/playoff', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!(isOrganizerOf(ctx.user, c) || isChiefOf(ctx.user, c))) throw forbidden('not_your_competition');
  if (c.format !== 'group_playoff') throw conflict('not_group_playoff');
  const matches = await db.select('matches', { where: { competition_id: c.id } });
  if (matches.some((m) => m.stage === 'knockout')) throw conflict('playoff_exists');
  const groupMs = matches.filter((m) => m.stage === 'group');
  if (!groupMs.length || groupMs.some((m) => !['completed', 'cancelled'].includes(m.status))) throw conflict('group_stage_unfinished');
  const sports = await getSports(); const sport = sports.find((s) => s.id === c.sport_id);
  const apps = await entrantsOf(c.id, ['approved']);
  const table = computeStandings(apps.map((a) => ({ id: a.id, name: a.entrant_name, group_name: a.group_name })), matches, rulesFor(c, sport));
  const adv = c.rules?.advance || 2;
  const groups = [...new Set(table.map((r) => r.group_name))].sort();
  const seeds = [];
  for (let rank = 1; rank <= adv; rank++) for (const g of groups) { const r = table.find((x) => x.group_name === g && x.rank === rank); if (r) seeds.push(r.id); }
  const defs = withKeys(knockoutBracket(seeds, { thirdPlace: !!c.rules?.third_place }), null, 'knockout');
  const lastStart = Math.max(...groupMs.map((m) => new Date(m.start_at || 0).getTime()));
  const startDate = new Date(lastStart + 86400000).toISOString().slice(0, 10);
  const opts = scheduleOptions(c, sport, defs.length, startDate);
  const placed = await placeWithReferees(c, sport, defs, opts.slots, { durationMin: opts.durationMin, restMinutes: opts.restMinutes }, ctx.body.referee_ids);
  if (placed.some((m) => m.unscheduled)) throw conflict('not_enough_slots');
  await insertMatches(c, placed);
  await needReview(c, ctx, 'playoff');
  await audit(ctx, 'schedule.playoff', 'competition', c.id, { after: { matches: placed.length } });
  return { ok: true, matches: placed.length, schedule_status: 'draft' };
});

// ---------- Start guruhlari -> final / baholash sportlari -> finalchilar ----------
route('POST', '/competitions/:id/final', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!(isOrganizerOf(ctx.user, c) || isChiefOf(ctx.user, c))) throw forbidden('not_your_competition');
  if (!['heats', 'judged'].includes(c.format)) throw conflict('not_event_format');
  const sports = await getSports(); const sport = sports.find((s) => s.id === c.sport_id);
  const prof = sport?.config || {};
  const matches = await db.select('matches', { where: { competition_id: c.id } });
  const rounds = matches.filter((m) => EVENT.includes(m.stage));
  if (rounds.some((m) => m.round >= 2)) throw conflict('final_exists');
  if (!rounds.length || rounds.some((m) => m.status !== 'completed')) throw conflict('heats_unfinished');
  const order = prof.order === 'desc' ? 'desc' : 'asc';
  let finalists;
  if (c.format === 'heats') {
    if (rounds.length < 2) throw conflict('final_not_needed');
    const perHeat = c.rules?.per_heat ?? prof.heats?.per_heat ?? 2, fastest = c.rules?.fastest ?? prof.heats?.fastest ?? 2;
    finalists = qualifyForFinal(rounds.map((m) => ({ results: (m.details?.results || []).map((r) => ({ id: r.app_id, value: r.value, status: r.status })) })), { perHeat, fastest, order });
  } else {
    const n = c.rules?.finalists || 8;
    const all = rounds.flatMap((m) => (m.details?.results || []).map((r) => ({ id: r.app_id, value: r.value, status: r.status })));
    const ranked = all.filter((r) => (!r.status || r.status === 'ok') && Number.isFinite(Number(r.value))).sort((a, b) => Number(b.value) - Number(a.value));
    finalists = ranked.slice(0, n).map((r) => r.id).reverse(); // eng past natijalilar birinchi chiqadi
  }
  if (finalists.length < 2) throw conflict('final_not_needed');
  const seedMs = new Map(rounds.flatMap((m) => (m.details?.results || []).map((r) => [r.app_id, r.value])));
  const def = c.format === 'heats'
    ? buildHeats(finalists.map((id) => ({ id, seed_ms: seedMs.get(id) ?? null })), { lanes: c.rules?.lanes || prof.heats?.lanes || 8 }).map((h) => ({ key: `H2-${h.number}`, round: 2, number: h.number, stage: 'heat', label: 'F', details: { final: true, entries: h.lanes.map((l) => ({ app_id: l.id, lane: l.lane, seed_ms: l.seed_ms })) } }))
    : [{ key: 'E2-1', round: 2, number: 1, stage: 'event', label: 'F', details: { final: true, entries: finalists.map((id, i) => ({ app_id: id, order: i + 1 })) } }];
  const last = Math.max(...rounds.map((m) => new Date(m.start_at || 0).getTime()));
  const opts = scheduleOptions(c, sport, def.length, new Date(last + 86400000).toISOString().slice(0, 10));
  const placed = await placeWithReferees(c, sport, def, opts.slots, { durationMin: opts.durationMin, restMinutes: opts.restMinutes }, ctx.body.referee_ids);
  if (placed.some((m) => m.unscheduled)) throw conflict('not_enough_slots');
  await insertMatches(c, placed);
  await needReview(c, ctx, 'final');
  await audit(ctx, 'schedule.final', 'competition', c.id, { after: { finalists: finalists.length } });
  return { ok: true, finalists: finalists.length, schedule_status: 'draft' };
});

// ---------- O'yinni qo'lda tahrirlash (sabab majburiy) ----------
route('PATCH', '/matches/:id', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const m = isUuid(ctx.params.id) && await db.one('matches', { id: ctx.params.id });
  if (!m) throw notFound();
  const c = await loadCompetition(m.competition_id);
  if (!(isOrganizerOf(ctx.user, c) || isChiefOf(ctx.user, c))) throw forbidden('not_your_competition');
  if (m.status === 'completed') throw conflict('match_completed');
  const b = ctx.body, patch = {};
  const isPublished = m.published !== false;
  // Tasdiqlangan jadvalni o'zgartirish alohida ruxsat talab qiladi: Bosh hakam (tayinlanmagan bo'lsa tashkilotchi)
  if (isPublished && !canJudge(ctx.user, c)) throw conflict('schedule_locked');
  if (b.start_at !== undefined) { if (Number.isNaN(Date.parse(b.start_at))) throw bad('invalid_start_at'); patch.start_at = new Date(b.start_at).toISOString(); }
  if (b.field !== undefined) patch.field = str(b.field, { max: 40 });
  if (b.note !== undefined) patch.note = str(b.note, { max: 500 });
  if (b.status === 'cancelled') patch.status = 'cancelled';
  for (const side of ['a_id', 'b_id']) if (b[side] !== undefined) {
    if (isPublished) throw conflict('published_participants_locked');
    if (EVENT.includes(m.stage)) throw conflict('not_versus_match');
    if (b[side] === null) { patch[side] = null; continue; }
    const a = isUuid(b[side]) && await db.one('applications', { id: b[side], competition_id: c.id, status: 'approved' });
    if (!a) throw bad('invalid_entrant');
    patch[side] = a.id;
  }
  const merged0 = { ...m, ...patch };
  if (merged0.a_id && merged0.a_id === merged0.b_id) throw bad('same_entrant');
  if (b.referee_id !== undefined) {
    if (b.referee_id === null) { patch.referee_id = null; patch.referee_status = 'none'; }
    else {
      const r = isUuid(b.referee_id) && await db.one('users', { id: b.referee_id, role: 'referee', status: 'active' });
      if (!r) throw bad('invalid_referee');
      const inv = await involvementFor(c.id);
      const probe = { ...merged0 };
      const involved = EVENT.includes(m.stage) ? (m.details?.entries || []).some((e) => inv.get(r.id)?.has(e.app_id)) : hasConflictOfInterest(r.id, probe, inv);
      if (involved) throw conflict('conflict_of_interest');
      patch.referee_id = r.id; patch.referee_status = isPublished ? 'pending' : 'none';
      if (!isPublished) patch.referee_status = 'pending';
    }
  }
  if (!Object.keys(patch).length) throw bad('nothing_to_update');
  const reasonNeeded = ['start_at', 'field', 'referee_id', 'status', 'a_id', 'b_id'].some((k) => patch[k] !== undefined);
  const reason = b.reason ? str(b.reason, { min: 3, max: 500, field: 'reason' }) : null;
  if (reasonNeeded && !reason) throw bad('reason_required');
  const merged = { ...m, ...patch };
  const all = (await db.select('matches', { where: { competition_id: c.id } })).map((x) => (x.id === m.id ? merged : x));
  const dur = c.rules?.match_minutes || 60;
  const conflicts = findConflicts(all, { durationMin: dur, restMinutes: 0 }).filter((x) => x.match_ids.includes(m.id));
  if (merged.referee_id && merged.start_at) {
    const other = await db.select('matches', { where: { referee_id: merged.referee_id, status: { in: ['scheduled', 'live', 'submitted'] } } });
    for (const o of other) if (o.id !== m.id && o.competition_id !== c.id && o.start_at && Math.abs(new Date(o.start_at) - new Date(merged.start_at)) < dur * 60000) conflicts.push({ type: 'referee', match_ids: [m.id, o.id] });
  }
  if (conflicts.length && !(b.force && canJudge(ctx.user, c))) throw conflict('schedule_conflict', { conflicts });
  const [u] = await db.update('matches', { id: m.id }, patch);
  await audit(ctx, isPublished ? 'match.update_published' : 'match.update', 'match', m.id, { before: pick(m, Object.keys(patch)), after: patch, reason });
  if (isPublished) {
    if (patch.referee_id) await notify(patch.referee_id, 'match.referee_assigned', { competition_id: c.id, title: c.title, count: 1 }, { important: true });
    if (patch.start_at || patch.field || patch.status === 'cancelled') {
      const apps = await db.select('applications', { where: { id: { in: [m.a_id, m.b_id].filter(Boolean) } } });
      for (const a of apps) await notifyMany(await recipientsOfApplication(a), 'schedule.changed', { competition_id: c.id, title: c.title, match_id: m.id, start_at: patch.start_at || m.start_at, reason }, { important: true });
    }
  }
  if (ctx.user.role === 'organizer' && c.chief_referee_id) await notify(c.chief_referee_id, 'schedule.edited', { competition_id: c.id, title: c.title, match_id: m.id, reason });
  return { match: u, conflicts };
});

// ---------- Hakamlar ro'yxati (tashkilotchi va Bosh hakam uchun) ----------
route('GET', '/referees', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const users = await db.select('users', { where: { role: 'referee', status: 'active' }, order: ['first_name', 'asc'], limit: 300 });
  const ms = users.length ? await db.select('matches', { where: { referee_id: { in: users.map((u) => u.id) }, status: { in: ['scheduled', 'live'] } } }) : [];
  const now = Date.now();
  const sport = ctx.query.sport;
  return { items: users.map((u) => ({
    id: u.id, name: `${u.first_name} ${u.last_name}`, region: u.region, profile: u.referee_profile || {},
    upcoming: ms.filter((m) => m.referee_id === u.id && (!m.start_at || new Date(m.start_at) > now)).length,
    sport_ok: !sport || !(u.referee_profile?.sports?.length) || u.referee_profile.sports.includes(sport),
  })) };
});
