import { phoneField } from '../phone.js';
import { $, $$, esc, icon, logo, state, toast, LOGO_SVG } from '../core.js';
import { t, getLang } from '../i18n.js';
import { get, post, ApiError } from '../api.js';
import { navigate } from '../router.js';
import { langSwitch, resetLayout, startPolling } from '../layout.js';

const GOOGLE_G = '<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3A12 12 0 1112 24a12 12 0 018-3l5.7-5.7A20 20 0 1024 44c11 0 20-8 20-20 0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8A12 12 0 0124 12a12 12 0 018 3l5.7-5.7A20 20 0 006.3 14.7z"/><path fill="#4CAF50" d="M24 44a20 20 0 0013.5-5.2l-6.2-5.2A12 12 0 0112.7 28l-6.6 5.1A20 20 0 0024 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3a12 12 0 01-4.1 5.6l6.2 5.2C37 39 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>';

function authPage(inner) {
  resetLayout();
  $('#app').innerHTML = `<div class="auth auth-center">
    <section class="auth-form"><div class="auth-box"><div class="auth-top"><a href="/" data-link class="btn btn-ghost btn-sm">${icon('back', 16)} ${t('nav.home')}</a>${langSwitch()}</div>
      <div class="auth-logo">${logo(false)}</div>${inner}</div></section></div>`;
}

function pwField(name, label, ac = 'current-password') {
  return `<div class="field"><label for="${name}">${label}</label><div class="pw"><input class="input" id="${name}" name="${name}" type="password" autocomplete="${ac}" required><button type="button" data-eye aria-label="${t('auth.show_password')}">${icon('eye', 20)}</button></div></div>`;
}
function wireEyes(root = document) {
  $$('[data-eye]', root).forEach((b) => b.onclick = () => { const i = b.previousElementSibling; const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.innerHTML = icon(show ? 'eyeoff' : 'eye', 20); });
}
const busy = (btn, on) => { btn.disabled = on; btn.dataset.txt ||= btn.innerHTML; btn.innerHTML = on ? '<span class="spinner" style="width:18px;height:18px;margin:0;border-width:2px"></span>' : btn.dataset.txt; };

// ---------- Google ----------
let gsiLoading = null;
function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return gsiLoading ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}

async function setupGoogle(slot, { onUser, onNew, prompt = true }) {
  const cfg = state.config;
  if (!cfg?.google_client_id) {
    slot.innerHTML = `<button type="button" class="btn btn-google" id="g-off">${GOOGLE_G} ${t('auth.google')}</button>`;
    $('#g-off', slot).onclick = () => toast(t('auth.google_not_configured'), 'warn', 6000);
    return;
  }
  try { await loadGsi(); } catch { slot.innerHTML = `<div class="alert a-warn">${t('auth.google_blocked')}</div>`; return; }
  google.accounts.id.initialize({
    client_id: cfg.google_client_id, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true, use_fedcm_for_prompt: true,
    callback: async ({ credential }) => {
      try {
        const r = await post('/auth/google', { credential });
        if (r.needs_registration) return onNew(credential, r.profile);
        onUser(r.user);
      } catch { /* toast ko'rsatilgan */ }
    },
  });
  slot.innerHTML = '';
  google.accounts.id.renderButton(slot, { theme: 'outline', size: 'large', width: Math.min(360, slot.clientWidth || 340), text: 'continue_with', shape: 'pill', locale: getLang() });
  if (prompt) google.accounts.id.prompt(); // Chrome'dagi joriy akkauntni taklif qiladi (One Tap)
}

function afterLogin(user) {
  state.user = user; resetLayout(); startPolling();
  navigate('/app', { replace: true });
}

// ---------- OTP ----------
function otpWidget(root, onComplete) {
  const box = $('.otp', root); const ins = $$('input', box);
  const val = () => ins.map((i) => i.value).join('');
  const check = () => { ins.forEach((i) => i.classList.toggle('filled', !!i.value)); if (val().length === 6) onComplete(val()); };
  ins.forEach((inp, idx) => {
    inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(-1); if (inp.value && ins[idx + 1]) ins[idx + 1].focus(); check(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !inp.value && ins[idx - 1]) { ins[idx - 1].focus(); ins[idx - 1].value = ''; check(); } if (e.key === 'ArrowLeft' && ins[idx - 1]) ins[idx - 1].focus(); if (e.key === 'ArrowRight' && ins[idx + 1]) ins[idx + 1].focus(); });
    inp.addEventListener('paste', (e) => { const d = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6); if (!d) return; e.preventDefault(); d.split('').forEach((c, i) => { ins[i].value = c; }); ins[Math.min(d.length, 5)].focus(); check(); });
  });
  ins[0].focus();
  return { box, clear: () => { ins.forEach((i) => { i.value = ''; i.classList.remove('filled'); }); ins[0].focus(); }, shake: () => { box.classList.add('shake'); setTimeout(() => box.classList.remove('shake'), 450); } };
}
const otpHtml = () => `<div class="otp" role="group" aria-label="${t('auth.otp_code')}">${Array.from({ length: 6 }, (_, i) => `<input inputmode="numeric" autocomplete="${i === 0 ? 'one-time-code' : 'off'}" maxlength="1" aria-label="${i + 1}">`).join('')}</div>`;

