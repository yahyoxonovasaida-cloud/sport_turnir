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
    const sc = res.headers.getSetCookie?.() || [];
    for (const c of sc) { const [kv] = c.split(';'); if (kv.endsWith('=')) cookie = ''; else cookie = kv; }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
  return { get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), patch: (p, b = {}) => call('PATCH', p, b), del: (p, b) => call('DELETE', p, b) };
}

let n = 0;
async function signup(role, email, { profile = true } = {}) {
  const c = client();
  email = email || `u${++n}-${role}@test.uz`;
  const r = await c.post('/auth/register', { email, password: 'Parol123', first_name: 'Ism' + n, last_name: 'Familiya', phone: '+998901234567', role, consent_terms: true, consent_privacy: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.dev_otp, /^\d{6}$/);
  const v = await c.post('/auth/verify-otp', { email, code: r.data.dev_otp });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  if (profile) await c.patch('/me', { region: 'Toshkent shahri', district: 'Chilonzor tumani', address: "Bunyodkor ko'chasi 12" });
  return { c, user: v.data.user, email };
}

test('auth: OTP, noto\'g\'ri kod, parol, login, logout', async () => {
  const c = client();
  const email = 'otp@test.uz';
  const bad = await c.post('/auth/register', { email, password: 'short', first_name: 'Ali', last_name: 'Vali', phone: '+998901112233', role: 'participant', consent_terms: true, consent_privacy: true });
  assert.equal(bad.data.error, 'password_short');
  const noConsent = await c.post('/auth/register', { email, password: 'Parol123', first_name: 'Ali', last_name: 'Vali', phone: '+998901112233', role: 'participant' });
  assert.equal(noConsent.data.error, 'consent_required');
  const adminRole = await c.post('/auth/register', { email, password: 'Parol123', first_name: 'Ali', last_name: 'Vali', phone: '+998901112233', role: 'superadmin', consent_terms: true, consent_privacy: true });
  assert.equal(adminRole.data.error, 'invalid_role'); // oddiy ro'yxatdan superadmin berilmaydi
  const r = await c.post('/auth/register', { email, password: 'Parol123', first_name: 'Ali', last_name: 'Vali', phone: '+998901112233', role: 'participant', consent_terms: true, consent_privacy: true });
  assert.equal(r.status, 200);
  const wait = await c.post('/auth/resend-otp', { email });
  assert.equal(wait.data.error, 'otp_wait');
  // tasdiqlanmagan hisob bilan kirish mumkin emas
  const early = await c.post('/auth/login', { email, password: 'Parol123' });
  assert.equal(early.status, 403);
  const wrong = await c.post('/auth/verify-otp', { email, code: r.data.dev_otp === '000000' ? '111111' : '000000' });
  assert.equal(wrong.data.error, 'otp_invalid');
  assert.equal(wrong.data.attempts_left, 4);
  const ok = await c.post('/auth/verify-otp', { email, code: r.data.dev_otp });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.role, 'participant');
  assert.equal(ok.data.user.password_hash, undefined);
  assert.equal((await c.get('/auth/me')).data.user.email, email);
  await c.post('/auth/logout');
  assert.equal((await c.get('/auth/me')).data.user, null);
  const login = await c.post('/auth/login', { email, password: 'Parol123' });
  assert.equal(login.status, 200);
  assert.equal((await client().post('/auth/login', { email, password: 'Notogri1' })).data.error, 'invalid_credentials');
});

test('auth: OTP muddati/qayta ishlatish va parolni tiklash', async () => {
  const { c, email } = await signup('participant');
  await c.post('/auth/logout');
  const f = await c.post('/auth/forgot', { email });
  assert.equal(f.status, 200); assert.match(f.data.dev_otp, /^\d{6}$/);
  const weak = await c.post('/auth/reset', { email, code: f.data.dev_otp, password: 'abc' });
  assert.equal(weak.data.error, 'password_short');
  const ok = await c.post('/auth/reset', { email, code: f.data.dev_otp, password: 'Yangi1234' });
  assert.equal(ok.status, 200);
  const reuse = await c.post('/auth/reset', { email, code: f.data.dev_otp, password: 'Yana12345' });
  assert.equal(reuse.data.error, 'otp_invalid'); // kod bir marta ishlaydi
  assert.equal((await c.post('/auth/login', { email, password: 'Yangi1234' })).status, 200);
  // mavjud bo'lmagan email — baribir ok (enumeration yo'q)
  assert.equal((await client().post('/auth/forgot', { email: 'yoq@test.uz' })).status, 200);
});

