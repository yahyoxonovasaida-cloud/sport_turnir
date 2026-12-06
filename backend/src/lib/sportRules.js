// Sport turlari qoida profillari — hisoblash va musobaqa mexanizmiga ta'sir qiluvchi KONFIGURATSIYALAR.
// DIQQAT (halollik): `source.name` — tegishli xalqaro federatsiya hujjati nomi. `version` va `effective` maydonlari
// bu yerda ataylab bo'sh: ularni Bosh hakam rasmiy hujjatdan tekshirib, musobaqa nizomida (rules.source_*) kiritadi.
// `verified:false` — "manba nomi ko'rsatilgan, versiyasi tasdiqlanmagan" degani. Qiymatlar (ochko, davomiylik) — standart
// boshlang'ich qiymatlar; musobaqa nizomi ularni o'zgartira oladi.

const src = (name) => ({ name, version: null, effective: null, url: null, verified: false });
// Rasmiy federatsiya saytidan nashr va kuchga kirish sanasi tekshirilgan manba (tekshirilgan sana: checked)
const ver = (name, version, effective, url) => ({ name, version, effective, url, verified: true, checked: '2026-12-06' });

export const FORMATS_VERSUS = ['league', 'knockout', 'double_elimination', 'swiss', 'group_playoff'];

