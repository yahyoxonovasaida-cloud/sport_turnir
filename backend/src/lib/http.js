import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { computeBuild } from './build.js';

export let BUILD = '0';

export class HttpError extends Error {
  constructor(status, code, extra) { super(code); this.status = status; this.code = code; this.extra = extra; }
}
export const bad = (code = 'bad_request', extra) => new HttpError(400, code, extra);
export const unauthorized = (code = 'unauthorized') => new HttpError(401, code);
export const forbidden = (code = 'forbidden') => new HttpError(403, code);
export const notFound = (code = 'not_found') => new HttpError(404, code);
export const conflict = (code = 'conflict', extra) => new HttpError(409, code, extra);

const routes = [];
export function route(method, pattern, ...handlers) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-zA-Z_]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ method, re, keys, handlers });
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function setCookie(res, name, value, { maxAge, httpOnly = true } = {}) {
  const attrs = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'SameSite=Lax'];
  if (httpOnly) attrs.push('HttpOnly');
  if (config.isProd) attrs.push('Secure');
  if (maxAge !== undefined) attrs.push(`Max-Age=${maxAge}`);
  const prev = res.getHeader('Set-Cookie') || [];
  res.setHeader('Set-Cookie', [].concat(prev, attrs.join('; ')));
}

async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 1_000_000) throw new HttpError(413, 'payload_too_large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw bad('invalid_json'); }
}

export function send(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), publickey-credentials-get=(self), publickey-credentials-create=(self)',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' https://accounts.google.com https://cdnjs.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com https://cdnjs.cloudflare.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://accounts.google.com",
    "frame-src https://accounts.google.com",
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
  ...(config.isProd ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
};

async function serveStatic(req, res, frontendDir) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.includes('..')) { res.writeHead(400); return res.end(); }
  if (p === '/js/version.js') { res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store', ...SECURITY_HEADERS }); return res.end(`export const BUILD = '${BUILD}';\n`); }
  let file = path.join(frontendDir, p);
  let st = await stat(file).catch(() => null);
  if (st?.isDirectory()) { file = path.join(file, 'index.html'); st = await stat(file).catch(() => null); }
  if (!st) {
    if (path.extname(p)) { res.writeHead(404, SECURITY_HEADERS); return res.end('Not found'); }
    file = path.join(frontendDir, 'index.html'); // SPA fallback
  }
  const ext = path.extname(file);
  const revalidate = ['.html', '.webmanifest', '.js', '.css', '.json'].includes(ext);
  const data = await readFile(file);
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': revalidate ? 'no-cache' : 'public, max-age=3600', ...SECURITY_HEADERS };
  if (revalidate) {
    const etag = '"' + createHash('sha1').update(data).digest('hex').slice(0, 16) + '"';
    headers.ETag = etag;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  }
  res.writeHead(200, headers);
  res.end(data);
}

export function createServer({ frontendDir }) {
  BUILD = computeBuild(frontendDir);
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); return res.end(); }
        return await serveStatic(req, res, frontendDir);
      }
      const ctx = {
        req, res, url, query: Object.fromEntries(url.searchParams), params: {}, user: null, session: null,
        ip: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim(),
        cookies: parseCookies(req.headers.cookie),
        body: {},
      };
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
      res.setHeader('X-App-Build', BUILD);
      const cb = req.headers['x-client-build'];
      if (cb && cb !== BUILD && url.pathname !== '/api/version') throw new HttpError(426, 'update_required', { build: BUILD });
      const pathname = url.pathname.replace(/^\/api/, '') || '/';
      let matched = null;
      let pathMatched = false;
      for (const r of routes) {
        const m = r.re.exec(pathname);
        if (!m) continue;
        pathMatched = true;
        if (r.method !== req.method) continue;
        matched = { r, m }; break;
      }
      if (!matched) throw pathMatched ? new HttpError(405, 'method_not_allowed') : notFound('route_not_found');
      matched.r.keys.forEach((k, i) => { ctx.params[k] = decodeURIComponent(matched.m[i + 1]); });
      if (!['GET', 'HEAD'].includes(req.method)) {
        // CSRF: faqat JSON va maxsus sarlavha bilan (SameSite=Lax cookie bilan birga)
        if (req.headers['x-requested-with'] !== 'sportturnir') throw forbidden('csrf');
        ctx.body = await readBody(req);
      }
      for (const h of matched.r.handlers) {
        const out = await h(ctx);
        if (res.writableEnded) return;
        if (out !== undefined) {
          if (out && out.__raw) { res.writeHead(200, { 'Content-Type': out.type, 'Content-Disposition': out.disposition || 'inline', 'Cache-Control': 'no-store' }); return res.end(out.body); }
          return send(res, 200, out);
        }
      }
      if (!res.writableEnded) send(res, 204, {});
    } catch (err) {
      if (err instanceof HttpError) return send(res, err.status, { error: err.code, ...(err.extra || {}) });
      console.error('[error]', req.method, req.url, err);
      const m = String(err?.message || '');
      if (/42501|permission denied/i.test(m)) return send(res, 500, { error: 'db_permission' });
      if (/PGRST205|42P01|schema cache|does not exist/i.test(m)) return send(res, 500, { error: 'db_schema' });
      if (/PGRST301|JWT|401|Invalid API key/i.test(m)) return send(res, 500, { error: 'db_auth' });
      send(res, 500, { error: 'server_error' });
    }
  });
}
