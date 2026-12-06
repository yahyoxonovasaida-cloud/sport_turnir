// Demo ma'lumotlar: har bir rol uchun namunaviy hisoblar, maydonlar, jamoalar, musobaqalar va o'yin natijalari.
// Faqat Super Admin ishga tushiradi. Barcha demo hisoblar uchun bitta ma'lum parol (DEMO_PASSWORD) — bu faqat sinov uchun;
// login sahifasida "Demo bilan kirish" tugmalari ham chiqadi. "Tozalash" yozuvlarni yumshoq o'chiradi (deleted_at / active=false),
// haqiqiy ma'lumotlarga tegmaydi.
import { route, bad, conflict } from '../lib/http.js';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { hashPassword } from '../lib/crypto.js';
import { authn, strictRole, audit } from './common.js';

export const DEMO_DOMAIN = '@demo.sportturnir.uz';
export const DEMO_PASSWORD = 'Demo12345';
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

const PLAYERS = [['Aziz', 'Karimov'], ['Dilshod', 'Rahimov'], ['Madina', 'Yusupova'], ['Sardor', 'Abdullayev'], ['Nilufar', 'Qodirova'], ['Jasur', 'Toshmatov'], ['Malika', 'Sobirova'], ['Bobur', 'Ergashev'],
  ['Otabek', 'Mirzayev'], ['Zilola', 'Hamidova'], ['Rustam', 'Qosimov'], ['Feruza', 'Tursunova'], ['Akmal', 'Normatov'], ['Sevara', 'Ismoilova'], ['Doniyor', 'Sultonov'], ['Gulbahor', 'Nazarova'],
  ['Eldor', 'Xolmatov'], ['Shahnoza', 'Aliyeva'], ['Kamron', 'Boboyev'], ['Laylo', 'Rashidova'], ['Timur', 'Jalilov'], ['Dildora', 'Komilova'], ['Islom', 'Yoqubov'], ['Mohira', 'Salimova']];

const VENUES = [
  ['Milliy stadion "Bunyodkor"', 'Toshkent shahri', 'stadium', "Osiyo ko'chasi 2", 41.2995, 69.2401, '08:00–22:00', 3],
  ['Humo Arena', 'Toshkent shahri', 'arena', "Mustaqillik shoh ko'chasi", 41.3275, 69.3463, '09:00–23:00', 2],
  ['Markaziy sport majmuasi', 'Toshkent shahri', 'complex', "Amir Temur ko'chasi 108", 41.3111, 69.2797, '07:00–22:00', 4],
  ['Registon sport saroyi', 'Samarqand', 'arena', 'Universitet xiyoboni', 39.6542, 66.9597, '08:00–21:00', 2],
  ['Buxoro olimpiya majmuasi', 'Buxoro', 'complex', "Murtazoyev ko'chasi", 39.7747, 64.4286, '08:00–21:00', 3],
  ['Namangan sport saroyi', 'Namangan', 'arena', "Davlatobod ko'chasi", 40.9983, 71.6726, '09:00–21:00', 2],
  ['Andijon "Navbahor" stadioni', 'Andijon', 'stadium', "Bobur shoh ko'chasi", 40.7821, 72.3442, '08:00–22:00', 2],
  ["Farg'ona shaxmat klubi", "Farg'ona", 'club', "Mustaqillik ko'chasi 14", 40.3842, 71.7843, '10:00–20:00', 1],
];

// Deterministik "tasodifiy" sonlar — har safar bir xil natija
function rng(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

function detailsFor(code, r, knockout) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  if (code === 'chess') return { result: pick(['white', 'black', 'white', 'draw', 'black']) };
  if (['volleyball', 'tennis', 'tabletennis', 'badminton'].includes(code)) {
    const need = code === 'volleyball' ? 3 : 2; const big = code === 'volleyball' ? 25 : code === 'tennis' ? 6 : 11;
    const winA = r() > 0.5; const loserSets = Math.floor(r() * need);
    const seq = [];
    for (let i = 0; i < loserSets; i++) seq.push('L');
    for (let i = 0; i < need - 1; i++) seq.push('W');
    seq.sort(() => r() - 0.5); seq.push('W');
    const sets = seq.map((t) => { const low = Math.max(0, big - 4 - Math.floor(r() * (big > 10 ? 8 : 2))); const win = t === 'W' ? winA : !winA; return win ? [big, low] : [low, big]; });
    return { sets };
  }
  if (code === 'basketball') { const q = []; for (let i = 0; i < 4; i++) q.push([14 + Math.floor(r() * 14), 14 + Math.floor(r() * 14)]); if (q.reduce((s, x) => s + x[0], 0) === q.reduce((s, x) => s + x[1], 0)) q[3][0] += 2; return { quarters: q }; }
  let a = Math.floor(r() * 4), b = Math.floor(r() * 4);
  if (code === 'wrestling' || code === 'boxing') { a = 3 + Math.floor(r() * 9); b = Math.floor(r() * 7); if (r() > 0.5) [a, b] = [b, a]; }
  if (knockout && a === b) a += 1;
  return { a, b };
}

