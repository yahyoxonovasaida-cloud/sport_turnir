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
