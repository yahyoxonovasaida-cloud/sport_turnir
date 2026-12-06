import { sportIco } from '../components.js';
import { $, $$, esc, icon, state, toast, modal, confirmBox, promptBox, badge, fmtDate, fmtDateTime, fmtNum, empty, spinner, sportName, debounce, fullName } from '../core.js';
import { t, tr } from '../i18n.js';
import { api, get, post, patch } from '../api.js';
import { navigate } from '../router.js';
import { mountApp } from '../layout.js';
import { areaChart, donutChart, kpi, tableWrap, tr as trow } from '../components.js';

const reasonOf = (r) => (r && typeof r === 'object' ? r.v : r);

// ---------- Super Admin boshqaruv paneli ----------
export async function adminDashboard() {
  const v = mountApp('/app');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.dashboard')}</h1></div>${spinner()}`;
  const [d, demo] = await Promise.all([get('/admin/kpis'), get('/admin/demo/status', { silent: true }).catch(() => ({ loaded: false, users: 0, competitions: 0 }))]); const k = d.kpis;
  const months = Object.entries(d.monthly_registrations).sort(); const max = Math.max(1, ...months.map(([, n]) => n));
  const sports = Object.entries(d.competitions_by_sport); const smax = Math.max(1, ...sports.map(([, n]) => n));
  const rev = Object.entries(k.revenue || {}).map(([c, n]) => `${fmtNum(n)} ${c}`).join(', ') || '0';
  v.innerHTML = `<div class="page-head"><h1>${t('nav.dashboard')}</h1></div>
    <div class="kpis">${kpi({ v: k.users, l: t('adm.users'), ic: 'users', href: '/app/admin/users' })}${kpi({ v: k.participants, l: t('role.participant'), ic: 'user', href: '/app/admin/users?role=participant' })}${kpi({ v: k.organizers, l: t('role.organizer'), ic: 'trophy', href: '/app/admin/users?role=organizer' })}${kpi({ v: k.referees, l: t('role.referee'), ic: 'flag', href: '/app/admin/users?role=referee' })}${kpi({ v: k.competitions, l: t('nav.competitions'), ic: 'trophy', href: '/app/admin/competitions' })}${kpi({ v: k.live_matches, l: t('adm.live'), ic: 'play', color: 'green', href: '/app/admin/competitions' })}${kpi({ v: k.teams, l: t('nav.teams'), ic: 'users', href: '/app/admin/users' })}${kpi({ v: k.paid_transactions, l: t('adm.paid'), ic: 'money', href: '/app/admin/payments' })}${kpi({ v: k.open_reports, l: t('adm.reports'), ic: 'shield', color: k.open_reports ? 'red' : '', href: '/app/moderation' })}</div>
    <p class="muted small" style="margin-top:.6rem">${t('adm.revenue')}: <b>${esc(rev)}</b> <span class="hint">(${t('adm.revenue_note')})</span></p>
    <div class="grid g2" style="margin-top:1rem"><div class="card chart-card"><h3>${t('adm.reg_chart')}</h3>${areaChart(months.map(([m, n]) => ({ label: m.slice(5), value: n })))}</div>
    <div class="card chart-card"><h3>${t('adm.by_sport')}</h3>${donutChart(sports.map(([c, n]) => { const s = state.sports.find((x) => x.code === c); return { label: `${sportName(s) || c}`, value: n }; }))}</div></div>
    <div class="card" style="margin-top:1rem"><div class="card-title"><div><h3 style="margin:0">${t('demo.title')}</h3><p class="muted small" style="margin:.2rem 0 0">${t('demo.sub')}</p></div><div class="flex"><span class="badge ${demo.loaded ? 'b-green' : ''}" id="demo-state">${demo.loaded ? t('demo.state_on', { u: demo.users, c: demo.competitions }) : t('demo.state_off')}</span><button class="btn btn-primary btn-sm" id="demo-load" ${demo.loaded ? 'disabled' : ''}>${t('demo.load')}</button><button class="btn btn-light btn-sm" id="demo-clear" ${demo.loaded ? '' : 'disabled'}>${t('demo.clear')}</button></div></div>${demo.loaded ? `<p class="hint">${t('demo.no_dupe')}</p>` : ''}</div>`;
  $('#demo-load').onclick = async (e) => {
    if (!(await confirmBox(t('demo.title'), t('demo.confirm')))) return;
    e.target.disabled = true;
    try {
      const r = await post('/admin/demo/load', {});
      await modal({ title: t('demo.done'), wide: true, body: `<p class="small">${t('demo.note', { pw: '<b>' + esc(r.password) + '</b>' })}</p>${r.warnings?.length ? `<p class="small" style="color:#b45309">${esc(r.warnings.join('; '))}</p>` : ''}<div class="table-wrap"><table class="tbl"><thead><tr><th>${t('adm.role')}</th><th>Email</th></tr></thead><tbody>${r.credentials.map((c) => `<tr><td>${t('role.' + c.role)}</td><td><code>${esc(c.email)}</code></td></tr>`).join('')}</tbody></table></div>`, actions: [{ label: t('common.close'), cls: 'btn-primary', value: true }] });
      adminDashboard();
    } catch { e.target.disabled = false; }
  };
  $('#demo-clear').onclick = async () => {
    if (!(await confirmBox(t('demo.title'), t('demo.clear_confirm'), { danger: true }))) return;
    try { const r = await post('/admin/demo/clear', {}); toast(t('demo.cleared', { n: r.users })); adminDashboard(); } catch { /* xato api.js tomonidan ko'rsatiladi */ }
  };
}

