import { t } from './i18n.js';
import { state, toast, esc } from './core.js';

export function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(nw);
        });
      });
    } catch (e) { console.warn('SW', e); }
  });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) return; reloading = true; location.reload(); });
}

function showUpdate(worker) {
  const bar = document.createElement('div'); bar.className = 'install-bar';
  bar.innerHTML = `<span class="grow">${esc(t('pwa.update'))}</span><button class="btn btn-primary btn-sm">${esc(t('pwa.reload'))}</button>`;
  bar.querySelector('button').onclick = () => worker.postMessage('SKIP_WAITING');
  document.body.appendChild(bar);
}

export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;

export function initInstall(onChange) {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); state.installEvent = e; onChange?.(); });
  window.addEventListener('appinstalled', () => { state.installEvent = null; toast(t('pwa.installed')); onChange?.(); });
}

export async function promptInstall() {
  if (state.installEvent) {
    state.installEvent.prompt();
    await state.installEvent.userChoice.catch(() => {});
    state.installEvent = null;
    return 'prompted';
  }
  return isIOS() ? 'ios' : 'manual';
}

export function watchOnline() {
  const upd = () => {
    let bar = document.getElementById('offline-bar');
    if (!navigator.onLine) { if (!bar) { bar = document.createElement('div'); bar.id = 'offline-bar'; bar.className = 'offline-bar'; bar.textContent = t('pwa.offline'); document.body.prepend(bar); } }
    else bar?.remove();
  };
  window.addEventListener('online', upd); window.addEventListener('offline', upd); upd();
}

// Yangi versiya chiqqanda eski versiya ishlamaydi: yopib bo'lmaydigan oyna, "Yangilash" bosilmaguncha davom etib bo'lmaydi
let updShown = false;
export function showUpdateRequired() {
  if (updShown) return; updShown = true;
  const o = document.createElement('div'); o.className = 'update-lock'; o.setAttribute('role', 'alertdialog'); o.setAttribute('aria-modal', 'true');
  o.innerHTML = `<div class="update-box"><h2>${esc(t('pwa.update_title'))}</h2><p>${esc(t('pwa.update_text'))}</p><button class="btn btn-primary btn-lg" id="upd-now">${esc(t('pwa.update_btn'))}</button></div>`;
  document.body.appendChild(o);
  o.querySelector('#upd-now').onclick = async () => {
    try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); } catch { /* ignore */ }
    location.reload();
  };
}
export function watchVersion(BUILD) {
  const check = async () => {
    try { const r = await fetch('/api/version', { cache: 'no-store' }); const d = await r.json(); if (d.build && d.build !== BUILD) showUpdateRequired(); } catch { /* oflayn */ }
  };
  setInterval(check, 5 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  check();
}