export const PROFILES = {
  football: { category: 'team', mode: 'versus', entry: 'team', formats: ['league', 'knockout', 'group_playoff', 'double_elimination'], default_format: 'group_playoff',
    points: { win: 3, draw: 1, loss: 0 }, draws: true, scoring: 'goals', tiebreak: ['points', 'h2h', 'diff', 'for'], match_minutes: 90,
    periods: { count: 2, minutes: 45 }, extra_time: true, penalties: true, tech_score: [3, 0], roster: { min: 11, max: 25 },
    sanctions: ['warning', 'yellow', 'red'], source: ver('IFAB Laws of the Game', '2026/27', '2026-07-01', 'https://www.theifab.com/') },
  minifootball: { category: 'team', mode: 'versus', entry: 'team', formats: ['league', 'knockout', 'group_playoff'], default_format: 'league',
    points: { win: 3, draw: 1, loss: 0 }, draws: true, scoring: 'goals', tiebreak: ['points', 'h2h', 'diff', 'for'], match_minutes: 40,
    periods: { count: 2, minutes: 20 }, extra_time: false, penalties: true, tech_score: [3, 0], roster: { min: 5, max: 14 },
    sanctions: ['warning', 'yellow', 'red'], source: src('Mahalliy nizom (federatsiya hujjati bosh hakam tomonidan kiritiladi)') },
  basketball: { category: 'team', mode: 'versus', entry: 'team', formats: ['league', 'knockout', 'group_playoff', 'double_elimination'], default_format: 'league',
    points: { win: 2, draw: 0, loss: 1 }, draws: false, scoring: 'quarters', tiebreak: ['points', 'h2h', 'diff', 'for'], match_minutes: 40,
    periods: { count: 4, minutes: 10 }, extra_time: true, penalties: false, tech_score: [20, 0], roster: { min: 5, max: 12 },
    sanctions: ['personal_foul', 'technical_foul', 'disqualifying_foul'], source: ver('FIBA Official Basketball Rules', '2024 (v1.0)', '2024-10-01', 'https://refereeing.fiba.basketball/en/rules') },
  volleyball: { category: 'team', mode: 'versus', entry: 'team', formats: ['league', 'knockout', 'group_playoff', 'double_elimination'], default_format: 'league',
    points: { win: 3, draw: 0, loss: 0 }, draws: false, scoring: 'sets_volleyball', tiebreak: ['points', 'wins', 'h2h', 'diff'], match_minutes: 90,
    periods: { count: 5, minutes: null }, extra_time: false, penalties: false, tech_score: [3, 0], roster: { min: 6, max: 14 },
    sanctions: ['warning', 'penalty', 'expulsion', 'disqualification'], source: ver('FIVB Official Volleyball Rules', '2025-2028', '2025-01-01', 'https://www.fivb.com/volleyball/the-game/official-volleyball-rules/') },
  handball: { category: 'team', mode: 'versus', entry: 'team', formats: ['league', 'knockout', 'group_playoff'], default_format: 'league',
    points: { win: 2, draw: 1, loss: 0 }, draws: true, scoring: 'goals', tiebreak: ['points', 'h2h', 'diff', 'for'], match_minutes: 60,
    periods: { count: 2, minutes: 30 }, extra_time: true, penalties: true, tech_score: [10, 0], roster: { min: 7, max: 16 },
    sanctions: ['warning', 'two_minutes', 'disqualification'], source: src('IHF Rules of the Game') },

  chess: { category: 'duel', mode: 'versus', entry: 'individual', formats: ['swiss', 'league', 'knockout', 'double_elimination'], default_format: 'swiss',
    points: { win: 1, draw: 0.5, loss: 0 }, draws: true, scoring: 'chess', tiebreak: ['points', 'h2h', 'buchholz', 'sb'], match_minutes: 90,
    periods: null, extra_time: false, penalties: false, tech_score: [1, 0], rating: true, colors: true,
    sanctions: ['warning', 'time_penalty', 'forfeit'], source: ver('FIDE Laws of Chess (+ Swiss System rules C.04)', '2023 Laws; Dutch Swiss system from 2025-07-01', '2023-01-01', 'https://rcc.fide.com/2023-laws-of-chess') },
  checkers: { category: 'duel', mode: 'versus', entry: 'individual', formats: ['swiss', 'league', 'knockout', 'double_elimination'], default_format: 'swiss',
    points: { win: 2, draw: 1, loss: 0 }, draws: true, scoring: 'chess', tiebreak: ['points', 'h2h', 'buchholz', 'sb'], match_minutes: 60,
    periods: null, extra_time: false, penalties: false, tech_score: [1, 0], rating: true, colors: true,
    sanctions: ['warning', 'forfeit'], source: src('Shashka federatsiyasi qoidalari (bosh hakam kiritadi)') },
  tennis: { category: 'duel', mode: 'versus', entry: 'individual', formats: ['knockout', 'double_elimination', 'league', 'group_playoff'], default_format: 'knockout',
    points: { win: 2, draw: 0, loss: 1 }, draws: false, scoring: 'sets', tiebreak: ['points', 'h2h', 'diff'], match_minutes: 90,
    periods: { count: 3, minutes: null }, extra_time: false, penalties: false, tech_score: [2, 0], seeding: true,
    sanctions: ['warning', 'point_penalty', 'game_penalty', 'default'], source: ver('ITF Rules of Tennis', '2026', '2026-01-01', 'https://www.itftennis.com/en/about-us/governance/rules-and-regulations/') },
  tabletennis: { category: 'duel', mode: 'versus', entry: 'individual', formats: ['knockout', 'double_elimination', 'league', 'group_playoff'], default_format: 'group_playoff',
    points: { win: 2, draw: 0, loss: 1 }, draws: false, scoring: 'sets', tiebreak: ['points', 'h2h', 'diff'], match_minutes: 30,
    periods: { count: 5, minutes: null }, extra_time: false, penalties: false, tech_score: [3, 0], seeding: true,
    sanctions: ['warning', 'yellow_red', 'default'], source: src('ITTF Handbook (Laws of Table Tennis)') },
  badminton: { category: 'duel', mode: 'versus', entry: 'individual', formats: ['knockout', 'double_elimination', 'league', 'group_playoff'], default_format: 'knockout',
    points: { win: 2, draw: 0, loss: 1 }, draws: false, scoring: 'sets', tiebreak: ['points', 'h2h', 'diff'], match_minutes: 45,
    periods: { count: 3, minutes: null }, extra_time: false, penalties: false, tech_score: [2, 0], seeding: true,
    sanctions: ['warning', 'fault', 'black_card'], source: src('BWF Laws of Badminton') },

  wrestling: { category: 'combat', mode: 'versus', entry: 'individual', formats: ['knockout', 'double_elimination', 'league'], default_format: 'knockout',
    points: { win: 3, draw: 0, loss: 0 }, draws: false, scoring: 'points', tiebreak: ['points', 'h2h', 'diff'], match_minutes: 6,
    periods: { count: 2, minutes: 3 }, extra_time: true, penalties: false, tech_score: [1, 0], weight_classes: true, third_place: true,
    sanctions: ['warning', 'penalty_point', 'disqualification'], source: ver('UWW Wrestling Rules (freestyle / Greco-Roman)', '2026-01 nashri', '2026-01-01', 'https://cdn.uww.org/2026-01/wrestling_rules.pdf') },
  judo: { category: 'combat', mode: 'versus', entry: 'individual', formats: ['knockout', 'double_elimination', 'league'], default_format: 'double_elimination',
    points: { win: 3, draw: 0, loss: 0 }, draws: false, scoring: 'points', tiebreak: ['points', 'h2h', 'diff'], match_minutes: 4,
    periods: { count: 1, minutes: 4 }, extra_time: true, penalties: false, tech_score: [1, 0], weight_classes: true, third_place: true,
    sanctions: ['shido', 'hansoku_make'], source: ver('IJF Sport and Organisation Rules', '2025-2028 olimpiya sikli', '2025-01-01', 'https://www.ijf.org/') },
  boxing: { category: 'combat', mode: 'versus', entry: 'individual', formats: ['knockout', 'league'], default_format: 'knockout',
    points: { win: 3, draw: 0, loss: 0 }, draws: false, scoring: 'points', tiebreak: ['points', 'h2h', 'diff'], match_minutes: 9,
    periods: { count: 3, minutes: 3 }, extra_time: false, penalties: false, tech_score: [1, 0], weight_classes: true, third_place: false,
    sanctions: ['caution', 'warning', 'disqualification'], source: src('Boks federatsiyasi (World Boxing) texnik qoidalari — bosh hakam kiritadi') },
  taekwondo: { category: 'combat', mode: 'versus', entry: 'individual', formats: ['knockout', 'double_elimination', 'league'], default_format: 'knockout',
    points: { win: 3, draw: 0, loss: 0 }, draws: false, scoring: 'points', tiebreak: ['points', 'h2h', 'diff'], match_minutes: 6,
    periods: { count: 3, minutes: 2 }, extra_time: true, penalties: false, tech_score: [1, 0], weight_classes: true, third_place: true,
    sanctions: ['gam_jeom', 'disqualification'], source: src('World Taekwondo Competition Rules') },
  karate: { category: 'combat', mode: 'versus', entry: 'individual', formats: ['knockout', 'double_elimination', 'league'], default_format: 'knockout',
    points: { win: 3, draw: 0, loss: 0 }, draws: false, scoring: 'points', tiebreak: ['points', 'h2h', 'diff'], match_minutes: 3,
    periods: { count: 1, minutes: 3 }, extra_time: true, penalties: false, tech_score: [1, 0], weight_classes: true, third_place: true,
    sanctions: ['warning', 'penalty', 'disqualification'], source: src('WKF Kumite Competition Rules') },

  athletics: { category: 'timed', mode: 'timed', entry: 'individual', formats: ['heats'], default_format: 'heats', order: 'asc',
    heats: { lanes: 8, per_heat: 2, fastest: 2 }, source: src('World Athletics Technical Rules'), sanctions: ['false_start', 'lane_violation', 'disqualification'] },
  swimming: { category: 'timed', mode: 'timed', entry: 'individual', formats: ['heats'], default_format: 'heats', order: 'asc',
    heats: { lanes: 8, per_heat: 2, fastest: 2 }, source: src('World Aquatics Competition Regulations'), sanctions: ['false_start', 'stroke_violation', 'disqualification'] },
  cycling: { category: 'timed', mode: 'timed', entry: 'individual', formats: ['heats'], default_format: 'heats', order: 'asc',
    heats: { lanes: 8, per_heat: 2, fastest: 2 }, source: src('UCI Regulations'), sanctions: ['warning', 'time_penalty', 'disqualification'] },
  gymnastics: { category: 'judged', mode: 'judged', entry: 'individual', formats: ['judged'], default_format: 'judged', order: 'desc',
    judged: { drop_extremes: true, min_judges: 3 }, source: src('FIG Code of Points'),
    note: 'FIG ballar tizimi (D va E ballari) to\'liq qo\'llanmaydi: umumiy sxema — hakamlar o\'rtachasi + murakkablik − jarima; aniq qoidani bosh hakam nizomda belgilaydi.',
    sanctions: ['deduction', 'disqualification'] },

  other: { category: 'team', mode: 'versus', entry: 'team', formats: FORMATS_VERSUS, default_format: 'league',
    points: { win: 3, draw: 1, loss: 0 }, draws: true, scoring: 'goals', tiebreak: ['points', 'h2h', 'diff', 'for'], match_minutes: 60,
    periods: null, extra_time: false, penalties: false, tech_score: [3, 0], custom: true, source: src('Maxsus nizom (bosh hakam sozlaydi)') },
};

