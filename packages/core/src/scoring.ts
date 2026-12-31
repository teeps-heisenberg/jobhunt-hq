/**
 * Scoring engine (SPEC F3, principle 5). The engine supplies the number; the LLM supplies the
 * why and gap text. Hard blockers mean Skipped with a reason, never a low score.
 *
 * Factors are 0..1 and combined with `rules.scoring.weights` into a 0..5 score.
 */
import { normalizeLocation } from './dedupe.js';
import type { JobInput, JobStatus, Profile, Rules, ScoringWeights } from './schema.js';

export interface ScoreInput {
  job: Pick<
    JobInput,
    | 'company'
    | 'role'
    | 'location'
    | 'region'
    | 'remote'
    | 'visaNote'
    | 'postedAt'
    | 'minYears'
    | 'keyRequirements'
    | 'salaryText'
  >;
  profile: Profile;
  rules: Rules;
  /** Skills from data/master.json (names only). Used for the skills factor. */
  candidateSkills: readonly string[];
  /** ISO date for recency; defaults to today. */
  today?: string;
}

export type FactorName = keyof ScoringWeights;

export interface Factor {
  /** 0..1 */
  value: number;
  note: string;
}

export interface ScoreResult {
  /** 0..5, one decimal. 0 when skipped. */
  score: number;
  status: Extract<JobStatus, 'Skipped' | 'Shortlisted' | 'New'>;
  blockers: string[];
  factors: Record<FactorName, Factor>;
  /** Engine's view of the visa situation; the LLM may refine it. */
  visaNote: string;
  needsSponsorship: boolean;
}

// ---------------------------------------------------------------------------
// Geography helpers
// ---------------------------------------------------------------------------

const EU_COUNTRIES = [
  'austria',
  'belgium',
  'bulgaria',
  'croatia',
  'cyprus',
  'czechia',
  'czech republic',
  'denmark',
  'estonia',
  'finland',
  'france',
  'germany',
  'greece',
  'hungary',
  'ireland',
  'italy',
  'latvia',
  'lithuania',
  'luxembourg',
  'malta',
  'netherlands',
  'poland',
  'portugal',
  'romania',
  'slovakia',
  'slovenia',
  'spain',
  'sweden',
];

const BLOCS: Record<string, { aliases: string[]; members: string[] }> = {
  eu: { aliases: ['eu', 'europe', 'european union', 'eea'], members: EU_COUNTRIES },
  uk: { aliases: ['uk', 'united kingdom', 'england', 'scotland', 'wales', 'britain'], members: [] },
  us: { aliases: ['us', 'usa', 'united states', 'america'], members: [] },
};

const CITY_COUNTRY: Record<string, string> = {
  lisbon: 'portugal',
  porto: 'portugal',
  london: 'uk',
  manchester: 'uk',
  edinburgh: 'uk',
  dublin: 'ireland',
  amsterdam: 'netherlands',
  berlin: 'germany',
  munich: 'germany',
  hamburg: 'germany',
  paris: 'france',
  madrid: 'spain',
  barcelona: 'spain',
  milan: 'italy',
  stockholm: 'sweden',
  copenhagen: 'denmark',
  helsinki: 'finland',
  warsaw: 'poland',
  prague: 'czechia',
  vienna: 'austria',
  brussels: 'belgium',
  zurich: 'switzerland',
  toronto: 'canada',
  vancouver: 'canada',
  'new york': 'us',
  'san francisco': 'us',
  seattle: 'us',
  austin: 'us',
  dubai: 'uae',
  singapore: 'singapore',
  sydney: 'australia',
  bangalore: 'india',
  bengaluru: 'india',
  hyderabad: 'india',
};

const REMOTE_ANYWHERE = new Set(['remote', 'anywhere', 'worldwide', 'global']);

