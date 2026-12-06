import { route, bad, forbidden, notFound, conflict } from '../lib/http.js';
import { db } from '../db/index.js';
import { randomCode } from '../lib/crypto.js';
import { str, isUuid, limit, normEmail, imageUrl } from '../lib/util.js';
import { computeStandings } from '../lib/tournament.js';
import { classOfWeight } from '../lib/engines.js';
import { authn, requireRole, audit, notify, getSports, loadCompetition, rulesFor, recipientsOfApplication, isVisibleTo, publicCompetition } from './common.js';

const ageOn = (birth, ref = new Date()) => { const b = new Date(birth); let a = ref.getFullYear() - b.getFullYear(); const m = ref.getMonth() - b.getMonth(); if (m < 0 || (m === 0 && ref.getDate() < b.getDate())) a--; return a; };

// ---------- Ariza topshirish ----------
route('POST', '/competitions/:id/apply', authn, requireRole('participant'), limit('apply', 30, 3600000), async (ctx) => {
  const c = await loadCompetition(ctx.params.id);
  if (!isVisibleTo(c, ctx.user, ctx.body.code)) throw notFound('competition_not_found');
  if (c.status !== 'registration_open') throw conflict('registration_closed');
  if (c.reg_deadline && new Date(c.reg_deadline) < new Date()) throw conflict('registration_deadline_passed');
  if (c.visibility === 'invite' && ctx.body.code !== c.invite_code && c.organizer_id !== ctx.user.id) throw forbidden('invite_required');
  // Har bir musobaqadan oldin yashash joyi to'liq bo'lishi kerak; to'ldirilgan bo'lsa qayta so'ralmaydi
  { const loc = ctx.user.settings?.location || {}; const miss = [];
    if (!ctx.user.region) miss.push('region'); if (!loc.district) miss.push('district'); if (!loc.address) miss.push('address');
    if (miss.length) throw bad('profile_incomplete', { fields: miss }); }
  const cat = c.category || {};
  const entry = cat.entry || 'team';
  if (cat.age_min || cat.age_max) {
    if (!ctx.user.birth_date) throw bad('birth_date_required');
    const age = ageOn(ctx.user.birth_date, c.start_date ? new Date(c.start_date) : new Date());
    if ((cat.age_min && age < cat.age_min) || (cat.age_max && age > cat.age_max)) throw bad('age_not_allowed', { age });
  }
  if (cat.gender && cat.gender !== 'any') {
    if (!ctx.user.gender) throw bad('gender_required');
    if (ctx.user.gender !== cat.gender) throw bad('gender_not_allowed');
  }
  let team = null, name;
  if (entry === 'team') {
    if (!isUuid(ctx.body.team_id)) throw bad('team_required');
    team = await db.one('teams', { id: ctx.body.team_id });
    if (!team) throw notFound('team_not_found');
    const mem = await db.one('team_members', { team_id: team.id, user_id: ctx.user.id });
    if (!mem || mem.role !== 'captain' || mem.status !== 'active') throw forbidden('captain_only');
    if (team.sport_id && c.sport_id && team.sport_id !== c.sport_id) throw bad('team_sport_mismatch');
    const size = (await db.select('team_members', { where: { team_id: team.id, status: 'active' } })).filter((x) => x.role !== 'coach').length;
    if (size < c.team_size_min) throw bad('team_too_small', { have: size, need: c.team_size_min });
    if (size > c.team_size_max) throw bad('team_too_large', { have: size, max: c.team_size_max });
    name = team.name;
  } else {
    name = `${ctx.user.first_name} ${ctx.user.last_name}`.trim();
  }
  // vazn toifasi (kurash, boks, dzyudo...), reyting (shaxmat) yoki start natijasi (yugurish/suzish)
  const extra = {};
  const classes = cat.weight_classes || [];
  if (classes.length) {
    const wc = String(ctx.body.weight_class || '');
    if (!classes.some((k) => k.label === wc)) throw bad('weight_class_required');
    extra.weight_class = wc;
    if (ctx.body.weight_kg !== undefined && ctx.body.weight_kg !== '') {
      const kg = Number(ctx.body.weight_kg);
      if (!Number.isFinite(kg) || kg < 10 || kg > 300) throw bad('invalid_weight');
      const actual = classOfWeight(kg, classes);
      if (!actual || actual.label !== wc) throw bad('weight_class_mismatch', { actual: actual?.label || null });
      extra.weight_kg = kg;
    }
  }
  if (ctx.body.rating !== undefined && ctx.body.rating !== '') { const r = Number(ctx.body.rating); if (!Number.isFinite(r) || r < 0 || r > 4000) throw bad('invalid_rating'); extra.seed_value = r; }
  if (ctx.body.seed_time) {
    const mt = String(ctx.body.seed_time).trim().match(/^(?:(\d{1,2}):)?(\d{1,2})(?:[.,](\d{1,3}))?$/);
    if (!mt) throw bad('invalid_time');
    extra.seed_value = ((Number(mt[1] || 0) * 60) + Number(mt[2])) * 1000 + Math.round(Number(`0.${mt[3] || 0}`) * 1000);
  }
  const active = await db.select('applications', { where: { competition_id: c.id, status: { in: ['pending', 'approved', 'waitlist'] } } });
  if (active.some((a) => a.applicant_id === ctx.user.id || (team && a.team_id === team.id))) throw conflict('already_applied');
  const approved = active.filter((a) => a.status === 'approved').length;
  const fee = Number(c.fee) > 0;
  let app;
  try {
    app = await db.insert('applications', {
      competition_id: c.id, applicant_id: ctx.user.id, team_id: team?.id || null, entrant_name: name,
      status: approved >= c.max_entrants ? 'waitlist' : 'pending', note: str(ctx.body.note, { max: 500 }),
      payment_status: fee ? 'PENDING' : 'NONE', roster: [], ...extra,
    });
  } catch (e) { if (e.code === 'DUPLICATE') throw conflict('already_applied'); throw e; }
  if (fee) await db.insert('payments', { application_id: app.id, competition_id: c.id, user_id: ctx.user.id, amount: c.fee, currency: c.currency, status: 'PENDING', provider: 'manual' });
  await audit(ctx, 'application.create', 'application', app.id, { after: { competition_id: c.id } });
  await notify(c.organizer_id, 'application.new', { competition_id: c.id, title: c.title, name }, {});
  return { application: app, payment: fee ? { required: true, amount: c.fee, currency: c.currency, provider_connected: false } : { required: false } };
});

