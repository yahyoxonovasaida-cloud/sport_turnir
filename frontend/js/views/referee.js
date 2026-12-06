import { $, $$, esc, icon, state, toast, modal, confirmBox, badge, fmtDateTime, empty, spinner } from '../core.js';
import { t } from '../i18n.js';
import { get, post } from '../api.js';

const SETS = ['volleyball', 'tennis', 'tabletennis', 'badminton'];
const CHESSLIKE = ['chess', 'checkers'];
const EVENT_STAGES = ['heat', 'event'];
export const parseTime = (v) => { const m = String(v || '').trim().match(/^(?:(\d{1,2}):)?(\d{1,2})(?:[.,](\d{1,3}))?$/); if (!m) return NaN; return Math.round(((Number(m[1] || 0) * 60) + Number(m[2])) * 1000 + Number(String(m[3] || '0').padEnd(3, '0'))); };
const modeOf = (m) => state.sports.find((x) => x.code === (m.sport_code || m.sport))?.config?.mode || 'timed';
import { mountApp } from '../layout.js';
import { matchRow, kpi } from '../components.js';

// Sport turiga mos natija kiritish formasi (mobil uchun katta maydonlar)
export function resultForm(m) {
  const code = m.sport_code || (typeof m.sport === 'string' ? m.sport : '') || 'other';
  const a = esc(m.a_name || 'A'), b = esc(m.b_name || 'B');
  const num = (n, ph = '0') => `<input class="input score" type="number" inputmode="numeric" min="0" step="${CHESSLIKE.includes(code) ? '0.5' : '1'}" name="${n}" placeholder="${ph}">`;
  let body;
  if (CHESSLIKE.includes(code)) body = `<div class="field"><label>${t('result.chess')}</label><select name="result"><option value="white">${a} (${t('result.white')})</option><option value="black">${b} (${t('result.black')})</option><option value="draw">${t('result.draw')}</option></select></div>`;
  else if (SETS.includes(code)) body = `<p class="hint">${t('result.sets_hint')}</p><div id="sets">${[1, 2, 3].map((i) => `<div class="flex set-row" style="margin-bottom:.4rem"><b>${i}</b>${num('sa' + i)}<span>:</span>${num('sb' + i)}</div>`).join('')}</div><button type="button" class="btn btn-light btn-sm" id="addset">${icon('plus', 14)} ${t('result.add_set')}</button>`;
  else if (code === 'basketball') body = `<p class="hint">${t('result.quarters_hint')}</p>${[1, 2, 3, 4].map((i) => `<div class="flex" style="margin-bottom:.4rem"><b>Q${i}</b>${num('sa' + i)}<span>:</span>${num('sb' + i)}</div>`).join('')}`;
  else body = `<div class="flex" style="align-items:flex-end"><div class="field grow"><label>${a}</label>${num('a')}</div><b style="padding-bottom:.9rem">:</b><div class="field grow"><label>${b}</label>${num('b')}</div></div>`;
  const ko = m.stage === 'knockout' && code !== 'chess';
  return `${body}${ko ? `<div class="field"><label>${t('result.winner_tie')}</label><select name="winner"><option value="">—</option><option value="a">${a}</option><option value="b">${b}</option></select><span class="hint">${t('result.winner_hint')}</span></div>` : ''}
    <div class="field"><label>${t('result.note')}</label><textarea name="note" maxlength="1000"></textarea></div>
    <div class="field"><label>${t('result.evidence')}</label><input class="input" type="url" name="evidence" placeholder="https://"></div>`;
}

export function collectResult(m, d, ov) {
  const code = m.sport_code || (typeof m.sport === 'string' ? m.sport : '') || 'other';
  const details = {};
  if (CHESSLIKE.includes(code)) details.result = d.result;
  else if (SETS.includes(code)) {
    const sets = []; for (let i = 1; d['sa' + i] !== undefined; i++) if (d['sa' + i] !== '' || d['sb' + i] !== '') sets.push([Number(d['sa' + i]), Number(d['sb' + i])]);
    details.sets = sets;
  } else if (code === 'basketball') {
    const q = []; for (let i = 1; i <= 4; i++) if (d['sa' + i] !== '' || d['sb' + i] !== '') q.push([Number(d['sa' + i] || 0), Number(d['sb' + i] || 0)]);
    if (q.length) details.quarters = q; else { details.a = Number(d.a); details.b = Number(d.b); }
  } else { details.a = d.a === '' ? NaN : Number(d.a); details.b = d.b === '' ? NaN : Number(d.b); }
  if (d.winner) details.winner = d.winner;
  if (d.evidence) details.evidence_urls = [d.evidence];
  void ov;
  return { details, note: d.note };
}

