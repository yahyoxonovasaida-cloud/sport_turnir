// Qo'shimcha turnir "engine"lari (sof funksiyalar, DB'ga bog'liq emas, alohida test qilinadi):
//  - Swiss juftlash (BYE, takrorlanmaslik, ranglar muvozanati, juftlash sababi)
//  - Double Elimination setkasi (yuqori/quyi setka, BYE, katta final + shartli qayta o'yin)
//  - Vazn toifalari
//  - Start guruhlari (heat) va yo'laklar, vaqt bo'yicha reyting, finalga saralash
//  - Baholash (hakamlar ballari) bo'yicha hisob va reyting
//  - Hakam manfaatlar to'qnashuvi
import { seedOrder } from './tournament.js';

// ---------------------------------------------------------------- Swiss
export const swissRounds = (n) => Math.max(1, Math.ceil(Math.log2(Math.max(2, n))));

const cmpPlayers = (x, y) => (y.points - x.points) || ((y.rating || 0) - (x.rating || 0)) || String(x.id).localeCompare(String(y.id));

// players: [{id, rating, points, opponents:[ids], colors:['w'|'b'...], hadBye}]
// natija: {pairs:[{white, black, reason}], bye: id|null}
export function swissPairRound(players, { budget = 200000 } = {}) {
  const list = [...players].sort(cmpPlayers);
  const byId = new Map(list.map((p) => [p.id, p]));
  const played = (a, b) => (byId.get(a).opponents || []).includes(b);

  const tryPair = (pool, allowRepeat) => {
    let nodes = 0;
    const rec = (rest) => {
      if (!rest.length) return [];
      if (++nodes > budget) return null;
      const [p, ...others] = rest;
      const same = others.filter((o) => o.points === p.points);
      const diff = others.filter((o) => o.points !== p.points).sort((x, y) => Math.abs(x.points - p.points) - Math.abs(y.points - p.points));
      // Dutch usuli: guruh yuqori yarmi pastki yarmi bilan juftlanadi
      const k = same.length;
      const off = k % 2 === 1 ? (k - 1) / 2 : 0;
      const order = [...same.slice(off), ...same.slice(0, off), ...diff];
      for (const o of order) {
        if (!allowRepeat && played(p.id, o.id)) continue;
        const tail = rec(others.filter((x) => x !== o));
        if (tail) return [[p, o], ...tail];
        if (nodes > budget) return null;
      }
      return null;
    };
    return rec(pool);
  };

  const solve = (pool) => tryPair(pool, false) || tryPair(pool, true);

  let bye = null, pool = list, result;
  if (list.length % 2) {
    // BYE: eng quyi o'rindagi, hali BYE olmagan o'yinchiga; qolganlar to'liq juftlana olishi kerak
    const cands = [...list].reverse().filter((p) => !p.hadBye);
    for (const c of cands.length ? cands : [...list].reverse()) {
      const rest = list.filter((p) => p !== c);
      const r = tryPair(rest, false);
      if (r) { bye = c; pool = rest; result = r; break; }
    }
    if (!bye) { bye = (cands[0] || list[list.length - 1]); pool = list.filter((p) => p !== bye); result = solve(pool); }
  } else result = solve(list);
  if (!result) throw new Error('swiss_pairing_failed');

  const pairs = result.map(([p, o]) => {
    const [white, black] = assignColors(p, o);
    const rematch = played(p.id, o.id);
    const reason = rematch ? { type: 'rematch_forced', points: [p.points, o.points] }
      : p.points === o.points ? { type: 'same_score', points: p.points }
      : { type: 'floater', points: [p.points, o.points] };
    return { white: white.id, black: black.id, reason };
  });
  return { pairs, bye: bye ? bye.id : null };
}

function colorBalance(p) { const c = p.colors || []; return c.filter((x) => x === 'w').length - c.filter((x) => x === 'b').length; }
function lastTwo(p) { const c = p.colors || []; return c.length >= 2 && c[c.length - 1] === c[c.length - 2] ? c[c.length - 1] : null; }

