// Uchrashuv oqimi: natijani tasdiqlash, g'olib/yutqazuvchini keyingi o'yinlarga o'tkazish,
// texnik mag'lubiyat, diskvalifikatsiya va chiqib ketish (forfeit), hakam bandligi va manfaatlar to'qnashuvi.
import { db } from '../db/index.js';
import { buildInvolvement } from '../lib/engines.js';
import { audit, notify, notifyMany, getSports, recipientsOfApplication } from './common.js';

const INACTIVE = ['withdrawn', 'disqualified'];

async function placeInto(matchId, slot, appId) {
  if (!matchId || !slot || !appId) return;
  await db.update('matches', { id: matchId }, { [slot === 'a' ? 'a_id' : 'b_id']: appId });
}

// G'olibni (va double elimination'da yutqazuvchini) keyingi o'yinlarga o'tkazadi.
export async function propagate(m, winnerApp, loserApp) {
  if (m.label === 'GF' && m.next_match_id) {
    // Katta final: quyi setka g'olibi (b tomon) yutsa — qayta o'yin; aks holda qayta o'yin bekor.
    if (winnerApp && winnerApp === m.b_id) await db.update('matches', { id: m.next_match_id }, { a_id: m.a_id, b_id: m.b_id });
    else await db.update('matches', { id: m.next_match_id }, { status: 'cancelled' });
    return;
  }
  if (winnerApp) await placeInto(m.next_match_id, m.next_slot, winnerApp);
  if (loserApp) await placeInto(m.loser_next_match_id, m.loser_next_slot, loserApp);
}

export async function confirmMatch(ctx, m, c, side, { quiet = false } = {}) {
  const winnerApp = side === 'a' ? m.a_id : side === 'b' ? m.b_id : null;
  const loserApp = side === 'a' ? m.b_id : side === 'b' ? m.a_id : null;
  const [u] = await db.update('matches', { id: m.id }, { status: 'completed', winner_id: winnerApp, confirmed_by: ctx.user.id });
  await propagate(m, winnerApp, loserApp);
  if (c.status === 'scheduled') await db.update('competitions', { id: c.id }, { status: 'in_progress' });
  await audit(ctx, 'match.result_confirm', 'match', m.id, { after: { score: [m.score_a, m.score_b], winner: winnerApp } });
  if (!quiet) {
    const apps = await db.select('applications', { where: { id: { in: [m.a_id, m.b_id].filter(Boolean) } } });
    for (const a of apps) await notifyMany(await recipientsOfApplication(a), 'result.confirmed', { competition_id: c.id, title: c.title, match_id: m.id, a: apps.find((x) => x.id === m.a_id)?.entrant_name, b: apps.find((x) => x.id === m.b_id)?.entrant_name, score: `${m.score_a}:${m.score_b}` });
    if (m.referee_id) await notify(m.referee_id, 'result.confirmed', { competition_id: c.id, title: c.title, match_id: m.id, score: `${m.score_a}:${m.score_b}` });
  }
  await resolveForfeits(ctx, c);
  return u;
}

// Texnik mag'lubiyat: sport profilidagi tech_score bo'yicha hisob yoziladi, natija rasmiy tarzda audit qilinadi.
export async function completeTechnical(ctx, c, m, winSide, { kind = 'technical_defeat', reason = null } = {}) {
  const sports = await getSports(); const sport = sports.find((s) => s.id === c.sport_id);
  const [w, l] = sport?.config?.tech_score || [1, 0];
  const winnerApp = winSide === 'a' ? m.a_id : m.b_id, loserApp = winSide === 'a' ? m.b_id : m.a_id;
  const patch = { status: 'completed', score_a: winSide === 'a' ? w : l, score_b: winSide === 'a' ? l : w, winner_id: winnerApp, confirmed_by: ctx.user.id, details: { ...(m.details || {}), technical: kind, reason }, note: reason || m.note };
  const [u] = await db.update('matches', { id: m.id }, patch);
  await propagate(m, winnerApp, loserApp);
  await audit(ctx, 'match.technical', 'match', m.id, { before: { status: m.status }, after: { kind, winner: winnerApp, score: [patch.score_a, patch.score_b] }, reason });
  const apps = await db.select('applications', { where: { id: { in: [m.a_id, m.b_id].filter(Boolean) } } });
  for (const a of apps) await notifyMany(await recipientsOfApplication(a), 'result.technical', { competition_id: c.id, title: c.title, match_id: m.id, kind, reason }, { important: true });
  return u;
}

