import test from 'node:test';
import assert from 'node:assert/strict';
import { computeScore, decideWinner, computeStandings, roundRobin, knockoutBracket, seedOrder, buildSlots, assignSlots, findConflicts, splitGroups } from '../src/lib/tournament.js';

test('computeScore: sport turlari', () => {
  assert.deepEqual(computeScore('football', { a: 2, b: 1 }), { ok: true, a: 2, b: 1 });
  assert.deepEqual(computeScore('volleyball', { sets: [[25, 20], [20, 25], [25, 22]] }), { ok: true, a: 2, b: 1 });
  assert.equal(computeScore('volleyball', { sets: [[25, 25]] }).ok, false);
  assert.deepEqual(computeScore('basketball', { quarters: [[20, 10], [15, 20], [10, 10], [12, 11]] }), { ok: true, a: 57, b: 51 });
  assert.deepEqual(computeScore('chess', { result: 'draw' }), { ok: true, a: 0.5, b: 0.5 });
  assert.equal(computeScore('football', { a: -1, b: 0 }).ok, false);
  assert.equal(computeScore('chess', { result: 'x' }).ok, false);
});

test('decideWinner: pley-offda durang bo\'lmaydi', () => {
  assert.equal(decideWinner(2, 1, { allowDraw: false }), 'a');
  assert.equal(decideWinner(1, 1, { allowDraw: true }), null);
  assert.equal(decideWinner(1, 1, { allowDraw: false }), undefined);
  assert.equal(decideWinner(1, 1, { allowDraw: false, details: { winner: 'b' } }), 'b');
});

test('roundRobin: har kim har kim bilan bir marta, bir turda bir marta', () => {
  for (const n of [4, 5, 6, 7]) {
    const ids = Array.from({ length: n }, (_, i) => `t${i}`);
    const rounds = roundRobin(ids);
    const seen = new Set();
    for (const r of rounds) {
      const inRound = new Set();
      for (const [a, b] of r) {
        assert.ok(!inRound.has(a) && !inRound.has(b));
        inRound.add(a); inRound.add(b);
        seen.add([a, b].sort().join('|'));
      }
    }
    assert.equal(seen.size, n * (n - 1) / 2);
  }
});

test('seedOrder va knockoutBracket (bye bilan)', () => {
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const m = knockoutBracket(ids);
  // 6 ishtirokchi => 8 setka, 2 bye. 1-bosqichda 2 o'yin, 2-bosqichda 2, finalda 1
  assert.equal(m.filter((x) => x.round === 1).length, 2);
  assert.equal(m.filter((x) => x.round === 2).length, 2);
  assert.equal(m.filter((x) => x.round === 3).length, 1);
  // bye olgan top-seedlar (a, b) 2-bosqichga tayyor kiradi
  const r2 = m.filter((x) => x.round === 2);
  assert.ok(r2.some((x) => x.a_id === 'a' || x.b_id === 'a'));
  assert.ok(r2.some((x) => x.a_id === 'b' || x.b_id === 'b'));
  assert.equal(knockoutBracket(['x']).length, 0);
  assert.equal(knockoutBracket(['x', 'y']).length, 1);
});

