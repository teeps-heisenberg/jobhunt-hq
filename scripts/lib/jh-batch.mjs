/** Runs many CLI commands in one process. Reads a JSON array of argument lists from stdin. */
import { readFileSync } from 'node:fs';

import { run } from '../../packages/core/src/cli/run.ts';

const results = [];
for (const args of JSON.parse(readFileSync(0, 'utf8'))) {
  const out = [];
  const err = [];
  const io = { out: (l) => out.push(l), err: (l) => err.push(l), cwd: process.env.INIT_CWD };
  results.push({ args, code: await run(args, io), out: out.join('\n'), err: err.join('\n') });
}
process.stdout.write(JSON.stringify(results));
