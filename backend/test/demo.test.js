import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.ADMIN_EMAIL = 'admin@test.uz';
process.env.SUPABASE_URL = '';
process.env.APPS_SCRIPT_URL = '';
const { start } = await import('../src/server.js');
const server = await start({ port: 0, quiet: true });
const base = `http://127.0.0.1:${server.address().port}/api`;
test.after(() => server.close());

function client() {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sportturnir', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.getSetCookie?.() || [];
    for (const c of sc) { const [kv] = c.split(';'); if (kv.endsWith('=')) cookie = ''; else cookie = kv; }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
  return { get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), patch: (p, b = {}) => call('PATCH', p, b), del: (p) => call('DELETE', p) };
}

async function admin() {
  const c = client(); const email = 'admin@test.uz';
  const r = await c.post('/auth/register', { email, password: 'Parol123', first_name: 'Admin', last_name: 'Test', phone: '+998901234567', role: 'participant', consent_terms: true, consent_privacy: true });
  await c.post('/auth/verify-otp', { email, code: r.data.dev_otp });
  return c;
}

const DEMO_PASSWORD = 'Demo12345';
test('demo: yuklash, ma\'lumotlar, demo-login va tozalash', async () => {
  const anon = client();
  assert.equal((await anon.post('/admin/demo/load')).status, 401);
  assert.equal((await anon.get('/auth/demo-accounts')).data.items.length, 0);
  const a = await admin();
  const r = await a.post('/admin/demo/load');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  console.log('demo report', JSON.stringify(r.data.report), r.data.warnings);
  assert.deepEqual(r.data.warnings, []);
  assert.ok(r.data.credentials.length >= 30);
  assert.equal((await a.post('/admin/demo/load')).status, 409);
  const org = r.data.credentials.find((c) => c.key === 'organizer');
  const o = client(); assert.equal((await o.post('/auth/login', { email: org.email, password: r.data.password })).status, 200);
  assert.ok((await o.get('/organizer/competitions')).data.items.length >= 6);
  const rk = (await anon.get('/rankings')).data.items; assert.ok(rk.length >= 10, 'rankings ' + rk.length);
  assert.ok((await anon.get('/teams')).data.items.length >= 12);
  assert.ok((await anon.get('/venues')).data.items.length >= 6);
  assert.ok((await anon.get('/results/recent')).data.items.length >= 5);
  // login sahifasidagi demo tugmalar: har bir rol (Super Admin ham) email/parol bilan kiradi
  const acc = (await anon.get('/auth/demo-accounts')).data.items; assert.equal(acc.length, 6);
  const roles = {};
  for (const x of acc) { const d = client(); assert.equal((await d.post('/auth/login', { email: x.email, password: x.password })).status, 200, x.key); roles[x.key] = (await d.get('/auth/me')).data.user.role; if (x.key === 'superadmin') { assert.equal((await d.post('/admin/demo/clear')).data.error, 'demo_readonly'); assert.equal((await d.get('/admin/kpis')).status, 200); } }
  assert.deepEqual(roles, { superadmin: 'superadmin', organizer: 'organizer', boshhakam: 'chief_referee', hakam: 'referee', moderator: 'moderator', ishtirokchi1: 'participant' });
  const p1 = client(); await p1.post('/auth/login', { email: acc.find((x) => x.key === 'ishtirokchi1').email, password: DEMO_PASSWORD });
  assert.deepEqual([...(await p1.get('/auth/me')).data.user.roles].sort(), ['organizer', 'participant']);
  assert.equal((await a.post('/admin/demo/clear')).status, 200);
  assert.equal((await anon.get('/auth/demo-accounts')).data.items.length, 0);
  assert.equal((await client().post('/auth/login', { email: org.email, password: r.data.password })).status, 400);
  assert.equal((await anon.get('/teams')).data.items.length, 0);
});
