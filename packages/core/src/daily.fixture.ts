import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Writes a stand-in for an AI tool's command, as npm installs one, and returns its path. */
export function fakeTool(dir: string, name: string, script: string): string {
  const js = join(dir, `${name}.cjs`);
  writeFileSync(js, `const fs = require('node:fs');\n${script}\n`);
  if (process.platform === 'win32') {
    const file = join(dir, `${name}.cmd`);
    writeFileSync(file, `@"${process.execPath}" "${js}" %*\r\n`);
    return file;
  }
  const file = join(dir, name);
  writeFileSync(file, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`);
  chmodSync(file, 0o755);
  return file;
}
