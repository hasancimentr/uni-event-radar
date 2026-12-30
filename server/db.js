import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(__dirname, '../data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'radar.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS universities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rank INTEGER UNIQUE NOT NULL,
      openalex_id TEXT UNIQUE,
      name TEXT NOT NULL,
      country_code TEXT,
      country_name TEXT,
      city TEXT,
      homepage_url TEXT,
      domain TEXT,
      acronyms TEXT DEFAULT '[]',
      alternatives TEXT DEFAULT '[]',
      h_index INTEGER DEFAULT 0,
      cited_by_count INTEGER DEFAULT 0,
      works_count INTEGER DEFAULT 0,
      is_watched INTEGER DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_universities_rank ON universities(rank);
    CREATE INDEX IF NOT EXISTS idx_universities_country ON universities(country_code);
    CREATE INDEX IF NOT EXISTS idx_universities_name ON universities(name);

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_key TEXT UNIQUE NOT NULL,
      university_id INTEGER REFERENCES universities(id),
      university_rank INTEGER,
      university_name TEXT,
      country_code TEXT,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      category TEXT NOT NULL DEFAULT 'hackathon',
      format TEXT NOT NULL DEFAULT 'online',
      location TEXT DEFAULT '',
      start_date TEXT,
      end_date TEXT,
      url TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_name TEXT NOT NULL,
      tags TEXT DEFAULT '[]',
      prizes TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      match_reason TEXT DEFAULT '',
      is_bookmarked INTEGER DEFAULT 0,
      discovered_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_events_start_date ON events(start_date);
    CREATE INDEX IF NOT EXISTS idx_events_rank ON events(university_rank);
    CREATE INDEX IF NOT EXISTS idx_events_category ON events(category);
    CREATE INDEX IF NOT EXISTS idx_events_university_id ON events(university_id);
    CREATE INDEX IF NOT EXISTS idx_events_discovered_at ON events(discovered_at);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT,
      university_rank INTEGER,
      university_name TEXT,
      event_url TEXT,
      is_read INTEGER DEFAULT 0,
      channels_sent TEXT DEFAULT '["in_app"]',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(is_read);
    CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at);

    CREATE TABLE IF NOT EXISTS notification_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notification_id INTEGER,
      channel TEXT NOT NULL,
      status TEXT NOT NULL,
      detail TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      url TEXT NOT NULL,
      university_name_hint TEXT DEFAULT '',
      enabled INTEGER DEFAULT 1,
      is_custom INTEGER DEFAULT 0,
      last_sync_at TEXT,
      last_status TEXT DEFAULT 'idle',
      last_count INTEGER DEFAULT 0,
      last_error TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      duration_ms INTEGER DEFAULT 0,
      trigger_type TEXT NOT NULL,
      sources_run INTEGER DEFAULT 0,
      items_scanned INTEGER DEFAULT 0,
      events_matched INTEGER DEFAULT 0,
      events_added INTEGER DEFAULT 0,
      notifications_sent INTEGER DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'running',
      summary TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  seedDefaultSettings();
  seedDefaultSources();
}

export const DEFAULT_SETTINGS = {
  sync: {
    autoSyncEnabled: true,
    intervalMinutes: 60,
    notifyOnInitialSeed: false,
  },
  rules: {
    maxRank: 1000,
    categories: ['hackathon', 'competition', 'workshop', 'conference', 'seminar'],
    formats: ['online', 'in_person', 'hybrid'],
    keywords: [],
    onlyWatchedUniversities: false,
    onlyOnline: false,
  },
  channels: {
    inApp: {
      enabled: true,
      browserPush: true,
      sound: false,
    },
    email: {
      enabled: false,
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      user: '',
      pass: '',
      from: '',
      to: '',
    },
    telegram: {
      enabled: false,
      botToken: '',
      chatId: '',
    },
    discord: {
      enabled: false,
      webhookUrl: '',
    },
  },
};

function seedDefaultSettings() {
  const insert = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
    insert.run(key, JSON.stringify(val));
  }
}

