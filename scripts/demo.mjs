#!/usr/bin/env node
/**
 * `pnpm demo`: the dashboard on a throwaway database filled with fictional jobs.
 * Nothing here touches data/jobhunt.db or config/*.yaml. Delete data/demo to start again.
 * Pass --seed-only to skip the server.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { seeder } from './lib/seed.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'data', 'demo');
const fresh = !existsSync(join(dir, 'jobhunt.db'));
const { db, seed } = seeder(root, dir);

if (fresh) {
  process.stdout.write('Filling the demo with fictional jobs...\n');
  process.stdout.write(`Added ${seed().count} jobs\n`);
}
if (process.argv.includes('--seed-only')) {
  process.stdout.write(`Demo database ready at ${db}\n`);
  process.exit(0);
}

process.stdout.write('Starting the dashboard on http://localhost:3000\n');
const server = spawnSync('pnpm', ['--filter', '@jobhunt-hq/dashboard', 'dev'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, JH_DB: db },
});
process.exit(server.status ?? 0);
