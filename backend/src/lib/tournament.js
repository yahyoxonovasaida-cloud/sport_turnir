// Turnir algoritmlari: natija hisoblash, reyting jadvali, jadval generatsiyasi, to'qnashuvlarni aniqlash.
// Sof funksiyalar (DB ga bog'liq emas) — unit testlar bilan tekshiriladi.

// ---------- Natijani sport turiga qarab hisoblash ----------
export function computeScore(sportCode, details = {}) {
  const n = (x) => { const v = Number(x); return Number.isFinite(v) && v >= 0 ? v : NaN; };
  let a, b;
  if (sportCode === 'chess' || sportCode === 'checkers') {
    const r = details.result;
    if (r === 'white') { a = 1; b = 0; } else if (r === 'black') { a = 0; b = 1; } else if (r === 'draw') { a = 0.5; b = 0.5; }
    else return { ok: false, error: 'invalid_result' };
  } else if (['volleyball', 'tennis', 'tabletennis', 'badminton'].includes(sportCode)) {
    const sets = Array.isArray(details.sets) ? details.sets : [];
    if (!sets.length) return { ok: false, error: 'invalid_sets' };
    a = 0; b = 0;
    for (const s of sets) {
      const x = n(s?.[0]), y = n(s?.[1]);
      if (Number.isNaN(x) || Number.isNaN(y) || x === y) return { ok: false, error: 'invalid_sets' };
      if (x > y) a++; else b++;
    }
  } else if (sportCode === 'basketball' && Array.isArray(details.quarters) && details.quarters.length) {
    a = 0; b = 0;
    for (const q of details.quarters) {
      const x = n(q?.[0]), y = n(q?.[1]);
      if (Number.isNaN(x) || Number.isNaN(y)) return { ok: false, error: 'invalid_score' };
      a += x; b += y;
    }
  } else {
    a = n(details.a); b = n(details.b);
    if (Number.isNaN(a) || Number.isNaN(b)) return { ok: false, error: 'invalid_score' };
  }
  return { ok: true, a, b };
}

// Pley-offda durang bo'lmaydi: penalti / qo'shimcha vaqt g'olibi `details.winner` ('a'|'b') bilan beriladi.
export function decideWinner(scoreA, scoreB, { allowDraw, details = {} } = {}) {
  if (scoreA > scoreB) return 'a';
  if (scoreB > scoreA) return 'b';
  if (allowDraw) return null;
  if (details.winner === 'a' || details.winner === 'b') return details.winner;
  return undefined; // aniqlanmadi
}

// ---------- Reyting jadvali ----------
export const DEFAULT_TIEBREAK = ['points', 'h2h', 'diff', 'for'];
export const TIEBREAK_KEYS = ['points', 'h2h', 'diff', 'for', 'wins', 'buchholz', 'sb'];
const NON_TABLE_STAGES = ['knockout', 'double', 'heat', 'event'];

// Voleybol (FIVB tasnifi): 3:0 va 3:1 — g'olibga 3, 3:2 — g'olibga 2, mag'lubga 1 ochko.
export function volleyballPoints(sa, sb) {
  const hi = Math.max(sa, sb), lo = Math.min(sa, sb);
  const w = lo <= 1 ? 3 : 2, l = lo <= 1 ? 0 : 1;
  return sa > sb ? [w, l] : [l, w];
}