function assignColors(p, o) {
  const bp = colorBalance(p), bo = colorBalance(o);
  const lp = lastTwo(p), lo = lastTwo(o);
  // ketma-ket ikki marta bir xil rang olgan o'yinchiga qarama-qarshi rang majburiy
  if (lp === 'w' && lo !== 'w') return [o, p];
  if (lp === 'b' && lo !== 'b') return [p, o];
  if (lo === 'w' && lp !== 'w') return [p, o];
  if (lo === 'b' && lp !== 'b') return [o, p];
  if (bp !== bo) return bp < bo ? [p, o] : [o, p]; // oq donalar kam o'ynagani oq oladi
  const lastP = (p.colors || []).slice(-1)[0], lastO = (o.colors || []).slice(-1)[0];
  if (lastP && lastP !== lastO) return lastP === 'b' ? [p, o] : [o, p];
  return cmpPlayers(p, o) <= 0 ? [p, o] : [o, p]; // yuqori reytingli oq
}

// ---------------------------------------------------------------- Double Elimination
export function doubleElimination(ids) {
  const n = ids.length;
  if (n < 3) return [];
  let size = 4; while (size < n) size *= 2;
  const k = Math.log2(size);
  const order = seedOrder(size);
  const seed = (s) => (s <= n ? { t: 's', id: ids[s - 1] } : { t: 'dead' });
  const W = (key) => ({ t: 'w', key }), Lo = (key) => ({ t: 'l', key });
  const M = new Map();
  const add = (key, bracket, label, number, a, b) => M.set(key, { key, bracket, label, number, a, b });

  for (let r = 1; r <= k; r++) {
    for (let i = 0; i < size / 2 ** r; i++) {
      add(`W${r}-${i + 1}`, 'winners', `W${r}`, i + 1,
        r === 1 ? seed(order[2 * i]) : W(`W${r - 1}-${2 * i + 1}`),
        r === 1 ? seed(order[2 * i + 1]) : W(`W${r - 1}-${2 * i + 2}`));
    }
  }
  for (let m = 1; m <= k - 1; m++) {
    const c = size / 2 ** (m + 1);
    for (let j = 0; j < c; j++) {
      add(`L${2 * m - 1}-${j + 1}`, 'losers', `L${2 * m - 1}`, j + 1,
        m === 1 ? Lo(`W1-${2 * j + 1}`) : W(`L${2 * m - 2}-${2 * j + 1}`),
        m === 1 ? Lo(`W1-${2 * j + 2}`) : W(`L${2 * m - 2}-${2 * j + 2}`));
    }
    for (let j = 0; j < c; j++) {
      const wj = m % 2 === 0 ? j : c - 1 - j; // takroriy uchrashuvlarni kamaytirish uchun teskari tartib
      add(`L${2 * m}-${j + 1}`, 'losers', `L${2 * m}`, j + 1, W(`L${2 * m - 1}-${j + 1}`), Lo(`W${m + 1}-${wj + 1}`));
    }
  }
  add('GF', 'final', 'GF', 1, W(`W${k}-1`), W(`L${2 * (k - 1)}-1`));

  // BYE'larni hal qilish (qo'zg'almas nuqtagacha)
  const removed = new Map();
  const DEAD = { t: 'dead' };
  const res = (src) => {
    if (src.t === 's' || src.t === 'dead') return src;
    const st = removed.get(src.key);
    if (src.t === 'w') { if (!st) return src; return st.dead ? DEAD : res(st.pass); }
    return st ? DEAD : src; // yutqazuvchi: BYE/o'lik o'yinda yutqazuvchi yo'q
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const m of M.values()) {
      if (removed.has(m.key)) continue;
      const a = res(m.a), b = res(m.b);
      if (a.t === 'dead' && b.t === 'dead') { removed.set(m.key, { dead: true }); changed = true; }
      else if (a.t === 'dead') { removed.set(m.key, { pass: b }); changed = true; }
      else if (b.t === 'dead') { removed.set(m.key, { pass: a }); changed = true; }
    }
  }

  const live = [...M.values()].filter((m) => !removed.has(m.key)).map((m) => ({ ...m, ra: res(m.a), rb: res(m.b) }));
  const byKey = new Map(live.map((m) => [m.key, m]));
  const out = new Map(live.map((m) => [m.key, {
    key: m.key, bracket: m.bracket, label: m.label, number: m.number,
    a_id: m.ra.t === 's' ? m.ra.id : null, b_id: m.rb.t === 's' ? m.rb.id : null,
    next_key: null, next_slot: null, loser_next_key: null, loser_next_slot: null,
  }]));
  const depthMemo = new Map();
  const depth = (key) => {
    if (depthMemo.has(key)) return depthMemo.get(key);
    const m = byKey.get(key);
    const d = 1 + Math.max(0, ...[m.ra, m.rb].filter((s) => s.t === 'w' || s.t === 'l').map((s) => depth(s.key)));
    depthMemo.set(key, d); return d;
  };
  for (const m of live) {
    for (const [slot, src] of [['a', m.ra], ['b', m.rb]]) {
      if (src.t === 'w') { const o = out.get(src.key); o.next_key = m.key; o.next_slot = slot; }
      if (src.t === 'l') { const o = out.get(src.key); o.loser_next_key = m.key; o.loser_next_slot = slot; }
    }
  }
  const list = [...out.values()].map((o) => ({ ...o, round: depth(o.key) }));
  // Katta final: agar quyi setka g'olibi yutsa — qayta o'yin (GF2). Faqat shu holda o'ynaladi.
  const gf = list.find((o) => o.key === 'GF');
  if (gf) {
    gf.next_key = 'GF2'; gf.next_slot = null;
    list.push({ key: 'GF2', bracket: 'final', label: 'GF2', number: 2, round: gf.round + 1, a_id: null, b_id: null, next_key: null, next_slot: null, loser_next_key: null, loser_next_slot: null, conditional: true });
  }
  return list;
}

