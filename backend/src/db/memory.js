// Xotiradagi baza: lokal ishlab chiqish va testlar uchun. Supabase sozlanmagan bo'lsa ishlatiladi.
import { uuid } from '../lib/crypto.js';

const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));

export function matches(row, where = {}) {
  for (const [k, cond] of Object.entries(where)) {
    const v = row[k];
    if (cond !== null && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('in' in cond && !cond.in.includes(v)) return false;
      if ('neq' in cond && v === cond.neq) return false;
      if ('gte' in cond && !(v >= cond.gte)) return false;
      if ('lte' in cond && !(v <= cond.lte)) return false;
      if ('gt' in cond && !(v > cond.gt)) return false;
      if ('lt' in cond && !(v < cond.lt)) return false;
      if ('like' in cond && !String(v ?? '').toLowerCase().includes(String(cond.like).toLowerCase())) return false;
      if ('isnull' in cond && (v === null || v === undefined) !== cond.isnull) return false;
    } else if ((v ?? null) !== (cond ?? null)) return false;
  }
  return true;
}

export function createMemoryDb() {
  const tables = new Map();
  const t = (name) => { if (!tables.has(name)) tables.set(name, []); return tables.get(name); };
  return {
    mode: 'memory',
    async select(table, { where = {}, order, limit, offset = 0 } = {}) {
      let rows = t(table).filter((r) => matches(r, where));
      if (order) {
        const [col, dir = 'asc'] = order;
        rows = [...rows].sort((a, b) => {
          const x = a[col], y = b[col];
          if (x === y) return 0;
          if (x === null || x === undefined) return 1;
          if (y === null || y === undefined) return -1;
          return (x > y ? 1 : -1) * (dir === 'desc' ? -1 : 1);
        });
      }
      rows = rows.slice(offset, limit ? offset + limit : undefined);
      return clone(rows);
    },
    async one(table, where) { return (await this.select(table, { where, limit: 1 }))[0] || null; },
    async count(table, where = {}) { return t(table).filter((r) => matches(r, where)).length; },
    async insert(table, row) {
      const now = new Date().toISOString();
      const rec = { id: uuid(), created_at: now, updated_at: now, ...clone(row) };
      const unique = { users: ['email'], teams: ['invite_code'], sports: ['code'] }[table] || [];
      for (const col of unique) {
        if (rec[col] != null && t(table).some((r) => r[col] === rec[col])) {
          const err = new Error(`duplicate ${col}`); err.code = 'DUPLICATE'; throw err;
        }
      }
      if (table === 'team_members' && t(table).some((r) => r.team_id === rec.team_id && r.user_id === rec.user_id)) {
        const err = new Error('duplicate'); err.code = 'DUPLICATE'; throw err;
      }
      if (table === 'applications' && t(table).some((r) => r.competition_id === rec.competition_id && r.applicant_id === rec.applicant_id && !['cancelled', 'rejected'].includes(r.status))) {
        const err = new Error('duplicate'); err.code = 'DUPLICATE'; throw err;
      }
      t(table).push(rec);
      return clone(rec);
    },
    async update(table, where, patch) {
      const out = [];
      for (const r of t(table)) if (matches(r, where)) { Object.assign(r, clone(patch), { updated_at: new Date().toISOString() }); out.push(clone(r)); }
      return out;
    },
    async remove(table, where) {
      const arr = t(table); const keep = arr.filter((r) => !matches(r, where));
      const n = arr.length - keep.length; tables.set(table, keep); return n;
    },
  };
}
