// Qayta ishlatiladigan UI bloklari
import { esc, icon, fmtDate, fmtDateTime, fmtTime, fmtMoney, badge, sportName, empty, state } from './core.js';
import { t } from './i18n.js';

const GRADS = ['linear-gradient(135deg,#0b1f3a,#1b4f8f)', 'linear-gradient(135deg,#065f46,#10b981)', 'linear-gradient(135deg,#7c2d12,#f59e0b)', 'linear-gradient(135deg,#4c1d95,#7c3aed)', 'linear-gradient(135deg,#831843,#ec4899)', 'linear-gradient(135deg,#134e4a,#14b8a6)'];
export const gradFor = (id = '') => GRADS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADS.length];

export const SPORT_IMG = { football: 'sport-football.jpg', minifootball: 'sport-football.jpg', volleyball: 'sport-volleyball.jpg', wrestling: 'sport-wrestling.jpg', chess: 'sport-chess.jpg', basketball: 'sport-basketball.jpg', tennis: 'sport-tennis.jpg', boxing: 'sport-boxing.jpg', athletics: 'sport-running.jpg', running: 'sport-running.jpg' };
const ICO_FILE = { football: 'football', minifootball: 'football', futsal: 'football', volleyball: 'volleyball', basketball: 'basketball', chess: 'chess', wrestling: 'wrestling', tennis: 'tennis', boxing: 'boxing', athletics: 'athletics', running: 'athletics' };
// Sport ikonkasi: mockupdagi rasmiy ikonkalar; boshqa sport turlari uchun yagona SVG belgi (emoji ishlatilmaydi)
export function sportIco(s, px = 28) {
  const f = ICO_FILE[s?.code || s];
  return f ? `<img class="sico" src="/img/ico/${f}.png" width="${px}" height="${px}" alt="" loading="lazy">` : `<span class="sico sico-gen" style="width:${px}px;height:${px}px">${icon('trophy', Math.round(px * .58))}</span>`;
}
export function compCard(c) {
  const cap = c.max_entrants || 0; const pct = cap ? Math.min(100, Math.round(((c.entrants || 0) / cap) * 100)) : 0;
  const bg = !c.banner_url && SPORT_IMG[c.sport?.code] ? `background-image:linear-gradient(0deg,rgba(0,0,0,.4),transparent),url('/img/${SPORT_IMG[c.sport.code]}');background-size:cover;background-position:center` : c.banner_url ? `background-image:linear-gradient(0deg,rgba(0,0,0,.45),transparent),url('${esc(c.banner_url)}')` : `background:${gradFor(c.id)}`;
  return `<a class="comp-card" href="/competitions/${c.id}" data-link>
    <div class="banner" style="${bg}"><span class="sport" aria-hidden="true">${sportIco(c.sport, 30)}</span>${badge(c.status)}</div>
    <div class="body"><h3>${esc(c.title)}</h3>
      <div class="meta"><span>${icon('trophy', 14)} ${esc(sportName(c.sport))}</span><span>${icon('calendar', 14)} ${fmtDate(c.start_date, { day: '2-digit', month: 'short' })}${c.end_date && c.end_date !== c.start_date ? ' – ' + fmtDate(c.end_date, { day: '2-digit', month: 'short' }) : ''}</span>
      <span>${icon('map', 14)} ${esc(c.region || c.venue_text || '—')}</span></div>
      <div class="meta"><span>${icon('users', 14)} ${c.entrants || 0}/${cap}</span><span>${icon('money', 14)} ${esc(fmtMoney(c.fee, c.currency))}</span></div>
      <div class="progress" aria-label="${pct}%"><i style="width:${pct}%"></i></div></div></a>`;
}

export function matchRow(m, { actions = '', showComp = false } = {}) {
  const done = m.status === 'completed' || m.status === 'submitted';
  return `<div class="match-row">
    <div class="tm small muted">${m.start_at ? fmtDateTime(m.start_at) : '—'}${m.field ? `<br>${t('match.field')} ${esc(m.field)}` : ''}</div>
    ${m.entries ? `<div class="t"><b>${m.label ? esc(m.label) + ' · ' : ''}${t('stage.' + m.stage)}${m.group_name ? ' · ' + esc(m.group_name) : ''}</b></div><div class="sc">${m.entries.length}</div><div class="t2 small muted">${m.entries.slice(0, 4).map((e) => esc(e.name || '?')).join(', ')}${m.entries.length > 4 ? '…' : ''}</div>` : `<div class="t">${esc(m.a_name || t('match.tbd'))}</div>
    <div class="sc">${done ? `${m.score_a}:${m.score_b}` : 'vs'}</div>
    <div class="t2">${m.details?.bye ? `<span class="badge">BYE</span>` : esc(m.b_name || t('match.tbd'))}</div>`}
    <div class="act flex">${badge(m.status, 'mstatus')}${showComp && m.competition ? `<span class="small muted">${esc(m.competition)}</span>` : ''}${actions}</div></div>`;
}

