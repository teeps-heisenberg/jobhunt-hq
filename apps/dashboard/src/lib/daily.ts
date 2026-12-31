import { type DailyState, lastRunFailed, type SearchRun } from '@jobhunt-hq/core';

import { formatDate } from './format';

/** The line beside the headline: the last search, or what to do about the daily one. */
export function searchNote(
  last: SearchRun | undefined,
  daily: DailyState | undefined,
  /** The demo and other databases have no daily search. */
  hasDaily = true,
): string {
  const failedAt = daily?.at && lastRunFailed(daily) ? daily.lastRun!.at : undefined;
  if (failedAt && (!last || failedAt > last.at)) {
    return `The daily search on ${formatDate(failedAt)} did not work. Run pnpm jh daily-search to see why`;
  }
  if (!last) return '';
  const found = `Last search ${formatDate(last.at)}, ${last.new} new role${last.new === 1 ? '' : 's'}`;
  // Until it is used once: after that the user knows about it, on or off.
  return hasDaily && !daily ? `${found}. Want this every day? See Help` : found;
}
