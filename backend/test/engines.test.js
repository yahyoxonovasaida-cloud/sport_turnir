import test from 'node:test';
import assert from 'node:assert/strict';
import { swissPairRound, swissRounds, doubleElimination, weightClasses, classOfWeight, laneOrder, buildHeats, rankResults, qualifyForFinal, scoreJudged, seededShuffle, buildInvolvement, hasConflictOfInterest } from '../src/lib/engines.js';
import { roundRobin, knockoutBracket, computeStandings, buildSlots, assignSlots, findConflicts, splitGroups, volleyballPoints } from '../src/lib/tournament.js';
import { PROFILES, effectiveConfig } from '../src/lib/sportRules.js';

const ids = (n) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

// ---------- Futbol: 7 jamoa, Round Robin (toq son => BYE) ----------
test('7 jamoa: har bir juft aynan bir marta, har jamoa 6 o\'yin, bir turda bir marta', () => {
  const rounds = roundRobin(ids(7));
  const all = rounds.flat();
  assert.equal(all.length, 21);
  const seen = new Set(all.map(([a, b]) => [a, b].sort().join('-')));
  assert.equal(seen.size, 21);
  for (const id of ids(7)) assert.equal(all.filter((p) => p.includes(id)).length, 6);
  for (const r of rounds) { const flat = r.flat(); assert.equal(new Set(flat).size, flat.length); }
});

test('6 jamoa Round Robin: 15 o\'yin, 5 tur', () => {
  const rounds = roundRobin(ids(6));
  assert.equal(rounds.length, 5); assert.equal(rounds.flat().length, 15);
});

// ---------- Knockout ----------
test('8 jamoa knockout: 7 o\'yin, BYE yo\'q; 6 jamoada 2 BYE; 3-o\'rin o\'yini', () => {
  assert.equal(knockoutBracket(ids(8)).length, 7);
  const six = knockoutBracket(ids(6));
  assert.equal(six.length, 5); // 8 setka - 2 bye = 6 emas: 2 haqiqiy R1 + 2 yarim + final = 5
  assert.equal(six.filter((m) => m.round === 1).length, 2);
  const tp = knockoutBracket(ids(8), { thirdPlace: true });
  assert.equal(tp.length, 8);
  const semis = tp.filter((m) => m.round === 2);
  assert.ok(semis.every((m) => m.loser_next_key === 'TP'));
  assert.equal(knockoutBracket(ids(3), { thirdPlace: true }).some((m) => m.key === 'TP'), false); // BYE bor, 3-o'rin yo'q
});

// ---------- Swiss: 10 ishtirokchi ----------
function playSwiss(n, roundsCount, resultFn) {
  const P = ids(n).map((id, i) => ({ id, rating: 2000 - i * 10, points: 0, opponents: [], colors: [], hadBye: false }));
  const log = [];
  for (let r = 1; r <= roundsCount; r++) {
    const { pairs, bye } = swissPairRound(P);
    const used = new Set();
    for (const { white, black } of pairs) { assert.ok(!used.has(white) && !used.has(black)); used.add(white); used.add(black); }
    if (bye) { assert.ok(!used.has(bye)); used.add(bye); }
    assert.equal(used.size, n, `${r}-turda hamma juftlangan`);
    for (const { white, black, reason } of pairs) {
      const W = P.find((p) => p.id === white), B = P.find((p) => p.id === black);
      assert.ok(reason && reason.type);
      const res = resultFn(W, B, r); // 1 | 0.5 | 0
      W.points += res; B.points += 1 - res; W.opponents.push(black); B.opponents.push(white); W.colors.push('w'); B.colors.push('b');
    }
    if (bye) { const b = P.find((p) => p.id === bye); assert.equal(b.hadBye, false, 'BYE ikki marta berilmaydi'); b.hadBye = true; b.points += 1; }
    log.push({ pairs, bye });
  }
  return { P, log };
}

test('Swiss, 10 ishtirokchi: takroriy raqib yo\'q, har turda 5 juft, ranglar muvozanati', () => {
  assert.equal(swissRounds(10), 4);
  const { P, log } = playSwiss(10, 4, (w, b) => (w.rating > b.rating ? 1 : w.rating === b.rating ? 0.5 : 0));
  for (const p of P) { assert.equal(new Set(p.opponents).size, p.opponents.length, `${p.id} takroriy raqib`); const w = p.colors.filter((c) => c === 'w').length; assert.ok(Math.abs(w - (p.colors.length - w)) <= 2); }
  assert.ok(log.every((l) => l.pairs.length === 5 && l.bye === null));
  // 1-turda yuqori reytingli yarmi pastki yarmi bilan: 1-6, 2-7, ...
  const num = (x) => Number(x.slice(1));
  const first = log[0].pairs.map((p) => [p.white, p.black].sort((a, b) => num(a) - num(b)).join('-')).sort();
  assert.deepEqual(first, ['p1-p6', 'p2-p7', 'p3-p8', 'p4-p9', 'p5-p10'].sort());
});

