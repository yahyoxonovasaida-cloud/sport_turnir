import { $, $$, esc, icon, state, toast, modal, confirmBox, badge, fmtDate, fmtDateTime, fmtMoney, fmtNum, sportName, empty, spinner, debounce, fullName, promptBox } from '../core.js';
import { t, tr, getLang } from '../i18n.js';
import { get, post, ApiError } from '../api.js';
import { navigate } from '../router.js';
import { mountPublic } from '../layout.js';
import { ensureProfile, avatar } from '../profile.js';
import { sportIco, compCard, matchRow, standingsTable, bracket, gradFor, championsBlock, rankingTable, swissInfo, rulesCard, drawBlock } from '../components.js';
import { openResultModal } from './referee.js';
import { promptInstall, isStandalone } from '../pwa.js';

export const REGIONS = ['Toshkent shahri', 'Toshkent viloyati', 'Andijon', 'Buxoro', "Farg'ona", 'Jizzax', 'Xorazm', 'Namangan', 'Navoiy', 'Qashqadaryo', "Qoraqalpog'iston Resp.", 'Samarqand', 'Sirdaryo', 'Surxondaryo'];

// ---------- Bosh sahifa ----------
export async function homeView() {
  const v = mountPublic('/');
  v.innerHTML = `
  <section class="hero hero-bg"><div class="wrap"><div>
    <span class="badge b-green" style="background:rgba(16,185,129,.2);color:#6ee7b7">${t('home.badge')}</span>
    <h1 style="margin-top:.8rem">${t('home.title')}</h1><p class="lead">${t('home.sub')}</p>
    <form class="searchbar wide" id="hs" role="search"><input name="q" placeholder="${esc(t('home.search'))}" aria-label="${esc(t('home.search'))}"><select name="sport" aria-label="${esc(t('filter.sport'))}" class="sb-sel"><option value="">${t('home.all_sports')}</option>${state.sports.map((x) => `<option value="${x.code}">${esc(sportName(x))}</option>`).join('')}</select><select name="region" aria-label="${esc(t('filter.region'))}" class="sb-sel"><option value="">${t('home.all_regions')}</option>${REGIONS.map((r) => `<option>${esc(r)}</option>`).join('')}</select><button class="btn btn-primary" type="submit">${icon('search', 18)}<span>${t('common.search')}</span></button></form>
    <div class="flex" style="margin-top:1.4rem"><a class="btn btn-primary" href="/competitions" data-link>${t('home.browse')}</a><a class="btn btn-white" href="${state.user ? '/app' : '/register'}" data-link>${state.user ? t('nav.cabinet') : t('auth.register')}</a><button class="btn btn-ghost" style="color:#fff" id="inst">${icon('download', 18)} ${t('pwa.install')}</button></div></div>
    </div></section>
  <div class="wrap"><div class="quick"><a href="/competitions" data-link><span>${icon('calendar', 26)}</span><div><b>${t('home.q_cal')}</b><small>${t('home.q_cal_s')}</small></div></a><a href="/competitions?status=in_progress" data-link><span>${icon('trophy', 26)}</span><div><b>${t('home.q_live')}</b><small>${t('home.q_live_s')}</small></div></a><a href="/rankings" data-link><span>${icon('chart', 26)}</span><div><b>${t('home.q_rank')}</b><small>${t('home.q_rank_s')}</small></div></a><a href="/sports" data-link><span>${icon('book', 26)}</span><div><b>${t('home.q_rules')}</b><small>${t('home.q_rules_s')}</small></div></a></div><div class="stats" id="stats"></div><div class="sports-strip" id="strip"></div></div>
  <section class="section"><div class="wrap"><div class="section-head"><div><h2>${t('home.upcoming')}</h2><p class="muted">${t('home.upcoming_sub')}</p></div><a class="btn btn-light" href="/competitions" data-link>${t('common.all')} ${icon('chev', 16)}</a></div><div class="carousel-wrap"><button class="car-btn l" id="carL" aria-label="←">${icon('back', 18)}</button><div class="carousel" id="up">${spinner()}</div><button class="car-btn r" id="carR" aria-label="→">${icon('chev', 18)}</button></div></div></section>
  <section class="section" style="padding-top:0"><div class="wrap grid g3 home3"><div class="card"><div class="card-title"><h3>${t('home.live')}</h3><a class="small" href="/competitions?status=in_progress" data-link>${t('common.all')}</a></div><div id="live">${spinner()}</div></div>
    <div class="card"><div class="card-title"><h3 id="grp-t">${t('home.standings')}</h3></div><div id="grp">${spinner()}</div></div>
    <div class="card"><div class="card-title"><h3>${t('home.venues')}</h3><a class="small" href="/venues" data-link>${t('home.on_map')}</a></div><div id="vns">${spinner()}</div></div></div></section>
  <section class="section" style="background:#fff"><div class="wrap"><h2>${t('home.sports')}</h2><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))" id="sports"></div></div></section>
  <section class="section"><div class="wrap grid g2"><div><div class="section-head"><h2>${t('home.results')}</h2></div><div class="card" id="res" style="padding:0">${spinner()}</div></div>
    <div><div class="section-head"><h2>${t('home.ranking')}</h2><a href="/rankings" data-link class="small">${t('common.all')}</a></div><div class="card" id="rank" style="padding:0">${spinner()}</div></div></div></section>
  <section class="section"><div class="wrap grid g2">
    <div class="cta"><h3>${t('home.cta_org')}</h3><p>${t('home.cta_org_sub')}</p><a class="btn btn-white" href="${state.user ? '/app' : '/register'}" data-link>${t('home.cta_org_btn')}</a></div>
    <div class="cta green"><h3>${t('home.cta_part')}</h3><p>${t('home.cta_part_sub')}</p><a class="btn btn-white" href="${state.user ? '/competitions' : '/register'}" data-link>${t('home.cta_part_btn')}</a></div></div></section>`;
  $('#hs').onsubmit = (e) => { e.preventDefault(); { const f = new FormData(e.target); const qs = new URLSearchParams(); for (const k of ['q', 'sport', 'region']) if (f.get(k)) qs.set(k, f.get(k)); navigate('/competitions' + (qs.toString() ? '?' + qs : '')); } };
  $('#inst').hidden = isStandalone();
  $('#inst').onclick = installFlow;
  const pop = ['football', 'basketball', 'volleyball', 'chess', 'wrestling', 'tennis', 'tabletennis', 'swimming'];
  const strip = [...state.sports].sort((a, b) => (pop.indexOf(a.code) + 100) % 100 - (pop.indexOf(b.code) + 100) % 100).slice(0, 8);
  $('#strip').innerHTML = strip.map((s) => `<a href="/competitions?sport=${s.code}" data-link><span>${sportIco(s, 40)}</span>${esc(sportName(s))}</a>`).join('') + `<a href="/sports" data-link><span>${icon('chev', 26)}</span>${t('common.all')}</a>`;
  $('#sports').innerHTML = state.sports.map((s) => `<a class="card" href="/competitions?sport=${s.code}" data-link style="text-align:center;text-decoration:none;color:inherit"><div style="display:flex;justify-content:center;padding:.3rem 0">${sportIco(s, 56)}</div><b>${esc(sportName(s))}</b><div class="small muted">${t('sport.' + s.kind)}</div></a>`).join('');
  const [stats, up, res, rank] = await Promise.all([get('/stats', { silent: true }), get('/competitions?size=6&status=registration_open,published,scheduled,in_progress', { silent: true }), get('/results/recent', { silent: true }), get('/rankings', { silent: true })]).catch(() => []);
  if (!stats) return;
  $('#stats').innerHTML = [['competitions', stats.competitions, icon('trophy', 24)], ['teams', stats.teams, icon('users', 24)], ['matches', stats.matches, icon('calendar', 24)], ['users', stats.users, icon('user', 24)]].map(([k, n, ic]) => `<div class="stat"><span class="ic">${ic}</span><div><b>${fmtNum(n)}</b><span>${t('home.stat_' + k)}</span></div></div>`).join('');
  { const cr = $('#up'); const sync = () => { const o = cr.scrollWidth > cr.clientWidth + 4; $('#carL').style.display = $('#carR').style.display = o ? '' : 'none'; }; setTimeout(sync, 0); window.addEventListener('resize', sync, { once: true }); }
  $('#carL').onclick = () => $('#up').scrollBy({ left: -320, behavior: 'smooth' }); $('#carR').onclick = () => $('#up').scrollBy({ left: 320, behavior: 'smooth' });
  $('#live').innerHTML = res.items.length ? res.items.slice(0, 3).map((r) => `<a href="/competitions/${r.competition_id}" data-link class="live-row"><span>${esc(r.sport || '🏅')}</span><div><b>${esc(r.a_name || r.title || '')}</b> <em>${r.score_a ?? ''}:${r.score_b ?? ''}</em> <b>${esc(r.b_name || '')}</b><small>${esc(r.competition || '')}</small></div></a>`).join('') : empty(t('match.none'), '🗓️');
  const gc = up.items.find((c) => ['in_progress', 'scheduled'].includes(c.status));
  if (gc) { get(`/competitions/${gc.id}/standings`, { silent: true }).then((st) => { $('#grp-t').textContent = `${t('home.standings')} · ${gc.title}`; $('#grp').innerHTML = st.table?.length ? standingsTable(st.table.slice(0, 4), st.rules) : (st.ranking?.length ? rankingTable(st.ranking.slice(0, 4), gc.sport?.code) : empty(t('standings.empty'), '📊')); }).catch(() => { $('#grp').innerHTML = empty(t('standings.empty'), '📊'); }); } else $('#grp').innerHTML = empty(t('standings.empty'), '📊');
  get('/venues', { silent: true }).then((vd) => { const vs = (vd.items || []).slice(0, 4); $('#vns').innerHTML = vs.length ? vs.map((x) => `<div class="venue-row">${icon('map', 16)}<div><b>${esc(x.name)}</b><small>${esc(x.address || x.region || '')}</small></div></div>`).join('') : empty(t('home.no_venues'), '📍'); }).catch(() => { $('#vns').innerHTML = ''; });
  $('#up').innerHTML = up.items.length ? up.items.map(compCard).join('') : `<div class="empty" style="grid-column:1/-1">${t('home.no_competitions')}</div>`;
  $('#res').innerHTML = res.items.length ? res.items.map((r) => `<a href="/competitions/${r.competition_id}" data-link style="display:flex;gap:.8rem;align-items:center;padding:.8rem 1rem;border-bottom:1px solid #eef2f7;color:inherit;text-decoration:none"><span style="font-size:1.5rem">${esc(r.sport || '🏅')}</span><div class="grow"><b>${esc(r.a)} <span class="badge b-navy">${r.score_a}:${r.score_b}</span> ${esc(r.b)}</b><div class="small muted">${esc(r.competition)}</div></div></a>`).join('') : empty(t('home.no_results'), '⏱️');
  $('#rank').innerHTML = rank.items.length ? `<table class="tbl"><tbody>${rank.items.slice(0, 6).map((r) => `<tr><td class="rank">${r.rank}</td><td><b>${esc(r.name)}</b></td><td class="num">${r.played} ${t('standings.p')}</td><td class="num"><b>${r.points}</b></td></tr>`).join('')}</tbody></table>` : empty(t('home.no_results'), '🏅');
}

