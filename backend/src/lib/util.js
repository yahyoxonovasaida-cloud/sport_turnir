import { bad } from './http.js';

// Rate limiter (xotirada; bitta Render instansiyasi uchun yetarli)
const buckets = new Map();
export function rateLimit(key, max, windowMs) {
  if (process.env.NODE_ENV === 'test') return true;
  const now = Date.now();
  const b = buckets.get(key) || { n: 0, reset: now + windowMs };
  if (now > b.reset) { b.n = 0; b.reset = now + windowMs; }
  b.n++; buckets.set(key, b);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (now > v.reset) buckets.delete(k);
  return b.n <= max;
}
export const limit = (name, max, windowMs) => (ctx) => {
  if (!rateLimit(`${name}:${ctx.ip}`, max, windowMs)) throw bad('rate_limited');
};

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const normEmail = (s) => String(s || '').trim().toLowerCase();

export function str(v, { min = 0, max = 500, field = 'field' } = {}) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min) throw bad('invalid_' + field);
  return s.slice(0, max);
}
export function oneOf(v, list, field = 'field') {
  if (!list.includes(v)) throw bad('invalid_' + field);
  return v;
}
export function num(v, { min = -Infinity, max = Infinity, field = 'field', def } = {}) {
  if ((v === undefined || v === null || v === '') && def !== undefined) return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw bad('invalid_' + field);
  return n;
}

export function pick(obj, keys) {
  const o = {};
  for (const k of keys) if (obj[k] !== undefined) o[k] = obj[k];
  return o;
}

export function passwordIssue(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'password_short';
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) return 'password_weak';
  return null;
}

export function publicUser(u) {
  if (!u) return null;
  const { password_hash, failed_logins, locked_until, google_sub, deleted_at, ...rest } = u;
  const loc = rest.settings?.location || {};
  const isAdmin = rest.role === 'superadmin' || rest.settings?.admin === true;
  const roles = isAdmin ? ['superadmin', 'moderator', 'chief_referee', 'organizer', 'referee', 'participant'] : [...new Set([...(Array.isArray(rest.settings?.roles) ? rest.settings.roles : []), rest.role])];
  const settings = rest.settings ? { ...rest.settings } : rest.settings;
  const pushDevices = Array.isArray(settings?.push) ? settings.push.map((x) => x.endpoint) : [];
  if (settings) delete settings.push; // push kalitlari mijozga qaytarilmaydi
  return { ...rest, settings, is_admin: isAdmin, push_devices: pushDevices.length, district: loc.district || '', address: loc.address || '', roles, has_password: !!password_hash, google_linked: !!google_sub };
}

export const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s));

// Telefon raqami: faqat xalqaro format (+kod + milliy raqam). Davlat kodiga qarab uzunlik tekshiriladi.
export const PHONE_COUNTRIES = [
  { code: '998', len: 9 },  // O'zbekiston
  { code: '7', len: 10 },   // Rossiya / Qozog'iston
  { code: '992', len: 9 },  // Tojikiston
  { code: '996', len: 9 },  // Qirg'iziston
  { code: '993', len: 8 },  // Turkmaniston
  { code: '994', len: 9 },  // Ozarbayjon
  { code: '90', len: 10 },  // Turkiya
  { code: '1', len: 10 },   // AQSH / Kanada
];
export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  const c = [...PHONE_COUNTRIES].sort((a, b) => b.code.length - a.code.length).find((x) => digits.startsWith(x.code));
  if (!c || digits.length !== c.code.length + c.len) return null;
  return '+' + digits;
}

// Profil rasmi: https havola yoki brauzerda kichraytirilgan kichik rasm (data URL, ~150 KB gacha)
export const IMAGE_RE = /^(https:\/\/\S+|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+)$/;
export function imageUrl(v) { if (!v) return null; const s = String(v); if (s.length > 160000 || !IMAGE_RE.test(s)) throw Object.assign(new Error('invalid_image'), { code: 'invalid_image', status: 400 }); return s; }
