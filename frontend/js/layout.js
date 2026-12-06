// Ommaviy sayt va dashboard qobig'i (navigatsiya, topbar, pastki menyu)
import { $, $$, esc, icon, logo, state, initials, fullName, debounce, sportName, fmtDate } from './core.js';
import { t, getLang, setLang, supported } from './i18n.js';
import { get, post } from './api.js';
import { navigate } from './router.js';
import { clearIfLoggedOut } from './applock.js';
import { isStandalone, isIOS, promptInstall } from './pwa.js';

let layoutKind = null;
let pollTimer = null;
export const resetLayout = () => { layoutKind = null; };

const LANG_NAMES = { uz: "O'zbekcha", ru: 'Русский', en: 'English' };
const langSwitch = () => `<label class="lang-sel">${icon('globe', 16)}<select data-langsel aria-label="Language">${supported.map((l) => `<option value="${l}" ${getLang() === l ? 'selected' : ''}>${LANG_NAMES[l] || l.toUpperCase()}</option>`).join('')}</select></label>`;
const installBtn = () => (isStandalone() ? '' : `<button type="button" class="btn btn-light btn-sm install-btn" data-install title="${esc(t('pwa.get_app'))}">${icon('download', 16)}<span>${t('pwa.get_app')}</span></button>`);
export { langSwitch, installBtn };

export async function changeLang(l) {
  await setLang(l);
  if (state.user) { try { await (await import('./api.js')).patch('/me', { lang: l }, { silent: true }); state.user.lang = l; } catch { /* ignore */ } }
  resetLayout();
  window.dispatchEvent(new Event('st:rerender'));
}

document.addEventListener('change', (e) => { const sel = e.target.closest('[data-langsel]'); if (sel) changeLang(sel.value); });
document.addEventListener('click', async (e) => {
  if (!e.target.closest('[data-install]')) return;
  const r = await promptInstall();
  if (r === 'prompted') return;
  const { modal } = await import('./core.js');
  const steps = r === 'ios' ? [t('pwa.ios1'), t('pwa.ios2'), t('pwa.ios3')] : [t('pwa.manual')];
  modal({ title: t('pwa.install'), body: `<p class="muted">${t('pwa.install_text')}</p><ol class="how">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`, actions: [{ label: t('common.close') || 'OK' }] });
});

export const MENUS = {
  participant: [['home', '/app', 'nav.dashboard'], ['trophy', '/competitions', 'nav.competitions'], ['list', '/app/applications', 'nav.applications'], ['users', '/app/teams', 'nav.teams'], ['calendar', '/app/matches', 'nav.matches'], ['chart', '/rankings', 'nav.rankings'], ['chart', '/app/stats', 'nav.stats'], ['chat', '/app/messages', 'nav.messages'], ['bell', '/app/notifications', 'nav.notifications'], ['settings', '/app/settings', 'nav.settings'], ['help', '/app/help', 'nav.help']],
  organizer: [['home', '/app', 'nav.dashboard'], ['trophy', '/app/my-competitions', 'nav.my_competitions'], ['plus', '/app/competition/new', 'nav.new_competition'], ['flag', '/app/appeals', 'nav.appeals'], ['map', '/app/venues', 'nav.venues'], ['chat', '/app/messages', 'nav.messages'], ['bell', '/app/notifications', 'nav.notifications'], ['settings', '/app/settings', 'nav.settings'], ['help', '/app/help', 'nav.help']],
  chief_referee: [['home', '/app', 'nav.dashboard'], ['trophy', '/app/chief-competitions', 'nav.chief_competitions'], ['flag', '/app/chief-appeals', 'nav.appeals'], ['chart', '/app/chief-reports', 'nav.chief_reports'], ['calendar', '/app/referee-matches', 'nav.my_matches'], ['chat', '/app/messages', 'nav.messages'], ['bell', '/app/notifications', 'nav.notifications'], ['settings', '/app/settings', 'nav.settings'], ['help', '/app/help', 'nav.help']],
  referee: [['home', '/app', 'nav.dashboard'], ['calendar', '/app/referee-matches', 'nav.my_matches'], ['chat', '/app/messages', 'nav.messages'], ['bell', '/app/notifications', 'nav.notifications'], ['settings', '/app/settings', 'nav.settings'], ['help', '/app/help', 'nav.help']],
  moderator: [['home', '/app', 'nav.dashboard'], ['shield', '/app/moderation', 'nav.moderation'], ['trophy', '/app/moderation/competitions', 'nav.competitions'], ['chat', '/app/messages', 'nav.messages'], ['bell', '/app/notifications', 'nav.notifications'], ['settings', '/app/settings', 'nav.settings'], ['help', '/app/help', 'nav.help']],
  superadmin: [['home', '/app', 'nav.dashboard'], ['users', '/app/admin/users', 'nav.users'], ['trophy', '/app/admin/competitions', 'nav.competitions'], ['shield', '/app/moderation', 'nav.moderation'], ['money', '/app/admin/payments', 'nav.payments'], ['list', '/app/admin/audit', 'nav.audit'], ['star', '/app/admin/sports', 'nav.sports'], ['map', '/app/venues', 'nav.venues'], ['settings', '/app/admin/system', 'nav.system'], ['chat', '/app/messages', 'nav.messages'], ['bell', '/app/notifications', 'nav.notifications'], ['settings', '/app/settings', 'nav.settings'], ['help', '/app/help', 'nav.help']],
};

