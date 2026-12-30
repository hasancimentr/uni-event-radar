# UniRadar — Dünya İlk 1000 Üniversite Yazılım Etkinlikleri & Hackathon Radarı

🌐 **Canlı Web Sitesi:** https://hasancimentr.github.io/uni-event-radar/

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/hasancimentr/uni-event-radar)

Dünyanın ilk 1000 üniversitesinin (CWUR Dünya Sıralaması + HipoLabs resmi alan adları dizini) düzenlediği **hackathon, atölye, yazılım yarışması, konferans ve CS seminerlerini** otomatik olarak toplayan ve **çok kanallı (kombinasyon)** bildirim gönderen web uygulaması.

## Özellikler

- **Gerçek İlk 1000 Üniversite Dizini (`data/top1000-universities.json` + SQLite):** 1'den 1000'e kadar dünya üniversiteleri (Türkiye'den ODTÜ, İTÜ, Boğaziçi, Bilkent, Hacettepe, İstanbul Üni vb. dahil) sıralama, ülke ve alan adı bilgileriyle tutulur.
- **Otomatik Veri Aktarımı (`node-cron` + 14 Canlı Kaynak):**
  - **MLH 2027** üniversite hackathonları
  - **Devpost** açık ve yaklaşan hackathonlar (İlk 1000 üniversite eşleştirme motoru ile)
  - **MIT, Stanford, Carnegie Mellon (CMU), Cornell, UC Berkeley EECS, Cambridge CS, Waterloo CS, UT Austin, Duke, UNC** resmi etkinlik takvimleri
  - **WikiCFP** Bilgisayar Bilimleri, Yapay Zeka ve Yazılım Mühendisliği konferans çağrıları
  - **Hack Club** yaklaşan hackathonlar
  - **Özel Üniversite RSS/Atom Ekleme:** İstediğiniz herhangi bir üniversite bölümünün RSS akışını arayüzden ekleyebilirsiniz.
- **Kombinasyon Bildirim Sistemi:**
  1. **Uygulama İçi + Tarayıcı Push (Web Notifications API + SSE)**
  2. **E-posta (SMTP / Nodemailer)**
  3. **Telegram Bot API**
  4. **Discord Webhook (Zengin Embed kartları)**

## Canlı Yayınlama Seçenekleri

1. **GitHub Pages (Ücretsiz, Anında Açık):** `https://hasancimentr.github.io/uni-event-radar/` üzerinden doğrudan yayında (`docs/` klasörü).
2. **Tek Tıkla Render (Tam Node.js + SMTP + Cron Sunucu):** Yukarıdaki **Deploy to Render** butonuna tıklayarak `render.yaml` ile otomatik yayınlayabilirsiniz.
3. **Railway / Docker:** `Dockerfile` ve `railway.json` hazırdır.

## Yerel Kurulum ve Çalıştırma

Node.js **22+** gereklidir:

```bash
npm install
npm start
```

Statik siteyi yeniden üretmek için:

```bash
npm run sync:static
```
