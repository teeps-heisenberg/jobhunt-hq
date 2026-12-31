import type { DailyState } from '@jobhunt-hq/core';
import { expect, it } from 'vitest';

import { searchNote } from './daily';

const last = {
  id: 1,
  at: '2026-10-21T06:00:00Z',
  focus: null,
  sources: [],
  found: 3,
  new: 1,
  skipped: 0,
};
const daily = (at: string | null, ...errors: Array<string | undefined>): DailyState => ({
  at,
  tool: 'claude',
  command: 'claude',
  path: '',
  tries: {},
  lastRun: {
    at: '2026-10-22T06:00:00Z',
    new: 0,
    groups: errors.map((error) => ({ label: 'x', error })),
    closed: [],
    prepared: [],
    notPrepared: [],
  },
});

it('shows the last search', () => {
  expect(searchNote(undefined, undefined)).toBe('');
  expect(searchNote(last, daily(null))).toBe('Last search 21 Oct 2026, 1 new role');
  expect(searchNote(last, undefined, false)).toBe('Last search 21 Oct 2026, 1 new role');
});

it('points to the daily search until it was used once', () => {
  expect(searchNote(last, undefined)).toContain('Want this every day? See Help');
});

it('says so when the whole daily search failed, until a newer search works', () => {
  expect(searchNote(last, daily('08:00', 'not signed in'))).toContain('22 Oct 2026 did not work');
  expect(searchNote(undefined, daily('08:00', 'not signed in'))).toContain('did not work');
  expect(searchNote(last, daily('08:00', 'blocked', undefined))).toContain('Last search');
  expect(searchNote(last, daily(null, 'not signed in'))).toContain('Last search');
  const later = { ...last, at: '2026-10-23T06:00:00Z' };
  expect(searchNote(later, daily('08:00', 'not signed in'))).toContain('Last search');
});
