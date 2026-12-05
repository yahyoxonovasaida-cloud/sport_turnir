import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Kichik .env o'qigich (dotenv kerak emas)
const envFile = path.join(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const e = process.env;
const isProd = e.NODE_ENV === 'production';

if (isProd && (!e.JWT_SECRET || e.JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET kamida 32 belgidan iborat bo\'lishi shart (production).');
}

export const config = {
  root,
  isProd,
  port: Number(e.PORT || 3000),
  appUrl: e.APP_URL || `http://localhost:${e.PORT || 3000}`,
  jwtSecret: e.JWT_SECRET || 'dev-only-secret-change-me-dev-only-secret',
  sessionDays: Number(e.SESSION_DAYS || 30),
  supabaseUrl: (e.SUPABASE_URL || '').replace(/\/$/, ''),
  supabaseKey: e.SUPABASE_SERVICE_KEY || '',
  appsScriptUrl: e.APPS_SCRIPT_URL || '',
  appsScriptSecret: e.APPS_SCRIPT_SECRET || '',
  googleClientId: e.GOOGLE_CLIENT_ID || '',
  adminEmail: (e.ADMIN_EMAIL || '').trim().toLowerCase(),
  // Faqat lokal sinov uchun: OTP ni javobda qaytaradi. Production'da HECH QACHON yoqilmaydi.
  allowDevOtp: !isProd && e.ALLOW_DEV_OTP !== 'false',
  requireReview: e.REQUIRE_REVIEW === 'true',
  otpTtlMin: 10,
  otpResendSec: 60,
  otpMaxAttempts: 5,
};
