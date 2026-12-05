// Supabase (PostgREST) mijozi — hech qanday kutubxonasiz, faqat fetch.
// Faqat serverda ishlatiladi: SUPABASE_SERVICE_KEY brauzerga HECH QACHON berilmaydi.
import { uuid } from '../lib/crypto.js';

const enc = encodeURIComponent;
const q = (v) => (typeof v === 'string' && /[,()"\s]/.test(v) ? `"${v.replace(/"/g, '\\"')}"` : String(v));

function filters(where = {}) {
  const parts = [];
  for (const [k, c] of Object.entries(where)) {
    if (c === null) parts.push(`${k}=is.null`);
    else if (typeof c === 'object' && !Array.isArray(c)) {
      if ('in' in c) parts.push(`${k}=in.(${c.in.map(q).join(',')})`);
      if ('neq' in c) parts.push(`${k}=neq.${enc(c.neq)}`);
      if ('gte' in c) parts.push(`${k}=gte.${enc(c.gte)}`);
      if ('lte' in c) parts.push(`${k}=lte.${enc(c.lte)}`);
      if ('gt' in c) parts.push(`${k}=gt.${enc(c.gt)}`);
      if ('lt' in c) parts.push(`${k}=lt.${enc(c.lt)}`);
      if ('like' in c) parts.push(`${k}=ilike.*${enc(String(c.like).replace(/[*%]/g, ''))}*`);
      if ('isnull' in c) parts.push(`${k}=is.${c.isnull ? 'null' : 'not.null'}`);
    } else parts.push(`${k}=eq.${enc(c)}`);
  }
  return parts;
}

export function createPostgrestDb({ url, key }) {
  const base = `${url}/rest/v1`;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  async function call(method, path, { body, prefer } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { ...headers, ...(prefer ? { Prefer: prefer } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text();
      const err = new Error(`Supabase ${res.status}: ${text.slice(0, 300)}`);
      if (res.status === 409 || /duplicate key|23505/.test(text)) err.code = 'DUPLICATE';
      throw err;
    }
    return res;
  }

  return {
    mode: 'supabase',
    async select(table, { where = {}, order, limit, offset } = {}) {
      const parts = filters(where);
      if (order) parts.push(`order=${order[0]}.${order[1] || 'asc'}`);
      if (limit) parts.push(`limit=${limit}`);
      if (offset) parts.push(`offset=${offset}`);
      const res = await call('GET', `/${table}${parts.length ? '?' + parts.join('&') : ''}`);
      return res.json();
    },
    async one(table, where) { return (await this.select(table, { where, limit: 1 }))[0] || null; },
    async count(table, where = {}) {
      const parts = filters(where); parts.push('select=id', 'limit=1');
      const res = await call('GET', `/${table}?${parts.join('&')}`, { prefer: 'count=exact' });
      const range = res.headers.get('content-range') || '*/0';
      return Number(range.split('/')[1]) || 0;
    },
    async insert(table, row) {
      const res = await call('POST', `/${table}`, { body: { id: uuid(), ...row }, prefer: 'return=representation' });
      return (await res.json())[0];
    },
    async update(table, where, patch) {
      const res = await call('PATCH', `/${table}?${filters(where).join('&')}`, { body: { ...patch, updated_at: new Date().toISOString() }, prefer: 'return=representation' });
      return res.json();
    },
    async remove(table, where) {
      const res = await call('DELETE', `/${table}?${filters(where).join('&')}`, { prefer: 'return=representation' });
      return (await res.json()).length;
    },
  };
}
