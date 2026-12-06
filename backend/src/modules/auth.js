import { route, bad, forbidden, unauthorized, conflict, setCookie, HttpError } from '../lib/http.js';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { hashPassword, verifyPassword, hmac, randomOtp, signJwt, safeEqual } from '../lib/crypto.js';
import { EMAIL_RE, normEmail, str, oneOf, passwordIssue, publicUser, limit, normalizePhone } from '../lib/util.js';
import { sendMail, otpEmail } from '../lib/mailer.js';
import { verifyGoogleIdToken } from '../lib/google.js';
import { DEMO_DOMAIN } from './demo.js';
import { authn, optionalAuth, COOKIE, SELF_REGISTER_ROLES, audit, notify } from './common.js';

const LANGS = ['uz', 'ru', 'en'];

async function issueOtp(email, purpose, lang) {
  const last = (await db.select('email_otps', { where: { email, purpose }, order: ['created_at', 'desc'], limit: 1 }))[0];
  if (last) {
    const wait = config.otpResendSec - Math.floor((Date.now() - new Date(last.created_at).getTime()) / 1000);
    if (wait > 0) throw bad('otp_wait', { wait });
  }
  await db.update('email_otps', { email, purpose, consumed: false }, { consumed: true });
  const code = randomOtp();
  await db.insert('email_otps', {
    email, purpose, code_hash: hmac(`${email}|${purpose}|${code}`),
    expires_at: new Date(Date.now() + config.otpTtlMin * 60000).toISOString(), attempts: 0, consumed: false,
  });
  const mail = otpEmail(purpose, lang, code);
  const res = await sendMail({ to: email, ...mail });
  const out = { resend_in: config.otpResendSec, mail_sent: res.sent };
  if (!res.sent) {
    if (config.allowDevOtp) { out.dev_otp = code; console.warn(`[dev] OTP for ${email}: ${code}`); }
    else throw new HttpError(503, res.reason === 'not_configured' ? 'mail_not_configured' : 'mail_failed', { reason: String(res.reason || '').slice(0, 40) });
  }
  return out;
}

async function checkOtp(email, purpose, code) {
  const otp = (await db.select('email_otps', { where: { email, purpose, consumed: false }, order: ['created_at', 'desc'], limit: 1 }))[0];
  if (!otp) throw bad('otp_invalid');
  if (new Date(otp.expires_at) < new Date()) throw bad('otp_expired');
  if (otp.attempts >= config.otpMaxAttempts) throw bad('otp_locked');
  const ok = safeEqual(otp.code_hash, hmac(`${email}|${purpose}|${String(code).trim()}`));
  if (!ok) {
    await db.update('email_otps', { id: otp.id }, { attempts: otp.attempts + 1 });
    throw bad('otp_invalid', { attempts_left: config.otpMaxAttempts - otp.attempts - 1 });
  }
  await db.update('email_otps', { id: otp.id }, { consumed: true });
}

async function startSession(ctx, user, remember = true) {
  const days = remember ? config.sessionDays : 1;
  const session = await db.insert('sessions', {
    user_id: user.id, user_agent: String(ctx.req.headers['user-agent'] || '').slice(0, 300), ip: ctx.ip,
    revoked: false, expires_at: new Date(Date.now() + days * 86400000).toISOString(), last_seen_at: new Date().toISOString(),
  });
  const token = signJwt({ sub: user.id, sid: session.id }, days * 86400);
  setCookie(ctx.res, COOKIE, token, remember ? { maxAge: days * 86400 } : {});
  await db.update('users', { id: user.id }, { last_login_at: new Date().toISOString(), failed_logins: 0, locked_until: null });
  return session;
}

async function promoteIfAdmin(user) {
  if (config.adminEmail && user.email === config.adminEmail && user.role !== 'superadmin') {
    const [u] = await db.update('users', { id: user.id }, { role: 'superadmin' });
    return u;
  }
  return user;
}

function parseRegistration(b) {
  const email = normEmail(b.email);
  if (!EMAIL_RE.test(email)) throw bad('invalid_email');
  const issue = passwordIssue(b.password);
  if (b.password !== undefined && issue) throw bad(issue);
  return {
    email,
    first_name: str(b.first_name, { min: 2, max: 60, field: 'first_name' }),
    last_name: str(b.last_name, { min: 2, max: 60, field: 'last_name' }),
    phone: normalizePhone(b.phone) || (() => { throw bad('invalid_phone'); })(),
    role: oneOf(b.role || 'participant', SELF_REGISTER_ROLES, 'role'),
    lang: LANGS.includes(b.lang) ? b.lang : 'uz',
  };
}

