// Sana/vaqt maydonlari: brauzer tili (masalan rus) emas, ILOVA tili bo'yicha ko'rinadi (kk.oo.yyyy / дд.мм.гггг / dd.mm.yyyy).
// Haqiqiy qiymat yashirin <input type="date|datetime-local"> da ISO ko'rinishda saqlanadi — formalar o'zgarmaydi.
import { t } from './i18n.js';
import { icon } from './core.js';

const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
const maskDate = (v) => { const d = v.replace(/\D/g, '').slice(0, 8); return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('.'); };
const maskTime = (v) => { const d = v.replace(/\D/g, '').slice(0, 4); return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d; };
function parseDate(s) {
  const m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); if (!m) return null;
  const [, dd, mm, yy] = m; const dt = new Date(Date.UTC(+yy, +mm - 1, +dd));
  return dt.getUTCFullYear() === +yy && dt.getUTCMonth() === +mm - 1 && dt.getUTCDate() === +dd ? `${yy}-${mm}-${dd}` : null;
}
const parseTime = (s) => { const m = s.match(/^(\d{2}):(\d{2})$/); return m && +m[1] < 24 && +m[2] < 60 ? s : null; };

function enhance(native) {
  if (native.dataset.enh) return; native.dataset.enh = '1';
  const withTime = native.type === 'datetime-local';
  const wrap = document.createElement('span'); wrap.className = 'dt-wrap';
  const dText = document.createElement('input'); dText.type = 'text'; dText.className = 'input dt-text'; dText.inputMode = 'numeric'; dText.maxLength = 10; dText.autocomplete = 'off'; dText.placeholder = t('date.ph');
  const tText = withTime ? Object.assign(document.createElement('input'), { type: 'text', className: 'input dt-time', inputMode: 'numeric', maxLength: 5, autocomplete: 'off', placeholder: t('time.ph') }) : null;
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'dt-btn'; btn.title = t('date.pick'); btn.setAttribute('aria-label', t('date.pick')); btn.innerHTML = icon('calendar', 18);
  native.classList.add('dt-native'); native.tabIndex = -1; native.setAttribute('aria-hidden', 'true');
  native.parentNode.insertBefore(wrap, native); wrap.append(dText); if (tText) wrap.append(tText); wrap.append(btn, native);
  if (native.id) { const lab = document.querySelector(`label[for="${CSS.escape(native.id)}"]`); if (lab) lab.htmlFor = ''; dText.id = native.id + '-t'; if (lab) lab.htmlFor = dText.id; }
  const pull = () => { const v = native.value || ''; dText.value = fmtDate(v); if (tText) tText.value = v.length >= 16 ? v.slice(11, 16) : ''; };
  const push = () => {
    const d = parseDate(dText.value); const tm = tText ? parseTime(tText.value) : null;
    let out = '';
    if (!dText.value) out = '';
    else if (d && (!tText || tm || !tText.value)) out = tText ? `${d}T${tm || '00:00'}` : d;
    else { native.setCustomValidity?.(''); return; }
    if (native.value !== out) { native.value = out; native.dispatchEvent(new Event('input', { bubbles: true })); native.dispatchEvent(new Event('change', { bubbles: true })); }
  };
  dText.addEventListener('input', () => { dText.value = maskDate(dText.value); push(); });
  tText?.addEventListener('input', () => { tText.value = maskTime(tText.value); push(); });
  const fix = (el, fmt) => el.addEventListener('blur', () => { if (el.value && !fmt(el.value)) { el.classList.add('bad'); } else el.classList.remove('bad'); });
  fix(dText, parseDate); if (tText) fix(tText, parseTime);
  native.addEventListener('change', pull);
  btn.addEventListener('click', () => { try { native.showPicker(); } catch { native.focus(); } });
  pull();
}

export function initDates() {
  const run = () => document.querySelectorAll('input[type="date"]:not([data-enh]), input[type="datetime-local"]:not([data-enh])').forEach(enhance);
  let q = false;
  new MutationObserver(() => { if (q) return; q = true; requestAnimationFrame(() => { q = false; run(); }); }).observe(document.body, { childList: true, subtree: true });
  run();
}