test('xavfsizlik: CSRF sarlavhasi va avtorizatsiya', async () => {
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
  assert.equal((await client().get('/me/sessions')).status, 401);
  assert.equal((await client().post('/competitions', { title: 'Test' })).status, 401);
});

test('ADMIN_EMAIL -> superadmin; RBAC', async () => {
  const admin = await signup('participant', 'admin@test.uz');
  assert.equal(admin.user.role, 'superadmin');
  const p = await signup('participant');
  assert.equal((await p.c.get('/admin/kpis')).status, 403);
  assert.equal((await p.c.get('/admin/users')).status, 403);
  assert.equal((await p.c.post('/competitions', { title: 'Mening turnirim' })).status, 403);
  assert.equal((await client().get('/admin/users')).status, 401);
  const k = await admin.c.get('/admin/kpis');
  assert.equal(k.status, 200); assert.ok(k.data.kpis.users >= 2);
  // admin rol tayinlaydi
  const mod = await signup('participant');
  const r = await admin.c.patch(`/admin/users/${mod.user.id}`, { role: 'moderator', reason: 'test' });
  assert.equal(r.data.user.role, 'moderator');
  assert.equal((await mod.c.get('/moderation/dashboard')).status, 200);
  assert.equal((await mod.c.get('/admin/kpis')).status, 403); // moderator Super Admin vakolatidan chiqmaydi
  assert.equal((await admin.c.patch(`/admin/users/${admin.user.id}`, { role: 'participant', reason: 'xyz1' })).status, 409);
  const audit = await admin.c.get('/admin/audit');
  assert.ok(audit.data.items.some((i) => i.action === 'admin.role_change'));
});

async function approveSchedule(org, comp) {
  const r = await org.c.post(`/competitions/${comp.id}/schedule/approve`, {});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r;
}

async function setupLeague(format = 'league', n = 4) {
  const org = await signup('organizer');
  const sports = (await client().get('/sports')).data.items;
  const football = sports.find((s) => s.code === 'football');
  const created = await org.c.post('/competitions', {
    title: 'Tuman kubogi', description: 'Test', sport_id: football.id, format, region: 'Toshkent', venue_text: 'Markaziy stadion',
    start_date: '2026-09-05', end_date: '2026-09-30', min_entrants: 2, max_entrants: 8, team_size_min: 1, team_size_max: 11,
    category: { entry: 'team' }, rules: { match_minutes: 60, groups: 2, advance: 2 }, schedule_cfg: { days: [5, 6, 0], times: ['10:00', '12:00', '14:00'], fields: 2, rest_minutes: 30 },
  });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const comp = created.data.competition;
  assert.equal((await org.c.post(`/competitions/${comp.id}/status`, { status: 'published' })).status, 200);
  assert.equal((await org.c.post(`/competitions/${comp.id}/status`, { status: 'completed' })).status, 409); // noto'g'ri o'tish
  assert.equal((await org.c.post(`/competitions/${comp.id}/status`, { status: 'registration_open' })).status, 200);
  const teams = [];
  for (let i = 0; i < n; i++) {
    const p = await signup('participant');
    const t = await p.c.post('/teams', { name: `Jamoa ${i + 1}-${Math.random().toString(36).slice(2, 5)}`, sport_id: football.id });
    assert.equal(t.status, 200);
    const ap = await p.c.post(`/competitions/${comp.id}/apply`, { team_id: t.data.team.id });
    assert.equal(ap.status, 200, JSON.stringify(ap.data));
    teams.push({ p, team: t.data.team, app: ap.data.application });
  }
  return { org, comp, teams, football };
}