export function standingsTable(rows, rules, { swiss = false } = {}) {
  if (!rows.length) return empty(t('standings.empty'), '📊');
  const groups = [...new Set(rows.map((r) => r.group_name || ''))];
  return groups.map((g) => `${g ? `<h4 style="margin:1rem 0 .4rem">${g}</h4>` : ''}
    <div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>${t('standings.team')}</th><th class="num">${t('standings.p')}</th><th class="num">${t('standings.w')}</th><th class="num">${t('standings.d')}</th><th class="num">${t('standings.l')}</th><th class="num">${t('standings.gf')}</th><th class="num">${t('standings.ga')}</th><th class="num">${t('standings.diff')}</th><th class="num">${t('standings.pts')}</th>${swiss ? `<th class="num">${t('standings.buchholz')}</th><th class="num">${t('standings.sb')}</th>` : ''}</tr></thead><tbody>
    ${rows.filter((r) => (r.group_name || '') === g).map((r) => `<tr><td class="rank">${r.rank ?? '—'}</td><td><b>${esc(r.name)}</b>${r.status && r.status !== 'approved' ? ` <span class="badge b-red">${t('status.' + r.status)}</span>` : ''}</td><td class="num">${r.played}</td><td class="num">${r.won}</td><td class="num">${r.drawn}</td><td class="num">${r.lost}</td><td class="num">${r.gf}</td><td class="num">${r.ga}</td><td class="num">${r.diff > 0 ? '+' : ''}${r.diff}</td><td class="num"><b>${r.points}</b></td>${swiss ? `<td class="num">${r.buchholz ?? 0}</td><td class="num">${r.sb ?? 0}</td>` : ''}</tr>`).join('')}
    </tbody></table></div>`).join('') + (rules ? `<p class="hint" style="margin-top:.6rem">${t('standings.rules', { w: rules.points.win, d: rules.points.draw, l: rules.points.loss })} · ${t('standings.tiebreak')}: ${(rules.tiebreak || []).map((k) => t('tiebreak.' + k)).join(' → ')}</p>` : '');
}

const bmatch = (m) => {
  const done = m.status === 'completed';
  const cls = (id) => (done && m.winner_id === id ? 'w' : '');
  const open = m.a_id && m.b_id && !['completed', 'cancelled'].includes(m.status);
  return `<div class="b-match ${m.conditional ? 'cond' : ''} ${m.status === 'cancelled' ? 'off' : ''}" data-mid="${m.id}" ${open ? 'data-open="1"' : ''}>${m.label ? `<span class="b-lbl">${esc(m.label)}</span>` : ''}<div class="${cls(m.a_id)}"><span>${esc(m.a_name || t('match.tbd'))}</span><span class="sc">${done ? m.score_a : ''}</span></div><div class="${cls(m.b_id)}"><span>${esc(m.b_name || t('match.tbd'))}</span><span class="sc">${done ? m.score_b : ''}</span></div></div>`;
};
const colsOf = (ms, nameFn) => {
  const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
  return `<div class="bracket">${rounds.map((r) => `<div class="b-col"><h5>${nameFn(r, rounds)}</h5>${ms.filter((m) => m.round === r).sort((a, b) => a.number - b.number).map(bmatch).join('')}</div>`).join('')}</div>`;
};
const koName = (r, rounds) => { const last = rounds.at(-1); return r === last ? t('bracket.final') : r === last - 1 ? t('bracket.semi') : r === last - 2 ? t('bracket.quarter') : t('bracket.round', { n: r }); };