export async function adminUsersView(ctx) {
  const v = mountApp('/app/admin/users');
  let q = '', role = ctx.query.role || '', status = '', page = 1;
  v.innerHTML = `<div class="page-head"><h1>${t('adm.users')}</h1></div><div class="card filters"><div class="field grow2"><label>${t('common.search')}</label><input class="input" id="uq"></div><div class="field"><label>${t('adm.role')}</label><select id="ur"><option value="">${t('common.all')}</option>${['participant', 'organizer', 'referee', 'chief_referee', 'moderator', 'superadmin'].map((r) => `<option value="${r}" ${r === role ? 'selected' : ''}>${t('role.' + r)}</option>`).join('')}</select></div><div class="field"><label>${t('filter.status')}</label><select id="us"><option value="">${t('common.all')}</option>${['active', 'restricted', 'blocked'].map((s) => `<option value="${s}">${t('ustatus.' + s)}</option>`).join('')}</select></div></div><div id="ul" style="margin-top:1rem">${spinner()}</div>`;
  const load = async () => {
    const qs = new URLSearchParams({ q, role, status, page }); for (const [k, val] of [...qs]) if (!val) qs.delete(k);
    const d = await get('/admin/users?' + qs, { silent: true });
    const H = [t('adm.user'), t('adm.role'), t('filter.status'), t('adm.joined'), ''];
    $('#ul').innerHTML = `<p class="muted small">${t('common.found', { n: d.total })}</p>${d.items.length ? tableWrap(H, d.items.map((u) => trow([`<b>${esc(fullName(u))}</b><div class="small muted">${esc(u.email)}</div>`, `<span class="badge b-navy">${t('role.' + u.role)}</span>`, `<span class="badge ${u.status === 'active' ? 'b-green' : u.status === 'blocked' ? 'b-red' : 'b-amber'}">${t('ustatus.' + u.status)}</span>`, fmtDate(u.created_at), `<a class="btn btn-light btn-sm" href="/app/admin/users/${u.id}" data-link>${t('common.open')}</a>`], H)).join('')) + `<div class="flex" style="margin-top:1rem;justify-content:center">${page > 1 ? `<button class="btn btn-light btn-sm" id="pp">${icon('back', 14)}</button>` : ''}<span class="muted">${page}</span>${page * d.size < d.total ? `<button class="btn btn-light btn-sm" id="pn">${icon('chev', 14)}</button>` : ''}</div>` : empty(t('common.nothing_found'))}`;
    $('#pp')?.addEventListener('click', () => { page--; load(); }); $('#pn')?.addEventListener('click', () => { page++; load(); });
  };
  $('#uq').oninput = debounce((e) => { q = e.target.value; page = 1; load(); }, 350);
  $('#ur').onchange = (e) => { role = e.target.value; page = 1; load(); }; $('#us').onchange = (e) => { status = e.target.value; page = 1; load(); };
  load();
}