test('ariza oqimi: dublikat, tasdiqlash, limit, IDOR', async () => {
  const { org, comp, teams } = await setupLeague('league', 3);
  const t0 = teams[0];
  assert.equal((await t0.p.c.post(`/competitions/${comp.id}/apply`, { team_id: t0.team.id })).data.error, 'already_applied');
  // boshqa foydalanuvchi jamoasi bilan ariza berish mumkin emas (faqat sardor)
  const stranger = await signup('participant');
  assert.equal((await stranger.c.post(`/competitions/${comp.id}/apply`, { team_id: t0.team.id })).data.error, 'captain_only');
  // ishtirokchi arizani tasdiqlay olmaydi; boshqa tashkilotchi ham
  assert.equal((await t0.p.c.patch(`/applications/${t0.app.id}`, { status: 'approved' })).status, 403);
  const otherOrg = await signup('organizer');
  assert.equal((await otherOrg.c.patch(`/applications/${t0.app.id}`, { status: 'approved' })).status, 403);
  assert.equal((await otherOrg.c.get(`/competitions/${comp.id}/applications`)).status, 403);
  assert.equal((await otherOrg.c.patch(`/competitions/${comp.id}`, { title: 'Hack' })).status, 403);
  assert.equal((await org.c.patch(`/applications/${t0.app.id}`, { status: 'rejected' })).data.error, 'reason_required');
  for (const t of teams) assert.equal((await org.c.patch(`/applications/${t.app.id}`, { status: 'approved' })).status, 200);
  // ishtirokchiga bildirishnoma kelgan
  const nt = await t0.p.c.get('/notifications');
  assert.ok(nt.data.items.some((i) => i.type === 'application.approved'));
  assert.ok(nt.data.unread >= 1);
  // bekor qilish
  const cancel = await teams[2].p.c.post(`/applications/${teams[2].app.id}/cancel`);
  assert.equal(cancel.status, 200);
  const list = await org.c.get(`/competitions/${comp.id}/applications?status=approved`);
  assert.equal(list.data.items.length, 2);
});

