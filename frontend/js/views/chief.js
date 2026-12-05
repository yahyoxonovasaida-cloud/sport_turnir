import { $, $$, esc, icon, state, toast, modal, confirmBox, promptBox, badge, fmtDateTime, empty, spinner, toLocalInput } from '../core.js';
import { t } from '../i18n.js';
import { get, post, patch } from '../api.js';
import { navigate } from '../router.js';
import { mountApp } from '../layout.js';
import { kpi, tableWrap, tr as trow } from '../components.js';

const rv = (x) => x?.v ?? x;
const STAGE = (s) => t('stage.' + s);

// ---------- Bosh hakam: bosh sahifa ----------
export async function chiefDashboard() {
  const v = mountApp('/app');
  v.innerHTML = `<div class="page-head"><h1>${t('dash.welcome', { name: esc(state.user.first_name) })}</h1></div>${spinner()}`;
  const d = await get('/chief/dashboard'); const k = d.kpis;
  v.innerHTML = `<div class="page-head"><h1>${t('dash.welcome', { name: esc(state.user.first_name) })}</h1><a class="btn btn-primary" href="/app/chief-competitions" data-link>${t('nav.chief_competitions')}</a></div>
    <div class="kpis">${kpi({ v: k.competitions, l: t('chief.k_comps'), ic: 'trophy', href: '/app/chief-competitions' })}${kpi({ v: k.awaiting_approval, l: t('chief.k_approval'), ic: 'calendar', color: 'amber', href: '/app/chief-competitions' })}${kpi({ v: k.to_confirm, l: t('chief.k_confirm'), ic: 'list', color: 'amber', href: '/app/chief-competitions' })}${kpi({ v: k.appeals, l: t('chief.k_appeals'), ic: 'flag', href: '/app/chief-appeals' })}${kpi({ v: k.weigh_in, l: t('chief.k_weigh'), ic: 'users', href: '/app/chief-competitions' })}${kpi({ v: k.disqualified, l: t('chief.k_dq'), ic: 'alert', href: '/app/chief-reports' })}</div>
    <div class="grid g2" style="margin-top:1.5rem"><div><h3>${t('chief.drafts')}</h3><div class="card" style="padding:0">${d.drafts.length ? d.drafts.map((x) => `<div class="match-row"><div class="t"><b>${esc(x.title)}</b>${x.note ? `<div class="small muted">${esc(x.note)}</div>` : ''}</div><div class="act flex"><a class="btn btn-primary btn-sm" href="/app/competition/${x.id}/review" data-link>${t('chief.review')}</a></div></div>`).join('') : empty(t('chief.no_drafts'), '✅')}</div></div>
    <div><h3>${t('chief.to_confirm')}</h3><div class="card" style="padding:0">${d.results.length ? d.results.map((m) => `<div class="match-row"><div class="t">${esc(m.a_name || '?')} <b>${m.score_a ?? ''}:${m.score_b ?? ''}</b> ${esc(m.b_name || '?')}<div class="small muted">${esc(m.competition || '')}</div></div><div class="act flex"><a class="btn btn-light btn-sm" href="/app/competition/${m.competition_id}/review#results" data-link>${t('common.open')}</a></div></div>`).join('') : empty(t('match.none'), '✅')}</div></div></div>`;
}

export async function chiefCompetitionsView() {
  const v = mountApp('/app/chief-competitions');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.chief_competitions')}</h1></div>${spinner()}`;
  const d = await get('/chief/competitions');
  const H = [t('wiz.title'), t('filter.status'), t('chief.schedule'), t('chief.pending'), ''];
  v.innerHTML = `<div class="page-head"><h1>${t('nav.chief_competitions')}</h1></div>${d.items.length ? tableWrap(H, d.items.map((c) => trow([`<b>${esc(c.title)}</b><div class="small muted">${t('format.' + c.format)}</div>`, badge(c.status), `<span class="badge ${c.schedule_status === 'approved' ? 'b-green' : 'b-amber'}">${t('sched.' + (c.schedule_status || 'draft'))}</span>`, `${c.to_confirm ? `${c.to_confirm} ${t('chief.results_short')}` : ''}${c.appeals ? ` · ${c.appeals} ${t('chief.appeals_short')}` : ''}` || '—', `<a class="btn btn-primary btn-sm" href="/app/competition/${c.id}/review" data-link>${t('chief.review')}</a>`], H)).join('')) : empty(t('chief.none_assigned'), '🧑‍⚖️')}`;
}

