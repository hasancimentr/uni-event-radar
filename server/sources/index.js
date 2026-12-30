import cron from 'node-cron';
import { db, getSetting } from '../db.js';
import { fetchMlhEvents } from './mlh.js';
import { fetchDevpostEvents } from './devpost.js';
import { fetchUniversityRssEvents } from './universityFeeds.js';
import { fetchWikiCfpEvents } from './wikicfp.js';
import { fetchHackClubEvents } from './hackclub.js';
import { broadcastEvent, dispatchNotificationsForEvents } from '../notifier.js';

let activeSyncPromise = null;
let scheduledTask = null;

async function runSingleSource(source) {
  switch (source.type) {
    case 'mlh':
      return fetchMlhEvents(source);
    case 'devpost':
      return fetchDevpostEvents(source);
    case 'university_rss':
    case 'custom_rss':
      return fetchUniversityRssEvents(source);
    case 'wikicfp':
      return fetchWikiCfpEvents(source);
    case 'hackclub':
      return fetchHackClubEvents(source);
    default:
      throw new Error(`Desteklenmeyen kaynak türü: ${source.type}`);
  }
}

export function isSyncRunning() {
  return Boolean(activeSyncPromise);
}

export async function runFullSync(triggerType = 'manual', onlySourceId = null) {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    const startedAt = new Date();
    const startedIso = startedAt.toISOString();
    const hadEventsBefore = db.prepare('SELECT COUNT(*) AS cnt FROM events').get().cnt > 0;

    const logInfo = db
      .prepare('INSERT INTO sync_logs (started_at, trigger_type, status) VALUES (?, ?, ?)')
      .run(startedIso, triggerType, 'running');
    const syncLogId = Number(logInfo.lastInsertRowid);

    const sources = onlySourceId
      ? db.prepare('SELECT * FROM sources WHERE id = ?').all(onlySourceId)
      : db.prepare('SELECT * FROM sources WHERE enabled = 1 ORDER BY is_custom ASC, id ASC').all();

    broadcastEvent('sync:start', {
      syncLogId,
      triggerType,
      totalSources: sources.length,
      startedAt: startedIso,
    });

    let totalScanned = 0;
    let totalMatched = 0;
    let totalAdded = 0;
    let failedCount = 0;
    const newlyInsertedEvents = [];

    const checkExisting = db.prepare('SELECT id FROM events WHERE external_key = ?');
    const insertEvent = db.prepare(`
      INSERT INTO events (
        external_key, university_id, university_rank, university_name, country_code,
        title, description, category, format, location, start_date, end_date,
        url, source_id, source_name, tags, prizes, image_url, match_reason,
        discovered_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateEvent = db.prepare(`
      UPDATE events SET
        title = ?, description = ?, category = ?, format = ?, location = ?,
        start_date = COALESCE(?, start_date), end_date = COALESCE(?, end_date),
        url = ?, tags = ?, prizes = ?, image_url = ?, updated_at = ?
      WHERE id = ?
    `);
    const updateSource = db.prepare(`
      UPDATE sources SET last_sync_at = ?, last_status = ?, last_count = ?, last_error = ?
      WHERE id = ?
    `);

    // Run sources in parallel batches of 5 for speed and politeness
    const BATCH_SIZE = 5;
    let completedSources = 0;

    for (let i = 0; i < sources.length; i += BATCH_SIZE) {
      const batch = sources.slice(i, i + BATCH_SIZE);
      const settled = await Promise.allSettled(
        batch.map(async (src) => {
          const result = await runSingleSource(src);
          return { src, result };
        })
      );

      for (let j = 0; j < settled.length; j++) {
        completedSources++;
        const src = batch[j];
        const outcome = settled[j];
        const nowIso = new Date().toISOString();

        if (outcome.status === 'fulfilled') {
          const { scanned, events } = outcome.value.result;
          totalScanned += scanned;
          totalMatched += events.length;
          let addedForSource = 0;

          for (const ev of events) {
            if (!ev.university || !ev.title || !ev.url) continue;
            const existing = checkExisting.get(ev.external_key);
            if (!existing) {
              const ins = insertEvent.run(
                ev.external_key,
                ev.university.id,
                ev.university.rank,
                ev.university.name,
                ev.university.country_code || '',
                ev.title,
                ev.description || '',
                ev.category || 'seminar',
                ev.format || 'online',
                ev.location || '',
                ev.start_date || null,
                ev.end_date || null,
                ev.url,
                ev.source_id,
                ev.source_name,
                JSON.stringify(ev.tags || []),
                ev.prizes || '',
                ev.image_url || '',
                ev.match_reason || '',
                nowIso,
                nowIso
              );
              const newId = Number(ins.lastInsertRowid);
              addedForSource++;
              totalAdded++;
              newlyInsertedEvents.push({
                id: newId,
                university_id: ev.university.id,
                university_rank: ev.university.rank,
                university_name: ev.university.name,
                country_code: ev.university.country_code || '',
                title: ev.title,
                description: ev.description || '',
                category: ev.category || 'seminar',
                format: ev.format || 'online',
                location: ev.location || '',
                start_date: ev.start_date || null,
                url: ev.url,
                source_name: ev.source_name,
                tags: ev.tags || [],
              });
            } else {
              updateEvent.run(
                ev.title,
                ev.description || '',
                ev.category || 'seminar',
                ev.format || 'online',
                ev.location || '',
                ev.start_date || null,
                ev.end_date || null,
                ev.url,
                JSON.stringify(ev.tags || []),
                ev.prizes || '',
                ev.image_url || '',
                nowIso,
                existing.id
              );
            }
          }

          updateSource.run(nowIso, 'ok', events.length, '', src.id);
          broadcastEvent('sync:source', {
            sourceId: src.id,
            sourceName: src.name,
            status: 'ok',
            scanned,
            matched: events.length,
            added: addedForSource,
            progress: Math.round((completedSources / sources.length) * 100),
          });
        } else {
          failedCount++;
          const errMsg = outcome.reason?.message || String(outcome.reason);
          updateSource.run(nowIso, 'error', 0, errMsg.slice(0, 300), src.id);
          broadcastEvent('sync:source', {
            sourceId: src.id,
            sourceName: src.name,
            status: 'error',
            error: errMsg,
            progress: Math.round((completedSources / sources.length) * 100),
          });
        }
      }
    }

    // Dispatch notifications for newly discovered events!
    // On the very first initial sync when DB was empty, create a clean welcome batch of top 5 upcoming events in-app
    // so the user immediately sees the notification center in action without spamming external channels unless configured.
    let notificationsSent = 0;
    if (newlyInsertedEvents.length > 0) {
      const syncSettings = getSetting('sync');
      if (hadEventsBefore || syncSettings?.notifyOnInitialSeed) {
        notificationsSent = await dispatchNotificationsForEvents(newlyInsertedEvents);
      } else {
        // Initial seed: create top 5 highest-ranked upcoming events as in-app welcome alerts
        const topInitial = [...newlyInsertedEvents]
          .sort((a, b) => (a.university_rank || 9999) - (b.university_rank || 9999))
          .slice(0, 5);
        notificationsSent = await dispatchNotificationsForEvents(topInitial);
      }
    }

    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt.getTime();
    const status = failedCount === 0 ? 'completed' : failedCount < sources.length ? 'partial' : 'error';
    const summary = `${sources.length} kaynak tarandı, ${totalScanned} kayıt incelendi, ${totalMatched} ilk-1000 yazılım etkinliği eşleşti, ${totalAdded} yeni etkinlik eklendi.`;

    db.prepare(`
      UPDATE sync_logs SET
        finished_at = ?, duration_ms = ?, sources_run = ?, items_scanned = ?,
        events_matched = ?, events_added = ?, notifications_sent = ?, status = ?, summary = ?
      WHERE id = ?
    `).run(
      finishedAt.toISOString(),
      durationMs,
      sources.length,
      totalScanned,
      totalMatched,
      totalAdded,
      notificationsSent,
      status,
      summary,
      syncLogId
    );

    const payload = {
      syncLogId,
      status,
      durationMs,
      sourcesRun: sources.length,
      itemsScanned: totalScanned,
      eventsMatched: totalMatched,
      eventsAdded: totalAdded,
      notificationsSent,
      summary,
      finishedAt: finishedAt.toISOString(),
    };
    broadcastEvent('sync:complete', payload);
    return payload;
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

function intervalToCron(minutes) {
  const m = Number(minutes) || 60;
  if (m <= 15) return '*/15 * * * *';
  if (m <= 30) return '*/30 * * * *';
  if (m <= 60) return '0 * * * *';
  const hours = Math.min(24, Math.max(1, Math.round(m / 60)));
  if (hours >= 24) return '0 9 * * *';
  return `0 */${hours} * * *`;
}

export function configureScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
  const syncCfg = getSetting('sync');
  if (!syncCfg?.autoSyncEnabled) {
    return { enabled: false, cron: null };
  }
  const expr = intervalToCron(syncCfg.intervalMinutes);
  scheduledTask = cron.schedule(expr, () => {
    runFullSync('scheduled').catch((err) => {
      console.error('[UniRadar] Scheduled sync error:', err.message);
    });
  });
  return { enabled: true, cron: expr, intervalMinutes: syncCfg.intervalMinutes };
}
