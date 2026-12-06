// Barcha rollar uchun umumiy sahifalar: bildirishnomalar, xabarlar, sozlamalar
import { pickImage } from '../profile.js';
import { phoneField } from '../phone.js';
import { $, $$, esc, icon, state, toast, modal, confirmBox, fmtDateTime, ago, empty, spinner, fullName, initials, badge, debounce } from '../core.js';
import { t, tr, getLang, setLang, supported } from '../i18n.js';
import { get, post, patch, del } from '../api.js';
import { navigate } from '../router.js';
import { mountApp, refreshUnread, paintUnread, changeLang, logout, resetLayout } from '../layout.js';
import * as lock from '../applock.js';
import { promptInstall, isStandalone, isIOS } from '../pwa.js';
import { installFlow, REGIONS } from './public.js';

// ---------- Bildirishnoma matni va havolasi ----------
const ICONS = { application: '📝', payment: '💳', competition: '🏆', schedule: '🗓️', match: '⚽', result: '📊', security: '🔐', message: '💬', team: '👥', moderation: '🛡️' };
export const notifText = (n) => tr('n.' + n.type, n.type, { ...n.data, status: n.data?.status ? t('status.' + n.data.status) : '' });
export function notifLink(n) {
  const d = n.data || {}; const role = state.user?.role;
  if (n.type.startsWith('message.') && d.from_id) return `/app/messages/${d.from_id}`;
  if (d.competition_id && role === 'chief_referee') return /^(schedule\.|result\.|moderation\.appeal|competition\.chief)/.test(n.type) ? `/app/competition/${d.competition_id}/review` : '/app/referee-matches';
  if (d.competition_id && role === 'organizer' && /^schedule\./.test(n.type)) return `/app/competition/${d.competition_id}?tab=schedule`;
  if (d.competition_id) return role === 'organizer' && !['application.created'].includes(n.type) && /^(application\.new|application\.cancelled|result\.submitted|match\.referee|moderation\.appeal)/.test(n.type) ? `/app/competition/${d.competition_id}` : (role === 'referee' ? '/app/referee-matches' : `/competitions/${d.competition_id}`);
  if (n.type.startsWith('team.')) return '/app/teams';
  if (n.type.startsWith('security.')) return '/app/settings/security';
  return null;
}
const notifRow = (n) => `<div class="notif ${n.read ? '' : 'unread'} ${n.important ? 'imp' : ''}" data-id="${n.id}" role="button" tabindex="0"><div class="ico">${ICONS[n.type.split('.')[0]] || '🔔'}</div><div class="grow"><div>${esc(notifText(n))}</div><div class="small muted">${ago(n.created_at)}</div></div>${n.read ? '' : '<span class="badge b-blue">•</span>'}<button class="icon-btn" data-arch="${n.id}" aria-label="${t('notif.archive')}">${icon('check', 18)}</button></div>`;

export async function notificationsView() {
  const v = mountApp('/app/notifications');
  let filter = 'all', cat = '';
  v.innerHTML = `<div class="page-head"><h1>${t('nav.notifications')}</h1><button class="btn btn-light" id="readall">${icon('check', 16)} ${t('notif.read_all')}</button></div>
    <div class="flex" style="margin-bottom:1rem"><div class="seg" id="nf">${['all', 'unread', 'important', 'archived'].map((k, i) => `<button data-f="${k}" class="${i ? '' : 'on'}">${t('notif.f_' + k)}</button>`).join('')}</div>
    <select id="nc" style="max-width:220px"><option value="">${t('notif.all_cats')}</option>${['application', 'payment', 'competition', 'schedule', 'match', 'result', 'message', 'team', 'security', 'moderation'].map((c) => `<option value="${c}">${t('notif.cat_' + c)}</option>`).join('')}</select></div>
    <div class="card" style="padding:0" id="nl">${spinner()}</div>`;
  const load = async () => {
    const qs = new URLSearchParams(); if (filter === 'unread') qs.set('unread', '1'); if (filter === 'important') qs.set('important', '1'); if (filter === 'archived') qs.set('archived', '1'); if (cat) qs.set('category', cat);
    const d = await get('/notifications?' + qs, { silent: true }); state.unread = d.unread; paintUnread();
    $('#nl').innerHTML = d.items.length ? d.items.map(notifRow).join('') : empty(t('notif.none'), '🔔');
  };
  $('#nf').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; $$('#nf button').forEach((x) => x.classList.toggle('on', x === b)); load(); };
  $('#nc').onchange = (e) => { cat = e.target.value; load(); };
  $('#readall').onclick = async () => { await post('/notifications/read', {}); load(); };
  $('#nl').onclick = async (e) => {
    const arch = e.target.closest('[data-arch]'); if (arch) { await post(`/notifications/${arch.dataset.arch}/archive`, { archived: filter !== 'archived' }); return load(); }
    const row = e.target.closest('.notif'); if (!row) return;
    await post('/notifications/read', { ids: [row.dataset.id] }, { silent: true });
    const d = await get('/notifications', { silent: true }); const n = d.items.find((x) => x.id === row.dataset.id); const link = n && notifLink(n);
    if (link) navigate(link); else load();
  };
  load();
}