export async function loadDemo(ctx = null) {
  const exists = (await db.select('users', { where: { deleted_at: null } })).some((u) => u.email.endsWith(DEMO_DOMAIN));
  if (exists) throw conflict('demo_exists');
  const creds = []; const warnings = []; const report = { competitions: 0, teams: 0, matches: 0, venues: 0 };
  const soft = async (label, fn) => { try { return await fn(); } catch (e) { warnings.push(`${label}: ${e.message}`); return null; } };
  const hash = hashPassword(DEMO_PASSWORD);
  let n = 0;
  const LOCS = [['Toshkent shahri', 'Chilonzor tumani', 'Bunyodkor ko\'chasi 12'], ['Samarqand', 'Samarqand shahri', 'Registon ko\'chasi 5'], ['Buxoro', 'Buxoro shahri', 'Mustaqillik ko\'chasi 21'], ['Namangan', 'Chortoq tumani', 'Navro\'z ko\'chasi 8'], ['Andijon', 'Asaka tumani', 'Bobur ko\'chasi 33'], ["Farg'ona", 'Marg\'ilon shahri', 'Al-Farg\'oniy ko\'chasi 4']];
  const mkUser = async (key, role, first, last, roles) => {
    n++; const loc = LOCS[n % LOCS.length];
    const email = `demo.${key}${DEMO_DOMAIN}`;
    const row = await db.insert('users', { email, password_hash: hash, first_name: first, last_name: last, phone: `+99890${String(1000000 + n * 1117).slice(0, 7)}`, role, status: 'active', email_verified: true, lang: 'uz', region: loc[0], settings: { demo: true, demo_v: DEMO_VERSION, location: { district: loc[1], address: loc[2] }, ...(roles ? { roles } : {}) }, referee_profile: role === 'referee' || role === 'chief_referee' ? { license: `DEMO-${n}`, category: '1', sports: ['chess', 'tennis', 'football', 'volleyball'], experience_years: 4 + n } : {} });
    creds.push({ key, role, email });
    return { id: row.id, email, first_name: first, last_name: last };
  };
  await mkUser('superadmin', 'superadmin', 'Demo', 'Super Admin');
  const org = await mkUser('organizer', 'organizer', 'Otabek', 'Ismoilov', ['organizer', 'participant', 'referee']);
  const org2 = await mkUser('organizer2', 'organizer', 'Shahlo', 'Rahmonova');
  const chief = await mkUser('boshhakam', 'chief_referee', 'Hamid', 'Nazarov');
  const chief2 = await mkUser('boshhakam2', 'chief_referee', 'Nodira', 'Karimova');
  const refs = [await mkUser('hakam', 'referee', 'Zafar', 'Usmonov'), await mkUser('hakam2', 'referee', 'Anvar', 'Sodiqov'), await mkUser('hakam3', 'referee', 'Lola', 'Ahmedova')];
  await mkUser('moderator', 'moderator', 'Gulnora', 'Saidova');
  const players = [];
  for (let i = 0; i < PLAYERS.length; i++) players.push(await mkUser(`ishtirokchi${i + 1}`, 'participant', PLAYERS[i][0], PLAYERS[i][1], i === 0 ? ['participant', 'organizer'] : undefined));

  // Maydonlar
  const venues = [];
  for (const [name, region, kind, address, lat, lng, hours, fields] of VENUES) {
    const v = await soft('venue', () => db.insert('venues', { name, region, kind, address, lat, lng, working_hours: hours, phone: '+998712000000', fields, active: true, created_by: org.id }));
    if (v) { venues.push(v); report.venues++; }
  }

  const login = async (u) => { const c = client(); await c.post('/auth/login', { email: u.email, password: DEMO_PASSWORD }); return c; };
  const O = await login(org); const O2 = await login(org2); const C = await login(chief); const C2 = await login(chief2);
  const sports = (await O.get('/sports')).items; const sp = (code) => sports.find((s) => s.code === code);
  const r = rng(20260101);

  // musobaqa yaratish: draft → published → registration_open
  const mk = async (cl, o) => {
    const s = sp(o.sport); if (!s) throw new Error('sport ' + o.sport);
    const venue = venues[o.venue ?? 0];
    const team = o.entry === 'team';
    const body = { title: o.title, description: o.desc, sport_id: s.id, format: o.format, region: venue?.region || 'Toshkent shahri', venue_id: venue?.id, venue_text: venue?.name, start_date: day(o.start), end_date: day(o.start + (o.days || 4)), min_entrants: o.min || 2, max_entrants: o.max || 16, team_size_min: team ? 3 : 1, team_size_max: team ? 11 : 1, fee: o.fee || 0, category: { entry: team ? 'team' : 'individual' }, rules: { match_minutes: o.minutes || 60 }, schedule_cfg: { days: [0, 1, 2, 3, 4, 5, 6], times: ['09:00', '11:00', '13:00', '15:00', '17:00'], fields: 4, rest_minutes: 20 } };
    const c = (await cl.post('/competitions', body)).competition;
    report.competitions++;
    if (!o.draft) for (const st of ['published', 'registration_open']) await cl.post(`/competitions/${c.id}/status`, { status: st });
    return c;
  };
  // arizalarni to'g'ridan-to'g'ri DB ga qo'shamiz (kirish limitini ishlatmaslik uchun)
  const addApp = (c, u, extra = {}) => db.insert('applications', { competition_id: c.id, applicant_id: u.id, team_id: null, entrant_name: `${u.first_name} ${u.last_name}`, status: 'approved', payment_status: 'NONE', roster: [], ...extra });
  const mkTeams = async (sportCode, names, startAt, size) => {
    const out = [];
    for (let i = 0; i < names.length; i++) {
      const cap = players[(startAt + i * size) % players.length];
      const t = await db.insert('teams', { name: names[i][0], owner_id: cap.id, sport_id: sp(sportCode)?.id || null, region: names[i][1], invite_code: `D${sportCode.slice(0, 2).toUpperCase()}${i}${Math.floor(r() * 9000 + 1000)}` });
      await db.insert('team_members', { team_id: t.id, user_id: cap.id, role: 'captain', status: 'active' });
      for (let k = 1; k < size; k++) await db.insert('team_members', { team_id: t.id, user_id: players[(startAt + i * size + k) % players.length].id, role: 'member', status: 'active' });
      if (sportCode === 'football') await db.insert('team_members', { team_id: t.id, user_id: refs[i % refs.length].id, role: 'coach', status: 'active' });
      out.push({ team: t, cap }); report.teams++;
    }
    return out;
  };
  const closeAndSchedule = async (cl, c, refIds, chiefUser, judge = cl) => {
    if (chiefUser) await cl.post(`/competitions/${c.id}/chief`, { user_id: chiefUser.id });
    await cl.post(`/competitions/${c.id}/status`, { status: 'registration_closed', force: true });
    await cl.post(`/competitions/${c.id}/schedule`, { referee_ids: refIds });
    await judge.post(`/competitions/${c.id}/schedule/approve`, {});
  };
  // natijalarni kiritish va tasdiqlash (bosh hakam bor bo'lsa — u, yo'qsa tashkilotchi)
  const play = async (judge, c, code, { max = 999, round, knockout } = {}) => {
    const ms = (await judge.get(`/competitions/${c.id}/matches`)).items.filter((m) => m.a_id && m.b_id && m.status === 'scheduled' && (round === undefined || m.round === round));
    let done = 0;
    for (const m of ms) {
      if (done >= max) break;
      await judge.post(`/matches/${m.id}/result`, { details: detailsFor(code, r, knockout), confirm: true });
      done++; report.matches++;
    }
    return done;
  };
  const refIds = refs.map((x) => x.id);

  await soft('chess swiss', async () => {
    const c = await mk(O, { title: 'Toshkent shaxmat Swiss kubogi', desc: 'Demo: Swiss tizimidagi shaxmat musobaqasi.', sport: 'chess', format: 'swiss', start: 2, days: 5, venue: 2 });
    for (let i = 0; i < 8; i++) await addApp(c, players[i], { seed_value: 1700 - i * 45 });
    await closeAndSchedule(O, c, refIds, chief, C);
    await play(C, c, 'chess', { round: 1 });
  });
  await soft('tennis', async () => {
    const c = await mk(O, { title: 'Tennis ochiq birinchiligi', desc: "Demo: ro'yxatdan o'tish ochiq — ariza topshirib ko'ring.", sport: 'tennis', format: 'knockout', start: 20, days: 6, venue: 1 });
    for (let i = 0; i < 4; i++) await addApp(c, players[8 + i]);
    await addApp(c, players[12], { status: 'pending' }); await addApp(c, players[13], { status: 'pending' });
  });
  await soft('football', async () => {
    const teams = await mkTeams('football', [['Toshkent Yulduzlari', 'Toshkent shahri'], ['Samarqand Burgutlari', 'Samarqand'], ['Buxoro Sherlari', 'Buxoro'], ['Namangan Chaqmoqlari', 'Namangan'], ['Andijon Bahodirlari', 'Andijon'], ["Farg'ona Qoplonlari", "Farg'ona"]], 0, 4);
    const c = await mk(O2, { title: 'Mahalla futbol ligasi', desc: 'Demo: 6 jamoa, doira tizimi.', sport: 'football', format: 'league', start: 1, days: 14, venue: 0, entry: 'team', min: 4, max: 8, minutes: 90 });
    for (const { team, cap } of teams) await addApp(c, cap, { team_id: team.id, entrant_name: team.name });
    await closeAndSchedule(O2, c, refIds, chief2, C2);
    await play(C2, c, 'football', { max: 12 });
  });
  await soft('volleyball', async () => {
    const teams = await mkTeams('volleyball', [['Universitet VC', 'Toshkent shahri'], ['Registon VC', 'Samarqand'], ['Buxoro Ayollari', 'Buxoro'], ['Oltin Setka', 'Namangan']], 4, 5);
    const c = await mk(O2, { title: 'Universitetlar voleybol kubogi', desc: "Demo: 4 jamoa, to'liq o'ynalgan.", sport: 'volleyball', format: 'league', start: 1, days: 6, venue: 3, entry: 'team', min: 3, max: 8 });
    for (const { team, cap } of teams) await addApp(c, cap, { team_id: team.id, entrant_name: team.name });
    await closeAndSchedule(O2, c, refIds, null);
    await play(O2, c, 'volleyball');
  });
  await soft('basketball', async () => {
    const teams = await mkTeams('basketball', [['Humo Basket', 'Toshkent shahri'], ['Samarqand Eagles', 'Samarqand'], ['Andijon Dunk', 'Andijon'], ['Namangan Hoops', 'Namangan']], 10, 4);
    const c = await mk(O2, { title: 'Basketbol shahar chempionati', desc: 'Demo: 4 jamoa, doira tizimi.', sport: 'basketball', format: 'league', start: 3, days: 8, venue: 1, entry: 'team', min: 3, max: 8 });
    for (const { team, cap } of teams) await addApp(c, cap, { team_id: team.id, entrant_name: team.name });
    await closeAndSchedule(O2, c, refIds, null);
    await play(O2, c, 'basketball', { max: 3 });
  });
  await soft('wrestling', async () => {
    const c = await mk(O, { title: 'Kurash respublika kubogi', desc: 'Demo: olimpiya tizimi, 8 kurashchi.', sport: 'wrestling', format: 'knockout', start: 5, days: 3, venue: 4 });
    for (let i = 0; i < 8; i++) await addApp(c, players[8 + i]);
    await closeAndSchedule(O, c, refIds, null);
    await play(O, c, 'wrestling', { round: 1, knockout: true });
  });
  await soft('boxing', async () => {
    const c = await mk(O, { title: 'Boks: yoshlar chempionati', desc: 'Demo: yarim final va final.', sport: 'boxing', format: 'knockout', start: 7, days: 2, venue: 5, max: 8 });
    for (let i = 16; i < 20; i++) await addApp(c, players[i]);
    await closeAndSchedule(O, c, refIds, null);
    await play(O, c, 'boxing', { round: 1, knockout: true });
  });
  await soft('athletics', async () => {
    const c = await mk(O, { title: 'Yengil atletika: 100 m yugurish', desc: "Demo: vaqt bo'yicha reyting.", sport: 'athletics', format: 'heats', start: 6, days: 1, venue: 0 });
    for (let i = 0; i < 8; i++) await addApp(c, players[i + 8], { seed_value: 11200 + i * 130 });
    await closeAndSchedule(O, c, refIds, null);
    const ms = (await O.get(`/competitions/${c.id}/matches`)).items.filter((m) => m.entries?.length && m.status === 'scheduled');
    for (const m of ms) { await O.post(`/matches/${m.id}/event-result`, { results: m.entries.map((e, i) => ({ app_id: e.app_id, status: 'ok', value: 10600 + Math.floor(r() * 1800) + i * 15 })), confirm: true }); report.matches++; }
  });
  await soft('tabletennis', async () => {
    const c = await mk(O, { title: 'Stol tennisi ligasi', desc: "Demo: pullik musobaqa, to'lovlar belgilangan.", sport: 'tabletennis', format: 'league', start: 25, days: 5, venue: 6, fee: 50000, max: 12 });
    for (let i = 0; i < 6; i++) {
      const paid = i < 4;
      const u = players[(i + 16) % players.length];
      const a = await addApp(c, u, { status: paid ? 'approved' : 'pending', payment_status: paid ? 'PAID' : 'PENDING' });
      await soft('payment', () => db.insert('payments', { application_id: a.id, competition_id: c.id, user_id: u.id, amount: 50000, currency: 'UZS', status: paid ? 'PAID' : 'PENDING', provider: 'manual' }));
    }
  });
  await soft('draft', () => mk(O, { title: 'Shaxmat blitz turniri (qoralama)', desc: 'Demo qoralama.', sport: 'chess', format: 'league', start: 40, days: 1, venue: 7, draft: true }));

  if (ctx) await audit(ctx, 'admin.demo_load', 'system', null, { after: { users: creds.length, ...report } });
  return { ok: true, password: DEMO_PASSWORD, credentials: creds, report, warnings };
}
route('GET', '/admin/demo/status', ...admin, async () => {
  const users = (await db.select('users', { where: { deleted_at: null } })).filter((u) => u.email.endsWith(DEMO_DOMAIN));
  const ids = new Set(users.map((u) => u.id));
  const comps = (await db.select('competitions', { where: { deleted_at: null } })).filter((c) => ids.has(c.organizer_id));
  return { loaded: users.length > 0, users: users.length, competitions: comps.length };
});
route('POST', '/admin/demo/load', ...admin, (ctx) => loadDemo(ctx));

