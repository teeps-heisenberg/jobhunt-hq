/**
 * Seeds a throwaway tracker from data/examples for `pnpm demo` and `pnpm record:demo`.
 * Everything is written under the folder passed in; data/jobhunt.db and config/ are not touched.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DAY = 86_400_000;
const iso = (time) => new Date(time).toISOString().slice(0, 10);
export const daysFromNow = (days) => iso(Date.now() + days * DAY);

/** Where each example company stands, so the demo shows a search in progress. */
const PROGRESS = {
  'Acme Health': ['Applied', { followUp: -1, note: 'Applied through Greenhouse with CV v2.' }],
  'Brightwater Labs': ['Applied', { followUp: 0 }],
  'Cobalt Freight': ['Applied', { followUp: 4 }],
  'Driftwood Games': ['Applied', { followUp: 6 }],
  'Globex Robotics': ['Responded', { followUp: 2, note: 'Recruiter call booked for Thursday.' }],
  'Everline Energy': ['Responded', { followUp: 5 }],
  Hooli: ['Interview', { followUp: 3, note: 'Technical interview, pair programming.' }],
  'Fable Studio': ['Interview', { followUp: 1 }],
  'Granite Pay': ['Offer', { note: 'Offer received, reply due next week.' }],
  'Vandelay Research': ['Rejected', { note: 'Position filled.' }],
  'Harbour Travel': ['Rejected', {}],
};
const TAILORED = ['Acme Health', 'Umbrella Analytics', 'Initech', 'Hooli', 'Juniper Learning'];

export function seeder(root, dir) {
  const configDir = join(dir, 'config');
  const db = join(dir, 'jobhunt.db');
  mkdirSync(configDir, { recursive: true });
  for (const name of ['profile', 'rules']) {
    copyFileSync(join(root, 'config', `${name}.example.yaml`), join(configDir, `${name}.yaml`));
  }

  /** Runs CLI commands in one process (a process each would take a second per command). */
  const batch = (commands) => {
    const common = ['--db', db, '--config-dir', configDir];
    const master = ['--master', join(root, 'data/examples/master.json')];
    const result = spawnSync(
      process.execPath,
      [
        '--conditions=jobhunt-source',
        '--import',
        import.meta.resolve('tsx'),
        join(root, 'scripts/lib/jh-batch.mjs'),
      ],
      {
        cwd: join(root, 'packages/core'),
        encoding: 'utf8',
        input: JSON.stringify(commands.map((args) => [...args, ...common, ...master])),
        env: { ...process.env, INIT_CWD: root },
      },
    );
    if (result.status !== 0) throw new Error(`seeding failed:\n${result.stderr}`);
    const results = JSON.parse(result.stdout);
    const failed = results.find((r) => r.code !== 0);
    if (failed)
      throw new Error(`jh ${failed.args.join(' ')} failed:\n${failed.out}\n${failed.err}`);
    return results.map((r) => r.out);
  };
  const jh = (...args) => batch([args])[0];

  /** Example jobs with their dates moved so the newest was posted yesterday. */
  const exampleJobs = () => {
    const data = JSON.parse(readFileSync(join(root, 'data/examples/jobs.json'), 'utf8'));
    const newest = Math.max(...data.jobs.map((j) => Date.parse(j.postedAt)));
    const shift = Date.parse(daysFromNow(-1)) - newest;
    for (const job of data.jobs) job.postedAt = iso(Date.parse(job.postedAt) + shift);
    return data;
  };

  /** Writes scout output under `dir` and returns its path. */
  const writeScout = (name, data) => {
    const path = join(dir, name);
    writeFileSync(path, JSON.stringify(data));
    return path;
  };

  const seed = ({ only } = {}) => {
    const data = exampleJobs();
    if (only) data.jobs = data.jobs.filter(only);
    const added = jh(
      'add-jobs',
      writeScout('jobs.json', data),
      '--no-link-check',
      '--focus',
      'full stack',
      '--json',
    );
    const ids = new Map();
    JSON.parse(added).inserted.forEach((row, i) => ids.set(data.jobs[i].company, row.id));

    const commands = [];
    for (const [company, [status, { followUp, note }]] of Object.entries(PROGRESS)) {
      const id = ids.get(company);
      if (!id) continue;
      if (status !== 'Applied') commands.push(['set-status', id, 'Applied']);
      const date = followUp === undefined ? [] : ['--follow-up', daysFromNow(followUp)];
      commands.push(['set-status', id, status, ...date, ...(note ? ['--note', note] : [])]);
    }
    for (const company of TAILORED) {
      const id = ids.get(company);
      if (!id) continue;
      const variant = writeScout('variant.json', {
        title: 'Full Stack Engineer | TypeScript, React, Node.js, PostgreSQL',
        summary: 'Full stack engineer who builds scheduling software for clinics, end to end.',
        projects: { order: ['ProjectA'], max: 2 },
      });
      commands.push(['tailor', id, '--variant', variant, '--no-pdf']);
    }
    commands.push(['add-contacts', join(root, 'data/examples/contacts.json')]);
    commands.push(['contact-step', 'tom-placeholder-globex-robotics', 'invited']);
    batch(commands);
    return { ids, count: data.jobs.length };
  };

  return { db, configDir, jh, batch, seed, exampleJobs, writeScout };
}
