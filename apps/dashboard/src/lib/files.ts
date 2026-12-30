/** Serves generated files, and only those: a tracked path must resolve inside output/. */
import { existsSync, realpathSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.md': 'text/plain; charset=utf-8',
};

export interface ServedFile {
  path: string;
  type: string;
  ext: string;
}

export function resolveOutputFile(root: string, path: string): ServedFile | undefined {
  const output = join(root, 'output');
  const target = resolve(root, path);
  const ext = extname(target).toLowerCase();
  const type = TYPES[ext];
  if (!type || !existsSync(output) || !existsSync(target)) return undefined;
  const real = realpathSync(target);
  if (!real.startsWith(realpathSync(output) + sep)) return undefined;
  return { path: real, type, ext };
}
