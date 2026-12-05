// Umumiy yordamchilar: DOM, formatlash, ikonkalar, toast, modal
import { t, getLang, localeOf } from './i18n.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const state = { user: null, config: null, sports: [], unread: 0, installEvent: null };

// ---- Sana / son / valyuta (tanlangan til bo'yicha) ----
const UZ_M = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
const UZ_ML = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const UZ_W = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
export function fmtDate(d, opts = { day: '2-digit', month: 'short', year: 'numeric' }) {
  if (!d) return '—';
  const dt = new Date(String(d).length === 10 ? d + 'T00:00:00+05:00' : d);
  if (Number.isNaN(dt.getTime())) return '—';
  if (getLang() === 'uz') { // brauzer ICU'sida o'zbekcha oy nomlari bo'lmasligi mumkin
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', day: 'numeric', month: 'numeric', year: 'numeric', weekday: 'short' }).formatToParts(dt).map((x) => [x.type, x.value]));
    const mi = Number(p.month) - 1; const wd = new Date(Date.UTC(Number(p.year), mi, Number(p.day))).getUTCDay();
    const parts = [];
    if (opts.weekday) parts.push(UZ_W[wd] + ',');
    if (opts.day) parts.push(opts.day === '2-digit' ? String(p.day).padStart(2, '0') : p.day);
    if (opts.month) parts.push(opts.month === 'long' ? UZ_ML[mi] : opts.month === 'short' ? UZ_M[mi] : String(mi + 1).padStart(2, '0'));
    if (opts.year) parts.push(p.year);
    return parts.join(' ').replace(',  ', ', ');
  }
  return dt.toLocaleDateString(localeOf(getLang()), { timeZone: 'Asia/Tashkent', ...opts });
}
export function fmtTime(d) { return d ? new Date(d).toLocaleTimeString(localeOf(getLang()), { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' }) : '—'; }
export function fmtDateTime(d) { return d ? `${fmtDate(d, { day: '2-digit', month: 'short' })}, ${fmtTime(d)}` : '—'; }
export function fmtMoney(n, cur = 'UZS') {
  if (!Number(n)) return t('common.free');
  try { return new Intl.NumberFormat(localeOf(getLang()), { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n); } catch { return `${n} ${cur}`; }
}
export const fmtNum = (n) => new Intl.NumberFormat(localeOf(getLang())).format(n ?? 0);
export function ago(d) {
  const s = Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  const rtf = new Intl.RelativeTimeFormat(localeOf(getLang()), { numeric: 'auto' });
  if (s < 60) return rtf.format(-s, 'second'); if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour'); return rtf.format(-Math.round(s / 86400), 'day');
}
export const initials = (u) => ((u?.first_name || '?')[0] + (u?.last_name || '')[0]).toUpperCase();
export const fullName = (u) => `${u?.first_name || ''} ${u?.last_name || ''}`.trim();
export const sportName = (s) => (s?.name ? s.name[getLang()] || s.name.uz : '');

// ---- Ikonkalar (Lucide uslubidagi yo'llar) ----
const P = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>', trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0V4z"/><path d="M17 5h3v2a3 3 0 01-3 3M7 5H4v2a3 3 0 003 3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14c2 .6 3.5 2.4 3.5 6"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>', bell: '<path d="M6 16V11a6 6 0 1112 0v5l2 2H4l2-2z"/><path d="M10 21h4"/>',
  chat: '<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/>', settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2M12 17h.01"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', eyeoff: '<path d="M3 3l18 18M10.6 6.2A9.8 9.8 0 0112 6c6.4 0 10 6 10 6a17 17 0 01-3.2 3.9M6.6 7.6A16 16 0 002 12s3.6 7 10 7a9.6 9.6 0 004-.9"/>',
  map: '<path d="M12 21s7-6.2 7-11.5A7 7 0 005 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
  whistle: '<circle cx="9" cy="14" r="5"/><path d="M13 11l8-4v4l-5 2M9 9V4"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>', logout: '<path d="M10 17l-5-5 5-5M5 12h12M14 4h5a2 2 0 012 2v12a2 2 0 01-2 2h-5"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/>', trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>', download: '<path d="M12 3v12M7 11l5 5 5-5M4 21h16"/>', lock: '<rect x="4" y="11" width="16" height="10" rx="3"/><path d="M8 11V8a4 4 0 118 0v3"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="3"/><path d="M11 18h2"/>', money: '<rect x="2" y="6" width="20" height="12" rx="3"/><circle cx="12" cy="12" r="2.5"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', chev: '<path d="M9 5l7 7-7 7"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>', alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>', refresh: '<path d="M20 11a8 8 0 10-2.3 6M20 4v7h-7"/>', fingerprint: '<path d="M6 11a6 6 0 0112 0v3M9 20c0-2 .5-3 .5-5a2.5 2.5 0 015 0c0 3-.5 4.5-1.5 6M12 11v4M3 13c0-1 .1-2 .5-3M21 13c0 2-.3 3.5-1 5"/>',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>', play: '<path d="M7 4l13 8-13 8V4z"/>', star: '<path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.3l1-6.2L3 9.7l6.2-.9L12 3z"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 012-2h10"/>',
};
export function icon(name, size = 20, cls = '') {
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
}

export const LOGO_SVG = `<svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="lg1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#10b981"/><stop offset="1" stop-color="#123a6b"/></linearGradient></defs><rect width="48" height="48" rx="13" fill="url(#lg1)"/><rect x="9" y="12" width="30" height="24" rx="12" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="2.6"/><rect x="15" y="17" width="18" height="14" rx="7" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2"/><path d="M12 37L24 10l12 27" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" opacity="0"/><circle cx="34" cy="14" r="5" fill="#fff"/><path d="M31.5 14.2l1.8 1.8 3.2-3.6" fill="none" stroke="#059669" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const logo = (light = false) => `<a href="/" class="logo ${light ? 'light' : ''}" data-link aria-label="SportTurnir">${LOGO_SVG}<span>Sport<b>Turnir</b></span></a>`;

// ---- Toast ----
export function toast(msg, type = 'ok', ms = 3600) {
  let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const el = document.createElement('div'); el.className = `toast ${type}`; el.textContent = msg; box.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 300); }, ms);
}

// ---- Modal ----
export function modal({ title, body, wide = false, actions = [], onMount }) {
  return new Promise((resolve) => {
    const ov = document.createElement('div'); ov.className = 'overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${title ? `<h3>${esc(title)}</h3>` : ''}<div class="mbody">${body}</div><div class="actions">${actions.map((a, i) => `<button class="btn ${a.cls || 'btn-light'}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div></div>`;
    document.body.appendChild(ov);
    const close = (v) => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', async (e) => {
      if (e.target === ov) return close(null);
      const b = e.target.closest('button[data-i]'); if (!b) return;
      const a = actions[Number(b.dataset.i)];
      if (a.submit) { const form = $('.mbody', ov); const data = {}; $$('[name]', form).forEach((f) => { data[f.name] = f.type === 'checkbox' ? f.checked : f.value; }); const r = await a.submit(data, ov); if (r === false) return; close(r ?? data); } else close(a.value ?? null);
    });
    (onMount || (() => {}))(ov, close);
    const first = $('input,select,textarea', ov); if (first) first.focus();
  });
}
export const confirmBox = (title, text, { danger = false, ok = t('common.confirm') } = {}) =>
  modal({ title, body: `<p>${esc(text)}</p>`, actions: [{ label: t('common.cancel'), value: false }, { label: ok, cls: danger ? 'btn-danger' : 'btn-primary', value: true }] });
