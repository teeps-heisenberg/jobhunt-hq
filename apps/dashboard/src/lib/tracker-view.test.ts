import type { Artifact, Job } from '@jobhunt-hq/core';
import { describe, expect, it } from 'vitest';

import {
  filterJobs,
  firstToShow,
  headline,
  isDue,
  latestFiles,
  type TrackerJob,
  verifyItems,
} from './tracker-view.js';

const today = '2026-10-22';
const job = (over: Partial<Job>) =>
  ({
    id: 'x',
    company: 'Acme',
    role: 'Engineer',
    location: 'Lisbon',
    region: 'EU',
    score: 3,
    status: 'New',
    foundAt: '2026-10-20',
    followUpAt: null,
    ...over,
  }) as Job;
const file = (id: number, kind: Artifact['kind'], verify: string[] = []) =>
  ({ id, kind, path: `output/${id}`, verifyItems: verify }) as Artifact;

const jobs = [
  job({ id: 'a', score: 4.8, status: 'Applied', followUpAt: '2026-10-21' }),
  job({ id: 'b', company: 'Globex', region: 'UK', foundAt: '2026-10-22' }),
  job({ id: 'c', score: 4, status: 'Skipped', followUpAt: '2026-10-01' }),
];
const all = { status: '', region: '', query: '', sort: 'score' } as const;
const ids = (list: Job[]) => list.map((j) => j.id);

describe('filterJobs', () => {
  it('sorts by what needs the user, score and newest', () => {
    expect(ids(filterJobs(jobs, all, today))).toEqual(['a', 'c', 'b']);
    expect(ids(filterJobs(jobs, { ...all, sort: 'new' }, today))[0]).toBe('b');
    expect(ids(filterJobs(jobs, { ...all, sort: 'needsYou' }, today))).toEqual(['a', 'b', 'c']);
  });

  it('filters by status, due, region and text', () => {
    expect(ids(filterJobs(jobs, { ...all, status: 'New' }, today))).toEqual(['b']);
    expect(ids(filterJobs(jobs, { ...all, status: 'due' }, today))).toEqual(['a']);
    expect(ids(filterJobs(jobs, { ...all, region: 'UK' }, today))).toEqual(['b']);
    expect(ids(filterJobs(jobs, { ...all, query: ' globex ' }, today))).toEqual(['b']);
  });
});

it('a follow-up is due only while the application is open', () => {
  expect(isDue(jobs[0]!, today)).toBe(true);
  expect(isDue(jobs[2]!, today)).toBe(false);
});

it('keeps the newest file of each kind and lists each claim once', () => {
  const files = [
    file(4, 'pack', ['cv.title: X', 'cover: Y']),
    file(3, 'cv_docx', ['title: X']),
    file(1, 'cv_docx', ['title: old']),
  ];
  expect(latestFiles(files).map((f) => f.id)).toEqual([3, 4]);
  expect(verifyItems(files)).toEqual(['title: X', 'cover: Y']);
});

describe('what needs the user', () => {
  const cv = { id: 1, kind: 'cv_docx', label: 'CV (Word)' } as const;
  const tracked = (j: Job, files: TrackerJob['files'] = []): TrackerJob => ({ ...j, files });

  it('says it in the headline', () => {
    expect(headline([tracked(jobs[0]!), tracked(jobs[1]!, [cv])], today)).toBe(
      '1 follow-up due, 1 CV ready to send',
    );
    expect(headline([tracked(job({ status: 'Shortlisted' }))], today)).toBe(
      '1 role on your shortlist',
    );
    expect(headline([tracked(jobs[2]!, [cv])], today)).toBe('Nothing needs you today');
  });

  it('opens the most overdue job first, else the top of the list', () => {
    const later = job({ id: 'd', status: 'Applied', followUpAt: '2026-10-22' });
    expect(firstToShow([jobs[1]!, later, jobs[0]!], today)?.id).toBe('a');
    expect(firstToShow([jobs[1]!, jobs[2]!], today)?.id).toBe('b');
    expect(firstToShow([], today)).toBeUndefined();
  });
});
