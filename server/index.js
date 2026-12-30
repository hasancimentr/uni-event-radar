import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, initDatabase, getAllSettings, updateSetting, getSetting } from './db.js';
import { ensureUniversitiesLoaded, findUniversityByName } from './universityMatcher.js';
import { runFullSync, configureScheduler, isSyncRunning } from './sources/index.js';
import { addSseClient, sendTestNotification } from './notifier.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = Number(process.env.PORT) || 3456;

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(PUBLIC_DIR));

// Cloud health check endpoint
app.get('/healthz', (req, res) => {
  res.json({ ok: true, status: 'healthy', time: new Date().toISOString() });
});

// SSE real-time stream for live sync progress & instant notifications
app.get('/api/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, syncRunning: isSyncRunning() })}\n\n`);
  addSseClient(res);
});

// Dashboard stats
app.get('/api/stats', (req, res) => {
  const totalUniversities = db.prepare('SELECT COUNT(*) AS cnt FROM universities').get().cnt;
  const watchedUniversities = db.prepare('SELECT COUNT(*) AS cnt FROM universities WHERE is_watched = 1').get().cnt;
  const totalEvents = db.prepare('SELECT COUNT(*) AS cnt FROM events').get().cnt;
  const hackathonCount = db.prepare("SELECT COUNT(*) AS cnt FROM events WHERE category = 'hackathon'").get().cnt;
  const onlineCount = db.prepare("SELECT COUNT(*) AS cnt FROM events WHERE format IN ('online', 'hybrid')").get().cnt;
  const bookmarkedCount = db.prepare('SELECT COUNT(*) AS cnt FROM events WHERE is_bookmarked = 1').get().cnt;
  const coveredUniversities = db.prepare('SELECT COUNT(DISTINCT university_id) AS cnt FROM events WHERE university_id IS NOT NULL').get().cnt;
  const unreadNotifications = db.prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE is_read = 0').get().cnt;
  const activeSources = db.prepare('SELECT COUNT(*) AS cnt FROM sources WHERE enabled = 1').get().cnt;
  const lastSync = db.prepare('SELECT * FROM sync_logs ORDER BY id DESC LIMIT 1').get() || null;

  const settings = getAllSettings();
  const activeChannels = [];
  if (settings.channels.inApp?.enabled !== false) activeChannels.push('in_app');
  if (settings.channels.email?.enabled) activeChannels.push('email');
  if (settings.channels.telegram?.enabled) activeChannels.push('telegram');
  if (settings.channels.discord?.enabled) activeChannels.push('discord');

  const categoryBreakdown = db
    .prepare('SELECT category, COUNT(*) AS count FROM events GROUP BY category ORDER BY count DESC')
    .all();

  res.json({
    totalUniversities,
    watchedUniversities,
    totalEvents,
    hackathonCount,
    onlineCount,
    bookmarkedCount,
    coveredUniversities,
    unreadNotifications,
    activeSources,
    activeChannels,
    syncRunning: isSyncRunning(),
    syncConfig: settings.sync,
    lastSync,
    categoryBreakdown,
  });
});

