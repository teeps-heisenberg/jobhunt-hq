/**
 * Reads place names in job locations, rules and profiles: cities, countries, US states, Canadian
 * provinces and regions such as "EU" or "EMEA". Country names and two-letter codes come from
 * JavaScript's own list, so only cities need a table here.
 */

const strip = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

export function tokensOf(s: string): string[] {
  return strip(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** True when every word of `phrase` appears in `text` as a whole word sequence. */
export function mentions(text: string, phrase: string): boolean {
  const t = ` ${tokensOf(text).join(' ')} `;
  const p = tokensOf(phrase).join(' ');
  return p.length > 0 && t.includes(` ${p} `);
}

const list = (s: string) => s.split(',').map((x) => x.trim());

// ---------------------------------------------------------------------------
// Countries
// ---------------------------------------------------------------------------

/** Names people use, to the one used here. */
const COUNTRY_ALIASES: Record<string, string> = {
  'united states': 'us',
  'united states of america': 'us',
  usa: 'us',
  america: 'us',
  'united kingdom': 'uk',
  gb: 'uk',
  gbr: 'uk',
  'great britain': 'uk',
  britain: 'uk',
  england: 'uk',
  scotland: 'uk',
  wales: 'uk',
  'northern ireland': 'uk',
  'united arab emirates': 'uae',
  'czech republic': 'czechia',
  turkey: 'turkiye',
  holland: 'netherlands',
  'the netherlands': 'netherlands',
};

/** Two-letter code to country, from JavaScript's own list of regions. */
const COUNTRY_CODES = new Map<string, string>();
const COUNTRIES = new Set<string>(['us', 'uk', 'uae']);
{
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  for (const code of letters.flatMap((a) => letters.map((b) => a + b))) {
    const name = tokensOf(names.of(code) ?? '').join(' ');
    // EU, EZ, UN and the X codes are not countries.
    if (!name || /^(EU|EZ|UN|X.|Z[Z])$/.test(code)) continue;
    const country = COUNTRY_ALIASES[name] ?? name;
    COUNTRY_CODES.set(code, country);
    COUNTRIES.add(country);
  }
}
/** Names that are also a US state, a name or an everyday word: too unsure on their own. */
const UNSURE = new Set(['georgia', 'jersey', 'guernsey', 'chad', 'jordan']);

const COUNTRY_NAMES = [...COUNTRIES, ...Object.keys(COUNTRY_ALIASES)].filter((n) => !UNSURE.has(n));

// ---------------------------------------------------------------------------
// States and provinces
// ---------------------------------------------------------------------------

const US_STATES: Record<string, string> = Object.fromEntries(
  list(
    'AL alabama,AK alaska,AZ arizona,AR arkansas,CA california,CO colorado,CT connecticut,DE delaware,DC district of columbia,FL florida,GA georgia,HI hawaii,ID idaho,IL illinois,IN indiana,IA iowa,KS kansas,KY kentucky,LA louisiana,ME maine,MD maryland,MA massachusetts,MI michigan,MN minnesota,MS mississippi,MO missouri,MT montana,NE nebraska,NV nevada,NH new hampshire,NJ new jersey,NM new mexico,NY new york,NC north carolina,ND north dakota,OH ohio,OK oklahoma,OR oregon,PA pennsylvania,RI rhode island,SC south carolina,SD south dakota,TN tennessee,TX texas,UT utah,VT vermont,VA virginia,WA washington,WV west virginia,WI wisconsin,WY wyoming',
  ).map((s) => [s.slice(0, 2), s.slice(3)]),
);
const PROVINCES: Record<string, string> = Object.fromEntries(
  list(
    'ON ontario,BC british columbia,QC quebec,AB alberta,MB manitoba,SK saskatchewan,NS nova scotia,NB new brunswick',
  ).map((s) => [s.slice(0, 2), s.slice(3)]),
);

// ---------------------------------------------------------------------------
// Cities and regions
// ---------------------------------------------------------------------------

const CITY_COUNTRY = new Map<string, string>();
for (const [country, cities] of Object.entries({
  uk: 'london,manchester,edinburgh,glasgow,bristol,leeds,belfast,cardiff,liverpool,sheffield,nottingham,cheltenham',
  ireland: 'dublin,cork,galway',
  portugal: 'lisbon,porto,braga',
  spain: 'madrid,barcelona,valencia,malaga,seville',
  france: 'paris,lyon,toulouse,nantes,bordeaux,lille',
  germany: 'berlin,munich,hamburg,cologne,frankfurt,stuttgart,dusseldorf,leipzig,karlsruhe',
  netherlands: 'amsterdam,rotterdam,utrecht,eindhoven,the hague',
  belgium: 'brussels,antwerp,ghent',
  switzerland: 'zurich,geneva,basel,lausanne',
  austria: 'vienna',
  italy: 'milan,rome,turin',
  sweden: 'stockholm,gothenburg,malmo',
  denmark: 'copenhagen,aarhus',
  norway: 'oslo',
  finland: 'helsinki',
  poland: 'warsaw,krakow,wroclaw,gdansk',
  czechia: 'prague,brno',
  hungary: 'budapest',
  romania: 'bucharest,cluj napoca',
  bulgaria: 'sofia',
  greece: 'athens',
  estonia: 'tallinn',
  latvia: 'riga',
  lithuania: 'vilnius',
  ukraine: 'kyiv,lviv',
  us: 'new york,san francisco,los angeles,seattle,austin,boston,chicago,denver,atlanta,mountain view,palo alto,menlo park,sunnyvale,cupertino,san jose,san diego,washington dc,dallas,houston,miami,philadelphia,pittsburgh,portland,salt lake city,bay area,brooklyn,redmond',
  canada: 'toronto,vancouver,montreal,ottawa,calgary,waterloo,edmonton',
  mexico: 'mexico city,guadalajara',
  brazil: 'sao paulo,rio de janeiro',
  argentina: 'buenos aires',
  colombia: 'bogota,medellin',
  uae: 'dubai,abu dhabi',
  'saudi arabia': 'riyadh,jeddah',
  qatar: 'doha',
  israel: 'tel aviv',
  turkiye: 'istanbul,ankara',
  egypt: 'cairo',
  nigeria: 'lagos,abuja',
  kenya: 'nairobi',
  'south africa': 'cape town,johannesburg',
  india: 'bangalore,hyderabad,pune,chennai,mumbai,delhi,new delhi,gurugram,noida,kolkata,ahmedabad',
  pakistan: 'karachi,lahore,islamabad,rawalpindi,faisalabad',
  bangladesh: 'dhaka',
  'sri lanka': 'colombo',
  singapore: 'singapore',
  malaysia: 'kuala lumpur',
  indonesia: 'jakarta',
  philippines: 'manila',
  vietnam: 'hanoi,ho chi minh city',
  japan: 'tokyo,osaka',
  'south korea': 'seoul',
  australia: 'sydney,melbourne,brisbane,perth',
  'new zealand': 'auckland,wellington',
})) {
  for (const city of list(cities)) CITY_COUNTRY.set(city, country);
}

/** Other spellings, after accents are gone. */
const CITY_ALIASES: Record<string, string> = {
  bengaluru: 'bangalore',
  gurgaon: 'gurugram',
  bombay: 'mumbai',
  munchen: 'munich',
  koln: 'cologne',
  lisboa: 'lisbon',
  milano: 'milan',
  wien: 'vienna',
  praha: 'prague',
  warszawa: 'warsaw',
  kiev: 'kyiv',
  nyc: 'new york',
  'new york city': 'new york',
  sf: 'san francisco',
};

const EU = list(
  'austria,belgium,bulgaria,croatia,cyprus,czechia,denmark,estonia,finland,france,germany,greece,hungary,ireland,italy,latvia,lithuania,luxembourg,malta,netherlands,poland,portugal,romania,slovakia,slovenia,spain,sweden',
);
const EUROPE = [...EU, ...list('uk,switzerland,norway,iceland,liechtenstein,ukraine,serbia')];

const REGIONS: Record<string, { names: string[]; members: string[] }> = {
  // "Europe" in a posting has always been read as the EU here; the UK and others fit it too.
  eu: { names: ['eu', 'european union', 'eea'], members: EU },
  europe: { names: ['europe'], members: EUROPE },
  emea: {
    names: ['emea'],
    members: [
      ...EUROPE,
      ...list('uae,saudi arabia,qatar,israel,turkiye,egypt,nigeria,kenya,south africa,morocco'),
    ],
  },
  dach: { names: ['dach'], members: list('germany,austria,switzerland') },
  nordics: { names: ['nordics'], members: list('denmark,finland,iceland,norway,sweden') },
  apac: {
    names: ['apac', 'asia', 'asia pacific'],
    members: list(
      'india,pakistan,bangladesh,sri lanka,singapore,malaysia,indonesia,philippines,vietnam,thailand,japan,south korea,australia,new zealand',
    ),
  },
  'north america': { names: ['north america'], members: list('us,canada,mexico') },
  latam: {
    names: ['latam', 'latin america', 'south america'],
    members: list('brazil,argentina,colombia,mexico,chile,peru,uruguay'),
  },
  americas: {
    names: ['americas'],
    members: list('us,canada,mexico,brazil,argentina,colombia,chile,peru,uruguay'),
  },
};

// ---------------------------------------------------------------------------
// Reading a text
// ---------------------------------------------------------------------------

export interface Places {
  /** The text in plain words, with one spelling per city. */
  text: string;
  countries: Set<string>;
  /** Regions the text names itself, such as "EU". */
  regions: Set<string>;
  /** States and provinces, by full name. */
  states: Set<string>;
}

function plain(s: string): string {
  let text = ` ${tokensOf(s).join(' ')} `;
  for (const [from, to] of Object.entries(CITY_ALIASES)) {
    if (!text.includes(` ${to} `)) text = text.replaceAll(` ${from} `, ` ${to} `);
  }
  return text;
}

/**
 * The places a text names. With `codes`, "Boston, MA" and "Paris, FR" count too; only locations
 * should use that, because in a sentence "IT" or "OR" is a word.
 */
export function readPlaces(source: string, codes = false): Places {
  const text = plain(source);
  const has = (name: string) => text.includes(` ${name} `);
  const countries = new Set<string>();
  const states = new Set<string>();
  const regions = new Set<string>();

  for (const name of COUNTRY_NAMES) if (has(name)) countries.add(COUNTRY_ALIASES[name] ?? name);
  for (const [key, region] of Object.entries(REGIONS)) {
    if (region.names.some(has)) regions.add(key);
  }
  if (!codes) return { text, countries, regions, states };

  // "Dublin, OH" is not in Ireland, so a state is read before the city.
  const cities = [...CITY_COUNTRY].filter(([city]) => has(city)).map(([, country]) => country);
  const named = new Set(countries);
  for (const [, code = ''] of strip(source).matchAll(/[,(]\s*([A-Z]{2})(?![A-Za-z])/g)) {
    const country = COUNTRY_CODES.get(code);
    const province = PROVINCES[code];
    const state = US_STATES[code];
    if (province) {
      states.add(province);
      countries.add('canada');
    } else if (country && (cities.includes(country) || named.has(country) || !state)) {
      countries.add(country); // "Berlin, DE" is Germany, not Delaware
    } else if (state && (!countries.size || countries.has('us'))) {
      states.add(state);
      countries.add('us');
    }
  }
  const outside = [...countries].some((country) => country !== 'us');
  for (const name of Object.values(US_STATES)) {
    if (!has(name) || outside || (name === 'georgia' && !countries.has('us'))) continue;
    states.add(name);
    countries.add('us');
  }
  for (const name of Object.values(PROVINCES)) {
    if (!has(name)) continue;
    states.add(name);
    countries.add('canada');
  }
  // Every city counts when several are listed; a lone city gives way to the state beside it.
  if (!states.size || cities.length > 1) cities.forEach((country) => countries.add(country));
  return { text, countries, regions, states };
}

/** The country a rule or profile names, if it is one: "USA" gives "us". */
function countryOf(name: string): string | undefined {
  const n = tokensOf(name).join(' ');
  const country = COUNTRY_ALIASES[n] ?? n;
  return COUNTRIES.has(country) ? country : undefined;
}

export const isCountry = (name: string) => countryOf(name) !== undefined;

function regionOf(name: string): string | undefined {
  const n = tokensOf(name).join(' ');
  return Object.entries(REGIONS).find(([, region]) => region.names.includes(n))?.[0];
}

/** True when a place from the rules ("Germany", "EU", "London, UK", "California") is named. */
export function names(places: Places, entry: string): boolean {
  const region = regionOf(entry);
  if (region) {
    const members = REGIONS[region]!.members;
    return places.regions.has(region) || [...places.countries].some((c) => members.includes(c));
  }
  const country = countryOf(entry);
  if (country) return places.countries.has(country);

  const [first = '', ...rest] = entry.split(',');
  const city = plain(first);
  if (!city.trim()) return false;
  if (!places.text.includes(city) && !places.states.has(city.trim())) return false;
  // "London, UK" is not London, Ontario.
  const wanted = rest.length ? readPlaces(entry, true).countries : new Set<string>();
  return !wanted.size || !places.countries.size || [...wanted].some((c) => places.countries.has(c));
}

/** True when the text names a whole region, and no country, and the entry lies in that region. */
export function inNamedRegion(places: Places, entry: string): boolean {
  if (places.countries.size) return false;
  const own = countryOf(entry) ?? [...readPlaces(entry, true).countries][0];
  return own !== undefined && [...places.regions].some((r) => REGIONS[r]!.members.includes(own));
}

/** True when a citizen of (or someone free to work in) `entry` may work in these places. */
export function mayWorkIn(places: Places, entry: string): boolean {
  if (names(places, entry) || inNamedRegion(places, entry)) return true;
  const country = countryOf(entry);
  // Citizens of an EU country can work in all of them.
  return country !== undefined && EU.includes(country) && names(places, 'EU');
}

/** "Remote", "Worldwide" and the like, with no country or region beside it. */
export function isAnywhere(places: Places): boolean {
  if (places.countries.size || places.regions.size) return false;
  const words = places.text.trim().split(' ');
  return (
    /\b(anywhere|worldwide|world|global|globally|all countries)\b/.test(places.text) ||
    words.every((word) => ['remote', 'fully', 'work', 'from', 'home', 'first', ''].includes(word))
  );
}