// Ishtirokchi chiqib ketgan/diskvalifikatsiya qilingan bo'lsa, uning qolgan o'yinlari raqibga texnik g'alaba bo'lib yopiladi.
export async function resolveForfeits(ctx, c) {
  for (let guard = 0; guard < 80; guard++) {
    const apps = await db.select('applications', { where: { competition_id: c.id, status: { in: INACTIVE } } });
    if (!apps.length) return;
    const inactive = new Map(apps.map((a) => [a.id, a.status]));
    const open = await db.select('matches', { where: { competition_id: c.id, status: { in: ['scheduled', 'live', 'submitted'] } } });
    const m = open.find((x) => x.a_id && x.b_id && x.stage !== 'heat' && x.stage !== 'event' && (inactive.has(x.a_id) || inactive.has(x.b_id)));
    if (!m) return;
    if (inactive.has(m.a_id) && inactive.has(m.b_id)) { await db.update('matches', { id: m.id }, { status: 'cancelled', note: 'both_inactive' }); continue; }
    const winSide = inactive.has(m.a_id) ? 'b' : 'a';
    const kind = inactive.get(winSide === 'a' ? m.b_id : m.a_id) === 'disqualified' ? 'disqualification' : 'withdrawal';
    await completeTechnical(ctx, c, m, winSide, { kind, reason: kind });
  }
}

export async function forfeitEntrant(ctx, c, app, kind, reason) {
  const status = kind === 'disqualified' ? 'disqualified' : 'withdrawn';
  const [u] = await db.update('applications', { id: app.id }, { status, reject_reason: reason || null });
  await audit(ctx, status === 'disqualified' ? 'application.disqualify' : 'application.withdraw', 'application', app.id, { before: { status: app.status }, after: { status }, reason });
  // start guruhlari va baholash o'yinlari: ishtirokchi qatnashchilar ro'yxatida "chiqqan" deb belgilanadi
  const events = await db.select('matches', { where: { competition_id: c.id, stage: { in: ['heat', 'event'] }, status: { in: ['scheduled', 'live', 'submitted'] } } });
  for (const e of events) {
    const entries = e.details?.entries || [];
    if (entries.some((x) => x.app_id === app.id)) await db.update('matches', { id: e.id }, { details: { ...e.details, entries: entries.map((x) => (x.app_id === app.id ? { ...x, out: status } : x)) } });
  }
  await resolveForfeits(ctx, c);
  await notifyMany(await recipientsOfApplication(app), `application.${status}`, { competition_id: c.id, title: c.title, reason }, { important: true });
  await notify(c.organizer_id, `application.${status}`, { competition_id: c.id, title: c.title, name: app.entrant_name, reason }, { important: true });
  if (c.chief_referee_id) await notify(c.chief_referee_id, `application.${status}`, { competition_id: c.id, title: c.title, name: app.entrant_name, reason });
  return u;
}

// Hakam manfaatlar to'qnashuvi: hakam ishtirokchi yoki jamoa a'zosi bo'lsa shu o'yinga biriktirilmaydi.
export async function involvementFor(compId) {
  const apps = await db.select('applications', { where: { competition_id: compId, status: { in: ['pending', 'approved', 'waitlist', 'withdrawn', 'disqualified'] } } });
  const teamIds = [...new Set(apps.map((a) => a.team_id).filter(Boolean))];
  const members = teamIds.length ? await db.select('team_members', { where: { team_id: { in: teamIds }, status: 'active' } }) : [];
  return buildInvolvement(apps, members);
}

// Hakamlarning boshqa musobaqalardagi band vaqtlari
export async function externalBusyFor(refIds, excludeCompId) {
  const out = new Map();
  if (!refIds.length) return out;
  const ms = await db.select('matches', { where: { referee_id: { in: refIds }, status: { in: ['scheduled', 'live', 'submitted'] } } });
  const other = ms.filter((x) => x.competition_id !== excludeCompId && x.start_at);
  const compIds = [...new Set(other.map((x) => x.competition_id))];
  const comps = compIds.length ? await db.select('competitions', { where: { id: { in: compIds } } }) : [];
  for (const x of other) {
    const dur = (comps.find((c) => c.id === x.competition_id)?.rules?.match_minutes || 60) * 60000;
    const s = new Date(x.start_at).getTime();
    if (!out.has(x.referee_id)) out.set(x.referee_id, []);
    out.get(x.referee_id).push([s, s + dur]);
  }
  return out;
}