// Bitta guruh (vazn toifasi) uchun setka
function oneBracket(ms) {
  const dbl = ms.some((m) => m.stage === 'double');
  if (dbl) {
    const part = (b) => ms.filter((m) => m.bracket === b);
    const w = part('winners'), l = part('losers'), f = part('final');
    return `${w.length ? `<h4 class="b-title">${t('bracket.winners')}</h4>${colsOf(w, (r) => t('bracket.round', { n: r }))}` : ''}${l.length ? `<h4 class="b-title">${t('bracket.losers')}</h4>${colsOf(l, (r) => t('bracket.round', { n: r }))}` : ''}${f.length ? `<h4 class="b-title">${t('bracket.grand_final')}</h4>${colsOf(f, () => t('bracket.grand_final'))}<p class="hint">${t('bracket.gf2_hint')}</p>` : ''}`;
  }
  const ko = ms.filter((m) => m.stage === 'knockout');
  const main = ko.filter((m) => m.bracket !== 'third'), third = ko.filter((m) => m.bracket === 'third');
  return `${colsOf(main, koName)}${third.length ? `<h4 class="b-title">${t('bracket.third')}</h4><div class="bracket">${third.map((m) => `<div class="b-col">${bmatch(m)}</div>`).join('')}</div>` : ''}`;
}

export function bracket(matches) {
  const ms = matches.filter((m) => ['knockout', 'double'].includes(m.stage));
  if (!ms.length) return '';
  const groups = [...new Set(ms.map((m) => m.group_name || ''))];
  return groups.map((g) => `${g ? `<h4 style="margin:1rem 0 .4rem">${t('chief.weight_class')}: ${esc(g)}</h4>` : ''}<div class="b-scroll">${oneBracket(ms.filter((m) => (m.group_name || '') === g))}</div>`).join('');
}

export function championsBlock(list) {
  if (!list?.length) return '';
  return `<div class="alert a-ok" style="margin-bottom:1rem">🏆 <div>${list.map((c) => `<b>${c.group ? esc(c.group) + ': ' : ''}${esc(c.name || '')}</b>`).join('<br>')}</div></div>`;
}

// Yugurish/sakrash/hakamlik baholari natijalari
const fmtMs = (v) => { const ms = Math.round(Number(v)); const m = Math.floor(ms / 60000), s = ((ms % 60000) / 1000).toFixed(2).padStart(5, '0'); return m ? `${m}:${s}` : s; };
export function rankingTable(rows, sportCode) {
  if (!rows?.length) return '';
  const timed = (state.sports.find((x) => x.code === sportCode)?.config?.mode || 'timed') === 'timed';
  return `<h4 style="margin:1rem 0 .4rem">${t('standings.final_ranking')}</h4><div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>${t('standings.team')}</th><th class="num">${t('standings.result')}</th><th>${t('filter.status')}</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="rank">${r.rank ?? '—'}</td><td><b>${esc(r.name || '')}</b></td><td class="num">${r.value == null ? '—' : timed ? fmtMs(r.value) : r.value}</td><td>${r.status && r.status !== 'ok' ? esc(t('res.' + r.status)) : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

export function swissInfo(s) {
  if (!s) return '';
  return `<div class="alert a-info" style="margin-bottom:1rem">${icon('info', 18)} ${t('swiss.round_of', { n: s.round, total: s.total })}${s.round && s.round_done && s.round < s.total ? ` · ${t('swiss.round_done')}` : ''}</div>`;
}

export const kpi = ({ v, l, ic = 'chart', color = '', href = '', action = '' }) => {
  const inner = `<span class="ic">${icon(ic, 20)}</span><div class="v">${esc(v)}</div><div class="l">${esc(l)}</div>`;
  return href ? `<a class="kpi ${color}" href="${href}" data-link>${inner}</a>` : `<button class="kpi ${color}" data-act="${action}">${inner}</button>`;
};

export const tableWrap = (headers, rowsHtml, { cards = true } = {}) =>
  `<div class="table-wrap"><table class="tbl ${cards ? 'cards' : ''}"><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
export const tr = (cells, headers, attrs = '') => `<tr ${attrs}>${cells.map((c, i) => `<td data-l="${esc(headers[i] || '')}">${c}</td>`).join('')}</tr>`;

void fmtTime;

// ---------- Grafiklar (SVG, tashqi kutubxonasiz) ----------
export const CHART_COLORS = ['#10b981', '#0b3d32', '#f59e0b', '#7c3aed', '#3b82f6', '#ef4444', '#14b8a6', '#94a3b8'];
export function areaChart(points) {
  if (!points.length) return empty(t('home.no_results'), '📈');
  const W = 560, H = 200, P = 28, max = Math.max(1, ...points.map((p) => p.value));
  const x = (i) => P + (points.length === 1 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (points.length - 1));
  const y = (v) => H - P - (v / max) * (H - 2 * P);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const area = `${line} L${x(points.length - 1).toFixed(1)},${H - P} L${x(0).toFixed(1)},${H - P} Z`;
  const grid = [0, .5, 1].map((f) => `<line x1="${P}" x2="${W - P}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#e2e8f0"/><text x="${P - 6}" y="${y(max * f) + 4}" text-anchor="end" font-size="10" fill="#94a3b8">${Math.round(max * f)}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="area-chart" role="img" style="width:100%;height:auto"><defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#10b981" stop-opacity=".35"/><stop offset="1" stop-color="#10b981" stop-opacity="0"/></linearGradient></defs>${grid}<path d="${area}" fill="url(#ag)"/><path d="${line}" fill="none" stroke="#059669" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.value)}" r="4" fill="#fff" stroke="#059669" stroke-width="2.5"><title>${esc(p.label)}: ${p.value}</title></circle><text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#64748b">${esc(p.label)}</text>`).join('')}</svg>`;
}
export function donutChart(items) {
  const total = items.reduce((a, b) => a + b.value, 0);
  if (!total) return empty(t('home.no_results'), '🍩');
  const R = 52, C = 2 * Math.PI * R; let off = 0;
  const segs = items.map((it, i) => { const len = (it.value / total) * C; const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${CHART_COLORS[i % CHART_COLORS.length]}" stroke-width="20" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(it.label)}: ${it.value}</title></circle>`; off += len; return s; }).join('');
  return `<div class="donut-wrap"><svg viewBox="0 0 140 140" width="150" height="150" role="img">${segs}<text x="70" y="68" text-anchor="middle" font-size="22" font-weight="800" fill="#0b3d32">${total}</text><text x="70" y="86" text-anchor="middle" font-size="10" fill="#64748b">${esc(t('nav.competitions'))}</text></svg><div class="legend">${items.map((it, i) => `<div><i style="background:${CHART_COLORS[i % CHART_COLORS.length]}"></i><span>${esc(it.label)}</span><b>${Math.round((it.value / total) * 100)}%</b></div>`).join('')}</div></div>`;
}