// Server birinchi marta ishga tushganda demo ma'lumotlar o'zi paydo bo'ladi (Super Admin qo'lda yuklashi shart emas).
// Tozalangan bo'lsa (o'chirilgan demo hisoblar qolgan bo'ladi) qayta yuklanmaydi.
export async function autoDemo() {
  if (process.env.AUTO_DEMO === 'off') return null;
  const demo = (await db.select('users', {})).filter((u) => u.email?.endsWith(DEMO_DOMAIN) && !u.deleted_at);
  const everDemo = (await db.select('users', {})).some((u) => u.email?.endsWith(DEMO_DOMAIN) || /^deleted\..*@demo\./.test(u.email || ''));
  if (demo.length) {
    // Eski versiyadagi demo: yangi tuzilmaga moslab qayta yuklanadi (Super Admin hisoblari tegilmaydi)
    if (demo.some((u) => (u.settings?.demo_v || 0) < DEMO_VERSION)) { await clearDemo(null); return loadDemo(null); }
    return null;
  }
  if (everDemo) return null;
  return loadDemo(null);
}

export const DEMO_VERSION = 3; // demo ma'lumot tuzilmasi o'zgarganda oshiriladi — eski demo avtomatik yangilanadi

async function clearDemo(ctx) {
  const now = new Date().toISOString();
  const users = (await db.select('users', { where: { deleted_at: null } })).filter((u) => u.email.endsWith(DEMO_DOMAIN));
  if (!users.length) throw bad('demo_missing');
  let comps = 0, venues = 0;
  for (const u of users) {
    for (const c of await db.select('competitions', { where: { organizer_id: u.id, deleted_at: null } })) { await db.update('competitions', { id: c.id }, { deleted_at: now }); comps++; }
    for (const v of await db.select('venues', { where: { created_by: u.id, active: true } })) { await db.update('venues', { id: v.id }, { active: false }); venues++; }
    await db.update('users', { id: u.id }, { deleted_at: now, status: 'blocked', email: `deleted.${u.id}${DEMO_DOMAIN}` });
  }
  if (ctx) await audit(ctx, 'admin.demo_clear', 'system', null, { after: { users: users.length, competitions: comps } });
  return { ok: true, users: users.length, competitions: comps, venues };
}
route('POST', '/admin/demo/clear', ...admin, async (ctx) => clearDemo(ctx));
route('POST', '/admin/demo/reload', ...admin, async (ctx) => { try { await clearDemo(ctx); } catch (e) { if (e.message !== 'demo_missing') throw e; } return loadDemo(ctx); });
