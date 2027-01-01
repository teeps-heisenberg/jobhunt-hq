import { describe, expect, it } from 'vitest';

import { inNamedRegion, isAnywhere, mayWorkIn, names, readPlaces } from './places.js';
import { Profile, Rules } from './schema.js';
import { assessLocation } from './scoring.js';
import { standardScreening } from './screening.js';

const countries = (location: string) => [...readPlaces(location, true).countries].sort();

describe('readPlaces', () => {
  it.each([
    ['Mountain View, CA', ['us']],
    ['Boston, MA', ['us']],
    ['Denver, Colorado', ['us']],
    ['Raleigh, NC (Hybrid)', ['us']],
    ['Atlanta, Georgia, USA', ['us']],
    ['Dublin, OH', ['us']],
    ['San Francisco', ['us']],
    ['New York City', ['us']],
    ['Remote (United States)', ['us']],
    ['Toronto, ON', ['canada']],
    ['Vancouver, BC, CA', ['canada']],
    ['London, Ontario', ['canada']],
    ['London', ['uk']],
    ['London, England, GBR', ['uk']],
    ['Dublin, Ireland', ['ireland']],
    ['Berlin, DE', ['germany']],
    ['München', ['germany']],
    ['Paris, FR', ['france']],
    ['Bangalore, IN', ['india']],
    ['Bengaluru, Karnataka', ['india']],
    ['Karachi', ['pakistan']],
    ['Cape Town, South Africa', ['south africa']],
    ['São Paulo', ['brazil']],
    ['Dubai, UAE', ['uae']],
    ['Tbilisi, Georgia', []],
    ['Remote - UK or Poland', ['poland', 'uk']],
    ['London; San Francisco, CA', ['uk', 'us']],
    ['Somewhere new', []],
  ])('%s is in %j', (location, expected) => {
    expect(countries(location)).toEqual(expected);
  });

  it('does not take words in a sentence for codes or states', () => {
    expect([...readPlaces('Python, OR Java, IT background').countries]).toEqual([]);
    expect([...readPlaces('Must live in the United Kingdom').countries]).toEqual(['uk']);
  });
});

describe('names, regions and the right to work', () => {
  const at = (location: string) => readPlaces(location, true);

  it('keeps the countries of a region apart', () => {
    expect(names(at('Madrid, Spain'), 'Germany')).toBe(false);
    expect(names(at('Madrid, Spain'), 'EU')).toBe(true);
    expect(names(at('London, UK'), 'Europe')).toBe(true);
    expect(names(at('London, UK'), 'EU')).toBe(false);
  });

  it('matches cities and states the way people write them in the rules', () => {
    expect(names(at('London, England, GBR'), 'London, UK')).toBe(true);
    expect(names(at('London, Ontario'), 'London, UK')).toBe(false);
    expect(names(at('Mountain View, CA'), 'California')).toBe(true);
    expect(names(at('Bengaluru'), 'Bangalore')).toBe(true);
  });

  it('lets a country into a posting that is open to its whole region', () => {
    expect(inNamedRegion(at('Remote - EMEA'), 'Germany')).toBe(true);
    expect(inNamedRegion(at('Remote - EU'), 'UK')).toBe(false);
    expect(inNamedRegion(at('Remote - EU, Spain'), 'Germany')).toBe(false);
  });

  it('knows that EU citizens can work across the EU, and only there', () => {
    expect(mayWorkIn(at('Paris'), 'Portugal')).toBe(true);
    expect(mayWorkIn(at('London'), 'Portugal')).toBe(false);
    expect(mayWorkIn(at('Dubai'), 'India')).toBe(false);
  });

  it.each([
    ['Remote', true],
    ['Remote (Anywhere)', true],
    ['Remote - Worldwide', true],
    ['Anywhere in the US', false],
    ['Remote - APAC', false],
    ['Remote - Ruritania', false],
  ])('%s is open to anyone: %s', (location, expected) => {
    expect(isAnywhere(at(location))).toBe(expected);
  });
});

describe('locations for people in different countries', () => {
  const person = (location: string, citizenship: string, locations: object) => ({
    profile: Profile.parse({
      name: 'Sam',
      contact: { email: 'sam@example.com', location },
      citizenship: [citizenship],
      yearsExperience: 3,
      languages: [],
      targetTitles: ['Engineer'],
    }),
    rules: Rules.parse({
      locations,
      visa: { needsSponsorshipOutside: [citizenship] },
      experience: { maxYearsBar: 5 },
      style: {},
    }),
  });
  const american = person('Austin, TX', 'United States', {
    remoteFrom: ['USA'],
    relocate: ['USA'],
  });
  const german = person('Berlin, Germany', 'Germany', {
    remoteFrom: ['Germany'],
    relocate: ['Berlin', 'Munich'],
    exclude: ['France'],
  });
  const pakistani = person('Karachi, Pakistan', 'Pakistan', {
    remoteFrom: ['Pakistan', 'Worldwide'],
    relocate: ['Dubai', 'Karachi'],
  });

  it.each([
    [american, 'Mountain View, CA', false, 'relocate', false],
    [american, 'Austin, TX', false, 'relocate', false],
    [american, 'Remote, US', true, 'remote', false],
    [american, 'London, UK', false, 'unknown', true],
    [german, 'Berlin', false, 'relocate', false],
    [german, 'München', false, 'relocate', false],
    [german, 'Madrid, Spain', false, 'unknown', false],
    [german, 'Paris, France', false, 'excluded', false],
    [german, 'Berlin, Germany; Paris, France', false, 'relocate', false],
    [german, 'Remote - EU', true, 'remote', false],
    [german, 'Remote - Spain', true, 'unknown', false],
    [german, 'Remote (US only)', true, 'unknown', false],
    [pakistani, 'Karachi', false, 'relocate', false],
    [pakistani, 'Dubai, UAE', false, 'relocate', true],
    [pakistani, 'Remote - Worldwide', true, 'remote', false],
    [pakistani, 'Remote - US', true, 'unknown', false],
  ] as const)('%#: %o at %s', ({ profile, rules }, location, remote, fit, needsSponsorship) => {
    expect(assessLocation({ location, remote }, profile, rules)).toMatchObject({
      fit,
      needsSponsorship,
    });
  });

  it('never tells an employer that someone needs a visa in their own country', () => {
    const { profile, rules } = american;
    const answers = standardScreening(
      { location: 'Mountain View, CA', region: null, remote: false },
      profile,
      rules,
    );
    expect(answers.find((a) => a.question === 'Work authorisation')?.answer).toBe(
      'Can work in Mountain View, CA without sponsorship',
    );
  });
});