// ---------- Xabarlar ----------
export async function messagesView(ctx) {
  const v = mountApp('/app/messages');
  const withId = ctx.params.userId;
  v.innerHTML = `<div class="page-head"><h1>${t('nav.messages')}</h1></div><div class="grid" style="grid-template-columns:320px 1fr;align-items:start" id="mgrid"><div class="card ${withId ? 'hide-m' : ''}" id="threads" style="padding:0">${spinner()}</div><div id="chat-col" class="${withId ? '' : 'hide-m'}"></div></div>
    <style>@media(max-width:860px){#mgrid{grid-template-columns:1fr!important}.hide-m{display:none}}</style>`;
  const loadThreads = async () => {
    const d = await get('/messages/threads', { silent: true });
    let extra = '';
    if (state.user.role === 'participant') { const o = await get('/organizers', { silent: true }).catch(() => ({ items: [] })); extra = o.items.filter((x) => !d.threads.some((tt) => tt.user_id === x.id)).map((x) => `<a class="notif" href="/app/messages/${x.id}" data-link><span class="avatar">${esc(x.name[0])}</span><div class="grow"><b>${esc(x.name)}</b><div class="small muted">${t('msg.new_chat')}</div></div></a>`).join(''); }
    $('#threads').innerHTML = (d.threads.map((x) => `<a class="notif ${x.user_id === withId ? 'unread' : ''}" href="/app/messages/${x.user_id}" data-link><span class="avatar">${esc((x.name || '?')[0])}</span><div class="grow"><b>${esc(x.name)}</b><div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.last)}</div></div>${x.unread ? `<span class="badge b-red">${x.unread}</span>` : ''}</a>`).join('') + extra) || empty(t('msg.none'), '💬');
  };
  await loadThreads();
  if (!withId) { $('#chat-col').innerHTML = `<div class="card">${empty(t('msg.pick'), '💬')}</div>`; return; }
  const d = await get(`/messages/with/${withId}`, { silent: true }).catch(() => null);
  if (!d?.user) { $('#chat-col').innerHTML = `<div class="card">${empty(t('err.user_not_found'))}</div>`; return; }
  $('#chat-col').innerHTML = `<div class="card chat"><div class="flex" style="margin-bottom:.6rem"><a class="btn btn-ghost btn-sm" href="/app/messages" data-link>${icon('back', 16)}</a><span class="avatar">${esc(d.user.name[0])}</span><b>${esc(d.user.name)}</b><span class="badge">${t('role.' + d.user.role)}</span></div><div class="chat-log" id="log" aria-live="polite"></div>
    <form class="flex" id="mf" style="margin-top:.6rem;flex-wrap:nowrap"><input class="input" name="body" maxlength="2000" autocomplete="off" placeholder="${esc(t('msg.type'))}" required><button class="btn btn-primary" aria-label="${t('contact.send')}">${icon('send', 18)}</button></form></div>`;
  const paint = (items) => { $('#log').innerHTML = items.map((m) => `<div class="bubble ${m.from_id === state.user.id ? 'me' : ''}">${esc(m.body)}<small>${fmtDateTime(m.created_at)}${m.from_id === state.user.id && m.read_at ? ' ✓✓' : ''}</small></div>`).join('') || `<div class="empty">${t('msg.empty')}</div>`; $('#log').scrollTop = 1e9; };
  paint(d.items);
  $('#mf').onsubmit = async (e) => { e.preventDefault(); const body = e.target.body.value.trim(); if (!body) return; e.target.body.value = ''; try { const r = await post('/messages', { to_id: withId, body }); d.items.push(r.message); paint(d.items); } catch { e.target.body.value = body; } };
  const poll = setInterval(async () => { if (!$('#log')) return clearInterval(poll); const n = await get(`/messages/with/${withId}`, { silent: true }).catch(() => null); if (n && n.items.length !== d.items.length) { d.items = n.items; paint(d.items); } }, 8000);
  refreshUnread();
}

