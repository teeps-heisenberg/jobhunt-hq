import type { JobStatus } from '@jobhunt-hq/core';

/** `2026-10-22T08:00:00.000Z` -> `22 Oct 2026`; null -> ''. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Days from `today` to `iso` (negative when overdue). */
export function daysUntil(iso: string | null | undefined, today = new Date()): number | null {
  if (!iso) return null;
  const target = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  const base = Date.parse(`${today.toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.round((target - base) / 86_400_000);
}

/** `Today`, `Tomorrow`, `In 4 days`, `2 days late`. */
export function relativeDay(iso: string, today: string): string {
  const days = daysUntil(iso, new Date(`${today}T00:00:00Z`)) ?? 0;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 1) return `In ${days} days`;
  return days === -1 ? '1 day late' : `${-days} days late`;
}

/** One hue that deepens as a job moves on; only a rejection leaves it. */
export const STATUS_TONE: Record<JobStatus, string> = {
  New: 'bg-sunk text-fg',
  Shortlisted: 'bg-accent-soft text-accent',
  Applied: 'bg-accent/22 text-fg',
  Responded: 'bg-accent/34 text-fg',
  Interview: 'bg-accent/46 text-fg',
  Offer: 'bg-accent text-on-accent',
  Rejected: 'bg-bad-soft text-bad',
  Skipped: 'bg-transparent text-muted',
};

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, Math.max(0, max - 1))}…`;
}

/** Reads a string search param, ignoring arrays and empties. */
export function param(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const v = params[key];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}