route('POST', '/applications/:id/cancel', authn, async (ctx) => {
  const a = isUuid(ctx.params.id) && await db.one('applications', { id: ctx.params.id });
  if (!a || a.applicant_id !== ctx.user.id) throw notFound();
  const c = await loadCompetition(a.competition_id);
  if (!['published', 'registration_open', 'registration_closed'].includes(c.status)) throw conflict('cancel_not_allowed');
  if (c.reg_deadline && new Date(c.reg_deadline) < new Date() && a.status === 'approved') throw conflict('cancel_not_allowed');
  if (['cancelled', 'rejected'].includes(a.status)) throw conflict('already_final');
  const patch = { status: 'cancelled' };
  if (a.payment_status === 'PENDING') patch.payment_status = 'CANCELLED';
  const [u] = await db.update('applications', { id: a.id }, patch);
  if (a.payment_status === 'PENDING') await db.update('payments', { application_id: a.id }, { status: 'CANCELLED' });
  await audit(ctx, 'application.cancel', 'application', a.id, { before: { status: a.status } });
  await notify(c.organizer_id, 'application.cancelled', { competition_id: c.id, title: c.title, name: a.entrant_name });
  return { application: u, refund_note: a.payment_status === 'PAID' ? 'contact_organizer' : null };
});

route('GET', '/me/applications', authn, async (ctx) => {
  const teams = await db.select('team_members', { where: { user_id: ctx.user.id, status: 'active' } });
  const mine = await db.select('applications', { where: { applicant_id: ctx.user.id }, order: ['created_at', 'desc'], limit: 200 });
  const viaTeam = teams.length ? await db.select('applications', { where: { team_id: { in: teams.map((t) => t.team_id) } } }) : [];
  const all = [...mine, ...viaTeam.filter((a) => !mine.some((m) => m.id === a.id))];
  const comps = all.length ? await db.select('competitions', { where: { id: { in: [...new Set(all.map((a) => a.competition_id))] } } }) : [];
  const sports = await getSports();
  return { items: all.map((a) => ({ ...a, competition: (() => { const c = comps.find((x) => x.id === a.competition_id); return c ? publicCompetition(c, sports) : null; })() })) };
});

