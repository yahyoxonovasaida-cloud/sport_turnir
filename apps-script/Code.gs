/**
 * SPORTTURNIR — Email yuborish xizmati (Google Apps Script Web App)
 *
 * Backend (Render) shu skriptga POST so'rov yuboradi, skript esa MailApp orqali
 * foydalanuvchiga OTP kodli xat jo'natadi.
 *
 * O'RNATISH (README.md da rasmli qadamlar bor):
 * 1. https://script.google.com → Yangi loyiha → shu kodni joylang.
 * 2. Loyiha sozlamalari (⚙) → "Script properties" → Property: SECRET, Value: uzun tasodifiy qator.
 *    (Xuddi shu qiymatni Render'da APPS_SCRIPT_SECRET sifatida kiriting.)
 * 3. Deploy → New deployment → Type: Web app
 *      Execute as: Me
 *      Who has access: Anyone
 *    Chiqqan "Web app URL" ni Render'da APPS_SCRIPT_URL sifatida kiriting.
 * 4. Birinchi marta ruxsat so'raladi (Gmail orqali xat yuborish) — Allow bosing.
 *
 * Kod o'zgartirilsa: Deploy → Manage deployments → Edit → New version.
 */

// Qulay variant: Script properties o'rniga shu yerga ham yozish mumkin (Render'dagi APPS_SCRIPT_SECRET bilan BIR XIL bo'lsin).
// Bo'sh qoldirilsa, Script properties'dagi SECRET ishlatiladi. Boshqa odamning secretini ISHLATMANG — o'zingiz yarating.
var SECRET_CONST = '';
var SENDER_NAME = 'SportTurnir';
var MAX_PER_RECIPIENT_PER_HOUR = 6;

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('SECRET') || SECRET_CONST;
    if (!secret || body.secret !== secret) return json_({ ok: false, error: 'unauthorized' });

    var to = String(body.to || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return json_({ ok: false, error: 'invalid_recipient' });
    var subject = String(body.subject || '').slice(0, 200);
    if (!subject) return json_({ ok: false, error: 'invalid_subject' });

    // Bitta manzilga soatiga yuborish chegarasi (spamdan himoya)
    var cache = CacheService.getScriptCache();
    var key = 'rl_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, to));
    var count = Number(cache.get(key) || 0);
    if (count >= MAX_PER_RECIPIENT_PER_HOUR) return json_({ ok: false, error: 'recipient_rate_limited' });
    cache.put(key, String(count + 1), 3600);

    if (MailApp.getRemainingDailyQuota() < 1) return json_({ ok: false, error: 'daily_quota_exceeded' });

    MailApp.sendEmail({
      to: to,
      subject: subject,
      body: String(body.text || ''),
      htmlBody: String(body.html || ''),
      name: SENDER_NAME
    });
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: 'exception' });
  }
}

// Brauzerda URL ochilganda xizmat ishlayotganini ko'rsatadi (maxfiy ma'lumotsiz)
function doGet() {
  return json_({ ok: true, service: 'sportturnir-mailer' });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Qo'lda sinash: Apps Script muharririda "testSend" ni tanlab Run bosing (o'z emailingizni yozing).
function testSend() {
  MailApp.sendEmail({ to: Session.getActiveUser().getEmail(), subject: 'SportTurnir test', body: 'Email xizmati ishlayapti.' });
}
