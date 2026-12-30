import { matchUniversity, extractSoftwareTags, detectFormat } from '../universityMatcher.js';

function parseDevpostDates(dateRangeStr) {
  if (!dateRangeStr) return { start: null, end: null };
  const s = dateRangeStr.trim();
  const tryDate = (str) => {
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  };

  // Case 1: Same month e.g. "Jan 09 - 10, 2027"
  let m = s.match(/^([A-Za-z]+)\s+(\d{1,2})\s*-\s*(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    return {
      start: tryDate(`${m[1]} ${m[2]}, ${m[4]}`),
      end: tryDate(`${m[1]} ${m[3]}, ${m[4]}`),
    };
  }

  // Case 2: Different months same year e.g. "Jan 30 - Feb 01, 2027"
  m = s.match(/^([A-Za-z]+\s+\d{1,2})\s*-\s*([A-Za-z]+\s+\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    return {
      start: tryDate(`${m[1]}, ${m[3]}`),
      end: tryDate(`${m[2]}, ${m[3]}`),
    };
  }

  // Case 3: Different years e.g. "Nov 11, 2026 - Jan 11, 2027"
  m = s.match(/^([A-Za-z]+\s+\d{1,2},?\s+\d{4})\s*-\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4})$/);
  if (m) {
    return {
      start: tryDate(m[1]),
      end: tryDate(m[2]),
    };
  }

  // Fallback single date (only accept if a 4-digit year is present)
  if (/\d{4}/.test(s)) {
    const single = tryDate(s);
    return { start: single, end: single };
  }
  return { start: null, end: null };
}

function stripHtml(str) {
  return (str || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

export async function fetchDevpostEvents(source) {
  let scanned = 0;
  const events = [];
  const seen = new Set();

  for (let page = 1; page <= 5; page++) {
    const url = `${source.url}?status[]=upcoming&status[]=open&per_page=40&page=${page}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 UniEventRadar/1.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      if (page === 1) throw new Error(`Devpost HTTP ${res.status}`);
      break;
    }
    const json = await res.json();
    const list = json.hackathons || [];
    if (!list.length) break;
    scanned += list.length;

    for (const h of list) {
      if (!h.id || seen.has(h.id)) continue;
      seen.add(h.id);

      const title = (h.title || '').trim();
      const organizer = (h.organization_name || '').trim();
      const location = (h.displayed_location?.location || '').trim();
      const themes = (h.themes || []).map((t) => t.name).filter(Boolean);
      const prizeText = stripHtml(h.prize_amount || '');

      const matched = matchUniversity({
        title,
        organizer,
        description: `${themes.join(' ')} ${h.time_left_to_submission || ''}`,
        location,
        url: h.url || '',
        allowTownFallback: false,
      });

      if (!matched) continue;

      const { start, end } = parseDevpostDates(h.submission_period_dates);
      const format = detectFormat(location, title, '', location.toLowerCase() === 'online' ? 'online' : '');
      const tags = extractSoftwareTags(title, themes.join(' '), ['Hackathon', ...themes.slice(0, 3)]);
      const thumb = h.thumbnail_url
        ? (h.thumbnail_url.startsWith('//') ? `https:${h.thumbnail_url}` : h.thumbnail_url)
        : '';

      events.push({
        external_key: `devpost:${h.id}`,
        university: matched.university,
        match_reason: matched.reason,
        title,
        description: `${organizer ? `Düzenleyen: ${organizer}. ` : ''}${h.submission_period_dates ? `Tarih: ${h.submission_period_dates}. ` : ''}${themes.length ? `Temalar: ${themes.join(', ')}. ` : ''}${h.registrations_count ? `${h.registrations_count} katılımcı kayıtlı.` : ''}`.trim(),
        category: 'hackathon',
        format,
        location: location || 'Online',
        start_date: start,
        end_date: end,
        url: h.url,
        source_id: source.id,
        source_name: source.name,
        tags,
        prizes: prizeText,
        image_url: thumb,
      });
    }

    if (list.length < 40) break;
  }

  return { scanned, events };
}
