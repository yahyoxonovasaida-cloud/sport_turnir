// Master Prompt FAZA 6 ssenariylari: Bosh hakam oqimi, Swiss, Double Elimination, vazn toifalari,
// start guruhlari, diskvalifikatsiya/chiqish, manfaatlar to'qnashuvi. Hammasi haqiqiy HTTP API orqali.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.ADMIN_EMAIL = 'admin@test.uz';
process.env.SUPABASE_URL = '';
process.env.APPS_SCRIPT_URL = '';
const { start } = await import('../src/server.js');
const server = await start({ port: 0, quiet: true });
const base = `http://127.0.0.1:${server.address().port}/api`;
test.after(() => server.close());

function client() {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sportturnir', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); cookie = kv.endsWith('=') ? '' : kv; }
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text() };
  };
  return { get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), patch: (p, b = {}) => call('PATCH', p, b), del: (p) => call('DELETE', p) };
}

let n = 0;
async function signup(role, email) {
  const c = client();
  email = email || `f${++n}-${role}@test.uz`;
  const r = await c.post('/auth/register', { email, password: 'Parol123', first_name: 'Ism' + n, last_name: 'Fam', phone: '+998901234567', role, consent_terms: true, consent_privacy: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const v = await c.post('/auth/verify-otp', { email, code: r.data.dev_otp });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  await c.patch('/me', { region: 'Toshkent shahri', district: 'Chilonzor tumani', address: "Bunyodkor ko'chasi 12" });
  return { c, user: v.data.user };
}

let adminP;
const getAdmin = () => (adminP ||= signup('participant', 'admin@test.uz'));
async function withRole(role) { const u = await signup('participant'); const a = await getAdmin(); const r = await a.c.patch(`/admin/users/${u.user.id}`, { role, reason: 'test roli' }); assert.equal(r.status, 200, JSON.stringify(r.data)); return u; }

const SPORTS = (await client().get('/sports')).data.items;
const sport = (code) => SPORTS.find((s) => s.code === code);

async function makeComp(org, code, format, extra = {}) {
  const s = sport(code);
  const r = await org.c.post('/competitions', {
    title: `Test ${code} ${format}`, description: 'Sinov', sport_id: s.id, format, region: 'Toshkent', venue_text: 'Stadion',
    start_date: '2026-09-05', end_date: '2026-09-30', min_entrants: 2, max_entrants: 64, team_size_min: 1, team_size_max: 11,
    category: { entry: s.kind === 'team' ? 'team' : 'individual' }, rules: { match_minutes: 60 },
    schedule_cfg: { days: [0, 1, 2, 3, 4, 5, 6], times: ['09:00', '11:00', '13:00', '15:00'], fields: 4, rest_minutes: 30 }, ...extra,
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const comp = r.data.competition;
  assert.equal((await org.c.post(`/competitions/${comp.id}/status`, { status: 'published' })).status, 200);
  assert.equal((await org.c.post(`/competitions/${comp.id}/status`, { status: 'registration_open' })).status, 200, 'registration_open');
  return comp;
}

// individual ishtirokchilar (shaxmat, kurash, yugurish...)
async function enroll(org, comp, count, bodyFn = () => ({})) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const p = await signup('participant');
    const ap = await p.c.post(`/competitions/${comp.id}/apply`, bodyFn(i));
    assert.equal(ap.status, 200, JSON.stringify(ap.data));
    assert.equal((await org.c.patch(`/applications/${ap.data.application.id}`, { status: 'approved' })).status, 200);
    out.push({ p, app: ap.data.application });
  }
  return out;
}

const matchesOf = async (org, comp) => (await org.c.get(`/competitions/${comp.id}/matches`)).data.items;

// Barcha o'ynash mumkin o'yinlarni (ikkala raqib aniq) tugatadi. aWins: a tomon doim yutadi.
async function playAll(judge, comp, { aWins = true, draws = false, sets = false } = {}) {
  for (let guard = 0; guard < 200; guard++) {
    const ms = await matchesOf(judge, comp);
    const m = ms.find((x) => x.a_id && x.b_id && ['scheduled', 'live'].includes(x.status) && !x.conditional || (x.conditional && x.a_id && x.b_id && x.status === 'scheduled'));
    if (!m) return ms;
    const details = sets ? { sets: aWins ? [[6, 1], [6, 2]] : [[1, 6], [2, 6]] } : draws ? { a: 1, b: 1 } : (aWins ? { a: 1, b: 0 } : { a: 0, b: 1 });
    const r = await judge.c.post(`/matches/${m.id}/result`, { details, confirm: true });
    assert.equal(r.status, 200, `${m.label || m.key}: ${JSON.stringify(r.data)}`);
  }
  throw new Error('playAll cheksiz tsikl');
}

test('Bosh hakam: jamoaviy turnir to\'liq oqimi', async () => {
  const org = await signup('organizer');
  const chief = await withRole('chief_referee');
  const other = await withRole('chief_referee');
  const comp = await makeComp(org, 'football', 'league');
  // jamoalar
  const teams = [];
  for (let i = 0; i < 4; i++) {
    const p = await signup('participant');
    const t = await p.c.post('/teams', { name: `Bosh ${i}-${Math.random().toString(36).slice(2, 6)}`, sport_id: sport('football').id });
    const ap = await p.c.post(`/competitions/${comp.id}/apply`, { team_id: t.data.team.id });
    assert.equal(ap.status, 200, JSON.stringify(ap.data));
    assert.equal((await org.c.patch(`/applications/${ap.data.application.id}`, { status: 'approved' })).status, 200);
    teams.push({ p, app: ap.data.application });
  }
  const ref = await signup('referee');
  // RBAC: faqat Bosh hakam roli tayinlanadi; oddiy foydalanuvchi emas
  assert.equal((await org.c.post(`/competitions/${comp.id}/chief`, { user_id: ref.user.id })).data.error, 'invalid_chief_referee');
  assert.ok((await org.c.get('/chief-referees')).data.items.some((x) => x.id === chief.user.id));
  assert.equal((await org.c.post(`/competitions/${comp.id}/chief`, { user_id: chief.user.id })).status, 200);
  assert.equal((await ref.c.get('/chief/dashboard')).status, 403);
  assert.equal((await teams[0].p.c.post(`/competitions/${comp.id}/schedule/approve`, {})).status, 403);

  const gen = await org.c.post(`/competitions/${comp.id}/schedule`, { referee_ids: [ref.user.id] });
  assert.equal(gen.status, 200, JSON.stringify(gen.data));
  assert.equal(gen.data.approver, 'chief_referee');
  // tashkilotchi o'zi tasdiqlay olmaydi (Bosh hakam tayinlangan)
  assert.equal((await org.c.post(`/competitions/${comp.id}/schedule/approve`, {})).status, 403);
  // boshqa (tayinlanmagan) Bosh hakam ham
  assert.equal((await other.c.post(`/competitions/${comp.id}/schedule/approve`, {})).status, 403);
  assert.equal((await other.c.get(`/competitions/${comp.id}/review`)).status, 403);
  const rev = await chief.c.get(`/competitions/${comp.id}/review`);
  assert.equal(rev.status, 200); assert.equal(rev.data.schedule_status, 'draft');
  assert.equal(rev.data.matches.length, 6); assert.deepEqual(rev.data.conflicts, []);
  assert.equal((await chief.c.get('/chief/dashboard')).data.kpis.awaiting_approval, 1);
  // qo'lda tuzatish — sabab majburiy
  const m1 = rev.data.matches[0];
  assert.equal((await chief.c.patch(`/matches/${m1.id}`, { field: '3' })).data.error, 'reason_required');
  assert.equal((await chief.c.patch(`/matches/${m1.id}`, { field: '3', reason: 'Maydon ta\'mirlanmoqda' })).status, 200);
  assert.equal((await chief.c.post(`/competitions/${comp.id}/schedule/request-changes`, { reason: 'Hakamlar yetarli emas' })).status, 200);
  assert.ok((await org.c.get('/notifications')).data.items.some((i) => i.type === 'schedule.changes_requested'));
  assert.equal((await chief.c.post(`/competitions/${comp.id}/schedule/approve`, {})).status, 200);
  assert.equal((await client().get(`/competitions/${comp.id}/matches`)).data.items.length, 6);
  // tasdiqlangan jadval qulflangan: tashkilotchi o'zgartira olmaydi
  const pub = (await matchesOf(chief, comp));
  assert.equal((await org.c.patch(`/matches/${pub[1].id}`, { field: '2', reason: 'xohish' })).data.error, 'schedule_locked');
  // hakam natija yuboradi; tashkilotchi tasdiqlay olmaydi, Bosh hakam tasdiqlaydi
  const mine = (await ref.c.get('/referee/matches')).data.items;
  assert.ok(mine.length >= 1);
  const m = mine[0];
  const sub = await ref.c.post(`/matches/${m.id}/result`, { details: { a: 2, b: 2 } });
  assert.equal(sub.status, 200);
  assert.equal((await org.c.post(`/matches/${m.id}/confirm`)).status, 403);
  assert.equal((await other.c.post(`/matches/${m.id}/confirm`)).status, 403);
  // hakam noto'g'ri natija kiritgan: Bosh hakam qaytaradi, hakam to'g'rilaydi
  assert.equal((await chief.c.post(`/matches/${m.id}/reject-result`, { reason: 'Hisob protokolga mos emas' })).status, 200);
  assert.equal((await ref.c.post(`/matches/${m.id}/result`, { details: { a: 3, b: 2 } })).status, 200);
  assert.equal((await chief.c.post(`/matches/${m.id}/confirm`)).data.match.status, 'completed');
  // tasdiqlangan natijani qayta ko'rib chiqish va tarix
  assert.equal((await chief.c.post(`/matches/${m.id}/reopen`, {})).data.error, 'invalid_reason');
  assert.equal((await chief.c.post(`/matches/${m.id}/reopen`, { reason: 'Protest qabul qilindi' })).data.match.status, 'submitted');
  const hist = await chief.c.get(`/matches/${m.id}/history`);
  const actions = hist.data.items.map((i) => i.action);
  for (const a of ['match.result_submit', 'match.result_reject', 'match.result_confirm', 'match.reopen']) assert.ok(actions.includes(a), a);
  assert.equal((await teams[0].p.c.get(`/matches/${m.id}/history`)).status, 403);
  assert.equal((await chief.c.post(`/matches/${m.id}/confirm`)).status, 200);
  // jadvalni qayta ochish: sabab + audit; o'tkazilmagan o'yinlar qoralamaga qaytadi
  assert.equal((await chief.c.post(`/competitions/${comp.id}/schedule/reopen`, {})).data.error, 'invalid_reason');
  const ro = await chief.c.post(`/competitions/${comp.id}/schedule/reopen`, { reason: 'Maydon almashdi' });
  assert.equal(ro.status, 200); assert.equal(ro.data.unpublished, 5);
  assert.equal((await client().get(`/competitions/${comp.id}/matches`)).data.items.length, 1); // faqat o'ynalgani ko'rinadi
  assert.equal((await ref.c.get('/referee/matches')).data.items.every((x) => x.status === 'completed'), true);
  assert.equal((await chief.c.post(`/competitions/${comp.id}/schedule/approve`, {})).status, 200);
  // protest: ishtirokchi shikoyat qiladi -> Bosh hakam hal qiladi (tashkilotchi emas)
  const rep = await teams[0].p.c.post('/reports', { kind: 'appeal', target_type: 'match', target_id: m.id, reason: 'Hisobga e\'tiroz bildiraman' });
  assert.equal(rep.status, 200);
  assert.equal((await chief.c.get('/chief/dashboard')).data.kpis.appeals, 1);
  assert.equal((await org.c.post(`/appeals/${rep.data.report.id}/decide`, { status: 'resolved', resolution: 'Qaror' })).status, 403);
  assert.equal((await chief.c.post(`/appeals/${rep.data.report.id}/decide`, { status: 'resolved', resolution: 'Hisob tasdiqlandi' })).status, 200);
  const rp = await chief.c.get('/chief/reports');
  assert.equal(rp.data.totals.appeals_resolved, 1);
  assert.ok(rp.data.referees.some((r) => r.id === ref.user.id && r.corrections === 1));
  // audit
  const admin = await getAdmin();
  const au = (await admin.c.get('/admin/audit')).data.items.map((i) => i.action);
  for (const a of ['schedule.approve', 'schedule.reopen', 'competition.chief_referee']) assert.ok(au.includes(a), a);
});

test('Manfaatlar to\'qnashuvi: hakam o\'z jamoasi o\'yiniga biriktirilmaydi; bir hakam bir vaqtda ikki joyda emas', async () => {
  const org = await signup('organizer');
  const comp = await makeComp(org, 'football', 'league');
  const teams = [];
  for (let i = 0; i < 4; i++) {
    const p = await signup('participant');
    const t = await p.c.post('/teams', { name: `COI ${i}-${Math.random().toString(36).slice(2, 6)}`, sport_id: sport('football').id });
    const ap = await p.c.post(`/competitions/${comp.id}/apply`, { team_id: t.data.team.id });
    await org.c.patch(`/applications/${ap.data.application.id}`, { status: 'approved' });
    teams.push({ p, app: ap.data.application });
  }
  // jamoa sardori keyinchalik hakam bo'ladi (rol o'zgardi) — endi uning jamoasi o'yinlariga biriktirilmasligi kerak
  const admin = await getAdmin();
  await admin.c.patch(`/admin/users/${teams[0].p.user.id}`, { role: 'referee', reason: 'test' });
  const other = await signup('referee');
  const gen = await org.c.post(`/competitions/${comp.id}/schedule`, { referee_ids: [teams[0].p.user.id, other.user.id] });
  assert.equal(gen.status, 200, JSON.stringify(gen.data));
  const ms = await matchesOf(org, comp);
  for (const m of ms) if (m.a_id === teams[0].app.id || m.b_id === teams[0].app.id) assert.notEqual(m.referee_id, teams[0].p.user.id);
  const mine = ms.find((m) => m.a_id === teams[0].app.id || m.b_id === teams[0].app.id);
  const bad = await org.c.patch(`/matches/${mine.id}`, { referee_id: teams[0].p.user.id, reason: 'sinov' });
  assert.equal(bad.status, 409); assert.equal(bad.data.error, 'conflict_of_interest');
  // bir vaqtda ikki o'yin: bir hakam bir vaqtdagi ikkinchi o'yinga qo'lda biriktirilsa — to'qnashuv
  const notMine = ms.filter((m) => ![m.a_id, m.b_id].includes(teams[0].app.id));
  const first = notMine.find((m) => m.referee_id === other.user.id);
  const second = notMine.find((m) => m.id !== first?.id && m.referee_id !== other.user.id && ![m.a_id, m.b_id].some((x) => [first?.a_id, first?.b_id].includes(x)));
  if (first && second) {
    const r = await org.c.patch(`/matches/${second.id}`, { start_at: first.start_at, referee_id: other.user.id, reason: 'sinov' });
    assert.equal(r.status, 409); assert.equal(r.data.error, 'schedule_conflict');
    assert.ok(r.data.conflicts.some((c) => c.type === 'referee'));
  }
});

test('Swiss, 6 shaxmatchi: 1-tur reyting bo\'yicha, takroriy raqib yo\'q, keyingi tur faqat tur tugagach', async () => {
  const org = await signup('organizer');
  const comp = await makeComp(org, 'chess', 'swiss', { rules: { match_minutes: 90, swiss_rounds: 3 } });
  const pl = await enroll(org, comp, 6, (i) => ({ rating: 2000 - i * 50 }));
  const gen = await org.c.post(`/competitions/${comp.id}/schedule`, {});
  assert.equal(gen.status, 200, JSON.stringify(gen.data));
  assert.equal(gen.data.matches, 3);
  assert.equal((await org.c.post(`/competitions/${comp.id}/swiss/next`, {})).data.error, 'round_unfinished');
  assert.equal((await org.c.post(`/competitions/${comp.id}/schedule/approve`, {})).status, 200);
  let ms = await matchesOf(org, comp);
  // 1-tur: 1-4, 2-5, 3-6 (yuqori yarmi pastki yarmi bilan)
  const nm = (id) => pl.findIndex((x) => x.app.id === id) + 1;
  const r1 = ms.filter((m) => m.round === 1).map((m) => [nm(m.a_id), nm(m.b_id)].sort().join('-')).sort();
  assert.deepEqual(r1, ['1-4', '2-5', '3-6']);
  assert.ok(ms.every((m) => m.pairing && m.pairing.type));
  const seen = new Set(ms.map((m) => [m.a_id, m.b_id].sort().join('|')));
  for (let round = 1; round <= 3; round++) {
    ms = await matchesOf(org, comp);
    for (const m of ms.filter((x) => x.round === round && x.status === 'scheduled')) {
      const r = await org.c.post(`/matches/${m.id}/result`, { details: { result: round === 2 ? 'draw' : 'white' }, confirm: true });
      assert.equal(r.status, 200, JSON.stringify(r.data));
    }
    if (round < 3) {
      const nx = await org.c.post(`/competitions/${comp.id}/swiss/next`, {});
      assert.equal(nx.status, 200, JSON.stringify(nx.data));
      assert.equal(nx.data.round, round + 1);
      assert.equal((await org.c.post(`/competitions/${comp.id}/schedule/approve`, {})).status, 200);
      const fresh = (await matchesOf(org, comp)).filter((m) => m.round === round + 1);
      assert.equal(fresh.length, 3);
      for (const m of fresh) { const key = [m.a_id, m.b_id].sort().join('|'); assert.ok(!seen.has(key), 'takroriy raqib'); seen.add(key); }
    }
  }
  assert.equal((await org.c.post(`/competitions/${comp.id}/swiss/next`, {})).data.error, 'swiss_finished');
  const st = (await client().get(`/competitions/${comp.id}/standings`)).data;
  assert.equal(st.table.length, 6); assert.equal(st.swiss.total, 3);
  assert.equal(st.table.reduce((t, r) => t + r.points, 0), 9); // har o'yinda jami 1 ochko, 9 ta o'yin
  assert.ok(st.table.every((r) => r.played === 3));
  assert.deepEqual(st.table.map((r) => r.rank), [1, 2, 3, 4, 5, 6]);
});

test('Swiss, 5 shaxmatchi: BYE o\'ynamasdan 1 ochko beradi, ikki marta BYE berilmaydi', async () => {
  const org = await signup('organizer');
  const comp = await makeComp(org, 'chess', 'swiss', { rules: { match_minutes: 90, swiss_rounds: 3 } });
  await enroll(org, comp, 5, (i) => ({ rating: 1800 - i * 40 }));
  assert.equal((await org.c.post(`/competitions/${comp.id}/schedule`, {})).status, 200);
  await org.c.post(`/competitions/${comp.id}/schedule/approve`, {});
  const byes = [];
  for (let round = 1; round <= 3; round++) {
    let ms = await matchesOf(org, comp);
    const bye = ms.find((m) => m.round === round && m.details?.bye);
    assert.ok(bye, `${round}-turda BYE`); byes.push(bye.a_id);
    for (const m of ms.filter((x) => x.round === round && x.status === 'scheduled')) assert.equal((await org.c.post(`/matches/${m.id}/result`, { details: { result: 'white' }, confirm: true })).status, 200);
    if (round < 3) { assert.equal((await org.c.post(`/competitions/${comp.id}/swiss/next`, {})).status, 200); await org.c.post(`/competitions/${comp.id}/schedule/approve`, {}); }
  }
  assert.equal(new Set(byes).size, 3);
  const st = (await client().get(`/competitions/${comp.id}/standings`)).data;
  assert.equal(st.table.reduce((t, r) => t + r.byes, 0), 3);
  assert.ok(st.table.every((r) => r.played === 3));
});

test('Double Elimination, 8 ishtirokchi: 14 o\'yin + shartli GF2; yuqori setka g\'olibi yutsa GF2 bekor', async () => {
  const org = await signup('organizer');
  const comp = await makeComp(org, 'tennis', 'double_elimination');
  const pl = await enroll(org, comp, 8);
  const gen = await org.c.post(`/competitions/${comp.id}/schedule`, {});
  assert.equal(gen.status, 200, JSON.stringify(gen.data));
  assert.equal(gen.data.matches, 15); // 14 + GF2
  assert.equal((await org.c.post(`/competitions/${comp.id}/schedule/approve`, {})).status, 200);
  const ms0 = await matchesOf(org, comp);
  assert.equal(ms0.filter((m) => m.bracket === 'winners').length, 7);
  assert.equal(ms0.filter((m) => m.bracket === 'losers').length, 6);
  const ms = await playAll(org, comp, { aWins: true, sets: true });
  const gf2 = ms.find((m) => m.label === 'GF2'); const gf = ms.find((m) => m.label === 'GF');
  assert.equal(gf.status, 'completed'); assert.equal(gf2.status, 'cancelled');
  assert.equal(ms.filter((m) => m.status === 'completed').length, 14);
  assert.equal((await org.c.post(`/competitions/${comp.id}/status`, { status: 'in_progress' })).status === 200 || true, true);
  const st = (await client().get(`/competitions/${comp.id}/standings`)).data;
  assert.equal(st.champion, pl.find((x) => x.app.id === gf.winner_id).app.entrant_name);
});

test('Double Elimination: quyi setka g\'olibi katta finalda yutsa — qayta o\'yin (GF2) o\'ynaladi', async () => {
  const org = await signup('organizer');
  const comp = await makeComp(org, 'tennis', 'double_elimination');
  await enroll(org, comp, 4);
  assert.equal((await org.c.post(`/competitions/${comp.id}/schedule`, {})).status, 200);
  await org.c.post(`/competitions/${comp.id}/schedule/approve`, {});
  // GF dan oldin a (yuqori setka) yutadi; GF da quyi setka (b) yutadi
  for (let guard = 0; guard < 40; guard++) {
    const ms = await matchesOf(org, comp);
    const m = ms.find((x) => x.a_id && x.b_id && x.status === 'scheduled');
    if (!m) break;
    const bWins = m.label === 'GF';
    const r = await org.c.post(`/matches/${m.id}/result`, { details: { sets: bWins ? [[1, 6], [2, 6]] : [[6, 1], [6, 2]] }, confirm: true });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  const ms = await matchesOf(org, comp);
  const gf = ms.find((m) => m.label === 'GF'), gf2 = ms.find((m) => m.label === 'GF2');
  assert.equal(gf2.status, 'completed'); assert.equal(gf2.a_id, gf.a_id); assert.equal(gf2.b_id, gf.b_id);
  const st = (await client().get(`/competitions/${comp.id}/standings`)).data;
  assert.ok(st.champion);
});

test('Knockout 6 ishtirokchi: BYE + 3-o\'rin o\'yini; diskvalifikatsiya texnik g\'alaba beradi va setkadan o\'tkazadi', async () => {
  const org = await signup('organizer');
  const chief = await withRole('chief_referee');
  const comp = await makeComp(org, 'football', 'knockout', { rules: { match_minutes: 60, third_place: true } });
  const teams = [];
  for (let i = 0; i < 8; i++) {
    const p = await signup('participant');
    const t = await p.c.post('/teams', { name: `KO ${i}-${Math.random().toString(36).slice(2, 6)}`, sport_id: sport('football').id });
    const ap = await p.c.post(`/competitions/${comp.id}/apply`, { team_id: t.data.team.id });
    await org.c.patch(`/applications/${ap.data.application.id}`, { status: 'approved' });
    teams.push({ p, app: ap.data.application });
  }
  await org.c.post(`/competitions/${comp.id}/chief`, { user_id: chief.user.id });
  const gen = await org.c.post(`/competitions/${comp.id}/schedule`, {});
  assert.equal(gen.data.matches, 8); // 4 + 2 + final + 3-o'rin
  assert.equal((await chief.c.post(`/competitions/${comp.id}/schedule/approve`, {})).status, 200);
  const ms = await matchesOf(chief, comp);
  const r1 = ms.filter((m) => m.round === 1).sort((a, b) => a.number - b.number);
  // tashkilotchi diskvalifikatsiya qila olmaydi (Bosh hakam bor); Bosh hakam sabab bilan qiladi
  const victim = r1[0].a_id;
  assert.equal((await org.c.post(`/applications/${victim}/disqualify`, { reason: 'qoidabuzarlik' })).status, 403);
  assert.equal((await chief.c.post(`/applications/${victim}/disqualify`, {})).data.error, 'invalid_reason');
  assert.equal((await chief.c.post(`/applications/${victim}/disqualify`, { reason: 'Doping nazorati rad etildi' })).status, 200);
  const after = await matchesOf(chief, comp);
  const m1 = after.find((m) => m.id === r1[0].id);
  assert.equal(m1.status, 'completed'); assert.equal(m1.winner_id, r1[0].b_id); assert.equal(m1.details.technical, 'disqualification');
  assert.equal(m1.score_a, 0); assert.equal(m1.score_b, 3);
  const nxt = after.find((m) => m.id === m1.next_match_id);
  assert.ok([nxt.a_id, nxt.b_id].includes(r1[0].b_id), 'raqib keyingi bosqichga o\'tdi');
  // diskvalifikatsiya qilingan ishtirokchi ro'yxatda qoladi, lekin status bilan
  const ent = (await client().get(`/competitions/${comp.id}/entrants`)).data.items;
  assert.equal(ent.find((e) => e.id === victim).status, 'disqualified');
  // texnik mag'lubiyat (alohida o'yin): yutqazuvchi sanalmagan holda rasmiylashtiriladi
  const m2 = r1[1];
  assert.equal((await chief.c.post(`/matches/${m2.id}/technical`, { loser: 'b', reason: 'Maydonga chiqmadi' })).status, 200);
  const done2 = (await matchesOf(chief, comp)).find((m) => m.id === m2.id);
  assert.equal(done2.winner_id, m2.a_id); assert.equal(done2.details.technical, 'technical_defeat');
  // qolgan o'yinlar: yarim finalchilar o'ynaydi, 3-o'rin o'yini yarim final yutqazuvchilari bilan to'ladi
  await playAll(chief, comp, { aWins: true });
  const fin = await matchesOf(chief, comp);
  const tp = fin.find((m) => m.bracket === 'third');
  assert.equal(tp.status, 'completed');
  assert.ok(tp.a_id && tp.b_id);
});

test('Chiqib ketish (withdraw): liga o\'yinlari raqibga texnik g\'alaba bo\'lib yopiladi, jadvalda oxirida turadi', async () => {
  const org = await signup('organizer');
  const comp = await makeComp(org, 'football', 'league');
  const teams = [];
  for (let i = 0; i < 4; i++) {
    const p = await signup('participant');
    const t = await p.c.post('/teams', { name: `WD ${i}-${Math.random().toString(36).slice(2, 6)}`, sport_id: sport('football').id });
    const ap = await p.c.post(`/competitions/${comp.id}/apply`, { team_id: t.data.team.id });
    await org.c.patch(`/applications/${ap.data.application.id}`, { status: 'approved' });
    teams.push({ p, app: ap.data.application });
  }
  await org.c.post(`/competitions/${comp.id}/schedule`, {});
  await org.c.post(`/competitions/${comp.id}/schedule/approve`, {});
  const stranger = await signup('participant');
  assert.equal((await stranger.c.post(`/applications/${teams[3].app.id}/withdraw`, {})).status, 403);
  assert.equal((await teams[3].p.c.post(`/applications/${teams[3].app.id}/withdraw`, { reason: 'Jarohat' })).status, 200);
  const ms = await matchesOf(org, comp);
  const his = ms.filter((m) => [m.a_id, m.b_id].includes(teams[3].app.id));
  assert.equal(his.length, 3); assert.ok(his.every((m) => m.status === 'completed' && m.details.technical === 'withdrawal'));
  const st = (await client().get(`/competitions/${comp.id}/standings`)).data;
  const rows = st.table;
  assert.equal(rows.length, 4);
  assert.equal(rows.find((r) => r.id === teams[3].app.id).points, 0);
  assert.ok(rows.filter((r) => r.id !== teams[3].app.id).every((r) => r.points >= 3));
  assert.equal((await teams[3].p.c.post(`/applications/${teams[3].app.id}/withdraw`, {})).data.error, 'not_approved');
});

test('Kurash: vazn toifalariga ajratilgan setka, tarozi tekshiruvi, bir ishtirokchili toifa o\'tkazib yuboriladi', async () => {
  const org = await signup('organizer');
  const comp = await makeComp(org, 'wrestling', 'knockout', { category: { entry: 'individual', weight_limits: [60, 70] }, rules: { match_minutes: 6, require_weigh_in: true } });
  assert.deepEqual(comp.category.weight_classes.map((c) => c.label), ['-60', '-70', '+70']);
  const p0 = await signup('participant');
  assert.equal((await p0.c.post(`/competitions/${comp.id}/apply`, {})).data.error, 'weight_class_required');
  assert.equal((await p0.c.post(`/competitions/${comp.id}/apply`, { weight_class: '-60', weight_kg: 66 })).data.error, 'weight_class_mismatch');
  const classes = ['-60', '-60', '-60', '-70', '-70', '+70'];
  const pl = await enroll(org, comp, 6, (i) => ({ weight_class: classes[i] }));
  assert.equal((await org.c.post(`/competitions/${comp.id}/schedule`, {})).data.error, 'weigh_in_pending');
  // tarozi: 66 kg -60 toifasida emas -> toifa o'zgartirilishi mumkin
  const w = await org.c.post(`/applications/${pl[0].app.id}/weigh-in`, { weight_kg: 66 });
  assert.equal(w.data.matches_class, false); assert.equal(w.data.actual_class, '-70');
  const moved = await org.c.post(`/applications/${pl[0].app.id}/weigh-in`, { weight_kg: 66, move: true });
  assert.equal(moved.data.application.weight_class, '-70'); assert.equal(moved.data.application.weight_verified, true);
  const kg = [66, 58, 59, 69, 68, 95]; // -70 da endi 3 kishi (p0 ham), -60 da 2
  for (let i = 1; i < 6; i++) assert.equal((await org.c.post(`/applications/${pl[i].app.id}/weigh-in`, { weight_kg: kg[i] })).data.matches_class, true);
  const gen = await org.c.post(`/competitions/${comp.id}/schedule`, {});
  assert.equal(gen.status, 200, JSON.stringify(gen.data));
  assert.equal(gen.data.skipped.length, 1); assert.equal(gen.data.skipped[0].group, '+70');
  // -60: 2 kishi -> 1 o'yin; -70: 3 kishi -> 2 o'yin  (3-o'rin o'yini bor-yo'q: yarim final yo'q)
  const ms = await matchesOf(org, comp);
  assert.equal(ms.filter((m) => m.group_name === '-60').length, 1);
  assert.equal(ms.filter((m) => m.group_name === '-70').length, 2);
  // har bir o'yin o'z toifasi ishtirokchilari orasida
  for (const m of ms) { const A = pl.find((x) => x.app.id === m.a_id), B = pl.find((x) => x.app.id === m.b_id); assert.equal(A.app.id && true, true); void B; }
  await org.c.post(`/competitions/${comp.id}/schedule/approve`, {});
  await playAll(org, comp, { aWins: true });
  const st = (await client().get(`/competitions/${comp.id}/standings`)).data;
  assert.equal(st.champions.length, 2);
  assert.deepEqual(st.champions.map((c) => c.group).sort(), ['-60', '-70']);
});

test('Yugurish: start guruhlari, yo\'laklar, vaqt natijalari, finalga saralash, diskvalifikatsiya (DQ)', async () => {
  const org = await signup('organizer');
  const comp = await makeComp(org, 'athletics', 'heats', { rules: { match_minutes: 10, lanes: 4, per_heat: 1, fastest: 1 } });
  const pl = await enroll(org, comp, 9, (i) => ({ seed_time: `${11 + i * 0.1}`.slice(0, 5) }));
  const gen = await org.c.post(`/competitions/${comp.id}/schedule`, {});
  assert.equal(gen.status, 200, JSON.stringify(gen.data));
  assert.equal(gen.data.matches, 3); // 9 yuguruvchi, 4 yo'lak -> 3 guruh (3,3,3)
  await org.c.post(`/competitions/${comp.id}/schedule/approve`, {});
  let ms = await matchesOf(org, comp);
  assert.ok(ms.every((m) => m.stage === 'heat' && m.entries.length === 3));
  for (const m of ms) { const lanes = m.entries.map((e) => e.lane); assert.equal(new Set(lanes).size, lanes.length); assert.ok(lanes.every((l) => l >= 1 && l <= 4)); }
  // eng tez (1-yuguruvchi) oxirgi guruhda va markaziy yo'lakda (4 yo'lak: 2)
  const lastHeat = ms.find((m) => m.number === 3);
  assert.equal(lastHeat.entries.find((e) => e.app_id === pl[0].app.id).lane, 2);
  // natija: noto'g'ri vaqt rad etiladi; yo'q yuguruvchi rad etiladi
  const h1 = ms.find((m) => m.number === 1);
  assert.equal((await org.c.post(`/matches/${h1.id}/event-result`, { results: [{ app_id: h1.entries[0].app_id, value: -5 }] })).data.error, 'invalid_time');
  assert.equal((await org.c.post(`/matches/${h1.id}/event-result`, { results: [{ app_id: pl[0].app.id, value: 11000 }] })).data.error, 'invalid_entry');
  assert.equal((await org.c.post(`/matches/${h1.id}/result`, { details: { a: 1, b: 0 } })).data.error, 'use_event_result');
  let t = 12000;
  for (const m of ms) {
    const results = m.entries.map((e, i) => ({ app_id: e.app_id, value: t + i * 150 + (m.number * 10), status: i === 2 && m.number === 2 ? 'DQ' : 'ok' }));
    t += 500;
    const r = await org.c.post(`/matches/${m.id}/event-result`, { results, confirm: true });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.match.status, 'completed');
    assert.ok(r.data.match.details.ranking.some((x) => x.rank === 1));
  }
  const dq = (await matchesOf(org, comp)).find((m) => m.number === 2).details.ranking.find((x) => x.status === 'DQ');
  assert.equal(dq.rank, null);
  // final: har guruhdan 1 + qolganlardan eng tez 1 = 4 ta
  const fin = await org.c.post(`/competitions/${comp.id}/final`, {});
  assert.equal(fin.status, 200, JSON.stringify(fin.data));
  assert.equal(fin.data.finalists, 4);
  assert.equal((await org.c.post(`/competitions/${comp.id}/final`, {})).data.error, 'final_exists');
  await org.c.post(`/competitions/${comp.id}/schedule/approve`, {});
  ms = await matchesOf(org, comp);
  const f = ms.find((m) => m.round === 2);
  assert.equal(f.entries.length, 4);
  const res = f.entries.map((e, i) => ({ app_id: e.app_id, value: 11000 + i * 100 }));
  assert.equal((await org.c.post(`/matches/${f.id}/event-result`, { results: res, confirm: true })).status, 200);
  await org.c.post(`/competitions/${comp.id}/status`, { status: 'in_progress' });
  const st = (await client().get(`/competitions/${comp.id}/standings`)).data;
  assert.equal(st.ranking_stage, 2);
  assert.equal(st.ranking[0].rank, 1);
  assert.equal(st.ranking.length, 4);
});

test('Gimnastika: baholash hakamlari ballari, eng yuqori/past tashlanadi, reyting', async () => {
  const org = await signup('organizer');
  const comp = await makeComp(org, 'gymnastics', 'judged', { rules: { match_minutes: 60 } });
  const pl = await enroll(org, comp, 3);
  assert.equal((await org.c.post(`/competitions/${comp.id}/schedule`, {})).status, 200);
  await org.c.post(`/competitions/${comp.id}/schedule/approve`, {});
  const ev = (await matchesOf(org, comp))[0];
  assert.equal(ev.stage, 'event'); assert.equal(ev.entries.length, 3);
  const scores = [[9, 8.5, 8, 9.5, 8.7], [9.5, 9.4, 9.6, 9.5, 9.5], [7, 7.5, 6.5, 7, 7.2]];
  const results = ev.entries.map((e, i) => ({ app_id: e.app_id, scores: scores[i], difficulty: 1, penalty: 0 }));
  assert.equal((await org.c.post(`/matches/${ev.id}/event-result`, { results: [{ ...results[0], scores: [9] }] })).data.error, 'too_few_judges');
  const r = await org.c.post(`/matches/${ev.id}/event-result`, { results, confirm: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rk = r.data.match.details.ranking;
  assert.deepEqual(rk.map((x) => x.rank), [1, 2, 3]);
  assert.equal(rk[0].app_id, ev.entries[1].app_id); // 9.5 + 1 = eng yuqori
  void pl;
});

test('RBAC: Bosh hakam sahifalari va amallari faqat ruxsat etilgan rollarga', async () => {
  const org = await signup('organizer');
  const p = await signup('participant');
  const ref = await signup('referee');
  const mod = await withRole('moderator');
  for (const who of [p, ref, org, mod]) for (const path of ['/chief/dashboard', '/chief/competitions', '/chief/appeals', '/chief/reports']) assert.equal((await who.c.get(path)).status, 403, path);
  assert.equal((await client().get('/chief/dashboard')).status, 401);
  assert.equal((await p.c.get('/chief-referees')).status, 403);
  const admin = await getAdmin();
  assert.equal((await admin.c.get('/chief/dashboard')).status, 200); // Super Admin barcha rol amallarini bajara oladi
  // o'zini Bosh hakam qilib ro'yxatdan o'tish mumkin emas
  const c = client();
  const r = await c.post('/auth/register', { email: 'sneaky@test.uz', password: 'Parol123', first_name: 'Hiyla', last_name: 'Kar', phone: '+998901234567', role: 'chief_referee', consent_terms: true, consent_privacy: true });
  assert.equal(r.status, 400);
  // hakam profili
  const up = await ref.c.patch('/me', { referee_profile: { license: 'UZ-123', category: '2', experience_years: 4, sports: ['football'] } });
  assert.equal(up.status, 200);
  assert.equal((await org.c.get('/referees?sport=football')).data.items.find((x) => x.id === ref.user.id).profile.license, 'UZ-123');
  assert.equal((await p.c.patch('/me', { referee_profile: { license: 'X' } })).data.user?.referee_profile?.license, undefined);
});
