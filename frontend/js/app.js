// Ilova yuklanishi: til, sessiya, yo'nalishlar, PWA va ilova qulfi
import { state, $, toast, empty } from './core.js';
import { setLang, detectLang, t, onLangChange } from './i18n.js';
import { get, setUnauthorizedHandler } from './api.js';
import { addRoute, setNotFound, setGuard, startRouter, render, navigate } from './router.js';
import { mountPublic, mountApp, startPolling, stopPolling, resetLayout } from './layout.js';
import { registerSW, initInstall, watchOnline, watchVersion } from './pwa.js';
import { BUILD } from './version.js';
import { initLock, setWipeHandler, clearIfLoggedOut } from './applock.js';
import { loginView, registerView, forgotView } from './views/auth.js';
import * as pub from './views/public.js';
import { helpView } from './views/help.js';
import * as com from './views/common.js';
import * as par from './views/participant.js';
import * as ref from './views/referee.js';
import * as chf from './views/chief.js';
import { initPhones } from './phone.js';
import { initDates } from './dates.js';
initPhones(); initDates();
import * as org from './views/organizer.js';
import * as adm from './views/admin.js';

const byRole = (map) => (ctx) => { const f = map[state.user.role]; return f ? f(ctx) : navigate('/'); };

// Ommaviy
addRoute('/', pub.homeView);
addRoute('/competitions', pub.competitionsView);
addRoute('/competitions/:id', pub.competitionView);
addRoute('/sports', pub.sportsView);
addRoute('/rankings', pub.rankingsView);
addRoute('/teams', pub.teamsPublicView);
addRoute('/venues', (ctx) => pub.venuesView(ctx));
addRoute('/about', pub.aboutView);
addRoute('/contact', pub.contactView);
addRoute('/help', (ctx) => helpView(ctx));
addRoute('/login', loginView, { guest: true });
addRoute('/register', registerView, { guest: true });
addRoute('/forgot', forgotView, { guest: true });

// Kabinet
const A = { auth: true };
addRoute('/app', byRole({ participant: par.participantDashboard, organizer: org.organizerDashboard, referee: ref.refereeDashboard, chief_referee: chf.chiefDashboard, moderator: adm.moderationView, superadmin: adm.adminDashboard }), A);
addRoute('/app/applications', par.applicationsView, A);
addRoute('/app/teams', par.teamsView, A);
addRoute('/app/matches', par.myMatchesView, A);
addRoute('/app/stats', par.statsView, A);
addRoute('/app/notifications', com.notificationsView, A);
addRoute('/app/messages', com.messagesView, A);
addRoute('/app/messages/:userId', com.messagesView, A);
addRoute('/app/settings', com.settingsView, A);
addRoute('/app/settings/:section', com.settingsView, A);
addRoute('/app/help', async (ctx) => { mountApp('/app/help'); helpView(ctx, { shell: true }); }, A);
addRoute('/app/my-competitions', org.myCompetitionsView, A);
addRoute('/app/competition/new', org.wizardView, A);
addRoute('/app/competition/:id/edit', org.wizardView, A);
addRoute('/app/competition/:id', org.manageView, A);
addRoute('/app/appeals', org.appealsView, A);
addRoute('/app/venues', org.organizerVenuesView, A);
addRoute('/app/referee-matches', ref.refereeMatchesView, A);
addRoute('/app/chief-competitions', chf.chiefCompetitionsView, A);
addRoute('/app/chief-appeals', chf.chiefAppealsView, A);
addRoute('/app/chief-reports', chf.chiefReportsView, A);
addRoute('/app/competition/:id/review', chf.reviewView, A);
addRoute('/app/moderation', adm.moderationView, A);
addRoute('/app/moderation/competitions', adm.moderationCompetitionsView, A);
addRoute('/app/admin/users', adm.adminUsersView, A);
addRoute('/app/admin/users/:id', adm.adminUserView, A);
addRoute('/app/admin/competitions', adm.adminCompetitionsView, A);
addRoute('/app/admin/payments', adm.adminPaymentsView, A);
addRoute('/app/admin/audit', adm.adminAuditView, A);
addRoute('/app/admin/sports', adm.adminSportsView, A);
addRoute('/app/admin/system', adm.adminSystemView, A);

setNotFound(() => { const v = mountPublic(''); v.innerHTML = `<div class="wrap section">${empty(t('err.not_found'), '🧭')}<div class="center"><a class="btn btn-primary" href="/" data-link>${t('nav.home')}</a></div></div>`; });

setGuard(async (ctx) => {
  if (ctx.meta.auth && !state.user) { sessionStorage.setItem('st_redirect', ctx.path + location.search); navigate('/login', { replace: true }); return false; }
  if (ctx.meta.guest && state.user) { navigate('/app', { replace: true }); return false; }
  const need = { '/app/my-competitions': ['organizer'], '/app/competition': ['organizer'], '/app/appeals': ['organizer'], '/app/referee-matches': ['referee', 'chief_referee'], '/app/chief-': ['chief_referee'], '/app/moderation': ['moderator', 'superadmin'], '/app/admin': ['superadmin'], '/app/applications': ['participant'], '/app/stats': ['participant'], '/app/matches': ['participant'] };
  if (state.user) for (const [p, roles] of Object.entries(need)) if (!(ctx.path.endsWith('/review') && ['organizer', 'chief_referee'].includes(state.user.role)) && ctx.path.startsWith(p) && !roles.includes(state.user.role)) { toast(t('err.forbidden'), 'err'); navigate('/app', { replace: true }); return false; }
  return true;
});

// Ichki havolalar (data-link)
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
  const u = new URL(a.href, location.href); if (u.origin !== location.origin) return;
  e.preventDefault(); navigate(u.pathname + u.search + u.hash);
});

async function boot() {
  await setLang(detectLang());
  registerSW(); initInstall(); watchOnline(); watchVersion(BUILD);
  setUnauthorizedHandler(() => { state.user = null; stopPolling(); clearIfLoggedOut(); resetLayout(); toast(t('err.session_expired'), 'warn'); navigate('/login'); });
  setWipeHandler(() => { state.user = null; stopPolling(); resetLayout(); navigate('/login'); });
  const [cfg, sp, me] = await Promise.all([get('/config', { silent: true }).catch(() => ({ features: {} })), get('/sports', { silent: true }).catch(() => ({ items: [] })), get('/auth/me', { silent: true }).catch(() => ({ user: null }))]);
  state.config = cfg; state.sports = sp.items; state.user = me.user;
  if (state.user?.lang && state.user.lang !== detectLang()) await setLang(state.user.lang);
  if (state.user) startPolling();
  initLock(() => !!state.user);
  window.addEventListener('st:rerender', () => render());
  window.addEventListener('popstate', () => {});
  startRouter();
}
boot().catch((e) => { console.error(e); $('#app').innerHTML = `<div style="padding:2rem;text-align:center;font-family:sans-serif"><h2>SportTurnir</h2><p>${'Yuklashda xatolik / Ошибка загрузки / Load error'}</p><button onclick="location.reload()">OK</button></div>`; });
void onLangChange;