export function computeStandings(entrants, matches, rules = {}) {
  const pts = { win: 3, draw: 1, loss: 0, ...(rules.points || {}) };
  const volley = rules.scoring === 'sets_volleyball';
  const tiebreak = (rules.tiebreak && rules.tiebreak.length ? rules.tiebreak : DEFAULT_TIEBREAK);
  const rows = new Map(entrants.map((e) => [e.id, { id: e.id, name: e.name, group_name: e.group_name || null, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, diff: 0, points: 0, byes: 0, opps: [], sb: 0, buchholz: 0 }]));
  const inTable = (m) => m.status === 'completed' && !NON_TABLE_STAGES.includes(m.stage);
  const done = matches.filter((m) => inTable(m) && m.a_id && m.b_id && rows.has(m.a_id) && rows.has(m.b_id));
  // BYE (Swiss): o'ynamasdan g'alaba ochkosi, raqib hisoblanmaydi
  for (const m of matches.filter((x) => inTable(x) && x.a_id && !x.b_id && x.details?.bye && rows.has(x.a_id))) {
    const A = rows.get(m.a_id); A.played++; A.won++; A.byes++; A.points += pts.win; A.gf += Number(m.score_a) || 0;
  }
  const outcome = new Map(); // `${x}|${y}` -> x ning y ga qarshi ochkosi (SB uchun)
  for (const m of done) {
    const A = rows.get(m.a_id), B = rows.get(m.b_id);
    const sa = Number(m.score_a), sb = Number(m.score_b);
    A.played++; B.played++; A.gf += sa; A.ga += sb; B.gf += sb; B.ga += sa;
    A.opps.push(B.id); B.opps.push(A.id);
    let pa, pb;
    if (sa > sb) { A.won++; B.lost++; [pa, pb] = volley ? volleyballPoints(sa, sb) : [pts.win, pts.loss]; }
    else if (sb > sa) { B.won++; A.lost++; [pa, pb] = volley ? volleyballPoints(sa, sb) : [pts.loss, pts.win]; }
    else { A.drawn++; B.drawn++; pa = pts.draw; pb = pts.draw; }
    A.points += pa; B.points += pb;
    outcome.set(`${A.id}|${B.id}`, (outcome.get(`${A.id}|${B.id}`) || 0) + pa);
    outcome.set(`${B.id}|${A.id}`, (outcome.get(`${B.id}|${A.id}`) || 0) + pb);
  }
  for (const r of rows.values()) {
    r.buchholz = Math.round(r.opps.reduce((t, id) => t + rows.get(id).points, 0) * 100) / 100;
    r.sb = Math.round(r.opps.reduce((t, id) => t + rows.get(id).points * ((outcome.get(`${r.id}|${id}`) || 0) / (pts.win || 1)), 0) * 100) / 100;
  }
  for (const r of rows.values()) r.diff = Math.round((r.gf - r.ga) * 100) / 100;

  const h2hPoints = (ids) => {
    const set = new Set(ids); const out = new Map(ids.map((i) => [i, 0]));
    for (const m of done) {
      if (!set.has(m.a_id) || !set.has(m.b_id)) continue;
      const sa = Number(m.score_a), sb = Number(m.score_b);
      if (volley && sa !== sb) { const [pa, pb] = volleyballPoints(sa, sb); out.set(m.a_id, out.get(m.a_id) + pa); out.set(m.b_id, out.get(m.b_id) + pb); }
      else if (sa > sb) { out.set(m.a_id, out.get(m.a_id) + pts.win); out.set(m.b_id, out.get(m.b_id) + pts.loss); }
      else if (sb > sa) { out.set(m.b_id, out.get(m.b_id) + pts.win); out.set(m.a_id, out.get(m.a_id) + pts.loss); }
      else { out.set(m.a_id, out.get(m.a_id) + pts.draw); out.set(m.b_id, out.get(m.b_id) + pts.draw); }
    }
    return out;
  };

  const sortWith = (list, keys) => {
    if (list.length <= 1 || keys.length === 0) return [...list].sort((x, y) => x.name.localeCompare(y.name));
    const [k, ...rest] = keys;
    let valueOf;
    if (k === 'h2h') { const h = h2hPoints(list.map((r) => r.id)); valueOf = (r) => h.get(r.id); }
    else if (k === 'points') valueOf = (r) => r.points;
    else if (k === 'diff') valueOf = (r) => r.diff;
    else if (k === 'for') valueOf = (r) => r.gf;
    else if (k === 'wins') valueOf = (r) => r.won;
    else if (k === 'buchholz') valueOf = (r) => r.buchholz;
    else if (k === 'sb') valueOf = (r) => r.sb;
    else valueOf = () => 0;
    const sorted = [...list].sort((x, y) => valueOf(y) - valueOf(x));
    const out = []; let i = 0;
    while (i < sorted.length) {
      let j = i; while (j + 1 < sorted.length && valueOf(sorted[j + 1]) === valueOf(sorted[i])) j++;
      const grp = sorted.slice(i, j + 1);
      out.push(...(grp.length > 1 ? sortWith(grp, rest) : grp));
      i = j + 1;
    }
    return out;
  };

  // guruhlar bo'yicha alohida jadval
  const byGroup = new Map();
  for (const r of rows.values()) { const g = r.group_name || ''; if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(r); }
  const result = [];
  for (const [g, list] of [...byGroup.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    // h2h faqat guruh ichida; birinchi bo'lib 'points' qo'llanadi
    const keys = tiebreak[0] === 'points' ? tiebreak : ['points', ...tiebreak.filter((x) => x !== 'points')];
    sortWith(list, keys).forEach((r, idx) => { const { opps, ...rest } = r; result.push({ ...rest, rank: idx + 1 }); });
    void g;
  }
  return result;
}

// ---------- Jadval generatsiyasi ----------
export function roundRobin(ids) {
  const list = [...ids]; if (list.length % 2) list.push(null);
  const n = list.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a && b) pairs.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop());
  }
  return rounds;
}

