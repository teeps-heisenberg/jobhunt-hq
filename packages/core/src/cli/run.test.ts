import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { countPages, findSoffice } from '@jobhunt-hq/resume';
import { beforeEach, describe, expect, it } from 'vitest';

import { fakeTool } from '../daily.fixture.js';
import { dailyStatePath, readDailyState, type RunSystem } from '../daily.js';
import { openDb } from '../db/client.js';
import { getJob, listArtifacts, listEvents, listSearches } from '../db/repo.js';
import { extractSkills } from './skills.js';
import { run, USAGE } from './run.js';

const repoRoot = join(import.meta.dirname, '../../../..');
const TODAY = '2026-10-22';

let cwd: string;
let out: string[];
let err: string[];

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'jh-cli-'));
  mkdirSync(join(cwd, 'config'));
  mkdirSync(join(cwd, 'data'));
  copyFileSync(join(repoRoot, 'config/profile.example.yaml'), join(cwd, 'config/profile.yaml'));
  copyFileSync(join(repoRoot, 'config/rules.example.yaml'), join(cwd, 'config/rules.yaml'));
  copyFileSync(join(repoRoot, 'data/examples/master.json'), join(cwd, 'data/master.json'));
  out = [];
  err = [];
});

/** Stands in for the internet: nothing answers unless a test says so. */
let web: typeof fetch;
beforeEach(() => {
  web = () => Promise.reject(new Error('offline'));
});

const jh = (...argv: string[]) =>
  run(argv, {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    cwd,
    env: {},
    today: TODAY,
    fetch: web,
  });

const scoutRows = [
  {
    company: 'Acme',
    role: 'Full Stack Engineer',
    location: 'Remote - EU',
    remote: true,
    url: 'https://boards.greenhouse.io/acme/jobs/111',
    postedAt: '2026-10-20',
    minYears: 3,
    keyRequirements: ['TypeScript', 'React', 'PostgreSQL'],
    why: 'Stack matches.',
    gap: 'No NestJS in production.',
    source: 'ats',
  },
  {
    company: 'Globex',
    role: 'Senior Platform Engineer',
    location: 'Austin, US',
    remote: false,
    url: 'https://globex.example/jobs/2',
    minYears: 7,
    keyRequirements: ['Go'],
    source: 'bigTech',
  },
  {
    company: 'ACME Inc',
    role: 'Full-Stack Developer (Remote)',
    location: 'Remote (EU)',
    remote: true,
    url: 'https://acme.example/careers?gh_jid=111',
    source: 'remote',
  },
];

function writeScout(name = 'scout.json', rows: unknown = scoutRows) {
  const path = join(cwd, name);
  writeFileSync(path, JSON.stringify(rows));
  return path;
}

describe('usage and errors', () => {
  it('prints usage with no command and exits 2', async () => {
    expect(await jh()).toBe(2);
    expect(out.join('\n')).toBe(USAGE);
  });

  it('prints usage with --help and exits 0', async () => {
    expect(await jh('list', '--help')).toBe(0);
    expect(out[0]).toContain('Usage: jh <command>');
  });

  it('rejects unknown commands and options', async () => {
    expect(await jh('frobnicate')).toBe(2);
    expect(err[0]).toMatch(/Unknown command: frobnicate/);
    expect(await jh('list', '--bogus')).toBe(2);
  });
});