// Telefon pastki menyusi: har bir rolda 5 ta asosiy bo'lim (birinchisi — bosh sahifa, oxirgisi — sozlamalar)
const BOTTOM = {
  participant: [['home', '/app', 'nav.home'], ['trophy', '/competitions', 'nav.competitions'], ['users', '/app/teams', 'nav.teams'], ['calendar', '/app/matches', 'nav.matches'], ['settings', '/app/settings', 'nav.settings']],
  organizer: [['home', '/app', 'nav.home'], ['trophy', '/app/my-competitions', 'nav.my_competitions'], ['plus', '/app/competition/new', 'nav.new'], ['chat', '/app/messages', 'nav.messages'], ['settings', '/app/settings', 'nav.settings']],
  chief_referee: [['home', '/app', 'nav.home'], ['trophy', '/app/chief-competitions', 'nav.competitions'], ['calendar', '/app/referee-matches', 'nav.matches'], ['flag', '/app/chief-appeals', 'nav.appeals'], ['settings', '/app/settings', 'nav.settings']],
  referee: [['home', '/app', 'nav.home'], ['calendar', '/app/referee-matches', 'nav.matches'], ['chat', '/app/messages', 'nav.messages'], ['bell', '/app/notifications', 'nav.notifications'], ['settings', '/app/settings', 'nav.settings']],
  moderator: [['home', '/app', 'nav.home'], ['shield', '/app/moderation', 'nav.moderation'], ['trophy', '/app/moderation/competitions', 'nav.competitions'], ['chat', '/app/messages', 'nav.messages'], ['settings', '/app/settings', 'nav.settings']],
  superadmin: [['home', '/app', 'nav.home'], ['users', '/app/admin/users', 'nav.users'], ['trophy', '/app/admin/competitions', 'nav.competitions'], ['shield', '/app/moderation', 'nav.moderation'], ['settings', '/app/settings', 'nav.settings']],
};