export function seedOrder(size) {
  let o = [1];
  while (o.length < size) { const n = o.length * 2; o = o.flatMap((x) => [x, n + 1 - x]); }
  return o;
}

// Bitta eliminatsiya setkasi. Natija: [{key, round, number, a_id, b_id, next_key, next_slot}]
export function knockoutBracket(ids, { thirdPlace = false } = {}) {
  const n = ids.length;
  if (n < 2) return [];
  let size = 2; while (size < n) size *= 2;
  const order = seedOrder(size);
  const rounds = Math.log2(size);
  const matches = new Map();
  const key = (r, i) => `${r}-${i + 1}`;
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let i = 0; i < count; i++) {
      matches.set(key(r, i), { key: key(r, i), round: r, number: i + 1, a_id: null, b_id: null,
        next_key: r < rounds ? key(r + 1, Math.floor(i / 2)) : null, next_slot: i % 2 === 0 ? 'a' : 'b' });
    }
  }
  const seedAt = (s) => (s <= n ? ids[s - 1] : null);
  for (let i = 0; i < size / 2; i++) {
    const a = seedAt(order[2 * i]), b = seedAt(order[2 * i + 1]);
    const m = matches.get(key(1, i));
    if (a && b) { m.a_id = a; m.b_id = b; }
    else { // bye: yagona ishtirokchi to'g'ridan-to'g'ri keyingi bosqichga o'tadi
      m.bye = true;
      const adv = a || b; const nm = matches.get(m.next_key);
      if (nm && adv) nm[m.next_slot === 'a' ? 'a_id' : 'b_id'] = adv;
    }
  }
  const out = [...matches.values()].filter((m) => !m.bye).map(({ bye, ...rest }) => rest);
  // 3-o'rin uchun o'yin: faqat ikkala yarim final haqiqiy o'yin bo'lsa
  if (thirdPlace && rounds >= 2) {
    const semis = out.filter((m) => m.round === rounds - 1);
    if (semis.length === 2) {
      semis.forEach((m, i) => { m.loser_next_key = 'TP'; m.loser_next_slot = i === 0 ? 'a' : 'b'; });
      out.push({ key: 'TP', round: rounds, number: 2, a_id: null, b_id: null, next_key: null, next_slot: null, bracket: 'third' });
    }
  }
  return out;
}

const pad = (x) => String(x).padStart(2, '0');

// Slotlar: sana -> vaqt -> maydon tartibida. days: 0=Yakshanba..6=Shanba
export function buildSlots({ start_date, days = [0, 1, 2, 3, 4, 5, 6], times = ['10:00', '12:00', '14:00', '16:00'], fields = 1, count, tz = '+05:00', maxDays = 400 }) {
  const slots = [];
  const d = new Date(`${start_date}T00:00:00Z`);
  for (let i = 0; i < maxDays && slots.length < count; i++, d.setUTCDate(d.getUTCDate() + 1)) {
    if (!days.includes(d.getUTCDay())) continue;
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    for (const t of times) for (let f = 1; f <= fields; f++) {
      slots.push({ date, time: t, field: String(f), start_at: new Date(`${date}T${t}:00${tz}`).toISOString() });
    }
  }
  return slots;
}

const overlaps = (s1, e1, s2, e2) => s1 < e2 && s2 < e1;