// Query events with rich filters
app.get('/api/events', (req, res) => {
  const {
    q = '',
    category = 'all',
    format = 'all',
    maxRank = '1000',
    country = 'all',
    sourceId = 'all',
    universityId = '',
    bookmarked = 'false',
    watchedOnly = 'false',
    sort = 'soonest',
    page = '1',
    limit = '24',
  } = req.query;

  const where = [];
  const params = [];

  if (q && String(q).trim()) {
    const like = `%${String(q).trim()}%`;
    where.push('(e.title LIKE ? OR e.description LIKE ? OR e.university_name LIKE ? OR e.tags LIKE ? OR e.location LIKE ?)');
    params.push(like, like, like, like, like);
  }
  if (category && category !== 'all') {
    where.push('e.category = ?');
    params.push(category);
  }
  if (format && format !== 'all') {
    where.push('e.format = ?');
    params.push(format);
  }
  const rankLimit = Number(maxRank);
  if (rankLimit > 0 && rankLimit < 1000) {
    where.push('e.university_rank <= ?');
    params.push(rankLimit);
  }
  if (country && country !== 'all') {
    where.push('e.country_code = ?');
    params.push(country);
  }
  if (sourceId && sourceId !== 'all') {
    where.push('e.source_id = ?');
    params.push(sourceId);
  }
  if (universityId && Number(universityId) > 0) {
    where.push('e.university_id = ?');
    params.push(Number(universityId));
  }
  if (bookmarked === 'true') {
    where.push('e.is_bookmarked = 1');
  }
  if (watchedOnly === 'true') {
    where.push('u.is_watched = 1');
  }

  const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const pageNum = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(60, Math.max(6, Number(limit) || 24));
  const offset = (pageNum - 1) * pageSize;

  let orderBy = `CASE WHEN e.start_date IS NULL THEN 1 ELSE 0 END ASC, e.start_date ASC, e.university_rank ASC`;
  if (sort === 'rank') {
    orderBy = `e.university_rank ASC, CASE WHEN e.start_date IS NULL THEN 1 ELSE 0 END ASC, e.start_date ASC`;
  } else if (sort === 'newest') {
    orderBy = `e.discovered_at DESC, e.university_rank ASC`;
  }

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM events e LEFT JOIN universities u ON u.id = e.university_id ${whereClause}`)
    .get(...params);

  const rows = db
    .prepare(`
      SELECT e.*, u.country_name, u.homepage_url AS university_homepage, u.is_watched AS university_watched
      FROM events e
      LEFT JOIN universities u ON u.id = e.university_id
      ${whereClause}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset);

  const items = rows.map((r) => ({
    ...r,
    tags: JSON.parse(r.tags || '[]'),
    is_bookmarked: Boolean(r.is_bookmarked),
    university_watched: Boolean(r.university_watched),
  }));

  res.json({
    total: totalRow.cnt,
    page: pageNum,
    limit: pageSize,
    totalPages: Math.max(1, Math.ceil(totalRow.cnt / pageSize)),
    items,
  });
});

// Toggle event bookmark
app.post('/api/events/:id/bookmark', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT id, is_bookmarked FROM events WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Etkinlik bulunamadı' });
  const next = row.is_bookmarked ? 0 : 1;
  db.prepare('UPDATE events SET is_bookmarked = ? WHERE id = ?').run(next, id);
  res.json({ id, is_bookmarked: Boolean(next) });
});

