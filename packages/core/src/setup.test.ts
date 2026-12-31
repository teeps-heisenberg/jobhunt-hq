import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { expect, it } from 'vitest';

import type { DailyState } from './daily.js';
import { checkSetup, DAILY_CHECK, findChrome, installHint, readGuide } from './setup.js';

const empty = mkdtempSync(join(tmpdir(), 'jh-setup-'));

it('separates what is not made yet from what is broken', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jh-setup-'));
  writeFileSync(join(dir, 'rules.yaml'), 'experience: nonsense\n');
  const checks = checkSetup({
    configDir: dir,
    masterPath: join(dir, 'master.json'),
    database: () => 'open',
  });
  const by = Object.fromEntries(checks.map((c) => [c.name, c]));
  expect(by['config/profile.yaml']).toMatchObject({ ok: false, missing: true, optional: false });
  expect(by['config/rules.yaml']).toMatchObject({ ok: false, missing: false });
  expect(by['data/master.json']).toMatchObject({ ok: false, missing: true });
  expect(by['database']).toMatchObject({ ok: true, detail: 'open' });
});

it('explains a missing Chrome and how to install it on each system', () => {
  const chrome = checkSetup({
    configDir: empty,
    masterPath: join(empty, 'master.json'),
    database: () => 'open',
    env: { LOCALAPPDATA: empty },
    platform: 'win32',
  }).find((c) => c.name === 'Google Chrome');
  expect(chrome).toMatchObject({
    ok: false,
    optional: true,
    install: 'winget install -e --id Google.Chrome',
  });
  expect(chrome?.detail).toContain('application forms');
  expect(installHint('LibreOffice', 'darwin')).toBe('brew install --cask libreoffice');
  expect(installHint('LibreOffice', 'linux')).toMatch(/^https:/);
});

it('tells people who set the kit up earlier that the daily search exists', () => {
  const lastRun = {
    at: '2026-10-22T06:00:00Z',
    new: 0,
    groups: [{ label: 'x', error: 'signed out' }],
    closed: [],
    prepared: [],
    notPrepared: [],
  };
  const state = { at: '08:00', tool: 'claude' as const, command: 'claude', path: '', tries: {} };
  const check = (daily: () => DailyState | undefined) =>
    checkSetup({ configDir: empty, masterPath: empty, database: () => 'open', daily }).at(-1);
  expect(check(() => undefined)).toMatchObject({
    name: DAILY_CHECK,
    ok: false,
    optional: true,
    install: 'pnpm jh daily-search on --at 08:00',
  });
  expect(check(() => state)).toMatchObject({ ok: true, detail: 'on, every day at 08:00' });
  expect(check(() => ({ ...state, lastRun }))).toMatchObject({ ok: false, missing: false });
});

it('finds Chrome in a Windows user folder', () => {
  const path = join(empty, 'Google', 'Chrome', 'Application', 'chrome.exe');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, '');
  expect(findChrome({ LOCALAPPDATA: empty }, 'win32')).toBe(path);
});

it('reads the guide from any folder', () => {
  expect(readGuide()).toContain('## 1. Install what you need');
});
