// Demo ma'lumotlar: har bir rol uchun namunaviy hisoblar va musobaqalar.
// Faqat Super Admin ishga tushiradi. Parollar tasodifiy va FAQAT bir marta ko'rsatiladi.
// "Tozalash" demo yozuvlarni o'chirmaydi, balki yumshoq o'chiradi (deleted_at) — haqiqiy ma'lumotlarga tegmaydi.
import { route, bad, conflict } from '../lib/http.js';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { hashPassword, randomCode } from '../lib/crypto.js';
import { authn, strictRole, audit } from './common.js';

const DEMO_DOMAIN = '@demo.sportturnir.uz';
const admin = [authn, strictRole('superadmin')];

function client() {
  let cookie = '';
  const base = `http://127.0.0.1:${config.runtimePort || config.port}/api`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sportturnir', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); cookie = kv.endsWith('=') ? '' : kv; }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${path}: ${data.error || r.status}`);
    return data;
  };
  return { get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), patch: (p, b = {}) => call('PATCH', p, b) };
}

const PEOPLE = [['Aziz', 'Karimov'], ['Dilshod', 'Rahimov'], ['Madina', 'Yusupova'], ['Sardor', 'Abdullayev'], ['Nilufar', 'Qodirova'], ['Jasur', 'Toshmatov'], ['Malika', 'Sobirova'], ['Bobur', 'Ergashev']];

route('POST', '/admin/demo/load', ...admin, async (ctx) => {
  const exists = (await db.select('users', { where: { deleted_at: null } })).some((u) => u.email.endsWith(DEMO_DOMAIN));
  if (exists) throw conflict('demo_exists');
  const creds = [];
  const mkUser = async (key, role, first, last, n) => {
    const password = randomCode(10) + 'a1';
    const email = `demo.${key}${DEMO_DOMAIN}`;
    const row = await db.insert('users', { email, password_hash: hashPassword(password), first_name: first, last_name: last, phone: `+99890${String(1000000 + n * 1117).slice(0, 7)}`, role, status: 'active', email_verified: true, lang: 'uz', settings: { demo: true }, referee_profile: role === 'referee' || role === 'chief_referee' ? { license: `DEMO-${n}`, category: '1', sports: ['chess', 'tennis'], experience_years: 5 } : {} });
    creds.push({ role, email, password });
    return { id: row.id, email, password };
  };
  const org = await mkUser('organizer', 'organizer', 'Otabek', 'Ismoilov', 1);
  const chief = await mkUser('boshhakam', 'chief_referee', 'Hamid', 'Nazarov', 2);
  const ref = await mkUser('hakam', 'referee', 'Zafar', 'Usmonov', 3);
  await mkUser('moderator', 'moderator', 'Gulnora', 'Saidova', 4);
  const players = [];
  for (let i = 0; i < PEOPLE.length; i++) players.push(await mkUser(`ishtirokchi${i + 1}`, 'participant', PEOPLE[i][0], PEOPLE[i][1], 10 + i));

  const login = async (u) => { const c = client(); await c.post('/auth/login', { email: u.email, password: u.password }); return c; };
  const O = await login(org);
  const sports = (await O.get('/sports')).items;
  const chess = sports.find((s) => s.code === 'chess'); const tennis = sports.find((s) => s.code === 'tennis');
  const mk = (sport, title, format, start, end) => O.post('/competitions', { title, description: 'Demo musobaqa (namunaviy ma\'lumot)', sport_id: sport.id, format, region: 'Toshkent shahri', venue_text: 'Markaziy sport majmuasi', start_date: start, end_date: end, min_entrants: 2, max_entrants: 16, team_size_min: 1, team_size_max: 1, category: { entry: 'individual' }, rules: { match_minutes: 60 }, schedule_cfg: { days: [0, 1, 2, 3, 4, 5, 6], times: ['09:00', '11:00', '13:00', '15:00'], fields: 4, rest_minutes: 30 } }).then((r) => r.competition);
  const year = new Date().getFullYear() + 1;
  const c1 = await mk(chess, 'Demo: Shaxmat Swiss kubogi', 'swiss', `${year}-03-10`, `${year}-03-20`);
  await O.post(`/competitions/${c1.id}/chief`, { user_id: chief.id });
  for (const st of ['published', 'registration_open']) await O.post(`/competitions/${c1.id}/status`, { status: st });
  for (let i = 0; i < players.length; i++) {
    const P = await login(players[i]);
    const a = await P.post(`/competitions/${c1.id}/apply`, { rating: 1500 + i * 40 });
    await O.patch(`/applications/${a.application.id}`, { status: 'approved' });
  }
  await O.post(`/competitions/${c1.id}/status`, { status: 'registration_closed' });
  await O.post(`/competitions/${c1.id}/schedule`, { referee_ids: [ref.id] });
  // 2-musobaqa: ro'yxat ochiq (ishtirokchi ariza topshirishi mumkin)
  const c2 = await mk(tennis, 'Demo: Tennis ochiq birinchiligi', 'knockout', `${year}-04-05`, `${year}-04-12`);
  for (const st of ['published', 'registration_open']) await O.post(`/competitions/${c2.id}/status`, { status: st });
  for (let i = 0; i < 3; i++) { const P = await login(players[i]); await P.post(`/competitions/${c2.id}/apply`, {}); }
  // 3-musobaqa: qoralama
  await mk(chess, 'Demo: Shaxmat blitz (qoralama)', 'league', `${year}-05-02`, `${year}-05-03`);
  await audit(ctx, 'admin.demo_load', 'system', null, { after: { users: creds.length } });
  return { ok: true, credentials: creds, note: 'Parollar faqat hozir ko\'rsatiladi — saqlab qo\'ying.' };
});

route('POST', '/admin/demo/clear', ...admin, async (ctx) => {
  const now = new Date().toISOString();
  const users = (await db.select('users', { where: { deleted_at: null } })).filter((u) => u.email.endsWith(DEMO_DOMAIN));
  if (!users.length) throw bad('demo_missing');
  let comps = 0;
  for (const u of users) {
    for (const c of await db.select('competitions', { where: { organizer_id: u.id, deleted_at: null } })) { await db.update('competitions', { id: c.id }, { deleted_at: now }); comps++; }
    await db.update('users', { id: u.id }, { deleted_at: now, status: 'blocked', email: `deleted.${u.id}${DEMO_DOMAIN}` });
  }
  await audit(ctx, 'admin.demo_clear', 'system', null, { after: { users: users.length, competitions: comps } });
  return { ok: true, users: users.length, competitions: comps };
});