export const promptBox = (title, label, { required = true } = {}) =>
  modal({ title, body: `<div class="field"><label>${esc(label)}</label><textarea name="v" rows="3" maxlength="500"></textarea></div>`, actions: [{ label: t('common.cancel'), value: null }, { label: t('common.confirm'), cls: 'btn-primary', submit: (d) => { if (required && d.v.trim().length < 3) { toast(t('err.invalid_reason'), 'err'); return false; } return d.v.trim(); } }] });

export function setPath(obj, path, val) { const k = path.split('.'); let o = obj; k.slice(0, -1).forEach((p) => { o[p] = o[p] && typeof o[p] === 'object' ? o[p] : {}; o = o[p]; }); o[k.at(-1)] = val; }
export function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }

export const STATUS_COLOR = { draft: 'b-amber', review: 'b-amber', published: 'b-blue', registration_open: 'b-green', registration_closed: 'b-amber', scheduled: 'b-blue', in_progress: 'b-violet', completed: 'b-navy', archived: '', cancelled: 'b-red', suspended: 'b-red', postponed: 'b-amber', pending: 'b-amber', approved: 'b-green', rejected: 'b-red', waitlist: 'b-blue', live: 'b-red', submitted: 'b-amber', NONE: '', PENDING: 'b-amber', PAID: 'b-green', REFUNDED: 'b-blue', FAILED: 'b-red', CANCELLED: 'b-red', PROCESSING: 'b-blue', active: 'b-green', restricted: 'b-amber', blocked: 'b-red', open: 'b-amber', resolved: 'b-green', dismissed: '', escalated: 'b-violet', accepted: 'b-green', declined: 'b-red', none: '' };
export const badge = (status, ns = 'status') => `<span class="badge ${STATUS_COLOR[status] || ''}">${esc(t(`${ns}.${status}`))}</span>`;

export function debounce(fn, ms = 300) { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; }
export const empty = (msg, ic = '📭') => `<div class="empty"><span class="ic">${ic}</span>${esc(msg)}</div>`;
export const spinner = () => '<div class="spinner" role="status" aria-label="loading"></div>';
export function toDateInput(d) { return d ? String(d).slice(0, 10) : ''; }
export function toLocalInput(d) { if (!d) return ''; const x = new Date(d); const off = x.getTimezoneOffset() * 60000; return new Date(x - off).toISOString().slice(0, 16); }
export function csvDownload(url) { window.location.href = url; }
