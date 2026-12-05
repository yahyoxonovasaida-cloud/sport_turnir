// Ilova qulfi: PIN-kod + barmoq izi / Face ID (WebAuthn platform autentifikatori).
// ESLATMA: bu qurilmadagi mahalliy qulf (bank ilovalaridagi kabi). Server sessiyasi ustidan ochiladi;
// PIN yoki biometrik ma'lumot serverga YUBORILMAYDI. PIN 5 marta xato kiritilsa sessiya tugatiladi.
import { t } from './i18n.js';
import { icon, LOGO_SVG, toast } from './core.js';

const KEY = 'st_lock';
const IDLE_MS = 30000;
let hiddenAt = 0;
let el = null;
let entered = '';
let onWipe = () => {};
let unlockedAt = 0;
let pinLen = 4;

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const write = (v) => localStorage.setItem(KEY, JSON.stringify(v));

async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, key, 256));
}

export const lockConfig = read;
export const isEnabled = (uid) => { const c = read(); return !!c && (!uid || c.uid === uid); };
export const hasBiometric = () => !!read()?.cred;
export const setWipeHandler = (fn) => { onWipe = fn; };

export async function biometricAvailable() {
  try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}

export async function setPin(uid, pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prev = read();
  write({ uid, salt: b64(salt), hash: await hashPin(pin, salt), len: pin.length, cred: prev?.uid === uid ? prev.cred : null, fails: 0, until: 0 });
}
export async function checkPin(pin) {
  const c = read(); if (!c) return false;
  return (await hashPin(pin, unb64(c.salt))) === c.hash;
}
export function disable() { localStorage.removeItem(KEY); }

export async function enableBiometric(user) {
  const c = read(); if (!c) throw new Error('no_pin');
  const cred = await navigator.credentials.create({ publicKey: {
    rp: { name: 'SportTurnir', id: location.hostname },
    user: { id: enc.encode(user.id), name: user.email, displayName: `${user.first_name} ${user.last_name}` },
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    timeout: 60000, attestation: 'none',
  } });
  write({ ...c, cred: b64(cred.rawId) });
}
export function disableBiometric() { const c = read(); if (c) write({ ...c, cred: null }); }

async function biometricUnlock() {
  const c = read(); if (!c?.cred) return false;
  try {
    await navigator.credentials.get({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: unb64(c.cred), transports: ['internal'] }], userVerification: 'required', timeout: 60000,
    } });
    return true;
  } catch { return false; }
}

function build() {
  if (el) return el;
  el = document.createElement('div'); el.id = 'lock'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  document.body.appendChild(el);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.k) press(b.dataset.k);
    if (b.dataset.act === 'del') { entered = entered.slice(0, -1); paint(); }
    if (b.dataset.act === 'bio') tryBio();
    if (b.dataset.act === 'out') { wipe(); }
  });
  document.addEventListener('keydown', (e) => {
    if (!el.classList.contains('on')) return;
    if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') { entered = entered.slice(0, -1); paint(); }
  });
  return el;
}

function paint(msg = '') {
  const c = read(); pinLen = c?.len || 4;
  const bio = !!c?.cred;
  el.innerHTML = `
    <div style="width:64px;height:64px">${LOGO_SVG}</div>
    <h2 style="margin:.4rem 0 0">${t('lock.title')}</h2>
    <p style="color:#94a3b8;margin:0;min-height:1.4em" id="lock-msg">${msg || t('lock.enter')}</p>
    <div class="dots" aria-hidden="true">${Array.from({ length: pinLen }, (_, i) => `<i class="${i < entered.length ? 'f' : ''}"></i>`).join('')}</div>
    <div class="pad">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}" aria-label="${n}">${n}</button>`).join('')}
      <button class="sm" data-act="${bio ? 'bio' : 'out'}" aria-label="${bio ? t('lock.biometric') : t('lock.forgot')}">${bio ? icon('fingerprint', 30) : t('lock.forgot')}</button>
      <button data-k="0" aria-label="0">0</button>
      <button class="sm" data-act="del" aria-label="${t('common.delete')}">${icon('back', 26)}</button>
    </div>
    ${bio ? `<button class="btn btn-ghost" style="color:#94a3b8" data-act="out">${t('lock.forgot')}</button>` : ''}`;
}

async function press(k) {
  const c = read(); if (!c) return hide();
  if (Date.now() < (c.until || 0)) return paint(t('lock.wait', { s: Math.ceil((c.until - Date.now()) / 1000) }));
  if (entered.length >= pinLen) return;
  entered += k; paint();
  if (entered.length === pinLen) {
    const ok = await checkPin(entered);
    if (ok) { write({ ...c, fails: 0, until: 0 }); entered = ''; hide(); return; }
    const fails = (c.fails || 0) + 1; entered = '';
    el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 450);
    if (navigator.vibrate) navigator.vibrate(120);
    if (fails >= 5) return wipe();
    write({ ...c, fails, until: fails >= 3 ? Date.now() + 30000 : 0 });
    paint(t('lock.wrong', { n: 5 - fails }));
  }
}

async function tryBio() { if (await biometricUnlock()) { entered = ''; hide(); } else paint(t('lock.bio_failed')); }

function wipe() { disable(); hide(); toast(t('lock.reset_done'), 'warn'); onWipe(); }

function hide() { el?.classList.remove('on'); unlockedAt = Date.now(); }

export function showLock() {
  if (!read()) return;
  build(); entered = ''; paint(); el.classList.add('on');
  if (read()?.cred) setTimeout(tryBio, 250);
}

export function initLock(isAuthed) {
  build();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > IDLE_MS && isAuthed() && read() && Date.now() - unlockedAt > 1500) showLock();
  });
  if (read()) showLock();
}

// Sessiya yo'q bo'lganda (chiqish) qulf ham o'chiriladi
export function clearIfLoggedOut() { disable(); hide(); }
