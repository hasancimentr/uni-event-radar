import { matchUniversity, extractSoftwareTags, detectFormat } from '../universityMatcher.js';

export async function fetchMlhEvents(source) {
  const res = await fetch(source.url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) UniEventRadar/1.0',
      Accept: 'text/html,application/xhtml+xml',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`MLH HTTP ${res.status}`);
  const html = await res.text();

  const match = html.match(/<script[^>]*data-page="app"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) throw new Error('MLH Inertia JSON payload bulunamadı');

  const payload = JSON.parse(match[1]);
  const upcoming = payload?.props?.upcomingEvents || [];
  const events = [];

  for (const item of upcoming) {
    const title = (item.name || '').trim();
    if (!title) continue;

    const location = (item.location || '').trim();
    const eventUrl = item.url?.startsWith('http')
      ? item.url
      : `https://www.mlh.com${item.url || ''}`;

    const matched = matchUniversity({
      title,
      organizer: item.organizationName || '',
      description: `${title} university collegiate hackathon MLH ${location}`,
      location,
      url: item.websiteUrl || eventUrl,
      allowTownFallback: true,
    });

    if (!matched) continue;

    const startDate = item.startsAt || null;
    const endDate = item.endsAt || null;
    const format = detectFormat(location, title, '', item.formatType || '');
    const tags = extractSoftwareTags(title, 'MLH Collegiate Hackathon', ['Hackathon', 'MLH']);

    events.push({
      external_key: `mlh:${item.id || item.slug || title}`,
      university: matched.university,
      match_reason: matched.reason,
      title,
      description: `Major League Hacking (MLH) 2027 sezonu resmi üniversite hackathonu. ${location ? `Konum: ${location}.` : ''} Format: ${item.formatLabel || format}.`,
      category: 'hackathon',
      format,
      location: location || (format === 'online' ? 'Çevrimiçi' : ''),
      start_date: startDate,
      end_date: endDate,
      url: eventUrl,
      source_id: source.id,
      source_name: source.name,
      tags,
      prizes: '',
      image_url: item.backgroundUrl || item.logoUrl || '',
    });
  }

  return { scanned: upcoming.length, events };
}
