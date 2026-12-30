import * as cheerio from 'cheerio';
import {
  findUniversityByName,
  matchUniversity,
  isSoftwareRelated,
  classifyEventCategory,
  extractSoftwareTags,
  detectFormat,
} from '../universityMatcher.js';

function cleanHtmlText(raw) {
  if (!raw) return '';
  const $ = cheerio.load(`<div>${raw}</div>`);
  return $.text().replace(/\s+/g, ' ').trim();
}

function parseDateSafe(val) {
  if (!val) return null;
  const cleaned = val.trim().replace(/\s+/g, ' ');
  const d = new Date(cleaned);
  if (!Number.isNaN(d.getTime())) return d.toISOString();
  return null;
}

function extractDateFromText(text) {
  if (!text) return null;
  // Matches e.g. "Jan. 26, 2027", "January 15, 2027", "2027-01-20", "15 Jan 2027"
  const patterns = [
    /\b(202[6-9]-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?)\b/,
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z.]*\s+\d{1,2},?\s+202[6-9])\b/i,
    /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z.]*\s+202[6-9])\b/i,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m) {
      const iso = parseDateSafe(m[1].replace(/\./g, ''));
      if (iso) return iso;
    }
  }
  return null;
}

export async function fetchUniversityRssEvents(source) {
  const res = await fetch(source.url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; UniEventRadar/1.0)',
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);
  const xml = await res.text();

  const $ = cheerio.load(xml, { xmlMode: true });
  const items = $('item').length ? $('item').toArray() : $('entry').toArray();
  const hintedUni = source.university_name_hint ? findUniversityByName(source.university_name_hint) : null;

  const events = [];
  const now = Date.now();
  const twoDaysAgo = now - 2 * 24 * 60 * 60 * 1000;
  const maxScanned = Math.min(items.length, 400);

  // Some university feeds are already CS/EECS-specific (e.g. Cambridge CS, Waterloo CS, Berkeley EECS)
  const isAlreadyCsDepartment = /\b(cs|eecs|computer science|bilgisayar bilimleri)\b/i.test(source.name);
  const seenTitles = new Set();

  for (let i = 0; i < maxScanned; i++) {
    const el = $(items[i]);
    const rawTitle = el.find('title').first().text().trim();
    const titleWithDate = cleanHtmlText(rawTitle);
    if (!titleWithDate) continue;

    // Strip leading "Jan 6, 2027: " or trailing ", Jan. 26, 2027" date wrappers
    const cleanTitle = titleWithDate
      .replace(/^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z.]*\s+\d{1,2},?\s*202[6-9]?\s*:\s*/i, '')
      .replace(/,\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z.]*\s+\d{1,2},?\s*\d{0,4}$/i, '')
      .trim();

    const titleKey = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!titleKey || seenTitles.has(titleKey)) continue;

    const link =
      el.find('link').first().text().trim() ||
      el.find('link').first().attr('href') ||
      el.find('guid').first().text().trim() ||
      source.url;

    const rawDesc =
      el.find('description').first().text() ||
      el.find('summary').first().text() ||
      el.find('content').first().text() ||
      '';
    const description = cleanHtmlText(rawDesc).slice(0, 650);

    const categories = el
      .find('category')
      .toArray()
      .map((c) => $(c).text().trim())
      .filter(Boolean);

    // Filter to software/CS/AI/hackathon related events (unless feed is already a CS department feed)
    if (!isAlreadyCsDepartment && !isSoftwareRelated(cleanTitle, description, categories)) {
      continue;
    }

    const dcDate = el.find('dc\\:date, date, startDate, dtstart').first().text().trim();
    const pubDate = el.find('pubDate, published, updated').first().text().trim();
    let startDate =
      parseDateSafe(dcDate) ||
      extractDateFromText(`${titleWithDate} ${description}`) ||
      parseDateSafe(pubDate);

    // Skip events that are clearly far in the past (older than 2 days ago) if date is known
    if (startDate && new Date(startDate).getTime() < twoDaysAgo) {
      const textDate = extractDateFromText(`${titleWithDate} ${description}`);
      if (textDate && new Date(textDate).getTime() >= twoDaysAgo) {
        startDate = textDate;
      } else if (dcDate) {
        continue;
      }
    }

    let university = hintedUni;
    let matchReason = 'Resmi Üniversite Etkinlik Takvimi';
    if (!university) {
      const m = matchUniversity({
        title: cleanTitle,
        organizer: source.name,
        description,
        url: link,
      });
      if (!m) continue;
      university = m.university;
      matchReason = m.reason;
    }

    seenTitles.add(titleKey);

    const location =
      cleanHtmlText(el.find('location, geo\\:location, ev\\:location').first().text()) ||
      (university.country_name ? `${university.name} (${university.country_name})` : university.name);

    const category = classifyEventCategory(cleanTitle, `${description} ${categories.join(' ')}`, source.type);
    const format = detectFormat(location, cleanTitle, description);
    const tags = extractSoftwareTags(cleanTitle, `${description} ${categories.join(' ')}`);

    const guid = el.find('guid, id').first().text().trim() || link || cleanTitle;
    events.push({
      external_key: `rss:${source.id}:${titleKey.slice(0, 120)}`,
      university,
      match_reason: matchReason,
      title: cleanTitle,
      description: description || `${university.name} tarafından düzenlenen yazılım / bilgisayar bilimleri etkinliği.`,
      category,
      format,
      location,
      start_date: startDate,
      end_date: null,
      url: link,
      source_id: source.id,
      source_name: source.name,
      tags,
      prizes: '',
      image_url: el.find('media\\:content, enclosure').first().attr('url') || '',
    });

    if (events.length >= 35) break;
  }

  return { scanned: maxScanned, events };
}
