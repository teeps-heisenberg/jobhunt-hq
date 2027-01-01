/**
 * Public job lists the kit reads itself, without AI. Scouts then start from postings that exist,
 * instead of guessing addresses that end in a 404. Every feed is public and needs no sign-in.
 */
import { z } from 'zod';

import { dedupeJobs, type JobKey, normalizeTitle } from './dedupe.js';
import { isCountry } from './places.js';
import type { Profile, Rules } from './schema.js';
import { assessLocation } from './scoring.js';
import type { SourceGroup } from './search.js';

export interface FeedJob {
  company: string;
  title: string;
  location: string;
  url: string;
  /** Where the full text can be read when `url` needs a browser. */
  readAt?: string;
  /** YYYY-MM-DD */
  postedAt: string;
}

export interface FeedResult {
  jobs: FeedJob[];
  /** Feeds that could not be read. */
  failed: string[];
}

export interface FeedInput {
  group: SourceGroup;
  profile: Profile;
  rules: Rules;
  tracked: readonly JobKey[];
  today: string;
  fetch?: typeof fetch | undefined;
  /** Wait between two questions to one site; tests set 0. */
  pauseMs?: number | undefined;
}

interface Request {
  name: string;
  url: string;
  read: (body: unknown) => FeedJob[];
}

const MAX_JOBS = 25;
/** So one company with hundreds of openings does not hide the others. */
const MAX_PER_COMPANY = 8;
/** These sites turn away visitors who ask too often, so each gets a few questions, one by one. */
const MAX_TITLES = 3;
const MAX_PLACES = 2;
const PAUSE_MS = 400;

/** Company name to the name of its public Greenhouse board. */
const GREENHOUSE = { Stripe: 'stripe', Cloudflare: 'cloudflare', Databricks: 'databricks' };

const day = (value: string | number) => {
  const date = new Date(typeof value === 'number' ? value * 1000 : value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};

function greenhouse(company: string, board: string): Request {
  const url = `https://boards-api.greenhouse.io/v1/boards/${board}/jobs`;
  const Body = z.object({
    jobs: z.array(
      z.object({
        id: z.number(),
        title: z.string(),
        location: z.object({ name: z.string() }),
        first_published: z.string().nullish(),
        updated_at: z.string(),
      }),
    ),
  });
  return {
    name: company,
    url,
    read: (body) =>
      Body.parse(body).jobs.map((job) => ({
        company,
        title: job.title,
        location: job.location.name,
        url: `https://boards.greenhouse.io/${board}/jobs/${job.id}`,
        readAt: `${url}/${job.id}`,
        postedAt: day(job.first_published ?? job.updated_at),
      })),
  };
}

/** Amazon writes countries as three letters. */
const AMAZON_COUNTRIES: Record<string, string> = Object.fromEntries(
  'ARE UAE,AUS Australia,AUT Austria,BEL Belgium,BRA Brazil,CAN Canada,CHE Switzerland,CHL Chile,COL Colombia,CRI Costa Rica,CZE Czechia,DEU Germany,DNK Denmark,EGY Egypt,ESP Spain,FIN Finland,FRA France,GBR UK,HKG Hong Kong,IDN Indonesia,IND India,IRL Ireland,ISR Israel,ITA Italy,JOR Jordan,JPN Japan,KOR South Korea,LUX Luxembourg,MEX Mexico,MYS Malaysia,NLD Netherlands,NZL New Zealand,PHL Philippines,POL Poland,PRT Portugal,ROU Romania,SAU Saudi Arabia,SGP Singapore,SWE Sweden,THA Thailand,TUR Turkey,TWN Taiwan,USA USA,VNM Vietnam,ZAF South Africa'
    .split(',')
    .map((entry) => [entry.slice(0, 3), entry.slice(4)]),
);

function amazon(title: string): Request {
  const Body = z.object({
    jobs: z.array(
      z.object({
        title: z.string(),
        normalized_location: z.string(),
        posted_date: z.string(),
        job_path: z.string(),
      }),
    ),
  });
  const query = new URLSearchParams({ base_query: title, sort: 'recent', result_limit: '100' });
  return {
    name: 'Amazon',
    url: `https://www.amazon.jobs/en/search.json?${query}`,
    read: (body) =>
      Body.parse(body).jobs.map((job) => ({
        company: 'Amazon',
        title: job.title,
        location: job.normalized_location.replace(
          /\b[A-Z]{3}$/,
          (code) => AMAZON_COUNTRIES[code] ?? code,
        ),
        url: `https://www.amazon.jobs${job.job_path}`,
        postedAt: day(`${job.posted_date} UTC`),
      })),
  };
}

function microsoft(title: string, place: string): Request {
  const site = 'https://apply.careers.microsoft.com';
  const Body = z.object({
    data: z.object({
      positions: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          locations: z.array(z.string()),
          postedTs: z.number(),
          positionUrl: z.string(),
        }),
      ),
    }),
  });
  const query = new URLSearchParams({
    domain: 'microsoft.com',
    query: title,
    location: place,
    start: '0',
  });
  return {
    name: 'Microsoft',
    url: `${site}/api/pcsx/search?${query}`,
    read: (body) =>
      Body.parse(body).data.positions.map((job) => ({
        company: 'Microsoft',
        title: job.name,
        location: job.locations.join('; '),
        url: `${site}${job.positionUrl}`,
        readAt: `${site}/api/pcsx/position_details?position_id=${job.id}&domain=microsoft.com`,
        postedAt: day(job.postedTs),
      })),
  };
}

