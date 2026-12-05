// Bosh hakam moduli: jadvalni tekshirish va tasdiqlash, diskvalifikatsiya, tortishuvli natijalar, vazn tekshiruvi,
// hakamlar faoliyati. Bosh hakam tayinlanmagan musobaqalarda tashkilotchi uning o'rnini bosadi (audit jurnalida belgilanadi).
import { route, bad, forbidden, notFound, conflict } from '../lib/http.js';
import { db } from '../db/index.js';
import { str, isUuid, num } from '../lib/util.js';
import { findConflicts } from '../lib/tournament.js';
import { classOfWeight, hasConflictOfInterest } from '../lib/engines.js';
import { authn, requireRole, audit, notify, notifyMany, loadCompetition, entrantsOf, recipientsOfApplication, isOrganizerOf, isChiefOf, canJudge, isCompStaff, getSports } from './common.js';
import { forfeitEntrant, involvementFor } from './flow.js';

const RUNNING = ['registration_closed', 'scheduled', 'in_progress'];

// ---------- Tayinlash ----------
route('GET', '/chief-referees', authn, requireRole('organizer'), async () => {
  const users = await db.select('users', { where: { role: 'chief_referee', status: 'active' }, order: ['first_name', 'asc'], limit: 200 });
  return { items: users.map((u) => ({ id: u.id, name: `${u.first_name} ${u.last_name}`, region: u.region, profile: u.referee_profile || {} })) };
});

route('POST', '/competitions/:id/chief', authn, requireRole('organizer'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!isOrganizerOf(ctx.user, c)) throw forbidden('not_your_competition');
  if (['completed', 'archived', 'cancelled'].includes(c.status)) throw conflict('competition_locked');
  let id = null;
  if (ctx.body.user_id) {
    const u = isUuid(ctx.body.user_id) && await db.one('users', { id: ctx.body.user_id, role: 'chief_referee', status: 'active' });
    if (!u) throw bad('invalid_chief_referee');
    id = u.id;
  }
  const [u] = await db.update('competitions', { id: c.id }, { chief_referee_id: id });
  await audit(ctx, 'competition.chief_referee', 'competition', c.id, { before: { chief_referee_id: c.chief_referee_id }, after: { chief_referee_id: id } });
  if (id) await notify(id, 'competition.chief_assigned', { competition_id: c.id, title: c.title }, { important: true });
  if (c.chief_referee_id && c.chief_referee_id !== id) await notify(c.chief_referee_id, 'competition.chief_removed', { competition_id: c.id, title: c.title });
  return { competition: u };
});

// ---------- Panel ----------
async function myCompetitions(user) {
  const where = user.role === 'superadmin' ? { deleted_at: null } : { chief_referee_id: user.id, deleted_at: null };
  return db.select('competitions', { where, order: ['start_date', 'asc'], limit: 300 });
}

route('GET', '/chief/competitions', authn, requireRole('chief_referee'), async (ctx) => {
  const comps = await myCompetitions(ctx.user);
  const sports = await getSports();
  const ids = comps.map((c) => c.id);
  const ms = ids.length ? await db.select('matches', { where: { competition_id: { in: ids } } }) : [];
  const reports = ids.length ? await db.select('reports', { where: { competition_id: { in: ids }, kind: 'appeal', status: 'open' } }) : [];
  return { items: comps.map((c) => {
    const mine = ms.filter((m) => m.competition_id === c.id);
    return { id: c.id, title: c.title, status: c.status, format: c.format, start_date: c.start_date, schedule_status: c.schedule_status, sport: sports.find((s) => s.id === c.sport_id)?.code || null,
      matches: mine.length, to_confirm: mine.filter((m) => m.status === 'submitted').length, unpublished: mine.filter((m) => m.published === false).length, appeals: reports.filter((r) => r.competition_id === c.id).length };
  }) };
});

