// Kichik History API router
const routes = [];
let notFoundHandler = () => {};
let beforeEach = async () => true;
let current = null;

export function addRoute(pattern, handler, meta = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-zA-Z_]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ re, keys, handler, meta, pattern });
}
export const setNotFound = (fn) => { notFoundHandler = fn; };
export const setGuard = (fn) => { beforeEach = fn; };
export const currentPath = () => location.pathname;

export function navigate(path, { replace = false } = {}) {
  if (path === location.pathname + location.search) return render();
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  return render();
}

export async function render() {
  const url = new URL(location.href);
  const path = url.pathname.replace(/\/$/, '') || '/';
  let found = null;
  for (const r of routes) { const m = r.re.exec(path); if (m) { found = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) }; break; } }
  const query = Object.fromEntries(url.searchParams);
  const token = Symbol(); current = token;
  const ctx = { path, params: found?.params || {}, query, meta: found?.r.meta || {} };
  const ok = await beforeEach(ctx);
  if (!ok || current !== token) return;
  window.scrollTo(0, 0);
  try { await (found ? found.r.handler(ctx) : notFoundHandler(ctx)); }
  catch (e) { console.error(e); }
}

export function startRouter() {
  window.addEventListener('popstate', render);
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-link]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
    const href = a.getAttribute('href');
    if (!href || href.startsWith('http') || href.startsWith('#')) return;
    e.preventDefault(); navigate(href);
  });
  return render();
}