// ---------- Jamoalar ----------
async function teamWithMembers(team, viewerId = null) {
  const members = await db.select('team_members', { where: { team_id: team.id } });
  const users = members.length ? await db.select('users', { where: { id: { in: members.map((m) => m.user_id) } } }) : [];
  const voters = members.filter((m) => m.status === 'active' && m.role !== 'coach');
  const tally = new Map(); for (const v of voters) if (v.vote_for) tally.set(v.vote_for, (tally.get(v.vote_for) || 0) + 1);
  const mine = viewerId ? members.find((m) => m.user_id === viewerId) : null;
  return { ...team, eligible: voters.length, need: Math.floor(voters.length / 2) + 1, my_vote: mine?.vote_for || null,
    members: members.map((m) => { const u = users.find((x) => x.id === m.user_id); return { id: m.id, user_id: m.user_id, role: m.role, status: m.status, name: u ? `${u.first_name} ${u.last_name}` : '—', avatar_url: u?.avatar_url || null, region: u?.region || '', votes: tally.get(m.user_id) || 0 }; }) };
}

// Jamoani boshqarish huquqi: sardor yoki murabbiy (faol a'zo) yoki Super Admin
async function managerOf(ctx, teamId) {
  const t = isUuid(teamId) && await db.one('teams', { id: teamId });
  if (!t) throw notFound();
  const m = await db.one('team_members', { team_id: t.id, user_id: ctx.user.id });
  if (ctx.user.role !== 'superadmin' && !(m && m.status === 'active' && ['captain', 'coach'].includes(m.role))) throw forbidden('captain_only');
  return t;
}

route('POST', '/teams', authn, requireRole('participant'), async (ctx) => {
  const name = str(ctx.body.name, { min: 2, max: 60, field: 'name' });
  const t = await db.insert('teams', { name, owner_id: ctx.user.id, sport_id: isUuid(ctx.body.sport_id) ? ctx.body.sport_id : null, region: str(ctx.body.region, { max: 80 }) || null, invite_code: randomCode(8) });
  await db.insert('team_members', { team_id: t.id, user_id: ctx.user.id, role: 'captain', status: 'active' });
  await audit(ctx, 'team.create', 'team', t.id, { after: { name } });
  return { team: await teamWithMembers(t, ctx.user.id) };
});

route('GET', '/me/teams', authn, async (ctx) => {
  const mem = await db.select('team_members', { where: { user_id: ctx.user.id } });
  const teams = mem.length ? await db.select('teams', { where: { id: { in: mem.map((m) => m.team_id) } } }) : [];
  const out = [];
  for (const t of teams) { const full = await teamWithMembers(t, ctx.user.id); const m = mem.find((x) => x.team_id === t.id); out.push({ ...full, my_role: m.role, my_status: m.status, invite_code: m.role === 'captain' ? t.invite_code : undefined }); }
  return { items: out };
});

route('GET', '/teams', async () => {
  const all = await db.select('teams', { order: ['created_at', 'desc'], limit: 200 });
  const owners = all.length ? await db.select('users', { where: { id: { in: [...new Set(all.map((t) => t.owner_id))] } } }) : [];
  const gone = new Set(owners.filter((u) => u.deleted_at).map((u) => u.id));
  const teams = all.filter((t) => !gone.has(t.owner_id)).slice(0, 100);
  const sports = await getSports();
  const counts = new Map();
  const members = teams.length ? await db.select('team_members', { where: { team_id: { in: teams.map((t) => t.id) }, status: 'active' } }) : [];
  for (const m of members) if (m.role !== 'coach') counts.set(m.team_id, (counts.get(m.team_id) || 0) + 1);
  return { items: teams.map((t) => ({ id: t.id, name: t.name, region: t.region, logo_url: t.logo_url || null, sport: sports.find((s) => s.id === t.sport_id)?.code || null, members: counts.get(t.id) || 0 })) };
});

route('GET', '/teams/:id', authn, async (ctx) => {
  const t = isUuid(ctx.params.id) && await db.one('teams', { id: ctx.params.id });
  if (!t) throw notFound();
  const mem = await db.one('team_members', { team_id: t.id, user_id: ctx.user.id });
  if (!mem && !['superadmin', 'moderator', 'organizer'].includes(ctx.user.role)) throw forbidden();
  const full = await teamWithMembers(t, ctx.user.id);
  return { team: { ...full, invite_code: mem?.role === 'captain' ? t.invite_code : undefined } };
});

