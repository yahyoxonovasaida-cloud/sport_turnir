import path from 'node:path';
import { config } from './config.js';
import { createServer } from './lib/http.js';
import { bootstrap } from './db/index.js';
import './modules/public.js';
import './modules/auth.js';
import './modules/me.js';
import './modules/competitions.js';
import './modules/participation.js';
import './modules/matches.js';
import './modules/schedule.js';
import './modules/chief.js';
import './modules/admin.js';
import { autoDemo } from './modules/demo.js';

export async function start({ port = config.port, quiet = false, demo = false } = {}) {
  await bootstrap();
  const server = createServer({ frontendDir: path.join(config.root, 'frontend') });
  await new Promise((resolve) => server.listen(port, '0.0.0.0', resolve));
  config.runtimePort = server.address().port;
  if (!quiet) console.log(`SPORTTURNIR ishga tushdi: http://localhost:${server.address().port}`);
  if (demo) autoDemo().then((r) => { if (r && !quiet) console.log('[demo] avtomatik yuklandi:', r.report, r.warnings.length ? r.warnings : ''); }).catch((e) => console.error('[demo] avtomatik yuklash xatosi:', e.message));
  return server;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('server.js')) {
  start({ demo: true }).catch((e) => { console.error(e); process.exit(1); });
}