export async function installFlow() {
  const r = await promptInstall();
  if (r === 'ios') modal({ title: t('pwa.install'), body: `<ol class="how"><li>${t('pwa.ios1')}</li><li>${t('pwa.ios2')}</li><li>${t('pwa.ios3')}</li></ol>`, actions: [{ label: t('common.close') }] });
  else if (r === 'manual') modal({ title: t('pwa.install'), body: `<p>${t('pwa.manual')}</p>`, actions: [{ label: t('common.close') }] });
}

// ---------- Musobaqalar ro'yxati ----------
export async function competitionsView(ctx) {
  const v = mountPublic('/competitions');
  const q = ctx.query;
  const opt = (arr, val) => arr.map(([k, label]) => `<option value="${esc(k)}" ${String(val || '') === String(k) ? 'selected' : ''}>${esc(label)}</option>`).join('');
  v.innerHTML = `<div class="wrap section"><div class="page-head"><h1>${t('nav.competitions')}</h1><span class="muted" id="total"></span></div>
    <form class="card filters" id="flt"><div class="field grow2"><label>${t('common.search')}</label><input class="input" name="q" value="${esc(q.q || '')}" placeholder="${esc(t('home.search'))}"></div>
    <div class="field"><label>${t('filter.sport')}</label><select name="sport"><option value="">${t('common.all')}</option>${opt(state.sports.map((s) => [s.code, sportName(s)]), q.sport)}</select></div>
    <div class="field"><label>${t('filter.region')}</label><select name="region"><option value="">${t('common.all')}</option>${opt(REGIONS.map((r) => [r, r]), q.region)}</select></div>
    <div class="field"><label>${t('filter.status')}</label><select name="status"><option value="">${t('common.all')}</option>${opt(['registration_open', 'scheduled', 'in_progress', 'completed'].map((s) => [s, t('status.' + s)]), q.status)}</select></div>
    <div class="field"><label>${t('filter.fee')}</label><select name="fee"><option value="">${t('common.all')}</option>${opt([['free', t('common.free')], ['paid', t('filter.paid')]], q.fee)}</select></div>
    <div class="field"><button class="btn btn-primary" type="submit">${icon('search', 18)}</button></div>
    <div class="field"><label>${t('filter.from')}</label><input class="input" type="date" name="from" value="${esc(q.from || '')}"></div>
    <div class="field"><label>${t('filter.to')}</label><input class="input" type="date" name="to" value="${esc(q.to || '')}"></div>
    <div class="field"><label>${t('filter.age')}</label><input class="input" type="number" min="3" max="99" name="age" value="${esc(q.age || '')}"></div>
    <div class="field"><label>${t('filter.entry')}</label><select name="entry"><option value="">${t('common.all')}</option>${opt([['team', t('cat.team')], ['individual', t('cat.individual')]], q.entry)}</select></div></form>
    <div class="grid auto" id="list" style="margin-top:1rem">${spinner()}</div><div class="center" style="margin-top:1rem"><button class="btn btn-light hide" id="more">${t('common.load_more')}</button></div></div>`;
  let page = 1;
  const params = () => { const f = Object.fromEntries(new FormData($('#flt'))); Object.keys(f).forEach((k) => !f[k] && delete f[k]); return f; };
  const load = async (reset = true) => {
    if (reset) { page = 1; $('#list').innerHTML = spinner(); }
    const f = params(); const qs = new URLSearchParams({ ...f, page, size: 12 });
    history.replaceState({}, '', '/competitions' + (Object.keys(f).length ? '?' + new URLSearchParams(f) : ''));
    const d = await get('/competitions?' + qs, { silent: true }).catch(() => null); if (!d) return;
    $('#total').textContent = t('common.found', { n: d.total });
    const html = d.items.map(compCard).join('');
    if (reset) $('#list').innerHTML = html || `<div class="empty" style="grid-column:1/-1">${t('common.nothing_found')}</div>`; else $('#list').insertAdjacentHTML('beforeend', html);
    $('#more').classList.toggle('hide', page * d.size >= d.total);
  };
  $('#flt').onsubmit = (e) => { e.preventDefault(); load(); };
  $$('#flt select').forEach((s) => s.onchange = () => load());
  $('#flt [name=q]').oninput = debounce(() => load(), 400);
  $('#more').onclick = () => { page++; load(false); };
  load();
}

