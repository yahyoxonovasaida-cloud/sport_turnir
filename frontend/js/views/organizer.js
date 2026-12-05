import { $, $$, esc, icon, state, toast, modal, confirmBox, promptBox, badge, fmtDate, fmtDateTime, fmtMoney, fmtNum, empty, spinner, sportName, debounce, toLocalInput, setPath, getPath } from '../core.js';
import { t, tr } from '../i18n.js';
import { get, post, patch, del } from '../api.js';
import { navigate } from '../router.js';
import { mountApp } from '../layout.js';
import { gradFor, SPORT_IMG, compCard, matchRow, kpi, tableWrap, tr as trow, standingsTable, bracket, championsBlock, rankingTable, swissInfo } from '../components.js';
import { editMatch } from './chief.js';
import { openResultModal } from './referee.js';
import { REGIONS, venuesView } from './public.js';

// ---------- Dashboard ----------
export async function organizerDashboard() {
  const v = mountApp('/app');
  v.innerHTML = `<div class="page-head"><h1>${t('dash.welcome', { name: esc(state.user.first_name) })}</h1></div>${spinner()}`;
  const d = await get('/organizer/dashboard'); const k = d.kpis;
  v.innerHTML = `<div class="page-head"><h1>${t('dash.welcome', { name: esc(state.user.first_name) })}</h1><a class="btn btn-primary" href="/app/competition/new" data-link>${icon('plus', 18)} ${t('nav.new_competition')}</a></div>
    <div class="kpis">${kpi({ v: k.competitions, l: t('dash.o_total'), ic: 'trophy', href: '/app/my-competitions' })}${kpi({ v: k.active, l: t('dash.o_active'), ic: 'play', color: 'green', href: '/app/my-competitions' })}${kpi({ v: k.pending_applications, l: t('dash.o_pending'), ic: 'list', color: 'amber', href: '/app/my-competitions' })}${kpi({ v: k.approved, l: t('dash.o_approved'), ic: 'check', href: '/app/my-competitions' })}${kpi({ v: k.pending_payments, l: t('dash.o_payments'), ic: 'money', color: 'amber', href: '/app/my-competitions' })}${kpi({ v: fmtNum(k.revenue), l: t('dash.o_revenue'), ic: 'money', color: 'green', href: '/app/my-competitions' })}${kpi({ v: k.pending_results, l: t('dash.o_results'), ic: 'flag', color: 'amber', href: '/app/my-competitions' })}${kpi({ v: k.appeals, l: t('nav.appeals'), ic: 'flag', color: 'red', href: '/app/appeals' })}</div>
    <div class="grid g2" style="margin-top:1.5rem"><div><h3>${t('dash.o_submitted')}</h3><div class="card" style="padding:0">${d.submitted.length ? d.submitted.map((m) => matchRow(m, { showComp: true, actions: `<a class="btn btn-primary btn-sm" href="/app/competition/${m.competition_id}?tab=results" data-link>${t('common.open')}</a>` })).join('') : empty(t('match.none'), '✅')}</div></div>
    <div><h3>${t('match.upcoming')}</h3><div class="card" style="padding:0">${d.upcoming.length ? d.upcoming.map((m) => matchRow(m, { showComp: true })).join('') : empty(t('match.none'), '🗓️')}</div></div></div>`;
}

export async function myCompetitionsView() {
  const v = mountApp('/app/my-competitions');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.my_competitions')}</h1><a class="btn btn-primary" href="/app/competition/new" data-link>${icon('plus', 18)} ${t('nav.new_competition')}</a></div>${spinner()}`;
  const d = await get('/organizer/competitions');
  const ACTIVE = ['published', 'registration_open', 'registration_closed', 'scheduled', 'in_progress'];
  const groups = { all: () => true, active: (c) => ACTIVE.includes(c.status), draft: (c) => c.status === 'draft', done: (c) => c.status === 'completed' };
  let f = 'all';
  const draw = () => {
    const list = d.items.filter(groups[f]);
    v.innerHTML = `<div class="page-head"><h1>${t('nav.my_competitions')}</h1><a class="btn btn-primary" href="/app/competition/new" data-link>${icon('plus', 18)} ${t('nav.new_competition')}</a></div>
    <div class="tabs-row">${Object.keys(groups).map((k) => `<button data-f="${k}" class="${f === k ? 'on' : ''}">${t('ml.' + k)} (${d.items.filter(groups[k]).length})</button>`).join('')}</div>
    <div class="card" style="padding:0">${list.length ? list.map((c) => `<div class="cc-row"><div class="cc-th" style="background:${SPORT_IMG[c.sport?.code] ? `url('/img/${SPORT_IMG[c.sport.code]}') center/cover` : gradFor(c.id)}">${SPORT_IMG[c.sport?.code] ? '' : esc(c.sport?.icon || '🏆')}</div>
      <div><h4><a href="/app/competition/${c.id}" data-link>${esc(c.title)}</a></h4><div class="meta"><span>${esc(sportName(c.sport))}</span><span>${icon('calendar', 13)} ${fmtDate(c.start_date)}</span><span>${icon('users', 13)} ${c.entrants ?? 0}/${c.max_entrants}${c.pending ? ` <span class="badge b-amber">+${c.pending}</span>` : ''}</span></div></div>
      <div class="flex">${badge(c.status)}<a class="btn btn-light btn-sm" href="/app/competition/${c.id}" data-link>${t('comp.manage')}</a></div></div>`).join('') : empty(t('comp.none_mine'), '🏆')}</div>`;
  };
  draw();
  v.onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { f = b.dataset.f; draw(); } };
}

