import nodemailer from 'nodemailer';
import { db, getAllSettings } from './db.js';

const sseClients = new Set();

export function addSseClient(res) {
  sseClients.add(res);
  res.on('close', () => sseClients.delete(res));
}

export function broadcastEvent(eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
}

const CATEGORY_LABELS = {
  hackathon: 'Hackathon',
  competition: 'Yarışma',
  workshop: 'Atölye',
  conference: 'Konferans',
  seminar: 'Seminer',
  meetup: 'Buluşma',
};

const FORMAT_LABELS = {
  online: 'Çevrimiçi',
  in_person: 'Yüz Yüze',
  hybrid: 'Hibrit',
};

function formatDateTr(iso) {
  if (!iso) return 'Tarih yakında';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Tarih yakında';
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function logDelivery(notificationId, channel, status, detail = '') {
  db.prepare(`
    INSERT INTO notification_logs (notification_id, channel, status, detail, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(notificationId ?? null, channel, status, String(detail).slice(0, 500), new Date().toISOString());
}

export function matchesNotificationRules(event, rules) {
  if (!rules) return true;
  if (rules.maxRank && event.university_rank && event.university_rank > Number(rules.maxRank)) {
    return false;
  }
  if (Array.isArray(rules.categories) && rules.categories.length > 0) {
    if (!rules.categories.includes(event.category)) return false;
  }
  if (rules.onlyOnline && event.format !== 'online') {
    return false;
  } else if (Array.isArray(rules.formats) && rules.formats.length > 0) {
    if (!rules.formats.includes(event.format)) return false;
  }
  if (rules.onlyWatchedUniversities) {
    const uni = db.prepare('SELECT is_watched FROM universities WHERE id = ?').get(event.university_id);
    if (!uni || !uni.is_watched) return false;
  }
  if (Array.isArray(rules.keywords) && rules.keywords.length > 0) {
    const hay = `${event.title} ${event.description} ${event.university_name} ${(event.tags || []).join(' ')}`.toLowerCase();
    const matched = rules.keywords.some((kw) => kw && hay.includes(kw.toLowerCase()));
    if (!matched) return false;
  }
  return true;
}

async function sendEmailChannel(cfg, subject, events) {
  if (!cfg.host || !cfg.to) {
    return { status: 'skipped', detail: 'SMTP host veya alıcı e-posta tanımlı değil.' };
  }
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: Number(cfg.port) || 587,
    secure: Boolean(cfg.secure),
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass || '' } : undefined,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
  });

  const rowsHtml = events
    .slice(0, 10)
    .map(
      (ev) => `
      <tr>
        <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
          <div style="font-size:12px;color:#b45309;font-weight:600;">#${ev.university_rank} ${escapeHtml(ev.university_name)} · ${escapeHtml(CATEGORY_LABELS[ev.category] || ev.category)}</div>
          <div style="font-size:16px;font-weight:700;color:#111827;margin:4px 0;">
            <a href="${escapeHtml(ev.url)}" style="color:#1d4ed8;text-decoration:none;">${escapeHtml(ev.title)}</a>
          </div>
          <div style="font-size:13px;color:#4b5563;">${formatDateTr(ev.start_date)} · ${escapeHtml(FORMAT_LABELS[ev.format] || ev.format)} · ${escapeHtml(ev.location || '')}</div>
        </td>
      </tr>`
    )
    .join('');

  const html = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#f8f7f4;color:#111827;">
      <div style="background:#ffffff;border:1px solid #e7e5df;border-radius:10px;padding:24px;">
        <h2 style="margin:0 0 8px;font-size:20px;color:#111827;">UniRadar · Yeni Yazılım Etkinlikleri</h2>
        <p style="margin:0 0 16px;font-size:14px;color:#4b5563;">Dünya ilk 1000 üniversitesinden eşleşen ${events.length} etkinlik bildirimi:</p>
        <table style="width:100%;border-collapse:collapse;">${rowsHtml}</table>
        <p style="margin:16px 0 0;font-size:12px;color:#6b7280;">Bu bildirim yerel UniRadar uygulamanız tarafından otomatik olarak gönderildi.</p>
      </div>
    </div>`;

  const text = events
    .slice(0, 10)
    .map((ev) => `[#${ev.university_rank} ${ev.university_name}] ${ev.title} (${formatDateTr(ev.start_date)}) -> ${ev.url}`)
    .join('\n');

  const info = await transporter.sendMail({
    from: cfg.from || cfg.user || 'uniradar@localhost',
    to: cfg.to,
    subject,
    text,
    html,
  });
  return { status: 'sent', detail: `Message ID: ${info.messageId}` };
}

async function sendTelegramChannel(cfg, header, events) {
  if (!cfg.botToken || !cfg.chatId) {
    return { status: 'skipped', detail: 'Telegram Bot Token veya Chat ID eksik.' };
  }

  const lines = [
    `<b>${escapeHtml(header)}</b>`,
    '',
    ...events.slice(0, 8).map(
      (ev) =>
        `• <b>#${ev.university_rank} ${escapeHtml(ev.university_name)}</b> (${escapeHtml(CATEGORY_LABELS[ev.category] || ev.category)})\n` +
        `  <a href="${escapeHtml(ev.url)}">${escapeHtml(ev.title)}</a>\n` +
        `  📅 ${formatDateTr(ev.start_date)} · ${escapeHtml(FORMAT_LABELS[ev.format] || ev.format)}`
    ),
  ];
  if (events.length > 8) {
    lines.push('', `<i>+${events.length - 8} etkinlik daha yerel panelde listelendi.</i>`);
  }

  const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: cfg.chatId,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(9000),
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.description || `Telegram HTTP ${res.status}`);
  }
  return { status: 'sent', detail: `Telegram message_id: ${json.result?.message_id}` };
}