function netflix(title: string, place: string): Request {
  const api = 'https://explore.jobs.netflix.net/api/apply/v2/jobs';
  const Body = z.object({
    positions: z.array(
      z.object({
        id: z.number(),
        name: z.string(),
        location: z.string(),
        t_create: z.number(),
        canonicalPositionUrl: z.string(),
      }),
    ),
  });
  const query = new URLSearchParams({ domain: 'netflix.com', query: title, location: place });
  return {
    name: 'Netflix',
    url: `${api}?${query}`,
    read: (body) =>
      Body.parse(body).positions.map((job) => ({
        company: 'Netflix',
        title: job.name,
        location: job.location,
        url: job.canonicalPositionUrl,
        readAt: `${api}/${job.id}?domain=netflix.com`,
        postedAt: day(job.t_create),
      })),
  };
}

function himalayas(title: string, place: string): Request {
  const Body = z.object({
    jobs: z.array(
      z.object({
        title: z.string(),
        companyName: z.string(),
        guid: z.string(),
        pubDate: z.number(),
        locationRestrictions: z.array(z.string()),
      }),
    ),
  });
  const query = new URLSearchParams({ q: title, country: place, sort: 'recent' });
  return {
    name: 'himalayas.app',
    url: `https://himalayas.app/jobs/api/search?${query}`,
    read: (body) =>
      Body.parse(body).jobs.map((job) => ({
        company: job.companyName,
        title: job.title,
        // The search already kept to this country; the full list can name fifty.
        location: job.locationRestrictions.length ? `Remote - ${place}` : 'Remote',
        url: job.guid,
        postedAt: day(job.pubDate),
      })),
  };
}

function remoteOk(): Request {
  // The first entry is a legal notice, not a job.
  const Job = z.object({
    position: z.string(),
    company: z.string(),
    location: z.string(),
    date: z.string(),
    url: z.string(),
  });
  return {
    name: 'remoteok.com',
    url: 'https://remoteok.com/api',
    read: (body) =>
      z
        .array(z.unknown())
        .parse(body)
        .flatMap((row) => Job.safeParse(row).data ?? [])
        .map((job) => ({
          company: job.company,
          title: job.position,
          location: `Remote${job.location ? ` - ${job.location}` : ''}`,
          url: job.url,
          postedAt: day(job.date),
        })),
  };
}

