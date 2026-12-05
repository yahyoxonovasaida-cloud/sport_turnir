// Uch tilli tizim: uz / ru / en. Tarjimalar /i18n/*.json da markazlashgan.
const LANGS = ['uz', 'ru', 'en'];
const LOCALES = { uz: 'uz-UZ', ru: 'ru-RU', en: 'en-GB' };
let lang = 'uz';
let dict = {};
const cache = {};
const listeners = new Set();

export const getLang = () => lang;
export const localeOf = (l) => LOCALES[l] || 'uz-UZ';
export const supported = LANGS;
export const onLangChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function detectLang() {
  const saved = localStorage.getItem('st_lang');
  if (LANGS.includes(saved)) return saved;
  const nav = (navigator.language || 'uz').slice(0, 2).toLowerCase();
  return LANGS.includes(nav) ? nav : 'uz';
}

async function load(l) {
  if (!cache[l]) cache[l] = await (await fetch(`/i18n/${l}.json?v=1`)).json();
  return cache[l];
}

export async function setLang(l, { persist = true } = {}) {
  if (!LANGS.includes(l)) l = 'uz';
  dict = await load(l);
  lang = l;
  document.documentElement.lang = l;
  if (persist) localStorage.setItem('st_lang', l);
  listeners.forEach((fn) => fn(l));
}

export function t(key, params) {
  let s = dict[key];
  if (s === undefined) {
    if (typeof console !== 'undefined') console.warn('[i18n] missing', key);
    s = key;
  }
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? params[k] : `{${k}}`));
  return s;
}

// Mavjud bo'lmasa fallback qaytaradi (dinamik kalitlar uchun)
export function tr(key, fallback, params) {
  return dict[key] !== undefined ? t(key, params) : fallback;
}