async function sendDiscordChannel(cfg, header, events) {
  if (!cfg.webhookUrl) {
    return { status: 'skipped', detail: 'Discord Webhook URL tanımlı değil.' };
  }

  const embeds = events.slice(0, 5).map((ev) => ({
    title: ev.title.slice(0, 250),
    url: ev.url,
    color: ev.category === 'hackathon' ? 0xc2410c : ev.category === 'conference' ? 0x1d4ed8 : 0x0f766e,
    description: (ev.description || '').slice(0, 240),
    fields: [
      { name: 'Üniversite', value: `#${ev.university_rank} ${ev.university_name}`, inline: true },
      { name: 'Tür', value: CATEGORY_LABELS[ev.category] || ev.category, inline: true },
      { name: 'Tarih / Format', value: `${formatDateTr(ev.start_date)} · ${FORMAT_LABELS[ev.format] || ev.format}`, inline: true },
    ],
    footer: { text: `UniRadar · ${ev.source_name || 'Otomatik Aktarım'}` },
  }));

  const res = await fetch(cfg.webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'UniRadar Etkinlik Bildirimi',
      content: `**${header}**${events.length > 5 ? ` (+${events.length - 5} etkinlik daha)` : ''}`,
      embeds,
    }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Discord HTTP ${res.status}: ${errText.slice(0, 150)}`);
  }
  return { status: 'sent', detail: `Discord webhook kabul edildi (HTTP ${res.status})` };
}

export async function dispatchNotificationsForEvents(newEvents, { forceNotify = false } = {}) {
  if (!newEvents || newEvents.length === 0) return 0;

  const { rules, channels } = getAllSettings();
  const matching = forceNotify
    ? newEvents
    : newEvents.filter((ev) => matchesNotificationRules(ev, rules));

  if (matching.length === 0) return 0;

  const nowIso = new Date().toISOString();
  const externalChannelsSent = [];
  const primaryNotifIds = [];

  // 1. In-App + SSE + Browser Push notifications (save individual alerts up to 15 newest)
  if (channels.inApp?.enabled !== false) {
    const insertNotif = db.prepare(`
      INSERT INTO notifications (
        event_id, title, body, category, university_rank, university_name,
        event_url, is_read, channels_sent, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `);

    const batchForInbox = matching.slice(0, 15);
    for (const ev of batchForInbox) {
      const catLabel = CATEGORY_LABELS[ev.category] || ev.category;
      const title = `#${ev.university_rank} ${ev.university_name} · ${catLabel}`;
      const body = `${ev.title} (${formatDateTr(ev.start_date)} · ${FORMAT_LABELS[ev.format] || ev.format})`;
      const info = insertNotif.run(
        ev.id ?? null,
        title,
        body,
        ev.category,
        ev.university_rank,
        ev.university_name,
        ev.url,
        JSON.stringify(['in_app']),
        nowIso
      );
      const notifId = Number(info.lastInsertRowid);
      primaryNotifIds.push(notifId);

      broadcastEvent('notification:new', {
        id: notifId,
        event_id: ev.id,
        title,
        body,
        category: ev.category,
        university_rank: ev.university_rank,
        university_name: ev.university_name,
        event_url: ev.url,
        created_at: nowIso,
      });
    }
    logDelivery(primaryNotifIds[0], 'in_app', 'sent', `${batchForInbox.length} yeni uygulama içi bildirim oluşturuldu.`);
  }

  const header =
    matching.length === 1
      ? `Yeni Etkinlik: #${matching[0].university_rank} ${matching[0].university_name}`
      : `${matching.length} Yeni İlk 1000 Üniversite Yazılım Etkinliği`;

  // 2. Email Channel
  if (channels.email?.enabled) {
    try {
      const r = await sendEmailChannel(channels.email, `[UniRadar] ${header}`, matching);
      logDelivery(primaryNotifIds[0], 'email', r.status, r.detail);
      if (r.status === 'sent') externalChannelsSent.push('email');
    } catch (err) {
      logDelivery(primaryNotifIds[0], 'email', 'failed', err.message);
    }
  }

  // 3. Telegram Channel
  if (channels.telegram?.enabled) {
    try {
      const r = await sendTelegramChannel(channels.telegram, header, matching);
      logDelivery(primaryNotifIds[0], 'telegram', r.status, r.detail);
      if (r.status === 'sent') externalChannelsSent.push('telegram');
    } catch (err) {
      logDelivery(primaryNotifIds[0], 'telegram', 'failed', err.message);
    }
  }

  // 4. Discord Channel
  if (channels.discord?.enabled) {
    try {
      const r = await sendDiscordChannel(channels.discord, header, matching);
      logDelivery(primaryNotifIds[0], 'discord', r.status, r.detail);
      if (r.status === 'sent') externalChannelsSent.push('discord');
    } catch (err) {
      logDelivery(primaryNotifIds[0], 'discord', 'failed', err.message);
    }
  }

  // Update channels_sent on inserted notifications if external channels succeeded
  if (externalChannelsSent.length > 0 && primaryNotifIds.length > 0) {
    const allCh = JSON.stringify(['in_app', ...externalChannelsSent]);
    const upd = db.prepare('UPDATE notifications SET channels_sent = ? WHERE id = ?');
    for (const id of primaryNotifIds) {
      upd.run(allCh, id);
    }
  }

  return matching.length;
}