export const SPORTS_EXTRA = [
  ['minifootball', 'team', '⚽', 'Mini-futbol', 'Мини-футбол', 'Mini-football'],
  ['handball', 'team', '🤾', 'Gandbol', 'Гандбол', 'Handball'],
  ['checkers', 'individual', '⛀', 'Shashka', 'Шашки', 'Checkers'],
  ['tabletennis', 'individual', '🏓', 'Stol tennisi', 'Настольный теннис', 'Table tennis'],
  ['badminton', 'individual', '🏸', 'Badminton', 'Бадминтон', 'Badminton'],
  ['judo', 'individual', '🥋', 'Dzyudo', 'Дзюдо', 'Judo'],
  ['boxing', 'individual', '🥊', 'Boks', 'Бокс', 'Boxing'],
  ['taekwondo', 'individual', '🥋', 'Taekvondo', 'Тхэквондо', 'Taekwondo'],
  ['karate', 'individual', '🥋', 'Karate', 'Каратэ', 'Karate'],
  ['swimming', 'individual', '🏊', 'Suzish', 'Плавание', 'Swimming'],
  ['cycling', 'individual', '🚴', 'Velosport', 'Велоспорт', 'Cycling'],
  ['gymnastics', 'individual', '🤸', 'Gimnastika', 'Гимнастика', 'Gymnastics'],
];

export const profileOf = (code) => PROFILES[code] || PROFILES.other;

// sport.config (DB) profil ustidan ustun turadi: Super Admin sozlamasi saqlanadi
export function effectiveConfig(sport) {
  const p = profileOf(sport?.code);
  return { ...p, ...(sport?.config || {}), points: { ...(p.points || {}), ...(sport?.config?.points || {}) } };
}