// ---------- Ommaviy qobiq ----------
export function mountPublic(active = '') {
  // Tizimga kirgan foydalanuvchi uchun ommaviy sahifalar (musobaqalar, reyting, jamoalar...) kabinet ichida, yon menyu bilan ochiladi
  if (state.user && !['/', '/about', '/contact'].includes(active)) return mountApp(active);
  if (layoutKind !== 'public') {
    layoutKind = 'public';
    const u = state.user;
    const links = [['/', 'nav.home'], ['/competitions', 'nav.competitions'], ['/sports', 'nav.sports'], ['/rankings', 'nav.rankings'], ['/teams', 'nav.teams'], ['/venues', 'nav.map'], ['/help', 'nav.help']];
    $('#app').innerHTML = `
      <header class="pub-nav" id="pubnav"><div class="in">${logo()}
        <button class="burger" id="burger" aria-label="Menu" aria-expanded="false">${icon('menu', 26)}</button>
        <div class="panel"><nav aria-label="Main">${links.map(([h, k]) => `<a href="${h}" data-link data-nav="${h}">${t(k)}</a>`).join('')}</nav>
          <div class="right-actions flex">${installBtn()}${langSwitch()}${u ? `<a class="btn btn-primary btn-sm" href="/app" data-link>${icon('home', 16)} ${t('nav.cabinet')}</a>` : `<a class="btn btn-light btn-sm" href="/login" data-link>${t('auth.login')}</a><a class="btn btn-primary btn-sm" href="/register" data-link>${t('auth.register')}</a>`}</div></div>
      </div></header>
      <main id="view"></main>
      <footer class="foot"><div class="wrap"><div class="grid g4">
        <div>${logo(true)}<p style="margin-top:.8rem">${t('footer.tagline')}</p></div>
        <div><h4>${t('footer.platform')}</h4><a href="/competitions" data-link>${t('nav.competitions')}</a><a href="/rankings" data-link>${t('nav.rankings')}</a><a href="/venues" data-link>${t('nav.map')}</a></div>
        <div><h4>${t('footer.help')}</h4><a href="/help" data-link>${t('nav.help')}</a><a href="/about" data-link>${t('nav.about')}</a><a href="/contact" data-link>${t('nav.contact')}</a></div>
        <div><h4>${t('footer.legal')}</h4><a href="/about#terms" data-link>${t('auth.terms')}</a><a href="/about#privacy" data-link>${t('auth.privacy')}</a></div>
      </div><p class="small" style="margin-top:1.6rem;opacity:.7">© ${new Date().getFullYear()} SportTurnir</p></div></footer>`;
    $('#burger').onclick = () => { const n = $('#pubnav'); const o = n.classList.toggle('open'); $('#burger').setAttribute('aria-expanded', o); };
  }
  $('#pubnav')?.classList.remove('open');
  $$('#pubnav [data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === active || (active && a.dataset.nav !== '/' && active.startsWith(a.dataset.nav))));
  const view = $('#view'); view.onclick = null; view.onsubmit = null; return view;
}

// ---------- Dashboard qobig'i ----------
const SWITCHABLE = ['participant', 'organizer', 'referee'];
function rolesHtml(u) {
  if (u.is_admin) return `<div class="menu-sec">${t('role.switch')}</div>${(u.roles || []).map((r) => `<button data-role="${r}" class="${r === u.role ? 'on' : ''}">${icon(r === u.role ? 'check' : 'user', 18)} ${t('role.' + r)}</button>`).join('')}`;
  if (!SWITCHABLE.includes(u.role)) return '';
  const have = u.roles || [u.role]; const add = SWITCHABLE.filter((r) => !have.includes(r));
  return `<div class="menu-sec">${t('role.switch')}</div>${have.map((r) => `<button data-role="${r}" class="${r === u.role ? 'on' : ''}">${icon(r === u.role ? 'check' : 'user', 18)} ${t('role.' + r)}</button>`).join('')}${add.map((r) => `<button data-addrole="${r}">${icon('plus', 18)} ${t('role.add_' + r)}</button>`).join('')}<hr>`;
}
async function changeRole(kind, role) {
  try {
    const r = await post(kind === 'add' ? '/me/roles' : '/me/role', { role });
    state.user = r.user; resetLayout(); navigate('/app', { replace: true }); window.dispatchEvent(new Event('st:rerender'));
  } catch { /* xato api.js tomonidan ko'rsatiladi */ }
}

export function mountApp(active = '/app') {
  const u = state.user;
  if (layoutKind !== 'app') {
    layoutKind = 'app';
    const menu = MENUS[u.role] || MENUS.participant;
    const bottom = BOTTOM[u.role] || BOTTOM.participant;
    $('#app').innerHTML = `
      <div class="shell">
        <aside class="sidebar" id="sidebar" aria-label="Menu">${logo(true)}
          <div class="sb-user"><span class="avatar" style="width:38px;height:38px;font-size:.85rem">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : initials(u)}</span><div><b>${esc(fullName(u))}</b><small>${t('role.' + u.role)}</small></div></div>
          <div class="nav-sep">${t('nav.menu')}</div>
          ${menu.map(([ic, p, k]) => `<a class="nav-i" href="${p}" data-link data-nav="${p}">${icon(ic, 20)}<span>${t(k)}</span>${p === '/app/notifications' ? '<span class="cnt hide" data-unread></span>' : ''}</a>`).join('')}
          <button class="nav-i" id="logout-btn" style="margin-top:auto;background:none;border:0;cursor:pointer;width:100%;font-family:inherit">${icon('logout', 20)}<span>${t('auth.logout')}</span></button>
        </aside>
        <div class="main">
          <header class="topbar">
            <button class="icon-btn menu-btn hide" id="menu-btn" aria-label="Menu">${icon('menu', 24)}</button>
            <div class="search">${icon('search', 18)}<input id="gsearch" type="search" placeholder="${esc(t('search.placeholder'))}" autocomplete="off" aria-label="${esc(t('search.placeholder'))}"><div id="gresults" class="search-res hide"></div></div>
            <div class="grow"></div>
            ${installBtn()}${langSwitch()}
            <a class="icon-btn" href="/app/notifications" data-link aria-label="${t('nav.notifications')}">${icon('bell', 22)}<span class="dot hide" data-unread></span></a>
            <div style="position:relative"><button class="icon-btn who" id="user-btn" aria-haspopup="true" aria-label="${t('nav.profile')}"><span class="who-t"><b>${esc(u.first_name || '')}</b><small>${t('role.' + u.role)}</small></span><span class="avatar" style="width:36px;height:36px;font-size:.85rem">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : initials(u)}</span></button>
              <div class="menu hide" id="user-menu"><div style="padding:.6rem .8rem"><b>${esc(fullName(u))}</b><div class="small muted">${esc(u.email)}</div><span class="badge b-green" style="margin-top:.3rem">${t('role.' + u.role)}</span></div>
                ${rolesHtml(u)}<a href="/app/settings" data-link>${icon('settings', 18)} ${t('nav.settings')}</a><a href="/" data-link>${icon('globe', 18)} ${t('nav.public_site')}</a><button id="logout-btn2">${icon('logout', 18)} ${t('auth.logout')}</button></div></div>
          </header>
          <div id="tip-slot"></div>
          <div class="content" id="view"></div>
        </div>
      </div>
      <nav class="bottom-nav" aria-label="Quick">${bottom.map(([ic, p, k]) => `<a href="${p}" data-link data-nav="${p}">${icon(ic, 22)}<span>${t(k)}</span>${p === '/app/notifications' ? '<span class="cnt hide" data-unread></span>' : ''}</a>`).join('')}</nav>`;
    wireShell();
    paintUnread();
  }
  paintTip(active);
  $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === active));
  $('#sidebar')?.classList.remove('open'); $('.scrim')?.remove();
  const view = $('#view'); view.onclick = null; view.onsubmit = null; return view;
}