export async function sendTestNotification(targetChannel = 'all', customEvent = null) {
  const { channels } = getAllSettings();
  const sampleEvent = customEvent || db.prepare('SELECT * FROM events ORDER BY university_rank ASC, start_date ASC LIMIT 1').get() || {
    id: null,
    university_rank: 3,
    university_name: 'Massachusetts Institute of Technology',
    title: 'MIT Global Software & AI Hackathon (Test Bildirimi)',
    description: 'Bu mesaj UniRadar çok kanallı bildirim sisteminizin doğru çalıştığını doğrulamak için gönderilmiştir.',
    category: 'hackathon',
    format: 'online',
    location: 'Cambridge, MA / Çevrimiçi',
    start_date: new Date(Date.now() + 7 * 86400000).toISOString(),
    url: 'https://calendar.mit.edu',
    source_name: 'UniRadar Test',
  };

  const results = {};
  const runList = targetChannel === 'all' ? ['in_app', 'email', 'telegram', 'discord'] : [targetChannel];

  for (const ch of runList) {
    if (ch === 'in_app') {
      const nowIso = new Date().toISOString();
      const title = `[Test] #${sampleEvent.university_rank} ${sampleEvent.university_name}`;
      const body = `${sampleEvent.title} · Çok kanallı bildirim sistemi aktif.`;
      const info = db.prepare(`
        INSERT INTO notifications (
          event_id, title, body, category, university_rank, university_name,
          event_url, is_read, channels_sent, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, '["in_app"]', ?)
      `).run(
        sampleEvent.id ?? null,
        title,
        body,
        sampleEvent.category,
        sampleEvent.university_rank,
        sampleEvent.university_name,
        sampleEvent.url,
        nowIso
      );
      const id = Number(info.lastInsertRowid);
      broadcastEvent('notification:new', {
        id,
        event_id: sampleEvent.id ?? null,
        title,
        body,
        category: sampleEvent.category,
        university_rank: sampleEvent.university_rank,
        university_name: sampleEvent.university_name,
        event_url: sampleEvent.url,
        created_at: nowIso,
      });
      logDelivery(id, 'in_app', 'sent', 'Test uygulama içi bildirimi gönderildi.');
      results.in_app = { status: 'sent', detail: 'Uygulama içi + tarayıcı bildirimi tetiklendi.' };
    } else if (ch === 'email') {
      if (targetChannel === 'all' && !channels.email?.enabled) {
        results.email = { status: 'skipped', detail: 'E-posta kanalı kapalı.' };
        continue;
      }
      try {
        const r = await sendEmailChannel(channels.email, '[UniRadar] Test Bildirimi', [sampleEvent]);
        logDelivery(null, 'email', r.status, `[Test] ${r.detail}`);
        results.email = r;
      } catch (err) {
        logDelivery(null, 'email', 'failed', `[Test] ${err.message}`);
        results.email = { status: 'failed', detail: err.message };
      }
    } else if (ch === 'telegram') {
      if (targetChannel === 'all' && !channels.telegram?.enabled) {
        results.telegram = { status: 'skipped', detail: 'Telegram kanalı kapalı.' };
        continue;
      }
      try {
        const r = await sendTelegramChannel(channels.telegram, 'UniRadar Test Bildirimi', [sampleEvent]);
        logDelivery(null, 'telegram', r.status, `[Test] ${r.detail}`);
        results.telegram = r;
      } catch (err) {
        logDelivery(null, 'telegram', 'failed', `[Test] ${err.message}`);
        results.telegram = { status: 'failed', detail: err.message };
      }
    } else if (ch === 'discord') {
      if (targetChannel === 'all' && !channels.discord?.enabled) {
        results.discord = { status: 'skipped', detail: 'Discord kanalı kapalı.' };
        continue;
      }
      try {
        const r = await sendDiscordChannel(channels.discord, 'UniRadar Test Bildirimi', [sampleEvent]);
        logDelivery(null, 'discord', r.status, `[Test] ${r.detail}`);
        results.discord = r;
      } catch (err) {
        logDelivery(null, 'discord', 'failed', `[Test] ${err.message}`);
        results.discord = { status: 'failed', detail: err.message };
      }
    }
  }

  return results;
}