// ---------------------------------------------------------------- Vazn toifalari
// limits: [60,66,73] -> -60, -66, -73, +73
export function weightClasses(limits = []) {
  const ls = [...new Set(limits.map(Number).filter((x) => Number.isFinite(x) && x > 0))].sort((a, b) => a - b);
  if (!ls.length) return [];
  const out = ls.map((m, i) => ({ label: `-${m}`, min: i ? ls[i - 1] : 0, max: m }));
  out.push({ label: `+${ls[ls.length - 1]}`, min: ls[ls.length - 1], max: null });
  return out;
}
export const classOfWeight = (kg, classes) => (classes || []).find((c) => kg > c.min && (c.max === null || kg <= c.max)) || null;

// ---------------------------------------------------------------- Start guruhlari va yo'laklar
export function laneOrder(lanes) {
  const c = Math.ceil(lanes / 2); const out = [c];
  for (let d = 1; out.length < lanes; d++) { if (c + d <= lanes) out.push(c + d); if (out.length < lanes && c - d >= 1) out.push(c - d); }
  return out; // 8 yo'lak: 4,5,3,6,2,7,1,8
}

// entrants: [{id, seed_ms}] — seed_ms yo'q bo'lsa, ro'yxatdan o'tish tartibida oxiriga qo'yiladi.
// Sekin start guruhlari birinchi, eng tez guruh oxirgi; eng yaxshi natija markaziy yo'lakka.
export function buildHeats(entrants, { lanes = 8 } = {}) {
  const n = entrants.length;
  if (!n) return [];
  const heatCount = Math.ceil(n / lanes);
  const seeded = entrants.map((e, i) => ({ ...e, idx: i })).sort((a, b) => {
    const x = a.seed_ms ?? Infinity, y = b.seed_ms ?? Infinity;
    return x === y ? a.idx - b.idx : x - y;
  });
  const base = Math.floor(n / heatCount), extra = n % heatCount;
  const sizes = Array.from({ length: heatCount }, (_, i) => base + (i < extra ? 1 : 0)); // eng tez guruhlar to'liqroq
  const chunks = []; let p = 0;
  for (const s of sizes) { chunks.push(seeded.slice(p, p + s)); p += s; }
  const lo = laneOrder(lanes);
  return chunks.reverse().map((chunk, h) => ({
    number: h + 1,
    lanes: chunk.map((e, i) => ({ id: e.id, lane: lo[i], seed_ms: e.seed_ms ?? null })).sort((a, b) => a.lane - b.lane),
  }));
}