test('liga: jadval, hakam, natija, tasdiqlash, reyting', async () => {
  const { org, comp, teams } = await setupLeague('league', 4);
  for (const t of teams) await org.c.patch(`/applications/${t.app.id}`, { status: 'approved' });
  const ref = await signup('referee');
  const refs = await org.c.get('/referees');
  assert.ok(refs.data.items.some((r) => r.id === ref.user.id));
  const gen = await org.c.post(`/competitions/${comp.id}/schedule`, { referee_ids: [ref.user.id] });
  assert.equal(gen.status, 200, JSON.stringify(gen.data));
  assert.equal(gen.data.matches, 6);
  assert.equal(gen.data.schedule_status, 'draft');
  // jadval tasdiqlanguncha ommaviy ko'rinmaydi, hakamga ham berilmaydi
  const hiddenPub = await client().get(`/competitions/${comp.id}/matches`);
  assert.equal(hiddenPub.data.items.length, 0); assert.equal(hiddenPub.data.hidden, 6);
  assert.equal((await ref.c.get('/referee/matches')).data.items.length, 0);
  await approveSchedule(org, comp); // Bosh hakam tayinlanmagan: tashkilotchi tasdiqlaydi (audit'da belgilanadi)
  const ms = await org.c.get(`/competitions/${comp.id}/matches`);
  assert.equal(ms.data.items.length, 6);
  assert.deepEqual(ms.data.conflicts, []);
  assert.ok(ms.data.items.every((m) => m.a_name && m.b_name && m.start_at));
  // mehmon hakam identifikatorini ko'rmaydi
  const pub = await client().get(`/competitions/${comp.id}/matches`);
  assert.ok(pub.data.items.every((m) => m.referee_id === undefined));
  // hakam faqat o'ziga biriktirilganlarni ko'radi
  const myMatches = await ref.c.get('/referee/matches');
  // bitta hakam bir vaqtda ikki maydonda bo'la olmaydi => hammasiga emas, faqat to'qnashuvsiz o'yinlarga tayinlanadi
  assert.ok(myMatches.data.items.length >= 3 && myMatches.data.items.length < 6);
  const times = myMatches.data.items.map((m) => m.start_at);
  assert.equal(new Set(times).size, times.length);
  const other = await signup('referee');
  assert.equal((await other.c.get('/referee/matches')).data.items.length, 0);
  const m0 = ms.data.items.find((m) => m.id === myMatches.data.items[0].id);
  assert.equal((await other.c.post(`/matches/${m0.id}/result`, { details: { a: 1, b: 0 } })).status, 403);
  assert.equal((await teams[0].p.c.post(`/matches/${m0.id}/result`, { details: { a: 1, b: 0 } })).status, 403);
  assert.equal((await ref.c.post(`/matches/${m0.id}/result`, { details: { a: -1, b: 0 } })).data.error, 'invalid_score');
  const sub = await ref.c.post(`/matches/${m0.id}/result`, { details: { a: 3, b: 1 } });
  assert.equal(sub.status, 200); assert.equal(sub.data.match.status, 'submitted');
  // hakam tasdiqlay olmaydi
  assert.equal((await ref.c.post(`/matches/${m0.id}/confirm`)).status, 403);
  // tashkilotchi tuzatish so'raydi, keyin tasdiqlaydi
  assert.equal((await org.c.post(`/matches/${m0.id}/reject-result`, { reason: 'Hisob noto\'g\'ri' })).status, 200);
  assert.equal((await ref.c.post(`/matches/${m0.id}/result`, { details: { a: 3, b: 1 } })).status, 200);
  const conf = await org.c.post(`/matches/${m0.id}/confirm`);
  assert.equal(conf.data.match.status, 'completed');
  const st = await client().get(`/competitions/${comp.id}/standings`);
  const rows = st.data.table;
  assert.equal(rows.length, 4);
  const winner = rows.find((r) => r.points === 3);
  assert.ok(winner && winner.diff === 2 && winner.won === 1);
  assert.equal(rows.filter((r) => r.played === 1).length, 2);
  // raqiblar bildirishnoma oldi
  const note = await teams[0].p.c.get('/notifications');
  assert.ok(note.data.items.some((i) => i.type === 'result.confirmed' || i.type === 'schedule.published'));
  // musobaqa yakunlanmagan o'yinlar bilan tugamaydi
  assert.equal((await org.c.post(`/competitions/${comp.id}/status`, { status: 'completed' })).data.error, 'results_unconfirmed');
  // xabarlashuv: tashkilotchi <-> ishtirokchi
  assert.equal((await teams[0].p.c.post('/messages', { to_id: org.user.id, body: 'Salom' })).status, 200);
  assert.equal((await teams[0].p.c.post('/messages', { to_id: teams[1].p.user.id, body: 'Salom' })).data.error, 'cannot_message');
  const th = await org.c.get('/messages/threads');
  assert.equal(th.data.threads[0].unread, 1);
  // CSV eksport faqat egasiga
  const csv = await org.c.get(`/competitions/${comp.id}/export?type=standings`);
  assert.equal(csv.status, 200); assert.match(csv.data, /points/);
  assert.equal((await teams[0].p.c.get(`/competitions/${comp.id}/export?type=standings`)).status, 403);
});

