# SportTurnir — mahalliy sport musobaqalari platformasi

Musobaqa yaratish va boshqarish, ro'yxatga olish, avtomatik jadval va reyting, hakam natijalari, bildirishnomalar, xabarlar, moderatsiya va admin panel. Telefon va kompyuterda ishlaydi, ilova sifatida o'rnatiladi (PWA) va PIN / barmoq izi / Face ID bilan qulflanadi.

Hech qanday kutubxona o'rnatish shart emas: backend faqat Node.js (≥ 20) ichki modullaridan, frontend esa build'siz oddiy JavaScript'dan iborat.

## Papkalar

| Papka | Vazifasi |
|---|---|
| `backend/src/modules/` | API: `auth`, `me`, `competitions`, `participation`, `matches`, `public`, `admin` — har biri alohida fayl |
| `backend/src/lib/` | Umumiy kutubxonalar: `tournament.js` (jadval/reyting algoritmlari), `mailer.js`, `google.js`, `crypto.js`, `http.js` |
| `backend/src/db/` | Ma'lumotlar bazasi qatlami: `postgrest.js` (Supabase), `memory.js` (lokal sinov) |
| `backend/test/` | Avtomatik testlar (`npm test`) |
| `frontend/js/views/` | Sahifalar: `public`, `auth`, `participant`, `organizer`, `referee`, `admin`, `common`, `help` |
| `frontend/i18n/` | Tarjimalar (`uz.json`, `ru.json`, `en.json`) |
| `frontend/css/app.css` | Dizayn tizimi (navy `#0B1F3A` + emerald `#10B981`) |
| `database/schema.sql` | Supabase uchun jadvallar |
| `apps-script/Code.gs` | Email yuboruvchi (Google Apps Script) |

Muammo bo'lsa kerakli papkadagi faylni o'zgartirish kifoya: masalan tashkilotchi sahifasi → `frontend/js/views/organizer.js`, hisob-kitob qoidalari → `backend/src/lib/tournament.js`.

## Lokal ishga tushirish (sinov)

