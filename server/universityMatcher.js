import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { fetchTop1000Universities } from './scripts/fetchUniversities.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASET_PATH = path.resolve(__dirname, '../data/top1000-universities.json');

export function normalizeText(str) {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Well-known university hackathon & CS club brands mapped directly to Top-1000 institution names
const HACKATHON_BRAND_MAP = [
  ['hackmit', 'Massachusetts Institute of Technology'],
  ['treehacks', 'Stanford University'],
  ['hackharvard', 'Harvard University'],
  ['calhacks', 'University of California, Berkeley'],
  ['cal hacks', 'University of California, Berkeley'],
  ['tartanhacks', 'Carnegie Mellon University'],
  ['hackcmu', 'Carnegie Mellon University'],
  ['pennapps', 'University of Pennsylvania'],
  ['bigredhacks', 'Cornell University'],
  ['bigred hacks', 'Cornell University'],
  ['hackprinceton', 'Princeton University'],
  ['yhack', 'Yale University'],
  ['hackgt', 'Georgia Institute of Technology'],
  ['mhacks', 'University of Michigan, Ann Arbor'],
  ['hackillinois', 'University of Illinois at Urbana–Champaign'],
  ['hacktx', 'University of Texas at Austin'],
  ['dubhacks', 'University of Washington - Seattle'],
  ['hack the north', 'University of Waterloo'],
  ['uofthacks', 'University of Toronto'],
  ['nwhacks', 'University of British Columbia'],
  ['mchacks', 'McGill University'],
  ['hackduke', 'Duke University'],
  ['hacknyu', 'New York University'],
  ['hacksc', 'University of Southern California'],
  ['la hacks', 'University of California, Los Angeles'],
  ['lahacks', 'University of California, Los Angeles'],
  ['sd hacks', 'University of California, San Diego'],
  ['tritonhacks', 'University of California, San Diego'],
  ['hackuci', 'University of California, Irvine'],
  ['hackdavis', 'University of California, Davis'],
  ['sbhacks', 'University of California, Santa Barbara'],
  ['sb hacks', 'University of California, Santa Barbara'],
  ['cruzhacks', 'University of California, Santa Cruz'],
  ['boilermake', 'Purdue University, West Lafayette'],
  ['bitcamp', 'University of Maryland, College Park'],
  ['technica', 'University of Maryland, College Park'],
  ['hacknc', 'University of North Carolina at Chapel Hill'],
  ['vthacks', 'Virginia Polytechnic Institute and State University'],
  ['hack@brown', 'Brown University'],
  ['hackbrown', 'Brown University'],
  ['hacktech', 'California Institute of Technology'],
  ['swamphacks', 'University of Florida'],
  ['knight hacks', 'University of Central Florida'],
  ['knighthacks', 'University of Central Florida'],
  ['shellhacks', 'Florida International University'],
  ['hophacks', 'Johns Hopkins University'],
  ['madhacks', 'University of Wisconsin–Madison'],
  ['hackohio', 'Ohio State University, Columbus'],
  ['hackosu', 'Ohio State University, Columbus'],
  ['spartahack', 'Michigan State University'],
  ['tamuhack', 'Texas A&M University, College Station'],
  ['hackutd', 'University of Texas at Dallas'],
  ['hackrice', 'Rice University'],
  ['vandyhacks', 'Vanderbilt University'],
  ['hoohacks', 'University of Virginia'],
  ['hackumass', 'University of Massachusetts Amherst'],
  ['hackbu', 'Boston University'],
  ['wildhacks', 'Northwestern University'],
  ['steelhacks', 'University of Pittsburgh - Pittsburgh Campus'],
  ['hackru', 'Rutgers University-New Brunswick'],
  ['hackcwru', 'Case Western Reserve University'],
  ['hackdartmouth', 'Dartmouth College'],
  ['hackwashu', 'Washington University in St. Louis'],
  ['hackku', 'University of Kansas'],
  ['qhacks', "Queen's University"],
  ['deltahacks', 'McMaster University'],
  ['hackwestern', 'University of Western Ontario'],
  ['conuhacks', 'Concordia University'],
  ['uottahack', 'University of Ottawa'],
  ['hackatum', 'Technical University of Munich'],
  ['lauzhack', 'Swiss Federal Institute of Technology in Lausanne'],
  ['viscon', 'Swiss Federal Institute of Technology in Zurich'],
  ['ichack', 'Imperial College London'],
  ['ic hack', 'Imperial College London'],
  ['oxhack', 'University of Oxford'],
  ['hex cambridge', 'University of Cambridge'],
  ['hack&roll', 'National University of Singapore'],
  ['hacknroll', 'National University of Singapore'],
  ['hack the burgh', 'University of Edinburgh'],
  ['durhack', 'Durham University'],
  ['hackcambridge', 'University of Cambridge'],
  ['hacknotts', 'University of Nottingham'],
  ['hackmanchester', 'University of Manchester'],
  ['unihack', 'University of Melbourne'],
  ['hackmelbourne', 'University of Melbourne'],
  ['metu', 'Middle East Technical University'],
  ['odtu', 'Middle East Technical University'],
  ['ituhack', 'Istanbul Technical University'],
  ['boun', 'Boğaziçi University'],
  ['bogazici', 'Boğaziçi University'],
  ['bilkent', 'Bilkent University'],
  ['hacettepe', 'Hacettepe University'],
  ['hackthehill', 'University of Ottawa'],
  ['hacklsu', 'Louisiana State University - Baton Rouge'],
  ['hackuga', 'University of Georgia'],
  ['hackisu', 'Iowa State University'],
  ['hackutah', 'University of Utah'],
  ['hackasu', 'Arizona State University'],
  ['sunhacks', 'Arizona State University'],
  ['hackcu', 'University of Colorado Boulder'],
  ['hackgsu', 'Georgia State University'],
  ['hackuta', 'University of Texas at Arlington'],
  ['rowdyhacks', 'University of Texas at San Antonio'],
  ['hackuh', 'University of Houston'],
  ['hacksmu', 'Southern Methodist University'],
  ['hacktcnj', 'Rutgers University-New Brunswick'],
  ['hackrpi', 'Rensselaer Polytechnic Institute'],
  ['brickhack', 'Rochester Institute of Technology'],
  ['hackpsu', 'Pennsylvania State University, University Park'],
  ['hackpitt', 'University of Pittsburgh - Pittsburgh Campus'],
  ['hackuiowa', 'University of Iowa'],
  ['hackminnesota', 'University of Minnesota, Twin Cities'],
  ['gopherhack', 'University of Minnesota, Twin Cities'],
  ['hackumbc', 'University of Maryland, Baltimore County'],
  ['hackny', 'New York University'],
  ['divhacks', 'Columbia University'],
  ['devfest columbia', 'Columbia University'],
  ['hackstony', 'Stony Brook University'],
  ['sbhacks', 'Stony Brook University'],
  ['hackub', 'University at Buffalo, The State University of New York'],
  ['ub hacking', 'University at Buffalo, The State University of New York'],
  ['hackbing', 'Binghamton University'],
  ['hackcats', 'Kansas State University'],
  ['hack cats', 'Kansas State University'],
  ['hacknebraska', 'University of Nebraska–Lincoln'],
  ['cornhacks', 'University of Nebraska–Lincoln'],
  ['hackmizzou', 'University of Missouri–Columbia'],
  ['tigerhacks', 'University of Missouri–Columbia'],
  ['hackokstate', 'Oklahoma State University–Stillwater'],
  ['hacklahoma', 'University of Oklahoma - Norman Campus'],
  ['hackalabama', 'University of Alabama - Tuscaloosa'],
  ['hackauburn', 'Auburn University'],
  ['hackclemson', 'Clemson University'],
  ['cuhackit', 'Clemson University'],
  ['hackusc', 'University of South Carolina - Columbia'],
  ['hacktennessee', 'University of Tennessee, Knoxville'],
  ['volhacks', 'University of Tennessee, Knoxville'],
  ['hackkentucky', 'University of Kentucky'],
  ['catamount', 'University of Vermont'],
  ['hackunh', 'University of New Hampshire'],
  ['hackmaine', 'University of Maine'],
  ['hackdelaware', 'University of Delaware'],
  ['henhacks', 'University of Delaware'],
  ['hackwv', 'West Virginia University'],
  ['hackoregon', 'Oregon State University'],
  ['beaverhacks', 'Oregon State University'],
  ['hackwsu', 'Washington State University, Pullman'],
  ['crimsoncode', 'Washington State University, Pullman'],
];

// City/campus -> Top university fallback ONLY when text explicitly looks like a collegiate/university hackathon (e.g. MLH)
const COLLEGE_TOWN_MAP = {
  'cambridge, massachusetts': 'Massachusetts Institute of Technology',
  'stanford, california': 'Stanford University',
  'berkeley, california': 'University of California, Berkeley',
  'ithaca, new york': 'Cornell University',
  'princeton, new jersey': 'Princeton University',
  'new haven, connecticut': 'Yale University',
  'ann arbor, michigan': 'University of Michigan, Ann Arbor',
  'west lafayette, indiana': 'Purdue University, West Lafayette',
  'urbana, illinois': 'University of Illinois at Urbana–Champaign',
  'champaign, illinois': 'University of Illinois at Urbana–Champaign',
  'college park, maryland': 'University of Maryland, College Park',
  'chapel hill, north carolina': 'University of North Carolina at Chapel Hill',
  'durham, north carolina': 'Duke University',
  'blacksburg, virginia': 'Virginia Polytechnic Institute and State University',
  'charlottesville, virginia': 'University of Virginia',
  'state college, pennsylvania': 'Pennsylvania State University, University Park',
  'gainesville, florida': 'University of Florida',
  'college station, texas': 'Texas A&M University, College Station',
  'austin, texas': 'University of Texas at Austin',
  'waterloo, ontario': 'University of Waterloo',
  'manhattan, kansas': 'Kansas State University',
  'lawrence, kansas': 'University of Kansas',
  'ames, iowa': 'Iowa State University',
  'iowa city, iowa': 'University of Iowa',
  'madison, wisconsin': 'University of Wisconsin–Madison',
  'boulder, colorado': 'University of Colorado Boulder',
  'davis, california': 'University of California, Davis',
  'irvine, california': 'University of California, Irvine',
  'santa barbara, california': 'University of California, Santa Barbara',
  'santa cruz, california': 'University of California, Santa Cruz',
  'la jolla, california': 'University of California, San Diego',
  'pasadena, california': 'California Institute of Technology',
  'palo alto, california': 'Stanford University',
  'hanover, new hampshire': 'Dartmouth College',
  'providence, rhode island': 'Brown University',
  'evanston, illinois': 'Northwestern University',
  'clemson, south carolina': 'Clemson University',
  'oxford, united kingdom': 'University of Oxford',
  'cambridge, united kingdom': 'University of Cambridge',
  'zurich, switzerland': 'Swiss Federal Institute of Technology in Zurich',
  'lausanne, switzerland': 'Swiss Federal Institute of Technology in Lausanne',
  'montreal, quebec': 'McGill University',
  'toronto, ontario': 'University of Toronto',
  'vancouver, british columbia': 'University of British Columbia',
  'hamilton, ontario': 'McMaster University',
  'kingston, ontario': "Queen's University",
  'ottawa, ontario': 'University of Ottawa',
  'edinburgh, united kingdom': 'University of Edinburgh',
  'manchester, united kingdom': 'University of Manchester',
  'munich, germany': 'Technical University of Munich',
  'delft, netherlands': 'Delft University of Technology',
};

let matcherCache = null;

export async function ensureUniversitiesLoaded() {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM universities').get();
  if (countRow.cnt >= 1000) {
    buildMatcherCache();
    return countRow.cnt;
  }

  let data;
  if (fs.existsSync(DATASET_PATH)) {
    data = JSON.parse(fs.readFileSync(DATASET_PATH, 'utf-8'));
  } else {
    const universities = await fetchTop1000Universities();
    data = { universities };
  }

  const insert = db.prepare(`
    INSERT OR REPLACE INTO universities (
      rank, openalex_id, name, country_code, country_name, city,
      homepage_url, domain, acronyms, alternatives, h_index, cited_by_count, works_count, is_watched
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      COALESCE((SELECT is_watched FROM universities WHERE rank = ?), 0)
    )
  `);

  db.exec('BEGIN');
  try {
    for (const u of data.universities) {
      insert.run(
        u.rank,
        u.openalex_id || `cwur-${u.rank}`,
        u.name,
        u.country_code || '',
        u.country_name || '',
        u.city || '',
        u.homepage_url || '',
        u.domain || '',
        JSON.stringify(u.acronyms || []),
        JSON.stringify(u.alternatives || []),
        u.h_index || 0,
        u.cited_by_count || 0,
        u.works_count || 0,
        u.rank
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  buildMatcherCache();
  return data.universities.length;
}

export function buildMatcherCache() {
  const rows = db.prepare('SELECT * FROM universities ORDER BY rank ASC').all();
  const byNormName = new Map();
  const byDomain = new Map();
  const namePatterns = []; // sorted longest first to avoid short false matches
  const aliasPatterns = [];

  for (const row of rows) {
    const uni = {
      ...row,
      acronyms: JSON.parse(row.acronyms || '[]'),
      alternatives: JSON.parse(row.alternatives || '[]'),
    };
    const norm = normalizeText(uni.name);
    byNormName.set(norm, uni);

    // Relaxed name without campus suffix after comma/dash
    const baseName = norm.split(/\s+(?:ann arbor|west lafayette|college park|seattle|columbus|pittsburgh campus)\b/)[0].trim();
    if (baseName.length >= 8 && !byNormName.has(baseName)) {
      byNormName.set(baseName, uni);
    }

    if (uni.domain && uni.domain.length >= 4) {
      byDomain.set(uni.domain.toLowerCase(), uni);
    }

    if (norm.length >= 10) {
      namePatterns.push({ needle: ` ${norm} `, uni, label: uni.name });
    }

    for (const alt of uni.alternatives) {
      const nAlt = normalizeText(alt);
      if (nAlt.length >= 5) {
        aliasPatterns.push({ needle: ` ${nAlt} `, uni, label: alt });
      }
    }
  }

  // Build hackathon brand map resolved to actual DB rows (sorted longest first so VandyHacks beats YHack)
  const brandEntries = [];
  for (const [brand, uniName] of [...HACKATHON_BRAND_MAP, ['bu spark', 'Boston University']]) {
    const uni = byNormName.get(normalizeText(uniName));
    if (uni) {
      brandEntries.push({ brand: normalizeText(brand), uni });
    }
  }
  brandEntries.sort((a, b) => b.brand.length - a.brand.length);

  const townEntries = new Map();
  for (const [town, uniName] of Object.entries(COLLEGE_TOWN_MAP)) {
    const uni = byNormName.get(normalizeText(uniName));
    if (uni) {
      townEntries.set(town.toLowerCase(), uni);
    }
  }

  namePatterns.sort((a, b) => b.needle.length - a.needle.length);
  aliasPatterns.sort((a, b) => b.needle.length - a.needle.length);

  matcherCache = {
    rows,
    byNormName,
    byDomain,
    namePatterns,
    aliasPatterns,
    brandEntries,
    townEntries,
  };
  return matcherCache;
}

export function findUniversityByName(name) {
  if (!matcherCache) buildMatcherCache();
  if (!name) return null;
  const norm = normalizeText(name);
  if (matcherCache.byNormName.has(norm)) return matcherCache.byNormName.get(norm);
  for (const { needle, uni } of matcherCache.namePatterns) {
    if (` ${norm} `.includes(needle)) return uni;
  }
  for (const { needle, uni } of matcherCache.aliasPatterns) {
    if (` ${norm} `.includes(needle)) return uni;
  }
  return null;
}

export function matchUniversity({ title = '', organizer = '', description = '', location = '', url = '', allowTownFallback = false }) {
  if (!matcherCache) buildMatcherCache();

  // 1. Check URL domain against official university domains
  if (url) {
    try {
      const host = new URL(url).hostname.toLowerCase();
      for (const [domain, uni] of matcherCache.byDomain.entries()) {
        if (host === domain || host.endsWith(`.${domain}`)) {
          return { university: uni, reason: `Resmi Alan Adı (${domain})` };
        }
      }
    } catch {
      // ignore invalid url
    }
  }

  const combinedRaw = `${title} ${organizer} ${location} ${description.slice(0, 600)}`;
  const padded = ` ${normalizeText(combinedRaw)} `;
  const titleOrgPadded = ` ${normalizeText(`${title} ${organizer}`)} `;
  const titleOrgTokens = titleOrgPadded.trim().split(/\s+/);

  // 2. Check famous university hackathon brand names (whole-phrase or leading token match, e.g. HackCWRU2027)
  for (const { brand, uni } of matcherCache.brandEntries) {
    const compactBrand = brand.replace(/\s+/g, '');
    const exactPhrase = titleOrgPadded.includes(` ${brand} `);
    const tokenPrefix =
      compactBrand.length >= 6 &&
      titleOrgTokens.some((tok) => tok === compactBrand || (tok.startsWith(compactBrand) && /^\d+$/.test(tok.slice(compactBrand.length))));
    if (exactPhrase || tokenPrefix) {
      return { university: uni, reason: `Üniversite Hackathon Markası (${brand})` };
    }
  }

  // 3. Exact full university name match in title/organizer/location/description
  for (const { needle, uni } of matcherCache.namePatterns) {
    if (padded.includes(needle)) {
      return { university: uni, reason: 'Üniversite Adı Eşleşmesi' };
    }
  }

  // 4. Alias match (e.g., UC Berkeley, Georgia Tech, ETH Zurich, UT Austin, Stanford, Harvard, Cornell...)
  // Require alias to appear in title/organizer or alongside academic words to reduce false positives
  const academicContext = /\b(university|univ|college|institute|campus|student|hackathon|school|faculty|department|cs|engineering|lab|research|polytechnic|tech)\b/i.test(combinedRaw);
  for (const { needle, uni, label } of matcherCache.aliasPatterns) {
    if (titleOrgPadded.includes(needle) || (academicContext && padded.includes(needle))) {
      return { university: uni, reason: `Kısaltma/Takma Ad Eşleşmesi (${label})` };
    }
  }

  // 5. Well-known short university acronyms (MIT, CMU, ETH, UCL, NYU, UCLA, UCSD, UIUC, UMD, UNC, NUS, NTU, EPFL, KAIST, ODTÜ, İTÜ)
  const SHORT_ACRO_MAP = [
    [/\bMIT\b/, 'Massachusetts Institute of Technology'],
    [/\bCMU\b/, 'Carnegie Mellon University'],
    [/\bETH\s*Z[üu]rich\b/i, 'Swiss Federal Institute of Technology in Zurich'],
    [/\bEPFL\b/, 'Swiss Federal Institute of Technology in Lausanne'],
    [/\bUCLA\b/, 'University of California, Los Angeles'],
    [/\bUCSD\b/, 'University of California, San Diego'],
    [/\bUIUC\b/, 'University of Illinois at Urbana–Champaign'],
    [/\bNYU\b/, 'New York University'],
    [/\bUCL\b/, 'University College London'],
    [/\bUSC\b/, 'University of Southern California'],
    [/\bUMD\b/, 'University of Maryland, College Park'],
    [/\bUNC\b/, 'University of North Carolina at Chapel Hill'],
    [/\bUWaterloo\b/i, 'University of Waterloo'],
    [/\bUofT\b/i, 'University of Toronto'],
    [/\bUBC\b/, 'University of British Columbia'],
    [/\bKAIST\b/, 'Korea Advanced Institute of Science and Technology (KAIST)'],
    [/\bODT[ÜU]\b/i, 'Middle East Technical University'],
    [/\bMETU\b/, 'Middle East Technical University'],
    [/\b[İI]T[ÜU]\b/, 'Istanbul Technical University'],
  ];
  for (const [regex, uniName] of SHORT_ACRO_MAP) {
    if (regex.test(`${title} ${organizer}`) || (academicContext && regex.test(combinedRaw))) {
      const uni = matcherCache.byNormName.get(normalizeText(uniName));
      if (uni) return { university: uni, reason: 'Kısaltma Eşleşmesi' };
    }
  }

  // 6. Optional college-town fallback for student hackathon platforms (MLH)
  if (allowTownFallback && location) {
    const locKey = location.trim().toLowerCase();
    for (const [town, uni] of matcherCache.townEntries.entries()) {
      if (locKey.includes(town)) {
        return { university: uni, reason: `Üniversite Şehri/Kampüs Eşleşmesi (${location})` };
      }
    }
  }

  return null;
}

// High-precision Software / Computer Science / Hackathon detector for general university calendars
const SOFTWARE_TITLE_STRONG = [
  'hackathon', 'hack-a-thon', 'datathon', 'ideathon', 'codeathon', 'buildathon', 'makeathon',
  'capture the flag', 'computer science', 'software engineering', 'software development',
  'programming', 'coding', 'artificial intelligence', 'machine learning', 'deep learning',
  'large language model', 'generative ai', 'neural network', 'natural language processing',
  'computer vision', 'cybersecurity', 'cyber security', 'infosec', 'cryptography',
  'blockchain', 'web3', 'cloud computing', 'distributed systems', 'operating systems',
  'compilers', 'algorithms', 'data structures', 'data science', 'robotics', 'autonomous systems',
  'open source', 'github', 'python', 'javascript', 'typescript', 'rust', 'c++', 'golang',
  'kubernetes', 'docker', 'web development', 'mobile app', 'devops', 'full stack', 'full-stack',
  'quantum computing', 'human-computer interaction', 'computational', 'informatics',
  'csail', 'eecs', 'agentic', 'ai safety', 'foundation model', 'reinforcement learning',
  'competitive programming', 'icpc', 'developer', 'software', 'linux', 'pytorch', 'tensorflow',
  'git workshop', 'sql workshop', 'r workshop', 'matlab', 'cuda', 'bioinformatics', 'hci',
];

const SOFTWARE_ACRONYM_CASE_SENSITIVE = /\b(AI|ML|NLP|LLM|LLMs|GPU|CUDA|SQL|API|APIs|CTF|ICPC|EECS|CSAIL|SWE|DevOps|GitHub|PyTorch|TensorFlow|Kubernetes|Docker|Linux|Python|Rust|TypeScript|JavaScript|Web3|AR\/VR|HCI|CS\s*\d{2,3})\b/;
const NON_SOFTWARE_NOISE = /\b(exhibition|gallery|concert|symphony|recital|poetry|sculpture|theatre|theater|yoga|meditation|basketball|baseball|volleyball|soccer|childhood|chapel|worship|choir|opera|ballet)\b/i;

export function isSoftwareRelated(title = '', description = '', extraTags = []) {
  const titleLower = title.toLowerCase();
  const fullLower = `${title} ${description} ${extraTags.join(' ')}`.toLowerCase();

  // Check strong unambiguous phrases in title first
  for (const kw of SOFTWARE_TITLE_STRONG) {
    if (titleLower.includes(kw)) return true;
  }

  // Case-sensitive technical acronyms in title (e.g. "AI", "LLM", "ML", "CTF", "Python", "EECS")
  if (SOFTWARE_ACRONYM_CASE_SENSITIVE.test(title)) {
    return !NON_SOFTWARE_NOISE.test(title);
  }

  // Exclude clear non-tech campus events unless title already matched above
  if (NON_SOFTWARE_NOISE.test(title)) return false;

  // Otherwise require at least TWO distinct strong software keywords in description/tags
  let hits = 0;
  for (const kw of SOFTWARE_TITLE_STRONG) {
    if (fullLower.includes(kw)) {
      hits++;
      if (hits >= 2) return true;
    }
  }
  return false;
}

export function classifyEventCategory(title = '', description = '', sourceType = '') {
  const text = `${title} ${description}`.toLowerCase();
  if (sourceType === 'mlh' || sourceType === 'devpost' || sourceType === 'hackclub' || /\b(hackathon|hack-a-thon|datathon|codeathon|makeathon|buildathon|hack\s*week|hack\s*day)\b/.test(text)) {
    return 'hackathon';
  }
  if (/\b(ctf|capture the flag|icpc|competition|contest|challenge|olympiad|championship|yarışma)\b/.test(text)) {
    return 'competition';
  }
  if (/\b(workshop|bootcamp|hands-on|tutorial|lab session|training|sprint|atölye|study jam)\b/.test(text)) {
    return 'workshop';
  }
  if (sourceType === 'wikicfp' || /\b(conference|symposium|summit|congress|expo|forum|konferans)\b/.test(text)) {
    return 'conference';
  }
  return 'seminar';
}

export function extractSoftwareTags(title = '', description = '', existing = []) {
  const text = `${title} ${description}`.toLowerCase();
  const tags = new Set(existing.filter(Boolean).slice(0, 4));
  const rules = [
    ['AI / ML', /\b(ai|artificial intelligence|machine learning|deep learning|llm|gpt|generative|neural|nlp|computer vision|agentic)\b/],
    ['Hackathon', /\b(hackathon|datathon|buildathon|codeathon)\b/],
    ['Siber Güvenlik', /\b(security|cyber|ctf|cryptography|privacy|infosec|vulnerability)\b/],
    ['Sistem & Bulut', /\b(distributed|cloud|kubernetes|docker|operating system|systems|compiler|architecture|kernel|gpu)\b/],
    ['Web & Mobil', /\b(web|frontend|backend|javascript|typescript|react|mobile|ios|android|full.?stack|api)\b/],
    ['Veri Bilimi', /\b(data science|analytics|big data|database|sql|visualization|statistics)\b/],
    ['Robotik', /\b(robot|robotics|autonomous|embedded|hardware|iot|drone)\b/],
    ['Kuantum', /\b(quantum)\b/],
    ['Algoritma', /\b(algorithm|competitive programming|icpc|theory|complexity|graph)\b/],
    ['Açık Kaynak', /\b(open source|github|linux|foss)\b/],
  ];
  for (const [label, rx] of rules) {
    if (rx.test(text)) tags.add(label);
  }
  if (tags.size === 0) tags.add('Yazılım & CS');
  return Array.from(tags).slice(0, 5);
}

export function detectFormat(location = '', title = '', description = '', explicit = '') {
  const raw = `${explicit} ${location} ${title} ${description.slice(0, 300)}`.toLowerCase();
  if (explicit === 'digital' || explicit === 'online') return 'online';
  if (explicit === 'hybrid') return 'hybrid';
  if (explicit === 'physical' || explicit === 'in-person') return 'in_person';

  const hasOnline = /\b(online|virtual|zoom|remote|webinar|livestream|discord|teams|çevrimiçi)\b/.test(raw);
  const hasPhysical = /\b(hybrid|in-person|in person|campus|room|hall|auditorium|building|center)\b/.test(raw);
  if (raw.includes('hybrid') || (hasOnline && hasPhysical)) return 'hybrid';
  if (hasOnline) return 'online';
  return 'in_person';
}
