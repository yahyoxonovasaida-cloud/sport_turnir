import { SPORTS_EXTRA } from '../lib/sportRules.js';

export const SPORTS_SEED = [
  { code: 'football', kind: 'team', icon: '⚽', name: { uz: 'Futbol', ru: 'Футбол', en: 'Football' }, config: { points: { win: 3, draw: 1, loss: 0 }, draws: true } },
  { code: 'volleyball', kind: 'team', icon: '🏐', name: { uz: 'Voleybol', ru: 'Волейбол', en: 'Volleyball' }, config: { points: { win: 3, draw: 0, loss: 0 }, draws: false } },
  { code: 'basketball', kind: 'team', icon: '🏀', name: { uz: 'Basketbol', ru: 'Баскетбол', en: 'Basketball' }, config: { points: { win: 2, draw: 0, loss: 1 }, draws: false } },
  { code: 'chess', kind: 'individual', icon: '♟️', name: { uz: 'Shaxmat', ru: 'Шахматы', en: 'Chess' }, config: { points: { win: 1, draw: 0.5, loss: 0 }, draws: true } },
  { code: 'tennis', kind: 'individual', icon: '🎾', name: { uz: 'Tennis', ru: 'Теннис', en: 'Tennis' }, config: { points: { win: 2, draw: 0, loss: 1 }, draws: false } },
  { code: 'wrestling', kind: 'individual', icon: '🤼', name: { uz: 'Kurash', ru: 'Борьба', en: 'Wrestling' }, config: { points: { win: 3, draw: 1, loss: 0 }, draws: false } },
  { code: 'athletics', kind: 'individual', icon: '🏃', name: { uz: 'Yengil atletika', ru: 'Лёгкая атлетика', en: 'Athletics' }, config: { points: { win: 3, draw: 1, loss: 0 }, draws: false } },
  { code: 'other', kind: 'team', icon: '🏅', name: { uz: 'Boshqa', ru: 'Другое', en: 'Other' }, config: { points: { win: 3, draw: 1, loss: 0 }, draws: true } },
];
for (const [code, kind, icon, uz, ru, en] of SPORTS_EXTRA) SPORTS_SEED.push({ code, kind, icon, name: { uz, ru, en }, config: {} });