route('GET', '/chief/dashboard', authn, requireRole('chief_referee'), async (ctx) => {
  const comps = await myCompetitions(ctx.user);
  const ids = comps.map((c) => c.id);
  const ms = ids.length ? await db.select('matches', { where: { competition_id: { in: ids } } }) : [];
  const apps = ids.length ? await db.select('applications', { where: { competition_id: { in: ids } } }) : [];
  const reports = ids.length ? await db.select('reports', { where: { competition_id: { in: ids }, kind: 'appeal' } }) : [];
  const names = new Map(apps.map((a) => [a.id, a.entrant_name]));
  const title = new Map(comps.map((c) => [c.id, c.title]));
  return {
    kpis: {
      competitions: comps.length,
      awaiting_approval: comps.filter((c) => c.schedule_status === 'draft').length,
      to_confirm: ms.filter((m) => m.status === 'submitted').length,
      appeals: reports.filter((r) => r.status === 'open').length,
      disqualified: apps.filter((a) => a.status === 'disqualified').length,
      weigh_in: apps.filter((a) => a.status === 'approved' && a.weight_class && !a.weight_verified).length,
    },
    drafts: comps.filter((c) => c.schedule_status === 'draft').map((c) => ({ id: c.id, title: c.title, note: c.schedule_note })),
    results: ms.filter((m) => m.status === 'submitted').slice(0, 10).map((m) => ({ id: m.id, competition_id: m.competition_id, competition: title.get(m.competition_id), a_name: names.get(m.a_id) || null, b_name: names.get(m.b_id) || null, score_a: m.score_a, score_b: m.score_b, stage: m.stage })),
    appeals: reports.filter((r) => r.status === 'open').slice(0, 10).map((r) => ({ id: r.id, competition_id: r.competition_id, competition: title.get(r.competition_id), message: r.message || r.reason || null })),
  };
});

route('GET', '/chief/appeals', authn, requireRole('chief_referee'), async (ctx) => {
  const comps = await myCompetitions(ctx.user);
  const ids = comps.map((c) => c.id);
  const items = ids.length ? await db.select('reports', { where: { competition_id: { in: ids }, kind: 'appeal' }, order: ['created_at', 'desc'], limit: 100 }) : [];
  return { items: items.map((r) => ({ ...r, competition: comps.find((c) => c.id === r.competition_id)?.title })) };
});

// Hakamlar faoliyati hisoboti
route('GET', '/chief/reports', authn, requireRole('chief_referee'), async (ctx) => {
  const comps = await myCompetitions(ctx.user);
  const ids = comps.map((c) => c.id);
  const ms = ids.length ? await db.select('matches', { where: { competition_id: { in: ids } } }) : [];
  const refIds = [...new Set(ms.map((m) => m.referee_id).filter(Boolean))];
  const refs = refIds.length ? await db.select('users', { where: { id: { in: refIds } } }) : [];
  const logs = ms.length ? await db.select('audit_logs', { where: { entity: 'match', entity_id: { in: ms.map((m) => String(m.id)) } }, limit: 3000 }) : [];
  const rejected = new Map();
  for (const l of logs.filter((x) => x.action === 'match.result_reject')) { const m = ms.find((x) => String(x.id) === l.entity_id); if (m?.referee_id) rejected.set(m.referee_id, (rejected.get(m.referee_id) || 0) + 1); }
  const apps = ids.length ? await db.select('applications', { where: { competition_id: { in: ids }, status: 'disqualified' } }) : [];
  const reports = ids.length ? await db.select('reports', { where: { competition_id: { in: ids }, kind: 'appeal' } }) : [];
  return {
    referees: refs.map((u) => { const mine = ms.filter((m) => m.referee_id === u.id); return { id: u.id, name: `${u.first_name} ${u.last_name}`, assigned: mine.length, completed: mine.filter((m) => m.status === 'completed').length, awaiting: mine.filter((m) => m.status === 'submitted').length, corrections: rejected.get(u.id) || 0, declined: logs.filter((l) => l.action === 'match.referee_decline' && l.actor_id === u.id).length }; }),
    totals: { matches: ms.length, completed: ms.filter((m) => m.status === 'completed').length, technical: ms.filter((m) => m.details?.technical).length, disqualifications: apps.length, appeals: reports.length, appeals_resolved: reports.filter((r) => r.status === 'resolved').length },
    decisions: reports.filter((r) => r.status !== 'open').slice(0, 20).map((r) => ({ id: r.id, status: r.status, resolution: r.resolution, at: r.updated_at || r.created_at })),
  };
});