function countdown(el, secs, onDone) {
  let s = secs; const tick = () => { el.textContent = s > 0 ? t('auth.resend_in', { s }) : ''; if (s <= 0) { clearInterval(h); onDone(); } s--; };
  const h = setInterval(tick, 1000); tick(); return () => clearInterval(h);
}

function otpScreen({ email, devOtp, resendIn = 60, purpose = 'register', onVerified, extraHtml = '', verify }) {
  authPage(`<div class="mail-ico" aria-hidden="true">${icon('mail', 34)}</div><h1 class="center">${t('auth.verify_title')}</h1><p class="muted center">${t('auth.verify_text', { email: esc(email) })}</p>
    ${devOtp && state.config?.features?.dev_otp ? `<div class="alert a-warn" id="dev-otp">${icon('info', 18)}<div><b>${t('auth.dev_otp')}</b>: <code style="font-size:1.1rem">${esc(devOtp)}</code><div class="small">${t('auth.dev_otp_note')}</div></div></div>` : ''}
    <div id="otp-wrap">${otpHtml()}</div>${extraHtml}
    <div class="center"><span class="muted small" id="cd"></span> <button class="btn btn-ghost btn-sm hide" id="resend">${t('auth.resend')}</button></div>
    <div class="center" style="margin-top:1rem"><a href="/login" data-link class="small">${t('auth.back_to_login')}</a></div>`);
  const root = $('.auth-box');
  let stop = countdown($('#cd'), resendIn, () => $('#resend').classList.remove('hide'));
  const w = otpWidget(root, async (code) => {
    try { const r = await verify(code); $('#otp-wrap').classList.add('ok'); $('.otp', root).classList.add('ok'); await onVerified(r); }
    catch (e) { w.shake(); w.clear(); if (e instanceof ApiError && e.code === 'otp_locked') { /* yangi kod so'rash kerak */ } }
  });
  $('#resend').onclick = async (ev) => {
    ev.target.classList.add('hide');
    try {
      const r = await post('/auth/resend-otp', { email, purpose });
      toast(t('auth.code_sent'));
      if (r.dev_otp && state.config?.features?.dev_otp) { $('#dev-otp')?.querySelector('code') && ($('#dev-otp code').textContent = r.dev_otp); }
      stop(); stop = countdown($('#cd'), r.resend_in || 60, () => $('#resend').classList.remove('hide')); w.clear();
    } catch { ev.target.classList.remove('hide'); }
  };
}

function successScreen(msg, then) {
  authPage(`<div class="center" style="padding:2rem 0"><svg class="check-anim" viewBox="0 0 84 84"><circle cx="42" cy="42" r="38"/><path d="M26 43l11 11 21-23"/></svg><h2>${msg}</h2></div>`);
  setTimeout(then, 1100);
}

