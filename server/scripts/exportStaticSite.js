import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, initDatabase } from '../db.js';
import { ensureUniversitiesLoaded } from '../universityMatcher.js';
import { runFullSync } from '../sources/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DOCS_DIR = path.join(ROOT, 'docs');
const DOCS_DATA_DIR = path.join(DOCS_DIR, 'data');

async function main() {
  const shouldSync = process.argv.includes('--sync');
  initDatabase();
  await ensureUniversitiesLoaded();

  const existingEvents = db.prepare('SELECT COUNT(*) AS cnt FROM events').get().cnt;
  if (shouldSync || existingEvents === 0) {
    console.log('[exportStaticSite] Canlı kaynaklardan otomatik veri aktarımı başlatılıyor...');
    const res = await runFullSync('scheduled');
    console.log('[exportStaticSite] Aktarım tamamlandı:', res.summary);
  }

  fs.mkdirSync(DOCS_DATA_DIR, { recursive: true });

  // Copy frontend assets to docs/
  for (const file of ['index.html', 'styles.css', 'app.js']) {
    fs.copyFileSync(path.join(PUBLIC_DIR, file), path.join(DOCS_DIR, file));
  }
  fs.writeFileSync(path.join(DOCS_DIR, '.nojekyll'), '');

  // Export all events
  const events = db
    .prepare(`
      SELECT e.*, u.country_name, u.homepage_url AS university_homepage
      FROM events e
      LEFT JOIN universities u ON u.id = e.university_id
      ORDER BY CASE WHEN e.start_date IS NULL THEN 1 ELSE 0 END ASC, e.start_date ASC, e.university_rank ASC
    `)
    .all()
    .map((e) => ({
      ...e,
      tags: JSON.parse(e.tags || '[]'),
      is_bookmarked: false,
      university_watched: false,
    }));

  // Export all 1000 universities with event counts
  const universities = db
    .prepare(`
      SELECT u.id, u.rank, u.name, u.country_code, u.country_name, u.homepage_url, u.domain, u.acronyms, u.alternatives,
             (SELECT COUNT(*) FROM events e WHERE e.university_id = u.id) AS event_count
      FROM universities u
      ORDER BY u.rank ASC
    `)
    .all()
    .map((u) => ({
      ...u,
      acronyms: JSON.parse(u.acronyms || '[]'),
      alternatives: JSON.parse(u.alternatives || '[]'),
      is_watched: false,
    }));

  const sources = db
    .prepare('SELECT id, name, type, url, enabled, is_custom, last_sync_at, last_status, last_count, last_error FROM sources ORDER BY last_count DESC, name ASC')
    .all()
    .map((s) => ({ ...s, enabled: Boolean(s.enabled), is_custom: Boolean(s.is_custom) }));

  const syncLogs = db.prepare('SELECT * FROM sync_logs ORDER BY id DESC LIMIT 15').all();
  const countries = db
    .prepare(`
      SELECT u.country_code, u.country_name, COUNT(*) AS uni_count,
             (SELECT COUNT(*) FROM events e WHERE e.country_code = u.country_code) AS event_count
      FROM universities u
      WHERE u.country_code != ''
      GROUP BY u.country_code
      ORDER BY event_count DESC, uni_count DESC
    `)
    .all();

  const notifications = db
    .prepare('SELECT * FROM notifications ORDER BY created_at DESC, id DESC LIMIT 25')
    .all()
    .map((n) => ({
      ...n,
      is_read: Boolean(n.is_read),
      channels_sent: JSON.parse(n.channels_sent || '["in_app"]'),
    }));

  const meta = {
    exportedAt: new Date().toISOString(),
    totalEvents: events.length,
    totalUniversities: universities.length,
    lastSync: syncLogs[0] || null,
  };

  fs.writeFileSync(path.join(DOCS_DATA_DIR, 'events.json'), JSON.stringify(events));
  fs.writeFileSync(path.join(DOCS_DATA_DIR, 'universities.json'), JSON.stringify(universities));
  fs.writeFileSync(path.join(DOCS_DATA_DIR, 'sources.json'), JSON.stringify(sources));
  fs.writeFileSync(path.join(DOCS_DATA_DIR, 'countries.json'), JSON.stringify(countries));
  fs.writeFileSync(path.join(DOCS_DATA_DIR, 'sync-logs.json'), JSON.stringify(syncLogs));
  fs.writeFileSync(path.join(DOCS_DATA_DIR, 'notifications.json'), JSON.stringify(notifications));
  fs.writeFileSync(path.join(DOCS_DATA_DIR, 'meta.json'), JSON.stringify(meta, null, 2));

  console.log(`[exportStaticSite] docs/ hazırlandı: ${events.length} etkinlik, ${universities.length} üniversite, ${sources.length} kaynak.`);
}

main().catch((err) => {
  console.error('[exportStaticSite] Hata:', err);
  process.exit(1);
});