route('POST', '/teams/join', authn, requireRole('participant'), limit('join', 20, 3600000), async (ctx) => {
  const code = str(ctx.body.invite_code, { min: 4, max: 20, field: 'invite_code' }).toUpperCase();
  const t = await db.one('teams', { invite_code: code });
  if (!t) throw notFound('invalid_invite_code');
  try { await db.insert('team_members', { team_id: t.id, user_id: ctx.user.id, role: 'member', status: 'active' }); }
  catch (e) { if (e.code === 'DUPLICATE') throw conflict('already_member'); throw e; }
  await notify(t.owner_id, 'team.joined', { team: t.name, name: `${ctx.user.first_name} ${ctx.user.last_name}` });
  return { team: await teamWithMembers(t) };
});

async function captainOf(ctx, teamId) {
  const t = isUuid(teamId) && await db.one('teams', { id: teamId });
  if (!t) throw notFound();
  const m = await db.one('team_members', { team_id: t.id, user_id: ctx.user.id });
  if ((!m || m.role !== 'captain') && ctx.user.role !== 'superadmin') throw forbidden('captain_only');
  return t;
}

route('POST', '/teams/:id/members', authn, async (ctx) => {
  const t = await managerOf(ctx, ctx.params.id);
  const u = isUuid(ctx.body.user_id) ? await db.one('users', { id: ctx.body.user_id }) : await db.one('users', { email: normEmail(ctx.body.email) });
  if (!u || u.status !== 'active' || u.deleted_at || !['participant', 'organizer', 'referee'].includes(u.role)) throw notFound('user_not_found');
  const role = ['reserve', 'coach'].includes(ctx.body.role) ? ctx.body.role : 'member';
  if (role === 'coach' && (await db.select('team_members', { where: { team_id: t.id, role: 'coach' } })).length) throw conflict('coach_exists');
  try { await db.insert('team_members', { team_id: t.id, user_id: u.id, role, status: 'pending' }); }
  catch (e) { if (e.code === 'DUPLICATE') throw conflict('already_member'); throw e; }
  await notify(u.id, 'team.invite', { team_id: t.id, team: t.name });
  return { team: await teamWithMembers(t, ctx.user.id) };
});

route('PATCH', '/teams/:id', authn, async (ctx) => {
  const t = await managerOf(ctx, ctx.params.id);
  const patch = {};
  if (ctx.body.name !== undefined) patch.name = str(ctx.body.name, { min: 2, max: 60, field: 'name' });
  if (ctx.body.region !== undefined) patch.region = str(ctx.body.region, { max: 80 }) || null;
  if (ctx.body.logo_url !== undefined) { try { patch.logo_url = imageUrl(ctx.body.logo_url); } catch { throw bad('invalid_avatar_url'); } }
  const [u] = Object.keys(patch).length ? await db.update('teams', { id: t.id }, patch) : [t];
  await audit(ctx, 'team.update', 'team', t.id, { after: { name: u.name } });
  return { team: await teamWithMembers(u, ctx.user.id) };
});

// Sardorni jamoa a'zolari saylaydi: ko'pchilik (>50%) ovoz olgan nomzod sardor (jamoa admini) bo'ladi.
route('POST', '/teams/:id/vote', authn, async (ctx) => {
  const t = isUuid(ctx.params.id) && await db.one('teams', { id: ctx.params.id });
  if (!t) throw notFound();
  const members = await db.select('team_members', { where: { team_id: t.id, status: 'active' } });
  const voters = members.filter((m) => m.role !== 'coach');
  const me = voters.find((m) => m.user_id === ctx.user.id);
  if (!me) throw forbidden('not_team_member');
  const cand = voters.find((m) => m.user_id === ctx.body.candidate_id);
  if (!cand) throw bad('invalid_candidate');
  await db.update('team_members', { id: me.id }, { vote_for: cand.user_id });
  const fresh = await db.select('team_members', { where: { team_id: t.id, status: 'active' } });
  const count = fresh.filter((m) => m.role !== 'coach' && m.vote_for === cand.user_id).length;
  const need = Math.floor(voters.length / 2) + 1;
  let elected = false;
  if (count >= need && cand.role !== 'captain') {
    await db.update('team_members', { team_id: t.id, role: 'captain' }, { role: 'member' });
    await db.update('team_members', { id: cand.id }, { role: 'captain' });
    await db.update('teams', { id: t.id }, { owner_id: cand.user_id });
    elected = true;
    await audit(ctx, 'team.captain_elected', 'team', t.id, { after: { captain: cand.user_id, votes: count, of: voters.length } });
    for (const m of fresh) await notify(m.user_id, 'team.captain_change', { team: t.name });
  }
  if (elected || count >= need) await db.update('team_members', { team_id: t.id }, { vote_for: null });
  return { elected, team: await teamWithMembers(await db.one('teams', { id: t.id }), ctx.user.id) };
});