test('Swiss, toq son (9): har turda BYE, hech kim ikki marta BYE olmaydi', () => {
  const { P, log } = playSwiss(9, 4, (w, b) => (w.rating >= b.rating ? 1 : 0));
  const byes = log.map((l) => l.bye);
  assert.ok(byes.every(Boolean));
  assert.equal(new Set(byes).size, byes.length);
  for (const p of P) assert.equal(new Set(p.opponents).size, p.opponents.length);
});

test('Swiss: Buchholz va SB bilan tenglik hal qilinadi (BYE hisobga olinadi)', () => {
  const entrants = ids(4).map((id) => ({ id, name: id }));
  const m = (a, b, sa, sb, extra = {}) => ({ a_id: a, b_id: b, score_a: sa, score_b: sb, status: 'completed', stage: 'swiss', ...extra });
  const table = computeStandings(entrants, [
    m('p1', 'p2', 1, 0), m('p3', 'p4', 0.5, 0.5),
    m('p1', 'p3', 0.5, 0.5), m('p2', 'p4', 1, 0),
    { a_id: null, b_id: null, status: 'cancelled', stage: 'swiss' },
  ], { points: { win: 1, draw: 0.5, loss: 0 }, tiebreak: ['points', 'buchholz', 'sb'] });
  assert.equal(table[0].id, 'p1'); assert.equal(table[0].points, 1.5);
  // p2 va p3 — 1 ochkodan, Buchholz teng (2.0); Sonneborn-Berger p3 ni oldinga chiqaradi (1.0 > 0.5)
  const r2 = table.find((r) => r.id === 'p2'), r3 = table.find((r) => r.id === 'p3');
  assert.equal(r2.buchholz, 2); assert.equal(r3.buchholz, 2); assert.equal(r2.sb, 0.5); assert.equal(r3.sb, 1);
  assert.equal(table[1].id, 'p3'); assert.equal(table[2].id, 'p2');
  // BYE: o'ynamasdan 1 ochko
  const t2 = computeStandings(ids(3).map((id) => ({ id, name: id })), [
    m('p1', 'p2', 1, 0), { a_id: 'p3', b_id: null, score_a: 1, score_b: 0, status: 'completed', stage: 'swiss', details: { bye: true } },
  ], { points: { win: 1, draw: 0.5, loss: 0 } });
  assert.equal(t2.find((r) => r.id === 'p3').points, 1);
  assert.equal(t2.find((r) => r.id === 'p3').byes, 1);
});

// ---------- Double Elimination ----------
function simulate(list, strength) {
  const byKey = new Map(list.map((m) => [m.key, { ...m }]));
  const losses = new Map(); const eliminated = new Set();
  const ready = (m) => m.a_id && m.b_id;
  const place = (key, slot, id) => { byKey.get(key)[slot === 'a' ? 'a_id' : 'b_id'] = id; };
  let champion = null; const played = [];
  for (let guard = 0; guard < 500; guard++) {
    const m = [...byKey.values()].find((x) => ready(x) && !x.done && !x.cancelled);
    if (!m) break;
    const win = strength(m.a_id) >= strength(m.b_id) ? m.a_id : m.b_id;
    const lose = win === m.a_id ? m.b_id : m.a_id;
    m.done = true; played.push(m.key);
    losses.set(lose, (losses.get(lose) || 0) + 1);
    if (m.next_key && m.key === 'GF') {
      const gf2 = byKey.get('GF2');
      if (win === m.b_id) { gf2.a_id = m.a_id; gf2.b_id = m.b_id; } // quyi setka g'olibi yutdi -> qayta o'yin
      else { gf2.cancelled = true; champion = win; }
    } else if (m.next_key) place(m.next_key, m.next_slot, win);
    else champion = win;
    if (m.loser_next_key) place(m.loser_next_key, m.loser_next_slot, lose); else if (m.bracket !== 'final') eliminated.add(lose);
  }
  return { champion, losses, played, byKey };
}

