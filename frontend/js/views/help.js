import { $, $$, esc, icon, state, toast, modal } from '../core.js';
import { t } from '../i18n.js';
import { post } from '../api.js';
import { mountPublic } from '../layout.js';
import { navigate } from '../router.js';

const TOPICS = ['use', 'register', 'create', 'team', 'apply', 'payment', 'schedule', 'results', 'contracts', 'esign', 'notif', 'security'];
const ROLES = ['guest', 'participant', 'organizer', 'referee', 'chief_referee', 'moderator', 'superadmin'];
const steps = (s) => `<ol class="how">${s.split('|').map((x) => `<li>${esc(x.trim())}</li>`).join('')}</ol>`;

export function helpView(ctx, { shell = false } = {}) {
  const v = shell ? $('#view') : mountPublic('/help');
  const myRole = state.user?.role || 'guest';
  v.innerHTML = `<div class="${shell ? '' : 'wrap section'}"><div class="page-head"><h1>${t('nav.help')}</h1><button class="btn btn-light" id="prob">${icon('alert', 16)} ${t('help.report_problem')}</button></div>
    <div class="card"><div class="field" style="margin:0"><input class="input" id="hq" type="search" placeholder="${esc(t('help.search'))}" aria-label="${esc(t('help.search'))}"></div></div>
    <div class="help-grid" style="margin-top:1rem"><aside class="card" style="align-self:start"><h4>${t('help.topics')}</h4><div class="list small">${TOPICS.map((k) => `<a href="#h-${k}">${t('help.t.' + k + '.title')}</a>`).join('')}</div><h4 style="margin-top:1rem">${t('help.by_role')}</h4><div class="list small">${ROLES.map((r) => `<a href="#r-${r}">${t('role.' + r)}</a>`).join('')}</div><a href="#faq" class="small"><b>FAQ</b></a></aside>
    <div class="stack" id="hc">
      <div class="card"><h3>${t('help.videos')}</h3><p class="muted">${t('help.videos_soon')}</p></div>
      <div id="role-guides"><h2>${t('help.by_role')}</h2>${ROLES.map((r) => `<div class="card help-item" id="r-${r}" ${r === myRole ? 'style="border-color:var(--green)"' : ''}><h3>${t('role.' + r)} ${r === myRole ? `<span class="badge b-green">${t('help.you')}</span>` : ''}</h3>${steps(t('help.r.' + r))}</div>`).join('')}</div>
      <div id="topics"><h2>${t('help.topics')}</h2>${TOPICS.map((k) => `<div class="card help-item" id="h-${k}"><h3>${t('help.t.' + k + '.title')}</h3>${steps(t('help.t.' + k + '.body'))}</div>`).join('')}</div>
      <div id="faq"><h2>FAQ</h2>${Array.from({ length: 8 }, (_, i) => i + 1).map((i) => `<details class="faq help-item"><summary>${t('faq.q' + i)}</summary><p>${t('faq.a' + i)}</p></details>`).join('')}</div></div></div></div>`;
  $('#hq').oninput = (e) => { const q = e.target.value.trim().toLowerCase(); $$('.help-item').forEach((el) => el.classList.toggle('hide', !!q && !el.textContent.toLowerCase().includes(q))); };
  $('#prob').onclick = async () => {
    if (!state.user) return navigate('/contact');
    const r = await modal({ title: t('help.report_problem'), body: `<div class="field"><label>${t('help.describe')}</label><textarea name="reason" maxlength="1500"></textarea></div>`, actions: [{ label: t('common.cancel') }, { label: t('contact.send'), cls: 'btn-primary', submit: async (d) => { if (d.reason.trim().length < 5) { toast(t('err.invalid_reason'), 'err'); return false; } try { await post('/reports', { kind: 'complaint', target_type: 'other', reason: d.reason }); return true; } catch { return false; } } }] });
    if (r) toast(t('help.sent'));
  };
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