test('pley-off: setka, g\'olib keyingi bosqichga o\'tadi, durang taqiqlanadi', async () => {
  const { org, comp, teams } = await setupLeague('knockout', 4);
  for (const t of teams) await org.c.patch(`/applications/${t.app.id}`, { status: 'approved' });
  assert.equal((await org.c.post(`/competitions/${comp.id}/schedule`, {})).status, 200);
  await approveSchedule(org, comp);
  const ms = (await org.c.get(`/competitions/${comp.id}/matches`)).data.items;
  assert.equal(ms.length, 3);
  const semis = ms.filter((m) => m.round === 1);
  const final = ms.find((m) => m.round === 2);
  assert.equal(final.a_id, null);
  const draw = await org.c.post(`/matches/${semis[0].id}/result`, { details: { a: 1, b: 1 }, confirm: true });
  assert.equal(draw.data.error, 'winner_required');
  const r1 = await org.c.post(`/matches/${semis[0].id}/result`, { details: { a: 1, b: 1, winner: 'b' }, confirm: true });
  assert.equal(r1.data.match.status, 'completed');
  assert.equal(r1.data.match.winner_id, semis[0].b_id);
  await org.c.post(`/matches/${semis[1].id}/result`, { details: { a: 2, b: 0 }, confirm: true });
  const after = (await org.c.get(`/competitions/${comp.id}/matches`)).data.items.find((m) => m.id === final.id);
  assert.equal(after.a_id, semis[0].b_id); assert.equal(after.b_id, semis[1].a_id);
  assert.ok(new Date(after.start_at) > new Date(semis[0].start_at));
  await org.c.post(`/matches/${final.id}/result`, { details: { a: 0, b: 1 }, confirm: true });
  const comp2 = await org.c.post(`/competitions/${comp.id}/status`, { status: 'completed' });
  assert.equal(comp2.status, 200);
  const st = (await client().get(`/competitions/${comp.id}/standings`)).data;
  assert.equal(st.champion, teams.find((t) => t.app.id === semis[1].a_id).team.name);
  assert.equal((await org.c.post(`/competitions/${comp.id}/status`, { status: 'archived' })).status, 200);
});

test('guruh + pley-off', async () => {
  const { org, comp, teams } = await setupLeague('group_playoff', 8);
  for (const t of teams) await org.c.patch(`/applications/${t.app.id}`, { status: 'approved' });
  const gen = await org.c.post(`/competitions/${comp.id}/schedule`, {});
  assert.equal(gen.status, 200, JSON.stringify(gen.data));
  assert.equal(gen.data.matches, 12); // 2 guruh x 4 jamoa x 3 o'yin
  assert.equal((await org.c.post(`/competitions/${comp.id}/playoff`, {})).data.error, 'group_stage_unfinished');
  await approveSchedule(org, comp);
  const ms = (await org.c.get(`/competitions/${comp.id}/matches`)).data.items;
  for (const m of ms) assert.equal((await org.c.post(`/matches/${m.id}/result`, { details: { a: 2, b: 1 }, confirm: true })).status, 200);
  const po = await org.c.post(`/competitions/${comp.id}/playoff`, {});
  assert.equal(po.status, 200, JSON.stringify(po.data));
  assert.equal(po.data.matches, 3);
  const all = (await org.c.get(`/competitions/${comp.id}/matches`)).data.items;
  assert.equal(all.filter((m) => m.stage === 'knockout').length, 3);
});

test('jadval to\'qnashuvi: qo\'lda tahrirda aniqlanadi', async () => {
  const { org, comp, teams } = await setupLeague('league', 4);
  for (const t of teams) await org.c.patch(`/applications/${t.app.id}`, { status: 'approved' });
  await org.c.post(`/competitions/${comp.id}/schedule`, {});
  const ms = (await org.c.get(`/competitions/${comp.id}/matches`)).data.items;
  const a = ms[0];
  const b = ms.find((m) => m.id !== a.id && (m.a_id === a.a_id || m.b_id === a.a_id));
  const bad = await org.c.patch(`/matches/${b.id}`, { start_at: a.start_at, reason: 'Sinov: to\'qnashuv' });
  assert.equal(bad.status, 409); assert.equal(bad.data.error, 'schedule_conflict');
  assert.ok(bad.data.conflicts.some((c) => c.type === 'entrant'));
});