export async function adminUserView(ctx) {
  const v = mountApp('/app/admin/users');
  const d = await get(`/admin/users/${ctx.params.id}`); const u = d.user;
  const self = u.id === state.user.id;
  v.innerHTML = `<div class="page-head"><div><a class="small muted" href="/app/admin/users" data-link>${icon('back', 14)} ${t('adm.users')}</a><h1>${esc(fullName(u))} <span class="badge b-navy">${t('role.' + u.role)}</span></h1></div>${self ? '' : `<div class="flex"><button class="btn btn-light" id="chrole">${t('adm.change_role')}</button><button class="btn btn-light" id="chstatus">${t('adm.change_status')}</button>${u.is_admin ? '' : `<button class="btn btn-danger" id="deluser">${icon('trash', 16)} ${t('adm.delete_user')}</button>`}</div>`}</div>
    <div class="grid g2"><div class="card"><h3>${t('nav.settings')}</h3><div class="list small"><div class="flex between"><span class="muted">Email</span><b>${esc(u.email)}</b></div><div class="flex between"><span class="muted">${t('auth.phone')}</span><b>${esc(u.phone || '—')}</b></div><div class="flex between"><span class="muted">${t('filter.region')}</span><b>${esc(u.region || '—')}</b></div><div class="flex between"><span class="muted">${t('filter.status')}</span><b>${t('ustatus.' + u.status)}</b></div><div class="flex between"><span class="muted">${t('adm.joined')}</span><b>${fmtDate(u.created_at)}</b></div><div class="flex between"><span class="muted">${t('nav.teams')}</span><b>${d.teams}</b></div></div></div>
    <div class="card"><h3>${t('adm.sessions')}</h3>${d.sessions.length ? `<div class="list small">${d.sessions.map((s) => `<div class="flex between"><span>${esc((s.user_agent || '').slice(0, 40))}</span><span class="muted">${esc(s.ip || '')}</span></div>`).join('')}</div>` : empty(t('notif.none'))}</div></div>
    <div class="grid g2" style="margin-top:1rem"><div class="card"><h3>${t('nav.applications')} (${d.applications.length})</h3>${d.applications.slice(0, 8).map((a) => `<div class="flex between small"><span>${esc(a.entrant_name)}</span>${badge(a.status)}</div>`).join('') || empty(t('app.none'))}</div>
    <div class="card"><h3>${t('nav.competitions')} (${d.competitions.length})</h3>${d.competitions.map((c) => `<div class="flex between small"><a href="/competitions/${c.id}" data-link>${esc(c.title)}</a>${badge(c.status)}</div>`).join('') || empty(t('comp.none_mine'))}</div></div>
    <div class="card" style="margin-top:1rem"><h3>${t('adm.mod_history')}</h3>${d.moderation_history.length ? d.moderation_history.map((a) => `<div class="small flex between"><span>${esc(tr('act.' + a.action, a.action))} — ${esc(a.reason || '')}</span><span class="muted">${fmtDateTime(a.created_at)}</span></div>`).join('') : empty(t('notif.none'))}</div>
    <div class="card" style="margin-top:1rem"><h3>${t('adm.activity')}</h3>${d.activity.slice(0, 15).map((a) => `<div class="small flex between"><span>${esc(tr('act.' + a.action, a.action))}</span><span class="muted">${esc(a.ip || '')} · ${fmtDateTime(a.created_at)}</span></div>`).join('') || empty(t('notif.none'))}</div>`;
  const change = async (title, field, opts) => {
    const r = await modal({ title, body: `<div class="field"><select name="val">${opts.map(([k, l]) => `<option value="${k}" ${u[field] === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div><div class="field"><label>${t('manage.reason')}</label><textarea name="reason"></textarea></div>`, actions: [{ label: t('common.cancel') }, { label: t('common.save'), cls: 'btn-primary', submit: async (x) => { if (x.reason.trim().length < 3) { toast(t('err.invalid_reason'), 'err'); return false; } try { await patch(`/admin/users/${u.id}`, { [field]: x.val, reason: x.reason }); return true; } catch { return false; } } }] });
    if (r) { toast(t('common.saved')); adminUserView(ctx); }
  };
  $('#chrole')?.addEventListener('click', () => change(t('adm.change_role'), 'role', ['participant', 'organizer', 'referee', 'chief_referee', 'moderator', 'superadmin'].map((r) => [r, t('role.' + r)])));
  $('#deluser')?.addEventListener('click', async () => {
    const r = await modal({ title: t('adm.delete_user'), body: `<div class="alert a-warn">${icon('alert', 18)}<div>${t('adm.delete_warn')}</div></div><div class="field"><label>${t('adm.delete_type', { email: esc(u.email) })}</label><input class="input" name="confirm" autocomplete="off"></div>`, actions: [{ label: t('common.cancel') }, { label: t('adm.delete_forever'), cls: 'btn-danger', submit: async (data) => { await api('DELETE', '/admin/users/' + u.id + '/permanent', { confirm: data.confirm }); return true; } }] });
    if (r) { toast(t('adm.deleted')); navigate('/app/admin/users'); }
  });
  $('#chstatus')?.addEventListener('click', () => change(t('adm.change_status'), 'status', ['active', 'restricted', 'blocked'].map((s) => [s, t('ustatus.' + s)])));
}

export async function adminCompetitionsView() {
  const v = mountApp('/app/admin/competitions');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.competitions')}</h1></div>${spinner()}`;
  const d = await get('/admin/competitions'); const H = [t('wiz.title'), t('adm.organizer'), t('filter.status'), t('comp.entrants'), ''];
  v.innerHTML = `<div class="page-head"><h1>${t('nav.competitions')}</h1></div>${d.items.length ? tableWrap(H, d.items.map((c) => trow([`<a href="/competitions/${c.id}" data-link><b>${esc(c.title)}</b></a>`, esc(c.organizer), badge(c.status) + (c.moderation === 'hidden' ? ` <span class="badge b-red">${t('comp.hidden')}</span>` : ''), `${c.max_entrants}`, fmtDate(c.start_date)], H)).join('')) : empty(t('comp.none_mine'))}`;
}

export async function adminAuditView() {
  const v = mountApp('/app/admin/audit'); let action = '';
  v.innerHTML = `<div class="page-head"><h1>${t('nav.audit')}</h1></div><div class="card"><input class="input" id="aq" placeholder="${esc(t('adm.audit_filter'))}"></div><div id="al" style="margin-top:1rem">${spinner()}</div>`;
  const load = async () => { const d = await get('/admin/audit?limit=200' + (action ? `&action=${encodeURIComponent(action)}` : ''), { silent: true }); const H = [t('adm.when'), t('adm.who'), t('adm.action'), t('adm.entity'), 'IP']; $('#al').innerHTML = d.items.length ? tableWrap(H, d.items.map((a) => trow([fmtDateTime(a.created_at), esc(a.actor_name || '—'), `<code>${esc(a.action)}</code>${a.reason ? `<div class="small muted">${esc(a.reason)}</div>` : ''}`, `${esc(a.entity || '')}`, esc(a.ip || '')], H)).join('')) : empty(t('notif.none'), '📜'); };
  $('#aq').oninput = debounce((e) => { action = e.target.value.trim(); load(); }, 400); load();
}

export async function adminPaymentsView() {
  const v = mountApp('/app/admin/payments');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.payments')}</h1></div>${spinner()}`;
  const d = await get('/admin/payments'); const H = [t('adm.when'), t('app.payment'), t('wiz.fee'), t('adm.provider')];
  v.innerHTML = `<div class="page-head"><h1>${t('nav.payments')}</h1></div><div class="alert a-warn" style="margin-bottom:1rem">${icon('alert', 18)} ${t('adm.pay_note')}</div>${d.items.length ? tableWrap(H, d.items.map((p) => trow([fmtDateTime(p.created_at), `<span class="badge ${p.status === 'PAID' ? 'b-green' : 'b-amber'}">${t('pay.' + p.status)}</span>`, `${fmtNum(p.amount)} ${esc(p.currency)}`, esc(p.provider || '—')], H)).join('')) : empty(t('notif.none'), '💳')}`;
}

export async function adminSportsView() {
  const v = mountApp('/app/admin/sports');
  const draw = async () => {
    const sp = (await get('/sports')).items || state.sports; state.sports = sp;
    v.innerHTML = `<div class="page-head"><h1>${t('nav.sports')}</h1><button class="btn btn-primary" id="ns">${icon('plus', 16)} ${t('adm.add_sport')}</button></div>${tableWrap([t('wiz.sport'), t('adm.code'), t('standings.rules_short'), ''], sp.map((s) => trow([`${sportIco(s, 24)} <b>${esc(sportName(s))}</b>`, `<code>${esc(s.code)}</code>`, `${s.config?.points?.win ?? 3}/${s.config?.points?.draw ?? 1}/${s.config?.points?.loss ?? 0}`, `<button class="btn btn-light btn-sm" data-pts="${s.id}">${t('common.edit')}</button><button class="btn btn-ghost btn-sm" data-tg="${s.id}:${s.active === false ? 1 : 0}">${s.active === false ? t('adm.enable') : t('adm.disable')}</button>`], [t('wiz.sport'), t('adm.code'), '', ''])).join(''))}`;
    v.onclick = async (e) => {
      try {
        if (e.target.closest('#ns')) { const r = await modal({ title: t('adm.add_sport'), body: `<div class="row"><div class="field"><label>${t('adm.code')}</label><input class="input" name="code"></div><div class="field"><label>Icon</label><input class="input" name="icon" maxlength="4" value="🏅"></div></div><div class="field"><label>UZ</label><input class="input" name="name_uz"></div><div class="row"><div class="field"><label>RU</label><input class="input" name="name_ru"></div><div class="field"><label>EN</label><input class="input" name="name_en"></div></div><div class="field"><label>${t('sport.kind')}</label><select name="kind"><option value="team">${t('sport.team')}</option><option value="individual">${t('sport.individual')}</option></select></div>`, actions: [{ label: t('common.cancel') }, { label: t('common.create'), cls: 'btn-primary', submit: async (d) => { try { await post('/admin/sports', d); return true; } catch { return false; } } }] }); if (r) draw(); }
        const p = e.target.closest('[data-pts]'); if (p) { const s = sp.find((x) => x.id === p.dataset.pts); const r = await modal({ title: sportName(s), body: `<div class="row3"><div class="field"><label>${t('standings.win')}</label><input class="input" type="number" name="win" value="${s.config?.points?.win ?? 3}"></div><div class="field"><label>${t('standings.draw')}</label><input class="input" type="number" name="draw" value="${s.config?.points?.draw ?? 1}"></div><div class="field"><label>${t('standings.loss')}</label><input class="input" type="number" name="loss" value="${s.config?.points?.loss ?? 0}"></div></div>`, actions: [{ label: t('common.cancel') }, { label: t('common.save'), cls: 'btn-primary', submit: async (d) => { try { await patch(`/admin/sports/${s.id}`, { config: { points: d } }); return true; } catch { return false; } } }] }); if (r) draw(); }
        const tg = e.target.closest('[data-tg]'); if (tg) { const [id, en] = tg.dataset.tg.split(':'); await patch(`/admin/sports/${id}`, { active: en === '1' }); draw(); }
      } catch { /* toast */ }
    };
  };
  await draw();
}

export async function adminSystemView() {
  const v = mountApp('/app/admin/system');
  v.innerHTML = `<div class="page-head"><h1>${t('adm.system')}</h1></div>${spinner()}`;
  const [d, c] = await Promise.all([get('/admin/system'), get('/admin/contacts')]);
  const row = (label, ok, note) => `<div class="flex between"><span>${label}</span><span><span class="badge ${ok ? 'b-green' : 'b-amber'}">${ok ? t('adm.connected') : t('set.not_connected')}</span> ${note ? `<span class="small muted">${esc(note)}</span>` : ''}</span></div>`;
  v.innerHTML = `<div class="page-head"><h1>${t('adm.system')}</h1></div><div class="card"><div class="list">${row('Backend', d.backend.ok, `${d.backend.env} · Node ${d.backend.node} · ${Math.round(d.backend.uptime_s / 60)} min`)}${row(t('adm.database'), d.database.ok, d.database.mode)}${row('Email (Apps Script)', d.email.configured, d.email.note)}${row('Google Sign-In', d.google_login.configured)}${row(t('nav.payments'), d.payments.connected, d.payments.note)}${row(t('adm.esign'), d.e_signature.connected)}${row('Web Push', d.web_push.connected)}${row(t('nav.map'), d.maps.connected, d.maps.provider)}</div></div>
    <h3 style="margin-top:1.5rem">${t('adm.contacts')}</h3>${c.items.length ? c.items.map((x) => `<div class="card" style="margin-bottom:.6rem"><div class="flex between"><b>${esc(x.name)} <span class="muted small">${esc(x.email)}</span></b>${x.status === 'done' ? `<span class="badge b-green">✓</span>` : `<button class="btn btn-light btn-sm" data-done="${x.id}">${t('adm.mark_done')}</button>`}</div><p style="white-space:pre-wrap;margin:.4rem 0 0">${esc(x.message)}</p><div class="small muted">${fmtDateTime(x.created_at)}</div></div>`).join('') : empty(t('notif.none'), '✉️')}`;
  v.onclick = async (e) => { const b = e.target.closest('[data-done]'); if (b) { await post(`/admin/contacts/${b.dataset.done}/done`); adminSystemView(); } };
}

// ---------- Moderator ----------
export async function moderationView() {
  const v = mountApp('/app/moderation');
  let status = 'open';
  v.innerHTML = `<div class="page-head"><h1>${t('nav.moderation')}</h1></div>${spinner()}`;
  const dash = await get('/moderation/dashboard'); const k = dash.kpis;
  const draw = async () => {
    const q = await get('/moderation/queue?status=' + status);
    v.innerHTML = `<div class="page-head"><h1>${t('nav.moderation')}</h1></div><div class="kpis">${kpi({ v: k.open_reports, l: t('mod.open'), ic: 'flag', color: k.open_reports ? 'red' : '', action: 'x' })}${kpi({ v: k.pending_review, l: t('mod.review'), ic: 'eye', color: 'amber', action: 'x' })}${kpi({ v: k.hidden, l: t('mod.hidden'), ic: 'lock', action: 'x' })}${kpi({ v: k.resolved, l: t('mod.resolved'), ic: 'check', color: 'green', action: 'x' })}${kpi({ v: `${k.avg_resolution_hours} h`, l: t('mod.avg'), ic: 'clock', action: 'x' })}</div>
    ${q.review.length ? `<h3 style="margin-top:1.5rem">${t('mod.review')}</h3>${q.review.map((c) => `<div class="card flex between" style="margin-bottom:.5rem"><div><b>${esc(c.title)}</b><div class="small muted">${esc(c.region || '')}</div></div><div class="flex"><a class="btn btn-light btn-sm" href="/competitions/${c.id}" data-link>${t('common.open')}</a><button class="btn btn-primary btn-sm" data-pub="${c.id}">${t('mod.approve')}</button><button class="btn btn-light btn-sm" data-back="${c.id}">${t('mod.return')}</button></div></div>`).join('')}` : ''}
    <div class="flex between" style="margin-top:1.5rem"><h3>${t('mod.reports')}</h3><div class="seg">${['open', 'resolved', 'dismissed', 'all'].map((s) => `<button data-s="${s}" class="${s === status ? 'on' : ''}">${t('rstatus.' + s) }</button>`).join('')}</div></div>
    ${q.reports.length ? q.reports.map((r) => `<div class="card" style="margin-bottom:.6rem"><div class="flex between"><span><span class="badge b-navy">${t('rkind.' + r.kind)}</span> ${r.competition ? `<a href="/competitions/${r.competition_id}" data-link>${esc(r.competition)}</a>` : ''}</span>${badge(r.status, 'rstatus')}</div><p style="margin:.5rem 0">${esc(r.reason)}</p><div class="small muted">${esc(r.reporter)} · ${fmtDateTime(r.created_at)}</div>${r.resolution ? `<p class="small"><b>${t('mod.resolution')}:</b> ${esc(r.resolution)}</p>` : ''}${r.status === 'open' ? `<div class="flex" style="margin-top:.6rem"><button class="btn btn-primary btn-sm" data-rs="${r.id}:resolved">${t('mod.resolve')}</button>${r.competition_id ? `<button class="btn btn-light btn-sm" data-rs="${r.id}:resolved:hide">${t('mod.hide_comp')}</button>` : ''}${r.target_type === 'user' ? `<button class="btn btn-light btn-sm" data-rs="${r.id}:resolved:warn">${t('mod.warn')}</button><button class="btn btn-light btn-sm" data-rs="${r.id}:resolved:restrict">${t('mod.restrict')}</button>` : ''}<button class="btn btn-ghost btn-sm" data-rs="${r.id}:dismissed">${t('mod.dismiss')}</button></div>` : ''}</div>`).join('') : empty(t('mod.none'), '🛡️')}`;
  };
  await draw();
  v.onclick = async (e) => {
    try {
      const s = e.target.closest('[data-s]'); if (s) { status = s.dataset.s; return draw(); }
      const rs = e.target.closest('[data-rs]'); if (rs) { const [id, st, action] = rs.dataset.rs.split(':'); const r = await promptBox(t('mod.resolve'), t('mod.resolution')); if (!r) return; await post(`/moderation/reports/${id}/resolve`, { status: st, resolution: reasonOf(r), action }); toast(t('common.done')); return draw(); }
      const pb = e.target.closest('[data-pub]'); if (pb) { await post(`/competitions/${pb.dataset.pub}/status`, { status: 'published' }); toast(t('common.done')); return draw(); }
      const bk = e.target.closest('[data-back]'); if (bk) { await post(`/competitions/${bk.dataset.back}/status`, { status: 'draft' }); toast(t('common.done')); return draw(); }
    } catch { /* toast */ }
  };
}

export async function moderationCompetitionsView() {
  const v = mountApp('/app/moderation/competitions');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.competitions')}</h1></div>${spinner()}`;
  const d = await get('/moderation/competitions'); const H = [t('wiz.title'), t('filter.status'), t('mod.visibility'), ''];
  v.innerHTML = `<div class="page-head"><h1>${t('nav.competitions')}</h1></div>${tableWrap(H, d.items.map((c) => trow([`<a href="/competitions/${c.id}" data-link><b>${esc(c.title)}</b></a>`, badge(c.status), c.moderation === 'hidden' ? `<span class="badge b-red">${t('comp.hidden')}</span>` : `<span class="badge b-green">OK</span>`, `<button class="btn btn-light btn-sm" data-vis="${c.id}:${c.moderation === 'hidden' ? 'ok' : 'hidden'}">${c.moderation === 'hidden' ? t('mod.unhide') : t('mod.hide_comp')}</button>`], H)).join(''))}`;
  v.onclick = async (e) => { const b = e.target.closest('[data-vis]'); if (!b) return; const [id, m] = b.dataset.vis.split(':'); const r = await promptBox(t('mod.visibility'), t('manage.reason')); if (!r) return; try { await post(`/moderation/competitions/${id}/visibility`, { moderation: m, reason: reasonOf(r) }); moderationCompetitionsView(); } catch { /* toast */ } };
}

void navigate;
