import { expect, it } from 'vitest';

import { toItem } from './setup';

const base = { ok: false, optional: false, missing: false, detail: 'Sam Rivera, 3 years' };

it('never shows details from the user files', () => {
  const ready = toItem({ ...base, name: 'config/profile.yaml', ok: true });
  expect(ready).toEqual({ label: 'Your profile', state: 'ready' });
  const broken = toItem({ ...base, name: 'data/master.json' });
  expect(broken.state).toBe('broken');
  expect(JSON.stringify(broken)).not.toContain('Sam');
});

it('gives the reason and the command for an optional app', () => {
  const app = toItem({
    ...base,
    name: 'LibreOffice',
    optional: true,
    missing: true,
    detail: 'not installed. Turns your CVs into PDF.',
    install: 'winget install x',
  });
  expect(app).toEqual({
    label: 'LibreOffice',
    state: 'optional',
    note: 'Turns your CVs into PDF.',
    install: 'winget install x',
  });
});