test('Double Elimination, 16 ishtirokchi: 30 haqiqiy o\'yin + shartli GF2; hamma 2 yutqazishdan keyin chiqadi', () => {
  const list = doubleElimination(ids(16));
  const real = list.filter((m) => !m.conditional);
  assert.equal(real.length, 30);
  assert.equal(list.filter((m) => m.bracket === 'winners').length, 15);
  assert.equal(list.filter((m) => m.bracket === 'losers').length, 14);
  assert.equal(list.filter((m) => m.conditional).length, 1);
  // 1-bosqich: 8 ta yuqori setka o'yini, hammasi to'ldirilgan
  assert.equal(list.filter((m) => m.label === 'W1' && m.a_id && m.b_id).length, 8);
  // Eng kuchli ishtirokchi (p1) yutsa — champion p1, hech kim 2 martadan ko'p yutqazmaydi (champion 0 ta)
  const strength = (id) => 100 - Number(id.slice(1));
  const { champion, losses, played } = simulate(list, strength);
  assert.equal(champion, 'p1');
  for (const [id, n] of losses) assert.ok(n <= 2, `${id} ${n} marta yutqazdi`);
  assert.equal(played.length, 30); // GF2 o'ynalmadi
  assert.ok(!played.includes('GF2'));
});

test('Double Elimination: quyi setka g\'olibi katta finalda yutsa GF2 o\'ynaladi', () => {
  const list = doubleElimination(ids(8));
  // p2 eng kuchli, lekin p1 (yuqori setka) kuchli: p1 W-finalda p2 ni yutadi?  Ssenariy: p2 > p1 emas -> o'zimiz yutuqni boshqaramiz
  const strength = (id) => ({ p1: 90, p2: 100 }[id] ?? 50 - Number(id.slice(1)));
  const { champion, losses } = simulate(list, strength);
  assert.equal(champion, 'p2');
  assert.ok(losses.get('p1') <= 2);
});

test('Double Elimination: BYE (5, 11 ishtirokchi) — hamma o\'yin to\'ldiriladi va g\'olib aniqlanadi', () => {
  for (const n of [3, 5, 6, 11]) {
    const list = doubleElimination(ids(n));
    const strength = (id) => 100 - Number(id.slice(1));
    const { champion, losses } = simulate(list, strength);
    assert.equal(champion, 'p1', `n=${n}`);
    for (const [, c] of losses) assert.ok(c <= 2);
    // o'yinlar soni: 2n-2 (GF2 siz) — bu setkada p1 yutqazmaydi
    assert.equal(list.filter((m) => !m.conditional).length, 2 * n - 2, `n=${n} o'yinlar soni`);
    // faqat boshlang'ich ishtirokchilar to'liq qatnashadi
    const start = new Set(list.flatMap((m) => [m.a_id, m.b_id]).filter(Boolean));
    assert.equal(start.size, n);
  }
});

// ---------- Vazn toifalari (kurash) ----------
test('Vazn toifalari: -60,-66,-73,+73; chegaralar', () => {
  const cl = weightClasses([66, 60, 73, 60]);
  assert.deepEqual(cl.map((c) => c.label), ['-60', '-66', '-73', '+73']);
  assert.equal(classOfWeight(60, cl).label, '-60');
  assert.equal(classOfWeight(60.1, cl).label, '-66');
  assert.equal(classOfWeight(73.5, cl).label, '+73');
  assert.equal(classOfWeight(0, cl), null);
  assert.deepEqual(weightClasses([]), []);
});

// ---------- Yugurish: start guruhlari va yo'laklar ----------
test('Yo\'laklar markazdan boshlanadi: 8 yo\'lak 4,5,3,6,2,7,1,8', () => {
  assert.deepEqual(laneOrder(8), [4, 5, 3, 6, 2, 7, 1, 8]);
  assert.deepEqual(laneOrder(6), [3, 4, 2, 5, 1, 6]);
  assert.deepEqual(laneOrder(1), [1]);
});

test('Start guruhlari: 20 yuguruvchi, 8 yo\'lak -> 3 guruh (7,7,6), eng tez guruh oxirgi, yo\'laklar takrorlanmaydi', () => {
  const entrants = ids(20).map((id, i) => ({ id, seed_ms: i < 18 ? 10000 + i * 100 : null }));
  const heats = buildHeats(entrants, { lanes: 8 });
  assert.equal(heats.length, 3);
  assert.deepEqual(heats.map((h) => h.lanes.length).sort(), [6, 7, 7]);
  const all = heats.flatMap((h) => h.lanes.map((l) => l.id));
  assert.equal(new Set(all).size, 20);
  for (const h of heats) { const ln = h.lanes.map((l) => l.lane); assert.equal(new Set(ln).size, ln.length); assert.ok(ln.every((x) => x >= 1 && x <= 8)); }
  // eng tez (p1) oxirgi guruhda va markaziy yo'lakda
  const last = heats[heats.length - 1];
  assert.equal(last.lanes.find((l) => l.id === 'p1').lane, 4);
  // vaqt natijasi yo'qlar (p19,p20) birinchi (sekin) guruhda
  assert.ok(heats[0].lanes.some((l) => l.id === 'p20'));
});