// ---------- Jadvalni ko'rib chiqish va tasdiqlash ----------
route('GET', '/competitions/:id/review', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!(isOrganizerOf(ctx.user, c) || isChiefOf(ctx.user, c))) throw forbidden('not_your_competition');
  const matches = await db.select('matches', { where: { competition_id: c.id }, order: ['start_at', 'asc'] });
  const apps = await db.select('applications', { where: { competition_id: c.id } });
  const name = new Map(apps.map((a) => [a.id, a.entrant_name]));
  const refIds = [...new Set(matches.map((m) => m.referee_id).filter(Boolean))];
  const refs = refIds.length ? await db.select('users', { where: { id: { in: refIds } } }) : [];
  const inv = await involvementFor(c.id);
  const conflicts = findConflicts(matches, { durationMin: c.rules?.match_minutes || 60, restMinutes: 0 });
  const coi = matches.filter((m) => m.referee_id && !['heat', 'event'].includes(m.stage) && hasConflictOfInterest(m.referee_id, m, inv)).map((m) => m.id);
  const logs = matches.length ? await db.select('audit_logs', { where: { entity: 'match', entity_id: { in: matches.map((m) => String(m.id)) } }, order: ['created_at', 'desc'], limit: 300 }) : [];
  const actors = logs.length ? await db.select('users', { where: { id: { in: [...new Set(logs.map((l) => l.actor_id).filter(Boolean))] } } }) : [];
  const approved = apps.filter((a) => a.status === 'approved');
  return {
    schedule_status: c.schedule_status, note: c.schedule_note, chief_referee_id: c.chief_referee_id,
    approver: c.chief_referee_id ? 'chief_referee' : 'organizer', can_approve: canJudge(ctx.user, c),
    matches: matches.map((m) => ({ ...m, a_name: name.get(m.a_id) || null, b_name: name.get(m.b_id) || null, entries: m.details?.entries ? m.details.entries.map((e) => ({ ...e, name: name.get(e.app_id) || null })) : undefined, referee_name: (() => { const r = refs.find((x) => x.id === m.referee_id); return r ? `${r.first_name} ${r.last_name}` : null; })() })),
    conflicts, conflict_of_interest: coi,
    unassigned: matches.filter((m) => !m.referee_id && m.status === 'scheduled' && m.published === false && !(m.details?.bye)).length,
    weigh_in_pending: approved.filter((a) => a.weight_class && !a.weight_verified).length,
    edits: logs.filter((l) => ['match.update', 'match.update_published', 'match.technical', 'match.result_reject', 'match.reopen'].includes(l.action)).slice(0, 50).map((l) => ({ at: l.created_at, match_id: l.entity_id, action: l.action, reason: l.reason, actor: (() => { const u = actors.find((x) => x.id === l.actor_id); return u ? `${u.first_name} ${u.last_name}` : null; })() })),
  };
});

route('POST', '/competitions/:id/schedule/approve', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!canJudge(ctx.user, c)) throw forbidden(isOrganizerOf(ctx.user, c) ? 'chief_referee_required' : 'not_your_competition');
  const matches = await db.select('matches', { where: { competition_id: c.id } });
  const draft = matches.filter((m) => m.published === false);
  if (!draft.length) throw conflict('nothing_to_approve');
  const conflicts = findConflicts(matches.filter((m) => m.status !== 'cancelled'), { durationMin: c.rules?.match_minutes || 60, restMinutes: 0 });
  if (conflicts.length && !ctx.body.force) throw conflict('schedule_conflict', { conflicts });
  if (ctx.body.force && conflicts.length) str(ctx.body.reason, { min: 3, max: 500, field: 'reason' });
  const first = !matches.some((m) => m.published !== false);
  for (const m of draft) await db.update('matches', { id: m.id }, { published: true });
  await db.update('competitions', { id: c.id }, { schedule_status: 'approved', schedule_note: null });
  const fallback = !c.chief_referee_id;
  await audit(ctx, 'schedule.approve', 'competition', c.id, { after: { published: draft.length, by_organizer_fallback: fallback && ctx.user.role !== 'superadmin' }, reason: ctx.body.reason || null });
  const apps = await entrantsOf(c.id, ['approved']);
  const recips = [];
  for (const a of apps) recips.push(...await recipientsOfApplication(a));
  await notifyMany(recips, first ? 'schedule.published' : 'schedule.round_published', { competition_id: c.id, title: c.title });
  const byRef = new Map();
  for (const m of draft) if (m.referee_id) byRef.set(m.referee_id, (byRef.get(m.referee_id) || 0) + 1);
  for (const [ref, n] of byRef) await notify(ref, 'match.referee_assigned', { competition_id: c.id, title: c.title, count: n }, { important: true });
  if (ctx.user.id !== c.organizer_id) await notify(c.organizer_id, 'schedule.approved', { competition_id: c.id, title: c.title });
  return { ok: true, published: draft.length, schedule_status: 'approved' };
});

route('POST', '/competitions/:id/schedule/request-changes', authn, requireRole('chief_referee'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!isChiefOf(ctx.user, c)) throw forbidden('not_your_competition');
  const reason = str(ctx.body.reason, { min: 3, max: 1000, field: 'reason' });
  await db.update('competitions', { id: c.id }, { schedule_note: reason });
  await audit(ctx, 'schedule.request_changes', 'competition', c.id, { reason });
  await notify(c.organizer_id, 'schedule.changes_requested', { competition_id: c.id, title: c.title, reason }, { important: true });
  return { ok: true };
});

