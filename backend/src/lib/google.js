import { config } from '../config.js';
import { bad } from './http.js';

// Google ID tokenni tekshiradi (Google tokeninfo endpointi imzo, muddat va issuer'ni tekshiradi).
// Biz qo'shimcha: audience == GOOGLE_CLIENT_ID va email_verified == true.
export async function verifyGoogleIdToken(idToken) {
  if (!config.googleClientId) throw bad('google_not_configured');
  if (typeof idToken !== 'string' || idToken.length < 20) throw bad('invalid_google_token');
  let info;
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error('bad status');
    info = await res.json();
  } catch { throw bad('invalid_google_token'); }
  if (info.aud !== config.googleClientId) throw bad('invalid_google_token');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(info.iss)) throw bad('invalid_google_token');
  if (!(info.email_verified === true || info.email_verified === 'true')) throw bad('google_email_unverified');
  if (Number(info.exp) * 1000 < Date.now()) throw bad('invalid_google_token');
  return {
    sub: info.sub,
    email: String(info.email).toLowerCase(),
    first_name: info.given_name || '',
    last_name: info.family_name || '',
    picture: info.picture || null,
  };
}
