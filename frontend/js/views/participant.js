import { $, $$, esc, icon, state, toast, modal, confirmBox, badge, fmtMoney, fmtDateTime, empty, spinner, sportName } from '../core.js';
import { t } from '../i18n.js';
import { get, post, del } from '../api.js';
import { navigate } from '../router.js';
import { mountApp } from '../layout.js';
import { compCard, matchRow, kpi, tableWrap, tr } from '../components.js';

export async function participantDashboard() {
  const v = mountApp('/app');
  v.innerHTML = `<div class="page-head"><h1>${t('dash.welcome', { name: esc(state.user.first_name) })}</h1></div>${spinner()}`;
  const d = await get('/participant/dashboard');
  const k = d.kpis;
  v.innerHTML = `<div class="page-head"><h1>${t('dash.welcome', { name: esc(state.user.first_name) })}</h1><a class="btn btn-primary" href="/competitions" data-link>${icon('search', 18)} ${t('home.browse')}</a></div>
    <div class="kpis">${kpi({ v: k.active_applications, l: t('dash.p_active'), ic: 'list', href: '/app/applications' })}${kpi({ v: k.approved, l: t('dash.p_approved'), ic: 'check', color: 'green', href: '/app/applications' })}${kpi({ v: k.pending_payments, l: t('dash.p_payments'), ic: 'money', color: 'amber', href: '/app/applications' })}${kpi({ v: k.teams, l: t('nav.teams'), ic: 'users', href: '/app/teams' })}${kpi({ v: k.unread, l: t('nav.notifications'), ic: 'bell', href: '/app/notifications' })}</div>
    ${d.pending_payments.length ? `<div class="alert a-warn" style="margin:1rem 0">${icon('money', 18)}<div><b>${t('dash.pay_title')}</b><br>${d.pending_payments.map((p) => `${esc(p.competition)} — ${esc(fmtMoney(p.amount, p.currency))}`).join('<br>')}<br><span class="small">${t('dash.pay_note')}</span></div></div>` : ''}
    <h2 style="margin-top:1.5rem">${t('dash.open_comps')}</h2><div class="grid auto">${d.open.length ? d.open.map(compCard).join('') : empty(t('home.no_competitions'), '🏆')}</div>`;
}

export async function applicationsView() {
  const v = mountApp('/app/applications');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.applications')}</h1></div>${spinner()}`;
  const d = await get('/me/applications');
  const stepsOf = (a) => { const cs = a.competition?.status; const ok = a.status === 'approved'; const bad = ['rejected', 'cancelled', 'withdrawn', 'disqualified'].includes(a.status);
    return [['app.s_apply', true], ['app.s_confirm', ok], ['app.s_schedule', ok && ['scheduled', 'in_progress', 'completed'].includes(cs)], ['app.s_result', ok && cs === 'completed']].map(([k, done], i) => `<div class="st ${done ? 'done' : ''} ${bad && i === 1 ? 'bad' : ''}"><i>${bad && i === 1 ? '×' : done ? '✓' : i + 1}</i>${t(k)}</div>`).join(''); };
  v.innerHTML = `<div class="page-head"><h1>${t('nav.applications')}</h1></div>${d.items.length ? d.items.map((a) => `<div class="card" style="margin-bottom:1rem"><div class="card-title"><div><h3 style="margin:0"><a href="/competitions/${a.competition_id}" data-link>${esc(a.competition?.title || '—')}</a></h3><span class="small muted">${esc(a.entrant_name)}</span></div><div class="flex">${badge(a.status)}${a.payment_status === 'NONE' || !a.payment_status ? '' : `<span class="badge ${a.payment_status === 'PAID' ? 'b-green' : 'b-amber'}">${t('pay.' + a.payment_status)}</span>`}</div></div>
    <div class="steps">${stepsOf(a)}</div>${['pending', 'approved', 'waitlist'].includes(a.status) ? `<div class="right"><button class="btn btn-light btn-sm" data-cancel="${a.id}">${t('comp.cancel_app')}</button></div>` : ''}</div>`).join('') : empty(t('app.none'), '📝')}`;
  v.onclick = async (e) => { const b = e.target.closest('[data-cancel]'); if (!b) return; if (await confirmBox(t('comp.cancel_app'), t('comp.cancel_confirm'), { danger: true })) { await post(`/applications/${b.dataset.cancel}/cancel`); toast(t('common.done')); applicationsView(); } };
}