// ---------- Kirish ----------
export function loginView() {
  authPage(`<h1>${t('auth.login_title')}</h1><p class="muted">${t('auth.login_sub')}</p>
    <div id="gsi-slot"></div><div class="divider">${t('auth.or')}</div>
    <div class="tabs" role="tablist"><button type="button" class="on" data-m="email">${t('auth.by_email')}</button><button type="button" data-m="phone">${t('auth.by_phone')}</button></div>
    <form id="f" novalidate>
      <div class="field" id="f-email"><label for="email">${t('auth.email')}</label><input class="input" id="email" name="email" type="email" autocomplete="username" inputmode="email"></div>
      <div class="field hide" id="f-phone"><label>${t('auth.phone')}</label>${phoneField('')}</div>
      ${pwField('password', t('auth.password'))}
      <div class="flex between" style="margin-bottom:1rem"><label class="check"><input type="checkbox" name="remember" checked> ${t('auth.remember')}</label><a href="/forgot" data-link class="small">${t('auth.forgot')}</a></div>
      <button class="btn btn-primary btn-block" type="submit">${t('auth.login')}</button></form>
    <div id="demo-slot"></div>
    <p class="center muted" style="margin-top:1.2rem">${t('auth.no_account')} <a href="/register" data-link><b>${t('auth.register')}</b></a></p>`);
  wireEyes();
  get('/auth/demo-accounts', { silent: true }).then((r) => {
    if (!r.items?.length || !$('#demo-slot')) return;
    $('#demo-slot').innerHTML = `<div class="divider">${t('demo.login')}</div><div class="demo-grid">${r.items.map((a) => `<button type="button" class="btn btn-ghost btn-sm" data-demo="${a.key}">${t('role.' + a.role)}</button>`).join('')}</div><p class="muted small center" style="margin-top:.5rem">${t('demo.login_hint')}</p>`;
    $$('[data-demo]').forEach((b) => b.onclick = async () => {
      // Maydonlar to'ldiriladi (foydalanuvchi ko'radi) va oddiy kirish formasi orqali kiriladi
      const a = r.items.find((x) => x.key === b.dataset.demo);
      $$('.tabs button')[0]?.click();
      $('#email').value = a.email; $('[name=password]', form).value = a.password;
      form.requestSubmit();
    });
  }).catch(() => {});
  const form = $('#f'); let mode = 'email';
  $$('.tabs button').forEach((b) => b.onclick = () => { mode = b.dataset.m; $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b)); $('#f-email').classList.toggle('hide', mode !== 'email'); $('#f-phone').classList.toggle('hide', mode !== 'phone'); });
  form.onsubmit = async (e) => {
    e.preventDefault(); const btn = $('button[type=submit]', form); const d = Object.fromEntries(new FormData(form));
    const ident = mode === 'phone' ? { phone: d.phone } : { email: d.email };
    if (!(mode === 'phone' ? d.phone : d.email) || !d.password) return toast(t('err.fill_all'), 'err');
    busy(btn, true);
    try { const r = await post('/auth/login', { ...ident, password: d.password, remember: !!d.remember }, { silent: true }); afterLogin(r.user); }
    catch (err) {
      busy(btn, false);
      if (err.code === 'email_not_verified') return otpScreen({ email: err.data.email || d.email, devOtp: err.data.dev_otp, resendIn: err.data.resend_in || 60, verify: (c) => post('/auth/verify-otp', { email: d.email, code: c }), onVerified: (r) => successScreen(t('auth.welcome'), () => afterLogin(r.user)) });
      toast(err.text, 'err');
    }
  };
  setupGoogle($('#gsi-slot'), { onUser: afterLogin, onNew: googleComplete });
}

