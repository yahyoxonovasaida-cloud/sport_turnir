// Web Push (RFC 8030 + VAPID RFC 8292 + shifrlash RFC 8291, aes128gcm) — tashqi kutubxonasiz.
// VAPID kalitlari: VAPID_PRIVATE_KEY/VAPID_PUBLIC_KEY (base64url) berilsa shu, aks holda JWT_SECRET'dan barqaror hosil qilinadi
// (shuning uchun yangi env o'zgaruvchisi shart emas va kalit server qayta ishga tushganda o'zgarmaydi).
import { createECDH, createHmac, createCipheriv, createPrivateKey, randomBytes, sign } from 'node:crypto';
import { config } from '../config.js';

const b64u = (b) => Buffer.from(b).toString('base64url');
const fromB64u = (s) => Buffer.from(String(s), 'base64url');
const hmac = (k, d) => createHmac('sha256', k).update(d).digest();

let keys = null;
export function vapidKeys() {
  if (keys) return keys;
  const env = process.env;
  const ecdh = createECDH('prime256v1');
  if (env.VAPID_PRIVATE_KEY) ecdh.setPrivateKey(fromB64u(env.VAPID_PRIVATE_KEY));
  else {
    let d = hmac(config.jwtSecret, 'sportturnir-vapid-v1');
    for (let i = 0; i < 4; i++) { try { ecdh.setPrivateKey(d); break; } catch { d = hmac(config.jwtSecret, d); } }
  }
  const pub = ecdh.getPublicKey(); const priv = ecdh.getPrivateKey();
  const jwk = { kty: 'EC', crv: 'P-256', d: b64u(priv), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) };
  keys = { publicKey: b64u(pub), privateKeyObj: createPrivateKey({ key: jwk, format: 'jwk' }) };
  return keys;
}
export const vapidPublicKey = () => vapidKeys().publicKey;

export function vapidJwt(audience) {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.VAPID_SUBJECT || 'mailto:admin@sportturnir.uz' }));
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: vapidKeys().privateKeyObj, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${b64u(sig)}`;
}

// RFC 8291: xabarni qabul qiluvchi kaliti (p256dh) va auth siri bilan shifrlash
export function encryptPayload(payload, p256dh, authSecret) {
  const uaPub = fromB64u(p256dh); const auth = fromB64u(authSecret);
  const as = createECDH('prime256v1'); as.generateKeys(); const asPub = as.getPublicKey();
  const shared = as.computeSecret(uaPub);
  const prkKey = hmac(auth, shared);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub, Buffer.from([1])]));
  const salt = randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const c = createCipheriv('aes-128-gcm', cek, nonce);
  const data = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, data]);
}

// Bitta obunaga yuborish. 404/410 — obuna o'lgan (chaqiruvchi o'chiradi).
export async function sendPush(sub, payload, { ttl = 86400 } = {}) {
  const url = new URL(sub.endpoint);
  const body = encryptPayload(JSON.stringify(payload), sub.keys.p256dh, sub.keys.auth);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(ttl), Urgency: 'normal', Authorization: `vapid t=${vapidJwt(url.origin)}, k=${vapidKeys().publicKey}` },
    body,
  });
  return { ok: res.ok, status: res.status };
}