// Tasdiqlangan jadvalni qayta ochish: faqat Bosh hakam (sabab va audit bilan). O'tkazilmagan o'yinlar yana qoralamaga qaytadi.
route('POST', '/competitions/:id/schedule/reopen', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!canJudge(ctx.user, c)) throw forbidden('chief_referee_required');
  const reason = str(ctx.body.reason, { min: 3, max: 500, field: 'reason' });
  const matches = await db.select('matches', { where: { competition_id: c.id, status: 'scheduled' } });
  for (const m of matches) await db.update('matches', { id: m.id }, { published: false });
  await db.update('competitions', { id: c.id }, { schedule_status: 'draft' });
  await audit(ctx, 'schedule.reopen', 'competition', c.id, { after: { unpublished: matches.length }, reason });
  const refs = [...new Set(matches.map((m) => m.referee_id).filter(Boolean))];
  await notifyMany(refs, 'schedule.reopened', { competition_id: c.id, title: c.title, reason }, { important: true });
  if (ctx.user.id !== c.organizer_id) await notify(c.organizer_id, 'schedule.reopened', { competition_id: c.id, title: c.title, reason }, { important: true });
  return { ok: true, unpublished: matches.length };
});

// ---------- Vazn tekshiruvi (taroziga tortish) ----------
route('POST', '/applications/:id/weigh-in', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const a = isUuid(ctx.params.id) && await db.one('applications', { id: ctx.params.id });
  if (!a) throw notFound();
  const c = await loadCompetition(a.competition_id);
  if (!canJudge(ctx.user, c)) throw forbidden('not_chief_referee');
  const classes = c.category?.weight_classes || [];
  if (!classes.length) throw conflict('no_weight_classes');
  const kg = num(ctx.body.weight_kg, { min: 10, max: 300, field: 'weight_kg' });
  const actual = classOfWeight(kg, classes);
  const ok = !!actual && actual.label === a.weight_class;
  const patch = { weight_kg: kg, weight_verified: ok };
  if (!ok && ctx.body.move && actual) { patch.weight_class = actual.label; patch.weight_verified = true; }
  const [u] = await db.update('applications', { id: a.id }, patch);
  await audit(ctx, 'application.weigh_in', 'application', a.id, { before: { weight_class: a.weight_class, weight_kg: a.weight_kg }, after: { weight_kg: kg, class: actual?.label, verified: patch.weight_verified, moved: !!patch.weight_class } });
  if (!ok) await notifyMany(await recipientsOfApplication(a), 'application.weigh_in_failed', { competition_id: c.id, title: c.title, declared: a.weight_class, actual: actual?.label || '—', moved: !!patch.weight_class }, { important: true });
  return { application: u, matches_class: ok, actual_class: actual?.label || null };
});

// ---------- Diskvalifikatsiya va chiqib ketish ----------
route('POST', '/applications/:id/disqualify', authn, requireRole('organizer', 'chief_referee'), async (ctx) => {
  const a = isUuid(ctx.params.id) && await db.one('applications', { id: ctx.params.id });
  if (!a) throw notFound();
  const c = await loadCompetition(a.competition_id);
  if (!canJudge(ctx.user, c)) throw forbidden('not_chief_referee');
  if (a.status !== 'approved') throw conflict('not_approved');
  if (!RUNNING.includes(c.status)) throw conflict('competition_not_running');
  const reason = str(ctx.body.reason, { min: 3, max: 500, field: 'reason' });
  const u = await forfeitEntrant(ctx, c, a, 'disqualified', reason);
  return { application: u };
});

route('POST', '/applications/:id/withdraw', authn, async (ctx) => {
  const a = isUuid(ctx.params.id) && await db.one('applications', { id: ctx.params.id });
  if (!a) throw notFound();
  const c = await loadCompetition(a.competition_id);
  const mine = a.applicant_id === ctx.user.id;
  if (!mine && !isOrganizerOf(ctx.user, c)) throw forbidden('not_your_application');
  if (a.status !== 'approved') throw conflict('not_approved');
  if (!['scheduled', 'in_progress'].includes(c.status)) throw conflict('withdraw_not_allowed');
  const reason = ctx.body.reason ? str(ctx.body.reason, { max: 500 }) : null;
  const u = await forfeitEntrant(ctx, c, a, 'withdrawn', reason);
  return { application: u };
});