// ---------- Musobaqa tafsiloti ----------
export async function competitionView(ctx) {
  const v = mountPublic('/competitions');
  v.innerHTML = `<div class="wrap section">${spinner()}</div>`;
  const code = ctx.query.code ? `?code=${encodeURIComponent(ctx.query.code)}` : '';
  let d;
  try { d = await get(`/competitions/${ctx.params.id}${code}`, { silent: true }); } catch { v.innerHTML = `<div class="wrap section">${empty(t('err.competition_not_found'), '🔍')}<div class="center"><a class="btn btn-light" href="/competitions" data-link>${t('nav.competitions')}</a></div></div>`; return; }
  const c = d.competition; const u = state.user; const isOwner = u && (u.id === c.organizer_id || u.role === 'superadmin');
  const bg = c.banner_url ? `url('${esc(c.banner_url)}') center/cover` : gradFor(c.id);
  const my = c.my_application;
  const cat = c.category || {};
  v.innerHTML = `<div style="background:${bg};color:#fff"><div style="background:linear-gradient(0deg,rgba(7,20,42,.85),rgba(7,20,42,.35))"><div class="wrap" style="padding-top:2rem;padding-bottom:2rem">
      <a href="/competitions" data-link style="color:#cbd5e1" class="small">${icon('back', 14)} ${t('nav.competitions')}</a>
      <div class="flex" style="margin:.6rem 0">${badge(c.status)}<span class="badge b-navy">${esc(sportName(c.sport))}</span><span class="badge">${t('format.' + c.format)}</span>${c.moderation === 'hidden' ? `<span class="badge b-red">${t('comp.hidden')}</span>` : ''}</div>
      <h1 style="color:#fff">${esc(c.title)}</h1>
      <div class="meta" style="color:#cbd5e1"><span>${icon('calendar', 15)} ${fmtDate(c.start_date)} – ${fmtDate(c.end_date)}</span><span>${icon('map', 15)} ${esc(c.venue?.name || c.venue_text || '—')}${c.region ? ', ' + esc(c.region) : ''}</span><span>${icon('users', 15)} ${c.entrants}/${c.max_entrants}</span><span>${icon('money', 15)} ${esc(fmtMoney(c.fee, c.currency))}</span></div>
      <div class="flex" style="margin-top:1.2rem" id="cta"></div></div></div></div>
    <div class="wrap section"><div class="tabs" id="tabs"><button data-tab="info" class="on">${t('comp.tab_info')}</button><button data-tab="entrants">${t('comp.tab_entrants')} (${c.entrants})</button><button data-tab="schedule">${t('comp.tab_schedule')}</button><button data-tab="draw">${t('draw.tab')}</button><button data-tab="standings">${t('comp.tab_standings')}</button></div><div id="tabc"></div></div>`;

  const cta = $('#cta');
  const btns = [];
  if (isOwner) btns.push(`<a class="btn btn-primary" href="/app/competition/${c.id}" data-link>${icon('settings', 18)} ${t('comp.manage')}</a>`);
  else if (c.status === 'registration_open') {
    if (!u) btns.push(`<button class="btn btn-primary" id="apply">${t('comp.apply')}</button>`);
    else if (u.role === 'participant') btns.push(my && ['pending', 'approved', 'waitlist'].includes(my.status) ? `<span class="badge b-green" style="font-size:.9rem;padding:.4rem .9rem">${t('comp.applied')}: ${t('status.' + my.status)}</span><button class="btn btn-light btn-sm" id="cancel-app">${t('comp.cancel_app')}</button>` : `<button class="btn btn-primary" id="apply">${t('comp.apply')}</button>`);
    else btns.push(`<span class="badge" style="background:rgba(255,255,255,.2);color:#fff">${t('comp.only_participants')}</span>`);
  }
  if (u && !isOwner) { btns.push(`<button class="btn btn-ghost" style="color:#fff" id="report">${icon('flag', 16)} ${t('comp.report')}</button>`); if (c.organizer) btns.push(`<a class="btn btn-ghost" style="color:#fff" href="/app/messages/${c.organizer.id}" data-link>${icon('chat', 16)} ${t('comp.write_org')}</a>`); }
  cta.innerHTML = btns.join('');

  const tabs = {
    info: async () => `<div class="grid g2" style="grid-template-columns:2fr 1fr"><div class="stack"><div class="card"><h3>${t('comp.about')}</h3><p style="white-space:pre-wrap">${esc(c.description || t('comp.no_description'))}</p></div>
      ${rulesCard(state.sports.find((x) => x.code === c.sport?.code || x.id === c.sport_id))}
      ${c.rules?.text ? `<div class="card"><h3>${t('comp.regulation')}</h3><p style="white-space:pre-wrap">${esc(c.rules.text)}</p></div>` : ''}</div>
      <div class="stack"><div class="card"><h3>${t('comp.details')}</h3><div class="list small">
        <div class="flex between"><span class="muted">${t('wiz.format')}</span><b>${t('format.' + c.format)}</b></div>
        <div class="flex between"><span class="muted">${t('wiz.entry')}</span><b>${t('cat.' + (cat.entry || 'team'))}</b></div>
        ${cat.age_min || cat.age_max ? `<div class="flex between"><span class="muted">${t('filter.age')}</span><b>${cat.age_min || '…'}–${cat.age_max || '…'}</b></div>` : ''}
        ${cat.gender && cat.gender !== 'any' ? `<div class="flex between"><span class="muted">${t('profile.gender')}</span><b>${t('gender.' + cat.gender)}</b></div>` : ''}
        <div class="flex between"><span class="muted">${t('wiz.reg_deadline')}</span><b>${c.reg_deadline ? fmtDateTime(c.reg_deadline) : '—'}</b></div>
        <div class="flex between"><span class="muted">${t('comp.entrants')}</span><b>${c.entrants} / ${c.max_entrants}</b></div>
        ${c.entry === 'team' || cat.entry !== 'individual' ? `<div class="flex between"><span class="muted">${t('wiz.team_size')}</span><b>${c.team_size_min}–${c.team_size_max}</b></div>` : ''}
        <div class="flex between"><span class="muted">${t('wiz.fee')}</span><b>${esc(fmtMoney(c.fee, c.currency))}</b></div></div></div>
      <div class="card"><h3>${t('comp.organizer')}</h3><div class="flex"><span class="avatar">${esc((c.organizer?.name || '?')[0])}</span><div><b>${esc(c.organizer?.name || '—')}</b>${c.contact ? `<div class="small muted">${esc(c.contact)}</div>` : ''}</div></div></div>
      ${c.venue ? `<div class="card"><h3>${t('comp.venue')}</h3><p><b>${esc(c.venue.name)}</b><br><span class="muted small">${esc(c.venue.address || '')}</span></p>${c.venue.lat ? `<a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="https://www.openstreetmap.org/directions?to=${c.venue.lat}%2C${c.venue.lng}">${icon('map', 16)} ${t('venue.route')}</a>` : ''}</div>` : ''}
      <div class="card"><h3>${t('rules.source_title')}</h3><div class="list small"><div class="flex between"><span class="muted">${t('rules.source')}</span><b>${esc(c.rules?.source_name || c.sport_rules?.source?.name || '—')}</b></div><div class="flex between"><span class="muted">${t('rules.version')}</span><b>${esc(c.rules?.source_version || t('rules.not_entered'))}</b></div><div class="flex between"><span class="muted">${t('rules.date')}</span><b>${esc(c.rules?.source_date || t('rules.not_entered'))}</b></div>${c.chief_referee ? `<div class="flex between"><span class="muted">${t('chief.chief')}</span><b>${esc(c.chief_referee.name)}</b></div>` : ''}</div>${c.rules?.source_version ? '' : `<div class="alert a-warn" style="margin-top:.6rem">${icon('alert', 18)} ${t('rules.unverified')}</div>`}</div>
      ${isOwner && c.invite_code ? `<div class="card"><h3>${t('comp.invite_link')}</h3><code>${esc(location.origin + '/competitions/' + c.id + '?code=' + c.invite_code)}</code></div>` : ''}</div></div>`,
    entrants: async () => { const r = await get(`/competitions/${c.id}/entrants${code}`, { silent: true }); return r.items.length ? `<div class="grid auto">${r.items.map((e, i) => `<div class="card flex"><span class="avatar">${i + 1}</span><b>${esc(e.name)}</b></div>`).join('')}</div>` : empty(t('comp.no_entrants'), '👥'); },
    schedule: async () => { const r = await get(`/competitions/${c.id}/matches${code}`, { silent: true }); if (!r.items.length) return empty(t('comp.no_schedule'), '🗓️'); const byDay = {}; r.items.forEach((m) => { const k = m.start_at ? fmtDate(m.start_at, { weekday: 'long', day: 'numeric', month: 'long' }) : '—'; (byDay[k] ||= []).push(m); }); return Object.entries(byDay).map(([day, ms]) => `<h4 style="margin:1rem 0 .4rem">${esc(day)}</h4><div class="card" style="padding:0">${ms.map((m) => matchRow(m)).join('')}</div>`).join(''); },
    draw: async () => {
      const [r, st] = await Promise.all([get(`/competitions/${c.id}/matches${code}`, { silent: true }), get(`/competitions/${c.id}/standings${code}`, { silent: true }).catch(() => ({}))]);
      const canEdit = !!u && (c.chief_referee ? c.chief_referee.id === u.id : u.id === c.organizer_id) && ['scheduled', 'in_progress'].includes(c.status);
      window.__drawMatches = r.items;
      return drawBlock(c, r.items, { canEdit, standings: st.table?.length && !['knockout', 'double_elimination'].includes(c.format) ? standingsTable(st.table, st.rules, { swiss: c.format === 'swiss' }) : '' });
    },
    standings: async () => { const [s, m] = await Promise.all([get(`/competitions/${c.id}/standings${code}`, { silent: true }), get(`/competitions/${c.id}/matches${code}`, { silent: true })]); return `${championsBlock(s.champions?.length ? s.champions : (s.champion ? [{ name: s.champion }] : []))}${swissInfo(s.swiss)}${bracket(m.items) ? `<div class="card"><h3>${t('comp.bracket')}</h3>${bracket(m.items)}</div>` : ''}${rankingTable(s.ranking, c.sport?.code)}${s.table?.length ? standingsTable(s.table, s.rules, { swiss: c.format === 'swiss' }) : ''}`; },
  };
  const show = async (k) => { $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === k)); $('#tabc').innerHTML = spinner(); try { $('#tabc').innerHTML = await tabs[k](); } catch { $('#tabc').innerHTML = empty(t('err.generic')); } };
  $('#tabc').addEventListener('click', async (e) => {
    const el = e.target.closest('[data-mid][data-open]'); if (!el || !el.closest('.can-edit')) return;
    const m = (window.__drawMatches || []).find((x) => x.id === el.dataset.mid); if (!m) return;
    m.sport_code = c.sport?.code; m.competition_id = c.id;
    await openResultModal(m, { organizer: true });
    show('draw');
  });
  $('#tabc').addEventListener('click', async (e) => { if (!e.target.closest('#swiss-next')) return; try { await post(`/competitions/${c.id}/swiss/next`); toast(t('common.done')); show('draw'); } catch { /* api.js xatoni ko'rsatadi */ } });
  $('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); };
  show('info');

  $('#apply')?.addEventListener('click', () => applyFlow(c, ctx.query.code));
  $('#cancel-app')?.addEventListener('click', async () => { if (await confirmBox(t('comp.cancel_app'), t('comp.cancel_confirm'), { danger: true })) { await post(`/applications/${my.id}/cancel`); toast(t('common.done')); competitionView(ctx); } });
  $('#report')?.addEventListener('click', async () => { const reason = await promptBox(t('comp.report'), t('comp.report_reason')); if (reason) { await post('/reports', { target_type: 'competition', target_id: c.id, competition_id: c.id, reason }); toast(t('comp.report_sent')); } });
}