export const DEFAULT_SOURCES = [
  {
    id: 'mlh-2027',
    name: 'MLH 2027 Üniversite Hackathonları',
    type: 'mlh',
    url: 'https://www.mlh.com/seasons/2027/events',
    university_name_hint: '',
  },
  {
    id: 'devpost-live',
    name: 'Devpost Açık & Yaklaşan Hackathonlar',
    type: 'devpost',
    url: 'https://devpost.com/api/hackathons',
    university_name_hint: '',
  },
  {
    id: 'mit-calendar',
    name: 'MIT Resmi Etkinlik Takvimi',
    type: 'university_rss',
    url: 'https://calendar.mit.edu/calendar.xml',
    university_name_hint: 'Massachusetts Institute of Technology',
  },
  {
    id: 'stanford-calendar',
    name: 'Stanford University Etkinlik Takvimi',
    type: 'university_rss',
    url: 'https://events.stanford.edu/calendar.xml',
    university_name_hint: 'Stanford University',
  },
  {
    id: 'cmu-events',
    name: 'Carnegie Mellon University (CMU) Etkinlikleri',
    type: 'university_rss',
    url: 'https://events.cmu.edu/live/rss/events',
    university_name_hint: 'Carnegie Mellon University',
  },
  {
    id: 'cornell-calendar',
    name: 'Cornell University Etkinlik Takvimi',
    type: 'university_rss',
    url: 'https://events.cornell.edu/calendar.xml',
    university_name_hint: 'Cornell University',
  },
  {
    id: 'berkeley-eecs',
    name: 'UC Berkeley EECS Etkinlikleri',
    type: 'university_rss',
    url: 'https://events.berkeley.edu/index.php/rss/sn/eecs.html',
    university_name_hint: 'University of California, Berkeley',
  },
  {
    id: 'cambridge-cs',
    name: 'University of Cambridge Bilgisayar Bilimleri',
    type: 'university_rss',
    url: 'https://talks.cam.ac.uk/show/rss/5413',
    university_name_hint: 'University of Cambridge',
  },
  {
    id: 'waterloo-cs',
    name: 'University of Waterloo Bilgisayar Bilimleri',
    type: 'university_rss',
    url: 'https://uwaterloo.ca/computer-science/events/events.xml',
    university_name_hint: 'University of Waterloo',
  },
  {
    id: 'utaustin-calendar',
    name: 'UT Austin Etkinlik Takvimi',
    type: 'university_rss',
    url: 'https://calendar.utexas.edu/calendar.xml',
    university_name_hint: 'The University of Texas at Austin',
  },
  {
    id: 'duke-calendar',
    name: 'Duke University Etkinlik Takvimi',
    type: 'university_rss',
    url: 'https://calendar.duke.edu/events/index.rss',
    university_name_hint: 'Duke University',
  },
  {
    id: 'unc-calendar',
    name: 'UNC Chapel Hill Etkinlik Takvimi',
    type: 'university_rss',
    url: 'https://heellife.unc.edu/events.rss',
    university_name_hint: 'University of North Carolina at Chapel Hill',
  },
  {
    id: 'wikicfp-cs',
    name: 'WikiCFP Bilgisayar Bilimleri & AI & SE',
    type: 'wikicfp',
    url: 'http://www.wikicfp.com/cfp/rss?cat=computer%20science',
    university_name_hint: '',
  },
  {
    id: 'hackclub-upcoming',
    name: 'Hack Club Yaklaşan Hackathonlar',
    type: 'hackclub',
    url: 'https://hackathons.hackclub.com/api/events/upcoming',
    university_name_hint: '',
  },
];

function seedDefaultSources() {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO sources (id, name, type, url, university_name_hint, enabled, is_custom)
    VALUES (?, ?, ?, ?, ?, 1, 0)
  `);
  for (const s of DEFAULT_SOURCES) {
    insert.run(s.id, s.name, s.type, s.url, s.university_name_hint);
  }
}

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return DEFAULT_SETTINGS[key] ?? null;
  try {
    return JSON.parse(row.value);
  } catch {
    return DEFAULT_SETTINGS[key] ?? null;
  }
}

export function getAllSettings() {
  return {
    sync: getSetting('sync'),
    rules: getSetting('rules'),
    channels: getSetting('channels'),
  };
}

export function updateSetting(key, value) {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, JSON.stringify(value));
  return getSetting(key);
}