// ---------- Sozlamalar ----------
const SECTIONS = ['profile', 'security', 'notifications', 'language', 'privacy', 'devices'];
const sIcon = { profile: 'user', security: 'lock', notifications: 'bell', language: 'globe', privacy: 'shield', devices: 'phone' };
const uaLabel = (ua = '') => { const os = /android/i.test(ua) ? 'Android' : /iphone|ipad/i.test(ua) ? 'iOS' : /windows/i.test(ua) ? 'Windows' : /mac os/i.test(ua) ? 'macOS' : /linux/i.test(ua) ? 'Linux' : '?'; const br = /edg/i.test(ua) ? 'Edge' : /chrome|crios/i.test(ua) ? 'Chrome' : /firefox/i.test(ua) ? 'Firefox' : /safari/i.test(ua) ? 'Safari' : ''; return `${br} · ${os}`; };
const devIcon = (ua = '') => (/android|iphone|ipad|mobile/i.test(ua) ? 'phone' : 'globe');

export async function settingsView(ctx) {
  const section = SECTIONS.includes(ctx.params.section) ? ctx.params.section : null;
  const v = mountApp('/app/settings');
  if (!section) {
    v.innerHTML = `<div class="page-head"><h1>${t('nav.settings')}</h1></div><div class="grid auto">${SECTIONS.map((s) => `<a class="card flex" href="/app/settings/${s}" data-link style="text-decoration:none;color:inherit"><span class="kpi" style="width:auto;padding:.7rem;box-shadow:none;cursor:inherit"><span class="ic" style="position:static">${icon(sIcon[s], 22)}</span></span><div class="grow"><b>${t('set.' + s)}</b><div class="small muted">${t('set.' + s + '_sub')}</div></div>${icon('chev', 18)}</a>`).join('')}</div>`;
    return;
  }
  v.innerHTML = `<div class="page-head"><h1><a href="/app/settings" data-link class="muted">${t('nav.settings')}</a> / ${t('set.' + section)}</h1></div><div class="tabs">${SECTIONS.map((s) => `<a href="/app/settings/${s}" data-link class="${s === section ? 'on' : ''}">${t('set.' + s)}</a>`).join('')}</div><div id="sc">${spinner()}</div>`;
  await SETTING_VIEWS[section]($('#sc'));
}

const save = async (body) => { const r = await patch('/me', body); state.user = r.user; return r.user; };
const val = (f, n) => f.elements[n]?.value;

