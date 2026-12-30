const state = {
  view: 'events',
  eventsFilter: {
    q: '',
    category: 'all',
    format: 'all',
    maxRank: '1000',
    country: 'all',
    sort: 'soonest',
    watchedOnly: false,
    bookmarked: false,
    universityId: '',
    universityLabel: '',
    page: 1,
  },
  unisFilter: {
    q: '',
    tier: 'all',
    country: 'all',
    hasEventsOnly: false,
    watchedOnly: false,
    page: 1,
  },
  eventsCache: [],
  settings: null,
  syncRunning: false,
};

const CAT_LABELS = {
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

const CHANNEL_LABELS = {
  in_app: 'Uygulama',
  email: 'E-posta',
  telegram: 'Telegram',
  discord: 'Discord',
};

const SOURCE_TYPE_LABELS = {
  mlh: 'MLH API',
  devpost: 'Devpost API',
  university_rss: 'Üniversite RSS',
  wikicfp: 'WikiCFP RSS',
  hackclub: 'HackClub API',
  custom_rss: 'Özel RSS',
};

const $ = (id) => document.getElementById(id);

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const LOCAL_STORE_KEY = 'uniradar_static_v1';
let STATIC_MODE = false;
let staticData = null;

function readStaticStore() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_STORE_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeStaticStore(patch) {
  const cur = readStaticStore();
  const next = { ...cur, ...patch };
  try {
    localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  return next;
}

async function detectModeAndLoadStatic() {
  try {
    const res = await fetch('/api/stats', { signal: AbortSignal.timeout(2500) });
    if (res.ok) {
      STATIC_MODE = false;
      return;
    }
  } catch {
    // fallback to static JSON mode (GitHub Pages)
  }

  STATIC_MODE = true;
  const [events, universities, sources, countries, syncLogs, notifications, meta] = await Promise.all([
    fetch('./data/events.json').then((r) => r.json()),
    fetch('./data/universities.json').then((r) => r.json()),
    fetch('./data/sources.json').then((r) => r.json()),
    fetch('./data/countries.json').then((r) => r.json()),
    fetch('./data/sync-logs.json').then((r) => r.json()),
    fetch('./data/notifications.json').then((r) => r.json()),
    fetch('./data/meta.json').then((r) => r.json()),
  ]);

  const saved = readStaticStore();
  const defaultSettings = {
    sync: { autoSyncEnabled: true, intervalMinutes: 360 },
    rules: {
      maxRank: 1000,
      categories: ['hackathon', 'competition', 'workshop', 'conference', 'seminar'],
      formats: ['online', 'in_person', 'hybrid'],
      keywords: [],
      onlyWatchedUniversities: false,
      onlyOnline: false,
    },
    channels: {
      inApp: { enabled: true, browserPush: true },
      email: { enabled: false, host: 'smtp.gmail.com', port: 587, secure: false, user: '', pass: '', from: '', to: '' },
      telegram: { enabled: false, botToken: '', chatId: '' },
      discord: { enabled: false, webhookUrl: '' },
    },
  };

  staticData = {
    events,
    universities,
    sources,
    countries,
    syncLogs,
    meta,
    bookmarkedIds: new Set(saved.bookmarkedIds || []),
    watchedUniIds: new Set(saved.watchedUniIds || []),
    readNotifIds: new Set(saved.readNotifIds || []),
    notifications: saved.notifications || notifications,
    deliveryLogs: saved.deliveryLogs || [
      {
        created_at: meta.exportedAt,
        channel: 'in_app',
        status: 'sent',
        detail: `${notifications.length} otomatik etkinlik bildirimi yüklendi.`,
      },
    ],
    settings: saved.settings || defaultSettings,
  };
}

function downloadClientIcs(ev) {
  const fmt = (iso, offsetH = 0) => {
    const d = iso ? new Date(iso) : new Date(Date.now() + offsetH * 3600000);
    if (Number.isNaN(d.getTime())) return fmt(null, offsetH);
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  };
  const clean = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//UniRadar//TR',
    'BEGIN:VEVENT',
    `UID:uniradar-${ev.id}@github-pages`,
    `DTSTAMP:${fmt(new Date().toISOString())}`,
    `DTSTART:${fmt(ev.start_date, 24)}`,
    `DTEND:${fmt(ev.end_date || ev.start_date, 26)}`,
    `SUMMARY:${clean(`[#${ev.university_rank} ${ev.university_name}] ${ev.title}`)}`,
    `DESCRIPTION:${clean(`${ev.description || ''}\n\n${ev.url}`)}`,
    `LOCATION:${clean(ev.location || ev.university_name)}`,
    `URL:${ev.url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  a.download = `uniradar-event-${ev.id}.ics`;
  a.click();
}

async function handleStaticApi(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(options.body) : {};
  const urlObj = new URL(path, 'http://local');
  const pathname = urlObj.pathname;
  const qp = urlObj.searchParams;

  if (pathname === '/api/stats') {
    const evs = staticData.events;
    const chs = [];
    if (staticData.settings.channels.inApp?.enabled !== false) chs.push('in_app');
    if (staticData.settings.channels.email?.enabled) chs.push('email');
    if (staticData.settings.channels.telegram?.enabled) chs.push('telegram');
    if (staticData.settings.channels.discord?.enabled) chs.push('discord');
    const covered = new Set(evs.map((e) => e.university_id).filter(Boolean)).size;
    const unread = staticData.notifications.filter((n) => !n.is_read && !staticData.readNotifIds.has(n.id)).length;
    return {
      totalUniversities: staticData.universities.length,
      watchedUniversities: staticData.watchedUniIds.size,
      totalEvents: evs.length,
      hackathonCount: evs.filter((e) => e.category === 'hackathon').length,
      onlineCount: evs.filter((e) => e.format === 'online' || e.format === 'hybrid').length,
      bookmarkedCount: staticData.bookmarkedIds.size,
      coveredUniversities: covered,
      unreadNotifications: unread,
      activeSources: staticData.sources.filter((s) => s.enabled).length,
      activeChannels: chs,
      syncRunning: false,
      syncConfig: staticData.settings.sync,
      lastSync: staticData.meta.lastSync || { finished_at: staticData.meta.exportedAt },
    };
  }

  if (pathname === '/api/countries') return staticData.countries;
  if (pathname === '/api/sources') return staticData.sources;
  if (pathname === '/api/sync/logs') return staticData.syncLogs;
  if (pathname === '/api/notification-logs') return staticData.deliveryLogs;
  if (pathname === '/api/settings' && method === 'GET') return staticData.settings;

  if (pathname === '/api/settings' && method === 'PUT') {
    if (body.sync) staticData.settings.sync = { ...staticData.settings.sync, ...body.sync };
    if (body.rules) staticData.settings.rules = { ...staticData.settings.rules, ...body.rules };
    if (body.channels) {
      staticData.settings.channels = {
        inApp: { ...staticData.settings.channels.inApp, ...(body.channels.inApp || {}) },
        email: { ...staticData.settings.channels.email, ...(body.channels.email || {}) },
        telegram: { ...staticData.settings.channels.telegram, ...(body.channels.telegram || {}) },
        discord: { ...staticData.settings.channels.discord, ...(body.channels.discord || {}) },
      };
    }
    writeStaticStore({ settings: staticData.settings });
    return { ok: true, settings: staticData.settings };
  }

  if (pathname === '/api/events') {
    const q = (qp.get('q') || '').trim().toLowerCase();
    const cat = qp.get('category') || 'all';
    const fmt = qp.get('format') || 'all';
    const maxRank = Number(qp.get('maxRank')) || 1000;
    const country = qp.get('country') || 'all';
    const uniId = Number(qp.get('universityId')) || 0;
    const bookmarked = qp.get('bookmarked') === 'true';
    const watchedOnly = qp.get('watchedOnly') === 'true';
    const sort = qp.get('sort') || 'soonest';
    const page = Math.max(1, Number(qp.get('page')) || 1);
    const limit = Math.min(60, Number(qp.get('limit')) || 20);

    let list = staticData.events
      .map((e) => ({
        ...e,
        is_bookmarked: staticData.bookmarkedIds.has(e.id),
        university_watched: staticData.watchedUniIds.has(e.university_id),
      }))
      .filter((e) => {
        if (cat !== 'all' && e.category !== cat) return false;
        if (fmt !== 'all' && e.format !== fmt) return false;
        if (e.university_rank && e.university_rank > maxRank) return false;
        if (country !== 'all' && e.country_code !== country) return false;
        if (uniId && e.university_id !== uniId) return false;
        if (bookmarked && !e.is_bookmarked) return false;
        if (watchedOnly && !e.university_watched) return false;
        if (q) {
          const hay = `${e.title} ${e.description} ${e.university_name} ${(e.tags || []).join(' ')} ${e.location}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    list.sort((a, b) => {
      if (sort === 'rank') return (a.university_rank || 9999) - (b.university_rank || 9999);
      if (sort === 'newest') return (b.discovered_at || '').localeCompare(a.discovered_at || '');
      return (a.start_date || '9999').localeCompare(b.start_date || '9999') || (a.university_rank || 9999) - (b.university_rank || 9999);
    });

    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const items = list.slice((page - 1) * limit, page * limit);
    return { total, page, limit, totalPages, items };
  }

  const bmMatch = pathname.match(/^\/api\/events\/(\d+)\/bookmark$/);
  if (bmMatch && method === 'POST') {
    const id = Number(bmMatch[1]);
    if (staticData.bookmarkedIds.has(id)) staticData.bookmarkedIds.delete(id);
    else staticData.bookmarkedIds.add(id);
    writeStaticStore({ bookmarkedIds: [...staticData.bookmarkedIds] });
    return { id, is_bookmarked: staticData.bookmarkedIds.has(id) };
  }

  if (pathname === '/api/universities') {
    const q = (qp.get('q') || '').trim().toLowerCase();
    const tier = qp.get('tier') || 'all';
    const country = qp.get('country') || 'all';
    const watchedOnly = qp.get('watchedOnly') === 'true';
    const hasEventsOnly = qp.get('hasEventsOnly') === 'true';
    const page = Math.max(1, Number(qp.get('page')) || 1);
    const limit = Math.min(100, Number(qp.get('limit')) || 50);

    const list = staticData.universities
      .map((u) => ({ ...u, is_watched: staticData.watchedUniIds.has(u.id) }))
      .filter((u) => {
        if (tier === 'top50' && u.rank > 50) return false;
        if (tier === 'top100' && u.rank > 100) return false;
        if (tier === 'top250' && u.rank > 250) return false;
        if (tier === 'top500' && u.rank > 500) return false;
        if (country !== 'all' && u.country_code !== country) return false;
        if (watchedOnly && !u.is_watched) return false;
        if (hasEventsOnly && !(u.event_count > 0)) return false;
        if (q) {
          const hay = `${u.rank} ${u.name} ${u.country_name} ${u.domain} ${(u.acronyms || []).join(' ')} ${(u.alternatives || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return { total, page, limit, totalPages, items: list.slice((page - 1) * limit, page * limit) };
  }

  const watchMatch = pathname.match(/^\/api\/universities\/(\d+)\/watch$/);
  if (watchMatch && method === 'POST') {
    const id = Number(watchMatch[1]);
    if (staticData.watchedUniIds.has(id)) staticData.watchedUniIds.delete(id);
    else staticData.watchedUniIds.add(id);
    writeStaticStore({ watchedUniIds: [...staticData.watchedUniIds] });
    return { id, is_watched: staticData.watchedUniIds.has(id) };
  }

  if (pathname === '/api/notifications') {
    const items = staticData.notifications.map((n) => ({
      ...n,
      is_read: n.is_read || staticData.readNotifIds.has(n.id),
    }));
    return { unreadCount: items.filter((n) => !n.is_read).length, items };
  }

  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    staticData.notifications.forEach((n) => staticData.readNotifIds.add(n.id));
    writeStaticStore({ readNotifIds: [...staticData.readNotifIds] });
    return { ok: true };
  }

  const readMatch = pathname.match(/^\/api\/notifications\/(\d+)\/read$/);
  if (readMatch && method === 'POST') {
    staticData.readNotifIds.add(Number(readMatch[1]));
    writeStaticStore({ readNotifIds: [...staticData.readNotifIds] });
    return { ok: true };
  }

  if (pathname === '/api/notifications/test' && method === 'POST') {
    const channel = body.channel || 'all';
    const ev = (body.eventId ? staticData.events.find((e) => e.id === Number(body.eventId)) : staticData.events[0]) || {
      university_rank: 3,
      university_name: 'Massachusetts Institute of Technology',
      title: 'UniRadar Test Bildirimi',
      url: 'https://calendar.mit.edu',
      category: 'hackathon',
    };
    const nowIso = new Date().toISOString();
    const results = {};
    const chCfg = staticData.settings.channels;
    const targets = channel === 'all' ? ['in_app', 'email', 'telegram', 'discord'] : [channel];

    for (const ch of targets) {
      if (ch === 'in_app') {
        const notif = {
          id: Date.now(),
          event_id: ev.id || null,
          title: `[Test] #${ev.university_rank} ${ev.university_name}`,
          body: `${ev.title} · Çok kanallı bildirim aktif.`,
          category: ev.category,
          university_rank: ev.university_rank,
          university_name: ev.university_name,
          event_url: ev.url,
          is_read: false,
          channels_sent: ['in_app'],
          created_at: nowIso,
        };
        staticData.notifications.unshift(notif);
        staticData.deliveryLogs.unshift({ created_at: nowIso, channel: 'in_app', status: 'sent', detail: 'Uygulama içi + tarayıcı bildirimi tetiklendi.' });
        results.in_app = { status: 'sent', detail: 'Uygulama içi bildirim eklendi.' };
        if ('Notification' in window && Notification.permission === 'granted') {
          try { new Notification(notif.title, { body: notif.body }); } catch {}
        }
      } else if (ch === 'discord') {
        if ((channel === 'all' && !chCfg.discord?.enabled) || !chCfg.discord?.webhookUrl) {
          results.discord = { status: 'skipped', detail: 'Discord Webhook URL tanımlı değil veya kapalı.' };
          continue;
        }
        try {
          const r = await fetch(chCfg.discord.webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: 'UniRadar',
              content: `**UniRadar Test:** #${ev.university_rank} ${ev.university_name} — ${ev.title}\n${ev.url}`,
            }),
          });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          results.discord = { status: 'sent', detail: 'Discord webhook gönderildi.' };
          staticData.deliveryLogs.unshift({ created_at: nowIso, channel: 'discord', status: 'sent', detail: 'Test Discord webhook gönderildi.' });
        } catch (err) {
          results.discord = { status: 'failed', detail: err.message };
          staticData.deliveryLogs.unshift({ created_at: nowIso, channel: 'discord', status: 'failed', detail: err.message });
        }
      } else if (ch === 'telegram') {
        if ((channel === 'all' && !chCfg.telegram?.enabled) || !chCfg.telegram?.botToken || !chCfg.telegram?.chatId) {
          results.telegram = { status: 'skipped', detail: 'Telegram Bot Token / Chat ID eksik veya kapalı.' };
          continue;
        }
        try {
          const r = await fetch(`https://api.telegram.org/bot${chCfg.telegram.botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chCfg.telegram.chatId,
              text: `UniRadar Test: #${ev.university_rank} ${ev.university_name} — ${ev.title}\n${ev.url}`,
            }),
          });
          const j = await r.json();
          if (!r.ok || !j.ok) throw new Error(j.description || `HTTP ${r.status}`);
          results.telegram = { status: 'sent', detail: 'Telegram mesajı gönderildi.' };
          staticData.deliveryLogs.unshift({ created_at: nowIso, channel: 'telegram', status: 'sent', detail: 'Test Telegram mesajı gönderildi.' });
        } catch (err) {
          results.telegram = { status: 'failed', detail: err.message };
          staticData.deliveryLogs.unshift({ created_at: nowIso, channel: 'telegram', status: 'failed', detail: err.message });
        }
      } else if (ch === 'email') {
        results.email = { status: 'skipped', detail: 'SMTP e-posta gönderimi için Node.js sunucusu (Render/yerel) gereklidir.' };
      }
    }
    writeStaticStore({ notifications: staticData.notifications.slice(0, 40), deliveryLogs: staticData.deliveryLogs.slice(0, 40) });
    return { ok: true, results };
  }

  if (pathname === '/api/sync/run' && method === 'POST') {
    const fresh = await fetch(`./data/events.json?t=${Date.now()}`).then((r) => r.json());
    staticData.events = fresh;
    showToast('Veriler Yenilendi', `GitHub üzerinden en güncel ${fresh.length} ilk-1000 üniversite etkinliği yüklendi.`);
    setSyncVisual(false);
    loadStats();
    if (state.view === 'events') loadEvents();
    return { ok: true };
  }

  return { ok: true };
}

