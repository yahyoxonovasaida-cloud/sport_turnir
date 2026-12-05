import { config } from '../config.js';
import { createMemoryDb } from './memory.js';
import { createPostgrestDb } from './postgrest.js';
import { SPORTS_SEED } from './seed.js';

export let db = (config.supabaseUrl && config.supabaseKey)
  ? createPostgrestDb({ url: config.supabaseUrl, key: config.supabaseKey })
  : createMemoryDb();

// Testlar uchun bazani almashtirish
export function setDb(next) { db = next; }

// Xotira rejimida sport turlarini avtomatik yuklaydi. Supabase'da database/schema.sql bajariladi.
export async function bootstrap() {
  if (db.mode === 'memory') {
    for (const s of SPORTS_SEED) await db.insert('sports', s);
    console.warn('[db] SUPABASE sozlanmagan — XOTIRA rejimi (ma\'lumotlar server o\'chganda yo\'qoladi).');
  }
}
