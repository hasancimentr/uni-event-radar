import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.resolve(__dirname, '../../data/top1000-universities.json');

const CWUR_URL = 'https://raw.githubusercontent.com/prasertcbs/basic-dataset/master/cwurData.csv';
const HIPO_URL = 'https://raw.githubusercontent.com/Hipo/university-domains-list/master/world_universities_and_domains.json';

const REGION_DISPLAY = new Intl.DisplayNames(['tr'], { type: 'region' });

const COUNTRY_NAME_TO_CODE = {
  'USA': 'US', 'United States': 'US', 'United Kingdom': 'GB', 'Japan': 'JP',
  'Switzerland': 'CH', 'Israel': 'IL', 'Canada': 'CA', 'France': 'FR',
  'Sweden': 'SE', 'South Korea': 'KR', 'Italy': 'IT', 'Germany': 'DE',
  'Netherlands': 'NL', 'Finland': 'FI', 'Norway': 'NO', 'Australia': 'AU',
  'Denmark': 'DK', 'Singapore': 'SG', 'Russia': 'RU', 'China': 'CN',
  'Taiwan': 'TW', 'Belgium': 'BE', 'South Africa': 'ZA', 'Spain': 'ES',
  'Brazil': 'BR', 'Hong Kong': 'HK', 'Ireland': 'IE', 'Austria': 'AT',
  'New Zealand': 'NZ', 'Portugal': 'PT', 'Thailand': 'TH', 'Czech Republic': 'CZ',
  'Malaysia': 'MY', 'India': 'IN', 'Greece': 'GR', 'Mexico': 'MX',
  'Hungary': 'HU', 'Argentina': 'AR', 'Turkey': 'TR', 'Türkiye': 'TR',
  'Poland': 'PL', 'Saudi Arabia': 'SA', 'Chile': 'CL', 'Iceland': 'IS',
  'Slovenia': 'SI', 'Estonia': 'EE', 'Lebanon': 'LB', 'Croatia': 'HR',
  'Colombia': 'CO', 'Slovak Republic': 'SK', 'Slovakia': 'SK', 'Iran': 'IR',
  'Egypt': 'EG', 'Serbia': 'RS', 'Bulgaria': 'BG', 'Lithuania': 'LT',
  'Uganda': 'UG', 'United Arab Emirates': 'AE', 'Uruguay': 'UY', 'Cyprus': 'CY',
  'Romania': 'RO', 'Puerto Rico': 'PR', 'Pakistan': 'PK', 'Vietnam': 'VN',
};

function countryNameTr(code, fallback) {
  if (!code) return fallback || 'Bilinmiyor';
  try {
    return REGION_DISPLAY.of(code.toUpperCase()) || fallback || code;
  } catch {
    return fallback || code;
  }
}