async function api(path, options = {}) {
  if (STATIC_MODE) {
    return handleStaticApi(path, options);
  }
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function showToast(title, body = '') {
  const stack = $('toast-stack');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<div class="toast-title">${esc(title)}</div>${body ? `<div class="toast-body">${esc(body)}</div>` : ''}`;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 4500);
}

function formatDate(iso) {
  if (!iso) return 'Tarih yakında';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Tarih yakında';
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function relativeCountdown(iso) {
  if (!iso) return '';
  const diffDays = Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);
  if (Number.isNaN(diffDays)) return '';
  if (diffDays < 0) return 'Devam ediyor';
  if (diffDays === 0) return 'Bugün';
  if (diffDays === 1) return 'Yarın';
  if (diffDays <= 60) return `${diffDays} gün sonra`;
  return '';
}

function debounce(fn, ms = 260) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// Navigation
function switchView(viewName) {
  state.view = viewName;
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });

  if (viewName === 'events') loadEvents();
  if (viewName === 'universities') loadUniversities();
  if (viewName === 'notifications') {
    loadNotifications();
    loadDeliveryLogs();
    loadSettingsIntoForm();
  }
  if (viewName === 'sync') {
    loadSources();
    loadSyncLogs();
    loadSettingsIntoForm();
  }
}

// Stats & Header
async function loadStats() {
  try {
    const s = await api('/api/stats');
    $('stat-total-events').textContent = s.totalEvents;
    $('stat-hackathons').textContent = s.hackathonCount;
    $('stat-online').textContent = s.onlineCount;
    $('stat-covered-unis').textContent = `${s.coveredUniversities} / ${s.totalUniversities}`;
    $('stat-channels').textContent = s.activeChannels.map((c) => CHANNEL_LABELS[c] || c).join(' · ') || 'Kapalı';
    $('nav-events-count').textContent = s.totalEvents;

    const badge = $('nav-unread-badge');
    if (s.unreadNotifications > 0) {
      badge.textContent = s.unreadNotifications;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    if (s.lastSync?.finished_at) {
      const interval = s.syncConfig?.autoSyncEnabled ? `Her ${s.syncConfig.intervalMinutes} dk` : 'Manuel';
      $('last-sync-meta').textContent = `Son aktarım: ${formatDateTime(s.lastSync.finished_at)} · Oto: ${interval}`;
    } else if (s.syncRunning) {
      $('last-sync-meta').textContent = 'İlk otomatik veri aktarımı sürüyor...';
    } else {
      $('last-sync-meta').textContent = 'Aktarım bekleniyor';
    }

    setSyncVisual(s.syncRunning);
  } catch (err) {
    console.error('Stats load error:', err);
  }
}

function setSyncVisual(running, text = 'Canlı üniversite kaynakları taranıyor...', progress = null) {
  state.syncRunning = running;
  const btn = $('btn-sync-now');
  const label = $('btn-sync-label');
  const banner = $('live-sync-banner');
  const track = $('sync-progress-track');
  const fill = $('sync-progress-fill');

  btn.classList.toggle('syncing', running);
  btn.disabled = running;
  label.textContent = running ? 'Aktarılıyor...' : 'Şimdi Aktar';

  if (running) {
    banner.classList.remove('hidden');
    $('live-sync-text').textContent = text;
    track.classList.remove('hidden');
    if (progress !== null) fill.style.width = `${progress}%`;
  } else {
    banner.classList.add('hidden');
    track.classList.add('hidden');
    fill.style.width = '0%';
  }
}

// Countries Dropdown
async function loadCountries() {
  try {
    const list = await api('/api/countries');
    const eventSelect = $('filter-country');
    const uniSelect = $('uni-country-filter');
    const options = list
      .map((c) => `<option value="${esc(c.country_code)}">${esc(c.country_name)} (${c.event_count > 0 ? `${c.event_count} etkinlik · ` : ''}${c.uni_count} üni)</option>`)
      .join('');
    eventSelect.innerHTML = `<option value="all">Tüm Ülkeler</option>${options}`;
    uniSelect.innerHTML = `<option value="all">Tüm Ülkeler</option>${options}`;
  } catch (err) {
    console.error('Countries load error:', err);
  }
}

// Events View
async function loadEvents() {
  const f = state.eventsFilter;
  const params = new URLSearchParams({
    q: f.q,
    category: f.category,
    format: f.format,
    maxRank: f.maxRank,
    country: f.country,
    sort: f.sort,
    watchedOnly: String(f.watchedOnly),
    bookmarked: String(f.bookmarked),
    universityId: f.universityId,
    page: String(f.page),
    limit: '20',
  });

  const grid = $('events-grid');
  try {
    const data = await api(`/api/events?${params}`);
    state.eventsCache = data.items;

    const clearBtn = $('btn-clear-uni-filter');
    if (f.universityId) {
      clearBtn.textContent = `${f.universityLabel} ✕`;
      clearBtn.classList.remove('hidden');
    } else {
      clearBtn.classList.add('hidden');
    }

    $('events-result-summary').textContent =
      data.total > 0
        ? `Toplam ${data.total} yazılım etkinliği bulundu (Sayfa ${data.page} / ${data.totalPages})`
        : 'Seçili filtrelere uygun etkinlik bulunamadı.';

    if (data.items.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <h3>${state.syncRunning ? 'Canlı kaynaklardan veriler aktarılıyor...' : 'Eşleşen etkinlik bulunamadı'}</h3>
          <p class="muted-text">${state.syncRunning ? 'İlk aktarım birkaç saniye içinde tamamlanacak ve etkinlikler otomatik görünecektir.' : 'Filtrelerinizi genişletebilir veya "Şimdi Aktar" ile kaynakları yeniden tarayabilirsiniz.'}</p>
        </div>`;
      $('events-pagination').innerHTML = '';
      return;
    }

    grid.innerHTML = data.items.map(renderEventCard).join('');
    renderPagination($('events-pagination'), data.page, data.totalPages, (p) => {
      state.eventsFilter.page = p;
      loadEvents();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  } catch (err) {
    grid.innerHTML = `<div class="empty-state"><h3>Etkinlikler yüklenemedi</h3><p>${esc(err.message)}</p></div>`;
  }
}

function renderEventCard(ev) {
  const rankClass = ev.university_rank && ev.university_rank <= 50 ? 'top50' : '';
  const countdown = relativeCountdown(ev.start_date);
  const tagsHtml = (ev.tags || []).slice(0, 4).map((t) => `<span class="tech-tag">${esc(t)}</span>`).join('');

  return `
    <article class="event-card" data-event-id="${ev.id}">
      <div class="event-card-top">
        <div class="uni-identity">
          <span class="rank-badge ${rankClass}" title="Dünya Sıralaması">#${ev.university_rank || '?'}</span>
          <button class="uni-name-btn" data-filter-uni="${ev.university_id}" data-uni-label="${esc(ev.university_name)}">${esc(ev.university_name)}</button>
          ${ev.country_code ? `<span class="country-code">${esc(ev.country_code)}</span>` : ''}
        </div>
        <div class="card-top-right">
          <span class="cat-badge cat-${esc(ev.category)}">${esc(CAT_LABELS[ev.category] || ev.category)}</span>
          <button class="icon-btn ${ev.is_bookmarked ? 'active' : ''}" data-bookmark-id="${ev.id}" title="${ev.is_bookmarked ? 'Kaydı kaldır' : 'Kaydet'}">
            ${ev.is_bookmarked ? '★' : '☆'}
          </button>
        </div>
      </div>

      <h3 class="event-title" data-open-modal="${ev.id}">${esc(ev.title)}</h3>
      ${ev.description ? `<p class="event-desc">${esc(ev.description)}</p>` : ''}

      <div class="event-meta-row">
        <span class="meta-pill mono">📅 ${esc(formatDate(ev.start_date))}${countdown ? ` · <strong>${esc(countdown)}</strong>` : ''}</span>
        <span class="format-tag format-${esc(ev.format)}">${esc(FORMAT_LABELS[ev.format] || ev.format)}</span>
        ${ev.prizes ? `<span class="prize-tag">🏆 ${esc(ev.prizes)}</span>` : ''}
      </div>

      <div class="tag-list">${tagsHtml}</div>

      <div class="event-card-footer">
        <span class="source-note">${esc(ev.source_name)}</span>
        <div class="card-actions">
          <button class="btn-link" data-open-modal="${ev.id}">Detay</button>
          <a class="btn-link" href="/api/events/${ev.id}/ics" download>Takvim (.ics)</a>
          <a class="btn btn-sm btn-secondary" href="${esc(ev.url)}" target="_blank" rel="noopener noreferrer">Etkinliğe Git ↗</a>
        </div>
      </div>
    </article>
  `;
}

// Event Modal
function openEventModal(eventId) {
  const ev = state.eventsCache.find((e) => e.id === Number(eventId));
  if (!ev) return;

  const rankClass = ev.university_rank <= 50 ? 'top50' : '';
  $('modal-uni-row').innerHTML = `
    <div class="uni-identity">
      <span class="rank-badge ${rankClass}">Dünya #${ev.university_rank}</span>
      <strong>${esc(ev.university_name)}</strong>
      <span class="country-code">${esc(ev.country_name || ev.country_code)}</span>
      <span class="cat-badge cat-${esc(ev.category)}">${esc(CAT_LABELS[ev.category] || ev.category)}</span>
    </div>`;

  $('modal-title').textContent = ev.title;
  $('modal-meta').innerHTML = `
    <span class="mono">📅 ${esc(formatDate(ev.start_date))}${ev.end_date ? ` – ${esc(formatDate(ev.end_date))}` : ''}</span>
    <span class="format-tag format-${esc(ev.format)}">${esc(FORMAT_LABELS[ev.format] || ev.format)}</span>
    ${ev.location ? `<span>📍 ${esc(ev.location)}</span>` : ''}
    ${ev.prizes ? `<span class="prize-tag">🏆 ${esc(ev.prizes)}</span>` : ''}
  `;
  $('modal-desc').textContent = ev.description || 'Açıklama detayları için etkinlik sayfasını ziyaret edebilirsiniz.';
  $('modal-tags').innerHTML = (ev.tags || []).map((t) => `<span class="tech-tag">${esc(t)}</span>`).join('');
  $('modal-match-note').textContent = `Kaynak: ${ev.source_name} · İlk 1000 Eşleşme Nedeni: ${ev.match_reason || 'Resmi Üniversite Dizini'} · Keşfedilme: ${formatDateTime(ev.discovered_at)}`;

  $('modal-actions').innerHTML = `
    <a class="btn btn-primary" href="${esc(ev.url)}" target="_blank" rel="noopener noreferrer">Resmi Sayfaya Git ↗</a>
    <a class="btn btn-secondary" href="/api/events/${ev.id}/ics" download>Takvime Ekle (.ics)</a>
    <button class="btn btn-secondary" id="modal-test-notify" data-event-id="${ev.id}">Bu Etkinliği Test Bildir</button>
    <button class="btn btn-secondary" id="modal-watch-uni" data-uni-id="${ev.university_id}">
      ${ev.university_watched ? '★ Üniversite Takipte' : '☆ Üniversiteyi Takip Et'}
    </button>
  `;

  $('event-modal').classList.remove('hidden');
}

function closeEventModal() {
  $('event-modal').classList.add('hidden');
}

// Top 1000 Universities View
async function loadUniversities() {
  const f = state.unisFilter;
  const params = new URLSearchParams({
    q: f.q,
    tier: f.tier,
    country: f.country,
    hasEventsOnly: String(f.hasEventsOnly),
    watchedOnly: String(f.watchedOnly),
    page: String(f.page),
    limit: '50',
  });

  const tbody = $('universities-tbody');
  try {
    const data = await api(`/api/universities?${params}`);
    $('unis-result-summary').textContent = `Toplam ${data.total} üniversite listeleniyor (Sayfa ${data.page} / ${data.totalPages})`;

    if (!data.items.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--ink-muted);">Filtreye uygun üniversite bulunamadı.</td></tr>`;
      $('unis-pagination').innerHTML = '';
      return;
    }

    tbody.innerHTML = data.items
      .map((u) => {
        const rankClass = u.rank <= 50 ? 'top50' : '';
        return `
          <tr>
            <td><span class="rank-badge ${rankClass}">#${u.rank}</span></td>
            <td>
              <strong>${esc(u.name)}</strong>
              ${u.acronyms?.length ? `<span class="country-code" style="margin-left:6px;">(${esc(u.acronyms.slice(0, 2).join(', '))})</span>` : ''}
            </td>
            <td>${esc(u.country_name || u.country_code)}</td>
            <td>${u.homepage_url ? `<a href="${esc(u.homepage_url)}" target="_blank" rel="noopener noreferrer" class="mono" style="font-size:12px;">${esc(u.domain || u.homepage_url)}</a>` : '—'}</td>
            <td>
              ${
                u.event_count > 0
                  ? `<button class="btn-link mono" data-jump-uni="${u.id}" data-uni-label="${esc(u.name)}">${u.event_count} etkinlik →</button>`
                  : `<span class="muted-text">0</span>`
              }
            </td>
            <td style="text-align:right;">
              <button class="btn btn-sm ${u.is_watched ? 'btn-accent' : 'btn-secondary'}" data-watch-uni-id="${u.id}">
                ${u.is_watched ? '★ Takipte' : '☆ Takip Et'}
              </button>
            </td>
          </tr>`;
      })
      .join('');

    renderPagination($('unis-pagination'), data.page, data.totalPages, (p) => {
      state.unisFilter.page = p;
      loadUniversities();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6">${esc(err.message)}</td></tr>`;
  }
}

// Pagination Helper
function renderPagination(container, current, totalPages, onPage) {
  if (totalPages <= 1) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = `
    <button class="btn btn-sm btn-secondary" ${current <= 1 ? 'disabled' : ''} data-pg="${current - 1}">← Önceki</button>
    <span class="mono muted-text">Sayfa ${current} / ${totalPages}</span>
    <button class="btn btn-sm btn-secondary" ${current >= totalPages ? 'disabled' : ''} data-pg="${current + 1}">Sonraki →</button>
  `;
  container.querySelectorAll('button[data-pg]').forEach((b) => {
    b.addEventListener('click', () => onPage(Number(b.dataset.pg)));
  });
}

// Notifications & Multi-Channel Settings
async function loadNotifications() {
  const listEl = $('notifications-list');
  try {
    const data = await api('/api/notifications');
    if (!data.items.length) {
      listEl.innerHTML = `<div class="muted-text" style="padding:20px;text-align:center;">Henüz bildirim bulunmuyor. Yeni etkinlikler aktarıldıkça burada görünecek.</div>`;
      return;
    }

    listEl.innerHTML = data.items
      .map(
        (n) => `
      <div class="notif-item ${n.is_read ? '' : 'unread'}" data-notif-id="${n.id}" data-notif-url="${esc(n.event_url || '')}">
        <div class="notif-item-top">
          <span>${esc(n.title)}</span>
          <span class="mono" style="font-size:11px;color:var(--ink-muted);">${esc(formatDateTime(n.created_at))}</span>
        </div>
        <div class="notif-item-body">${esc(n.body)}</div>
        <div class="notif-item-foot">
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            ${(n.channels_sent || []).map((c) => `<span class="channel-pill">${esc(CHANNEL_LABELS[c] || c)}</span>`).join('')}
          </div>
          ${n.event_url ? `<a href="${esc(n.event_url)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">Etkinliği Aç ↗</a>` : ''}
        </div>
      </div>`
      )
      .join('');
  } catch (err) {
    listEl.innerHTML = `<div class="muted-text">${esc(err.message)}</div>`;
  }
}

async function loadDeliveryLogs() {
  const tbody = $('delivery-logs-tbody');
  try {
    const logs = await api('/api/notification-logs');
    if (!logs.length) {
      tbody.innerHTML = `<tr><td colspan="4" class="muted-text" style="text-align:center;padding:18px;">Henüz gönderim kaydı yok.</td></tr>`;
      return;
    }
    tbody.innerHTML = logs
      .map(
        (l) => `
      <tr>
        <td class="mono">${esc(formatDateTime(l.created_at))}</td>
        <td><span class="channel-pill">${esc(CHANNEL_LABELS[l.channel] || l.channel)}</span></td>
        <td><span class="status-badge status-${esc(l.status)}">${esc(l.status === 'sent' ? 'Gönderildi' : l.status === 'failed' ? 'Hata' : 'Atlandı')}</span></td>
        <td>${esc(l.detail)}</td>
      </tr>`
      )
      .join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="4">${esc(err.message)}</td></tr>`;
  }
}

async function loadSettingsIntoForm() {
  try {
    const s = await api('/api/settings');
    state.settings = s;

    // Rules
    $('rule-max-rank').value = String(s.rules?.maxRank || 1000);
    $('rule-keywords').value = (s.rules?.keywords || []).join(', ');
    $('rule-only-online').checked = Boolean(s.rules?.onlyOnline);
    $('rule-only-watched').checked = Boolean(s.rules?.onlyWatchedUniversities);
    const cats = new Set(s.rules?.categories || []);
    document.querySelectorAll('#rule-categories input[type="checkbox"]').forEach((cb) => {
      cb.checked = cats.has(cb.value);
    });

    // Channels
    $('ch-inapp-enabled').checked = s.channels?.inApp?.enabled !== false;
    $('ch-inapp-push').checked = s.channels?.inApp?.browserPush !== false;

    $('ch-email-enabled').checked = Boolean(s.channels?.email?.enabled);
    $('ch-email-host').value = s.channels?.email?.host || 'smtp.gmail.com';
    $('ch-email-port').value = s.channels?.email?.port || 587;
    $('ch-email-user').value = s.channels?.email?.user || '';
    $('ch-email-pass').value = s.channels?.email?.pass || '';
    $('ch-email-to').value = s.channels?.email?.to || '';
    $('ch-email-secure').checked = Boolean(s.channels?.email?.secure);

    $('ch-telegram-enabled').checked = Boolean(s.channels?.telegram?.enabled);
    $('ch-telegram-token').value = s.channels?.telegram?.botToken || '';
    $('ch-telegram-chatid').value = s.channels?.telegram?.chatId || '';

    $('ch-discord-enabled').checked = Boolean(s.channels?.discord?.enabled);
    $('ch-discord-webhook').value = s.channels?.discord?.webhookUrl || '';

    // Sync config
    $('sync-auto-enabled').checked = s.sync?.autoSyncEnabled !== false;
    $('sync-interval').value = String(s.sync?.intervalMinutes || 60);

    updateBrowserPushStatus();
  } catch (err) {
    console.error('Settings load error:', err);
  }
}

function collectSettingsFromForm() {
  const categories = Array.from(document.querySelectorAll('#rule-categories input[type="checkbox"]:checked')).map((cb) => cb.value);
  const keywords = $('rule-keywords')
    .value.split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  return {
    rules: {
      maxRank: Number($('rule-max-rank').value) || 1000,
      categories,
      keywords,
      onlyOnline: $('rule-only-online').checked,
      onlyWatchedUniversities: $('rule-only-watched').checked,
    },
    channels: {
      inApp: {
        enabled: $('ch-inapp-enabled').checked,
        browserPush: $('ch-inapp-push').checked,
      },
      email: {
        enabled: $('ch-email-enabled').checked,
        host: $('ch-email-host').value.trim(),
        port: Number($('ch-email-port').value) || 587,
        secure: $('ch-email-secure').checked,
        user: $('ch-email-user').value.trim(),
        pass: $('ch-email-pass').value,
        from: $('ch-email-user').value.trim(),
        to: $('ch-email-to').value.trim(),
      },
      telegram: {
        enabled: $('ch-telegram-enabled').checked,
        botToken: $('ch-telegram-token').value.trim(),
        chatId: $('ch-telegram-chatid').value.trim(),
      },
      discord: {
        enabled: $('ch-discord-enabled').checked,
        webhookUrl: $('ch-discord-webhook').value.trim(),
      },
    },
  };
}

function updateBrowserPushStatus() {
  const el = $('browser-push-status');
  if (!('Notification' in window)) {
    el.textContent = 'Bu tarayıcı Web Notifications desteklemiyor.';
    return;
  }
  const perm = Notification.permission;
  if (perm === 'granted') el.textContent = 'Tarayıcı bildirim izni: Verildi ✓';
  else if (perm === 'denied') el.textContent = 'Tarayıcı bildirim izni: Engellendi';
  else el.textContent = 'Tarayıcı bildirim izni: Henüz istenmedi';
}

async function requestBrowserPushPermission() {
  if (!('Notification' in window)) {
    showToast('Desteklenmiyor', 'Tarayıcınız Web Notifications API desteklemiyor.');
    return;
  }
  const perm = await Notification.requestPermission();
  updateBrowserPushStatus();
  if (perm === 'granted') {
    showToast('Tarayıcı Bildirimleri Aktif', 'Yeni etkinlikler algılandığında masaüstü bildirimi alacaksınız.');
    new Notification('UniRadar Hazır', {
      body: 'Dünya İlk 1000 üniversite yazılım etkinlik bildirimleri etkinleştirildi.',
    });
  } else {
    showToast('İzin Verilmedi', 'Uygulama içi bildirimler çalışmaya devam edecektir.');
  }
}

// Sources & Sync Logs
async function loadSources() {
  const tbody = $('sources-tbody');
  try {
    const list = await api('/api/sources');
    const active = list.filter((s) => s.enabled).length;
    $('sources-count-label').textContent = `${active} / ${list.length} kaynak aktif`;

    tbody.innerHTML = list
      .map(
        (s) => `
      <tr>
        <td>
          <label class="toggle-switch">
            <input type="checkbox" ${s.enabled ? 'checked' : ''} data-toggle-source="${esc(s.id)}" />
            <span class="toggle-slider"></span>
          </label>
        </td>
        <td>
          <strong>${esc(s.name)}</strong>
          ${s.last_error ? `<div style="font-size:11.5px;color:var(--crimson);">${esc(s.last_error.slice(0, 90))}</div>` : ''}
        </td>
        <td><span class="channel-pill">${esc(SOURCE_TYPE_LABELS[s.type] || s.type)}</span></td>
        <td class="mono">${s.last_count ?? 0}</td>
        <td class="mono">${esc(formatDateTime(s.last_sync_at))}</td>
        <td style="text-align:right;white-space:nowrap;">
          <button class="btn btn-sm btn-secondary" data-sync-source="${esc(s.id)}">Aktar</button>
          ${s.is_custom ? `<button class="btn btn-sm btn-secondary" data-delete-source="${esc(s.id)}" style="color:var(--crimson);">Sil</button>` : ''}
        </td>
      </tr>`
      )
      .join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6">${esc(err.message)}</td></tr>`;
  }
}

async function loadSyncLogs() {
  const tbody = $('sync-logs-tbody');
  try {
    const logs = await api('/api/sync/logs');
    if (!logs.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="muted-text" style="text-align:center;padding:18px;">Henüz aktarım geçmişi yok.</td></tr>`;
      return;
    }
    const trigMap = { startup: 'Başlangıç', scheduled: 'Otomatik', manual: 'Manuel' };
    tbody.innerHTML = logs
      .map(
        (l) => `
      <tr>
        <td class="mono">${esc(formatDateTime(l.started_at))}</td>
        <td>${esc(trigMap[l.trigger_type] || l.trigger_type)}</td>
        <td><span class="status-badge status-${esc(l.status)}">${esc(l.status)}</span></td>
        <td class="mono">${l.items_scanned}</td>
        <td class="mono">${l.events_matched}</td>
        <td class="mono"><strong>+${l.events_added}</strong></td>
        <td class="mono">${l.notifications_sent}</td>
        <td class="mono">${l.duration_ms ? `${(l.duration_ms / 1000).toFixed(1)}s` : '—'}</td>
      </tr>`
      )
      .join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8">${esc(err.message)}</td></tr>`;
  }
}

async function triggerSync(sourceId = null) {
  try {
    setSyncVisual(true, sourceId ? 'Seçili kaynak aktarılıyor...' : 'Tüm canlı üniversite kaynakları taranıyor...', 8);
    await api('/api/sync/run', {
      method: 'POST',
      body: JSON.stringify(sourceId ? { sourceId } : {}),
    });
  } catch (err) {
    setSyncVisual(false);
    showToast('Aktarım Hatası', err.message);
  }
}

// Real-time Server-Sent Events (SSE)
function connectSse() {
  const es = new EventSource('/api/stream');

  es.addEventListener('connected', (e) => {
    const data = JSON.parse(e.data);
    if (data.syncRunning) {
      setSyncVisual(true, 'Otomatik veri aktarımı devam ediyor...', 20);
    }
  });

  es.addEventListener('sync:start', (e) => {
    const d = JSON.parse(e.data);
    setSyncVisual(true, `${d.totalSources} canlı üniversite kaynağı taranıyor...`, 5);
  });

  es.addEventListener('sync:source', (e) => {
    const d = JSON.parse(e.data);
    const msg = d.status === 'ok'
      ? `${d.sourceName}: ${d.matched} etkinlik eşleşti (+${d.added} yeni)`
      : `${d.sourceName}: erişim hatası`;
    setSyncVisual(true, msg, d.progress || 50);
  });

  es.addEventListener('sync:complete', (e) => {
    const d = JSON.parse(e.data);
    setSyncVisual(false);
    showToast('Otomatik Aktarım Tamamlandı', d.summary);
    loadStats();
    loadCountries();
    if (state.view === 'events') loadEvents();
    if (state.view === 'sync') {
      loadSources();
      loadSyncLogs();
    }
    if (state.view === 'notifications') {
      loadNotifications();
      loadDeliveryLogs();
    }
  });

  es.addEventListener('notification:new', (e) => {
    const n = JSON.parse(e.data);
    showToast(n.title, n.body);
    loadStats();
    if (state.view === 'notifications') {
      loadNotifications();
      loadDeliveryLogs();
    }
    // Fire native browser desktop notification if granted & enabled
    if (
      'Notification' in window &&
      Notification.permission === 'granted' &&
      state.settings?.channels?.inApp?.browserPush !== false
    ) {
      try {
        const bn = new Notification(n.title, { body: n.body });
        if (n.event_url) bn.onclick = () => window.open(n.event_url, '_blank');
      } catch {
        // ignore notification errors in sandboxed contexts
      }
    }
  });
}

// Event Listeners Binding
function bindEvents() {
  // Navigation
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  $('brand-home').addEventListener('click', () => switchView('events'));

  // Sync trigger buttons
  $('btn-sync-now').addEventListener('click', () => triggerSync());
  $('btn-sync-from-tab').addEventListener('click', () => triggerSync());

  // Event filters
  $('event-search').addEventListener(
    'input',
    debounce((e) => {
      state.eventsFilter.q = e.target.value;
      state.eventsFilter.page = 1;
      loadEvents();
    }, 240)
  );

  $('event-category-pills').addEventListener('click', (e) => {
    const btn = e.target.closest('.pill');
    if (!btn) return;
    $('event-category-pills').querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    state.eventsFilter.category = btn.dataset.cat;
    state.eventsFilter.page = 1;
    loadEvents();
  });

  $('filter-max-rank').addEventListener('change', (e) => {
    state.eventsFilter.maxRank = e.target.value;
    state.eventsFilter.page = 1;
    loadEvents();
  });
  $('filter-format').addEventListener('change', (e) => {
    state.eventsFilter.format = e.target.value;
    state.eventsFilter.page = 1;
    loadEvents();
  });
  $('filter-country').addEventListener('change', (e) => {
    state.eventsFilter.country = e.target.value;
    state.eventsFilter.page = 1;
    loadEvents();
  });
  $('filter-sort').addEventListener('change', (e) => {
    state.eventsFilter.sort = e.target.value;
    state.eventsFilter.page = 1;
    loadEvents();
  });

  $('toggle-watched-only').addEventListener('click', (e) => {
    state.eventsFilter.watchedOnly = !state.eventsFilter.watchedOnly;
    e.currentTarget.classList.toggle('active', state.eventsFilter.watchedOnly);
    e.currentTarget.setAttribute('aria-pressed', String(state.eventsFilter.watchedOnly));
    state.eventsFilter.page = 1;
    loadEvents();
  });

  $('toggle-bookmarked-only').addEventListener('click', (e) => {
    state.eventsFilter.bookmarked = !state.eventsFilter.bookmarked;
    e.currentTarget.classList.toggle('active', state.eventsFilter.bookmarked);
    e.currentTarget.setAttribute('aria-pressed', String(state.eventsFilter.bookmarked));
    state.eventsFilter.page = 1;
    loadEvents();
  });

  $('btn-clear-uni-filter').addEventListener('click', () => {
    state.eventsFilter.universityId = '';
    state.eventsFilter.universityLabel = '';
    state.eventsFilter.page = 1;
    loadEvents();
  });

  // Event grid delegation (bookmark, open modal, filter by uni)
  $('events-grid').addEventListener('click', async (e) => {
    const bmBtn = e.target.closest('[data-bookmark-id]');
    if (bmBtn) {
      const id = bmBtn.dataset.bookmarkId;
      const res = await api(`/api/events/${id}/bookmark`, { method: 'POST' });
      bmBtn.classList.toggle('active', res.is_bookmarked);
      bmBtn.textContent = res.is_bookmarked ? '★' : '☆';
      showToast(res.is_bookmarked ? 'Etkinlik kaydedildi' : 'Kayıt kaldırıldı');
      loadStats();
      return;
    }

    const uniBtn = e.target.closest('[data-filter-uni]');
    if (uniBtn) {
      state.eventsFilter.universityId = uniBtn.dataset.filterUni;
      state.eventsFilter.universityLabel = uniBtn.dataset.uniLabel;
      state.eventsFilter.page = 1;
      loadEvents();
      return;
    }

    const modalTrigger = e.target.closest('[data-open-modal]');
    if (modalTrigger) {
      openEventModal(modalTrigger.dataset.openModal);
    }
  });

  // Modal controls
  $('modal-close').addEventListener('click', closeEventModal);
  $('event-modal').addEventListener('click', (e) => {
    if (e.target === $('event-modal')) closeEventModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeEventModal();
  });

  $('modal-actions').addEventListener('click', async (e) => {
    const testBtn = e.target.closest('#modal-test-notify');
    if (testBtn) {
      testBtn.disabled = true;
      try {
        await api('/api/notifications/test', {
          method: 'POST',
          body: JSON.stringify({ channel: 'all', eventId: Number(testBtn.dataset.eventId) }),
        });
        showToast('Test bildirimi gönderildi', 'Tüm aktif kanallara test bildirimi iletildi.');
      } catch (err) {
        showToast('Test hatası', err.message);
      } finally {
        testBtn.disabled = false;
      }
      return;
    }

    const watchBtn = e.target.closest('#modal-watch-uni');
    if (watchBtn) {
      const id = watchBtn.dataset.uniId;
      const res = await api(`/api/universities/${id}/watch`, { method: 'POST' });
      watchBtn.textContent = res.is_watched ? '★ Üniversite Takipte' : '☆ Üniversiteyi Takip Et';
      showToast(res.is_watched ? 'Üniversite takibe alındı' : 'Üniversite takibi kaldırıldı');
      loadEvents();
    }
  });

  // Universities view filters
  $('uni-search').addEventListener(
    'input',
    debounce((e) => {
      state.unisFilter.q = e.target.value;
      state.unisFilter.page = 1;
      loadUniversities();
    }, 240)
  );

  $('uni-tier-pills').addEventListener('click', (e) => {
    const btn = e.target.closest('.pill');
    if (!btn) return;
    $('uni-tier-pills').querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    state.unisFilter.tier = btn.dataset.tier;
    state.unisFilter.page = 1;
    loadUniversities();
  });

  $('uni-country-filter').addEventListener('change', (e) => {
    state.unisFilter.country = e.target.value;
    state.unisFilter.page = 1;
    loadUniversities();
  });

  $('uni-has-events-only').addEventListener('click', (e) => {
    state.unisFilter.hasEventsOnly = !state.unisFilter.hasEventsOnly;
    e.currentTarget.classList.toggle('active', state.unisFilter.hasEventsOnly);
    state.unisFilter.page = 1;
    loadUniversities();
  });

  $('uni-watched-only').addEventListener('click', (e) => {
    state.unisFilter.watchedOnly = !state.unisFilter.watchedOnly;
    e.currentTarget.classList.toggle('active', state.unisFilter.watchedOnly);
    state.unisFilter.page = 1;
    loadUniversities();
  });

  $('universities-tbody').addEventListener('click', async (e) => {
    const watchBtn = e.target.closest('[data-watch-uni-id]');
    if (watchBtn) {
      const id = watchBtn.dataset.watchUniId;
      const res = await api(`/api/universities/${id}/watch`, { method: 'POST' });
      watchBtn.className = `btn btn-sm ${res.is_watched ? 'btn-accent' : 'btn-secondary'}`;
      watchBtn.textContent = res.is_watched ? '★ Takipte' : '☆ Takip Et';
      showToast(res.is_watched ? 'Üniversite takip listesine eklendi' : 'Takip listesinden çıkarıldı');
      loadStats();
      return;
    }

    const jumpBtn = e.target.closest('[data-jump-uni]');
    if (jumpBtn) {
      state.eventsFilter.universityId = jumpBtn.dataset.jumpUni;
      state.eventsFilter.universityLabel = jumpBtn.dataset.uniLabel;
      state.eventsFilter.page = 1;
      switchView('events');
    }
  });

  // Notifications view actions
  $('btn-enable-browser-push').addEventListener('click', requestBrowserPushPermission);

  $('btn-mark-all-read').addEventListener('click', async () => {
    await api('/api/notifications/read-all', { method: 'POST' });
    loadNotifications();
    loadStats();
    showToast('Tüm bildirimler okundu işaretlendi');
  });

  $('btn-refresh-logs').addEventListener('click', loadDeliveryLogs);

  $('notifications-list').addEventListener('click', async (e) => {
    const item = e.target.closest('[data-notif-id]');
    if (!item) return;
    await api(`/api/notifications/${item.dataset.notifId}/read`, { method: 'POST' });
    item.classList.remove('unread');
    loadStats();
  });

  // Save channel & rule settings
  $('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = collectSettingsFromForm();
    try {
      const res = await api('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
      state.settings = res.settings;
      $('settings-save-status').textContent = `Kaydedildi (${new Date().toLocaleTimeString('tr-TR')})`;
      showToast('Bildirim Ayarları Kaydedildi', 'Yeni kurallar ve kanal kombinasyonu etkinleştirildi.');
      loadStats();
    } catch (err) {
      showToast('Kaydetme Hatası', err.message);
    }
  });

  // Test single or all channels
  const runChannelTest = async (channel) => {
    // Save current form first so latest tokens/webhooks are tested
    try {
      const payload = collectSettingsFromForm();
      await api('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
      const res = await api('/api/notifications/test', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      const summary = Object.entries(res.results || {})
        .map(([k, v]) => `${CHANNEL_LABELS[k] || k}: ${v.status === 'sent' ? 'Gönderildi ✓' : v.status === 'skipped' ? 'Kapalı/Eksik' : `Hata (${v.detail})`}`)
        .join(' · ');
      showToast('Test Sonucu', summary);
      loadNotifications();
      loadDeliveryLogs();
      loadStats();
    } catch (err) {
      showToast('Test Gönderim Hatası', err.message);
    }
  };

  $('btn-test-all-channels').addEventListener('click', () => runChannelTest('all'));
  document.querySelectorAll('[data-test-channel]').forEach((btn) => {
    btn.addEventListener('click', () => runChannelTest(btn.dataset.testChannel));
  });

  // Sync scheduler settings
  $('btn-save-sync-config').addEventListener('click', async () => {
    try {
      await api('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          sync: {
            autoSyncEnabled: $('sync-auto-enabled').checked,
            intervalMinutes: Number($('sync-interval').value) || 60,
          },
        }),
      });
      showToast('Zamanlayıcı Güncellendi', 'Otomatik veri aktarım aralığı kaydedildi.');
      loadStats();
    } catch (err) {
      showToast('Hata', err.message);
    }
  });

  // Source toggles, single sync, custom delete
  $('sources-tbody').addEventListener('change', async (e) => {
    const cb = e.target.closest('[data-toggle-source]');
    if (!cb) return;
    await api(`/api/sources/${cb.dataset.toggleSource}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: cb.checked }),
    });
    loadSources();
    loadStats();
  });

  $('sources-tbody').addEventListener('click', async (e) => {
    const syncBtn = e.target.closest('[data-sync-source]');
    if (syncBtn) {
      triggerSync(syncBtn.dataset.syncSource);
      return;
    }
    const delBtn = e.target.closest('[data-delete-source]');
    if (delBtn) {
      await api(`/api/sources/${delBtn.dataset.deleteSource}`, { method: 'DELETE' });
      showToast('Özel kaynak silindi');
      loadSources();
    }
  });

  // Add custom RSS source
  $('custom-source-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/sources', {
        method: 'POST',
        body: JSON.stringify({
          name: $('custom-src-name').value.trim(),
          url: $('custom-src-url').value.trim(),
          universityName: $('custom-src-uni').value.trim(),
        }),
      });
      $('custom-source-form').reset();
      showToast('Özel RSS Kaynağı Eklendi', 'İlk veri aktarımı arka planda başlatıldı.');
      loadSources();
    } catch (err) {
      showToast('Kaynak Eklenemedi', err.message);
    }
  });
}

// Init
async function init() {
  bindEvents();

  // Intercept .ics links when running statically on GitHub Pages
  document.addEventListener('click', (e) => {
    if (!STATIC_MODE) return;
    const link = e.target.closest('a[href*="/api/events/"][href$="/ics"]');
    if (!link) return;
    e.preventDefault();
    const m = link.getAttribute('href').match(/\/api\/events\/(\d+)\/ics/);
    if (!m) return;
    const ev = staticData?.events?.find((x) => x.id === Number(m[1]));
    if (ev) {
      downloadClientIcs(ev);
      showToast('Takvim dosyası indirildi (.ics)', ev.title);
    }
  });

  await detectModeAndLoadStatic();
  if (!STATIC_MODE) {
    connectSse();
  }
  await Promise.all([loadStats(), loadCountries(), loadSettingsIntoForm()]);
  await loadEvents();
}

init();

