// Davlat kodiga mos niqobli telefon maydoni. Formda `name="phone"` yashirin maydon sifatida E.164 qiymat (+998901234567) yuboradi.
import { esc } from './core.js';
import { t } from './i18n.js';

export const COUNTRIES = [
  { id: 'UZ', label: 'UZ', code: '998', mask: 'XX XXX XX XX', ph: '90 123 45 67' },
  { id: 'RU', label: 'RU/KZ', code: '7', mask: 'XXX XXX XX XX', ph: '912 345 67 89' },
  { id: 'TJ', label: 'TJ', code: '992', mask: 'XX XXX XXXX', ph: '93 123 4567' },
  { id: 'KG', label: 'KG', code: '996', mask: 'XXX XXX XXX', ph: '555 123 456' },
  { id: 'TM', label: 'TM', code: '993', mask: 'XX XXXXXX', ph: '65 123456' },
  { id: 'AZ', label: 'AZ', code: '994', mask: 'XX XXX XX XX', ph: '50 123 45 67' },
  { id: 'TR', label: 'TR', code: '90', mask: 'XXX XXX XX XX', ph: '532 123 45 67' },
  { id: 'US', label: 'US/CA', code: '1', mask: 'XXX XXX XXXX', ph: '201 555 0123' },
];
const need = (c) => c.mask.replace(/[^X]/g, '').length;
const byId = (id) => COUNTRIES.find((c) => c.id === id) || COUNTRIES[0];
const format = (c, digits) => { let i = 0; let out = ''; for (const ch of c.mask) { if (i >= digits.length) break; if (ch === 'X') out += digits[i++]; else out += ch; } return out; };
function parse(value) {
  const d = String(value || '').replace(/\D/g, '');
  const c = [...COUNTRIES].sort((a, b) => b.code.length - a.code.length).find((x) => d.startsWith(x.code)) || COUNTRIES[0];
  return { c, nat: d.startsWith(c.code) ? d.slice(c.code.length) : d };
}

export function phoneField(value = '', { name = 'phone', required = true } = {}) {
  const { c, nat } = parse(value);
  return `<div class="phone-ui"><select class="phone-cc" aria-label="Country code">${COUNTRIES.map((x) => `<option value="${x.id}" ${x.id === c.id ? 'selected' : ''}>${x.label} +${x.code}</option>`).join('')}</select>
    <input class="input phone-nat" type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="${esc(c.ph)}" value="${esc(format(c, nat))}" ${required ? 'required' : ''} maxlength="20">
    <input type="hidden" name="${esc(name)}" value="${nat ? '+' + c.code + nat : ''}"></div>`;
}

function sync(box) {
  const c = byId(box.querySelector('.phone-cc').value);
  const inp = box.querySelector('.phone-nat'); const hid = box.querySelector('input[type=hidden]');
  const digits = inp.value.replace(/\D/g, '').slice(0, need(c));
  inp.value = format(c, digits); inp.placeholder = c.ph;
  hid.value = digits ? `+${c.code}${digits}` : '';
  inp.setCustomValidity(digits.length === need(c) || (!digits && !inp.required) ? '' : t('phone.incomplete', { mask: `+${c.code} ${c.mask.replace(/X/g, '_')}` }));
}

// Bir marta chaqiriladi: barcha .phone-ui bloklari uchun (keyin chizilganlari ham)
export function initPhones() {
  document.addEventListener('input', (e) => { const b = e.target.closest?.('.phone-ui'); if (b) sync(b); });
  document.addEventListener('change', (e) => { if (!e.target.classList?.contains('phone-cc')) return; const b = e.target.closest('.phone-ui'); if (b) { b.querySelector('.phone-nat').value = ''; sync(b); } });
  new MutationObserver(() => document.querySelectorAll('.phone-ui:not([data-ready])').forEach((b) => { b.dataset.ready = '1'; sync(b); })).observe(document.body, { childList: true, subtree: true });
}