route('POST', '/teams/:id/respond', authn, async (ctx) => {
  const t = isUuid(ctx.params.id) && await db.one('teams', { id: ctx.params.id });
  const m = t && await db.one('team_members', { team_id: t.id, user_id: ctx.user.id, status: 'pending' });
  if (!m) throw notFound();
  if (ctx.body.accept) await db.update('team_members', { id: m.id }, { status: 'active' });
  else await db.remove('team_members', { id: m.id });
  await notify(t.owner_id, ctx.body.accept ? 'team.joined' : 'team.declined', { team: t.name, name: `${ctx.user.first_name} ${ctx.user.last_name}` });
  return { ok: true };
});

route('DELETE', '/teams/:id/members/:userId', authn, async (ctx) => {
  const t = isUuid(ctx.params.id) && await db.one('teams', { id: ctx.params.id });
  if (!t) throw notFound();
  const self = ctx.params.userId === ctx.user.id;
  if (!self) await managerOf(ctx, t.id);
  const m = await db.one('team_members', { team_id: t.id, user_id: ctx.params.userId });
  if (!m) throw notFound();
  if (m.role === 'captain') throw conflict('captain_cannot_leave');
  await db.remove('team_members', { id: m.id });
  return { ok: true };
});

route('POST', '/teams/:id/captain', authn, async (ctx) => {
  if (ctx.user.role !== 'superadmin') throw forbidden('use_vote');
  const t = await captainOf(ctx, ctx.params.id);
  const target = await db.one('team_members', { team_id: t.id, user_id: ctx.body.user_id, status: 'active' });
  if (!target) throw notFound();
  await db.update('team_members', { team_id: t.id, role: 'captain' }, { role: 'member' });
  await db.update('team_members', { id: target.id }, { role: 'captain' });
  await db.update('teams', { id: t.id }, { owner_id: target.user_id });
  await audit(ctx, 'team.captain_change', 'team', t.id, { after: { captain: target.user_id } });
  return { team: await teamWithMembers(await db.one('teams', { id: t.id })) };
});

route('DELETE', '/teams/:id', authn, async (ctx) => {
  const t = await captainOf(ctx, ctx.params.id);
  const active = await db.select('applications', { where: { team_id: t.id, status: { in: ['pending', 'approved'] } } });
  if (active.length) throw conflict('team_has_active_applications');
  await db.remove('teams', { id: t.id });
  return { ok: true };
});

// ---------- Mening o'yinlarim / dashboard ----------
async function myEntrantIds(user) {
  const apps = await db.select('applications', { where: { applicant_id: user.id } });
  const mem = await db.select('team_members', { where: { user_id: user.id, status: 'active' } });
  const viaTeam = mem.length ? await db.select('applications', { where: { team_id: { in: mem.map((m) => m.team_id) } } }) : [];
  return [...new Map([...apps, ...viaTeam].map((a) => [a.id, a])).values()];
}