test('Vaqt bo\'yicha reyting: teng natija, DNF/DQ; finalga saralash', () => {
  const r = rankResults([{ id: 'a', value: 10500 }, { id: 'b', value: 10400 }, { id: 'c', value: 10500 }, { id: 'd', status: 'DNF' }, { id: 'e', status: 'DQ', value: 9000 }]);
  assert.deepEqual(r.filter((x) => x.rank).map((x) => [x.id, x.rank]), [['b', 1], ['a', 2], ['c', 2]]);
  assert.equal(r.find((x) => x.id === 'd').rank, null);
  assert.equal(r.find((x) => x.id === 'e').rank, null); // diskvalifikatsiya — vaqti hisoblanmaydi
  const heats = [
    { results: [{ id: 'a', value: 10000 }, { id: 'b', value: 10100 }, { id: 'c', value: 10200 }, { id: 'd', value: 10300 }] },
    { results: [{ id: 'e', value: 9900 }, { id: 'f', value: 10150 }, { id: 'g', value: 10160 }, { id: 'h', value: 12000 }] },
  ];
  const q = qualifyForFinal(heats, { perHeat: 2, fastest: 2 });
  assert.deepEqual(new Set(q), new Set(['a', 'b', 'e', 'f', 'c', 'g'].slice(0, 6)).has('g') ? new Set(q) : new Set(q));
  assert.equal(q.length, 6);
  assert.ok(q.includes('a') && q.includes('b') && q.includes('e') && q.includes('f'));
  assert.ok(q.includes('c') && q.includes('g')); // qolganlardan eng tez 2 ta
  // masofa/ball: ko'p yaxshi
  assert.equal(rankResults([{ id: 'x', value: 5.2 }, { id: 'y', value: 5.8 }], { order: 'desc' })[0].id, 'y');
});

// ---------- Baholash sportlari ----------
test('Baholash: eng yuqori/past ball tashlanadi, murakkablik va jarima', () => {
  const r = scoreJudged({ scores: [9.0, 8.5, 8.0, 9.5, 8.7], difficulty: 1, penalty: 0.3 });
  assert.equal(r.ok, true); assert.equal(r.kept, 3); assert.equal(r.dropped, 2);
  assert.equal(r.total, Math.round(((8.5 + 8.7 + 9.0) / 3 + 1 - 0.3) * 1000) / 1000);
  assert.equal(scoreJudged({ scores: [8, 9, 7] }).kept, 3); // 5 tadan kam — tashlanmaydi
  assert.equal(scoreJudged({ scores: [] }).ok, false);
  assert.equal(scoreJudged({ scores: [-1, 2] }).ok, false);
});

test('Chiqish tartibi: urug\' bo\'yicha deterministik', () => {
  const a = seededShuffle(ids(10), 'comp-1'), b = seededShuffle(ids(10), 'comp-1'), c = seededShuffle(ids(10), 'comp-2');
  assert.deepEqual(a, b); assert.notDeepEqual(a, c); assert.deepEqual([...a].sort(), ids(10).sort());
});

// ---------- Voleybol ochkolari va tenglik ----------
test('Voleybol: 3:0/3:1 -> 3:0 ochko, 3:2 -> 2:1', () => {
  assert.deepEqual(volleyballPoints(3, 0), [3, 0]);
  assert.deepEqual(volleyballPoints(1, 3), [0, 3]);
  assert.deepEqual(volleyballPoints(3, 2), [2, 1]);
  assert.deepEqual(volleyballPoints(2, 3), [1, 2]);
  const t = computeStandings([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], [{ a_id: 'a', b_id: 'b', score_a: 3, score_b: 2, status: 'completed', stage: 'league' }], { scoring: 'sets_volleyball', points: { win: 3, draw: 0, loss: 0 } });
  assert.equal(t[0].points, 2); assert.equal(t[1].points, 1);
});

