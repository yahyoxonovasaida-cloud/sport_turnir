import { t, tr } from './i18n.js';
import { toast, state } from './core.js';
import { BUILD } from './version.js';
import { showUpdateRequired } from './pwa.js';

export class ApiError extends Error {
  constructor(status, code, data) { super(code); this.status = status; this.code = code; this.data = data; }
  get text() { return tr('err.' + this.code, t('err.generic'), this.data || {}); }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export async function api(method, path, body, { silent = false } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method, credentials: 'same-origin',
      headers: { 'X-Requested-With': 'sportturnir', 'X-Client-Build': BUILD, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new ApiError(0, 'network', {});
    if (!silent) toast(t('err.network'), 'err');
    throw err;
  }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json().catch(() => ({})) : {};
  if (res.status === 426) { showUpdateRequired(); throw new ApiError(426, 'update_required', data); }
  if (!res.ok) {
    const err = new ApiError(res.status, data.error || 'generic', data);
    if (res.status === 401 && state.user) onUnauthorized();
    if (!silent) toast(err.text, 'err');
    throw err;
  }
  return data;
}
export const get = (p, o) => api('GET', p, undefined, o);
export const post = (p, b = {}, o) => api('POST', p, b, o);
export const patch = (p, b = {}, o) => api('PATCH', p, b, o);
export const del = (p, o) => api('DELETE', p, undefined, o);