// ---------- Google orqali yangi hisob yakunlash ----------
function googleComplete(credential, profile) {
  authPage(`<h1>${t('auth.google_complete')}</h1><p class="muted">${t('auth.google_complete_sub', { email: esc(profile.email) })}</p>
    <form id="f" novalidate>${roleAndFields(profile)}${consents()}<button class="btn btn-primary btn-block" type="submit">${t('auth.create_account')}</button></form>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('button[type=submit]'); const d = formData(e.target);
    if (!d.consent_terms || !d.consent_privacy) return toast(t('err.consent_required'), 'err');
    busy(btn, true);
    try { const r = await post('/auth/google/complete', { ...d, credential, lang: getLang() }, { silent: true }); successScreen(t('auth.welcome'), () => afterLogin(r.user)); }
    catch (err) { busy(btn, false); toast(err.text, 'err'); }
  };
}

const formData = (form) => { const d = Object.fromEntries(new FormData(form)); d.consent_terms = !!d.consent_terms; d.consent_privacy = !!d.consent_privacy; return d; };
const consents = () => `<label class="check" style="margin-bottom:.6rem"><input type="checkbox" name="consent_terms" required> <span>${t('auth.agree_terms')} <a href="/about#terms" data-link target="_blank">${t('auth.terms')}</a></span></label><label class="check" style="margin-bottom:1rem"><input type="checkbox" name="consent_privacy" required> <span>${t('auth.agree_privacy')} <a href="/about#privacy" data-link target="_blank">${t('auth.privacy')}</a></span></label>`;
const roleAndFields = (p = {}) => `<div class="role-pick" role="radiogroup" aria-label="${t('auth.i_am')}">
    ${[['participant', 'user'], ['organizer', 'trophy'], ['referee', 'flag']].map(([r, ic], i) => `<label><input type="radio" name="role" value="${r}" ${i === 0 ? 'checked' : ''}><span><i>${icon(ic, 22)}</i>${t('role.' + r)}</span></label>`).join('')}</div>
  <p class="hint" style="margin:-.2rem 0 1rem">${t('auth.roles_note')}</p>
  <div class="row"><div class="field"><label for="first_name">${t('auth.first_name')}</label><input class="input" id="first_name" name="first_name" value="${esc(p.first_name || '')}" autocomplete="given-name" required minlength="2"></div>
  <div class="field"><label for="last_name">${t('auth.last_name')}</label><input class="input" id="last_name" name="last_name" value="${esc(p.last_name || '')}" autocomplete="family-name" required minlength="2"></div></div>
  <div class="field"><label for="phone">${t('auth.phone')}</label>${phoneField('')}</div>`;

// ---------- Ro'yxatdan o'tish ----------
export function registerView() {
  authPage(`<h1>${t('auth.register_title')}</h1><p class="muted">${t('auth.register_sub')}</p>
    <div id="gsi-slot"></div><div class="divider">${t('auth.or_email')}</div>
    <form id="f" novalidate>${roleAndFields()}
      <div class="field"><label for="email">${t('auth.email')}</label><input class="input" id="email" name="email" type="email" autocomplete="email" inputmode="email" required></div>
      <div class="row">${pwField('password', t('auth.password'), 'new-password')}${pwField('password2', t('auth.password2'), 'new-password')}</div>
      <p class="hint" style="margin-top:-.4rem">${t('auth.password_rules')}</p>
      ${consents()}<button class="btn btn-primary btn-block" type="submit">${t('auth.register')}</button></form>
    <p class="center muted" style="margin-top:1.2rem">${t('auth.have_account')} <a href="/login" data-link><b>${t('auth.login')}</b></a></p>`);
  wireEyes();
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('button[type=submit]'); const d = formData(e.target);
    if (d.password !== d.password2) return toast(t('err.password_mismatch'), 'err');
    if (!d.consent_terms || !d.consent_privacy) return toast(t('err.consent_required'), 'err');
    busy(btn, true);
    try {
      const r = await post('/auth/register', { ...d, lang: getLang() }, { silent: true });
      otpScreen({ email: r.email, devOtp: r.dev_otp, resendIn: r.resend_in, verify: (c) => post('/auth/verify-otp', { email: r.email, code: c }), onVerified: (res) => successScreen(t('auth.welcome'), () => afterLogin(res.user)) });
    } catch (err) { busy(btn, false); toast(err.text, 'err'); }
  };
  setupGoogle($('#gsi-slot'), { onUser: afterLogin, onNew: googleComplete });
}

// ---------- Parolni tiklash ----------
export function forgotView() {
  authPage(`<h1>${t('auth.forgot_title')}</h1><p class="muted">${t('auth.forgot_sub')}</p>
    <form id="f" novalidate><div class="field"><label for="email">${t('auth.email')}</label><input class="input" id="email" name="email" type="email" required inputmode="email" autocomplete="email"></div>
    <button class="btn btn-primary btn-block" type="submit">${t('auth.send_code')}</button></form><p class="center" style="margin-top:1rem"><a href="/login" data-link>${t('auth.back_to_login')}</a></p>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('button[type=submit]'); const email = $('#email').value.trim(); busy(btn, true);
    try {
      const r = await post('/auth/forgot', { email }, { silent: true });
      resetStep(email, r);
    } catch (err) { busy(btn, false); toast(err.text, 'err'); }
  };
}

function resetStep(email, r) {
  authPage(`<h1>${t('auth.reset_title')}</h1><p class="muted center">${t('auth.verify_text', { email: esc(email) })}</p>
    ${r.dev_otp && state.config?.features?.dev_otp ? `<div class="alert a-warn">${icon('info', 18)}<div><b>${t('auth.dev_otp')}</b>: <code style="font-size:1.1rem">${esc(r.dev_otp)}</code></div></div>` : ''}
    <form id="f" novalidate><div id="otp-wrap">${otpHtml()}</div>${pwField('password', t('auth.new_password'), 'new-password')}${pwField('password2', t('auth.password2'), 'new-password')}
    <p class="hint">${t('auth.password_rules')}</p><button class="btn btn-primary btn-block" type="submit">${t('auth.reset_password')}</button></form>
    <p class="center" style="margin-top:1rem"><a href="/login" data-link>${t('auth.back_to_login')}</a></p>`);
  wireEyes();
  const w = otpWidget($('.auth-box'), () => {});
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const code = $$('.otp input').map((i) => i.value).join(''); const d = Object.fromEntries(new FormData(e.target));
    if (code.length !== 6) { w.shake(); return toast(t('err.otp_invalid'), 'err'); }
    if (d.password !== d.password2) return toast(t('err.password_mismatch'), 'err');
    const btn = $('button[type=submit]'); busy(btn, true);
    try { await post('/auth/reset', { email, code, password: d.password }, { silent: true }); successScreen(t('auth.reset_done'), () => navigate('/login')); }
    catch (err) { busy(btn, false); w.shake(); toast(err.text, 'err'); }
  };
}

void get;