// Download .ics calendar file for an event
app.get('/api/events/:id/ics', (req, res) => {
  const id = Number(req.params.id);
  const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  if (!ev) return res.status(404).send('Etkinlik bulunamadı');

  const formatIcsDate = (iso, fallbackOffsetHours = 0) => {
    const d = iso ? new Date(iso) : new Date(Date.now() + fallbackOffsetHours * 3600000);
    if (Number.isNaN(d.getTime())) return formatIcsDate(null, fallbackOffsetHours);
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  };
  const escapeIcs = (str) => String(str || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');

  const dtStart = formatIcsDate(ev.start_date, 24);
  const dtEnd = ev.end_date
    ? formatIcsDate(ev.end_date)
    : formatIcsDate(new Date((ev.start_date ? new Date(ev.start_date).getTime() : Date.now() + 86400000) + 2 * 3600000).toISOString());

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//UniRadar//Top 1000 University Software Events//TR',
    'BEGIN:VEVENT',
    `UID:uniradar-event-${ev.id}@localhost`,
    `DTSTAMP:${formatIcsDate(new Date().toISOString())}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcs(`[#${ev.university_rank} ${ev.university_name}] ${ev.title}`)}`,
    `DESCRIPTION:${escapeIcs(`${ev.description || ''}\n\nBağlantı: ${ev.url}`)}`,
    `LOCATION:${escapeIcs(ev.location || ev.university_name)}`,
    `URL:${ev.url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="uniradar-event-${ev.id}.ics"`);
  res.send(ics);
});

// Top 1000 Universities directory
app.get('/api/universities', (req, res) => {
  const {
    q = '',
    country = 'all',
    tier = 'all',
    watchedOnly = 'false',
    hasEventsOnly = 'false',
    page = '1',
    limit = '50',
  } = req.query;

  const where = [];
  const params = [];

  if (q && String(q).trim()) {
    const like = `%${String(q).trim()}%`;
    where.push('(u.name LIKE ? OR u.country_name LIKE ? OR u.domain LIKE ? OR u.alternatives LIKE ? OR u.acronyms LIKE ?)');
    params.push(like, like, like, like, like);
  }
  if (country && country !== 'all') {
    where.push('u.country_code = ?');
    params.push(country);
  }
  if (tier === 'top50') where.push('u.rank <= 50');
  else if (tier === 'top100') where.push('u.rank <= 100');
  else if (tier === 'top250') where.push('u.rank <= 250');
  else if (tier === 'top500') where.push('u.rank <= 500');

  if (watchedOnly === 'true') where.push('u.is_watched = 1');
  if (hasEventsOnly === 'true') where.push('(SELECT COUNT(*) FROM events e WHERE e.university_id = u.id) > 0');

  const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const pageNum = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(limit) || 50));
  const offset = (pageNum - 1) * pageSize;

  const total = db.prepare(`SELECT COUNT(*) AS cnt FROM universities u ${whereClause}`).get(...params).cnt;
  const rows = db
    .prepare(`
      SELECT u.*, (SELECT COUNT(*) FROM events e WHERE e.university_id = u.id) AS event_count
      FROM universities u
      ${whereClause}
      ORDER BY u.rank ASC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset);

  res.json({
    total,
    page: pageNum,
    limit: pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    items: rows.map((r) => ({
      ...r,
      acronyms: JSON.parse(r.acronyms || '[]'),
      alternatives: JSON.parse(r.alternatives || '[]'),
      is_watched: Boolean(r.is_watched),
    })),
  });
});

// Toggle watch status for a university
app.post('/api/universities/:id/watch', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT id, is_watched FROM universities WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Üniversite bulunamadı' });
  const next = row.is_watched ? 0 : 1;
  db.prepare('UPDATE universities SET is_watched = ? WHERE id = ?').run(next, id);
  res.json({ id, is_watched: Boolean(next) });
});

// Countries list for filters
app.get('/api/countries', (req, res) => {
  const rows = db
    .prepare(`
      SELECT u.country_code, u.country_name, COUNT(*) AS uni_count,
             (SELECT COUNT(*) FROM events e WHERE e.country_code = u.country_code) AS event_count
      FROM universities u
      WHERE u.country_code != ''
      GROUP BY u.country_code
      ORDER BY event_count DESC, uni_count DESC
    `)
    .all();
  res.json(rows);
});

// Notifications inbox
app.get('/api/notifications', (req, res) => {
  const limit = Math.min(100, Number(req.query.limit) || 50);
  const items = db
    .prepare('SELECT * FROM notifications ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(limit)
    .map((n) => ({
      ...n,
      is_read: Boolean(n.is_read),
      channels_sent: JSON.parse(n.channels_sent || '["in_app"]'),
    }));
  const unreadCount = db.prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE is_read = 0').get().cnt;
  res.json({ unreadCount, items });
});

app.post('/api/notifications/read-all', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run();
  res.json({ ok: true });
});

app.post('/api/notifications/:id/read', (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/notification-logs', (req, res) => {
  const logs = db.prepare('SELECT * FROM notification_logs ORDER BY id DESC LIMIT 40').all();
  res.json(logs);
});

app.post('/api/notifications/test', async (req, res) => {
  try {
    const { channel = 'all', eventId = null } = req.body || {};
    const customEvent = eventId ? db.prepare('SELECT * FROM events WHERE id = ?').get(Number(eventId)) : null;
    const results = await sendTestNotification(channel, customEvent);
    res.json({ ok: true, results });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Settings (sync schedule, alert rules, notification channels)
app.get('/api/settings', (req, res) => {
  res.json(getAllSettings());
});

app.put('/api/settings', (req, res) => {
  const { sync, rules, channels } = req.body || {};
  if (sync) {
    updateSetting('sync', { ...getSetting('sync'), ...sync });
    configureScheduler();
  }
  if (rules) {
    updateSetting('rules', { ...getSetting('rules'), ...rules });
  }
  if (channels) {
    const current = getSetting('channels');
    updateSetting('channels', {
      inApp: { ...current.inApp, ...(channels.inApp || {}) },
      email: { ...current.email, ...(channels.email || {}) },
      telegram: { ...current.telegram, ...(channels.telegram || {}) },
      discord: { ...current.discord, ...(channels.discord || {}) },
    });
  }
  res.json({ ok: true, settings: getAllSettings() });
});

// Sources management (including custom university RSS feeds)
app.get('/api/sources', (req, res) => {
  const rows = db.prepare('SELECT * FROM sources ORDER BY is_custom DESC, last_count DESC, name ASC').all();
  res.json(rows.map((r) => ({ ...r, enabled: Boolean(r.enabled), is_custom: Boolean(r.is_custom) })));
});

app.post('/api/sources', async (req, res) => {
  const { name, url, universityName = '' } = req.body || {};
  if (!name || !url) {
    return res.status(400).json({ error: 'Kaynak adı ve RSS/Atom URL gereklidir.' });
  }
  try {
    new URL(url);
  } catch {
    return res.status(400).json({ error: 'Geçerli bir URL giriniz (https://...).' });
  }

  let matchedUniHint = universityName.trim();
  if (matchedUniHint) {
    const found = findUniversityByName(matchedUniHint);
    if (found) matchedUniHint = found.name;
  }

  const id = `custom-${Date.now()}`;
  db.prepare(`
    INSERT INTO sources (id, name, type, url, university_name_hint, enabled, is_custom)
    VALUES (?, ?, 'custom_rss', ?, ?, 1, 1)
  `).run(id, name.trim(), url.trim(), matchedUniHint);

  // Immediately sync this newly added source in background
  runFullSync('manual', id).catch(() => {});
  res.status(201).json({ ok: true, id });
});

app.patch('/api/sources/:id', (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM sources WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Kaynak bulunamadı' });
  const enabled = req.body.enabled !== undefined ? (req.body.enabled ? 1 : 0) : row.enabled ? 0 : 1;
  db.prepare('UPDATE sources SET enabled = ? WHERE id = ?').run(enabled, id);
  res.json({ ok: true, id, enabled: Boolean(enabled) });
});

app.delete('/api/sources/:id', (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT is_custom FROM sources WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Kaynak bulunamadı' });
  if (!row.is_custom) return res.status(400).json({ error: 'Yerleşik kaynaklar silinemez, devre dışı bırakabilirsiniz.' });
  db.prepare('DELETE FROM sources WHERE id = ?').run(id);
  res.json({ ok: true });
});

// Sync logs & manual trigger
app.get('/api/sync/logs', (req, res) => {
  const logs = db.prepare('SELECT * FROM sync_logs ORDER BY id DESC LIMIT 25').all();
  res.json(logs);
});

app.post('/api/sync/run', async (req, res) => {
  const sourceId = req.body?.sourceId || null;
  if (isSyncRunning()) {
    return res.json({ ok: true, status: 'already_running', message: 'Senkronizasyon zaten devam ediyor.' });
  }
  runFullSync('manual', sourceId).catch((err) => {
    console.error('[UniRadar] Manual sync error:', err.message);
  });
  res.json({ ok: true, status: 'started', message: 'Otomatik veri aktarımı başlatıldı.' });
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

async function bootstrap() {
  initDatabase();
  const uniCount = await ensureUniversitiesLoaded();
  console.log(`[UniRadar] ${uniCount} dünya üniversitesi veritabanında hazır.`);

  const sched = configureScheduler();
  console.log(`[UniRadar] Otomatik senkronizasyon zamanlayıcısı: ${sched.enabled ? sched.cron : 'kapalı'}`);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[UniRadar] Sunucu çalışıyor: http://localhost:${PORT}`);
    // Automatically run initial live data import on startup if empty or stale (>30m)
    const lastSync = db.prepare("SELECT finished_at FROM sync_logs WHERE status IN ('completed','partial') ORDER BY id DESC LIMIT 1").get();
    const eventCount = db.prepare('SELECT COUNT(*) AS cnt FROM events').get().cnt;
    const isStale = !lastSync?.finished_at || Date.now() - new Date(lastSync.finished_at).getTime() > 30 * 60 * 1000;

    if (eventCount === 0 || isStale) {
      console.log('[UniRadar] Başlangıç otomatik veri aktarımı başlatılıyor...');
      runFullSync('startup')
        .then((r) => console.log(`[UniRadar] İlk aktarım tamamlandı: ${r.summary}`))
        .catch((err) => console.error('[UniRadar] Başlangıç aktarım hatası:', err.message));
    }
  });
}

bootstrap().catch((err) => {
  console.error('[UniRadar] Başlatma hatası:', err);
  process.exit(1);
});