```bash
npm start            # http://localhost:3000
npm test             # 20 ta avtomatik test
```
Supabase ulanmagan bo'lsa tizim xotira rejimida ishlaydi (server o'chganda ma'lumot yo'qoladi). Email ulanmagan bo'lsa OTP kodi ekranda "Test kodi" sifatida ko'rinadi (faqat `NODE_ENV=production` bo'lmaganda).

## Ishga tushirish: GitHub + Supabase + Render + Apps Script

### 1. Supabase
1. supabase.com → New project.
2. **SQL Editor** → `database/schema.sql` mazmunini joylab **Run** bosing.
3. **Project Settings → API**: `Project URL` → `SUPABASE_URL`; `service_role` kaliti → `SUPABASE_SERVICE_KEY`. (Bu kalit hech qachon brauzerga yuborilmaydi va GitHub'ga yuklanmaydi. RLS barcha jadvallarda yoqilgan, ma'lumotga faqat backend kira oladi.)

### 2. Google Apps Script (email kodlari)
1. script.google.com → New project → `apps-script/Code.gs` mazmunini joylang.
2. ⚙ Project Settings → Script properties → `SECRET` = uzun tasodifiy qator.
3. Deploy → New deployment → Web app → Execute as: **Me**, Who has access: **Anyone** → URL'ni nusxalang (`APPS_SCRIPT_URL`). Xuddi shu `SECRET` qiymati Render'da `APPS_SCRIPT_SECRET` bo'ladi.
4. Birinchi marta Gmail ruxsatini bering. Kunlik email limiti Google hisobingizga bog'liq (oddiy Gmail ≈ 100/kun).

### 3. Google bilan kirish
1. console.cloud.google.com → APIs & Services → Credentials → Create credentials → **OAuth client ID** → Web application.
2. **Authorized JavaScript origins**: `https://<sizning-render-manzilingiz>.onrender.com` (lokal sinov uchun `http://localhost:3000`).
3. Client ID'ni `GOOGLE_CLIENT_ID` ga yozing. (OAuth consent screen'ni to'ldiring.)

### 4. GitHub
```bash
git init && git add . && git commit -m "SportTurnir"
git branch -M main && git remote add origin https://github.com/<login>/<repo>.git && git push -u origin main
```
`.env` fayli `.gitignore` da — yuklanmaydi.

### 5. Render
New → Web Service → GitHub repo'ni tanlang (yoki `render.yaml` orqali Blueprint). Build command: bo'sh/`echo ok`, Start command: `npm start`. Environment:
`NODE_ENV=production`, `JWT_SECRET` (≥ 32 belgi), `APP_URL` (Render manzili), `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `APPS_SCRIPT_URL`, `APPS_SCRIPT_SECRET`, `GOOGLE_CLIENT_ID`, `ADMIN_EMAIL`.

`ADMIN_EMAIL` bilan ro'yxatdan o'tib emailni tasdiqlagan foydalanuvchi **Super Admin** bo'ladi. Moderator/Super Adminni ro'yxatdan o'tish orqali olib bo'lmaydi — faqat Super Admin panelidan tayinlanadi.

Bepul Render rejasi 15 daqiqa faolsizlikdan keyin "uxlaydi" — birinchi so'rov sekin bo'lishi mumkin.

## Ilova sifatida o'rnatish va qulf
Chrome/Edge: manzil satridagi o'rnatish belgisi yoki saytdagi «Ilovani o'rnatish». iPhone: Safari → Ulashish → Bosh ekranga qo'shish. Kirgandan so'ng **Sozlamalar → Xavfsizlik → Ilova qulfi** orqali PIN (4–6 raqam) va qurilma qo'llab-quvvatlasa barmoq izi/Face ID yoqiladi.

Qulf **qurilma ichidagi himoya**: PIN PBKDF2 bilan shu qurilmada saqlanadi, serverga yuborilmaydi; 5 ta xato urinishdan so'ng qulf o'chib, hisobdan chiqiladi. U sessiya xavfsizligini (parol, cookie) almashtirmaydi.

## Xavfsizlik
Parollar scrypt bilan, OTP kodlari HMAC bilan xeshlanadi (10 daqiqa, 5 urinish, bir marta); HttpOnly cookie sessiya (serverda bekor qilish mumkin); CSRF himoyasi; tezlik cheklovlari; hisob bloklanishi; barcha muhim amallar audit jurnaliga yoziladi; boshqa foydalanuvchi ma'lumotlariga kirish (IDOR) serverda tekshiriladi.

## Hozircha ULANMAGAN yoki yo'q narsalar (ochiq aytamiz)
- **Onlayn to'lov** (Click/Payme/Uzum va b.) ulanmagan. Pullik musobaqada to'lovni tashkilotchi qo'lda tasdiqlaydi (audit jurnali bilan); to'lov hech qachon "avtomatik muvaffaqiyatli" ko'rsatilmaydi.
- **Elektron imzo** va shartnoma/oferta moduli yo'q; huquqiy matnlar (shartlar, maxfiylik) — namunaviy loyiha, ishga tushirishdan oldin yurist ko'rib chiqishi shart.
- **Web Push / SMS** yo'q (ilova ichi bildirishnomalari va email kodlari bor).
- **Fayl yuklash** yo'q: banner/avatar uchun `https` havola kiritiladi.
- **Video qo'llanmalar** tayyor emas (matnli qo'llanma va FAQ bor).
- Maydonlar bazasi bo'sh: tashkilotchilar o'zlari qo'shadi (soxta ma'lumot kiritilmagan). Xarita — OpenStreetMap (Leaflet), internet kerak.
- Ikki bosqichli autentifikatsiya (2FA) keyingi versiyada.
- Google bilan kirish va email yuborish haqiqiy kalitlar ulangandan keyin sinab ko'riladi.

## Master Prompt qayta ishlash: nima qo'shildi (2-bosqich)

- **Bosh hakam (`chief_referee`) roli**: o'z-o'zidan ro'yxatdan o'tmaydi — Super Admin rolni beradi, tashkilotchi musobaqaga tayinlaydi. Bosh hakam juftliklar va jadvalni ko'rib chiqadi/tasdiqlaydi, natijani tasdiqlaydi yoki qaytaradi, tortish va diskvalifikatsiyani rasmiylashtiradi, e'tirozlarni hal qiladi. Bosh hakam tayinlanmagan bo'lsa, tasdiqlovchi — tashkilotchi (bu auditda alohida belgilanadi).
- **Jadval qoralama → tasdiqlangan**: yaratilgan o'yinlar tasdiqlanguncha ishtirokchilarga va ommaga ko'rinmaydi. Tasdiqlangan jadvalni o'zgartirish faqat sabab bilan va faqat bosh hakam tomonidan; barcha o'zgarishlar auditda.
- **Formatlar**: liga, pley-off (BYE, 3-o'rin), double elimination (GF2 shartli), Shveytsar (Dutch-uslub, takror uchrashuvsiz, BYE), guruh+pley-off, seriyalar (yo'laklar, finalga saralash), hakamlar bahosi.
- **Vazn toifalari** (kurash/boks/dzyudo...) — har toifa uchun alohida setka, tortish bosh hakamda.
- **Manfaatlar to'qnashuvi va hakam bandligi**: hakam o'z jamoasi/o'quvchisi o'yiniga qo'yilmaydi; bir vaqtda ikki o'yinga yoki boshqa musobaqadagi band vaqtga qo'yilmaydi.
- **Texnik mag'lubiyat, diskvalifikatsiya, chiqib ketish**: natija raqibga sportning texnik hisobi bilan yoziladi, keyingi o'yinlar avtomatik yangilanadi.
- **Testlar**: `npm test` — 52 ta test (algoritmlar + haqiqiy HTTP API orqali butun oqim). Brauzerda Playwright bilan bosh hakam, tashkilotchi va ommaviy sahifalar mobil (390px) va desktopda tekshirilgan.

### Halollik bo'yicha eslatmalar (muhim)

- **Sport qoidalari manbalari tasdiqlanmagan.** `backend/src/lib/sportRules.js`dagi har bir profilda federatsiya hujjati nomi ko'rsatilgan, lekin **versiya va sana ataylab bo'sh** va `verified:false`. Ularni bosh hakam rasmiy hujjatdan tekshirib, musobaqa nizomida (7-qadam) kiritishi kerak; kiritilmaguncha sahifada «tasdiqlanmagan» ogohlantirishi ko'rinadi. Qoidalar to'qib chiqarilmagan; noma'lum joyda shunday deyiladi.
- Gimnastika baholash FIG qoidalarini to'liq takrorlamaydi (eng baland/past bahoni tashlab, qiyinlik qo'shib, jarimani ayirish).
- Disqualifikatsiya qilingan ishtirokchilar jadvalning oxiriga ko'chirilmaydi (ochkolari saqlanadi, holati belgilanadi) — keyingi ish.
- Ikki ishtirokchili double elimination uchun chempionni aniqlash alohida qayd etilmagan holat.
- To'lov faqat qo'lda tasdiqlanadi va auditga yoziladi; onlayn to'lov ulanmagan. Huquqiy matnlar — namuna (yurist ko'rib chiqishi shart).