export async function chiefAppealsView() {
  const v = mountApp('/app/chief-appeals');
  const draw = async () => {
    const d = await get('/chief/appeals');
    v.innerHTML = `<div class="page-head"><h1>${t('nav.appeals')}</h1></div>${d.items.length ? d.items.map((r) => `<div class="card" style="margin-bottom:.8rem"><div class="flex between"><b>${esc(r.competition || '')}</b>${badge(r.status, 'rstatus')}</div><p>${esc(r.reason || r.message || '')}</p><div class="small muted">${fmtDateTime(r.created_at)}</div>${r.resolution ? `<p class="small"><b>${t('mod.resolution')}:</b> ${esc(r.resolution)}</p>` : ''}${r.status === 'open' ? `<div class="flex"><button class="btn btn-primary btn-sm" data-dec="${r.id}:resolved">${t('appeals.accept')}</button><button class="btn btn-light btn-sm" data-dec="${r.id}:dismissed">${t('appeals.dismiss')}</button></div>` : ''}</div>`).join('') : empty(t('appeals.none'), '⚖️')}`;
  };
  await draw();
  v.onclick = async (e) => {
    const b = e.target.closest('[data-dec]'); if (!b) return; const [id, status] = b.dataset.dec.split(':');
    const r = await promptBox(t('appeals.decide'), t('mod.resolution')); if (!r) return;
    try { await post(`/appeals/${id}/decide`, { status, resolution: rv(r) }); toast(t('common.done')); draw(); } catch { /* toast */ }
  };
}

export async function chiefReportsView() {
  const v = mountApp('/app/chief-reports');
  v.innerHTML = `<div class="page-head"><h1>${t('nav.chief_reports')}</h1></div>${spinner()}`;
  const d = await get('/chief/reports'); const T = d.totals;
  const H = [t('chief.referee'), t('chief.assigned'), t('chief.completed'), t('chief.awaiting'), t('chief.corrections'), t('chief.declined')];
  v.innerHTML = `<div class="page-head"><h1>${t('nav.chief_reports')}</h1></div>
    <div class="kpis">${kpi({ v: T.matches, l: t('chief.r_matches'), ic: 'calendar', href: '#' })}${kpi({ v: T.completed, l: t('chief.r_completed'), ic: 'check', color: 'green', href: '#' })}${kpi({ v: T.technical, l: t('chief.r_technical'), ic: 'alert', href: '#' })}${kpi({ v: T.disqualifications, l: t('chief.k_dq'), ic: 'alert', href: '#' })}${kpi({ v: `${T.appeals_resolved}/${T.appeals}`, l: t('chief.r_appeals'), ic: 'flag', href: '#' })}</div>
    <h3 style="margin-top:1.5rem">${t('chief.referee_load')}</h3>${d.referees.length ? tableWrap(H, d.referees.map((r) => trow([`<b>${esc(r.name)}</b>`, r.assigned, r.completed, r.awaiting, r.corrections, r.declined], H)).join('')) : empty(t('match.none'))}
    <h3 style="margin-top:1.5rem">${t('chief.decisions')}</h3><div class="card">${d.decisions.length ? d.decisions.map((x) => `<div class="small" style="margin-bottom:.5rem">${badge(x.status, 'rstatus')} ${esc(x.resolution || '')} <span class="muted">${fmtDateTime(x.at)}</span></div>`).join('') : `<span class="muted">${t('match.none')}</span>`}</div>`;
}