function normalizeName(str) {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

const EXTRA_ALIASES = {
  'Massachusetts Institute of Technology': ['MIT', 'HackMIT', 'MIT CSAIL'],
  'Stanford University': ['Stanford', 'TreeHacks', 'Stanford CS'],
  'Harvard University': ['Harvard', 'HackHarvard', 'Harvard SEAS'],
  'University of California, Berkeley': ['UC Berkeley', 'Berkeley', 'CalHacks', 'Cal Hacks', 'Berkeley EECS'],
  'Carnegie Mellon University': ['CMU', 'TartanHacks', 'Carnegie Mellon'],
  'University of Oxford': ['Oxford', 'Oxford University', 'OxHack'],
  'University of Cambridge': ['Cambridge', 'Cambridge University', 'Hex Cambridge'],
  'Swiss Federal Institute of Technology in Zurich': ['ETH Zurich', 'ETH', 'ETHZ', 'ETH Zürich', 'VIScon'],
  'Swiss Federal Institute of Technology in Lausanne': ['EPFL', 'École Polytechnique Fédérale de Lausanne', 'LauzHack'],
  'California Institute of Technology': ['Caltech', 'Hacktech'],
  'University of Michigan, Ann Arbor': ['UMich', 'University of Michigan', 'MHacks'],
  'Cornell University': ['Cornell', 'BigRedHacks', 'BigRed//Hacks'],
  'University of Pennsylvania': ['UPenn', 'Penn', 'PennApps'],
  'Columbia University': ['Columbia', 'DevFest Columbia'],
  'Princeton University': ['Princeton', 'HackPrinceton'],
  'Yale University': ['Yale', 'YHack'],
  'Georgia Institute of Technology': ['Georgia Tech', 'GT', 'HackGT'],
  'University of Illinois at Urbana–Champaign': ['UIUC', 'HackIllinois', 'University of Illinois Urbana-Champaign'],
  'University of Illinois at Urbana-Champaign': ['UIUC', 'HackIllinois', 'University of Illinois Urbana-Champaign'],
  'University of Texas at Austin': ['UT Austin', 'HackTX', 'The University of Texas at Austin'],
  'University of Washington - Seattle': ['University of Washington', 'UW', 'DubHacks'],
  'University of Waterloo': ['Waterloo', 'UWaterloo', 'Hack the North'],
  'University of Toronto': ['UofT', 'UofTHacks'],
  'Imperial College London': ['Imperial', 'IC Hack', 'ICHack'],
  'University College London': ['UCL'],
  'University of California, Los Angeles': ['UCLA', 'LA Hacks', 'LAHacks'],
  'University of California, San Diego': ['UCSD', 'SD Hacks', 'TritonHacks'],
  'University of Southern California': ['USC', 'HackSC'],
  'New York University': ['NYU', 'HackNYU'],
  'Duke University': ['Duke', 'HackDuke'],
  'Brown University': ['Brown', 'Hack@Brown'],
  'Purdue University, West Lafayette': ['Purdue', 'Purdue University', 'BoilerMake'],
  'University of Maryland, College Park': ['UMD', 'Bitcamp', 'Technica'],
  'University of North Carolina at Chapel Hill': ['UNC', 'HackNC'],
  'Virginia Polytechnic Institute and State University': ['Virginia Tech', 'VTHacks'],
  'University of British Columbia': ['UBC', 'nwHacks'],
  'McGill University': ['McGill', 'McHacks'],
  'National University of Singapore': ['NUS', 'Hack&Roll'],
  'Nanyang Technological University': ['NTU', 'NTU Singapore'],
  'Technical University of Munich': ['TUM', 'hackaTUM', 'TU Munich'],
  'Delft University of Technology': ['TU Delft'],
  'KAIST': ['Korea Advanced Institute of Science and Technology'],
  'Korea Advanced Institute of Science and Technology (KAIST)': ['KAIST'],
  'Middle East Technical University': ['METU', 'ODTÜ', 'ODTU', 'Orta Doğu Teknik Üniversitesi'],
  'Istanbul Technical University': ['ITU', 'İTÜ', 'İstanbul Teknik Üniversitesi'],
  'Boğaziçi University': ['BOUN', 'Boğaziçi Üniversitesi', 'Bogazici University'],
  'Bogazici University': ['BOUN', 'Boğaziçi University', 'Boğaziçi Üniversitesi'],
  'Hacettepe University': ['Hacettepe', 'Hacettepe Üniversitesi'],
  'Istanbul University': ['İÜ', 'İstanbul Üniversitesi'],
  'Ankara University': ['AÜ', 'Ankara Üniversitesi'],
  'Ege University': ['Ege Üniversitesi'],
  'Bilkent University': ['Bilkent', 'İhsan Doğramacı Bilkent Üniversitesi'],
  'Koç University': ['Koç Üniversitesi', 'Koc University'],
  'Sabancı University': ['Sabancı Üniversitesi', 'Sabanci University'],
  'Gazi University': ['Gazi Üniversitesi'],
  'Dokuz Eylül University': ['Dokuz Eylül Üniversitesi'],
};

function generateAcronym(name) {
  const stop = new Set(['of', 'the', 'at', 'in', 'and', 'for', 'on', 'de', 'la', 'du', 'des', 'der', 'und', 'di', 'da']);
  const words = name.replace(/[,()–-]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 6) return '';
  const letters = words
    .filter((w) => !stop.has(w.toLowerCase()))
    .map((w) => w[0].toUpperCase())
    .join('');
  return letters.length >= 3 && letters.length <= 6 ? letters : '';
}

export async function fetchTop1000Universities() {
  const [cwurRes, hipoRes] = await Promise.all([
    fetch(CWUR_URL, { headers: { 'User-Agent': 'UniEventRadar/1.0' } }),
    fetch(HIPO_URL, { headers: { 'User-Agent': 'UniEventRadar/1.0' } }),
  ]);

  if (!cwurRes.ok) throw new Error(`CWUR fetch failed: HTTP ${cwurRes.status}`);
  if (!hipoRes.ok) throw new Error(`HipoLabs fetch failed: HTTP ${hipoRes.status}`);

  const [cwurText, hipoList] = await Promise.all([cwurRes.text(), hipoRes.json()]);

  // Build lookup index for HipoLabs university domains
  const hipoByNorm = new Map();
  for (const h of hipoList) {
    const key = normalizeName(h.name);
    if (!hipoByNorm.has(key)) {
      hipoByNorm.set(key, h);
    }
  }

  // Parse CWUR CSV and pick latest year that has 1000 entries
  const lines = cwurText.trim().split(/\r?\n/);
  const headers = parseCsvLine(lines[0]);
  const idx = Object.fromEntries(headers.map((h, i) => [h.trim(), i]));

  const byYear = new Map();
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const year = cols[idx.year];
    if (!year) continue;
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(cols);
  }

  const latestYear = Array.from(byYear.keys())
    .filter((y) => byYear.get(y).length >= 1000)
    .sort((a, b) => Number(b) - Number(a))[0];

  const rows = byYear.get(latestYear).slice(0, 1000);
  const universities = [];

  for (const cols of rows) {
    const rank = Number(cols[idx.world_rank]);
    const name = cols[idx.institution].trim();
    const countryRaw = cols[idx.country].trim();
    const score = Number(cols[idx.score]) || 0;
    const norm = normalizeName(name);

    // Try exact match or relaxed match in HipoLabs
    let hipo = hipoByNorm.get(norm);
    if (!hipo) {
      const relaxed = norm
        .replace(/^the /, '')
        .replace(/ ann arbor$/, '')
        .replace(/ seattle$/, '')
        .replace(/ west lafayette$/, '')
        .replace(/ college park$/, '');
      hipo = hipoByNorm.get(relaxed);
    }

    const countryCode = hipo?.alpha_two_code || COUNTRY_NAME_TO_CODE[countryRaw] || '';
    const domain = (hipo?.domains?.[0] || '').toLowerCase();
    const homepageUrl = hipo?.web_pages?.[0] || (domain ? `https://${domain}` : '');

    const extra = EXTRA_ALIASES[name] || [];
    const autoAcronym = generateAcronym(name);
    const acronyms = Array.from(
      new Set([
        ...extra.filter((a) => a.length <= 8 && !a.includes(' ')),
        ...(autoAcronym ? [autoAcronym] : []),
      ])
    );
    const alternatives = Array.from(new Set([...extra]));

    universities.push({
      rank,
      openalex_id: `cwur-${rank}`,
      name,
      country_code: countryCode.toUpperCase(),
      country_name: countryNameTr(countryCode, countryRaw),
      city: '',
      homepage_url: homepageUrl,
      domain,
      acronyms,
      alternatives,
      h_index: Math.round(score),
      cited_by_count: Number(cols[idx.citations]) || 0,
      works_count: Number(cols[idx.publications]) || 0,
    });
  }

  // Sort strictly 1..1000
  universities.sort((a, b) => a.rank - b.rank);

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(
    OUT_FILE,
    JSON.stringify(
      {
        source: `CWUR World University Rankings Top 1000 + HipoLabs Domains Registry`,
        fetched_at: new Date().toISOString(),
        count: universities.length,
        universities,
      },
      null,
      2
    )
  );

  return universities;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log('Fetching Top 1000 World Universities (CWUR + HipoLabs)...');
  fetchTop1000Universities()
    .then((unis) => {
      console.log(`Saved ${unis.length} universities to ${OUT_FILE}`);
      console.log('Top 10:', unis.slice(0, 10).map((u) => `#${u.rank} ${u.name} (${u.country_code}, ${u.domain || '-'})`).join('\n  '));
      const tr = unis.filter((u) => u.country_code === 'TR');
      console.log(`Turkish universities in Top 1000 (${tr.length}):`, tr.map((u) => `#${u.rank} ${u.name}`).join(', '));
    })
    .catch((err) => {
      console.error('Failed to fetch universities:', err);
      process.exit(1);
    });
}