export async function teamsView() {
  const v = mountApp('/app/teams');
  const draw = async () => {
    const d = await get('/me/teams');
    v.innerHTML = `<div class="page-head"><h1>${t('nav.teams')}</h1><div class="flex"><button class="btn btn-light" id="join">${icon('link', 16)} ${t('teams.join')}</button><button class="btn btn-primary" id="new">${icon('plus', 18)} ${t('teams.create')}</button></div></div>
    ${d.items.length ? d.items.map((tm) => `<div class="card" style="margin-bottom:1rem"><div class="card-title"><h3>${esc(tm.name)} ${tm.my_status === 'pending' ? `<span class="badge b-amber">${t('status.pending')}</span>` : ''}</h3>
      <div class="flex">${tm.my_status === 'pending' ? `<button class="btn btn-primary btn-sm" data-resp="${tm.id}" data-v="1">${t('teams.accept')}</button><button class="btn btn-light btn-sm" data-resp="${tm.id}" data-v="0">${t('teams.decline')}</button>` : ''}${tm.my_role === 'captain' ? `<button class="btn btn-light btn-sm" data-invite="${tm.id}">${icon('mail', 14)} ${t('teams.invite')}</button><button class="btn btn-danger btn-sm" data-delteam="${tm.id}">${t('common.delete')}</button>` : tm.my_status === 'active' ? `<button class="btn btn-light btn-sm" data-leave="${tm.id}">${t('teams.leave')}</button>` : ''}</div></div>
      ${tm.invite_code ? `<p class="small">${t('teams.code')}: <code style="font-size:1.1rem;font-weight:700">${esc(tm.invite_code)}</code></p>` : ''}
      <div class="list">${tm.members.map((m) => `<div class="flex between"><span>${esc(m.name)} <span class="badge">${t('teams.r_' + m.role)}</span> ${m.status === 'pending' ? `<span class="badge b-amber">${t('status.pending')}</span>` : ''}</span>${tm.my_role === 'captain' && m.role !== 'captain' ? `<span><button class="btn btn-ghost btn-sm" data-cap="${tm.id}:${m.user_id}" title="${t('teams.make_captain')}">${icon('star', 14)}</button><button class="btn btn-ghost btn-sm" data-rm="${tm.id}:${m.user_id}" aria-label="${t('common.delete')}">${icon('x', 14)}</button></span>` : ''}</div>`).join('')}</div></div>`).join('') : empty(t('teams.none'), '👥')}`;
  };
  await draw();
  v.onclick = async (e) => {
    const g = (a) => e.target.closest(`[${a}]`);
    try {
      if (e.target.closest('#new')) { const r = await modal({ title: t('teams.create'), body: `<div class="field"><label>${t('teams.name')}</label><input class="input" name="name" minlength="2" maxlength="60"></div><div class="field"><label>${t('wiz.sport')}</label><select name="sport_id"><option value="">—</option>${state.sports.map((s) => `<option value="${s.id}">${s.icon} ${esc(sportName(s))}</option>`).join('')}</select></div>`, actions: [{ label: t('common.cancel') }, { label: t('common.create'), cls: 'btn-primary', submit: async (d) => { try { await post('/teams', d); return true; } catch { return false; } } }] }); if (r) draw(); }
      else if (e.target.closest('#join')) { const r = await modal({ title: t('teams.join'), body: `<div class="field"><label>${t('teams.code')}</label><input class="input" name="invite_code" maxlength="20" style="text-transform:uppercase"></div>`, actions: [{ label: t('common.cancel') }, { label: t('teams.join'), cls: 'btn-primary', submit: async (d) => { try { await post('/teams/join', d); return true; } catch { return false; } } }] }); if (r) draw(); }
      else if (g('data-invite')) { const id = g('data-invite').dataset.invite; const r = await modal({ title: t('teams.invite'), body: `<div class="field"><label>${t('auth.email')}</label><input class="input" type="email" name="email"></div><p class="hint">${t('teams.invite_hint')}</p>`, actions: [{ label: t('common.cancel') }, { label: t('teams.invite'), cls: 'btn-primary', submit: async (d) => { try { await post(`/teams/${id}/members`, d); return true; } catch { return false; } } }] }); if (r) { toast(t('common.done')); draw(); } }
      else if (g('data-resp')) { const b = g('data-resp'); await post(`/teams/${b.dataset.resp}/respond`, { accept: b.dataset.v === '1' }); draw(); }
      else if (g('data-delteam')) { if (await confirmBox(t('common.delete'), t('teams.delete_confirm'), { danger: true })) { await del(`/teams/${g('data-delteam').dataset.delteam}`); draw(); } }
      else if (g('data-leave')) { if (await confirmBox(t('teams.leave'), t('teams.leave_confirm'))) { await del(`/teams/${g('data-leave').dataset.leave}/members/${state.user.id}`); draw(); } }
      else if (g('data-rm')) { const [tid, uid] = g('data-rm').dataset.rm.split(':'); if (await confirmBox(t('common.delete'), t('teams.remove_confirm'), { danger: true })) { await del(`/teams/${tid}/members/${uid}`); draw(); } }
      else if (g('data-cap')) { const [tid, uid] = g('data-cap').dataset.cap.split(':'); if (await confirmBox(t('teams.make_captain'), t('teams.captain_confirm'))) { await post(`/teams/${tid}/captain`, { user_id: uid }); draw(); } }
    } catch { /* toast ko'rsatilgan */ }
  };
}