function tokensOf(s: string): string[] {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** True when every word of `phrase` appears in `text` as a whole word sequence. */
function mentions(text: string, phrase: string): boolean {
  const t = ` ${tokensOf(text).join(' ')} `;
  const p = tokensOf(phrase).join(' ');
  return p.length > 0 && t.includes(` ${p} `);
}

/** Place names a location implies: its own tokens, the city's country, and the blocs it is in. */
function placesOf(location: string): Set<string> {
  const places = new Set<string>();
  const normalized = normalizeLocation(location);
  const text = ` ${normalized} `;
  for (const [city, country] of Object.entries(CITY_COUNTRY)) {
    if (text.includes(` ${city} `)) places.add(country);
  }
  for (const token of normalized.split(' ')) places.add(token);
  for (const [bloc, def] of Object.entries(BLOCS)) {
    if (def.aliases.some((a) => mentions(normalized, a))) places.add(bloc);
    if (def.members.some((m) => mentions(normalized, m) || places.has(m))) places.add(bloc);
  }
  return places;
}

/** `Portugal` -> {portugal, eu}; `EU` -> {eu}. */
function expandRegion(name: string): Set<string> {
  const out = new Set<string>();
  const n = tokensOf(name).join(' ');
  out.add(n);
  for (const [bloc, def] of Object.entries(BLOCS)) {
    if (def.aliases.includes(n)) out.add(bloc);
    if (def.members.includes(n)) out.add(bloc);
  }
  return out;
}

function isCountry(name: string): boolean {
  const n = tokensOf(name).join(' ');
  return (
    Object.values(CITY_COUNTRY).includes(n) ||
    Object.values(BLOCS).some((bloc) => bloc.aliases.includes(n) || bloc.members.includes(n))
  );
}

function intersects(a: Set<string>, b: Iterable<string>): boolean {
  for (const x of b) if (a.has(x)) return true;
  return false;
}

export type LocationFit = 'remote' | 'relocate' | 'excluded' | 'unknown';

export interface LocationAssessment {
  fit: LocationFit;
  /** On-site in the city the user already lives in. */
  home?: boolean;
  needsSponsorship: boolean;
  note: string;
}

export function assessLocation(
  job: Pick<JobInput, 'location' | 'region' | 'remote'>,
  profile: Profile,
  rules: Rules,
): LocationAssessment {
  const text = [job.location, job.region ?? ''].join(' ');
  const places = placesOf(text);
  const isAnywhere = [...places].some((p) => REMOTE_ANYWHERE.has(p)) && places.size <= 2;

  const matchesAny = (list: string[]) =>
    list.some((entry) => intersects(places, expandRegion(entry)) || mentions(text, entry));

  if (matchesAny(rules.locations.exclude)) {
    return {
      fit: 'excluded',
      needsSponsorship: false,
      note: `location excluded by rules: ${job.location}`,
    };
  }

  const citizenPlaces = new Set(profile.citizenship.flatMap((c) => [...expandRegion(c)]));
  const noSponsorshipBlocs = new Set(
    rules.visa.needsSponsorshipOutside.flatMap((b) => [...expandRegion(b)]),
  );
  const canWorkThere = intersects(places, citizenPlaces) || intersects(places, noSponsorshipBlocs);

  if (job.remote && (isAnywhere || matchesAny(rules.locations.remoteFrom))) {
    return { fit: 'remote', needsSponsorship: false, note: 'remote from an allowed location' };
  }

  if (matchesAny(rules.locations.relocate)) {
    const [city = ''] = profile.contact.location.split(',');
    // A country on its own is not a city: someone in "Portugal" may still have to move.
    if (canWorkThere && mentions(job.location, city) && !isCountry(city)) {
      const note = `in ${city.trim()}, where you live`;
      return { fit: 'relocate', home: true, needsSponsorship: false, note };
    }
    return {
      fit: 'relocate',
      needsSponsorship: !canWorkThere,
      note: canWorkThere
        ? `relocation hub, no sponsorship needed: ${job.location}`
        : `relocation hub, needs visa sponsorship: ${job.location}`,
    };
  }

  if (job.remote) {
    return {
      fit: 'unknown',
      needsSponsorship: false,
      note: `remote, but restricted to ${job.location} which is not in rules.locations.remoteFrom`,
    };
  }

  return {
    fit: 'unknown',
    needsSponsorship: !canWorkThere,
    note: `on-site in ${job.location}, not in rules.locations.relocate`,
  };
}

// ---------------------------------------------------------------------------
// Hard blockers
// ---------------------------------------------------------------------------

const CLEARANCE_PATTERNS = [
  'security clearance',
  'clearance required',
  'active clearance',
  'top secret',
  'ts/sci',
  'secret clearance',
];

const CITIZENSHIP_PATTERNS = [
  'citizenship required',
  'citizens only',
  'us citizen',
  'citizen of',
  'must be a citizen',
  'must be citizen',
  'national of',
  'nationals only',
  'permanent resident',
  'green card',
  'no sponsorship',
  'not able to sponsor',
  'unable to sponsor',
  'cannot sponsor',
  'without sponsorship',
  'authorized to work in',
  'authorised to work in',
  'right to work in',
];

const FLUENCY_WORDS = [
  'fluent',
  'fluency',
  'native',
  'proficient',
  'proficiency',
  'business level',
  'c1',
  'c2',
  'required',
  'mandatory',
  'must',
];

/** "No sponsorship mentioned" says the posting is silent, not that it refuses. */
const SILENT_ON_SPONSORSHIP =
  /\bno (?:visa )?sponsorship (?:\w+ ){0,2}?(?:mentioned|stated|specified|listed|described)\b/gi;

const OPTIONAL_WORDS = [
  'plus',
  'preferred',
  'nice to have',
  'advantage',
  'bonus',
  'optional',
  'not required',
];

/** True when the part of the sentence about this language calls it optional. */
function isOptional(text: string, language: string): boolean {
  const parts = text.split(/[.;,]/).filter((part) => mentions(part, language));
  return parts.every((part) => OPTIONAL_WORDS.some((word) => mentions(part, word)));
}

const STRONG_LEVELS = new Set(['professional', 'fluent', 'native']);

function requirementTexts(job: ScoreInput['job']): string[] {
  return [...job.keyRequirements, job.visaNote].filter((t) => t.trim().length > 0);
}

/** Returns one reason per blocker found, or an empty list. */
export function findBlockers(input: ScoreInput): string[] {
  const { job, profile, rules } = input;
  const blockers: string[] = [];
  const texts = requirementTexts(job);
  const citizenPlaces = new Set(profile.citizenship.flatMap((c) => [...expandRegion(c)]));
  const location = assessLocation(job, profile, rules);

  // Years bar.
  if (job.minYears !== undefined && job.minYears > rules.experience.maxYearsBar) {
    blockers.push(
      `asks for ${job.minYears}+ years, rules.experience.maxYearsBar is ${rules.experience.maxYearsBar}`,
    );
  }

  // Location excluded.
  if (location.fit === 'excluded') blockers.push(location.note);

  for (const text of texts) {
    // Clearance.
    if (CLEARANCE_PATTERNS.some((p) => mentions(text, p))) {
      blockers.push(`security clearance: "${text}"`);
      continue;
    }

    // Citizenship / work authorisation, unless the text names a place the user can work in.
    const skipPhrases = [...rules.visa.skipIf, ...CITIZENSHIP_PATTERNS];
    const stated = text.replace(SILENT_ON_SPONSORSHIP, '');
    if (skipPhrases.some((p) => mentions(stated, p))) {
      // Brackets are dropped from job locations, but here they can hold the answer.
      const places = placesOf(text.replace(/[()]/g, ' '));
      const covered = intersects(places, citizenPlaces);
      const remoteOk = location.fit === 'remote' && !location.needsSponsorship && covered;
      if (!covered || (!remoteOk && location.needsSponsorship)) {
        blockers.push(`citizenship or work authorisation: "${text}"`);
        continue;
      }
    }

    // Language fluency the user lacks.
    for (const lang of rules.hardBlockers.languagesRequired) {
      if (!mentions(text, lang) || isOptional(text, lang)) continue;
      if (!FLUENCY_WORDS.some((w) => mentions(text, w))) continue;
      const level = profile.languages.find(
        (l) => l.name.toLowerCase() === lang.toLowerCase(),
      )?.level;
      if (!level || !STRONG_LEVELS.has(level)) {
        blockers.push(`requires ${lang}: "${text}"`);
      }
    }
  }

  return [...new Set(blockers)];
}

// ---------------------------------------------------------------------------
// Factors
// ---------------------------------------------------------------------------

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Other spellings of the same skill, longest first where one contains another. */
const SPELLINGS: Array<[RegExp, string]> = [
  [/c\+\+/g, 'cpp'],
  [/c#/g, 'csharp'],
  [/\.net\b/g, ' dotnet'],
  [/\breact[ .]?js\b/g, 'react'],
  [/\b(node|next|vue|express|nest)[ .]?js\b/g, '$1js'],
  [/\bnode\b/g, 'nodejs'],
  [/\bjs\b/g, 'javascript'],
  [/\bts\b/g, 'typescript'],
  [/\bpostgres\b/g, 'postgresql'],
  [/\bk8s\b/g, 'kubernetes'],
  [/\bgolang\b/g, 'go'],
  [/\bamazon web services\b/g, 'aws'],
  [/\bgoogle cloud(?: platform)?\b/g, 'gcp'],
  [/\bfront[ -]?end\b/g, 'frontend'],
  [/\bback[ -]?end\b/g, 'backend'],
  [/\bfull[ -]?stack\b/g, 'fullstack'],
];

function skillText(s: string): string {
  let text = s.toLowerCase();
  for (const [from, to] of SPELLINGS) text = text.replace(from, to);
  return ` ${tokensOf(text).join(' ')} `;
}

/** A posting that asks for something general is met by any skill of that kind. */
const FRONTEND = 'react nextjs vue vuejs angular svelte frontend';
const BACKEND =
  'nodejs nestjs expressjs django fastapi flask spring rails laravel dotnet go java backend';
const SKILL_KINDS: Array<{ asks: string[]; met: string[] }> = [
  {
    asks: ['api', 'apis', 'integrations', 'integration', 'web services'],
    met: 'api apis rest graphql grpc fastapi nestjs expressjs webhooks openapi'.split(' '),
  },
  {
    asks: [
      'llm',
      'llms',
      'large language models',
      'genai',
      'generative ai',
      'agents',
      'agentic',
    ].concat([
      'ai agent',
      'agent frameworks',
      'prompting',
      'prompt engineering',
      'language models',
    ]),
    met: [
      'llm',
      'llms',
      'openai',
      'anthropic',
      'claude',
      'gemini',
      'rag',
      'langchain',
      'langgraph',
    ].concat(['llamaindex', 'prompt engineering', 'ai agents', 'mcp', 'bedrock', 'hugging face']),
  },
  { asks: ['cloud'], met: ['aws', 'gcp', 'azure', 'cloud'] },
  { asks: ['css'], met: ['tailwind', 'sass', 'scss', 'css'] },
  { asks: ['javascript'], met: ['typescript'] },
  { asks: ['frontend'], met: FRONTEND.split(' ') },
  { asks: ['backend'], met: BACKEND.split(' ') },
  {
    asks: ['sql', 'database', 'databases', 'relational databases'],
    met: ['sql', 'postgresql', 'mysql', 'mariadb', 'sqlite', 'sql server', 'oracle'],
  },
  { asks: ['containers', 'containerization', 'containerisation'], met: ['docker', 'kubernetes'] },
  { asks: ['ci cd'], met: ['ci', 'cd', 'github actions', 'jenkins', 'gitlab ci', 'circleci'] },
  {
    asks: ['automated testing', 'unit testing', 'testing'],
    met: ['tdd', 'jest', 'vitest', 'pytest', 'playwright', 'cypress', 'testing'],
  },
];

/** Lines that are not a skill: years have their own factor, and nobody lists travel on a CV. */
const NOT_A_SKILL =
  /\b(?:years?|yrs?|travel|degree|bachelor|bsc|msc|masters?|phd|graduat\w+|english|communicat\w+|stakeholders?|customer|client|consult\w*|motivated|self|on call|office|level|track record|ownership)\b/;

/** With fewer skills than this in the posting, a full or empty match says little. */
const ENOUGH_SKILLS = 3;

function skillsFactor(requirements: string[], skills: readonly string[]): Factor {
  if (requirements.length === 0) return { value: 0.5, note: 'no key requirements listed' };
  const mine = skills.map(skillText).filter((s) => s.trim());
  const has = (text: string, words: string[]) => words.some((w) => text.includes(` ${w} `));
  const kinds = SKILL_KINDS.filter((kind) => mine.some((skill) => has(skill, kind.met)));
  const fullStack =
    mine.some((s) => has(s, ['fullstack', ...FRONTEND.split(' ')])) &&
    mine.some((s) => has(s, ['fullstack', ...BACKEND.split(' ')]));

  const matched: string[] = [];
  const missing: string[] = [];
  for (const requirement of requirements) {
    const text = skillText(requirement);
    const hit =
      mine.some((skill) => text.includes(skill)) ||
      kinds.some((kind) => has(text, kind.asks)) ||
      (fullStack && has(text, ['fullstack']));
    if (hit) matched.push(requirement);
    else if (!NOT_A_SKILL.test(text)) missing.push(requirement);
  }
  const total = matched.length + missing.length;
  if (total === 0) return { value: 0.5, note: 'no skills among the key requirements' };
  const unknown = Math.max(0, ENOUGH_SKILLS - total);
  const value = (matched.length + unknown * 0.5) / (total + unknown);
  const note =
    missing.length === 0
      ? `all ${total} requirements matched`
      : `${matched.length}/${total} matched; missing: ${missing.join(', ')}`;
  return { value, note };
}

function yearsFactor(minYears: number | undefined, have: number, bar: number): Factor {
  if (minYears === undefined) return { value: 0.7, note: 'no years requirement stated' };
  if (minYears <= have) return { value: 1, note: `asks ${minYears}, you have ${have}` };
  const gap = minYears - have;
  const value = clamp01(1 - gap / Math.max(1, bar));
  return { value, note: `asks ${minYears}, you have ${have} (${gap} short)` };
}

function locationFactor(a: LocationAssessment): Factor {
  switch (a.fit) {
    case 'remote':
      return { value: 1, note: a.note };
    case 'relocate':
      return { value: a.home ? 1 : a.needsSponsorship ? 0.6 : 0.85, note: a.note };
    case 'excluded':
      return { value: 0, note: a.note };
    default:
      return { value: 0.3, note: a.note };
  }
}

function recencyFactor(postedAt: string | undefined, today: string, window: number): Factor {
  if (!postedAt) return { value: 0.5, note: 'posting date unknown' };
  const days = Math.round((Date.parse(today) - Date.parse(postedAt)) / 86_400_000);
  if (Number.isNaN(days)) return { value: 0.5, note: 'posting date unreadable' };
  if (days <= 7) return { value: 1, note: `posted ${Math.max(days, 0)} days ago` };
  if (days <= window) {
    const value = 1 - (0.6 * (days - 7)) / Math.max(1, window - 7);
    return { value, note: `posted ${days} days ago` };
  }
  return { value: 0.1, note: `posted ${days} days ago, older than rules.recencyDays (${window})` };
}

interface Money {
  currency: string;
  /** Yearly amount. */
  min: number;
  max: number;
}

const CURRENCIES: Record<string, string> = {
  usd: 'USD',
  $: 'USD',
  us$: 'USD',
  eur: 'EUR',
  '€': 'EUR',
  gbp: 'GBP',
  '£': 'GBP',
  chf: 'CHF',
  cad: 'CAD',
  aud: 'AUD',
  inr: 'INR',
  '₹': 'INR',
};

/** Parses `EUR 50-60K`, `$120,000 - $150,000 per year`, `USD 2,500-3,500/month`. */
export function parseMoney(text: string | undefined): Money | undefined {
  if (!text) return undefined;
  const lower = text.toLowerCase();
  const currencyKey = Object.keys(CURRENCIES).find((k) => lower.includes(k));
  if (!currencyKey) return undefined;
  const currency = CURRENCIES[currencyKey]!;
  const monthly = /month|\/m\b|pcm|p\.m\./.test(lower);
  const hourly = /hour|\/h\b|p\.h\./.test(lower);

  const found = [...lower.matchAll(/(\d[\d,.]*)\s*(k)?/g)]
    .map((m) => ({ n: Number.parseFloat(m[1]!.replace(/,/g, '')), k: Boolean(m[2]) }))
    .filter((x) => Number.isFinite(x.n));
  if (found.length === 0) return undefined;
  // "50-60K" puts the K only on the last number: apply it to every small number in the range.
  const anyK = found.some((x) => x.k);
  const scaled = found
    .map((x) => (x.k || (anyK && x.n < 1000) ? x.n * 1000 : x.n))
    .filter((n) => n >= 100);
  if (scaled.length === 0) return undefined;
  const factor = monthly ? 12 : hourly ? 2080 : 1;
  const nums = scaled.map((n) => n * factor);
  return { currency, min: Math.min(...nums), max: Math.max(...nums) };
}

/** The rules.salary entry for this job: `remote` for remote roles, else any place the location implies. */
export function salaryBand(
  a: LocationAssessment,
  job: Pick<ScoreInput['job'], 'location'>,
  rules: Rules,
): [string, string] | undefined {
  const keys = a.fit === 'remote' ? new Set(['remote']) : placesOf(job.location);
  return Object.entries(rules.salary).find(([k]) => keys.has(k.toLowerCase()));
}

function salaryFactor(job: ScoreInput['job'], rules: Rules, a: LocationAssessment): Factor {
  const offered = parseMoney(job.salaryText);
  if (!offered) return { value: 0.6, note: 'no salary stated' };

  const entry = salaryBand(a, job, rules);
  const band = parseMoney(entry?.[1]);
  if (!band) {
    return {
      value: 0.7,
      note: `salary stated (${job.salaryText}), no matching band in rules.salary`,
    };
  }
  if (band.currency !== offered.currency) {
    return { value: 0.6, note: `salary in ${offered.currency}, your band is in ${band.currency}` };
  }
  if (offered.max >= band.min) {
    const value = offered.min >= band.min ? 1 : 0.85;
    return {
      value,
      note: `offers up to ${offered.max} vs your minimum ${band.min} ${band.currency}`,
    };
  }
  if (offered.max >= band.min * 0.8)
    return { value: 0.5, note: `slightly under your band (${job.salaryText})` };
  return { value: 0.15, note: `well under your band (${job.salaryText})` };
}

// ---------------------------------------------------------------------------
// Score
// ---------------------------------------------------------------------------

export function computeFactors(input: ScoreInput): Record<FactorName, Factor> {
  const { job, profile, rules } = input;
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const location = assessLocation(job, profile, rules);
  return {
    skills: skillsFactor(job.keyRequirements, input.candidateSkills),
    years: yearsFactor(job.minYears, profile.yearsExperience, rules.experience.maxYearsBar),
    location: locationFactor(location),
    recency: recencyFactor(job.postedAt, today, rules.recencyDays),
    salary: salaryFactor(job, rules, location),
  };
}

export function scoreJob(input: ScoreInput): ScoreResult {
  const { job, profile, rules } = input;
  const location = assessLocation(job, profile, rules);
  const visaNote = job.visaNote.trim() || location.note;
  const blockers = findBlockers(input);
  const factors = computeFactors(input);

  if (blockers.length > 0) {
    return {
      score: 0,
      status: 'Skipped',
      blockers,
      factors,
      visaNote,
      needsSponsorship: location.needsSponsorship,
    };
  }

  const w = rules.scoring.weights;
  const weighted = (Object.keys(w) as FactorName[]).reduce(
    (sum, k) => sum + w[k] * factors[k].value,
    0,
  );
  const score = Math.round(clamp01(weighted) * 50) / 10;
  const status = score >= rules.scoring.shortlistAt ? 'Shortlisted' : 'New';
  return {
    score,
    status,
    blockers,
    factors,
    visaNote,
    needsSponsorship: location.needsSponsorship,
  };
}