// ---------- Jadvalni ko'rib chiqish / tasdiqlash (Bosh hakam va tashkilotchi) ----------
export async function reviewView(ctx) {
  const isChief = state.user.role === 'chief_referee';
  const v = mountApp(isChief ? '/app/chief-competitions' : '/app/my-competitions');
  const id = ctx.params.id;
  v.innerHTML = spinner();
  const draw = async () => {
    let r; try { r = await get(`/competitions/${id}/review`, { silent: true }); } catch { return navigate('/app'); }
    const [cd, apps, refs] = await Promise.all([get(`/competitions/${id}`), get(`/competitions/${id}/applications`).catch(() => ({ items: [] })), get('/referees').catch(() => ({ items: [] }))]);
    const c = cd.competition;
    const draft = r.schedule_status !== 'approved';
    const warn = [];
    if (r.conflicts.length) warn.push(`${t('chief.w_conflicts')}: ${r.conflicts.length}`);
    if (r.conflict_of_interest.length) warn.push(`${t('chief.w_coi')}: ${r.conflict_of_interest.length}`);
    if (r.unassigned) warn.push(`${t('chief.w_unassigned')}: ${r.unassigned}`);
    if (r.weigh_in_pending) warn.push(`${t('chief.w_weigh')}: ${r.weigh_in_pending}`);
    const mrow = (m) => {
      const bad = r.conflict_of_interest.includes(m.id) || r.conflicts.some((x) => x.match_ids.includes(m.id));
      const who = m.entries ? `${m.entries.length} ${t('chief.entries')}` : `${esc(m.a_name || t('match.tbd'))} — ${m.details?.bye ? 'BYE' : esc(m.b_name || t('match.tbd'))}`;
      return `<div class="match-row ${bad ? 'warn-row' : ''}"><div class="tm small muted">${m.start_at ? fmtDateTime(m.start_at) : '—'}${m.field ? `<br>${t('match.field')} ${esc(m.field)}` : ''}</div>
        <div class="t"><b>${m.label ? esc(m.label) + ' · ' : ''}</b>${who}<div class="small muted">${STAGE(m.stage)}${m.round ? ` · R${m.round}` : ''}${m.group_name ? ` · ${esc(m.group_name)}` : ''}${m.pairing?.reason ? ` · ${esc(m.pairing.reason)}` : ''}</div></div>
        <div class="sc small">${m.referee_name ? esc(m.referee_name) : `<span class="badge b-amber">${t('chief.no_referee')}</span>`}${bad ? ` <span class="badge b-red">!</span>` : ''}</div>
        <div class="act flex">${badge(m.status, 'mstatus')}${m.status !== 'completed' && m.status !== 'cancelled' && r.can_approve ? `<button class="btn btn-light btn-sm" data-edit="${m.id}">${icon('edit', 14)}</button>` : ''}${['scheduled', 'live', 'submitted'].includes(m.status) && m.a_id && m.b_id && !m.entries && !draft && r.can_approve ? `<button class="btn btn-ghost btn-sm" data-tech="${m.id}">${t('chief.technical')}</button>` : ''}</div></div>`;
    };
    const pend = r.matches.filter((m) => m.status === 'submitted');
    v.innerHTML = `<div class="page-head"><div><a class="small muted" href="${isChief ? '/app/chief-competitions' : `/app/competition/${id}?tab=schedule`}" data-link>${icon('back', 14)} ${isChief ? t('nav.chief_competitions') : esc(c.title)}</a><h1 style="margin-top:.2rem">${esc(c.title)} <span class="badge ${draft ? 'b-amber' : 'b-green'}">${t('sched.' + (r.schedule_status || 'draft'))}</span></h1></div></div>
      ${r.note ? `<div class="alert a-warn">${icon('alert', 18)} <div><b>${t('chief.changes_requested')}</b><br>${esc(r.note)}</div></div>` : ''}
      ${!r.can_approve ? `<div class="alert a-info">${icon('info', 18)} ${t('chief.only_chief')}</div>` : r.approver === 'organizer' ? `<div class="alert a-info">${icon('info', 18)} ${t('chief.fallback_notice')}</div>` : ''}
      ${warn.length ? `<div class="alert a-warn">${icon('alert', 18)} <div>${warn.map(esc).join('<br>')}</div></div>` : `<div class="alert a-ok">${icon('check', 18)} ${t('chief.checks_ok')}</div>`}
      <div class="card flex" style="margin:1rem 0">${r.can_approve && draft ? `<button class="btn btn-primary" id="approve">${icon('check', 16)} ${t('chief.approve')}</button>` : ''}${isChief && draft ? `<button class="btn btn-light" id="changes">${t('chief.request_changes')}</button>` : ''}${r.can_approve && !draft ? `<button class="btn btn-light" id="reopen">${t('chief.reopen')}</button>` : ''}<a class="btn btn-ghost" href="/competitions/${id}" data-link>${icon('eye', 16)} ${t('comp.public_view')}</a></div>
      ${pend.length ? `<h3 id="results">${t('chief.to_confirm')}</h3><div class="card" style="padding:0">${pend.map((m) => `<div class="match-row"><div class="t">${esc(m.a_name || '?')} <b>${m.score_a ?? ''}:${m.score_b ?? ''}</b> ${esc(m.b_name || '?')}</div><div class="act flex">${r.can_approve ? `<button class="btn btn-primary btn-sm" data-cf="${m.id}">${t('result.confirm')}</button><button class="btn btn-light btn-sm" data-rj="${m.id}">${t('result.reject')}</button>` : ''}</div></div>`).join('')}</div>` : ''}
      <h3 style="margin-top:1.5rem">${t('manage.schedule')}</h3><div class="card" style="padding:0">${r.matches.length ? r.matches.map(mrow).join('') : empty(t('comp.no_schedule'), '🗓️')}</div>
      ${apps.items.length ? `<h3 style="margin-top:1.5rem">${t('chief.participants')}</h3><div class="card" style="padding:0">${apps.items.filter((a) => ['approved', 'disqualified', 'withdrawn'].includes(a.status)).map((a) => `<div class="match-row"><div class="t"><b>${esc(a.entrant_name)}</b><div class="small muted">${a.weight_class ? `${t('chief.weight_class')}: ${esc(a.weight_class)}${a.weight_kg ? ` · ${a.weight_kg} kg` : ''} ${a.weight_verified ? '✓' : ''}` : ''}</div></div><div class="act flex">${badge(a.status)}${a.status === 'approved' && a.weight_class && r.can_approve ? `<button class="btn btn-light btn-sm" data-wi="${a.id}">${t('chief.weigh_in')}</button>` : ''}${a.status === 'approved' && r.can_approve && ['scheduled', 'in_progress'].includes(c.status) ? `<button class="btn btn-ghost btn-sm" data-dq="${a.id}">${t('chief.disqualify')}</button>` : ''}</div></div>`).join('')}</div>` : ''}
      ${r.edits.length ? `<h3 style="margin-top:1.5rem">${t('chief.edits')}</h3><div class="card">${r.edits.map((e) => `<div class="small" style="margin-bottom:.5rem"><span class="muted">${fmtDateTime(e.at)}</span> · <b>${esc(e.actor || '')}</b> · ${esc(e.action)} — ${esc(e.reason || '')}</div>`).join('')}</div>` : ''}`;

    v.onclick = async (e) => {
      const g = (a) => e.target.closest(`[${a}]`);
      try {
        if (e.target.closest('#approve')) {
          let body = {};
          if (r.conflicts.length || r.conflict_of_interest.length) { const x = await promptBox(t('chief.approve'), t('chief.force_reason')); if (!x) return; body = { force: true, reason: rv(x) }; }
          else if (!(await confirmBox(t('chief.approve'), t('chief.approve_confirm')))) return;
          await post(`/competitions/${id}/schedule/approve`, body); toast(t('chief.approved')); draw();
        } else if (e.target.closest('#changes')) { const x = await promptBox(t('chief.request_changes'), t('manage.reason')); if (x) { await post(`/competitions/${id}/schedule/request-changes`, { reason: rv(x) }); toast(t('common.done')); draw(); } }
        else if (e.target.closest('#reopen')) { const x = await promptBox(t('chief.reopen'), t('manage.reason')); if (x) { await post(`/competitions/${id}/schedule/reopen`, { reason: rv(x) }); toast(t('common.done')); draw(); } }
        else if (g('data-cf')) { await post(`/matches/${g('data-cf').dataset.cf}/confirm`); toast(t('common.done')); draw(); }
        else if (g('data-rj')) { const x = await promptBox(t('result.reject'), t('manage.reason')); if (x) { await post(`/matches/${g('data-rj').dataset.rj}/reject-result`, { reason: rv(x) }); draw(); } }
        else if (g('data-edit')) { if (await editMatch(r.matches.find((m) => m.id === g('data-edit').dataset.edit), refs.items)) { toast(t('common.saved')); draw(); } }
        else if (g('data-tech')) {
          const m = r.matches.find((x) => x.id === g('data-tech').dataset.tech);
          const res = await modal({ title: t('chief.technical'), body: `<div class="field"><label>${t('chief.loser')}</label><select name="loser"><option value="a">${esc(m.a_name)}</option><option value="b">${esc(m.b_name)}</option></select></div><div class="field"><label>${t('chief.kind')}</label><select name="kind"><option value="technical_defeat">${t('chief.k_tech')}</option><option value="disqualification">${t('chief.k_disq')}</option></select></div><div class="field"><label>${t('manage.reason')}</label><textarea name="reason" required minlength="3"></textarea></div>`, actions: [{ label: t('common.cancel') }, { label: t('common.save'), cls: 'btn-danger', submit: async (d) => { try { return await post(`/matches/${m.id}/technical`, d); } catch { return false; } } }] });
          if (res) { toast(t('common.done')); draw(); }
        } else if (g('data-wi')) {
          const a = apps.items.find((x) => x.id === g('data-wi').dataset.wi);
          const res = await modal({ title: `${a.entrant_name} — ${a.weight_class}`, body: `<div class="field"><label>${t('chief.actual_kg')}</label><input class="input" type="number" step="0.1" min="10" name="weight_kg" required></div><label class="check"><input type="checkbox" name="move"> ${t('chief.move_class')}</label>`, actions: [{ label: t('common.cancel') }, { label: t('common.save'), cls: 'btn-primary', submit: async (d) => { try { return await post(`/applications/${a.id}/weigh-in`, { weight_kg: Number(d.weight_kg), move: !!d.move }); } catch { return false; } } }] });
          if (res) { toast(res.matches_class ? t('chief.weigh_ok') : t('chief.weigh_fail', { cls: res.actual_class || '—' }), res.matches_class ? 'ok' : 'warn'); draw(); }
        } else if (g('data-dq')) { const x = await promptBox(t('chief.disqualify'), t('manage.reason')); if (x) { await post(`/applications/${g('data-dq').dataset.dq}/disqualify`, { reason: rv(x) }); toast(t('common.done')); draw(); } }
      } catch (err) { if (err?.data?.conflicts) toast(t('err.schedule_conflict'), 'err'); }
    };
  };
  await draw();
}