function eventForm(m) {
  const judged = modeOf(m) === 'judged';
  const rows = (m.entries || []).map((e, i) => `<div class="card" style="margin-bottom:.5rem;padding:.7rem" data-app="${e.app_id}"><div class="flex between"><b>${e.lane ? `${t('event.lane')} ${e.lane} · ` : ''}${esc(e.name || '?')}</b><select name="st${i}" style="max-width:110px"><option value="ok">OK</option><option value="DNS">DNS</option><option value="DNF">DNF</option><option value="DQ">DQ</option></select></div>
    ${judged ? `<div class="field"><label>${t('event.judge_scores')}</label><input class="input" name="sc${i}" placeholder="8.5, 8.7, 8.4, 8.6, 8.8"></div><div class="row"><div class="field"><label>${t('event.difficulty')}</label><input class="input" type="number" step="0.1" min="0" name="df${i}" value="0"></div><div class="field"><label>${t('event.penalty')}</label><input class="input" type="number" step="0.1" min="0" name="pn${i}" value="0"></div></div>` : `<div class="field"><label>${t('event.time')}</label><input class="input" name="tv${i}" placeholder="mm:ss.xx" inputmode="decimal"></div>`}</div>`).join('');
  return `<p class="hint">${judged ? t('event.judged_hint') : t('event.time_hint')}</p>${rows}<div class="field"><label>${t('result.note')}</label><textarea name="note" maxlength="1000"></textarea></div>`;
}
function collectEvent(m, d) {
  const judged = modeOf(m) === 'judged';
  const results = (m.entries || []).map((e, i) => {
    const r = { app_id: e.app_id, status: d['st' + i] || 'ok' };
    if (r.status !== 'ok') return r;
    if (judged) { r.scores = String(d['sc' + i] || '').split(/[,\s;]+/).filter(Boolean).map(Number); r.difficulty = Number(d['df' + i] || 0); r.penalty = Number(d['pn' + i] || 0); }
    else r.value = parseTime(d['tv' + i]);
    return r;
  });
  return { results, note: d.note };
}

export async function openResultModal(m, { organizer = false } = {}) {
  if (EVENT_STAGES.includes(m.stage)) {
    return modal({ title: `${m.label || t('event.heat')} ${m.number || ''} ${m.group_name ? '· ' + m.group_name : ''}`, wide: true, body: eventForm(m), actions: [{ label: t('common.cancel') }, { label: t('result.submit'), cls: 'btn-primary', submit: async (d) => { try { await post(`/matches/${m.id}/event-result`, collectEvent(m, d)); return true; } catch { return false; } } }] });
  }
  const send = (confirm) => async (d) => { try { await post(`/matches/${m.id}/result`, { ...collectResult(m, d), confirm }); return true; } catch { return false; } };
  const r = await modal({
    title: `${m.a_name || ''} — ${m.b_name || ''}`, wide: true,
    body: resultForm(m),
    onMount: (ov) => { const add = $('#addset', ov); if (add) add.onclick = () => { const n = $$('.set-row', ov).length + 1; $('#sets', ov).insertAdjacentHTML('beforeend', `<div class="flex set-row" style="margin-bottom:.4rem"><b>${n}</b><input class="input score" type="number" min="0" name="sa${n}"><span>:</span><input class="input score" type="number" min="0" name="sb${n}"></div>`); }; },
    actions: [{ label: t('common.cancel') }, ...(organizer ? [{ label: t('result.save_only'), cls: 'btn-light', submit: send(false) }, { label: t('result.save_confirm'), cls: 'btn-primary', submit: send(true) }] : [{ label: t('result.submit'), cls: 'btn-primary', submit: send(false) }])],
  });
  return r;
}