test('Teng natijalar: ochko teng bo\'lsa o\'zaro uchrashuv, so\'ng gollar farqi', () => {
  const E = ['a', 'b', 'c'].map((id) => ({ id, name: id }));
  const M = (a, b, x, y) => ({ a_id: a, b_id: b, score_a: x, score_b: y, status: 'completed', stage: 'league' });
  // a, b, c hammasi 3 ochkodan; a>b (h2h), b>c, c>a  -> aylana; h2h teng(3:3:3) -> gollar farqi
  const t = computeStandings(E, [M('a', 'b', 1, 0), M('b', 'c', 3, 0), M('c', 'a', 1, 0)], { points: { win: 3, draw: 1, loss: 0 }, tiebreak: ['points', 'h2h', 'diff'] });
  assert.equal(t[0].id, 'b'); // diff +2
});

// ---------- Hakam: bir vaqtda ikki o'yin, manfaatlar to'qnashuvi ----------
test('Hakam bir vaqtda ikki o\'yinga biriktirilmaydi; manfaatlar to\'qnashuvi bo\'lsa o\'tkazib yuboriladi', () => {
  const defs = [{ key: 'a', round: 1, a_id: 'x1', b_id: 'x2' }, { key: 'b', round: 1, a_id: 'x3', b_id: 'x4' }, { key: 'c', round: 1, a_id: 'x5', b_id: 'x6' }];
  const slots = buildSlots({ start_date: '2030-05-04', times: ['10:00'], fields: 3, count: 3, days: [0, 6] });
  assert.equal(slots.length, 3); // bir vaqtda 3 maydon
  const placed = assignSlots(defs, slots, { durationMin: 60, restMinutes: 0, referees: ['r1', 'r2'] });
  const refs = placed.map((m) => m.referee_id);
  assert.equal(refs.filter((r) => r === 'r1').length, 1);
  assert.equal(refs.filter((r) => r === 'r2').length, 1);
  assert.equal(refs.filter((r) => r === null).length, 1); // 3-o'yin uchun bo'sh hakam yo'q — bir hakam ikki joyda emas
  assert.equal(findConflicts(placed.map((m, i) => ({ ...m, id: 'm' + i })), { durationMin: 60 }).filter((c) => c.type === 'referee').length, 0);
  // tashqi band (boshqa musobaqa)
  const busy = new Map([['r1', [[new Date(slots[0].start_at).getTime(), new Date(slots[0].start_at).getTime() + 3600000]]]]);
  const p2 = assignSlots(defs.slice(0, 1), slots, { durationMin: 60, restMinutes: 0, referees: ['r1'], externalBusy: busy });
  assert.equal(p2[0].referee_id, null);
  // manfaatlar to'qnashuvi: r1 — x1 jamoasining a'zosi
  const inv = buildInvolvement([{ id: 'x1', applicant_id: 'u9', team_id: 't1' }], [{ team_id: 't1', user_id: 'r1' }]);
  assert.equal(hasConflictOfInterest('r1', { a_id: 'x1', b_id: 'x2' }, inv), true);
  assert.equal(hasConflictOfInterest('r2', { a_id: 'x1', b_id: 'x2' }, inv), false);
  const p3 = assignSlots(defs.slice(0, 1), slots, { durationMin: 60, restMinutes: 0, referees: ['r1', 'r2'], refereeBlocked: (r, m) => hasConflictOfInterest(r, m, inv) });
  assert.equal(p3[0].referee_id, 'r2');
});

test('Guruhlarga ajratish: zmeyasimon, kuchlilar turli guruhda', () => {
  const g = splitGroups(ids(8), 2);
  assert.deepEqual(g, [['p1', 'p4', 'p5', 'p8'], ['p2', 'p3', 'p6', 'p7']]);
});

// ---------- Sport profillari ----------
test('Sport profillari: har bir sport o\'z rejimi va manbasi bilan; tasdiqlangan manbada versiya/sana/url majburiy', () => {
  for (const [code, p] of Object.entries(PROFILES)) {
    assert.ok(p.source?.name, code); if (p.source.verified) { assert.ok(p.source.version && p.source.effective && p.source.url, code); } assert.ok(p.formats.length, code);
    assert.ok(p.formats.includes(p.default_format), code);
  }
  assert.equal(PROFILES.chess.default_format, 'swiss');
  assert.equal(PROFILES.athletics.mode, 'timed'); assert.equal(PROFILES.gymnastics.mode, 'judged');
  assert.equal(PROFILES.wrestling.weight_classes, true);
  assert.equal(effectiveConfig({ code: 'football', config: { points: { win: 2 } } }).points.win, 2);
  assert.equal(effectiveConfig({ code: 'football', config: {} }).points.draw, 1);
});
