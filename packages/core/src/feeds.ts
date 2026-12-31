/**
 * Public job lists the kit reads itself, without AI. Scouts then start from postings that exist,
 * instead of guessing addresses that end in a 404. Every feed is public and needs no sign-in.
 */
import { z } from 'zod';

import { dedupeJobs, type JobKey, normalizeTitle } from './dedupe.js';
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
}

interface Request {
  name: string;
  url: string;
  read: (body: unknown) => FeedJob[];
}

const MAX_JOBS = 25;
const REQUESTS_AT_ONCE = 6;
/** One search per title and place would grow fast, so only the first few of each are used. */
const MAX_TITLES = 4;
const MAX_PLACES = 4;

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
        location: job.normalized_location,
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
    // This board filters by country, so a bloc such as "EU" is no use to it.
    const countries = remoteFrom.filter((place) => !/^(eu|eea|europe|emea|anywhere)$/i.test(place));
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

  const queue = requests(input);
  const found = new Map<string, FeedJob>();
  const failed = new Set<string>();
  const worker = async () => {
    for (let request = queue.shift(); request; request = queue.shift()) {
      if (failed.has(request.name)) continue;
      try {
        const response = await get(request.url, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        for (const job of request.read(await response.json())) found.set(job.url, job);
      } catch {
        failed.add(request.name);
      }
    }
  };
  await Promise.all(Array.from({ length: REQUESTS_AT_ONCE }, worker));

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
  const jobs = dedupeJobs(fitting, tracked)
    .unique.slice(0, MAX_JOBS)
    .map(({ role, ...job }) => ({
      ...job,
      company: line(job.company),
      title: line(role),
      location: line(job.location),
    }));
  return { jobs, failed: [...failed].sort() };
}