async function applyFlow(c, code) {
  if (!state.user) { sessionStorage.setItem('st_redirect', `/competitions/${c.id}`); toast(t('comp.login_first'), 'warn'); return navigate('/login'); }
  if (!(await ensureProfile())) return;
  const entry = c.category?.entry || 'team';
  let teamsHtml = '';
  if (entry === 'team') {
    const { items } = await get('/me/teams');
    const caps = items.filter((x) => x.my_role === 'captain' && x.my_status === 'active');
    if (!caps.length) return modal({ title: t('comp.apply'), body: `<div class="alert a-warn">${t('comp.need_team')}</div>`, actions: [{ label: t('common.cancel') }, { label: t('teams.create'), cls: 'btn-primary', value: 'go' }] }).then((r) => r === 'go' && navigate('/app/teams'));
    teamsHtml = `<div class="field"><label>${t('comp.choose_team')}</label><select name="team_id">${caps.map((x) => `<option value="${x.id}">${esc(x.name)} (${x.members.filter((m) => m.status === 'active').length})</option>`).join('')}</select><span class="hint">${t('comp.team_size_hint', { min: c.team_size_min, max: c.team_size_max })}</span></div>`;
  }
  const wcs = c.weight_classes || [];
  const extraHtml = `${wcs.length ? `<div class="row"><div class="field"><label>${t('chief.weight_class')}</label><select name="weight_class">${wcs.map((w) => `<option>${esc(w.label)}</option>`).join('')}</select></div><div class="field"><label>${t('apply.weight_kg')}</label><input class="input" type="number" step="0.1" min="10" max="300" name="weight_kg"></div></div><span class="hint">${t('apply.weight_hint')}</span>` : ''}${['chess', 'checkers'].includes(c.sport?.code) ? `<div class="field"><label>${t('apply.rating')}</label><input class="input" type="number" min="0" max="4000" name="rating"></div>` : ''}${['athletics', 'swimming', 'cycling'].includes(c.sport?.code) ? `<div class="field"><label>${t('apply.seed_time')}</label><input class="input" name="seed_time" placeholder="mm:ss.xx"><span class="hint">${t('apply.seed_hint')}</span></div>` : ''}`;
  const res = await modal({ title: t('comp.apply'), body: `<p><b>${esc(c.title)}</b></p>${teamsHtml}${extraHtml}${Number(c.fee) > 0 ? `<div class="alert a-warn" style="margin-bottom:.8rem">${icon('info', 18)}<div>${t('comp.fee_notice', { fee: fmtMoney(c.fee, c.currency) })}</div></div>` : ''}<div class="field"><label>${t('comp.note')}</label><textarea name="note" maxlength="500"></textarea></div>`, actions: [{ label: t('common.cancel') }, { label: t('comp.submit_app'), cls: 'btn-primary', submit: async (data) => { try { return await post(`/competitions/${c.id}/apply`, { ...data, code }); } catch { return false; } } }] });
  if (res?.application) { toast(t('comp.applied_ok')); navigate(`/competitions/${c.id}`, { replace: true }); window.dispatchEvent(new Event('st:rerender')); }
}

