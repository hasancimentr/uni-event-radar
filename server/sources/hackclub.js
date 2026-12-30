import { matchUniversity, extractSoftwareTags, detectFormat } from '../universityMatcher.js';

export async function fetchHackClubEvents(source) {
  const res = await fetch(source.url, {
    headers: { 'User-Agent': 'UniEventRadar/1.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`HackClub HTTP ${res.status}`);
  const list = await res.json();
  if (!Array.isArray(list)) return { scanned: 0, events: [] };

  const events = [];
  for (const h of list) {
    const title = (h.name || '').trim();
    if (!title) continue;
    const location = [h.city, h.state, h.country].filter(Boolean).join(', ');

    const matched = matchUniversity({
      title,
      organizer: h.name || '',
      description: `${title} hackathon ${location}`,
      location,
      url: h.website || '',
      allowTownFallback: false,
    });
    if (!matched) continue;

    const format = h.virtual ? 'online' : h.hybrid ? 'hybrid' : detectFormat(location, title, '');
    const tags = extractSoftwareTags(title, 'Hackathon', ['Hackathon']);

    events.push({
      external_key: `hackclub:${h.id || title}`,
      university: matched.university,
      match_reason: matched.reason,
      title,
      description: `Hack Club dizininden otomatik aktarılan üniversite bağlantılı hackathon. ${location ? `Konum: ${location}.` : ''}`,
      category: 'hackathon',
      format,
      location: location || (format === 'online' ? 'Çevrimiçi' : ''),
      start_date: h.start || null,
      end_date: h.end || null,
      url: h.website || 'https://hackathons.hackclub.com',
      source_id: source.id,
      source_name: source.name,
      tags,
      prizes: '',
      image_url: h.banner || h.logo || '',
    });
  }

  return { scanned: list.length, events };
}