const SETTING_VIEWS = {
  async profile(box) {
    const u = state.user; const s = u.settings || {};
    box.innerHTML = `<form class="card" id="pf" style="max-width:760px"><div class="flex" style="margin-bottom:1rem"><span class="avatar lg">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : initials(u)}</span><div><b style="font-size:1.1rem">${esc(fullName(u))}</b><div class="muted small">${esc(u.email)} ${u.email_verified ? `<span class="badge b-green">${t('set.verified')}</span>` : ''}</div><span class="badge b-navy">${t('role.' + u.role)}</span></div></div>
      <div class="row"><div class="field"><label>${t('auth.first_name')}</label><input class="input" name="first_name" value="${esc(u.first_name)}" required minlength="2"></div><div class="field"><label>${t('auth.last_name')}</label><input class="input" name="last_name" value="${esc(u.last_name)}" required minlength="2"></div></div>
      <div class="row"><div class="field"><label>${t('auth.phone')}</label>${phoneField(u.phone || '')}</div><div class="field"><label>${t('profile.region')} *</label><select name="region"><option value="">—</option>${REGIONS.map((r) => `<option ${u.region === r ? 'selected' : ''}>${r}</option>`).join('')}</select></div></div>
      <div class="row"><div class="field"><label>${t('profile.birth_date')}</label><input class="input" type="date" name="birth_date" value="${esc(u.birth_date || '')}" max="${new Date().toISOString().slice(0, 10)}"></div><div class="field"><label>${t('profile.gender')}</label><select name="gender"><option value="">—</option><option value="male" ${u.gender === 'male' ? 'selected' : ''}>${t('gender.male')}</option><option value="female" ${u.gender === 'female' ? 'selected' : ''}>${t('gender.female')}</option></select></div></div>
      <div class="row"><div class="field"><label>${t('profile.district')} *</label><input class="input" name="district" maxlength="80" value="${esc(u.district || '')}" placeholder="${esc(t('profile.district_ph'))}"></div><div class="field"><label>${t('profile.address')} *</label><input class="input" name="address" maxlength="200" value="${esc(u.address || '')}" placeholder="${esc(t('profile.address_ph'))}"></div></div>
      <div class="field"><label>${t('profile.avatar')}</label><div class="flex" style="gap:.6rem"><input type="hidden" name="avatar_url" value="${esc(u.avatar_url || '')}"><button type="button" class="btn btn-light btn-sm" id="av-pick">${icon('edit', 14)} ${t('profile.avatar_change')}</button><button type="button" class="btn btn-ghost btn-sm" id="av-del">${t('profile.avatar_remove')}</button></div></div>
      <div class="field"><label>${t('profile.bio')}</label><textarea name="bio" maxlength="500">${esc(u.bio || '')}</textarea></div>
      ${['referee','chief_referee'].includes(u.role) ? `<h3>${t('profile.referee')}</h3><div class="row"><div class="field"><label>${t('profile.qualification')}</label><input class="input" name="qualification" value="${esc(s.referee?.qualification || '')}"></div><div class="field"><label>${t('profile.certificate')}</label><input class="input" name="certificate_no" value="${esc(s.referee?.certificate_no || '')}"></div></div><div class="field"><label>${t('profile.availability')}</label><input class="input" name="availability" value="${esc(s.referee?.availability || '')}" placeholder="${esc(t('profile.availability_ph'))}"></div>` : ''}
      ${u.role === 'participant' ? `<div class="alert a-info">${icon('info', 18)} ${t('profile.medical_note')}</div>` : ''}
      <button class="btn btn-primary" type="submit" style="margin-top:1rem">${t('common.save')}</button></form>`;
    const setAv = (url) => { $('[name=avatar_url]', box).value = url || ''; $('.avatar.lg', box).innerHTML = url ? `<img src="${esc(url)}" alt="">` : initials(u); };
    $('#av-pick').onclick = async () => { const url = await pickImage(256); if (url) setAv(url); };
    $('#av-del').onclick = () => setAv('');
    $('#pf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; const body = { first_name: val(f, 'first_name'), last_name: val(f, 'last_name'), phone: val(f, 'phone'), region: val(f, 'region'), district: val(f, 'district'), address: val(f, 'address'), birth_date: val(f, 'birth_date') || null, gender: val(f, 'gender') || null, avatar_url: val(f, 'avatar_url') || null, bio: val(f, 'bio') }; if (u.role === 'referee') body.settings = { referee: { qualification: val(f, 'qualification'), certificate_no: val(f, 'certificate_no'), availability: val(f, 'availability') } }; try { await save(body); resetLayout(); toast(t('common.saved')); SETTING_VIEWS.profile(box); } catch { /* toast */ } };
  },

  async security(box) {
    const u = state.user; const lockOn = lock.isEnabled(u.id); const bio = lock.hasBiometric(); const bioOk = await lock.biometricAvailable();
    const hist = await get('/me/security-history', { silent: true }).catch(() => ({ items: [] }));
    box.innerHTML = `<div class="stack" style="max-width:760px">
      <div class="card"><div class="card-title"><h3>${t('set.app_lock')}</h3>${lockOn ? '<span class="badge b-green">ON</span>' : '<span class="badge">OFF</span>'}</div><p class="muted">${t('set.app_lock_text')}</p>
        <div class="flex">${lockOn ? `<button class="btn btn-light" id="chpin">${t('set.change_pin')}</button><button class="btn btn-light" id="bio" ${bioOk ? '' : 'disabled'}>${icon('fingerprint', 18)} ${bio ? t('set.bio_off') : t('set.bio_on')}</button><button class="btn btn-danger" id="lockoff">${t('set.lock_off')}</button>` : `<button class="btn btn-primary" id="lockon">${icon('lock', 18)} ${t('set.lock_on')}</button>`}</div>
        ${bioOk ? '' : `<p class="hint">${t('set.bio_unavailable')}</p>`}<p class="hint">${t('set.lock_note')}</p></div>
      <form class="card" id="pw"><h3>${t('set.change_password')}</h3>${u.has_password ? `<div class="field"><label>${t('set.current_password')}</label><input class="input" type="password" name="cur" autocomplete="current-password" required></div>` : `<div class="alert a-info">${t('set.google_no_password')}</div>`}<div class="row"><div class="field"><label>${t('auth.new_password')}</label><input class="input" type="password" name="n1" autocomplete="new-password" required></div><div class="field"><label>${t('auth.password2')}</label><input class="input" type="password" name="n2" autocomplete="new-password" required></div></div><p class="hint">${t('auth.password_rules')}</p><button class="btn btn-primary" type="submit">${t('common.save')}</button></form>
      <div class="card"><h3>${t('set.email_verify')}</h3><p>${esc(u.email)} ${u.email_verified ? `<span class="badge b-green">${t('set.verified')}</span>` : `<span class="badge b-amber">${t('set.unverified')}</span>`} ${u.google_linked ? '<span class="badge b-blue">Google</span>' : ''}</p></div>
            <div class="card"><h3>${t('set.login_history')}</h3>${hist.items.length ? `<div class="list small">${hist.items.map((h) => `<div class="flex between"><span>${esc(tr('hist.' + h.action, h.action))}</span><span class="muted">${esc(h.ip || '')} · ${fmtDateTime(h.created_at)}</span></div>`).join('')}</div>` : empty(t('notif.none'))}</div></div>`;
    const askPin = (title) => modal({ title, body: `<div class="field"><label>${t('set.pin_new')}</label><input class="input" name="a" inputmode="numeric" pattern="\\d*" maxlength="6" autocomplete="off" type="password"></div><div class="field"><label>${t('set.pin_repeat')}</label><input class="input" name="b" inputmode="numeric" maxlength="6" autocomplete="off" type="password"></div><p class="hint">${t('set.pin_rules')}</p>`, actions: [{ label: t('common.cancel') }, { label: t('common.save'), cls: 'btn-primary', submit: (d) => { if (!/^\d{4,6}$/.test(d.a)) { toast(t('err.pin_format'), 'err'); return false; } if (d.a !== d.b) { toast(t('err.pin_mismatch'), 'err'); return false; } return d.a; } }] });
    $('#lockon')?.addEventListener('click', async () => { const pin = await askPin(t('set.lock_on')); if (pin) { await lock.setPin(u.id, pin); toast(t('common.saved')); SETTING_VIEWS.security(box); } });
    $('#chpin')?.addEventListener('click', async () => { const pin = await askPin(t('set.change_pin')); if (pin) { await lock.setPin(u.id, pin); toast(t('common.saved')); } });
    $('#lockoff')?.addEventListener('click', async () => { if (await confirmBox(t('set.lock_off'), t('set.lock_off_confirm'), { danger: true })) { lock.disable(); SETTING_VIEWS.security(box); } });
    $('#bio')?.addEventListener('click', async () => { try { if (bio) lock.disableBiometric(); else { await lock.enableBiometric(u); toast(t('set.bio_enabled')); } SETTING_VIEWS.security(box); } catch { toast(t('set.bio_failed'), 'err'); } });
    $('#pw').onsubmit = async (e) => { e.preventDefault(); const f = e.target; if (val(f, 'n1') !== val(f, 'n2')) return toast(t('err.password_mismatch'), 'err'); try { await post('/me/password', { current_password: val(f, 'cur'), new_password: val(f, 'n1') }); toast(t('common.saved')); f.reset(); } catch { /* toast */ } };
  },

  async notifications(box) {
    const mute = new Set(state.user.settings?.notify?.mute || []); const cats = ['application', 'payment', 'competition', 'schedule', 'match', 'result', 'message', 'team'];
    const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && state.config.features.web_push;
    const reg = pushSupported ? await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 2500))]).catch(() => null) : null; const pushOk = pushSupported && !!reg; const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
    const pushOn = !!sub && Notification.permission === 'granted' && (state.user.push_devices || 0) > 0;
    box.innerHTML = `<div class="stack" style="max-width:760px"><div class="card" id="pushcard"><div class="card-title"><h3>${t('set.push_title')}</h3><span class="badge ${pushOn ? 'b-green' : ''}">${pushOn ? t('set.active') : t('set.off')}</span></div><p class="muted">${t('set.push_text')}</p>
      ${pushOk ? `<div class="flex"><button class="btn ${pushOn ? 'btn-light' : 'btn-primary'}" id="push-toggle">${icon('bell', 18)} ${pushOn ? t('set.push_disable') : t('set.push_enable')}</button>${pushOn ? `<button class="btn btn-light" id="push-test">${t('set.push_test')}</button>` : ''}</div>${Notification.permission === 'denied' ? `<p class="hint">${t('set.push_denied')}</p>` : ''}${isIOS() && !isStandalone() ? `<p class="hint">${t('set.push_ios')}</p>` : ''}` : `<p class="hint">${t('set.push_unsupported')}</p>`}</div>
      <div class="card"><h3>${t('set.channels')}</h3><div class="list"><div class="flex between"><span>${t('set.ch_inapp')}</span><span class="badge b-green">${t('set.active')}</span></div><div class="flex between"><span>${t('set.ch_email')}</span><span class="badge ${state.config.features.email ? 'b-green' : 'b-amber'}">${state.config.features.email ? t('set.codes_only') : t('set.not_connected')}</span></div></div></div>
      <form class="card" id="nf"><h3>${t('set.what_notify')}</h3><div class="list">${cats.map((c) => `<label class="check" style="justify-content:space-between;flex-direction:row-reverse"><input type="checkbox" name="${c}" ${mute.has(c) ? '' : 'checked'}><span>${t('notif.cat_' + c)}</span></label>`).join('')}<label class="check" style="justify-content:space-between;flex-direction:row-reverse"><input type="checkbox" checked disabled><span>${t('notif.cat_security')} <span class="hint">(${t('set.always_on')})</span></span></label></div>
      <label class="check" style="margin-top:1rem"><input type="checkbox" name="sound" ${state.user.settings?.notify?.sound ? 'checked' : ''}> ${t('set.sound')}</label><button class="btn btn-primary" style="margin-top:1rem">${t('common.save')}</button></form></div>`;
    const keyBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
    $('#push-toggle')?.addEventListener('click', async () => {
      try {
        if (pushOn) { await del('/me/push?endpoint=' + encodeURIComponent(sub.endpoint)); await sub.unsubscribe(); state.user.push_devices = 0; }
        else {
          if ((await Notification.requestPermission()) !== 'granted') { toast(t('set.push_denied'), 'warn'); return SETTING_VIEWS.notifications(box); }
          const { key } = await get('/push/key');
          const s2 = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
          const r = await post('/me/push', { subscription: s2.toJSON() }); state.user.push_devices = r.devices;
          post('/me/push/test', {}, { silent: true }).catch(() => {});
        }
        SETTING_VIEWS.notifications(box);
      } catch (e) { console.warn(e); toast(t('set.push_failed'), 'err'); }
    });
    $('#push-test')?.addEventListener('click', async () => { await post('/me/push/test', {}); toast(t('set.push_test_sent')); });
    $('#nf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; await save({ settings: { notify: { mute: cats.filter((c) => !f.elements[c].checked), sound: f.elements.sound.checked } } }); toast(t('common.saved')); };
  },

  async language(box) {
    const tzs = ['Asia/Tashkent', 'Asia/Samarkand', 'Europe/Moscow', 'Asia/Almaty', 'Europe/London', 'UTC'];
    box.innerHTML = `<form class="card" id="lf" style="max-width:560px"><div class="field"><label>${t('set.language')}</label><select name="lang">${[['uz', "O'zbekcha"], ['ru', 'Русский'], ['en', 'English']].map(([c, n]) => `<option value="${c}" ${getLang() === c ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="field"><label>${t('set.timezone')}</label><select name="tz">${tzs.map((z) => `<option ${(state.user.timezone || 'Asia/Tashkent') === z ? 'selected' : ''}>${z}</option>`).join('')}</select></div><p class="hint">${t('set.format_note')}</p><button class="btn btn-primary">${t('common.save')}</button></form>`;
    $('#lf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; const l = f.elements.lang.value; await save({ timezone: f.elements.tz.value, lang: l }); await changeLang(l); toast(t('common.saved')); };
  },

  async privacy(box) {
    const p = state.user.settings?.privacy || {};
    box.innerHTML = `<div class="stack" style="max-width:760px"><form class="card" id="pr"><h3>${t('set.visibility')}</h3><div class="list"><label class="check"><input type="checkbox" name="searchable" ${p.searchable === false ? '' : 'checked'}><span>${t('set.p_searchable')}</span></label><label class="check"><input type="checkbox" name="show_stats" ${p.show_stats === false ? '' : 'checked'}><span>${t('set.p_rankings')}</span></label></div><button class="btn btn-primary" style="margin-top:1rem">${t('common.save')}</button></form>
      <div class="card"><h3>${t('set.my_data')}</h3><p class="muted">${t('set.my_data_text')}</p><a class="btn btn-light" href="/api/me/export" download>${icon('download', 18)} ${t('set.download_data')}</a></div>
      <div class="card"><h3>${t('set.delete_account')}</h3><p class="muted">${t('set.delete_text')}</p>${state.user.settings?.delete_requested_at ? `<span class="badge b-amber">${t('set.delete_requested')}</span>` : `<button class="btn btn-danger" id="del">${t('set.delete_request')}</button>`}</div></div>`;
    $('#pr').onsubmit = async (e) => { e.preventDefault(); const f = e.target; await save({ settings: { privacy: { searchable: f.elements.searchable.checked, show_stats: f.elements.show_stats.checked } } }); toast(t('common.saved')); };
    $('#del')?.addEventListener('click', async () => { if (await confirmBox(t('set.delete_account'), t('set.delete_confirm'), { danger: true })) { await post('/me/delete-request'); state.user.settings = { ...(state.user.settings || {}), delete_requested_at: new Date().toISOString() }; toast(t('set.delete_requested')); SETTING_VIEWS.privacy(box); } });
  },

  async devices(box) {
    const d = await get('/me/sessions');
    box.innerHTML = `<div class="stack" style="max-width:760px"><div class="card"><div class="card-title"><h3>${t('set.active_sessions')}</h3>${d.sessions.length > 1 ? `<button class="btn btn-light btn-sm" id="revall">${t('set.revoke_others')}</button>` : ''}</div><div class="list">${d.sessions.map((s) => `<div class="flex"><span class="kpi" style="width:auto;padding:.6rem;box-shadow:none;cursor:default"><span class="ic" style="position:static">${icon(devIcon(s.user_agent), 20)}</span></span><div class="grow"><b>${esc(uaLabel(s.user_agent))}</b> ${s.current ? `<span class="badge b-green">${t('set.this_device')}</span>` : ''}<div class="small muted">${esc(s.ip || '')} · ${t('set.last_active')}: ${ago(s.last_seen_at)}</div></div>${s.current ? '' : `<button class="btn btn-light btn-sm" data-rev="${s.id}">${t('set.end_session')}</button>`}</div>`).join('')}</div></div>
      <div class="card"><h3>${t('pwa.install')}</h3><p class="muted">${isStandalone() ? t('pwa.already') : t('pwa.install_text')}</p>${isStandalone() ? '' : `<button class="btn btn-primary" id="inst2">${icon('download', 18)} ${t('pwa.install')}</button>`}</div></div>`;
    box.onclick = async (e) => { const b = e.target.closest('[data-rev]'); if (b) { await del(`/me/sessions/${b.dataset.rev}`); SETTING_VIEWS.devices(box); } if (e.target.closest('#revall')) { await post('/me/sessions/revoke-others'); SETTING_VIEWS.devices(box); } if (e.target.closest('#inst2')) installFlow(); };
  },
};

void logout; void setLang; void supported; void badge; void debounce; void patch;
