import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { resolveOutputFile } from './files.js';

it('serves generated files and nothing else', () => {
  const root = mkdtempSync(join(tmpdir(), 'jh-files-'));
  mkdirSync(join(root, 'output/acme'), { recursive: true });
  mkdirSync(join(root, 'output-private'));
  mkdirSync(join(root, 'data'));
  writeFileSync(join(root, 'output/acme/cv.pdf'), 'x');
  writeFileSync(join(root, 'output/acme/cv.html'), 'x');
  writeFileSync(join(root, 'output-private/cv.pdf'), 'x');
  writeFileSync(join(root, 'data/cv.pdf'), 'x');

  expect(resolveOutputFile(root, 'output/acme/cv.pdf')).toMatchObject({ type: 'application/pdf' });
  expect(resolveOutputFile(root, 'output/acme/missing.pdf')).toBeUndefined();
  expect(resolveOutputFile(root, 'output/acme/cv.html')).toBeUndefined();
  expect(resolveOutputFile(root, 'output/../data/cv.pdf')).toBeUndefined();
  expect(resolveOutputFile(root, 'output-private/cv.pdf')).toBeUndefined();
  expect(resolveOutputFile(root, join(root, 'data/cv.pdf'))).toBeUndefined();
});
