import { join } from 'node:path';

import { checkSetup, type SetupCheck } from '@jobhunt-hq/core';

import { getDailyState, hasDaily, repoRoot } from './db';

const LABEL: Record<string, string> = {
  'config/profile.yaml': 'Your profile',
  'config/rules.yaml': 'Your job rules',
  'data/master.json': 'Your master CV',
};

export interface SetupItem {
  label: string;
  state: 'ready' | 'todo' | 'broken' | 'optional';
  note?: string;
  install?: string | undefined;
}

/** What the Help page shows: no names, paths or other details from the user's files. */
export function toItem(check: SetupCheck): SetupItem {
  const label = LABEL[check.name] ?? check.name;
  if (check.ok) return { label, state: 'ready' };
  if (check.optional) {
    const note = check.detail.replace(/^(not installed|off)\. /, '');
    return { label, state: 'optional', note, install: check.install };
  }
  return check.missing
    ? { label, state: 'todo' }
    : { label, state: 'broken', note: 'Run pnpm jh doctor to see which fields to fix.' };
}

export function getSetup(): SetupItem[] {
  const root = repoRoot();
  return checkSetup({
    configDir: join(root, 'config'),
    masterPath: join(root, 'data/master.json'),
    database: () => 'open',
    ...(hasDaily() ? { daily: getDailyState } : {}),
  })
    .filter((check) => check.name !== 'database')
    .map(toItem);
}