// ---------- Sport turlari ----------
export function sportsView() {
  const v = mountPublic('/sports');
  setTimeout(() => v.addEventListener('click', (e) => { const b = e.target.closest('[data-rules]'); if (!b) return; e.preventDefault(); const sp = state.sports.find((x) => x.code === b.dataset.rules); if (sp) modal({ title: t('rules.title'), body: rulesCard(sp), actions: [{ label: t('common.close') || 'OK' }] }); }));
  v.innerHTML = `<div class="wrap section"><div class="page-head"><h1>${t('nav.sports')}</h1></div><div class="grid auto">${state.sports.map((s) => `<a class="card" href="/competitions?sport=${s.code}" data-link style="text-decoration:none;color:inherit"><div style="padding:.2rem 0">${sportIco(s, 56)}</div><h3>${esc(sportName(s))}</h3><p><button type="button" class="btn btn-light btn-sm" data-rules="${s.code}">${t('rules.view')}</button></p><p class="muted small">${t('sport.' + s.kind)} · ${t('standings.rules', { w: s.config?.points?.win ?? 3, d: s.config?.points?.draw ?? 1, l: s.config?.points?.loss ?? 0 })}</p></a>`).join('')}</div></div>`;
}

// ---------- Reyting ----------
export async function rankingsView(ctx) {
  const v = mountPublic('/rankings');
  let sport = ctx.query.sport || '', type = '';
  v.innerHTML = `<div class="wrap section"><div class="page-head"><h1>${t('nav.rankings')}</h1></div><div class="card flex"><select id="rs" style="max-width:260px"><option value="">${t('common.all')}</option>${state.sports.map((s) => `<option value="${s.code}" ${s.code === sport ? 'selected' : ''}>${esc(sportName(s))}</option>`).join('')}</select>
    <div class="seg" id="rt"><button data-t="" class="on">${t('common.all')}</button><button data-t="team">${t('rank.teams')}</button><button data-t="athlete">${t('rank.athletes')}</button></div></div><div id="rl" style="margin-top:1rem">${spinner()}</div></div>`;
  const load = async () => { const d = await get(`/rankings?sport=${sport}&type=${type}`, { silent: true }); $('#rl').innerHTML = d.items.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>#</th><th>${t('standings.team')}</th><th>${t('rank.type')}</th><th class="num">${t('standings.p')}</th><th class="num">${t('standings.w')}</th><th class="num">${t('standings.d')}</th><th class="num">${t('standings.l')}</th><th class="num">${t('standings.pts')}</th></tr></thead><tbody>${d.items.map((r) => `<tr><td class="rank">${r.rank}</td><td><b>${esc(r.name)}</b></td><td>${t('rank.' + r.kind)}</td><td class="num">${r.played}</td><td class="num">${r.won}</td><td class="num">${r.drawn}</td><td class="num">${r.lost}</td><td class="num"><b>${r.points}</b></td></tr>`).join('')}</tbody></table></div>` : empty(t('home.no_results'), '🏅'); };
  $('#rs').onchange = (e) => { sport = e.target.value; load(); };
  $('#rt').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.t; $$('#rt button').forEach((x) => x.classList.toggle('on', x === b)); load(); };
  load();
}