async function myMatchesOf(user) {
  const apps = (await myEntrantIds(user)).filter((a) => a.status === 'approved');
  if (!apps.length) return { items: [] };
  const ids = apps.map((a) => a.id);
  const [asA, asB] = await Promise.all([db.select('matches', { where: { a_id: { in: ids } } }), db.select('matches', { where: { b_id: { in: ids } } })]);
  const ms = [...new Map([...asA, ...asB].map((m) => [m.id, m])).values()].filter((m) => m.published !== false).sort((x, y) => ((x.start_at || '') > (y.start_at || '') ? 1 : -1));
  const compIds = [...new Set(ms.map((m) => m.competition_id))];
  const comps = compIds.length ? await db.select('competitions', { where: { id: { in: compIds } } }) : [];
  const all = compIds.length ? await db.select('applications', { where: { competition_id: { in: compIds } } }) : [];
  const name = new Map(all.map((a) => [a.id, a.entrant_name]));
  return { items: ms.map((m) => ({ ...m, referee_id: undefined, a_name: name.get(m.a_id), b_name: name.get(m.b_id), competition: comps.find((c) => c.id === m.competition_id)?.title, mine: ids.includes(m.a_id) ? 'a' : 'b' })) };
}
route('GET', '/me/matches', authn, async (ctx) => myMatchesOf(ctx.user));

// Taqvimga qo'shish: barcha o'yinlarim .ics fayli (Google/Apple Calendar'ga import qilinadi)
route('GET', '/me/calendar.ics', authn, async (ctx) => {
  const { items } = await myMatchesOf(ctx.user);
  const esc = (x) => String(x ?? '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const ts = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ev = items.filter((m) => m.start_at && m.status !== 'cancelled').map((m) => ['BEGIN:VEVENT', `UID:${m.id}@sportturnir`, `DTSTAMP:${ts(new Date())}`, `DTSTART:${ts(m.start_at)}`, `DTEND:${ts(m.end_at || new Date(new Date(m.start_at).getTime() + 3600000))}`, `SUMMARY:${esc(`${m.a_name || '?'} — ${m.b_name || '?'}`)}`, `DESCRIPTION:${esc(m.competition || '')}`, `LOCATION:${esc(m.field || '')}`, 'END:VEVENT'].join('\r\n'));
  return { __raw: true, type: 'text/calendar; charset=utf-8', disposition: 'attachment; filename="sportturnir-matches.ics"', body: ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SportTurnir//UZ', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n') };
});

route('GET', '/me/stats', authn, async (ctx) => {
  const apps = (await myEntrantIds(ctx.user)).filter((a) => a.status === 'approved');
  const ids = new Set(apps.map((a) => a.id));
  const ms = ids.size ? (await db.select('matches', { where: { competition_id: { in: [...new Set(apps.map((a) => a.competition_id))] }, status: 'completed' } })).filter((m) => m.a_id && m.b_id && m.published !== false) : [];
  const s = { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0 };
  for (const m of ms) {
    const side = ids.has(m.a_id) ? 'a' : ids.has(m.b_id) ? 'b' : null; if (!side) continue;
    const my = Number(side === 'a' ? m.score_a : m.score_b), op = Number(side === 'a' ? m.score_b : m.score_a);
    s.played++; s.gf += my; s.ga += op;
    if (my > op) s.won++; else if (my < op) s.lost++; else s.drawn++;
  }
  return { stats: s };
});

route('GET', '/participant/dashboard', authn, async (ctx) => {
  const apps = await myEntrantIds(ctx.user);
  const comps = apps.length ? await db.select('competitions', { where: { id: { in: [...new Set(apps.map((a) => a.competition_id))] } } }) : [];
  const upcoming = await db.select('competitions', { where: { status: 'registration_open', visibility: 'public', moderation: 'ok', deleted_at: null }, order: ['start_date', 'asc'], limit: 5 });
  const sports = await getSports();
  const teams = await db.count('team_members', { user_id: ctx.user.id, status: 'active' });
  const unread = await db.count('notifications', { user_id: ctx.user.id, read: false, archived: false });
  return {
    kpis: {
      active_applications: apps.filter((a) => ['pending', 'approved', 'waitlist'].includes(a.status)).length,
      approved: apps.filter((a) => a.status === 'approved').length,
      pending_payments: apps.filter((a) => a.payment_status === 'PENDING' && ['pending', 'approved', 'waitlist'].includes(a.status)).length,
      teams, unread,
    },
    pending_payments: apps.filter((a) => a.payment_status === 'PENDING' && ['pending', 'approved', 'waitlist'].includes(a.status)).map((a) => ({ id: a.id, competition: comps.find((c) => c.id === a.competition_id)?.title, amount: comps.find((c) => c.id === a.competition_id)?.fee, currency: comps.find((c) => c.id === a.competition_id)?.currency })),
    open: upcoming.map((c) => publicCompetition(c, sports)),
  };
});

void computeStandings; void rulesFor; void recipientsOfApplication;