// ---------- Wizard (12 bosqich) ----------
const ALL_FORMATS = ['league', 'knockout', 'group_playoff', 'double_elimination', 'swiss', 'heats', 'judged'];
const formatsFor = (sid) => { const sp = state.sports.find((x) => x.id === sid); const f = sp?.config?.formats; return f?.length ? ALL_FORMATS.filter((x) => f.includes(x)) : ['league', 'knockout', 'group_playoff']; };
const STEPS = ['basic', 'category', 'dates', 'limits', 'registration', 'fee', 'rules', 'schedule', 'referees', 'contact', 'docs', 'review'];
const TB = ['points', 'h2h', 'diff', 'for', 'wins', 'buchholz', 'sb'];
const DAYS = [1, 2, 3, 4, 5, 6, 0];

export async function wizardView(ctx) {
  const v = mountApp('/app/competition/new');
  const isNew = ctx.params.id === 'new' || !ctx.params.id;
  let comp = { title: '', description: '', format: 'league', category: { entry: 'team' }, rules: { points: { win: 3, draw: 1, loss: 0 }, tiebreak: ['points', 'h2h', 'diff', 'for'], match_minutes: 60, groups: 2, advance: 2 }, schedule_cfg: { days: [6, 0], times: ['10:00', '12:00', '14:00', '16:00'], fields: 1, rest_minutes: 30 }, min_entrants: 4, max_entrants: 16, team_size_min: 5, team_size_max: 12, fee: 0, currency: 'UZS', visibility: 'public' };
  if (!isNew) { try { comp = (await get(`/competitions/${ctx.params.id}`, { silent: true })).competition; } catch { return navigate('/app/my-competitions'); } }
  let step = Math.min(STEPS.length - 1, Math.max(0, Number(ctx.query.step) || 0));
  let id = isNew ? null : comp.id;
  let venues = []; try { venues = (await get('/venues', { silent: true })).items; } catch { /* */ }
  const draft = (isNew ? JSON.parse(sessionStorage.getItem('st_wiz') || 'null') : null); if (draft) comp = { ...comp, ...draft };

  const input = (label, name, val, attrs = '', hint = '') => `<div class="field"><label>${t(label)}</label><input class="input" name="${name}" value="${esc(val ?? '')}" ${attrs}>${hint ? `<span class="hint">${t(hint)}</span>` : ''}</div>`;
  const sel = (label, name, opts, val) => `<div class="field"><label>${t(label)}</label><select name="${name}">${opts.map(([k, l]) => `<option value="${esc(k)}" ${String(val ?? '') === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;

  const rulesExtra = () => { const r = comp.rules || {}; const sp = state.sports.find((x) => x.id === comp.sport_id); const f = comp.format;
    return `<fieldset class="card" style="margin:1rem 0"><legend><b>${t('rules.source_title')}</b></legend><p class="hint">${t('rules.source_hint')}</p>${input('rules.source', 'rules.source_name', r.source_name ?? sp?.config?.source?.name ?? '', 'maxlength="200"')}<div class="row">${input('rules.version', 'rules.source_version', r.source_version, 'maxlength="60"')}${input('rules.date', 'rules.source_date', r.source_date, 'type="date"')}</div></fieldset>
    ${['knockout', 'double_elimination', 'group_playoff'].includes(f) ? `<label class="check"><input type="checkbox" name="third_place" ${r.third_place ? 'checked' : ''}> ${t('rules.third_place')}</label>` : ''}
    ${f === 'swiss' ? `<div class="row">${input('rules.swiss_rounds', 'rules.swiss_rounds', r.swiss_rounds, 'type="number" min="1" max="20"', 'rules.swiss_hint')}</div>` : ''}
    ${['heats', 'judged'].includes(f) ? `<div class="row3">${input('rules.lanes', 'rules.lanes', r.lanes ?? 8, 'type="number" min="1" max="12"')}${input('rules.per_heat', 'rules.per_heat', r.per_heat, 'type="number" min="0" max="12"')}${input('rules.fastest', 'rules.fastest', r.fastest, 'type="number" min="0" max="24"')}</div><div class="row">${input('rules.finalists', 'rules.finalists', r.finalists, 'type="number" min="2" max="24"')}</div><p class="hint">${t('rules.heats_hint')}</p>` : ''}
    ${sp?.config?.weight_classes ? `${input('wiz.weight_limits', 'weight_limits_txt', (comp.weight_limits || []).join(', '), '', 'wiz.weight_hint')}<label class="check"><input type="checkbox" name="require_weigh_in" ${r.require_weigh_in ? 'checked' : ''}> ${t('rules.require_weigh_in')}</label>` : ''}`; };
  const pane = {
    basic: () => `${input('wiz.title', 'title', comp.title, 'required minlength="3" maxlength="140"')}${sel('wiz.sport', 'sport_id', [['', '—'], ...state.sports.map((s) => [s.id, `${s.icon} ${sportName(s)}`])], comp.sport_id)}${sel('wiz.format', 'format', formatsFor(comp.sport_id).map((f) => [f, t('format.' + f)]), comp.format)}<span class="hint">${t('wiz.format_hint')}</span><div class="field"><label>${t('wiz.description')}</label><textarea name="description" maxlength="4000">${esc(comp.description || '')}</textarea></div>`,
    category: () => `${sel('wiz.entry', 'category.entry', [['team', t('cat.team')], ['individual', t('cat.individual')]], comp.category?.entry)}<div class="row">${input('wiz.age_min', 'category.age_min', comp.category?.age_min, 'type="number" min="3" max="100"')}${input('wiz.age_max', 'category.age_max', comp.category?.age_max, 'type="number" min="3" max="100"')}</div>${sel('profile.gender', 'category.gender', [['any', t('gender.any')], ['male', t('gender.male')], ['female', t('gender.female')]], comp.category?.gender || 'any')}<div class="row">${input('wiz.level', 'category.level', comp.category?.level)}${input('wiz.weight', 'category.weight', comp.category?.weight)}</div>`,
    dates: () => `<div class="row">${input('wiz.start', 'start_date', comp.start_date, 'type="date"')}${input('wiz.end', 'end_date', comp.end_date, 'type="date"')}</div>${sel('filter.region', 'region', [['', '—'], ...REGIONS.map((r) => [r, r])], comp.region)}${sel('wiz.venue', 'venue_id', [['', t('wiz.venue_other')], ...venues.map((x) => [x.id, x.name])], comp.venue_id)}${input('wiz.venue_text', 'venue_text', comp.venue_text, 'maxlength="200"', 'wiz.venue_hint')}`,
    limits: () => `<div class="row">${input('wiz.min_entrants', 'min_entrants', comp.min_entrants, 'type="number" min="2"')}${input('wiz.max_entrants', 'max_entrants', comp.max_entrants, 'type="number" min="2" max="512"')}</div><div class="row">${input('wiz.team_size_min', 'team_size_min', comp.team_size_min, 'type="number" min="1"')}${input('wiz.team_size_max', 'team_size_max', comp.team_size_max, 'type="number" min="1"')}</div><p class="hint">${t('wiz.limits_hint')}</p>`,
    registration: () => `${input('wiz.reg_deadline', 'reg_deadline', comp.reg_deadline ? toLocalInput(comp.reg_deadline) : '', 'type="datetime-local"')}${sel('wiz.visibility', 'visibility', [['public', t('vis.public')], ['invite', t('vis.invite')], ['private', t('vis.private')]], comp.visibility)}<p class="hint">${t('wiz.visibility_hint')}</p>`,
    fee: () => `<div class="row">${input('wiz.fee', 'fee', comp.fee, 'type="number" min="0" step="1000"')}${sel('wiz.currency', 'currency', ['UZS', 'USD', 'RUB', 'EUR'].map((c) => [c, c]), comp.currency)}</div><div class="alert a-info">${icon('info', 18)} ${t('wiz.fee_note')}</div>`,
    rules: () => `<div class="row3">${input('standings.win', 'rules.points.win', comp.rules?.points?.win ?? 3, 'type="number" min="0" max="10"')}${input('standings.draw', 'rules.points.draw', comp.rules?.points?.draw ?? 1, 'type="number" min="0" max="10"')}${input('standings.loss', 'rules.points.loss', comp.rules?.points?.loss ?? 0, 'type="number" min="0" max="10"')}</div>
      <div class="field"><label>${t('standings.tiebreak')}</label><div class="flex">${TB.map((k) => `<label class="check"><input type="checkbox" name="tb_${k}" ${(comp.rules?.tiebreak || []).includes(k) ? 'checked' : ''}> ${t('tiebreak.' + k)}</label>`).join('')}</div><span class="hint">${t('wiz.tiebreak_hint')}</span></div>
      <div class="row3">${input('wiz.match_minutes', 'rules.match_minutes', comp.rules?.match_minutes ?? 60, 'type="number" min="5"')}${input('wiz.groups', 'rules.groups', comp.rules?.groups ?? 2, 'type="number" min="2" max="16"')}${input('wiz.advance', 'rules.advance', comp.rules?.advance ?? 2, 'type="number" min="1" max="8"')}</div><p class="hint">${t('wiz.groups_hint')}</p>
      ${rulesExtra()}<div class="field"><label>${t('comp.regulation')}</label><textarea name="rules.text" rows="6" maxlength="4000">${esc(comp.rules?.text || '')}</textarea></div>`,
    schedule: () => { const s = comp.schedule_cfg || {}; return `<div class="field"><label>${t('wiz.days')}</label><div class="flex">${DAYS.map((d) => `<label class="check"><input type="checkbox" name="day_${d}" ${(s.days || []).includes(d) ? 'checked' : ''}> ${t('day.' + d)}</label>`).join('')}</div></div>${input('wiz.times', 'times', (s.times || []).join(', '), '', 'wiz.times_hint')}<div class="row">${input('wiz.fields', 'schedule_cfg.fields', s.fields ?? 1, 'type="number" min="1" max="20"')}${input('wiz.rest', 'schedule_cfg.rest_minutes', s.rest_minutes ?? 30, 'type="number" min="0"')}</div>`; },
    referees: () => `<div class="alert a-info">${icon('info', 18)} ${t('wiz.referees_note')}</div><div class="card" style="margin-top:1rem"><h3>${t('chief.chief')}</h3><p class="hint">${t('chief.chief_hint')}</p>${id ? `<div id="chiefbox">${spinner()}</div>` : `<div class="alert a-warn">${t('chief.save_first')}</div>`}</div>`,
    contact: () => `${input('wiz.contact', 'contact', comp.contact, 'maxlength="200"')}${input('wiz.banner', 'banner_url', comp.banner_url, 'type="url" placeholder="https://"', 'wiz.banner_hint')}`,
    docs: () => `<div class="alert a-warn">${icon('alert', 18)} ${t('wiz.docs_note')}</div>`,
    review: () => '',
  };
  const readForm = () => {
    const f = $('#wf'); if (!f) return {};
    const data = {};
    $$('[name]', f).forEach((el) => { if (el.type === 'checkbox' || el.name.startsWith('tb_') || el.name.startsWith('day_')) return; let val = el.value; if (el.type === 'number') val = val === '' ? undefined : Number(val); if (val === '') val = el.name === 'venue_id' || el.name === 'sport_id' || el.name === 'reg_deadline' || el.name === 'start_date' || el.name === 'end_date' ? null : ''; if (val !== undefined) setPath(data, el.name, val); });
    if (STEPS[step] === 'rules') {
      setPath(data, 'rules.tiebreak', TB.filter((k) => f.elements['tb_' + k]?.checked));
      if (f.elements.third_place) setPath(data, 'rules.third_place', f.elements.third_place.checked);
      if (f.elements.require_weigh_in) setPath(data, 'rules.require_weigh_in', f.elements.require_weigh_in.checked);
      if (f.elements.weight_limits_txt) { data.weight_limits = String(f.elements.weight_limits_txt.value).split(/[,\s;]+/).filter(Boolean).map(Number).filter((n) => n > 0); delete data.weight_limits_txt; }
    }
    if (STEPS[step] === 'schedule') { setPath(data, 'schedule_cfg.days', DAYS.filter((d) => f.elements['day_' + d]?.checked)); setPath(data, 'schedule_cfg.times', String(f.elements.times.value).split(/[,\s]+/).filter(Boolean)); delete data.times; }
    if (data.reg_deadline) data.reg_deadline = new Date(data.reg_deadline).toISOString();
    if (data.sport_id) { const ok = formatsFor(data.sport_id); if (!ok.includes(data.format || comp.format)) data.format = ok[0]; }
    return data;
  };
  const merge = (data) => { for (const k of Object.keys(data)) comp[k] = (data[k] && typeof data[k] === 'object' && !Array.isArray(data[k])) ? { ...(comp[k] || {}), ...data[k] } : data[k]; if (data.rules?.points) comp.rules.points = data.rules.points; };
  const persist = async (data) => {
    if (!Object.keys(data).length) return true;
    merge(data);
    const body = { ...data }; if (body.rules) body.rules = { ...comp.rules, ...body.rules }; if (body.category) body.category = { ...comp.category, ...body.category };
    try {
      if (!id) { if (!comp.title || comp.title.length < 3) { sessionStorage.setItem('st_wiz', JSON.stringify(comp)); return step > 0 ? true : true; } const r = await post('/competitions', { ...comp, ...body }); id = r.competition.id; comp.id = id; sessionStorage.removeItem('st_wiz'); history.replaceState({}, '', `/app/competition/${id}/edit?step=${step}`); }
      else await patch(`/competitions/${id}`, body);
      return true;
    } catch { return false; }
  };
  const missing = () => { const m = []; if (!comp.title || comp.title.length < 3) m.push(['title', 0]); if (!comp.sport_id) m.push(['sport_id', 0]); if (!comp.start_date) m.push(['start_date', 2]); if (!comp.end_date) m.push(['end_date', 2]); if (!comp.venue_id && !comp.venue_text) m.push(['venue', 2]); if (!comp.max_entrants) m.push(['max_entrants', 3]); return m; };

  const draw = () => { drawInner(); afterDraw(); };
  const afterDraw = async () => {
    const sp = $('#wf [name=sport_id]'); if (sp) sp.onchange = () => { const fs = formatsFor(sp.value); const fsel = $('#wf [name=format]'); fsel.innerHTML = fs.map((x) => `<option value="${x}">${t('format.' + x)}</option>`).join(''); };
    const box = $('#chiefbox'); if (box) { const [d] = await Promise.all([get('/chief-referees', { silent: true }).catch(() => ({ items: [] }))]); box.innerHTML = `<select id="chiefsel"><option value="">${t('chief.none')}</option>${d.items.map((u) => `<option value="${u.id}" ${comp.chief_referee_id === u.id ? 'selected' : ''}>${esc(u.name)}${u.region ? ' · ' + esc(u.region) : ''}</option>`).join('')}</select><p class="hint">${d.items.length ? t('chief.pick_hint') : t('chief.no_chiefs')}</p>`; $('#chiefsel').onchange = async (e) => { try { await post(`/competitions/${id}/chief`, { user_id: e.target.value || null }); comp.chief_referee_id = e.target.value || null; toast(t('common.saved')); } catch { /* toast */ } }; }
  };
  const drawInner = () => {
    const key = STEPS[step];
    v.innerHTML = `<div class="page-head"><h1>${isNew && !id ? t('nav.new_competition') : esc(comp.title || t('nav.new_competition'))}</h1><span class="muted small" id="saved"></span></div>
      <div class="wizard"><ol class="steps">${STEPS.map((k, i) => `<li class="${i === step ? 'on' : ''} ${i < step ? 'done' : ''}"><button type="button" data-go="${i}"><b>${i + 1}</b><span>${t('wiz.s_' + k)}</span></button></li>`).join('')}</ol>
      <form class="card" id="wf" novalidate><h2>${step + 1}. ${t('wiz.s_' + key)}</h2><p class="muted">${t('wiz.d_' + key)}</p>${key === 'review' ? reviewHtml() : pane[key]()}
      <div class="flex between" style="margin-top:1.5rem"><button type="button" class="btn btn-light" id="prev" ${step ? '' : 'disabled'}>${icon('back', 16)} ${t('common.back')}</button><div class="flex"><button type="button" class="btn btn-light" id="saveclose">${t('wiz.save_exit')}</button>${key === 'review' ? `<button type="button" class="btn btn-primary" id="publish">${t('wiz.publish')}</button>` : `<button type="submit" class="btn btn-primary">${t('common.next')} ${icon('chev', 16)}</button>`}</div></div></form></div>`;
  };
  const reviewHtml = () => { const miss = missing(); return `${miss.length ? `<div class="alert a-warn">${icon('alert', 18)}<div><b>${t('wiz.incomplete')}</b><br>${miss.map(([f, s]) => `<a href="#" data-go="${s}">${t('wiz.f_' + f)}</a>`).join(', ')}</div></div>` : `<div class="alert a-ok">${icon('check', 18)} ${t('wiz.ready')}</div>`}
    <div class="list" style="margin-top:1rem">${[['wiz.title', comp.title], ['wiz.sport', sportName(state.sports.find((s) => s.id === comp.sport_id))], ['wiz.format', t('format.' + comp.format)], ['wiz.dates', `${fmtDate(comp.start_date)} – ${fmtDate(comp.end_date)}`], ['wiz.venue', venues.find((x) => x.id === comp.venue_id)?.name || comp.venue_text], ['wiz.max_entrants', comp.max_entrants], ['wiz.fee', fmtMoney(comp.fee, comp.currency)], ['wiz.visibility', t('vis.' + comp.visibility)]].map(([l, val]) => `<div class="flex between"><span class="muted">${t(l)}</span><b>${esc(val || '—')}</b></div>`).join('')}</div><p class="hint">${t('wiz.publish_note')}</p>`; };

  const go = async (to) => { const ok = await persist(readForm()); if (!ok) return; step = to; history.replaceState({}, '', location.pathname + `?step=${step}`); draw(); window.scrollTo(0, 0); $('#saved').textContent = id ? t('wiz.autosaved') : ''; };
  draw();
  v.onclick = async (e) => {
    const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); return go(Number(g.dataset.go)); }
    if (e.target.closest('#prev')) return go(step - 1);
    if (e.target.closest('#saveclose')) { if (await persist(readForm())) { toast(t('common.saved')); navigate(id ? `/app/competition/${id}` : '/app/my-competitions'); } }
    if (e.target.closest('#publish')) {
      if (missing().length) return toast(t('wiz.incomplete'), 'warn');
      if (!id && !(await persist({ title: comp.title }))) return;
      const target = state.config.features.require_review ? 'review' : 'registration_open';
      try { await post(`/competitions/${id}/status`, { status: state.config.features.require_review ? 'review' : 'published' }); if (target === 'registration_open') await post(`/competitions/${id}/status`, { status: 'registration_open' }); toast(t(target === 'review' ? 'wiz.sent_review' : 'wiz.published')); navigate(`/app/competition/${id}`); } catch { /* toast */ }
    }
  };
  v.onsubmit = async (e) => { e.preventDefault(); if (STEPS[step] === 'basic' && !($('#wf [name=title]').value.trim().length >= 3)) return toast(t('err.invalid_title'), 'err'); await go(step + 1); };
}