// ---------- Jamoalar ----------
export async function teamsPublicView() {
  const v = mountPublic('/teams');
  v.innerHTML = `<div class="wrap section"><div class="page-head"><h1>${t('nav.teams')}</h1></div><div id="tl">${spinner()}</div></div>`;
  const d = await get('/teams', { silent: true });
  $('#tl').innerHTML = d.items.length ? `<div class="grid auto">${d.items.map((x) => `<div class="card flex">${avatar(x.name, x.logo_url, 48)}<div class="grow"><b>${esc(x.name)}</b><div class="small muted">${esc(x.region || '')} · ${x.members} ${t('teams.members')}</div></div>${x.sport ? sportIco({ code: x.sport }, 30) : ''}</div>`).join('')}</div>` : empty(t('teams.none_public'), '👥');
}

// ---------- Xarita ----------
let leafletLoading = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return leafletLoading ||= new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s);
  });
}
const dist = (a, b) => { const R = 6371, rad = (x) => x * Math.PI / 180; const dl = rad(b.lat - a.lat), dg = rad(b.lng - a.lng); const h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

export async function venuesView(ctx, { shell = false } = {}) {
  const v = shell ? $('#view') : mountPublic('/venues');
  v.innerHTML = `<div class="${shell ? '' : 'wrap section'}"><div class="page-head"><h1>${t('nav.map')}</h1><button class="btn btn-light" id="near">${icon('map', 16)} ${t('venue.near_me')}</button></div>
    <div class="card filters" style="grid-template-columns:2fr 1fr 1fr"><div class="field"><label>${t('common.search')}</label><input class="input" id="vq"></div><div class="field"><label>${t('filter.region')}</label><select id="vr"><option value="">${t('common.all')}</option>${REGIONS.map((r) => `<option>${r}</option>`).join('')}</select></div>
    <div class="field"><label>${t('venue.kind')}</label><select id="vk"><option value="">${t('common.all')}</option>${['stadium', 'hall', 'field', 'complex'].map((k) => `<option value="${k}">${t('venue.k_' + k)}</option>`).join('')}</select></div></div>
    <div class="grid g2" style="grid-template-columns:1.4fr 1fr;margin-top:1rem"><div><div id="map" role="application" aria-label="${t('nav.map')}"></div><div class="hide alert a-warn" id="mapfail" style="margin-top:.6rem">${t('venue.map_fail')}</div></div><div id="vlist" class="stack">${spinner()}</div></div></div>`;
  let map, layer, items = [], me = null;
  let leafletOk = true;
  try { await loadLeaflet(); map = L.map('map').setView([41.3111, 69.2797], 6); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map); layer = L.layerGroup().addTo(map); } catch { leafletOk = false; $('#map').classList.add('hide'); $('#mapfail').classList.remove('hide'); }
  const draw = () => {
    const rows = [...items]; if (me) rows.forEach((x) => { x._d = x.lat != null ? dist(me, x) : null; }), rows.sort((a, b) => (a._d ?? 1e9) - (b._d ?? 1e9));
    $('#vlist').innerHTML = rows.length ? rows.map((x) => `<div class="card"><div class="flex between"><b>${esc(x.name)}</b>${x._d != null ? `<span class="badge b-blue">${x._d.toFixed(1)} km</span>` : ''}</div><div class="small muted">${esc(x.address || '')} ${x.region ? '· ' + esc(x.region) : ''}</div>
      <div class="meta"><span>${icon('clock', 14)} ${esc(x.working_hours || '—')}</span><span>${icon('phone', 14)} ${esc(x.phone || '—')}</span><span>${t('venue.fields')}: ${x.fields}</span><span>${t('venue.busy')}: ${x.matches_next_7d}</span></div>
      ${x.lat != null ? `<div class="flex" style="margin-top:.5rem"><button class="btn btn-light btn-sm" data-focus="${x.id}">${icon('map', 14)} ${t('venue.show')}</button><a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="https://www.openstreetmap.org/directions?${me ? `from=${me.lat}%2C${me.lng}&` : ''}to=${x.lat}%2C${x.lng}">${t('venue.route')}</a></div>` : ''}</div>`).join('') : empty(t('venue.none'), '📍');
    if (leafletOk) { layer.clearLayers(); const pts = []; rows.filter((x) => x.lat != null).forEach((x) => { const m = L.marker([x.lat, x.lng]).addTo(layer); m.bindPopup(`<b>${esc(x.name)}</b><br>${esc(x.address || '')}`); x._m = m; pts.push([x.lat, x.lng]); }); if (me) L.circleMarker([me.lat, me.lng], { radius: 8, color: '#10b981' }).addTo(layer).bindPopup(t('venue.you')); if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 14 }); }
  };
  const load = async () => { const qs = new URLSearchParams({ q: $('#vq').value, region: $('#vr').value, kind: $('#vk').value }); for (const [k, val] of [...qs]) if (!val) qs.delete(k); const d = await get('/venues?' + qs, { silent: true }); items = d.items; draw(); };
  $('#vq').oninput = debounce(load, 350); $('#vr').onchange = load; $('#vk').onchange = load;
  $('#near').onclick = () => navigator.geolocation?.getCurrentPosition((p) => { me = { lat: p.coords.latitude, lng: p.coords.longitude }; draw(); }, () => toast(t('venue.geo_denied'), 'warn'), { timeout: 8000 });
  $('#vlist').onclick = (e) => { const b = e.target.closest('[data-focus]'); if (!b || !leafletOk) return; const x = items.find((i) => i.id === b.dataset.focus); map.setView([x.lat, x.lng], 16); x._m?.openPopup(); $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  load();
}