describe('add-jobs', () => {
  it('inserts, dedupes, scores and records a search run', async () => {
    const file = writeScout();
    expect(await jh('add-jobs', file, '--focus', 'full stack')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('Inserted 2 of 3 (1 duplicates, 0 no longer open, 1 skipped by rules)');
    expect(text).toMatch(/acme-full-stack-engineer-eu\s+[45]\.\d\s+Shortlisted/);
    expect(text).toMatch(/globex-senior-platform-engineer-austin\s+0\.0\s+Skipped/);
    expect(text).toContain('Duplicates:');
    expect(text).toContain('= acme-full-stack-engineer-eu (ats-id)');
    expect(text).toMatch(/Skipped by rules:\n.*asks for 7\+ years/);

    const { db, close } = openDb({ path: join(cwd, 'data/jobhunt.db') });
    try {
      const acme = getJob(db, 'acme-full-stack-engineer-eu');
      expect(acme).toMatchObject({
        status: 'Shortlisted',
        why: 'Stack matches.',
        gaps: 'No NestJS in production.',
        batch: '2026-10-22-ats',
      });
      expect(acme!.visaNote).toBe('remote from an allowed location');
      const globex = getJob(db, 'globex-senior-platform-engineer-austin');
      expect(globex!.gaps).toMatch(/asks for 7\+ years/);
      expect(listSearches(db)).toMatchObject([
        { focus: 'full stack', found: 3, new: 1, skipped: 2 },
      ]);
    } finally {
      close();
    }
  });

  it('accepts the {jobs, rejected} scout shape and --json output', async () => {
    const file = writeScout('scout.json', {
      jobs: [scoutRows[0]],
      rejected: [{ title: 'Acme Staff Eng', reason: '8 years' }],
    });
    expect(await jh('add-jobs', file, '--json')).toBe(0);
    const summary = JSON.parse(out.join('\n'));
    expect(summary.inserted).toEqual([
      { id: 'acme-full-stack-engineer-eu', score: expect.any(Number), status: 'Shortlisted' },
    ]);
    expect(summary.rejectedByScout).toEqual([{ title: 'Acme Staff Eng', reason: '8 years' }]);
  });

  it('is idempotent: a second run finds only duplicates', async () => {
    const file = writeScout();
    await jh('add-jobs', file);
    out = [];
    expect(await jh('add-jobs', file)).toBe(0);
    expect(out[0]).toContain('Inserted 0 of 3 (3 duplicates');
  });

  it('--dry-run writes nothing', async () => {
    const file = writeScout();
    expect(await jh('add-jobs', file, '--dry-run')).toBe(0);
    expect(out[0]).toMatch(/^Would insert 2 of 3/);
    out = [];
    await jh('list');
    expect(out[0]).toBe('No jobs match.');
  });

  it('fails with a schema report on bad rows and exits 2', async () => {
    const file = writeScout('bad.json', [
      { company: 'Acme', role: 'X', location: 'Y', url: 'not a url' },
    ]);
    expect(await jh('add-jobs', file)).toBe(2);
    expect(err[0]).toMatch(/rows do not match the Job schema\.\n {2}- jobs\.0\.url/);
    expect(await jh('add-jobs', join(cwd, 'missing.json'))).toBe(2);
    expect(err[1]).toMatch(/File not found/);
  });

  it('fails clearly when config is missing', async () => {
    const file = writeScout();
    expect(await jh('add-jobs', file, '--config-dir', 'nowhere')).toBe(1);
    expect(err[0]).toMatch(/profile\.yaml: not found/);
  });

  it('warns when master.json is missing but still inserts', async () => {
    const file = writeScout('one.json', [scoutRows[0]]);
    expect(await jh('add-jobs', file, '--master', 'data/none.json')).toBe(0);
    expect(err[0]).toMatch(/warning: .*none\.json not found/);
    expect(out[0]).toContain('Inserted 1 of 1');
  });
});

describe('list, set-status, note, score', () => {
  beforeEach(async () => {
    await jh('add-jobs', writeScout());
    out = [];
    err = [];
  });

  it('lists as table, ids and json with filters', async () => {
    expect(await jh('list')).toBe(0);
    expect(out[0]).toMatch(/^id\s+score\s+status\s+company/);
    expect(out[0]!.split('\n')).toHaveLength(4);

    out = [];
    await jh('list', '--status', 'Shortlisted', '--min-score', '4', '--format', 'ids');
    const ids = JSON.parse(out.join('\n'));
    expect(ids).toEqual([
      {
        id: 'acme-full-stack-engineer-eu',
        company: 'Acme',
        role: 'Full Stack Engineer',
        location: 'Remote - EU',
        url: 'https://boards.greenhouse.io/acme/jobs/111',
      },
    ]);

    out = [];
    await jh('list', '--status', 'skipped', '--json');
    expect(JSON.parse(out.join('\n'))).toHaveLength(1);

    out = [];
    await jh('list', '--company', 'nobody');
    expect(out[0]).toBe('No jobs match.');

    expect(await jh('list', '--status', 'Ghosted')).toBe(2);
    expect(await jh('list', '--format', 'yaml')).toBe(2);
  });

  it('sets status with a computed follow-up and an event', async () => {
    expect(
      await jh('set-status', 'acme-full-stack-engineer-eu', 'applied', '--note', 'via Greenhouse'),
    ).toBe(0);
    expect(out[0]).toBe('acme-full-stack-engineer-eu: Applied, follow up on 2026-11-01');

    const { db, close } = openDb({ path: join(cwd, 'data/jobhunt.db') });
    try {
      const events = listEvents(db, 'acme-full-stack-engineer-eu');
      expect(events).toHaveLength(1);
      expect(events[0]!.payload).toEqual({
        from: 'Shortlisted',
        to: 'Applied',
        note: 'via Greenhouse',
      });
    } finally {
      close();
    }

    out = [];
    await jh('set-status', 'acme-full-stack-engineer-eu', 'Responded', '--follow-up', '2026-11-20');
    expect(out[0]).toBe('acme-full-stack-engineer-eu: Responded, follow up on 2026-11-20');

    expect(
      await jh('set-status', 'acme-full-stack-engineer-eu', 'Applied', '--follow-up', 'soon'),
    ).toBe(2);
    expect(await jh('set-status', 'missing', 'Applied')).toBe(1);
    expect(err.at(-1)).toMatch(/No job with id "missing"/);
  });

  it('lists due follow-ups', async () => {
    await jh('set-status', 'acme-full-stack-engineer-eu', 'Applied', '--follow-up', '2026-10-20');
    out = [];
    await jh('list', '--due');
    expect(out[0]).toContain('acme-full-stack-engineer-eu');
    expect(out[0]!.split('\n')).toHaveLength(3);
  });

  it('adds notes', async () => {
    expect(await jh('note', 'acme-full-stack-engineer-eu', 'Recruiter', 'replied')).toBe(0);
    expect(out[0]).toBe('acme-full-stack-engineer-eu: note added');
    out = [];
    await jh('list', '--json', '--company', 'Acme');
    expect(JSON.parse(out.join('\n'))[0].notes).toBe('2026-10-22: Recruiter replied');
    expect(await jh('note', 'acme-full-stack-engineer-eu')).toBe(2);
  });

  it('re-scores with LLM text and requirements', async () => {
    expect(
      await jh(
        'score',
        'acme-full-stack-engineer-eu',
        '--why',
        'Three years of React and Node.',
        '--gap',
        'No Rust.',
        '--requirements',
        'Rust, Kubernetes, TypeScript',
        '--min-years',
        '3',
      ),
    ).toBe(0);
    expect(out[0]).toMatch(/^acme-full-stack-engineer-eu: score \d\.\d, status New/);
    expect(out.join('\n')).toMatch(/skills\s+0\.33\s+1\/3 matched; missing: Rust, Kubernetes/);

    out = [];
    await jh('list', '--json', '--company', 'Acme');
    const [job] = JSON.parse(out.join('\n'));
    expect(job).toMatchObject({
      why: 'Three years of React and Node.',
      gaps: 'No Rust.',
      status: 'New',
    });
  });

  it('score reads a JSON file and lets flags override it', async () => {
    writeFileSync(
      join(cwd, 'score.json'),
      JSON.stringify({
        why: 'From file.',
        gap: 'File gap.',
        visaNote: 'Sponsorship available',
        minYears: 2,
        keyRequirements: ['TypeScript', 'React'],
        salaryText: 'USD 3,000-4,000/month',
        postedAt: '2026-10-21',
      }),
    );
    expect(
      await jh(
        'score',
        'acme-full-stack-engineer-eu',
        '--from',
        'score.json',
        '--gap',
        'Flag gap.',
        '--json',
      ),
    ).toBe(0);
    const { job, result } = JSON.parse(out.join('\n'));
    expect(job).toMatchObject({
      why: 'From file.',
      gaps: 'Flag gap.',
      visaNote: 'Sponsorship available',
      salaryText: 'USD 3,000-4,000/month',
      postedAt: '2026-10-21',
      status: 'Shortlisted',
    });
    expect(result.factors.skills.note).toBe('all 2 requirements matched');
    expect(result.factors.salary.value).toBe(1);

    writeFileSync(join(cwd, 'bad.json'), JSON.stringify({ minYears: 'three' }));
    expect(await jh('score', 'acme-full-stack-engineer-eu', '--from', 'bad.json')).toBe(2);
    expect(err.at(-1)).toMatch(/invalid score file\.\n {2}- minYears/);
    expect(await jh('score', 'acme-full-stack-engineer-eu', '--from', 'none.json')).toBe(2);
  });

  it('score keeps a status the user set by hand', async () => {
    await jh('set-status', 'acme-full-stack-engineer-eu', 'Applied');
    out = [];
    await jh('score', 'acme-full-stack-engineer-eu', '--requirements', 'Rust', '--json');
    expect(JSON.parse(out.join('\n')).job.status).toBe('Applied');
  });
});

describe('stats and export-csv', () => {
  it('reports the funnel and writes CSV', async () => {
    await jh('add-jobs', writeScout());
    await jh('set-status', 'acme-full-stack-engineer-eu', 'Applied', '--follow-up', '2026-10-01');
    out = [];

    expect(await jh('stats')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('Tracked: 2 jobs at 2 companies');
    expect(text).toMatch(/Applied\s+1/);
    expect(text).toContain('Applied: 1  Responded: 0 (0% of applied)  Follow-ups due: 1');

    out = [];
    await jh('stats', '--json');
    expect(JSON.parse(out.join('\n')).byStatus.Skipped).toBe(1);

    out = [];
    expect(await jh('export-csv', 'out/jobs.csv')).toBe(0);
    const csv = readFileSync(join(cwd, 'out/jobs.csv'), 'utf8').split('\r\n');
    expect(csv[0]).toMatch(/^id,company,role,location/);
    expect(csv).toHaveLength(4);
    expect(csv[1]).toContain('acme-full-stack-engineer-eu');

    out = [];
    await jh('export-csv');
    expect(out[0]!.split('\n')).toHaveLength(3);
  });
});

describe('extractSkills', () => {
  it('reads the example master.json', () => {
    const master = JSON.parse(readFileSync(join(repoRoot, 'data/examples/master.json'), 'utf8'));
    const skills = extractSkills(master);
    expect(skills).toEqual(
      expect.arrayContaining(['TypeScript', 'React', 'PostgreSQL', 'Docker', 'TDD']),
    );
    expect(skills).not.toContain('Languages');
  });

  it('tolerates other shapes', () => {
    expect(extractSkills({ skills: ['Go', 'Rust and C'] })).toEqual(['Go', 'Rust', 'C']);
    expect(extractSkills({ skills: { Backend: ['Node.js'], Cloud: 'AWS, GCP' } })).toEqual([
      'Node.js',
      'AWS',
      'GCP',
    ]);
    expect(extractSkills({ skills: [{ group: 'X', items: ['Kafka'] }] })).toEqual(['Kafka']);
    expect(extractSkills(null)).toEqual([]);
  });
});

describe('show, import-cv, doctor', () => {
  it('shows one job with timeline and artifacts', async () => {
    await jh('add-jobs', writeScout('one.json', [scoutRows[0]]));
    await jh('set-status', 'acme-full-stack-engineer-eu', 'Applied', '--note', 'via form');
    await jh('note', 'acme-full-stack-engineer-eu', 'Recruiter replied');
    out = [];
    expect(await jh('show', 'acme-full-stack-engineer-eu')).toBe(0);
    const text = out.join('\n');
    expect(text.split('\n')[0]).toBe('Acme: Full Stack Engineer');
    expect(text).toMatch(/^status\s+Applied$/m);
    expect(text).toMatch(/^why\s+Stack matches\.$/m);
    expect(text).toContain('notes\n  2026-10-22: Recruiter replied');
    expect(text).toMatch(
      /timeline\n.*status_change\s+Shortlisted -> Applied: via form\n.*note\s+Recruiter replied/,
    );
    expect(text).not.toContain('artifacts');

    out = [];
    await jh('show', 'acme-full-stack-engineer-eu', '--json');
    const json = JSON.parse(out.join('\n'));
    expect(json.events).toHaveLength(2);
    expect(json.artifacts).toEqual([]);
    expect(await jh('show', 'missing')).toBe(1);
  });

  it('imports a CV to data/imports and prints the text', async () => {
    const src = join(cwd, 'my cv.txt');
    writeFileSync(src, 'Sam Rivera\nEngineer\n');
    expect(await jh('import-cv', src)).toBe(0);
    expect(out.join('\n')).toBe('Sam Rivera\nEngineer');
    expect(err[0]).toMatch(/Read TXT, 19 characters\. Wrote .*data[\\/]imports[\\/]my cv\.txt/);
    expect(readFileSync(join(cwd, 'data/imports/my cv.txt'), 'utf8')).toBe(
      'Sam Rivera\nEngineer\n',
    );

    out = [];
    expect(await jh('import-cv', src, '--out', 'cv.txt', '--json')).toBe(0);
    expect(JSON.parse(out.join('\n'))).toMatchObject({
      format: 'txt',
      text: 'Sam Rivera\nEngineer',
    });
    expect(readFileSync(join(cwd, 'cv.txt'), 'utf8')).toBe('Sam Rivera\nEngineer\n');

    expect(await jh('import-cv', join(cwd, 'nope.pdf'))).toBe(2);
    writeFileSync(join(cwd, 'cv.odt'), 'x');
    expect(await jh('import-cv', join(cwd, 'cv.odt'))).toBe(1);
    expect(err.at(-1)).toMatch(/Unsupported CV format/);
  });

  it('doctor passes with the example files and fails on a broken one', async () => {
    expect(await jh('doctor')).toBe(0);
    const text = out.join('\n');
    expect(text).toMatch(/^ok {3}config\/profile\.yaml\s+Sam Rivera, 3 years, 4 target titles$/m);
    expect(text).toMatch(/^ok {3}config\/rules\.yaml\s+years bar 4, 2 pages, 4 salary bands$/m);
    expect(text).toMatch(
      /^ok {3}data\/master\.json\s+Sam Rivera, 2 positions, 3 projects, 6 skill groups$/m,
    );
    expect(text).toMatch(/^ok {3}database\s+.*jobhunt\.db \(0 jobs\)$/m);
    expect(text).toMatch(/^(ok {2}|opt ) LibreOffice/m);
    expect(text).toMatch(/^(ok {2}|opt ) Google Chrome/m);
    expect(text).toContain('Ready. Ask your AI tool to find jobs');

    writeFileSync(join(cwd, 'data/master.json'), JSON.stringify({ name: 'X' }));
    out = [];
    err = [];
    expect(await jh('doctor', '--config-dir', 'nowhere')).toBe(1);
    const failed = out.join('\n');
    expect(failed).toMatch(/^todo config\/profile\.yaml\s+not made yet/m);
    expect(failed).toMatch(/^FAIL data\/master\.json\s+.*invalid\.\n {5} {2}- title: /m);
    expect(err.at(-1)).toBe('1 thing to fix');
    expect(failed).toContain(
      'Next: open this folder in Claude Code, Codex or Cursor and ask: set up my profile.',
    );
    expect(failed).toContain('pnpm demo starts the dashboard');

    out = [];
    await jh('doctor', '--json');
    const checks = JSON.parse(out.join('\n')) as Array<{ name: string; ok: boolean }>;
    expect(checks.map((c) => c.name)).toEqual([
      'config/profile.yaml',
      'config/rules.yaml',
      'data/master.json',
      'database',
      'LibreOffice',
      'Google Chrome',
      'Daily search',
    ]);
  });

  it('doctor treats a first run as normal, not as an error', async () => {
    const args = ['--config-dir', 'nowhere', '--master', 'nowhere.json'];
    expect(await jh('doctor', ...args)).toBe(0);
    expect(err).toEqual([]);
    expect(out.join('\n')).toContain('ask: set up my profile');
  });

  it('prints the walkthrough', async () => {
    expect(await jh('guide')).toBe(0);
    expect(out.join('\n')).toMatch(/^# JobHunt HQ guide\n/);
  });
});

describe('add-jobs link check and rescore', () => {
  const closed = (async (url: string) => ({
    status: url.includes('acme') ? 404 : 200,
    url,
    body: null,
  })) as unknown as typeof fetch;

  it('leaves out postings that are gone, unless told not to look', async () => {
    web = closed;
    const file = writeScout('two.json', scoutRows.slice(0, 2));
    expect(await jh('add-jobs', file, '--dry-run', '--no-link-check', '--json')).toBe(0);
    expect(JSON.parse(out.join('\n'))).toMatchObject({ gone: [], inserted: [{}, {}] });
    out = [];
    expect(await jh('add-jobs', file)).toBe(0);
    expect(out.join('\n')).toContain('Not added, the posting is no longer open:');
    expect(out.join('\n')).toContain('  Acme: Full Stack Engineer');
    out = [];
    await jh('list', '--format', 'ids');
    expect(out.join('\n')).not.toContain('acme');
  });

  it('says what came closest when nothing is shortlisted', async () => {
    const row = { ...scoutRows[0], keyRequirements: ['Rust', 'Kubernetes', 'React'] };
    await jh('add-jobs', writeScout('one.json', [row]));
    expect(out.join('\n')).toMatch(
      /None reached 4, .*Closest:\n {2}3\.\d Acme: Full Stack Engineer: 1\/3 matched; missing: Rust, Kubernetes/,
    );
  });

  it('scores saved search results again and keeps what the user decided', async () => {
    mkdirSync(join(cwd, 'data/scout'), { recursive: true });
    const row = (n: number, more = {}) => ({
      ...scoutRows[0],
      company: `Acme ${n}`,
      url: `https://acme${n}.example/jobs/${n}`,
      keyRequirements: ['Rust', 'Go', 'Scala'],
      ...more,
    });
    await jh('add-jobs', writeScout('old.json', [row(1), row(2), row(3), row(4)]));
    const now = ['TypeScript', 'React', 'PostgreSQL'];
    writeScout(
      'data/scout/ats.result.json',
      [1, 2, 3].map((n) => row(n, { keyRequirements: now })),
    );
    writeFileSync(join(cwd, 'data/scout/broken.result.json'), '{');
    await jh('set-status', 'acme-2-full-stack-engineer-eu', 'Skipped');
    await jh('set-status', 'acme-3-full-stack-engineer-eu', 'Applied');
    out = [];
    expect(await jh('rescore')).toBe(0);
    expect(out.join('\n')).toContain('Scored 2 jobs again, 2 changed.');
    expect(out.join('\n')).toMatch(/acme-1-\S+\s+\d\.\d > 4\.\d\s+New > Shortlisted/);
    expect(out.join('\n')).toContain('1 left as they were');
    expect(err.join('\n')).toContain('broken.result.json left out');
    out = [];
    await jh('list', '--json');
    const status = Object.fromEntries(
      (JSON.parse(out.join('\n')) as Array<{ company: string; status: string }>).map((j) => [
        j.company,
        j.status,
      ]),
    );
    expect(status).toEqual({
      'Acme 1': 'Shortlisted',
      'Acme 2': 'Skipped',
      'Acme 3': 'Applied',
      'Acme 4': 'New',
    });
  });
});

describe('sources and scout-brief', () => {
  it('lists source groups from rules', async () => {
    expect(await jh('sources')).toBe(0);
    expect(out[0]).toMatch(/^group\s+enabled\s+label/);
    expect(out[0]).toMatch(
      /^ats\s+yes\s+Startups via public ATS boards\s+greenhouse, lever, ashby, workable$/m,
    );
    out = [];
    await jh('sources', '--json');
    expect(JSON.parse(out.join('\n'))).toHaveLength(5);
  });

  it('writes a brief with the tracked roles and reports the path', async () => {
    await jh('add-jobs', writeScout('one.json', [scoutRows[0]]));
    out = [];
    expect(await jh('scout-brief', 'ats', '--focus', 'fintech')).toBe(0);
    const path = out[0]!;
    expect(path).toMatch(/data[\\/]scout[\\/]ats\.md$/);
    const brief = readFileSync(path, 'utf8');
    expect(brief).toContain('# Job scout brief: Startups via public ATS boards');
    expect(brief).toContain('Focus for this run: fintech.');
    expect(brief).toContain(
      '- Acme | Full Stack Engineer | Remote - EU | https://boards.greenhouse.io/acme/jobs/111',
    );
    expect(brief).toContain('Date: 2026-10-22');

    out = [];
    expect(await jh('scout-brief', 'BigTech', '--out', 'brief.md', '--json')).toBe(0);
    expect(JSON.parse(out.join('\n'))).toMatchObject({ group: 'bigTech', tracked: 1 });
    expect(readFileSync(join(cwd, 'brief.md'), 'utf8')).toContain(
      'google.com/about/careers/applications/jobs/results',
    );

    expect(await jh('scout-brief', 'linkedin')).toBe(2);
    expect(err.at(-1)).toMatch(/Groups: bigTech, ats, remote, research, custom/);
    expect(await jh('scout-brief')).toBe(2);
  });
});

// Every run starts several stand-in programs, which is slow on a busy computer.
describe('daily-search', { timeout: 60_000 }, () => {
  const rules = () =>
    readFileSync(join(cwd, 'config/rules.yaml'), 'utf8').replace(/^dailyCvs.*$/m, '');
  /** A stand-in AI tool that answers one group and fails the others. */
  const answers = (group: string) => `
    let p = ''; process.stdin.on('data', (d) => (p += d)).on('end', () => {
      if (!p.includes('Source group key: ' + String.fromCharCode(96) + '${group}')) {
        console.error('usage limit reached'); process.exitCode = 1; return;
      }
      console.log(JSON.stringify({ jobs: ${JSON.stringify(scoutRows.slice(0, 2))} }));
    });`;
  let gone: string[] = [];
  beforeEach(() => (gone = []));
  const calls: string[][] = [];
  const system: RunSystem = (command, args) => {
    calls.push([command, ...args]);
    return { status: 0, stdout: '', stderr: '' };
  };
  const daily = (dir: string, ...argv: string[]) =>
    run(['daily-search', ...argv], {
      out: (l) => out.push(l),
      err: (l) => err.push(l),
      cwd,
      env: { ...process.env, PATH: dir },
      today: TODAY,
      system,
      fetch: get,
    });
  const get = (async (url: string) => ({
    status: gone.includes(url) ? 404 : 200,
    url,
    body: null,
  })) as unknown as typeof fetch;
  const bin = () => mkdtempSync(join(tmpdir(), 'jh-bin-'));

  it('turns on with the one AI tool that is installed, reports, and turns off', async () => {
    const dir = bin();
    const command = fakeTool(dir, 'claude', '');
    expect(await daily(dir)).toBe(0);
    expect(out.join('\n')).toContain('Daily search is off');
    expect(await daily(dir, 'on', '--at', '18:30')).toBe(0);
    expect(out.join('\n')).toContain('every day at 18:30, with Claude Code');
    expect(readDailyState(cwd)).toEqual({
      at: '18:30',
      tool: 'claude',
      command,
      path: dir,
      tries: {},
    });
    expect(calls.length).toBeGreaterThan(0);
    expect(await daily(dir, 'off')).toBe(0);
    expect(readDailyState(cwd)?.at).toBeNull();
  });

  it('asks which tool to use, and says what to install', async () => {
    const dir = bin();
    expect(await daily(dir, 'on')).toBe(1);
    expect(err.join('\n')).toContain('Install one and sign in once');
    expect(await daily(dir, 'on', '--tool', 'cursor')).toBe(1);
    expect(err.join('\n')).toContain('`grok` command');
    fakeTool(dir, 'claude', '');
    fakeTool(dir, 'codex', '');
    expect(await daily(dir, 'on')).toBe(2);
    expect(err.join('\n')).toContain('--tool claude (Claude Code) or --tool codex (Codex)');
    expect(await daily(dir, 'on', '--tool', 'gemini')).toBe(2);
    expect(await daily(dir, 'on', '--tool', 'codex', '--at', '8am')).toBe(2);
    expect(await daily(dir, 'sometimes')).toBe(2);
    expect(existsSync(dailyStatePath(cwd))).toBe(false);
  });

  it('stores what it finds, skips known jobs next time and names what failed', async () => {
    const dir = bin();
    writeFileSync(join(cwd, 'config/rules.yaml'), `${rules()}\ndailyCvs: 0\n`);
    fakeTool(dir, 'claude', answers('ats'));
    expect(await daily(dir, 'run')).toBe(0);
    const tracker = openDb({ path: join(cwd, 'data/jobhunt.db') });
    expect(listSearches(tracker.db)).toHaveLength(1);
    tracker.close();
    const first = readDailyState(cwd)!;
    expect(first.at).toBeNull();
    expect(first.lastRun).toMatchObject({ new: 1 }); // the other one is skipped by the rules
    expect(first.lastRun!.groups.filter((g) => !g.error)).toHaveLength(1);

    expect(await daily(dir, 'run')).toBe(0);
    expect(readDailyState(cwd)!.lastRun).toMatchObject({ new: 0 });
    out = [];
    expect(await daily(dir)).toBe(0);
    expect(out.join('\n')).toMatch(/Last search: .*\n {2}New jobs: 0/);
    expect(out.join('\n')).toContain('usage limit reached');
  });

  /** A stand-in that also reads postings, writes and checks; `replies` overrides an answer. */
  const fullTool = (dir: string, replies: Partial<Record<'read' | 'write' | 'check', unknown>>) => {
    const answer = {
      read: { state: 'open', summary: 'Builds a scheduling app.', keyRequirements: ['React'] },
      write: {
        title: 'Kubernetes Architect',
        summary: 'Full stack engineer who builds scheduling products in TypeScript.',
        skillOrder: ['Backend'],
        skills: { Backend: 'NestJS, Node.js, Kubernetes' },
        projectOrder: ['ProjectB'],
        bullets: [
          {
            from: '0.1',
            text: 'Shipped LLM summarisation with an evaluation set \u2014 re-run often.',
          },
          { from: '0.0', text: 'Built a scheduling product used by 900 clinics.' },
        ],
        coverNote: ['I build scheduling products.', 'I led a team of ten.', 'I can start soon.'],
        whyThisRole: ['Example SaaS: scheduling product', 'Ten years of Go'],
      },
      check: {
        results: [
          { id: 'title', unsupported: ['Kubernetes'] },
          ...['summary', 'bullet 0.1', 'cover 1', 'cover 3', 'why 1'].map((id) => ({ id })),
          { id: 'cover 2', unsupported: ['led a team of ten'] },
        ],
      },
      ...replies,
    };
    const log = join(dir, 'log.jsonl');
    fakeTool(
      dir,
      'claude',
      `let p = ''; process.stdin.on('data', (d) => (p += d)).on('end', () => {
        const kind = p.includes('Read this job posting') ? 'read'
          : p.includes('Fit this CV') ? 'write' : p.includes('Compare application text') ? 'check' : 'scout';
        fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ kind, p, args: process.argv.slice(2) }) + '\\n');
        const answer = ${JSON.stringify(answer)}[kind] ?? { jobs: p.includes('key: ' + String.fromCharCode(96) + 'ats') ? ${JSON.stringify(scoutRows.slice(0, 1))} : [] };
        if (answer === 'fail') { console.error('usage limit reached'); process.exitCode = 1; return; }
        console.log(JSON.stringify(answer));
      });`,
    );
    return () =>
      readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { kind: string; p: string; args: string[] });
  };
  const ACME = 'acme-full-stack-engineer-eu';
  const job = (id = ACME) => {
    const { db, close } = openDb({ path: join(cwd, 'data/jobhunt.db') });
    try {
      return { ...getJob(db, id)!, files: listArtifacts(db, id) };
    } finally {
      close();
    }
  };

  it('prepares a checked CV and cover note for the best new job', async () => {
    const dir = bin();
    const log = fullTool(dir, {});
    expect(await daily(dir, 'run', '--no-pdf')).toBe(0);
    expect(readDailyState(cwd)!.lastRun).toMatchObject({ new: 1, prepared: [ACME] });
    expect(
      job()
        .files.map((f) => f.kind)
        .sort(),
    ).toEqual(['cover', 'cv_docx', 'pack']);

    const spec = JSON.parse(readFileSync(join(cwd, `data/scout/${ACME}.variant.json`), 'utf8'));
    expect(spec.title).toBeUndefined(); // not cleared by the check
    expect(spec.skills.overrides).toEqual({ Backend: 'NestJS, Node.js' });
    expect(spec.experience[0].bullets).toEqual([
      'Shipped LLM summarisation with an evaluation set, re-run often.',
      expect.stringContaining('used by 200 clinics'), // 900 is not in the CV
    ]);
    const pack = readFileSync(join(cwd, 'output/acme/full-stack-engineer/pack.md'), 'utf8');
    expect(pack).toContain('made this CV and cover note without you');
    expect(pack).toContain('not in your CV: led a team of ten');
    expect(pack).not.toContain('Ten years of Go');

    // The CV and the web never meet in one call.
    expect(log().filter((call) => call.kind === 'write')).toHaveLength(1);
    for (const { p, args } of log()) {
      const web = args.some((arg) => arg.includes('WebFetch'));
      expect(web && p.includes('Example SaaS')).toBe(false);
      expect(p).not.toContain('sam@example.com');
    }

    // The next day the job already has its files.
    expect(await daily(dir, 'run', '--no-pdf')).toBe(0);
    expect(log().filter((call) => call.kind === 'write')).toHaveLength(1);
  });

  it('prepares the best jobs up to the limit, and the rest next time', async () => {
    const dir = bin();
    const log = fullTool(dir, {});
    const rows = ['Initech', 'Hooli'].map((company) => ({
      ...scoutRows[0],
      company,
      url: `https://${company}.example/jobs/1`,
    }));
    await jh('add-jobs', writeScout('two.json', rows));
    writeFileSync(join(cwd, 'config/rules.yaml'), `${rules()}\ndailyCvs: 2\n`);
    await daily(dir, 'run', '--no-pdf');
    expect(readDailyState(cwd)!.lastRun!.prepared).toHaveLength(2);
    await daily(dir, 'run', '--no-pdf');
    expect(readDailyState(cwd)!.lastRun!.prepared).toHaveLength(1);
    expect(log().filter((call) => call.kind === 'write')).toHaveLength(3);
  });

  it.runIf(findSoffice())('cuts a long CV to the page limit', async () => {
    const dir = bin();
    fullTool(dir, {});
    const path = join(cwd, 'data/master.json');
    const master = JSON.parse(readFileSync(path, 'utf8'));
    for (const position of master.experience) {
      const [bullet] = position.bullets;
      position.bullets = Array.from({ length: 9 }, (_, i) => `${bullet} Part ${i + 1}. ${bullet}`);
    }
    writeFileSync(path, JSON.stringify(master));
    await jh('tailor', 'generic');
    expect(await countPages(join(cwd, 'output/generic/cv.pdf'))).toBe(2);
    const config = rules().replace('maxPages: 2', 'maxPages: 1');
    writeFileSync(join(cwd, 'config/rules.yaml'), config);
    expect(await daily(dir, 'run')).toBe(0);
    const pdf = job().files.find((f) => f.kind === 'cv_pdf')!;
    expect(await countPages(join(cwd, pdf.path))).toBe(1);
    const spec = JSON.parse(readFileSync(join(cwd, `data/scout/${ACME}.variant.json`), 'utf8'));
    expect(spec.experience[1].bullets.length).toBeLessThan(9);
  });

  it('skips closed postings, found by the site or by the AI tool', async () => {
    const dir = bin();
    fullTool(dir, { read: { state: 'closed' } });
    expect(await daily(dir, 'run', '--no-pdf')).toBe(0);
    expect(job()).toMatchObject({ status: 'Skipped', files: [] });
    expect(readDailyState(cwd)!.lastRun).toMatchObject({ closed: [ACME], prepared: [] });

    await jh('set-status', ACME, 'Shortlisted');
    gone = [scoutRows[0]!.url];
    out = [];
    expect(await daily(dir, 'run', '--no-pdf')).toBe(0);
    expect(out[0]).toContain(`posting closed: ${ACME}`);
    expect(job().notes).toContain('Posting closed');
  });

  it('writes nothing when the posting forbids AI, and does not ask again', async () => {
    const dir = bin();
    const log = fullTool(dir, { read: { state: 'open', forbidsAi: 'No AI please.' } });
    await daily(dir, 'run', '--no-pdf');
    await daily(dir, 'run', '--no-pdf');
    expect(log().filter((call) => call.kind === 'read')).toHaveLength(1);
    expect(job()).toMatchObject({ status: 'Shortlisted', files: [] });
    expect(job().notes).toContain('does not allow AI-written applications');
  });

  it('saves no unchecked CV, and tries again after a usage limit', async () => {
    const dir = bin();
    fullTool(dir, { check: 'fail' });
    expect(await daily(dir, 'run', '--no-pdf')).toBe(0);
    expect(job().files).toEqual([]);
    expect(existsSync(join(cwd, 'output'))).toBe(false);
    expect(readDailyState(cwd)).toMatchObject({
      tries: {},
      lastRun: { stopped: 'usage limit reached' },
    });
    fullTool(dir, {});
    expect(await daily(dir, 'run', '--no-pdf')).toBe(0);
    expect(job().files).toHaveLength(3);
  });

  it('gives up on a job after two unusable answers and leaves existing files alone', async () => {
    const dir = bin();
    const log = fullTool(dir, { write: { sorry: true } });
    for (let i = 0; i < 3; i += 1) await daily(dir, 'run', '--no-pdf');
    expect(log().filter((call) => call.kind === 'write')).toHaveLength(2);
    expect(readDailyState(cwd)!.tries).toEqual({ [ACME]: 2 });

    rmSync(dailyStatePath(cwd));
    mkdirSync(join(cwd, 'output/acme/full-stack-engineer'), { recursive: true });
    writeFileSync(join(cwd, 'output/acme/full-stack-engineer/cv.docx'), 'mine');
    fullTool(dir, {});
    await daily(dir, 'run', '--no-pdf');
    expect(readFileSync(join(cwd, 'output/acme/full-stack-engineer/cv.docx'), 'utf8')).toBe('mine');
  });

  it('fails when nothing could be searched, and adds nothing', async () => {
    const dir = bin();
    fakeTool(dir, 'claude', answers('none'));
    expect(await daily(dir, 'run')).toBe(1);
    expect(err.join('\n')).toContain('No source could be searched');
    const tracker = openDb({ path: join(cwd, 'data/jobhunt.db') });
    expect(listSearches(tracker.db)).toHaveLength(0);
    tracker.close();
  });
});

describe('tailor', () => {
  beforeEach(async () => {
    await jh('add-jobs', writeScout('one.json', [scoutRows[0]]));
    out = [];
    err = [];
  });

  it('renders the master CV for a job, records artifacts and reports no claims', async () => {
    expect(await jh('tailor', 'acme-full-stack-engineer-eu', '--no-pdf')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('acme-full-stack-engineer-eu: OK');
    expect(text).toContain('docx   output/acme/full-stack-engineer/cv.docx');
    expect(text).toContain('pdf    skipped (--no-pdf)');
    expect(text).toContain('lint   clean');
    expect(text).toContain('verify before sending: nothing');
    expect(existsSync(join(cwd, 'output/acme/full-stack-engineer/cv.docx'))).toBe(true);

    out = [];
    await jh('show', 'acme-full-stack-engineer-eu', '--json');
    const { artifacts } = JSON.parse(out.join('\n'));
    expect(artifacts).toMatchObject([
      { kind: 'cv_docx', path: 'output/acme/full-stack-engineer/cv.docx', verifyItems: [] },
    ]);
  });

  it('applies a variant spec and lists new claims as verify items', async () => {
    writeFileSync(
      join(cwd, 'spec.json'),
      JSON.stringify({
        title: 'Full Stack Engineer, Applied AI',
        skills: { order: ['AI / ML'] },
        experience: [{ company: 'Example Agency', bullets: ['Led a team of four engineers.'] }],
      }),
    );
    expect(
      await jh(
        'tailor',
        'acme-full-stack-engineer-eu',
        '--variant',
        'spec.json',
        '--no-pdf',
        '--json',
      ),
    ).toBe(0);
    const summary = JSON.parse(out.join('\n'));
    expect(summary.ok).toBe(true);
    expect(summary.newClaims).toEqual([
      { where: 'title', text: 'Full Stack Engineer, Applied AI' },
      { where: 'experience.Example Agency', text: 'Led a team of four engineers.' },
    ]);
    out = [];
    await jh('show', 'acme-full-stack-engineer-eu', '--json');
    const { artifacts } = JSON.parse(out.join('\n'));
    expect(artifacts[0].verifyItems).toEqual([
      'title: Full Stack Engineer, Applied AI',
      'experience.Example Agency: Led a team of four engineers.',
    ]);
  });

  it('fails the style lint on a banned character but still writes the file', async () => {
    writeFileSync(join(cwd, 'spec.json'), JSON.stringify({ summary: 'Builder — of things.' }));
    expect(
      await jh('tailor', 'acme-full-stack-engineer-eu', '--variant', 'spec.json', '--no-pdf'),
    ).toBe(1);
    expect(out.join('\n')).toMatch(/NEEDS WORK[\s\S]*lint {3}1 issue[\s\S]*em dash/);
    expect(err.at(-1)).toBe('style lint failed');
    expect(existsSync(join(cwd, 'output/acme/full-stack-engineer/cv.docx'))).toBe(true);
  });

  it('renders a generic CV without a job and rejects bad input', async () => {
    expect(await jh('tailor', 'generic', '--no-pdf')).toBe(0);
    expect(out[0]).toBe('generic: OK');
    expect(existsSync(join(cwd, 'output/generic/cv.docx'))).toBe(true);

    expect(await jh('tailor')).toBe(2);
    expect(await jh('tailor', 'missing', '--no-pdf')).toBe(1);
    expect(await jh('tailor', 'generic', '--variant', 'none.json', '--no-pdf')).toBe(2);
    writeFileSync(join(cwd, 'bad.json'), JSON.stringify({ projects: { max: -1 } }));
    expect(await jh('tailor', 'generic', '--variant', 'bad.json', '--no-pdf')).toBe(2);
    expect(err.at(-1)).toMatch(/Variant could not be built/);
  });

  it('converts to PDF and checks pages when LibreOffice is available', async () => {
    const code = await jh('tailor', 'acme-full-stack-engineer-eu', '--json');
    const summary = JSON.parse(out.join('\n'));
    if (summary.pdf) {
      expect(summary.pages.pages).toBeGreaterThanOrEqual(1);
      expect(existsSync(join(cwd, summary.pdf))).toBe(true);
      expect(code).toBe(summary.pages.ok ? 0 : 1);
    } else {
      expect(code).toBe(0);
      expect(summary.pdfNote).toMatch(/soffice/);
    }
  }, 120_000);
});

describe('pack', () => {
  beforeEach(async () => {
    await jh('add-jobs', writeScout('one.json', [scoutRows[0]]));
    writeFileSync(
      join(cwd, 'spec.json'),
      JSON.stringify({
        experience: [{ company: 'Example Agency', bullets: ['Led a team of four engineers.'] }],
      }),
    );
    await jh('tailor', 'acme-full-stack-engineer-eu', '--variant', 'spec.json', '--no-pdf');
    writeFileSync(
      join(cwd, 'pack.json'),
      JSON.stringify({
        coverNote: [
          'I am applying for the Full Stack Engineer role at Acme.',
          'Thank you for your time.',
        ],
        whyThisRole: ['Next.js and NestJS match the posting.'],
        screening: [{ question: 'Notice period', answer: '2 weeks, negotiable' }],
        notes: ['The form asks for a cover letter.'],
        verify: [
          {
            text: 'used by 200 clinics',
            where: 'cover.para 1',
            reason: 'number differs from master',
          },
        ],
      }),
    );
    out = [];
    err = [];
  });

  it('writes pack.md and cover.docx, merges screening and verify, records artifacts', async () => {
    expect(await jh('pack', 'acme-full-stack-engineer-eu', '--from', 'pack.json')).toBe(0);
    const text = out.join('\n');
    expect(text).toContain('acme-full-stack-engineer-eu: OK');
    expect(text).toContain('pack   output/acme/full-stack-engineer/pack.md');
    expect(text).toContain('cover  output/acme/full-stack-engineer/cover.docx');
    expect(text).toContain('cv     output/acme/full-stack-engineer/cv.docx');
    expect(text).toContain('- Years of professional experience: 3 (profile.yearsExperience)');
    expect(text).toContain(
      '- Salary expectation: USD 2,500-3,500/month, flexible (rules.salary.remote)',
    );
    expect(text).toContain('- Notice period: 2 weeks, negotiable');
    expect(text).not.toContain('Notice period: 1 month');
    expect(text).toContain('- Work authorisation: Can work remotely from EU without sponsorship');
    expect(text).toContain('verify before sending (2):');
    expect(text).toContain('- used by 200 clinics (cover.para 1)');
    expect(text).toContain('- Led a team of four engineers. (cv.experience.Example Agency)');

    const md = readFileSync(join(cwd, 'output/acme/full-stack-engineer/pack.md'), 'utf8');
    expect(md).toContain('# Acme: Full Stack Engineer');
    expect(md).toContain('- **Cover letter (DOCX):** output/acme/full-stack-engineer/cover.docx');
    expect(md).toContain('## Read before applying\n\n- The form asks for a cover letter.');
    expect(md).toContain(
      '- **Salary expectation:** USD 2,500-3,500/month, flexible (from rules.salary.remote)',
    );
    expect(existsSync(join(cwd, 'output/acme/full-stack-engineer/cover.docx'))).toBe(true);

    out = [];
    await jh('show', 'acme-full-stack-engineer-eu', '--json');
    const { artifacts } = JSON.parse(out.join('\n'));
    expect(artifacts.map((a: { kind: string }) => a.kind).sort()).toEqual([
      'cover',
      'cv_docx',
      'pack',
    ]);
    expect(artifacts.find((a: { kind: string }) => a.kind === 'pack').verifyItems).toEqual([
      'cover.para 1: used by 200 clinics',
      'cv.experience.Example Agency: Led a team of four engineers.',
    ]);
  });

  it('fails lint on an em dash in the cover note and reports bad input', async () => {
    writeFileSync(join(cwd, 'dash.json'), JSON.stringify({ coverNote: ['Fast — reliable.'] }));
    expect(await jh('pack', 'acme-full-stack-engineer-eu', '--from', 'dash.json')).toBe(1);
    expect(out.join('\n')).toMatch(/NEEDS WORK[\s\S]*em dash/);

    writeFileSync(join(cwd, 'empty.json'), JSON.stringify({ coverNote: [] }));
    expect(await jh('pack', 'acme-full-stack-engineer-eu', '--from', 'empty.json')).toBe(2);
    expect(err.at(-1)).toMatch(/invalid pack file\.\n {2}- coverNote/);
    expect(await jh('pack', 'acme-full-stack-engineer-eu')).toBe(2);
    expect(await jh('pack', 'missing', '--from', 'pack.json')).toBe(1);
  });
});

describe('apply-plan', () => {
  it('prints fields from profile, rules, pack and artifacts', async () => {
    await jh('add-jobs', writeScout('one.json', [scoutRows[0]]));
    await jh('tailor', 'acme-full-stack-engineer-eu', '--no-pdf');
    writeFileSync(
      join(cwd, 'pack.json'),
      JSON.stringify({
        coverNote: ['Hello Acme.'],
        screening: [{ question: 'Why Acme?', answer: 'Stack.' }],
      }),
    );
    out = [];
    expect(
      await jh('apply-plan', 'acme-full-stack-engineer-eu', '--from', 'pack.json', '--json'),
    ).toBe(0);
    const plan = JSON.parse(out.join('\n'));
    expect(plan.applyUrl).toBe('https://boards.greenhouse.io/acme/jobs/111');
    expect(plan.fields.map((f: { key: string }) => f.key)).toEqual(
      expect.arrayContaining([
        'firstName',
        'email',
        'years',
        'salary',
        'coverLetter',
        'screening:Why Acme?',
      ]),
    );
    expect(plan.uploads).toEqual([
      expect.objectContaining({ key: 'cv', path: 'output/acme/full-stack-engineer/cv.docx' }),
    ]);

    out = [];
    expect(await jh('apply-plan', 'acme-full-stack-engineer-eu')).toBe(0);
    expect(out.join('\n')).toMatch(/firstName\s+Sam\s+profile\.name/);
    expect(out.join('\n')).toContain('Review every filled field, then click Submit yourself.');
    expect(await jh('apply-plan', 'acme-full-stack-engineer-eu', '--from', 'none.json')).toBe(2);
  });
});

describe('followups', () => {
  beforeEach(async () => {
    await jh('add-jobs', writeScout());
    await jh('set-status', 'acme-full-stack-engineer-eu', 'Applied', '--follow-up', '2026-10-20');
    out = [];
    err = [];
  });

  it('lists due follow-ups with overdue days and sent count', async () => {
    expect(await jh('followups')).toBe(0);
    expect(out[0]).toMatch(
      /acme-full-stack-engineer-eu\s+Applied\s+Acme\s+Full Stack Engineer\s+2026-10-22\s+2026-10-20\s+2d\s+0/,
    );

    out = [];
    await jh('followups', '--json');
    const [row] = JSON.parse(out.join('\n'));
    expect(row).toMatchObject({
      id: 'acme-full-stack-engineer-eu',
      overdueDays: 2,
      daysSinceApplied: 0,
      followUpsSent: 0,
    });
    expect(row.lastEvent.type).toBe('status_change');
  });

  it('records a sent follow-up and pushes the date by rules.followUpDays', async () => {
    expect(
      await jh('followup-sent', 'acme-full-stack-engineer-eu', '--note', 'Emailed the recruiter'),
    ).toBe(0);
    expect(out[0]).toBe('acme-full-stack-engineer-eu: follow-up recorded, next on 2026-11-01');
    out = [];
    await jh('followups');
    expect(out[0]).toBe('No follow-ups due today.');
    out = [];
    await jh('followups', '--days', '14');
    expect(out[0]).toMatch(/in 10d\s+1$/m);
    out = [];
    await jh('show', 'acme-full-stack-engineer-eu', '--json');
    const { events } = JSON.parse(out.join('\n'));
    expect(events.at(-1)).toMatchObject({
      type: 'follow_up_sent',
      payload: { channel: 'email', note: 'Emailed the recruiter' },
    });
    expect(await jh('followup-sent', 'acme-full-stack-engineer-eu', '--follow-up', 'soon')).toBe(2);
    expect(await jh('followup-sent', 'missing')).toBe(1);
  });
});

describe('outreach contacts', () => {
  const person = { name: 'Jo Park', title: 'EM', company: 'Acme', invite: 'x'.repeat(210) };

  it('adds, lists and steps through a contact', async () => {
    writeFileSync(join(cwd, 'c.json'), JSON.stringify([person]));
    expect(await jh('add-contacts', 'c.json')).toBe(0);
    expect(out[0]).toBe('Added 1 contacts (0 already listed)');
    expect(err[0]).toContain('210/200');

    out = [];
    await jh('contacts', '--due');
    expect(out[0]).toMatch(/jo-park-acme\s+Jo Park\s+Acme\s+due\s+Invited\s+2026-10-22/);

    out = [];
    expect(await jh('contact-step', 'jo-park-acme', 'invited')).toBe(0);
    expect(out[0]).toBe('jo-park-acme: Invited recorded, next: Accepted');
    out = [];
    await jh('contacts', '--due');
    expect(out[0]).toBe('No outreach steps due today.');
    out = [];
    await jh('contact-step', 'jo-park-acme', 'invited', '--undo');
    expect(out[0]).toContain('Invited undone, next: Invited on 2026-10-22');
  });

  it('reports bad input', async () => {
    writeFileSync(join(cwd, 'bad.json'), JSON.stringify([{ name: 'Jo' }]));
    expect(await jh('add-contacts', 'bad.json')).toBe(2);
    expect(err.at(-1)).toMatch(/0\.company/);
    expect(await jh('add-contacts')).toBe(2);
    expect(await jh('contact-step', 'x', 'waved')).toBe(2);
    expect(await jh('contact-step', 'nobody', 'invited')).toBe(1);
  });
});