// ---------- Sport qoidalari kartasi ----------
export function rulesCard(sport) {
  const c = sport?.config; if (!c) return '';
  const code = sport.code, src = c.source || {};
  const key = 'srules.' + code, txt = t(key);
  const bullets = txt !== key ? txt.split('|') : [];
  const p = c.points || {};
  const dur = c.periods?.minutes ? `${c.periods.count} × ${c.periods.minutes} ${t('rules.min')}` : (c.match_minutes ? `${c.match_minutes} ${t('rules.min')}` : '—');
  const row = (k, v) => `<div class="flex between"><span class="muted">${k}</span><b>${v}</b></div>`;
  const status = src.verified
    ? `<span class="badge b-green">${t('rules.verified')}</span>`
    : `<span class="badge b-yellow">${t('rules.unverified')}</span>`;
  return `<div class="card"><h3>${t('rules.title')}: ${esc(sportName(sport))}</h3>
    ${bullets.length ? `<ul class="rules-list">${bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
    <div class="list small" style="margin-top:.6rem">
      ${row(t('rules.duration'), esc(dur))}
      ${row(t('rules.points'), `${p.win ?? 0} / ${p.draw ?? 0} / ${p.loss ?? 0}`)}
      ${c.roster ? row(t('rules.players'), `${c.roster.min}–${c.roster.max}`) : ''}
      ${row(t('rules.formats'), (c.formats || []).map((f) => t('format.' + f)).join(', ') || '—')}
    </div>
    <div class="small" style="margin-top:.7rem">${status}
      <div class="muted" style="margin-top:.35rem">${esc(src.name || '')}${src.version ? ` · ${t('rules.edition')}: ${esc(src.version)}` : ''}${src.effective ? ` · ${t('rules.effective')}: ${esc(src.effective)}` : ''}${src.checked ? ` · ${t('rules.checked')}: ${esc(src.checked)}` : ''}</div>
      ${src.url ? `<a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.url)}</a>` : ''}</div></div>`;
}

// ---------- Qur'a (jeribovka) va "kim kim bilan" ----------
const cellScore = (m, selfId) => {
  if (m.status === 'completed') return selfId === m.a_id ? `${m.score_a}:${m.score_b}` : `${m.score_b}:${m.score_a}`;
  return `<span class="muted">${t('draw.cell_round', { n: m.round })}</span>`;
};
function crossTable(ms) {
  const real = ms.filter((m) => m.a_id && m.b_id);
  const ids = []; const names = {};
  real.forEach((m) => { [[m.a_id, m.a_name], [m.b_id, m.b_name]].forEach(([i, n]) => { if (!(i in names)) { names[i] = n; ids.push(i); } }); });
  if (ids.length < 2 || ids.length > 24) return '';
  const find = (a, b) => real.find((m) => (m.a_id === a && m.b_id === b) || (m.a_id === b && m.b_id === a));
  return `<div class="tbl-wrap"><table class="tbl cross"><thead><tr><th></th>${ids.map((_, i) => `<th>${i + 1}</th>`).join('')}</tr></thead><tbody>${ids.map((a, i) => `<tr><th class="l">${i + 1}. ${esc(names[a])}</th>${ids.map((b) => { if (a === b) return '<td class="x">—</td>'; const m = find(a, b); return `<td>${m ? cellScore(m, a) : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div><p class="hint">${t('draw.cross_hint')}</p>`;
}
function roundsList(ms, label) {
  const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
  return rounds.map((r) => `<div class="draw-round"><h5>${label ? label(r) : t('draw.round_n', { n: r })}</h5>${ms.filter((m) => m.round === r).sort((a, b) => a.number - b.number).map((m) => {
    const bye = m.details?.bye || (!m.b_id && m.a_id);
    const done = m.status === 'completed';
    const open = m.a_id && m.b_id && !done;
    return `<div class="draw-pair" data-mid="${m.id}" ${open ? 'data-open="1"' : ''}><span>${esc(m.a_name || t('match.tbd'))}</span><b>${bye ? t('draw.bye') : (done ? `${m.score_a} : ${m.score_b}` : 'vs')}</b><span>${bye ? '' : esc(m.b_name || t('match.tbd'))}</span></div>`;
  }).join('')}</div>`).join('');
}
export function drawBlock(c, matches, { standings = '', canEdit = false } = {}) {
  if (!matches.length) return `<div class="card">${empty(t('draw.empty'), '🎲')}</div>`;
  const method = { rating: t('draw.m_rating'), seed: t('draw.m_seed'), random: t('draw.m_random') }[c.rules?.seeding || c.seeding || 'random'] || t('draw.m_random');
  const help = t('fmt.help.' + c.format);
  const head = `<div class="card"><h3>${t('draw.title')}</h3><div class="list small">${`<div class="flex between"><span class="muted">${t('wiz.format')}</span><b>${t('format.' + c.format)}</b></div><div class="flex between"><span class="muted">${t('draw.method')}</span><b>${method}</b></div>`}</div>${help !== 'fmt.help.' + c.format ? `<p class="small" style="margin-top:.6rem">${esc(help)}</p>` : ''}</div>`;
  const by = (st) => matches.filter((m) => st.includes(m.stage));
  const parts = [head];
  const lg = by(['league', 'group']);
  if (lg.length) {
    const groups = [...new Set(lg.map((m) => m.group_name || ''))];
    groups.forEach((g) => { const gm = lg.filter((m) => (m.group_name || '') === g); parts.push(`<div class="card"><h3>${g ? `${t('draw.group')} ${esc(g)} — ` : ''}${t('draw.cross')}</h3>${crossTable(gm)}<h4 style="margin:1rem 0 .4rem">${t('draw.rounds')}</h4><div class="draw-rounds">${roundsList(gm)}</div></div>`); });
  }
  const ko = by(['knockout', 'double']);
  if (ko.length) parts.push(`<div class="card"><h3>${t('comp.bracket')}</h3>${bracket(matches)}</div>`);
  const sw = by(['swiss']);
  if (sw.length) parts.push(`<div class="card"><h3>${t('draw.rounds')}</h3><div class="draw-rounds">${roundsList(sw)}</div></div>`);
  const ht = by(['heat', 'event']);
  if (ht.length) parts.push(`<div class="card"><h3>${t('draw.rounds')}</h3><div class="draw-rounds">${roundsList(ht, (r) => t('draw.heat', { n: r }))}</div></div>`);
  if (c.format === 'swiss' && sw.length) parts.push(`<div class="alert a-info">${t('draw.swiss_next')}${canEdit ? ` <button class="btn btn-primary btn-sm" id="swiss-next">${t('draw.next_round')}</button>` : ''}</div>`);
  if (standings) parts.push(`<div class="card"><h3>${t('comp.tab_standings')}</h3>${standings}</div>`);
  return `<div class="${canEdit ? 'can-edit' : ''}">${canEdit ? `<div class="alert a-info">${t('draw.edit_hint')}</div>` : ''}${parts.join('')}</div>`;
}
