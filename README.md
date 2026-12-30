# UniRadar — Dünya İlk 1000 Üniversite Yazılım Etkinlikleri & Hackathon Radarı

Dünyanın ilk 1000 üniversitesinin (CWUR Dünya Sıralaması + HipoLabs resmi alan adları dizini) düzenlediği **hackathon, atölye, yazılım yarışması, konferans ve CS seminerlerini** otomatik olarak toplayan ve **çok kanallı (kombinasyon)** bildirim gönderen yerel web uygulaması.

## Özellikler

- **Gerçek İlk 1000 Üniversite Dizini (`data/top1000-universities.json` + SQLite):** 1'den 1000'e kadar dünya üniversiteleri (Türkiye'den ODTÜ, İTÜ, Boğaziçi, Bilkent, Hacettepe, İstanbul Üni vb. dahil) sıralama, ülke ve alan adı bilgileriyle yerel SQLite veritabanında tutulur.
- **Otomatik Veri Aktarımı (`node-cron` + Canlı Kaynaklar):**
  - **MLH 2027** üniversite hackathonları
  - **Devpost** açık ve yaklaşan hackathonlar (İlk 1000 üniversite eşleştirme motoru ile)
  - **MIT, Stanford, Carnegie Mellon (CMU), Cornell, UC Berkeley EECS, Cambridge CS, Waterloo CS, UT Austin, Duke, UNC** resmi etkinlik takvimleri (sadece yazılım / CS / AI / hackathon etkinlikleri filtrelenerek)
  - **WikiCFP** Bilgisayar Bilimleri, Yapay Zeka ve Yazılım Mühendisliği konferans çağrıları
  - **Hack Club** yaklaşan hackathonlar
  - **Özel Üniversite RSS/Atom Ekleme:** İstediğiniz herhangi bir üniversite bölümünün RSS akışını arayüzden ekleyip otomatik senkronize edebilirsiniz.
- **Kombinasyon Bildirim Sistemi:**
  1. **Uygulama İçi + Tarayıcı Push (Web Notifications API + SSE anlık akış)**
  2. **E-posta (SMTP / Nodemailer)**
  3. **Telegram Bot API**
  4. **Discord Webhook (Zengin Embed kartları)**
- **Akıllı Filtreleme & Takvim Dışa Aktarma:** Sıralama eşiği (İlk 50 / 100 / 250 / 500 / 1000), kategori, çevrimiçi/yüz yüze format, ülke, anahtar kelime, yıldızlı üniversite takibi ve tek tık `.ics` takvim indirimi.

## Kurulum ve Çalıştırma

Node.js **22+** gereklidir (`node:sqlite` yerleşik kullanıldığı için ek native derleme gerekmez).

```bash
npm install
npm start
```

Uygulama varsayılan olarak `http://localhost:3456` adresinde başlar ve açılışta canlı kaynaklardan ilk otomatik veri aktarımını başlatır.

Farklı bir port kullanmak için:

```bash
PORT=4000 npm start
```

İlk 1000 üniversite listesini yeniden çekmek isterseniz:

```bash
npm run refresh-universities
```