test('pullik musobaqa: to\'lov tasdiqlanmaguncha tasdiqlash yo\'q; frontend to\'lovni "to\'landi" qila olmaydi', async () => {
  const org = await signup('organizer');
  const sports = (await client().get('/sports')).data.items;
  const chess = sports.find((s) => s.code === 'chess');
  const { data } = await org.c.post('/competitions', { title: 'Shaxmat open', sport_id: chess.id, format: 'league', venue_text: 'Klub', start_date: '2026-10-01', end_date: '2026-10-03', fee: 50000, category: { entry: 'individual', age_min: 14, gender: 'any' } });
  const id = data.competition.id;
  await org.c.post(`/competitions/${id}/status`, { status: 'published' });
  await org.c.post(`/competitions/${id}/status`, { status: 'registration_open' });
  const p = await signup('participant');
  assert.equal((await p.c.post(`/competitions/${id}/apply`, {})).data.error, 'birth_date_required');
  await p.c.patch('/me', { birth_date: '2015-01-01' });
  assert.equal((await p.c.post(`/competitions/${id}/apply`, {})).data.error, 'age_not_allowed');
  await p.c.patch('/me', { birth_date: '2000-01-01' });
  const ap = await p.c.post(`/competitions/${id}/apply`, {});
  assert.equal(ap.status, 200); assert.equal(ap.data.payment.provider_connected, false);
  assert.equal(ap.data.application.payment_status, 'PENDING');
  assert.equal((await p.c.post(`/applications/${ap.data.application.id}/payment`, { status: 'PAID', reason: 'men to\'ladim' })).status, 403);
  assert.equal((await org.c.patch(`/applications/${ap.data.application.id}`, { status: 'approved' })).data.error, 'payment_required');
  assert.equal((await org.c.post(`/applications/${ap.data.application.id}/payment`, { status: 'PAID', reason: 'Naqd qabul qilindi' })).status, 200);
  assert.equal((await org.c.patch(`/applications/${ap.data.application.id}`, { status: 'approved' })).status, 200);
  const dash = await org.c.get('/organizer/dashboard');
  assert.equal(dash.data.kpis.competitions, 1);
});

test('ommaviy: musobaqa ro\'yxati, filtr, yopiq musobaqa ko\'rinmaydi, moderatsiya', async () => {
  const { org, comp } = await setupLeague('league', 2);
  const g = client();
  const list = await g.get('/competitions?sport=football&q=kubogi');
  assert.ok(list.data.items.some((c) => c.id === comp.id));
  assert.equal(list.data.items[0].invite_code, undefined);
  assert.equal((await g.get('/competitions?sport=chess&q=kubogi')).data.items.length, 0);
  const priv = (await org.c.post('/competitions', { title: 'Yopiq musobaqa', visibility: 'private' })).data.competition;
  assert.equal((await g.get(`/competitions/${priv.id}`)).status, 404);
  assert.equal((await org.c.get(`/competitions/${priv.id}`)).status, 200);
  // shikoyat -> moderator yashiradi
  const p = await signup('participant');
  const rep = await p.c.post('/reports', { target_type: 'competition', target_id: comp.id, competition_id: comp.id, reason: 'Firibgarlik belgilari bor' });
  assert.equal(rep.status, 200);
  const admin = await signup('participant', 'admin@test.uz').catch(() => null);
  void admin;
  const stats = await g.get('/stats');
  assert.ok(stats.data.competitions >= 1);
  const search = await g.get('/search?q=kubogi');
  assert.ok(search.data.competitions.length >= 1);
});


test('rollar: bitta hisob ishtirokchi, tashkilotchi va hakam bo\'la oladi, faol rol almashadi', async () => {
  const p = await signup('participant');
  assert.equal((await p.c.post('/competitions', { title: 'Mening turnirim' })).status, 403); // hali tashkilotchi emas
  const a = await p.c.post('/me/roles', { role: 'organizer' });
  assert.equal(a.status, 200); assert.equal(a.data.user.role, 'organizer');
  assert.deepEqual([...a.data.user.roles].sort(), ['organizer', 'participant']);
  assert.notEqual((await p.c.post('/competitions', { title: 'Mening turnirim' })).status, 403);
  assert.equal((await p.c.post('/me/role', { role: 'participant' })).data.user.role, 'participant');
  assert.equal((await p.c.post('/me/role', { role: 'referee' })).status, 400); // qo'shilmagan rolga o'tib bo'lmaydi
  assert.equal((await p.c.post('/me/roles', { role: 'superadmin' })).status, 400);
  assert.equal((await p.c.post('/me/roles', { role: 'chief_referee' })).status, 400);
});

