// Umumiy yordamchilar: rasm tanlash (brauzerda kichraytiriladi), profil to'liqligini tekshirish, avatar
import { esc, state, toast, modal } from './core.js';
import { t } from './i18n.js';
import { patch } from './api.js';
import { REGIONS } from './views/public.js';

export const avatar = (name, url, px = 40) => `<span class="avatar" style="width:${px}px;height:${px}px;font-size:${Math.round(px * .36)}px">${url ? `<img src="${esc(url)}" alt="">` : esc((name || '?').trim().slice(0, 1).toUpperCase())}</span>`;

// Fayl tanlanadi, markazdan kvadratga kesiladi va ~256px JPEG (data URL) qilinadi — alohida fayl saqlash joyi shart emas.
export function pickImage(size = 256) {
  return new Promise((resolve) => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp,image/heic'; inp.style.display = 'none'; document.body.appendChild(inp);
    inp.onchange = () => {
      const f = inp.files?.[0]; inp.remove(); if (!f) return resolve(null);
      if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 8e6) { toast(t('err.invalid_image'), 'err'); return resolve(null); }
      const img = new Image(); const url = URL.createObjectURL(f);
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = size; const s = Math.min(img.width, img.height);
        c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
        URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); toast(t('err.invalid_image'), 'err'); resolve(null); };
      img.src = url;
    };
    inp.click();
  });
}

export const profileMissing = (u = state.user) => [!u?.region && 'region', !u?.district && 'district', !u?.address && 'address'].filter(Boolean);

// Musobaqaga ariza berishdan oldin: yashash joyi to'liq bo'lsa — hech narsa so'ralmaydi; bo'lmasa — shu yerda so'raladi.
export async function ensureProfile() {
  if (!state.user) return false;
  if (!profileMissing().length) return true;
  const u = state.user;
  const r = await modal({
    title: t('profile.complete_title'),
    body: `<p class="hint">${t('profile.complete_hint')}</p>
      <div class="field"><label>${t('profile.region')}</label><select name="region"><option value="">—</option>${REGIONS.map((x) => `<option ${u.region === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
      <div class="field"><label>${t('profile.district')}</label><input class="input" name="district" maxlength="80" value="${esc(u.district || '')}" placeholder="${esc(t('profile.district_ph'))}"></div>
      <div class="field"><label>${t('profile.address')}</label><input class="input" name="address" maxlength="200" value="${esc(u.address || '')}" placeholder="${esc(t('profile.address_ph'))}"></div>`,
    actions: [{ label: t('common.cancel') }, { label: t('common.save'), cls: 'btn-primary', submit: async (d) => {
      if (!d.region || !d.district.trim() || !d.address.trim()) { toast(t('err.fill_all'), 'err'); return false; }
      try { const res = await patch('/me', { region: d.region, district: d.district.trim(), address: d.address.trim() }); state.user = res.user; return true; } catch { return false; }
    } }],
  });
  return !!r;
}