function requests({ group, profile, rules }: FeedInput): Request[] {
  const titles = profile.targetTitles.slice(0, MAX_TITLES);
  const { relocate, remoteFrom } = rules.locations;
  const each = (places: string[], request: (title: string, place: string) => Request) =>
    titles.flatMap((title) => places.slice(0, MAX_PLACES).map((place) => request(title, place)));

  if (group.key === 'bigTech') {
    const places = relocate.length ? relocate : remoteFrom;
    return [
      ...Object.entries(GREENHOUSE).map(([company, board]) => greenhouse(company, board)),
      ...titles.map(amazon),
      ...each(places, microsoft),
      ...each(places, netflix),
    ];
  }
  if (group.key === 'remote') {
    // This board filters by country, so "EU" or "Worldwide" is no use to it.
    const countries = remoteFrom.filter(isCountry);
    return [
      ...(group.targets.includes('himalayas.app') ? each(countries, himalayas) : []),
      ...(group.targets.includes('remoteok.com') ? [remoteOk()] : []),
    ];
  }
  return [];
}

/** True when the title contains every word of one of the target titles. */
function wanted(title: string, targets: readonly string[]): boolean {
  const words = new Set(normalizeTitle(title.replace(/[()[\]]/g, ' ')).split(' '));
  return targets.some((target) =>
    normalizeTitle(target)
      .split(' ')
      .every((word) => words.has(word)),
  );
}

/** One plain line: feed text ends up in the brief an AI reads. */
const line = (text: string) =>
  text
    .replace(/[\s|`<>]+/g, ' ')
    .trim()
    .slice(0, 140);

const isWebAddress = (url: string) => /^https:\/\/[\w.-]+\.[a-z]{2,}\/[^\s|`<>]*$/i.test(url);

/** Open postings from the group's public job lists that fit the titles, places and dates. */
export async function readFeeds(input: FeedInput): Promise<FeedResult> {
  const { profile, rules, tracked, today } = input;
  const get = input.fetch ?? fetch;
  const since = new Date(`${today}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - rules.recencyDays);
  const oldest = since.toISOString().slice(0, 10);

  const sites = new Map<string, Request[]>();
  for (const request of requests(input)) {
    sites.set(request.name, [...(sites.get(request.name) ?? []), request]);
  }
  const found = new Map<string, FeedJob>();
  const failed: string[] = [];
  const readSite = async (name: string, questions: Request[]) => {
    try {
      for (const [i, request] of questions.entries()) {
        if (i) await new Promise((done) => setTimeout(done, input.pauseMs ?? PAUSE_MS));
        const response = await get(request.url, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        for (const job of request.read(await response.json())) found.set(job.url, job);
      }
    } catch {
      failed.push(name); // what it answered before this still counts
    }
  };
  await Promise.all([...sites].map(([name, questions]) => readSite(name, questions)));

  const fitting = [...found.values()]
    .filter((job) => isWebAddress(job.url) && job.postedAt >= oldest)
    .filter((job) => wanted(job.title, profile.targetTitles))
    .filter((job) => {
      const remote = /\bremote\b/i.test(job.location);
      const { fit } = assessLocation({ location: job.location, remote }, profile, rules);
      return fit === 'remote' || fit === 'relocate';
    })
    .sort((a, b) => b.postedAt.localeCompare(a.postedAt))
    .map((job) => ({ ...job, role: job.title }));
  // Large companies list the same opening many times; the newest one is enough.
  const perCompany = new Map<string, number>();
  const jobs = dedupeJobs(fitting, tracked)
    .unique.filter(({ company }) => {
      const count = (perCompany.get(company) ?? 0) + 1;
      perCompany.set(company, count);
      return count <= MAX_PER_COMPANY;
    })
    .slice(0, MAX_JOBS)
    .map(({ role, ...job }) => ({
      ...job,
      company: line(job.company),
      title: line(role),
      location: line(job.location),
    }));
  return { jobs, failed: failed.sort() };
}