test('profil: viloyat/tuman/manzil to\'ldirilmagan bo\'lsa ariza so\'ralmaydi, to\'ldirilgach qayta so\'ralmaydi', async () => {
  const org = await signup('organizer');
  const chess = (await client().get('/sports')).data.items.find((s) => s.code === 'chess');
  const { data } = await org.c.post('/competitions', { title: 'Profil sinovi', sport_id: chess.id, format: 'league', venue_text: 'Klub', start_date: '2026-10-01', end_date: '2026-10-03', category: { entry: 'individual' } });
  const id = data.competition.id;
  await org.c.post(`/competitions/${id}/status`, { status: 'published' });
  await org.c.post(`/competitions/${id}/status`, { status: 'registration_open' });
  const p = await signup('participant', undefined, { profile: false });
  const r = await p.c.post(`/competitions/${id}/apply`, {});
  assert.equal(r.status, 400); assert.equal(r.data.error, 'profile_incomplete');
  assert.deepEqual(r.data.fields, ['region', 'district', 'address']);
  const me = await p.c.patch('/me', { region: 'Samarqand', district: 'Samarqand shahri', address: "Registon ko'chasi 5" });
  assert.equal(me.data.user.district, 'Samarqand shahri'); assert.equal(me.data.user.address, "Registon ko'chasi 5");
  assert.equal((await p.c.post(`/competitions/${id}/apply`, {})).status, 200);
});

