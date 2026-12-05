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

test('demo: faqat superadmin yuklaydi, parollar bir marta qaytadi, tozalash yumshoq o\'chiradi', async () => {
  const anon = client();
  assert.equal((await anon.post('/admin/demo/load')).status, 401);
  const a = await admin();
  const r = await a.post('/admin/demo/load');
  assert.equal(r.status, 200);
  assert.equal(r.data.credentials.length, 12);
  assert.ok(r.data.credentials.every((c) => c.password.length >= 12));
  assert.equal((await a.post('/admin/demo/load')).status, 409);
  const org = r.data.credentials.find((c) => c.role === 'organizer');
  const o = client(); assert.equal((await o.post('/auth/login', { email: org.email, password: org.password })).status, 200);
  assert.equal((await o.get('/organizer/competitions')).data.items.length, 3);
  assert.equal((await a.post('/admin/demo/clear')).status, 200);
  assert.equal((await client().post('/auth/login', { email: org.email, password: org.password })).status, 400);
});