// Yangi foydalanuvchilar uchun tushuntirish: bitta hisob — bir nechta rol, jamoa, sardor va murabbiy (bir marta ko'rsatiladi)
function paintTip(active) {
  const slot = $('#tip-slot'); if (!slot) return;
  const u = state.user; const key = `st_tip_roles_${u.id}`;
  let seen = false; try { seen = !!localStorage.getItem(key); } catch { /* ignore */ }
  if (active !== '/app' || seen || !SWITCHABLE.includes(u.role)) { slot.innerHTML = ''; return; }
  slot.innerHTML = `<div class="tip-card"><div class="tip-ico">${icon('info', 22)}</div><div class="grow"><b>${t('tip.roles_title')}</b><p>${t('tip.roles_text')}</p>
    <ul><li>${t('tip.roles_1')}</li><li>${t('tip.roles_2')}</li><li>${t('tip.roles_3')}</li></ul>
    <div class="flex" style="gap:.5rem;flex-wrap:wrap"><button class="btn btn-primary btn-sm" id="tip-roles">${t('tip.open_roles')}</button><a class="btn btn-light btn-sm" href="/app/help#r-${u.role}" data-link>${t('tip.more')}</a><button class="btn btn-ghost btn-sm" id="tip-ok">${t('tip.ok')}</button></div></div></div>`;
  $('#tip-ok').onclick = () => { try { localStorage.setItem(key, '1'); } catch { /* ignore */ } slot.innerHTML = ''; };
  $('#tip-roles').onclick = () => { $('#user-menu')?.classList.remove('hide'); $('#user-menu')?.scrollIntoView({ block: 'nearest' }); };
}

