// Ilova "build" belgisi: frontend fayllari mazmunidan olingan hash. Yangi deploy bo'lsa o'zgaradi.
// Brauzer o'z build'ini X-Client-Build sarlavhasida yuboradi; farq qilsa server 426 (update_required) qaytaradi.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

function walk(dir, out = []) {
  for (const n of readdirSync(dir).sort()) {
    const f = path.join(dir, n);
    if (statSync(f).isDirectory()) walk(f, out); else out.push(f);
  }
  return out;
}

export function computeBuild(frontendDir) {
  const h = createHash('sha1');
  try { for (const f of walk(frontendDir)) { h.update(path.relative(frontendDir, f)); h.update(readFileSync(f)); } } catch { h.update(String(Date.now())); }
  return h.digest('hex').slice(0, 12);
}