export async function myMatchesView() {
  const v = mountApp('/app/matches');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.matches')}</h1></div>${spinner()}`;
  const d = await get('/me/matches');
  const up = d.items.filter((m) => !['completed', 'cancelled'].includes(m.status)); const done = d.items.filter((m) => m.status === 'completed').reverse();
  v.innerHTML = `<div class="page-head"><h1>${t('nav.matches')}</h1></div><h3>${t('match.upcoming')}</h3><div class="card" style="padding:0;margin-bottom:1.5rem">${up.length ? up.map((m) => matchRow(m, { showComp: true })).join('') : empty(t('match.none'), '🗓️')}</div><h3>${t('match.finished')}</h3><div class="card" style="padding:0">${done.length ? done.map((m) => matchRow(m, { showComp: true, actions: `<button class="btn btn-ghost btn-sm" data-appeal="${m.id}:${m.competition_id}">${icon('flag', 14)} ${t('match.appeal')}</button>` })).join('') : empty(t('match.none'), '🏁')}</div>`;
  v.onclick = async (e) => {
    const b = e.target.closest('[data-appeal]'); if (!b) return; const [mid, cid] = b.dataset.appeal.split(':');
    const r = await modal({ title: t('match.appeal'), body: `<p class="hint">${t('match.appeal_hint')}</p><div class="field"><label>${t('comp.report_reason')}</label><textarea name="reason" maxlength="1500"></textarea></div>`, actions: [{ label: t('common.cancel') }, { label: t('contact.send'), cls: 'btn-primary', submit: async (d) => { if (d.reason.trim().length < 10) { toast(t('err.invalid_reason'), 'err'); return false; } try { await post('/reports', { kind: 'appeal', target_type: 'match', target_id: mid, competition_id: cid, reason: d.reason }); return true; } catch { return false; } } }] });
    if (r) toast(t('match.appeal_sent'));
  };
}

export async function statsView() {
  const v = mountApp('/app/stats');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.stats')}</h1></div>${spinner()}`;
  const { stats: s } = await get('/me/stats');
  const pct = s.played ? Math.round((s.won / s.played) * 100) : 0;
  v.innerHTML = `<div class="page-head"><h1>${t('nav.stats')}</h1></div>${s.played ? `<div class="kpis">${kpi({ v: s.played, l: t('standings.p'), ic: 'calendar', action: 'x' })}${kpi({ v: s.won, l: t('standings.w'), ic: 'check', color: 'green', action: 'x' })}${kpi({ v: s.drawn, l: t('standings.d'), ic: 'minus', action: 'x' })}${kpi({ v: s.lost, l: t('standings.l'), ic: 'x', color: 'red', action: 'x' })}${kpi({ v: `${s.gf}:${s.ga}`, l: t('stats.goals'), ic: 'chart', action: 'x' })}</div>
    <div class="card" style="margin-top:1rem"><h3>${t('stats.winrate')}: ${pct}%</h3><div class="progress" style="height:14px"><i style="width:${pct}%"></i></div><p class="hint">${t('stats.note')}</p></div>` : empty(t('stats.none'), '📊')}`;
}
