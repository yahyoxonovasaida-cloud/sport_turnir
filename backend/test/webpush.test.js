import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createHmac, createDecipheriv, randomBytes, createPublicKey, verify } from 'node:crypto';
import { encryptPayload, vapidJwt, vapidPublicKey } from '../src/lib/webpush.js';

const b64u = (b) => Buffer.from(b).toString('base64url');
const hmac = (k, d) => createHmac('sha256', k).update(d).digest();

// Qabul qiluvchi tomoni (RFC 8291 §4) — shifrlashni mustaqil tekshirish
function decrypt(body, uaPriv, uaPub, auth) {
  const salt = body.subarray(0, 16); const idlen = body[20]; const asPub = body.subarray(21, 21 + idlen); const ct = body.subarray(21 + idlen);
  const ecdh = createECDH('prime256v1'); ecdh.setPrivateKey(uaPriv);
  const shared = ecdh.computeSecret(asPub);
  const ikm = hmac(hmac(auth, shared), Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const d = createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(pt[pt.length - 1], 2);
  return pt.subarray(0, pt.length - 1).toString();
}

test('Web Push: yuk shifrlanadi va qabul qiluvchi ochadi', () => {
  const ua = createECDH('prime256v1'); ua.generateKeys(); const auth = randomBytes(16);
  const msg = JSON.stringify({ type: 'application.approved', data: { title: 'Kubok' } });
  const body = encryptPayload(msg, b64u(ua.getPublicKey()), b64u(auth));
  assert.equal(body.readUInt32BE(16), 4096);
  assert.equal(decrypt(body, ua.getPrivateKey(), ua.getPublicKey(), auth), msg);
});

test('VAPID JWT imzosi ochiq kalit bilan tekshiriladi', () => {
  const jwt = vapidJwt('https://push.example.com'); const [h, p, s] = jwt.split('.');
  const pub = Buffer.from(vapidPublicKey(), 'base64url'); assert.equal(pub.length, 65);
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(p, 'base64url')).aud, 'https://push.example.com');
});

import { start } from '../src/server.js';
test('eski versiya (X-Client-Build farq qiladi) 426 oladi, sarlavhasiz so\'rov o\'tadi; /api/me/calendar.ics himoyalangan', async () => {
  const srv = await start({ port: 0, quiet: true }); const base = `http://127.0.0.1:${srv.address().port}/api`;
  const v = await (await fetch(base + '/version')).json(); assert.ok(v.build);
  assert.equal((await fetch(base + '/config')).status, 200);
  assert.equal((await fetch(base + '/config', { headers: { 'X-Client-Build': v.build } })).status, 200);
  const old = await fetch(base + '/config', { headers: { 'X-Client-Build': 'old' } }); assert.equal(old.status, 426); assert.equal((await old.json()).error, 'update_required');
  assert.equal((await fetch(base + '/me/calendar.ics')).status, 401);
  assert.equal((await fetch(base + '/version', { headers: { 'X-Client-Build': 'old' } })).status, 200);
  srv.close();
});