export async function refereeDashboard() {
  const v = mountApp('/app');
  v.innerHTML = `<div class="page-head"><h1>${t('dash.welcome', { name: esc(state.user.first_name) })}</h1></div>${spinner()}`;
  const d = await get('/referee/dashboard');
  const k = d.kpis;
  const draw = () => {
    v.innerHTML = `<div class="page-head"><h1>${t('dash.welcome', { name: esc(state.user.first_name) })}</h1><a class="btn btn-primary" href="/app/referee-matches" data-link>${t('nav.my_matches')}</a></div>
    <div class="kpis">${kpi({ v: k.today, l: t('dash.r_today'), ic: 'calendar', color: 'green', href: '/app/referee-matches' })}${kpi({ v: k.invites, l: t('dash.r_invites'), ic: 'bell', color: 'amber', href: '/app/referee-matches?f=invites' })}${kpi({ v: k.upcoming, l: t('dash.r_upcoming'), ic: 'clock', href: '/app/referee-matches' })}${kpi({ v: k.awaiting, l: t('dash.r_awaiting'), ic: 'list', href: '/app/referee-matches' })}${kpi({ v: k.completed, l: t('dash.r_completed'), ic: 'check', href: '/app/referee-matches' })}</div>
    <h3 style="margin-top:1.5rem">${t('dash.r_invites')}</h3><div class="card" style="padding:0">${d.invites.length ? d.invites.map((m) => matchRow(m, { showComp: true, actions: respondBtns(m) })).join('') : empty(t('match.none'), '✉️')}</div>
    <div class="tabs-row" style="margin-top:1.5rem"><button class="on" data-tab="today">${t('dash.r_today')} (${d.today.length})</button><button data-tab="next">${t('match.upcoming')} (${d.next.length})</button></div>
    <div data-pane="today"><div class="card" style="padding:0">${d.today.length ? d.today.map((m) => matchRow(m, { showComp: true, actions: matchBtns(m) })).join('') : empty(t('match.none'), '🗓️')}</div>
</div>
    <div data-pane="next" class="hide"><div class="card" style="padding:0">${d.next.length ? d.next.map((m) => matchRow(m, { showComp: true })).join('') : empty(t('match.none'), '🗓️')}</div></div>`;
    v.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { v.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); v.querySelectorAll('[data-pane]').forEach((x) => x.classList.toggle('hide', x.dataset.pane !== b.dataset.tab)); }));
  };
  draw();
  bindMatchActions(v, [...d.invites, ...d.today, ...d.next], () => refereeDashboard());
}

const respondBtns = (m) => `<button class="btn btn-primary btn-sm" data-acc="${m.id}">${t('match.accept')}</button><button class="btn btn-light btn-sm" data-dec="${m.id}">${t('match.decline')}</button>`;
const matchBtns = (m) => {
  if (m.referee_status === 'pending') return respondBtns(m);
  if (m.status === 'scheduled' && ((m.a_id && m.b_id) || m.entries)) return `<button class="btn btn-primary btn-sm" data-start="${m.id}">${t('match.start')}</button><button class="btn btn-light btn-sm" data-res="${m.id}">${t('match.enter_result')}</button>`;
  if (m.status === 'live') return `<button class="btn btn-primary btn-sm" data-res="${m.id}">${t('match.enter_result')}</button>`;
  if (m.status === 'submitted') return `<span class="badge b-amber">${t('match.awaiting_confirm')}</span><button class="btn btn-light btn-sm" data-res="${m.id}">${t('match.edit_result')}</button>`;
  return '';
};

function bindMatchActions(root, list, reload) { root.onclick = actionHandler(list, reload); }

export async function refereeMatchesView(ctx) {
  const v = mountApp('/app/referee-matches');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.my_matches')}</h1></div>${spinner()}`;
  const d = await get('/referee/matches');
  let f = ctx.query.f || 'all';
  const filt = { all: () => true, invites: (m) => m.referee_status === 'pending' && m.status === 'scheduled', upcoming: (m) => ['scheduled', 'live'].includes(m.status) && m.referee_status === 'accepted', submitted: (m) => m.status === 'submitted', completed: (m) => m.status === 'completed' };
  const draw = () => {
    const rows = d.items.filter(filt[f]);
    v.innerHTML = `<div class="page-head"><h1>${t('nav.my_matches')}</h1></div><div class="seg" style="margin-bottom:1rem">${Object.keys(filt).map((k) => `<button data-f="${k}" class="${k === f ? 'on' : ''}">${t('rmatch.' + k)}</button>`).join('')}</div><div class="card" style="padding:0">${rows.length ? rows.map((m) => matchRow(m, { showComp: true, actions: matchBtns(m) })).join('') : empty(t('match.none'), '🗓️')}</div>`;
  };
  draw();
  const act = actionHandler(d.items, () => refereeMatchesView(ctx));
  v.onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { f = b.dataset.f; draw(); return; } act(e); };
}

function actionHandler(list, reload) {
  return async (e) => {
    const g = (a) => e.target.closest(`[${a}]`);
    try {
      if (g('data-acc')) { await post(`/matches/${g('data-acc').dataset.acc}/respond`, { accept: true }); toast(t('common.done')); reload(); }
      else if (g('data-dec')) { if (await confirmBox(t('match.decline'), t('match.decline_confirm'), { danger: true })) { await post(`/matches/${g('data-dec').dataset.dec}/respond`, { accept: false }); reload(); } }
      else if (g('data-start')) { await post(`/matches/${g('data-start').dataset.start}/start`); toast(t('match.started')); reload(); }
      else if (g('data-res')) { const m = list.find((x) => x.id === g('data-res').dataset.res); if (m && await openResultModal(m)) { toast(t('result.sent')); reload(); } }
    } catch { /* toast */ }
  };
}

void fmtDateTime; void badge;
