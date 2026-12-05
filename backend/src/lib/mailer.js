import { config } from '../config.js';

const T = {
  register: {
    uz: { subject: 'SPORTTURNIR: tasdiqlash kodi', title: 'Emailni tasdiqlang', text: 'Ro\'yxatdan o\'tishni yakunlash uchun quyidagi kodni kiriting:', note: 'Kod {m} daqiqa amal qiladi. Agar siz so\'rov yubormagan bo\'lsangiz, bu xatni e\'tiborsiz qoldiring.' },
    ru: { subject: 'SPORTTURNIR: код подтверждения', title: 'Подтвердите email', text: 'Введите код, чтобы завершить регистрацию:', note: 'Код действует {m} минут. Если вы не запрашивали код, просто проигнорируйте письмо.' },
    en: { subject: 'SPORTTURNIR: verification code', title: 'Verify your email', text: 'Enter this code to finish signing up:', note: 'The code is valid for {m} minutes. If you did not request it, ignore this email.' },
  },
  reset: {
    uz: { subject: 'SPORTTURNIR: parolni tiklash kodi', title: 'Parolni tiklash', text: 'Parolni tiklash uchun quyidagi kodni kiriting:', note: 'Kod {m} daqiqa amal qiladi. Agar siz so\'ramagan bo\'lsangiz, parolingizni almashtirishni tavsiya qilamiz.' },
    ru: { subject: 'SPORTTURNIR: код для сброса пароля', title: 'Сброс пароля', text: 'Введите код, чтобы сбросить пароль:', note: 'Код действует {m} минут. Если вы не запрашивали сброс, рекомендуем сменить пароль.' },
    en: { subject: 'SPORTTURNIR: password reset code', title: 'Reset your password', text: 'Enter this code to reset your password:', note: 'The code is valid for {m} minutes. If you did not request it, consider changing your password.' },
  },
};

export function otpEmail(purpose, lang, code) {
  const t = (T[purpose] || T.register)[lang] || T[purpose].uz;
  const html = `<!doctype html><html><body style="margin:0;background:#eef2f7;font-family:Segoe UI,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:#0B1F3A;padding:22px 28px"><span style="color:#fff;font-size:22px;font-weight:800">Sport</span><span style="color:#10B981;font-size:22px;font-weight:800">Turnir</span></td></tr>
<tr><td style="padding:28px"><h2 style="margin:0 0 8px;color:#0B1F3A">${t.title}</h2>
<p style="color:#475569;margin:0 0 18px">${t.text}</p>
<div style="font-size:34px;letter-spacing:10px;font-weight:800;color:#0B1F3A;background:#ecfdf5;border:2px dashed #10B981;border-radius:12px;text-align:center;padding:16px 0">${code}</div>
<p style="color:#64748b;font-size:13px;margin:18px 0 0">${t.note.replace('{m}', config.otpTtlMin)}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject: t.subject, html, text: `${t.title}: ${code}` };
}

export function mailerStatus() {
  return { configured: !!config.appsScriptUrl, provider: 'google-apps-script' };
}

// Google Apps Script web-app orqali yuboradi. Sozlanmagan bo'lsa — { sent:false } qaytaradi (soxta "yuborildi" yo'q).
export async function sendMail({ to, subject, html, text }) {
  if (!config.appsScriptUrl) return { sent: false, reason: 'not_configured' };
  try {
    const res = await fetch(config.appsScriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: config.appsScriptSecret, to, subject, html, text }),
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || out.ok !== true) {
      console.error('[mail] Apps Script xatosi:', res.status, out);
      return { sent: false, reason: out.error || `http_${res.status}` };
    }
    return { sent: true };
  } catch (err) {
    console.error('[mail] yuborishda xato:', err.message);
    return { sent: false, reason: 'network' };
  }
}