// Match ro'yxatiga slot va hakam biriktiradi. Bir ishtirokchi/hakam bir vaqtda ikki joyda bo'lmaydi, dam olish oralig'i hisobga olinadi.
// defs: [{key, round, a_id, b_id, depends_on_round?}], natija: defs + {start_at, field, referee_id}
// refereeBlocked(refId, def) -> true bo'lsa, hakam bu o'yinga biriktirilmaydi (manfaatlar to'qnashuvi).
// externalBusy: Map(refId -> [[startMs,endMs]]) — hakamning boshqa musobaqalardagi band vaqtlari.
export function assignSlots(defs, slots, { durationMin = 60, restMinutes = 30, referees = [], sequentialRounds = false, refereeBlocked = null, externalBusy = null } = {}) {
  const dur = durationMin * 60000, rest = restMinutes * 60000;
  const busy = new Map(); // entrant -> [[start,end]]
  const refBusy = new Map(externalBusy ? [...externalBusy].map(([k, v]) => [k, [...v]]) : []); const refLoad = new Map(referees.map((r) => [r, 0]));
  const used = new Set();
  const roundEnd = new Map();
  const out = [];
  for (const m of [...defs].sort((x, y) => x.round - y.round)) {
    const minStart = (sequentialRounds && roundEnd.get(m.round - 1)) ? roundEnd.get(m.round - 1) + rest : 0;
    let placed = null;
    for (let i = 0; i < slots.length; i++) {
      if (used.has(i)) continue;
      const s = new Date(slots[i].start_at).getTime(), e = s + dur;
      if (s < minStart) continue;
      const ents = [m.a_id, m.b_id].filter(Boolean);
      const clash = ents.some((id) => (busy.get(id) || []).some(([bs, be]) => overlaps(s, e + rest, bs, be + rest)));
      if (clash) continue;
      placed = { i, s, e }; break;
    }
    if (!placed) { out.push({ ...m, start_at: null, field: null, referee_id: null, unscheduled: true }); continue; }
    used.add(placed.i);
    for (const id of [m.a_id, m.b_id].filter(Boolean)) { const l = busy.get(id) || []; l.push([placed.s, placed.e]); busy.set(id, l); }
    roundEnd.set(m.round, Math.max(roundEnd.get(m.round) || 0, placed.e));
    let referee_id = null;
    const free = referees.filter((r) => !(refBusy.get(r) || []).some(([bs, be]) => overlaps(placed.s, placed.e, bs, be)) && !(refereeBlocked && refereeBlocked(r, m)));
    if (free.length) {
      free.sort((x, y) => refLoad.get(x) - refLoad.get(y));
      referee_id = free[0]; refLoad.set(referee_id, refLoad.get(referee_id) + 1);
      const l = refBusy.get(referee_id) || []; l.push([placed.s, placed.e]); refBusy.set(referee_id, l);
    }
    out.push({ ...m, start_at: slots[placed.i].start_at, field: slots[placed.i].field, referee_id });
  }
  return out;
}

// Mavjud jadvaldagi to'qnashuvlarni topadi (qo'lda tahrirdan keyin tekshirish uchun)
export function findConflicts(matches, { durationMin = 60, restMinutes = 0 } = {}) {
  const dur = durationMin * 60000, rest = restMinutes * 60000;
  const list = matches.filter((m) => m.start_at && m.status !== 'cancelled').map((m) => ({ ...m, s: new Date(m.start_at).getTime() }));
  const conflicts = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const x = list[i], y = list[j];
    const shared = [x.a_id, x.b_id].filter((id) => id && (id === y.a_id || id === y.b_id));
    if (shared.length && overlaps(x.s, x.s + dur + rest, y.s, y.s + dur + rest)) conflicts.push({ type: 'entrant', match_ids: [x.id, y.id] });
    if (x.referee_id && x.referee_id === y.referee_id && overlaps(x.s, x.s + dur, y.s, y.s + dur)) conflicts.push({ type: 'referee', match_ids: [x.id, y.id] });
    if (x.field && x.field === y.field && x.venue_id === y.venue_id && x.s === y.s) conflicts.push({ type: 'field', match_ids: [x.id, y.id] });
  }
  return conflicts;
}

// Guruhlarga bo'lish (zmeyasimon): kuchli ishtirokchilar turli guruhlarga tushadi
export function splitGroups(ids, groupCount) {
  const groups = Array.from({ length: groupCount }, () => []);
  ids.forEach((id, i) => {
    const row = Math.floor(i / groupCount); const col = i % groupCount;
    groups[row % 2 === 0 ? col : groupCount - 1 - col].push(id);
  });
  return groups;
}