// Jadval bandini tahrirlash: sabab majburiy
export async function editMatch(m, referees = []) {
  const res = await modal({
    title: `${m.label || ''} ${m.a_name || '?'} — ${m.b_name || '?'}`, wide: true,
    body: `<div class="row"><div class="field"><label>${t('match.time')}</label><input class="input" type="datetime-local" name="start_at" value="${toLocalInput(m.start_at)}"></div><div class="field"><label>${t('match.field')}</label><input class="input" name="field" value="${esc(m.field || '')}"></div></div>
      <div class="field"><label>${t('chief.referee')}</label><select name="referee_id"><option value="">—</option>${referees.map((x) => `<option value="${x.id}" ${m.referee_id === x.id ? 'selected' : ''}>${esc(x.name)}${x.sport_ok === false ? ' ⚠' : ''}</option>`).join('')}</select></div>
      <div class="field"><label>${t('manage.reason')} *</label><textarea name="reason" required minlength="3" maxlength="500"></textarea><span class="hint">${t('chief.reason_hint')}</span></div>`,
    actions: [{ label: t('common.cancel') }, { label: t('common.save'), cls: 'btn-primary', submit: async (d) => {
      const body = { reason: d.reason };
      if (d.start_at) body.start_at = new Date(d.start_at).toISOString();
      body.field = d.field; body.referee_id = d.referee_id || null;
      try { return await patch(`/matches/${m.id}`, body); } catch { return false; }
    } }],
  });
  return !!res;
}

void $; void $$;
