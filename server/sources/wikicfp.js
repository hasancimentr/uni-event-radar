import * as cheerio from 'cheerio';
import {
  matchUniversity,
  classifyEventCategory,
  extractSoftwareTags,
  detectFormat,
} from '../universityMatcher.js';

const WIKICFP_URLS = [
  'http://www.wikicfp.com/cfp/rss?cat=computer%20science',
  'http://www.wikicfp.com/cfp/rss?cat=software%20engineering',
  'http://www.wikicfp.com/cfp/rss?cat=artificial%20intelligence',
];

function extractDateFromCfp(text) {
  const m = text.match(/((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+202[6-9])/i);
  if (!m) return null;
  const d = new Date(m[1]);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function fetchWikiCfpEvents(source) {
  let scanned = 0;
  const events = [];
  const seen = new Set();

  for (const url of WIKICFP_URLS) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 UniEventRadar/1.0' },
        signal: AbortSignal.timeout(9000),
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const $ = cheerio.load(xml, { xmlMode: true });
      const items = $('item').toArray();
      scanned += items.length;

      for (const node of items) {
        const el = $(node);
        const title = el.find('title').first().text().trim();
        const link = el.find('link').first().text().trim();
        const desc = el.find('description').first().text().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (!title || !link || seen.has(link)) continue;
        seen.add(link);

        const matched = matchUniversity({
          title,
          organizer: '',
          description: desc,
          location: desc,
          url: link,
          allowTownFallback: true,
        });
        if (!matched) continue;

        const startDate = extractDateFromCfp(`${title} ${desc}`);
        const category = classifyEventCategory(title, desc, 'wikicfp');
        const format = detectFormat(desc, title, desc);
        const tags = extractSoftwareTags(title, desc, ['Akademik CFP']);

        events.push({
          external_key: `wikicfp:${link}`,
          university: matched.university,
          match_reason: matched.reason,
          title,
          description: desc.slice(0, 600),
          category,
          format,
          location: matched.university.country_name || 'Uluslararası',
          start_date: startDate,
          end_date: null,
          url: link,
          source_id: source.id,
          source_name: source.name,
          tags,
          prizes: '',
          image_url: '',
        });
      }
    } catch {
      // continue to next WikiCFP category feed
    }
  }

  return { scanned, events };
}
