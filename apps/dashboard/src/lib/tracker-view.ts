import type { Artifact, Job, JobStatus } from '@jobhunt-hq/core';

export interface JobFile {
  id: number;
  kind: Artifact['kind'];
  label: string;
}

export interface TrackerJob extends Job {
  files: JobFile[];
}

export const FILE_LABEL: Record<Artifact['kind'], string> = {
  cv_pdf: 'CV (PDF)',
  cv_docx: 'CV (Word)',
  cover: 'Cover letter',
  pack: 'Application pack',
};

/** Newest file of each kind, in the order a user needs them. `artifacts` is newest first. */
export function latestFiles(artifacts: Artifact[]): JobFile[] {
  return (['cv_pdf', 'cv_docx', 'cover', 'pack'] as const).flatMap((kind) => {
    const found = artifacts.find((a) => a.kind === kind);
    return found ? [{ id: found.id, kind, label: FILE_LABEL[kind] }] : [];
  });
}

/** Unique claims to check; the pack repeats the CV's items with a `cv.` prefix. */
export function verifyItems(artifacts: Artifact[]): string[] {
  const latest = new Set(latestFiles(artifacts).map((f) => f.id));
  const items = artifacts.filter((a) => latest.has(a.id)).flatMap((a) => a.verifyItems);
  return [...new Set(items.map((v) => v.replace(/^cv\./, '')))];
}

const ACTIVE: JobStatus[] = ['Applied', 'Responded', 'Interview'];

export function isDue(job: Pick<Job, 'followUpAt' | 'status'>, today: string): boolean {
  return (
    Boolean(job.followUpAt && job.followUpAt.slice(0, 10) <= today) && ACTIVE.includes(job.status)
  );
}

const isOver = (job: Pick<Job, 'status'>) => job.status === 'Rejected' || job.status === 'Skipped';

export type SortKey = 'needsYou' | 'score' | 'new';

export interface TrackerFilter {
  /** A status, `due`, or empty for all. */
  status: JobStatus | 'due' | '';
  region: string;
  query: string;
  sort: SortKey;
}

export function filterJobs<T extends Job>(jobs: T[], filter: TrackerFilter, today: string): T[] {
  const q = filter.query.trim().toLowerCase();
  const visible = jobs.filter(
    (j) =>
      (!filter.status ||
        (filter.status === 'due' ? isDue(j, today) : j.status === filter.status)) &&
      (!filter.region || j.region === filter.region) &&
      (!q || `${j.company} ${j.role} ${j.location}`.toLowerCase().includes(q)),
  );
  const compare: Record<SortKey, (a: T, b: T) => number> = {
    // Due follow-ups with the longest wait on top, then the best matches still in play.
    needsYou: (a, b) =>
      Number(isDue(b, today)) - Number(isDue(a, today)) ||
      (isDue(a, today) ? a.followUpAt!.localeCompare(b.followUpAt!) : 0) ||
      Number(isOver(a)) - Number(isOver(b)) ||
      b.score - a.score,
    score: (a, b) => b.score - a.score,
    new: (a, b) => b.foundAt.localeCompare(a.foundAt),
  };
  return visible.sort(compare[filter.sort]);
}

export const cvOf = (job: TrackerJob): JobFile | undefined =>
  job.files.find((f) => f.kind === 'cv_pdf' || f.kind === 'cv_docx');

export const fileHref = (jobId: string, fileId: number, download = false): string =>
  `/files/${fileId}?job=${encodeURIComponent(jobId)}${download ? '&download' : ''}`;

/** Not applied yet, and a tailored CV is waiting. */
export const readyToSend = (jobs: TrackerJob[]): TrackerJob[] =>
  jobs.filter((j) => (j.status === 'New' || j.status === 'Shortlisted') && cvOf(j));

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The one line that says what to do next. */
export function headline(jobs: TrackerJob[], today: string): string {
  const due = jobs.filter((j) => isDue(j, today)).length;
  const ready = readyToSend(jobs).length;
  const open = jobs.filter((j) => j.status === 'Shortlisted').length;
  const parts = [
    ...(due ? [`${plural(due, 'follow-up')} due`] : []),
    ...(ready ? [`${plural(ready, 'CV')} ready to send`] : []),
  ];
  if (parts.length) return parts.join(', ');
  if (open) return `${plural(open, 'role')} on your shortlist`;
  return 'Nothing needs you today';
}

/** What to show beside the list before the user picks: the most urgent job, else the best one. */
export function firstToShow<T extends Job>(jobs: T[], today: string): T | undefined {
  const due = jobs.filter((j) => isDue(j, today));
  return due.sort((a, b) => a.followUpAt!.localeCompare(b.followUpAt!))[0] ?? jobs[0];
}