test('computeStandings: ochko, tay-breyk va o\'zaro uchrashuv', () => {
  const ents = ['A', 'B', 'C'].map((n) => ({ id: n, name: n }));
  const mk = (a, b, sa, sb) => ({ a_id: a, b_id: b, score_a: sa, score_b: sb, status: 'completed', stage: 'league' });
  // Hammasi 3 ochko; o'zaro: A>B, B>C, C>A, hammasi 1-0
  let t = computeStandings(ents, [mk('A', 'B', 1, 0), mk('B', 'C', 1, 0), mk('C', 'A', 1, 0)]);
  assert.equal(t.length, 3); assert.ok(t.every((r) => r.points === 3));
  // A ikki g'alaba, B bitta
  t = computeStandings(ents, [mk('A', 'B', 2, 0), mk('A', 'C', 1, 0), mk('B', 'C', 3, 0)]);
  assert.deepEqual(t.map((r) => r.id), ['A', 'B', 'C']);
  assert.equal(t[0].points, 6); assert.equal(t[0].diff, 3);
  // ochko teng bo'lsa: o'zaro uchrashuv (h2h) diffdan oldin turganda A birinchi, diff oldin bo'lsa B
  const e4 = ['A', 'B', 'C', 'D'].map((n) => ({ id: n, name: n }));
  const ms = [mk('A', 'B', 1, 0), mk('B', 'C', 5, 0), mk('A', 'C', 0, 0), mk('B', 'D', 0, 0)];
  assert.equal(computeStandings(e4, ms, { tiebreak: ['points', 'h2h', 'diff'] })[0].id, 'A');
  assert.equal(computeStandings(e4, ms, { tiebreak: ['points', 'diff', 'h2h'] })[0].id, 'B');
  // durang: futbol 1 ochko, shaxmat 0.5
  const c = computeStandings(ents.slice(0, 2), [mk('A', 'B', 1, 1)], { points: { win: 1, draw: 0.5, loss: 0 } });
  assert.equal(c[0].points, 0.5);
  // bajarilmagan o'yinlar hisobga olinmaydi
  const d = computeStandings(ents.slice(0, 2), [{ ...mk('A', 'B', 3, 0), status: 'scheduled' }]);
  assert.ok(d.every((r) => r.played === 0));
});

test('buildSlots va assignSlots: to\'qnashuvsiz, dam olish va hakam', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const rounds = roundRobin(ids);
  const defs = rounds.flatMap((pairs, r) => pairs.map(([a, b], i) => ({ key: `${r}-${i}`, round: r + 1, a_id: a, b_id: b })));
  const slots = buildSlots({ start_date: '2026-06-01', days: [1, 3, 5], times: ['10:00', '12:00'], fields: 2, count: 40 });
  assert.ok(slots.length >= 40);
  const out = assignSlots(defs, slots, { durationMin: 60, restMinutes: 60, referees: ['r1', 'r2'] });
  assert.equal(out.length, defs.length);
  assert.ok(out.every((m) => m.start_at && m.referee_id));
  const asMatches = out.map((m, i) => ({ ...m, id: String(i), status: 'scheduled' }));
  assert.deepEqual(findConflicts(asMatches, { durationMin: 60, restMinutes: 60 }), []);
  // hakam ham ikki joyda emas (bir xil slotda ikki o'yin bo'lsa turli hakamlar)
  const bySlot = new Map();
  for (const m of out) { const k = m.start_at; bySlot.set(k, [...(bySlot.get(k) || []), m.referee_id]); }
  for (const refs of bySlot.values()) assert.equal(new Set(refs).size, refs.length);
});

test('findConflicts: ishtirokchi, hakam va maydon to\'qnashuvini topadi', () => {
  const t = '2026-06-01T05:00:00.000Z';
  const ms = [
    { id: '1', a_id: 'a', b_id: 'b', start_at: t, referee_id: 'r', field: '1', status: 'scheduled' },
    { id: '2', a_id: 'a', b_id: 'c', start_at: t, referee_id: 'r', field: '1', status: 'scheduled' },
  ];
  const types = findConflicts(ms).map((c) => c.type).sort();
  assert.deepEqual(types, ['entrant', 'field', 'referee']);
});

test('knockout: ketma-ket bosqichlar', () => {
  const m = knockoutBracket(['a', 'b', 'c', 'd']);
  const slots = buildSlots({ start_date: '2026-06-01', times: ['10:00', '12:00'], fields: 2, count: 20 });
  const out = assignSlots(m, slots, { durationMin: 60, restMinutes: 30, sequentialRounds: true });
  const r1End = Math.max(...out.filter((x) => x.round === 1).map((x) => new Date(x.start_at).getTime())) + 3600000;
  const fin = out.find((x) => x.round === 2);
  assert.ok(new Date(fin.start_at).getTime() >= r1End + 1800000);
});

test('splitGroups: teng taqsimlash', () => {
  const g = splitGroups(['1', '2', '3', '4', '5', '6', '7', '8'], 2);
  assert.equal(g[0].length, 4); assert.equal(g[1].length, 4);
  assert.deepEqual(g[0], ['1', '4', '5', '8']);
});