route('GET', '/auth/me', optionalAuth, (ctx) => ({ user: publicUser(ctx.user) }));

route('POST', '/auth/register', limit('register', 10, 3600000), async (ctx) => {
  const b = ctx.body;
  if (!b.password) throw bad('password_short');
  const data = parseRegistration(b);
  if (!b.consent_terms || !b.consent_privacy) throw bad('consent_required');
  const existing = await db.one('users', { email: data.email });
  if (existing && existing.status !== 'pending') throw conflict('email_taken');
  const row = { ...data, password_hash: hashPassword(b.password), status: 'pending', email_verified: false, settings: { consent_at: new Date().toISOString() } };
  if (existing) await db.update('users', { id: existing.id }, row); else await db.insert('users', row);
  const otp = await issueOtp(data.email, 'register', data.lang);
  return { ok: true, email: data.email, ...otp };
});

route('POST', '/auth/resend-otp', limit('otp', 10, 3600000), async (ctx) => {
  const email = normEmail(ctx.body.email);
  const purpose = oneOf(ctx.body.purpose || 'register', ['register', 'reset'], 'purpose');
  const u = await db.one('users', { email });
  if (!u || (purpose === 'register' && u.status !== 'pending')) return { ok: true, resend_in: config.otpResendSec }; // email mavjudligini oshkor qilmaymiz
  return { ok: true, ...(await issueOtp(email, purpose, u.lang)) };
});

route('POST', '/auth/verify-otp', limit('verify', 20, 3600000), async (ctx) => {
  const email = normEmail(ctx.body.email);
  const code = String(ctx.body.code || '');
  if (!/^\d{6}$/.test(code)) throw bad('otp_invalid');
  const u = await db.one('users', { email });
  if (!u) throw bad('otp_invalid');
  await checkOtp(email, 'register', code);
  let [user] = await db.update('users', { id: u.id }, { status: u.status === 'pending' ? 'active' : u.status, email_verified: true });
  user = await promoteIfAdmin(user);
  await startSession(ctx, user, true);
  await audit({ ...ctx, user }, 'auth.register_verified', 'user', user.id);
  return { user: publicUser(user) };
});

route('POST', '/auth/login', limit('login', 20, 600000), async (ctx) => {
  const password = String(ctx.body.password || '');
  const phone = ctx.body.phone ? normalizePhone(ctx.body.phone) : null;
  const u = phone ? await db.one('users', { phone }) : await db.one('users', { email: normEmail(ctx.body.email) });
  const email = u?.email || normEmail(ctx.body.email);
  const fail = () => { throw bad('invalid_credentials'); };
  if (!u || u.deleted_at || !u.password_hash) return fail();
  if (u.locked_until && new Date(u.locked_until) > new Date()) throw new HttpError(429, 'account_locked');
  if (!verifyPassword(password, u.password_hash)) {
    const n = (u.failed_logins || 0) + 1;
    await db.update('users', { id: u.id }, n >= 5 ? { failed_logins: 0, locked_until: new Date(Date.now() + 15 * 60000).toISOString() } : { failed_logins: n });
    if (n >= 5) { await audit({ ...ctx, user: u }, 'auth.locked', 'user', u.id, { reason: 'too_many_failed_logins' }); await notify(u.id, 'security.locked', { ip: ctx.ip }, { important: true }); }
    return fail();
  }
  if (u.status === 'pending') {
    let otp = {};
    try { otp = await issueOtp(email, 'register', u.lang); } catch (e) { if (e.code !== 'otp_wait') throw e; }
    throw new HttpError(403, 'email_not_verified', { email, ...otp });
  }
  if (u.status === 'blocked') throw forbidden('account_blocked');
  const user = await promoteIfAdmin(u);
  await startSession(ctx, user, ctx.body.remember !== false);
  return { user: publicUser(user) };
});

// Demo hisoblar (faqat Super Admin demo ma'lumotlarni yuklagan bo'lsa mavjud): login sahifasida bir bosishda kirish uchun
const DEMO_KEYS = ['organizer', 'boshhakam', 'hakam', 'moderator', 'ishtirokchi1'];
route('GET', '/auth/demo-accounts', async () => {
  const items = [];
  for (const key of DEMO_KEYS) {
    const u = await db.one('users', { email: `demo.${key}${DEMO_DOMAIN}` });
    if (u && !u.deleted_at && u.status === 'active') items.push({ key, role: u.role, name: `${u.first_name} ${u.last_name}` });
  }
  return { items };
});