// ---------- Musobaqani boshqarish ----------
const TABS = ['overview', 'applications', 'schedule', 'results', 'standings', 'appeals'];
export async function manageView(ctx) {
  const v = mountApp('/app/my-competitions');
  v.innerHTML = spinner();
  const id = ctx.params.id;
  let data; try { data = await get(`/competitions/${id}`, { silent: true }); } catch { return navigate('/app/my-competitions'); }
  let c = data.competition; let transitions = data.transitions; let tab = TABS.includes(ctx.query.tab) ? ctx.query.tab : 'overview';
  const reload = async () => { data = await get(`/competitions/${id}`); c = data.competition; transitions = data.transitions; head(); show(tab); };
  const head = () => {
    v.innerHTML = `<div class="page-head"><div><a class="small muted" href="/app/my-competitions" data-link>${icon('back', 14)} ${t('nav.my_competitions')}</a><h1 style="margin-top:.2rem">${esc(c.title)} ${badge(c.status)}</h1></div><div class="flex"><a class="btn btn-light" href="/competitions/${c.id}" data-link>${icon('eye', 16)} ${t('comp.public_view')}</a><a class="btn btn-light" href="/app/competition/${c.id}/edit" data-link>${icon('edit', 16)} ${t('common.edit')}</a></div></div>
    <div class="tabs" id="mt">${TABS.map((k) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t('manage.' + k)}${k === 'applications' && c.pending ? ` <span class="badge b-amber">${c.pending}</span>` : ''}</button>`).join('')}</div><div id="mc"></div>`;
    $('#mt').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; $$('#mt button').forEach((x) => x.classList.toggle('on', x === b)); history.replaceState({}, '', `?tab=${tab}`); show(tab); } };
  };
  const box = () => $('#mc');
  const show = async (k) => { box().innerHTML = spinner(); try { await TAB[k](box()); } catch (e) { console.error(e); box().innerHTML = empty(t('err.generic')); } };

  const TAB = {
    async overview(b) {
      const reasonNeeded = ['cancelled', 'postponed', 'suspended'];
      b.innerHTML = `<div class="grid g2"><div class="card"><h3>${t('manage.status')}</h3><p>${badge(c.status)}</p><div class="flex">${transitions.map((s) => `<button class="btn ${s === 'cancelled' ? 'btn-danger' : 'btn-light'} btn-sm" data-st="${s}">${t('status.' + s)}</button>`).join('') || `<span class="muted">${t('manage.no_transitions')}</span>`}</div></div>
        <div class="card"><h3>${t('comp.details')}</h3><div class="list small"><div class="flex between"><span class="muted">${t('comp.entrants')}</span><b>${c.entrants} / ${c.max_entrants}</b></div><div class="flex between"><span class="muted">${t('wiz.dates')}</span><b>${fmtDate(c.start_date)} – ${fmtDate(c.end_date)}</b></div><div class="flex between"><span class="muted">${t('wiz.fee')}</span><b>${fmtMoney(c.fee, c.currency)}</b></div>${c.invite_code ? `<div class="flex between"><span class="muted">${t('comp.invite_link')}</span><code>${esc(c.invite_code)}</code></div>` : ''}</div></div></div>
        <div class="card" style="margin-top:1rem"><h3>${t('manage.export')}</h3><div class="flex"><a class="btn btn-light" href="/api/competitions/${c.id}/export?type=applications" download>${icon('download', 16)} ${t('manage.exp_apps')}</a><a class="btn btn-light" href="/api/competitions/${c.id}/export?type=matches" download>${icon('download', 16)} ${t('manage.exp_matches')}</a><a class="btn btn-light" href="/api/competitions/${c.id}/export?type=standings" download>${icon('download', 16)} ${t('manage.exp_standings')}</a></div></div>
        <div class="card" style="margin-top:1rem"><h3>${t('manage.danger')}</h3><button class="btn btn-danger" id="delc">${t('common.delete')}</button></div>`;
      b.onclick = async (e) => {
        const s = e.target.closest('[data-st]');
        try {
          if (s) { let reason; if (reasonNeeded.includes(s.dataset.st)) { reason = await promptBox(t('status.' + s.dataset.st), t('manage.reason')); if (!reason) return; } else if (!(await confirmBox(t('status.' + s.dataset.st), t('manage.confirm_status')))) return; await post(`/competitions/${id}/status`, { status: s.dataset.st, reason: reason?.v ?? reason }); toast(t('common.done')); reload(); }
          if (e.target.closest('#delc') && await confirmBox(t('common.delete'), t('manage.delete_confirm'), { danger: true })) { await del(`/competitions/${id}`); navigate('/app/my-competitions'); }
        } catch (err) { if (err?.data?.fields) toast(t('wiz.incomplete') + ': ' + err.data.fields.join(', '), 'err'); }
      };
    },

    async applications(b) {
      const d = await get(`/competitions/${id}/applications`);
      const H = [t('app.entrant'), t('app.applicant'), t('filter.status'), t('app.payment'), ''];
      b.innerHTML = d.items.length ? tableWrap(H, d.items.map((a) => trow([`<b>${esc(a.entrant_name)}</b>${a.members ? ` <span class="small muted">(${a.members})</span>` : ''}`, a.applicant ? `${esc(a.applicant.name)}<div class="small muted">${esc(a.applicant.phone || a.applicant.email)}</div>` : '—', badge(a.status) + (a.reject_reason ? `<div class="small muted">${esc(a.reject_reason)}</div>` : ''), Number(c.fee) > 0 ? `<span class="badge ${a.payment_status === 'PAID' ? 'b-green' : 'b-amber'}">${t('pay.' + a.payment_status)}</span>` : '—',
        `<div class="flex">${Number(c.fee) > 0 && a.payment_status !== 'PAID' && !['cancelled', 'rejected'].includes(a.status) ? `<button class="btn btn-light btn-sm" data-pay="${a.id}:PAID">${t('pay.mark_paid')}</button>` : ''}${a.payment_status === 'PAID' ? `<button class="btn btn-ghost btn-sm" data-pay="${a.id}:REFUNDED">${t('pay.refund')}</button>` : ''}${['pending', 'waitlist'].includes(a.status) ? `<button class="btn btn-primary btn-sm" data-ap="${a.id}:approved">${t('app.approve')}</button>` : ''}${['pending', 'waitlist', 'approved'].includes(a.status) ? `<button class="btn btn-light btn-sm" data-ap="${a.id}:rejected">${t('app.reject')}</button>` : ''}</div>`], H)).join('')) + `<p class="hint">${t('pay.manual_note')}</p>` : empty(t('app.none_comp'), '📝');
      b.onclick = async (e) => {
        const p = e.target.closest('[data-pay]'), a = e.target.closest('[data-ap]');
        try {
          if (p) { const [aid, status] = p.dataset.pay.split(':'); const reason = await promptBox(t('pay.' + (status === 'PAID' ? 'mark_paid' : 'refund')), t('pay.reason')); if (!reason) return; await post(`/applications/${aid}/payment`, { status, reason: reason.v ?? reason }); toast(t('common.done')); TAB.applications(b); }
          if (a) { const [aid, status] = a.dataset.ap.split(':'); let reason; if (status === 'rejected') { reason = await promptBox(t('app.reject'), t('manage.reason')); if (!reason) return; } await patch(`/applications/${aid}`, { status, reason: reason?.v ?? reason }); toast(t('common.done')); TAB.applications(b); }
        } catch { /* toast */ }
      };
    },

    async schedule(b) {
      const [rv0, refs] = await Promise.all([get(`/competitions/${id}/review`), get('/referees')]);
      const items = rv0.matches; const draft = rv0.schedule_status !== 'approved';
      const can = ['registration_open', 'registration_closed', 'scheduled'].includes(c.status);
      const bad = (x) => rv0.conflict_of_interest.includes(x.id) || rv0.conflicts.some((k) => k.match_ids.includes(x.id));
      const stat = items.length ? `<span class="badge ${draft ? 'b-amber' : 'b-green'}">${t('sched.' + (rv0.schedule_status || 'draft'))}</span>` : '';
      b.innerHTML = `<div class="card flex between"><div><h3 style="margin:0">${t('manage.gen_title')} ${stat}</h3><p class="muted small" style="margin:.2rem 0 0">${t('manage.gen_hint')}</p></div><div class="flex">
          ${c.format === 'swiss' && items.length ? `<button class="btn btn-light" id="swiss">${t('swiss.next')}</button>` : ''}${c.format === 'group_playoff' ? `<button class="btn btn-light" id="playoff">${t('manage.playoff')}</button>` : ''}${['heats', 'judged'].includes(c.format) && items.length ? `<button class="btn btn-light" id="final">${t('event.make_final')}</button>` : ''}
          ${items.length ? `<a class="btn btn-light" href="/app/competition/${id}/review" data-link>${t('chief.review')}</a>` : ''}<button class="btn btn-primary" id="gen" ${can ? '' : 'disabled'}>${icon('calendar', 16)} ${items.length ? t('manage.regen') : t('manage.generate')}</button></div></div>
        ${items.length && draft ? `<div class="alert a-warn" style="margin-top:1rem">${icon('alert', 18)} ${rv0.approver === 'chief_referee' ? t('sched.await_chief') : t('sched.await_self')}${rv0.note ? `<br><b>${t('chief.changes_requested')}:</b> ${esc(rv0.note)}` : ''}</div>` : ''}
        ${!rv0.chief_referee_id && items.length ? `<div class="alert a-info" style="margin-top:1rem">${icon('info', 18)} ${t('chief.fallback_notice')}</div>` : ''}
        <div id="conf"></div><div class="card" style="padding:0;margin-top:1rem">${items.length ? items.map((x) => `<div class="${bad(x) ? 'warn-row' : ''}">${matchRow({ ...x, sport: c.sport?.code }, { actions: `${x.label ? `<span class="badge">${esc(x.label)}</span>` : ''}${x.referee_name ? `<span class="small muted">${esc(x.referee_name)}</span>` : ''}${x.status !== 'completed' && x.status !== 'cancelled' ? `<button class="btn btn-light btn-sm" data-edit="${x.id}">${icon('edit', 14)}</button>` : ''}` })}</div>`).join('') : empty(t('comp.no_schedule'), '🗓️')}</div>`;
      b.onclick = async (e) => {
        try {
          if (e.target.closest('#gen')) {
            const r = await modal({ title: t('manage.generate'), body: `<p class="muted small">${t('manage.pick_refs')}</p><div class="list" style="max-height:260px;overflow:auto">${refs.items.length ? refs.items.map((r) => `<label class="check"><input type="checkbox" name="ref_${r.id}"> ${esc(r.name)} <span class="muted small">${esc(r.region || '')}</span>${r.sport_ok === false ? ` <span class="badge b-amber">${t('chief.sport_mismatch')}</span>` : ''}</label>`).join('') : `<span class="muted">${t('manage.no_refs')}</span>`}</div>`, actions: [{ label: t('common.cancel') }, { label: t('manage.generate'), cls: 'btn-primary', submit: async (d) => { try { const ids = Object.keys(d).filter((k) => d[k] && k.startsWith('ref_')).map((k) => k.slice(4)); const res = await post(`/competitions/${id}/schedule`, { referee_ids: ids }); toast(t('manage.generated', { n: res.matches?.length ?? res.count ?? '' })); return true; } catch { return false; } } }] });
            if (r) reload();
          }
          if (e.target.closest('#playoff')) { await post(`/competitions/${id}/playoff`); toast(t('common.done')); reload(); }
          if (e.target.closest('#swiss')) { await post(`/competitions/${id}/swiss/next`); toast(t('common.done')); reload(); }
          if (e.target.closest('#final')) { await post(`/competitions/${id}/final`); toast(t('common.done')); reload(); }
          const ed = e.target.closest('[data-edit]');
          if (ed) { const x = items.find((i) => i.id === ed.dataset.edit); if (await editMatch(x, refs.items)) { toast(t('common.saved')); TAB.schedule(b); } }
        } catch (err) { if (err?.data?.conflicts) $('#conf').innerHTML = `<div class="alert a-err" style="margin-top:1rem">${icon('alert', 18)}<div><b>${t('manage.conflict')}</b><br>${err.data.conflicts.map((cf) => esc(tr('conflict.' + cf.type, cf.type))).join('<br>')}</div></div>`; }
      };
    },

    async results(b) {
      const m = await get(`/competitions/${id}/matches`);
      const items = m.items.map((x) => ({ ...x, sport: c.sport?.code, stage: x.stage }));
      const pend = items.filter((x) => x.status === 'submitted'); const rest = items.filter((x) => x.status !== 'submitted');
      const btn = (x) => x.status === 'submitted' ? `<button class="btn btn-primary btn-sm" data-cf="${x.id}">${t('result.confirm')}</button><button class="btn btn-light btn-sm" data-rj="${x.id}">${t('result.reject')}</button>` : x.status === 'completed' ? `<button class="btn btn-ghost btn-sm" data-ro="${x.id}">${t('result.reopen')}</button>` : ((x.a_id && x.b_id || x.entries) && x.status !== 'cancelled' ? `<button class="btn btn-light btn-sm" data-en="${x.id}">${t('match.enter_result')}</button>` : '');
      b.innerHTML = `<h3>${t('dash.o_submitted')}</h3><div class="card" style="padding:0">${pend.length ? pend.map((x) => matchRow(x, { actions: btn(x) })).join('') : empty(t('match.none'), '✅')}</div><h3 style="margin-top:1.5rem">${t('manage.all_matches')}</h3><div class="card" style="padding:0">${rest.length ? rest.map((x) => matchRow(x, { actions: btn(x) })).join('') : empty(t('match.none'))}</div>`;
      b.onclick = async (e) => {
        const g = (a) => e.target.closest(`[${a}]`);
        try {
          if (g('data-cf')) { await post(`/matches/${g('data-cf').dataset.cf}/confirm`); toast(t('common.done')); reload(); }
          else if (g('data-rj')) { const r = await promptBox(t('result.reject'), t('manage.reason')); if (r) { await post(`/matches/${g('data-rj').dataset.rj}/reject-result`, { reason: r.v ?? r }); reload(); } }
          else if (g('data-ro')) { if (await confirmBox(t('result.reopen'), t('result.reopen_confirm'))) { await post(`/matches/${g('data-ro').dataset.ro}/reopen`); reload(); } }
          else if (g('data-en')) { const x = items.find((i) => i.id === g('data-en').dataset.en); if (await openResultModal(x, { organizer: true })) { toast(t('common.saved')); reload(); } }
        } catch { /* toast */ }
      };
    },

    async standings(b) {
      const [s0, m] = await Promise.all([get(`/competitions/${id}/standings`), get(`/competitions/${id}/matches`)]);
      b.innerHTML = `${championsBlock(s0.champions?.length ? s0.champions : (s0.champion ? [{ name: s0.champion }] : []))}${swissInfo(s0.swiss)}${bracket(m.items) ? `<div class="card"><h3>${t('comp.bracket')}</h3>${bracket(m.items)}</div>` : ''}${rankingTable(s0.ranking, c.sport?.code)}${s0.table?.length ? standingsTable(s0.table, s0.rules, { swiss: c.format === 'swiss' }) : ''}`;
    },

    async appeals(b) {
      const d = await get('/organizer/appeals'); const items = d.items.filter((x) => x.competition_id === id);
      b.innerHTML = items.length ? items.map((r) => `<div class="card" style="margin-bottom:.8rem"><div class="flex between"><b>${esc(r.reason)}</b>${badge(r.status, 'rstatus')}</div><div class="small muted">${fmtDateTime(r.created_at)}</div>${r.resolution ? `<p class="small">${esc(r.resolution)}</p>` : ''}${r.status === 'open' ? `<div class="flex" style="margin-top:.5rem"><button class="btn btn-primary btn-sm" data-dec="${r.id}:resolved">${t('mod.resolve')}</button><button class="btn btn-light btn-sm" data-dec="${r.id}:dismissed">${t('mod.dismiss')}</button></div>` : ''}</div>`).join('') : empty(t('appeals.none'), '🏳️');
      b.onclick = (e) => decideAppeal(e, () => TAB.appeals(b));
    },
  };
  head(); show(tab);
}

async function decideAppeal(e, reload) {
  const b = e.target.closest('[data-dec]'); if (!b) return; const [rid, status] = b.dataset.dec.split(':');
  const r = await promptBox(t('appeals.decide'), t('mod.resolution')); if (!r) return;
  try { await post(`/appeals/${rid}/decide`, { status, resolution: r.v ?? r }); toast(t('common.done')); reload(); } catch { /* toast */ }
}

export async function appealsView() {
  const v = mountApp('/app/appeals');
  const draw = async () => {
    const d = await get('/organizer/appeals');
    v.innerHTML = `<div class="page-head"><h1>${t('nav.appeals')}</h1></div>${d.items.length ? d.items.map((r) => `<div class="card" style="margin-bottom:.8rem"><div class="flex between"><b>${esc(r.competition || '')}</b>${badge(r.status, 'rstatus')}</div><p>${esc(r.reason)}</p><div class="small muted">${fmtDateTime(r.created_at)}</div>${r.resolution ? `<p class="small"><b>${t('mod.resolution')}:</b> ${esc(r.resolution)}</p>` : ''}${r.status === 'open' ? `<div class="flex"><button class="btn btn-primary btn-sm" data-dec="${r.id}:resolved">${t('mod.resolve')}</button><button class="btn btn-light btn-sm" data-dec="${r.id}:dismissed">${t('mod.dismiss')}</button></div>` : ''}</div>`).join('') : empty(t('appeals.none'), '🏳️')}`;
  };
  await draw(); v.onclick = (e) => decideAppeal(e, draw);
}

// ---------- Maydonlar (tashkilotchi) ----------
export async function organizerVenuesView(ctx) {
  const v = mountApp('/app/venues');
  v.innerHTML = `<div id="view-inner"></div>`;
  const inner = $('#view-inner');
  inner.id = 'view';
  await venuesView(ctx, { shell: true });
  $('#view .page-head')?.insertAdjacentHTML('beforeend', `<button class="btn btn-primary" id="addv">${icon('plus', 16)} ${t('venue.add')}</button>`);
  $('#addv')?.addEventListener('click', async () => {
    const r = await modal({ title: t('venue.add'), wide: true, body: `<div class="field"><label>${t('venue.name')}</label><input class="input" name="name"></div><div class="field"><label>${t('venue.address')}</label><input class="input" name="address"></div><div class="row"><div class="field"><label>${t('filter.region')}</label><select name="region"><option value="">—</option>${REGIONS.map((x) => `<option>${x}</option>`).join('')}</select></div><div class="field"><label>${t('venue.kind')}</label><select name="kind">${['stadium', 'hall', 'field', 'complex'].map((k) => `<option value="${k}">${t('venue.k_' + k)}</option>`).join('')}</select></div></div><div class="row"><div class="field"><label>Lat</label><input class="input" name="lat" type="number" step="any" placeholder="41.3111"></div><div class="field"><label>Lng</label><input class="input" name="lng" type="number" step="any" placeholder="69.2797"></div></div><div class="row"><div class="field"><label>${t('venue.fields')}</label><input class="input" name="fields" type="number" min="1" value="1"></div><div class="field"><label>${t('venue.hours')}</label><input class="input" name="working_hours" placeholder="08:00–22:00"></div></div><div class="field"><label>${t('venue.phone')}</label><input class="input" name="phone"></div><p class="hint">${t('venue.coord_hint')}</p>`, actions: [{ label: t('common.cancel') }, { label: t('common.create'), cls: 'btn-primary', submit: async (d) => { try { Object.keys(d).forEach((k) => d[k] === '' && delete d[k]); await post('/venues', d); return true; } catch { return false; } } }] });
    if (r) { toast(t('common.saved')); organizerVenuesView(ctx); }
  });
}

void debounce; void getPath; void fmtNum; void compCard;