test('profil rasmi: kichik data URL qabul qilinadi, noto\'g\'ri format rad etiladi', async () => {
  const p = await signup('participant');
  const ok = await p.c.patch('/me', { avatar_url: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==' });
  assert.equal(ok.status, 200); assert.match(ok.data.user.avatar_url, /^data:image\/jpeg/);
  assert.equal((await p.c.patch('/me', { avatar_url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await p.c.patch('/me', { avatar_url: 'data:text/html;base64,AAAA' })).status, 400);
  assert.equal((await p.c.patch('/me', { avatar_url: null })).data.user.avatar_url, null);
});

test('jamoa: qidirish, taklif, qabul, murabbiy, sardorni saylash, jamoa rasmi', async () => {
  const creator = await signup('participant');
  const m = [];
  for (let i = 0; i < 4; i++) m.push(await signup('participant', `ali${i}@test.uz`));
  const coach = await signup('participant', 'murabbiy@test.uz');
  const t = (await creator.c.post('/teams', { name: 'Burgutlar' })).data.team;
  // qidirish: ism va email bo'yicha, boshqalarning emaili yashirin
  const byName = await creator.c.get(`/users/search?q=${encodeURIComponent(m[0].user.first_name)}&team_id=${t.id}`);
  assert.ok(byName.data.items.some((u) => u.id === m[0].user.id)); assert.ok(byName.data.items.every((u) => u.id !== creator.user.id));
  assert.match(byName.data.items[0].email, /\*\*\*@/);
  assert.equal((await creator.c.get('/users/search?q=al')).data.items.length, 0); // 3 harfdan kam
  assert.equal((await creator.c.get(`/users/search?q=ali1@test.uz`)).data.items[0].id, m[1].user.id);
  // taklif -> pending -> qabul
  for (const x of m) assert.equal((await creator.c.post(`/teams/${t.id}/members`, { user_id: x.user.id })).status, 200);
  assert.equal((await creator.c.post(`/teams/${t.id}/members`, { user_id: m[0].user.id })).data.error, 'already_member');
  assert.equal((await m[0].c.post(`/teams/${t.id}/vote`, { candidate_id: m[0].user.id })).status, 403); // pending a'zo ovoz bera olmaydi
  for (const x of m) assert.equal((await x.c.post(`/teams/${t.id}/respond`, { accept: true })).status, 200);
  // murabbiy
  assert.equal((await creator.c.post(`/teams/${t.id}/members`, { user_id: coach.user.id, role: 'coach' })).status, 200);
  await coach.c.post(`/teams/${t.id}/respond`, { accept: true });
  const other = await signup('participant');
  assert.equal((await creator.c.post(`/teams/${t.id}/members`, { user_id: other.user.id, role: 'coach' })).data.error, 'coach_exists');
  // murabbiy a'zo qo'sha oladi, lekin ovoz bermaydi va nomzod bo'la olmaydi
  assert.equal((await coach.c.post(`/teams/${t.id}/members`, { user_id: other.user.id })).status, 200);
  assert.equal((await coach.c.post(`/teams/${t.id}/vote`, { candidate_id: m[0].user.id })).status, 403);
  assert.equal((await m[0].c.post(`/teams/${t.id}/vote`, { candidate_id: coach.user.id })).data.error, 'invalid_candidate');
  // saylov: 5 ta o'yinchi (yaratuvchi + 4) -> 3 ovoz kerak
  const v1 = await m[0].c.post(`/teams/${t.id}/vote`, { candidate_id: m[1].user.id }); assert.equal(v1.data.elected, false);
  const v2 = await m[2].c.post(`/teams/${t.id}/vote`, { candidate_id: m[1].user.id }); assert.equal(v2.data.elected, false);
  assert.equal((await m[3].c.post(`/teams/${t.id}/vote`, { candidate_id: m[1].user.id })).data.elected, true);
  const after = (await m[1].c.get('/me/teams')).data.items[0];
  assert.equal(after.my_role, 'captain');
  assert.equal(after.members.find((x) => x.user_id === creator.user.id).role, 'member'); // yaratuvchi endi oddiy a'zo
  // jamoani endi saylangan sardor boshqaradi; yaratuvchi emas
  assert.equal((await creator.c.patch(`/teams/${t.id}`, { name: 'Yangi' })).status, 403);
  const logo = await m[1].c.patch(`/teams/${t.id}`, { name: 'Burgutlar FK', logo_url: 'data:image/png;base64,iVBORw0KGgo=' });
  assert.equal(logo.status, 200); assert.equal(logo.data.team.name, 'Burgutlar FK'); assert.match(logo.data.team.logo_url, /^data:image\/png/);
  assert.equal((await creator.c.post(`/teams/${t.id}/captain`, { user_id: creator.user.id })).status, 403); // to'g'ridan-to'g'ri o'tkazish yo'q
  assert.equal((await client().get('/teams')).data.items.find((x) => x.id === t.id).members, 5); // murabbiy hisoblanmaydi
});

test('Super Admin: rol almashtiradi va qaytadi; foydalanuvchini butunlay o\'chiradi (o\'zini va adminni emas)', async () => {
  const { db } = await import('../src/db/index.js'); const { hashPassword } = await import('../src/lib/crypto.js');
  const mkU = (email, role) => db.insert('users', { email, password_hash: hashPassword('Parol1234'), first_name: 'Ism', last_name: 'Fam', role, status: 'active', email_verified: true, lang: 'uz' });
  const adm = await mkU('sa@test.uz', 'superadmin'); const vic = await mkU('victim@test.uz', 'organizer');
  const A = client(); assert.equal((await A.post('/auth/login', { email: 'sa@test.uz', password: 'Parol1234' })).status, 200);
  let r = await A.post('/me/role', { role: 'participant' }); assert.equal(r.data.user.role, 'participant'); assert.equal(r.data.user.is_admin, true);
  assert.equal((await A.get('/admin/users')).status, 403);
  r = await A.post('/me/role', { role: 'superadmin' }); assert.equal(r.data.user.role, 'superadmin');
  assert.equal((await A.del(`/admin/users/${adm.id}/permanent`, { confirm: 'sa@test.uz' })).status, 409);
  assert.equal((await A.del(`/admin/users/${vic.id}/permanent`, { confirm: 'wrong@x.uz' })).status, 400);
  assert.equal((await A.del(`/admin/users/${vic.id}/permanent`, { confirm: 'victim@test.uz' })).status, 200);
  assert.equal(await db.one('users', { id: vic.id }), null);
});