route('POST', '/auth/demo-login', limit('demo', 60, 600000), async (ctx) => {
  const key = String(ctx.body.key || '');
  if (!DEMO_KEYS.includes(key)) throw bad('invalid_credentials');
  const u = await db.one('users', { email: `demo.${key}${DEMO_DOMAIN}` });
  if (!u || u.deleted_at || u.status !== 'active') throw bad('invalid_credentials');
  await startSession(ctx, u, true);
  return { user: publicUser(u) };
});

route('POST', '/auth/logout', optionalAuth, async (ctx) => {
  if (ctx.session) await db.update('sessions', { id: ctx.session.id }, { revoked: true });
  setCookie(ctx.res, COOKIE, '', { maxAge: 0 });
  return { ok: true };
});

route('POST', '/auth/forgot', limit('forgot', 10, 3600000), async (ctx) => {
  const email = normEmail(ctx.body.email);
  if (!EMAIL_RE.test(email)) throw bad('invalid_email');
  const u = await db.one('users', { email });
  let extra = {};
  if (u && !u.deleted_at && u.status !== 'blocked') {
    try { extra = await issueOtp(email, 'reset', u.lang); } catch (e) { if (e.code !== 'otp_wait') throw e; extra = { resend_in: e.extra?.wait }; }
  }
  return { ok: true, resend_in: config.otpResendSec, ...(extra.dev_otp ? { dev_otp: extra.dev_otp } : {}) };
});

route('POST', '/auth/reset', limit('reset', 10, 3600000), async (ctx) => {
  const email = normEmail(ctx.body.email);
  const code = String(ctx.body.code || '');
  const issue = passwordIssue(ctx.body.password);
  if (issue) throw bad(issue);
  const u = await db.one('users', { email });
  if (!u) throw bad('otp_invalid');
  await checkOtp(email, 'reset', code);
  await db.update('users', { id: u.id }, { password_hash: hashPassword(ctx.body.password), failed_logins: 0, locked_until: null, email_verified: true, status: u.status === 'pending' ? 'active' : u.status });
  await db.update('sessions', { user_id: u.id, revoked: false }, { revoked: true }); // eski seanslar bekor qilinadi
  await audit({ ...ctx, user: u }, 'auth.password_reset', 'user', u.id);
  await notify(u.id, 'security.password_changed', { ip: ctx.ip }, { important: true });
  return { ok: true };
});

// ---- Google orqali kirish / ro'yxatdan o'tish ----
route('POST', '/auth/google', limit('google', 30, 600000), async (ctx) => {
  const g = await verifyGoogleIdToken(ctx.body.credential);
  let u = await db.one('users', { google_sub: g.sub }) || await db.one('users', { email: g.email });
  if (!u || u.deleted_at) return { needs_registration: true, profile: { email: g.email, first_name: g.first_name, last_name: g.last_name, picture: g.picture } };
  if (u.status === 'blocked') throw forbidden('account_blocked');
  const patch = { email_verified: true };
  if (!u.google_sub) patch.google_sub = g.sub;
  if (u.status === 'pending') patch.status = 'active';
  if (!u.avatar_url && g.picture) patch.avatar_url = g.picture;
  [u] = await db.update('users', { id: u.id }, patch);
  u = await promoteIfAdmin(u);
  await startSession(ctx, u, true);
  return { user: publicUser(u) };
});

route('POST', '/auth/google/complete', limit('google', 30, 600000), async (ctx) => {
  const g = await verifyGoogleIdToken(ctx.body.credential);
  if (await db.one('users', { email: g.email })) throw conflict('email_taken');
  if (!ctx.body.consent_terms || !ctx.body.consent_privacy) throw bad('consent_required');
  const lang = LANGS.includes(ctx.body.lang) ? ctx.body.lang : 'uz';
  let user = await db.insert('users', {
    email: g.email, google_sub: g.sub, password_hash: null,
    first_name: str(ctx.body.first_name || g.first_name, { min: 2, max: 60, field: 'first_name' }),
    last_name: str(ctx.body.last_name || g.last_name, { min: 2, max: 60, field: 'last_name' }),
    phone: normalizePhone(ctx.body.phone) || (() => { throw bad('invalid_phone'); })(),
    role: oneOf(ctx.body.role || 'participant', SELF_REGISTER_ROLES, 'role'),
    status: 'active', email_verified: true, lang, avatar_url: g.picture, settings: { consent_at: new Date().toISOString() },
  });
  user = await promoteIfAdmin(user);
  await startSession(ctx, user, true);
  await audit({ ...ctx, user }, 'auth.register_google', 'user', user.id);
  return { user: publicUser(user) };
});