function wireShell() {
  const sb = $('#sidebar');
  const open = () => { sb.classList.add('open'); const s = document.createElement('div'); s.className = 'scrim'; s.onclick = () => { sb.classList.remove('open'); s.remove(); }; document.body.appendChild(s); };
  $('#menu-btn').onclick = open;
  sb.addEventListener('click', (e) => { if (e.target.closest('a')) { sb.classList.remove('open'); $('.scrim')?.remove(); } });
  const menu = $('#user-menu');
  $('#user-btn').onclick = (e) => { e.stopPropagation(); menu.classList.toggle('hide'); };
  document.addEventListener('click', (e) => { if (!e.target.closest('#user-menu')) menu?.classList.add('hide'); if (!e.target.closest('.search')) $('#gresults')?.classList.add('hide'); });
  menu.addEventListener('click', (e) => {
    const rb = e.target.closest('[data-role]'), ab = e.target.closest('[data-addrole]');
    if (rb) { menu.classList.add('hide'); changeRole('switch', rb.dataset.role); }
    else if (ab) { menu.classList.add('hide'); changeRole('add', ab.dataset.addrole); }
    else if (e.target.closest('a')) menu.classList.add('hide');
  });
  $('#logout-btn').onclick = logout; $('#logout-btn2').onclick = logout;
  const input = $('#gsearch'), res = $('#gresults');
  input.addEventListener('input', debounce(async () => {
    const q = input.value.trim(); if (q.length < 2) return res.classList.add('hide');
    const d = await get('/search?q=' + encodeURIComponent(q), { silent: true }).catch(() => null); if (!d) return;
    const sec = (title, items, fn) => items.length ? `<h5>${t(title)}</h5>${items.map(fn).join('')}` : '';
    const html = sec('search.competitions', d.competitions, (c) => `<a href="/competitions/${c.id}" data-link>${esc(c.title)} <span class="muted small">· ${esc(fmtDate(c.start_date))}</span></a>`)
      + sec('search.teams', d.teams, (x) => `<a href="/teams" data-link>👥 ${esc(x.name)}</a>`)
      + sec('search.venues', d.venues, (v) => `<a href="/venues" data-link>📍 ${esc(v.name)}</a>`)
      + sec('search.athletes', d.athletes, (a) => `<a href="/rankings" data-link>🏃 ${esc(a.name)}</a>`);
    res.innerHTML = html || `<div class="empty">${t('common.nothing_found')}</div>`; res.classList.remove('hide');
  }, 280));
  res.addEventListener('click', () => res.classList.add('hide'));
}

export async function logout() {
  try { await post('/auth/logout', {}, { silent: true }); } catch { /* ignore */ }
  state.user = null; clearIfLoggedOut(); resetLayout(); stopPolling();
  navigate('/');
}

export function paintUnread() {
  $$('[data-unread]').forEach((el) => { el.textContent = state.unread > 99 ? '99+' : state.unread; el.classList.toggle('hide', !state.unread); });
}
export async function refreshUnread() {
  if (!state.user) return;
  const d = await get('/notifications?unread=1', { silent: true }).catch(() => null);
  if (d) { state.unread = d.unread; paintUnread(); }
}
export function startPolling() { stopPolling(); refreshUnread(); pollTimer = setInterval(refreshUnread, 60000); }
export function stopPolling() { clearInterval(pollTimer); }
void sportName;