const okStatus = (r) => !r.status || r.status === 'ok';

// results: [{id, value, status?}] value: millisekund (kam yaxshi) yoki ball/masofa (ko'p yaxshi)
export function rankResults(results, { order = 'asc' } = {}) {
  const valid = results.filter((r) => okStatus(r) && Number.isFinite(Number(r.value)));
  const bad = results.filter((r) => !valid.includes(r));
  valid.sort((a, b) => (order === 'asc' ? Number(a.value) - Number(b.value) : Number(b.value) - Number(a.value)));
  const out = []; let rank = 0;
  valid.forEach((r, i) => { if (i === 0 || Number(r.value) !== Number(valid[i - 1].value)) rank = i + 1; out.push({ ...r, rank }); });
  for (const r of bad) out.push({ ...r, rank: null });
  return out;
}

// Finalga saralash: har bir guruhdan dastlabki `perHeat` + qolganlardan eng yaxshi `fastest` ta
export function qualifyForFinal(heats, { perHeat = 2, fastest = 2, order = 'asc' } = {}) {
  const direct = new Set(); const rest = [];
  for (const h of heats) {
    const ranked = rankResults(h.results, { order }).filter((r) => r.rank !== null);
    ranked.forEach((r) => { if (r.rank <= perHeat) direct.add(r.id); else rest.push(r); });
  }
  const extra = rankResults(rest.map((r) => ({ id: r.id, value: r.value })), { order }).filter((r) => r.rank !== null && r.rank <= fastest);
  return [...direct, ...extra.map((r) => r.id)];
}

// ---------------------------------------------------------------- Baholash sportlari
// panel: {scores:[...], difficulty, penalty}; dropExtremes: eng yuqori va eng past ball tashlanadi (kamida 5 hakam bo'lsa)
export function scoreJudged({ scores = [], difficulty = 0, penalty = 0 }, { dropExtremes = true } = {}) {
  const s = scores.map(Number);
  if (!s.length || s.some((x) => !Number.isFinite(x) || x < 0)) return { ok: false, error: 'invalid_scores' };
  let kept = [...s].sort((a, b) => a - b);
  if (dropExtremes && kept.length >= 5) kept = kept.slice(1, -1);
  const mean = kept.reduce((a, b) => a + b, 0) / kept.length;
  const total = Math.round((mean + Number(difficulty || 0) - Number(penalty || 0)) * 1000) / 1000;
  return { ok: true, total, kept: kept.length, dropped: s.length - kept.length };
}

// Deterministik aralashtirish (urug' bo'yicha) — chiqish tartibi uchun
export function seededShuffle(items, seedStr) {
  let h = 1779033703 ^ String(seedStr).length;
  for (let i = 0; i < String(seedStr).length; i++) { h = Math.imul(h ^ String(seedStr).charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  const rnd = () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------------------------------------------------------------- Hakam: manfaatlar to'qnashuvi
// apps: arizalar; members: team_members (faol). Natija: Map(userId -> Set(applicationId))
export function buildInvolvement(apps, members = []) {
  const m = new Map();
  const add = (u, a) => { if (!m.has(u)) m.set(u, new Set()); m.get(u).add(a); };
  for (const a of apps) {
    add(a.applicant_id, a.id);
    for (const t of members) if (a.team_id && t.team_id === a.team_id) add(t.user_id, a.id);
  }
  return m;
}
export const hasConflictOfInterest = (refId, match, involvement) => {
  const set = involvement.get(refId);
  return !!set && ((match.a_id && set.has(match.a_id)) || (match.b_id && set.has(match.b_id)));
};