// ---------- Platforma haqida / Aloqa ----------
export function aboutView() {
  const v = mountPublic('/about');
  v.innerHTML = `<div class="wrap section" style="max-width:860px"><h1>${t('about.title')}</h1><p class="lead muted">${t('about.text')}</p>
    <div class="grid g2" style="margin:1.5rem 0">${['org', 'part', 'ref', 'mod'].map((k) => `<div class="card"><h3>${t('about.' + k + '_t')}</h3><p class="muted">${t('about.' + k)}</p></div>`).join('')}</div>
    <div class="card" id="terms"><h3>${t('auth.terms')}</h3><div class="alert a-warn">${icon('alert', 18)} ${t('about.legal_draft')}</div><p>${t('about.terms_text')}</p></div>
    <div class="card" id="privacy"><h3>${t('auth.privacy')}</h3><div class="alert a-warn">${icon('alert', 18)} ${t('about.legal_draft')}</div><p>${t('about.privacy_text')}</p></div></div>`;
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

export function contactView() {
  const v = mountPublic('/contact');
  v.innerHTML = `<div class="wrap section" style="max-width:620px"><h1>${t('nav.contact')}</h1><p class="muted">${t('contact.sub')}</p><form class="card" id="cf"><div class="row"><div class="field"><label>${t('contact.name')}</label><input class="input" name="name" required minlength="2" value="${esc(fullName(state.user))}"></div><div class="field"><label>${t('auth.email')}</label><input class="input" type="email" name="email" required value="${esc(state.user?.email || '')}"></div></div><div class="field"><label>${t('contact.message')}</label><textarea name="message" required minlength="10" maxlength="2000"></textarea></div><button class="btn btn-primary" type="submit">${t('contact.send')}</button></form></div>`;
  $('#cf').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await post('/contact', { ...d, lang: getLang() }); toast(t('contact.sent')); e.target.reset(); } catch { /* toast */ } };
}

void tr; void matchRow; void ApiError;
